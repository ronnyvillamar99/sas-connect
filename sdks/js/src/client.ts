import crypto from "crypto";
import {
  SasError,
  type AccessResult,
  type BusinessSyncResult,
  type BusinessSyncRow,
  type SasBusiness,
  type SasBusinessDetail,
  type SasClientInfo,
  type SasClientOptions,
  type SasClientRecord,
  type SasPlan,
} from "./types";

/**
 * Direct client for SAS Platform's integrations API.
 *
 * ```ts
 * const sas = new SasClient({ apiKey: process.env.SAS_API_KEY! });
 * const access = await sas.checkAccess("1792145876001");
 * if (!access.allowed) blockRequest();
 * ```
 */
export class SasClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(options: SasClientOptions) {
    if (!options?.apiKey) throw new SasError(400, "bad_request", "apiKey is required");
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? "http://localhost:4000").replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, string | undefined>
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}/api/v1/integrations${path}`);
    if (query) for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v);

    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          "x-api-key": this.apiKey,
          "content-type": "application/json",
          "user-agent": "sas-connect/1.0.0",
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new SasError(
        503,
        "platform_unreachable",
        `Cannot reach SAS Platform: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    const text = await res.text();
    let payload: unknown;
    try {
      payload = text ? JSON.parse(text) : undefined;
    } catch {
      /* non-JSON */
    }

    if (!res.ok) {
      const e = (payload as { error?: { code?: string; message?: string; details?: unknown } })?.error;
      throw new SasError(res.status, e?.code ?? "http_error", e?.message ?? `HTTP ${res.status}`, e?.details);
    }
    return payload as T;
  }

  /** App info + health (also used as a connectivity test). */
  me(): Promise<{ id: string; name: string; status: string; health: string; serverTime: string }> {
    return this.request("GET", "/me");
  }

  /** Plans published by your application. */
  plans(): Promise<{ items: SasPlan[] }> {
    return this.request("GET", "/plans");
  }

  /** All clients subscribed to your application. */
  clients(search?: string): Promise<{ items: SasClientRecord[]; total: number }> {
    return this.request("GET", "/clients", undefined, { search });
  }

  /**
   * List YOUR businesses (negocios) with their IDs — one row per business
   * subscribed to this application: `businessId` (your code, e.g. `NEG-1042`),
   * `subscriptionId` (target for suspend/resume), plan, status and access.
   */
  businesses(options: { search?: string; status?: string } = {}): Promise<{ items: SasBusiness[]; total: number }> {
    return this.request("GET", "/businesses", undefined, { search: options.search, status: options.status });
  }

  /**
   * Full profile of ONE business: identity, plan, subscription status and
   * recent invoices. `identifier` = your business code, RUC, email or SAS id.
   */
  business(identifier: string): Promise<SasBusinessDetail> {
    return this.request("GET", `/businesses/${encodeURIComponent(identifier)}`);
  }

  /**
   * Bulk-push YOUR business list to the platform (upsert keyed by
   * `externalId` — your UUID/ULID/code, ≤128 chars).
   *
   * ```ts
   * await sas.syncBusinesses([
   *   { externalId: "550e8400-e29b-41d4-a716-446655440000",
   *     businessName: "Comercial Andes S.A.", rucOrCedula: "1792145876001" },
   * ]);
   * ```
   *
   * Partial success: rows are validated individually; check `errors[]`.
   * `prune: true` marks synced-but-absent businesses as inactive.
   * Max 1000 rows per call — chunk larger lists.
   */
  syncBusinesses(
    businesses: BusinessSyncRow[],
    options: { prune?: boolean } = {}
  ): Promise<BusinessSyncResult> {
    return this.request("POST", "/businesses/sync", {
      businesses,
      ...(options.prune !== undefined ? { prune: options.prune } : {}),
    });
  }

  /** Cut service using YOUR business code (`NEG-1042`), RUC or email. */
  suspendBusiness(identifier: string, reason?: string): Promise<{ ok: boolean; business: unknown; subscription: { id: string; status: string } }> {
    return this.request("POST", `/businesses/${encodeURIComponent(identifier)}/suspend`, { reason });
  }

  /** Restore service using YOUR business code. */
  resumeBusiness(identifier: string): Promise<{ ok: boolean; business: unknown; subscription: { id: string; status: string } }> {
    return this.request("POST", `/businesses/${encodeURIComponent(identifier)}/resume`);
  }

  /** One client by id, RUC/CÉDULA or email. */
  client(identifier: string): Promise<{
    client: SasClientInfo;
    subscriptions: Array<{ id: string; plan: string; status: string; access: AccessResult }>;
    invoices: unknown[];
  }> {
    return this.request("GET", `/clients/${encodeURIComponent(identifier)}`);
  }

  /**
   * The core call: should this client have access right now?
   * Accepts client id, RUC/CÉDULA, email or your own business code
   * (`externalId`, e.g. `NEG-1042`).
   */
  checkAccess(identifier: string, planCode?: string): Promise<AccessResult> {
    return this.request("POST", "/access", { identifier, planCode });
  }

  /** Cut service for a subscription (by subscription id or client identifier). */
  suspend(subscriptionId: string, reason?: string): Promise<{ ok: boolean }> {
    return this.request("POST", `/subscriptions/${subscriptionId}/suspend`, { reason });
  }

  /** Restore a suspended subscription. */
  resume(subscriptionId: string): Promise<{ ok: boolean }> {
    return this.request("POST", `/subscriptions/${subscriptionId}/resume`);
  }

  /** Report your app's version/metrics to the monitoring dashboard. */
  heartbeat(metrics?: Record<string, unknown>): Promise<{ ok: boolean; serverTime: string }> {
    return this.request("POST", "/heartbeat", { metrics });
  }

  /** Push a custom event to the platform activity feed. */
  sendEvent(event: {
    type: string;
    clientId?: string;
    message?: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ ok: boolean }> {
    return this.request("POST", "/events", event);
  }
}

/**
 * Verifies an inbound platform webhook.
 *
 * Pass the raw body (Buffer/string) — **not** a parsed object — plus the
 * headers from the request. Returns the parsed event or `null` if invalid.
 *
 * ```ts
 * // The body must arrive RAW — pass express.raw with a wildcard type so
 * // every content type is captured (e.g. type: "* / *" without the space,
 * // or simply "application/json" — that's what SAS Platform sends).
 * app.post("/webhooks/sas", express.raw({ type: "application/json" }), (req, res) => {
 *   const event = verifyWebhook(req.body, req.headers, process.env.SAS_WEBHOOK_SECRET);
 *   if (!event) return res.sendStatus(401);
 *   // …handle event.event / event.data
 *   res.sendStatus(200);
 * });
 * ```
 * Note: never use `express.json()` before this route — parsing destroys the
 * raw bytes the signature is computed over.
 */
export function verifyWebhook(
  rawBody: string | Buffer,
  headers: Record<string, string | string[] | undefined>,
  secret: string | undefined,
  toleranceSeconds = 300
): { event: string; timestamp: string; data: Record<string, unknown> } | null {
  if (!secret) return null;

  const get = (name: string): string => {
    const v = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(v) ? v[0] : (v ?? "");
  };

  const ts = get("x-sas-timestamp");
  const signature = get("x-sas-signature");
  const eventHeader = get("x-sas-event");
  if (!ts || !signature) return null;

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum)) return null;
  if (Math.abs(Math.floor(Date.now() / 1000) - tsNum) > toleranceSeconds) return null;

  const raw = typeof rawBody === "string" ? rawBody : rawBody.toString("utf8");
  const expected = `sha256=${crypto.createHmac("sha256", secret).update(`${tsNum}.${raw}`).digest("hex")}`;

  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(raw) as { event?: string; data?: Record<string, unknown> };
    return {
      event: parsed.event ?? eventHeader,
      timestamp: new Date(tsNum * 1000).toISOString(),
      data: parsed.data ?? {},
    };
  } catch {
    return null;
  }
}
