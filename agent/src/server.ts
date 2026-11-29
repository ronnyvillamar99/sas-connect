import http from "http";
import { config } from "./config";
import { logger } from "./logger";
import { PlatformClient, PlatformError, verifyWebhookSignature } from "./platform";

const platform = new PlatformClient();

/** In-memory webhook secret cache (fetched lazily from the platform config). */
let webhookSecret = process.env.SAS_WEBHOOK_SECRET || "";

interface JsonBody {
  [k: string]: unknown;
}

function send(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  res.end(body);
}

function readBody(req: http.IncomingMessage, limitBytes = 1_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readJson(req: http.IncomingMessage): Promise<JsonBody> {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as JsonBody;
  } catch {
    throw Object.assign(new Error("Invalid JSON body"), { status: 400 });
  }
}

/** Local auth: optional `X-Agent-Token` when SAS_AGENT_TOKEN is configured. */
function checkLocalToken(req: http.IncomingMessage): boolean {
  if (!config.localToken) return true;
  return req.headers["x-agent-token"] === config.localToken;
}

type Handler = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  params: Record<string, string>
) => Promise<void>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
}

function route(method: string, path: string, handler: Handler): Route {
  const keys: string[] = [];
  const pattern = new RegExp(
    "^" +
      path.replace(/:[^/]+/g, (m) => {
        keys.push(m.slice(1));
        return "([^/]+)";
      }) +
      "$"
  );
  return { method, pattern, keys, handler };
}

const routes: Route[] = [
  // ── Agent info ────────────────────────────────────────────────────────
  route("GET", "/health", async (_req, res) => {
    let platformStatus = "unknown";
    try {
      const me = await platform.me();
      platformStatus = `${me.status}/${me.health}`;
    } catch (err) {
      platformStatus = err instanceof PlatformError ? err.code : "unreachable";
    }
    send(res, 200, {
      ok: true,
      agent: "sas-connect",
      version: config.agentVersion,
      platform: config.platformUrl,
      platformStatus,
      time: new Date().toISOString(),
    });
  }),

  // ── Application info ──────────────────────────────────────────────────
  route("GET", "/v1/me", async (_req, res) => {
    send(res, 200, await platform.me());
  }),
  route("GET", "/v1/plans", async (_req, res) => {
    send(res, 200, await platform.plans());
  }),

  // ── Clients ───────────────────────────────────────────────────────────
  route("GET", "/v1/clients", async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    send(res, 200, await platform.clients(url.searchParams.get("search") ?? undefined));
  }),
  route("GET", "/v1/clients/:identifier", async (_req, res, params) => {
    send(res, 200, await platform.client(params.identifier));
  }),

  // ── Businesses (negocios): list + detail + cut/restore by your code ────
  route("GET", "/v1/businesses", async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    send(
      res,
      200,
      await platform.businesses({
        search: url.searchParams.get("search") ?? undefined,
        status: url.searchParams.get("status") ?? undefined,
      })
    );
  }),
  route("GET", "/v1/businesses/:identifier", async (_req, res, params) => {
    send(res, 200, await platform.business(params.identifier));
  }),
  route("POST", "/v1/businesses/sync", async (req, res) => {
    const body = await readJson(req);
    const businesses = Array.isArray(body.businesses) ? body.businesses : [];
    if (businesses.length === 0) {
      send(res, 400, {
        error: { code: "bad_request", message: "businesses[] is required (1-1000 rows)" },
      });
      return;
    }
    if (businesses.length > 1000) {
      send(res, 413, {
        error: { code: "payload_too_large", message: "Send at most 1000 businesses per call — chunk the list" },
      });
      return;
    }
    const prune = body.prune === true;
    send(res, 200, await platform.syncBusinesses(businesses, prune));
  }),
  route("POST", "/v1/businesses/:identifier/suspend", async (req, res, params) => {
    const body = await readJson(req);
    const reason = typeof body.reason === "string" ? body.reason : "Requested via SAS Agent";
    send(res, 200, await platform.suspendBusiness(params.identifier, reason));
  }),
  route("POST", "/v1/businesses/:identifier/resume", async (_req, res, params) => {
    send(res, 200, await platform.resumeBusiness(params.identifier));
  }),

  // ── Access check (the core call) ──────────────────────────────────────
  route("POST", "/v1/access", async (req, res) => {
    const body = await readJson(req);
    const identifier = typeof body.identifier === "string" ? body.identifier : "";
    if (!identifier) {
      send(res, 400, { error: { code: "bad_request", message: "identifier is required" } });
      return;
    }
    const planCode = typeof body.planCode === "string" ? body.planCode : undefined;
    send(res, 200, await platform.checkAccess(identifier, planCode));
  }),

  // ── Cut / restore service ─────────────────────────────────────────────
  route("POST", "/v1/subscriptions/:id/suspend", async (req, res, params) => {
    const body = await readJson(req);
    const reason = typeof body.reason === "string" ? body.reason : "Requested via SAS Agent";
    send(res, 200, await platform.suspend(params.id, reason));
  }),
  route("POST", "/v1/subscriptions/:id/resume", async (_req, res, params) => {
    send(res, 200, await platform.resume(params.id));
  }),

  // ── Events / logging ──────────────────────────────────────────────────
  route("POST", "/v1/events", async (req, res) => {
    const body = await readJson(req);
    if (typeof body.type !== "string" || body.type.length < 2) {
      send(res, 400, { error: { code: "bad_request", message: "type is required" } });
      return;
    }
    await platform.sendEvent({
      type: body.type.slice(0, 60),
      clientId: typeof body.clientId === "string" ? body.clientId : undefined,
      message: typeof body.message === "string" ? body.message.slice(0, 500) : undefined,
      metadata: (body.metadata as Record<string, unknown>) ?? undefined,
    });
    send(res, 201, { ok: true });
  }),

  // ── Webhook receiver (platform → agent → your app) ────────────────────
  route("POST", "/v1/webhooks", async (req, res) => {
    const raw = await readBody(req);
    const ts = String(req.headers["x-sas-timestamp"] ?? "");
    const signature = String(req.headers["x-sas-signature"] ?? "");
    const event = String(req.headers["x-sas-event"] ?? "unknown");

    if (!webhookSecret) {
      logger.warn("webhook", "SAS_WEBHOOK_SECRET not set — skipping signature verification");
    } else if (!verifyWebhookSignature(webhookSecret, ts, raw, signature)) {
      logger.warn("webhook", `rejected invalid signature for ${event}`);
      send(res, 401, { error: { code: "invalid_signature", message: "Signature verification failed" } });
      return;
    }

    logger.info("webhook", `received ${event}`);
    let forwarded = false;
    if (config.webhookForwardUrl) {
      try {
        const fwd = await fetch(config.webhookForwardUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-sas-event": event,
            "x-sas-timestamp": ts,
            "x-sas-signature": signature,
          },
          body: raw,
          signal: AbortSignal.timeout(10_000),
        });
        forwarded = fwd.ok;
      } catch (err) {
        logger.error("webhook", "forward failed:", err instanceof Error ? err.message : err);
      }
    }
    send(res, 200, { ok: true, forwarded });
  }),
];

/** Starts the agent HTTP server + the heartbeat loop. */
export function startAgent(): http.Server {
  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method ?? "GET";

    try {
      // Local token guard (webhook endpoint is public but signature-verified).
      if (config.localToken && url.pathname !== "/v1/webhooks" && !checkLocalToken(req)) {
        send(res, 401, { error: { code: "unauthorized", message: "Invalid X-Agent-Token" } });
        return;
      }

      const match = routes.find((r) => r.method === method && r.pattern.test(url.pathname));
      if (!match) {
        send(res, 404, { error: { code: "not_found", message: `${method} ${url.pathname} not found` } });
        return;
      }

      const params: Record<string, string> = {};
      const m = url.pathname.match(match.pattern);
      if (m) match.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));

      await match.handler(req, res, params);
      logger.debug("http", `${method} ${url.pathname} → ${res.statusCode} (${Date.now() - started}ms)`);
    } catch (err) {
      if (err instanceof PlatformError) {
        send(res, err.status >= 400 && err.status < 600 ? err.status : 502, {
          error: { code: err.code, message: err.message, details: err.details },
        });
        return;
      }
      const status = (err as { status?: number }).status ?? 500;
      send(res, status, {
        error: { code: status === 500 ? "internal_error" : "bad_request", message: (err as Error).message },
      });
      if (status === 500) logger.error("http", err);
    }
  });

  server.listen(config.port, () => {
    logger.info("agent", `SAS Agent v${config.agentVersion} → http://localhost:${config.port}`);
    logger.info("agent", `platform: ${config.platformUrl}`);
    logger.info("agent", `local token: ${config.localToken ? "enabled" : "disabled"}`);
    logger.info("agent", `webhook forward: ${config.webhookForwardUrl || "disabled"}`);
  });

  // ── Heartbeat loop (powers the monitoring dashboard) ──────────────────
  const beat = () => {
    platform
      .heartbeat({ pid: process.pid, memoryMb: Math.round(process.memoryUsage().rss / 1048576) })
      .then((r) => logger.debug("hb", `ok @ ${r.serverTime}`))
      .catch((err) => logger.warn("hb", err instanceof Error ? err.message : String(err)));
  };
  beat();
  const timer = setInterval(beat, config.heartbeatIntervalSec * 1000);
  timer.unref();

  return server;
}

/** Exposed for tests: verify a webhook the way the receiver does. */
export { verifyWebhookSignature };
