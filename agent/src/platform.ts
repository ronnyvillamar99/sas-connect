import crypto from "crypto";
import { config } from "./config";
import { logger } from "./logger";

/** Error carrying the platform's HTTP status + structured payload. */
export class PlatformError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface AccessResult {
  allowed: boolean;
  status: string;
  reason: string;
  clientId?: string;
  clientName?: string;
  plan?: string | null;
  graceDays: number;
  daysUntilSuspension: number;
  nextInvoiceDate?: string | null;
  subscriptionId?: string;
}

/**
 * Thin HTTP client for SAS Platform's integrations API.
 * All calls authenticate with `X-API-Key` — the key never leaves this process.
 */
export class PlatformClient {
  constructor(
    private readonly baseUrl = config.platformUrl,
    private readonly apiKey = config.apiKey
  ) {}

  private async call<T>(
    method: string,
    path: string,
    body?: unknown,
    query?: Record<string, string | undefined>
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}/api/v1/integrations${path}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v);
    }

    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          "x-api-key": this.apiKey,
          "content-type": "application/json",
          "user-agent": `SAS-Agent/${config.agentVersion}`,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      throw new PlatformError(
        503,
        "platform_unreachable",
        `Cannot reach SAS Platform at ${this.baseUrl}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }

    const text = await res.text();
    let payload: unknown = undefined;
    try {
      payload = text ? JSON.parse(text) : undefined;
    } catch {
      /* non-JSON response */
    }

    if (!res.ok) {
      const err = (payload as { error?: { code?: string; message?: string; details?: unknown } })?.error;
      throw new PlatformError(
        res.status,
        err?.code ?? "platform_error",
        err?.message ?? `Platform responded ${res.status}`,
        err?.details
      );
    }
    return payload as T;
  }

  me() {
    return this.call<{ id: string; name: string; status: string; health: string; serverTime: string }>("GET", "/me");
  }

  plans() {
    return this.call<{ items: unknown[] }>("GET", "/plans");
  }

  clients(search?: string) {
    return this.call<{ items: unknown[]; total: number }>("GET", "/clients", undefined, { search });
  }

  /** Businesses (negocios) of this application with their IDs. */
  businesses(query: { search?: string; status?: string } = {}) {
    return this.call<{ items: unknown[]; total: number }>("GET", "/businesses", undefined, query);
  }

  /** One business profile by business code / RUC / email / SAS id. */
  business(identifier: string) {
    return this.call<Record<string, unknown>>("GET", `/businesses/${encodeURIComponent(identifier)}`);
  }

  /** Bulk-push the app's business list (upsert by externalId). */
  syncBusinesses(businesses: unknown[], prune?: boolean) {
    return this.call<Record<string, unknown>>("POST", "/businesses/sync", {
      businesses,
      ...(prune !== undefined ? { prune } : {}),
    });
  }

  client(identifier: string) {
    return this.call<Record<string, unknown>>("GET", `/clients/${encodeURIComponent(identifier)}`);
  }

  checkAccess(identifier: string, planCode?: string): Promise<AccessResult> {
    return this.call<AccessResult>("POST", "/access", { identifier, planCode });
  }

  suspend(subscriptionId: string, reason?: string) {
    return this.call<{ ok: boolean; subscription: { id: string; status: string } }>(
      "POST",
      `/subscriptions/${subscriptionId}/suspend`,
      { reason }
    );
  }

  resume(subscriptionId: string) {
    return this.call<{ ok: boolean; subscription: { id: string; status: string } }>(
      "POST",
      `/subscriptions/${subscriptionId}/resume`
    );
  }

  /** Cut/restore by the app's own business code (e.g. `NEG-1042`). */
  suspendBusiness(identifier: string, reason?: string) {
    return this.call<{ ok: boolean; business: unknown; subscription: { id: string; status: string } }>(
      "POST",
      `/businesses/${encodeURIComponent(identifier)}/suspend`,
      { reason }
    );
  }

  resumeBusiness(identifier: string) {
    return this.call<{ ok: boolean; business: unknown; subscription: { id: string; status: string } }>(
      "POST",
      `/businesses/${encodeURIComponent(identifier)}/resume`
    );
  }

  heartbeat(metrics?: Record<string, unknown>) {
    return this.call<{ ok: boolean; serverTime: string }>("POST", "/heartbeat", {
      agentVersion: config.agentVersion,
      metrics,
    });
  }

  sendEvent(event: { type: string; clientId?: string; message?: string; metadata?: Record<string, unknown> }) {
    return this.call<{ ok: boolean }>("POST", "/events", event);
  }
}

/** Verifies `X-SAS-Signature` from platform webhooks (HMAC-SHA256, 300 s window). */
export function verifyWebhookSignature(
  secret: string,
  timestamp: string | number,
  rawBody: string,
  signature: string | undefined,
  toleranceSeconds = 300
): boolean {
  if (!signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > toleranceSeconds) return false;

  const expected = `sha256=${crypto
    .createHmac("sha256", secret)
    .update(`${ts}.${rawBody}`)
    .digest("hex")}`;

  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
