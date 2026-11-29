import type { NextFunction, Request, Response } from "express";
import { SasClient } from "./client";
import type { AccessResult } from "./types";

/** The middleware attaches the access result here. */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      sasAccess?: AccessResult;
    }
  }
}

export interface ActiveClientOptions {
  /**
   * How to identify the business in the incoming request:
   *  - `header`: read `headerName` (default `x-client-id`)
   *  - `query`: read `queryName` (default `client`) — e.g. `?negocio=NEG-1042`
   *  - `param`: read `paramName` (default `clientId`) from route params
   *  - `cookie`: read `cookieName` (e.g. your session cookie holding the code)
   *  - `fn`: custom extractor (`extract`)
   *
   * The value can be **your own business code** (`externalId`), RUC/CÉDULA,
   * email or the SAS client id — all are accepted by the platform.
   */
  source?: "header" | "query" | "param" | "cookie" | "fn";
  headerName?: string;
  queryName?: string;
  paramName?: string;
  cookieName?: string;
  extract?: (req: Request) => string | undefined;
  /** Plan code to restrict the check to (optional). */
  planCode?: string;

  // ── Denial mode A: JSON (default, good for APIs) ────────────────────────
  /** HTTP status when access is denied. Default 402 (Payment Required). */
  deniedStatus?: number;
  /** Custom body when access is denied. */
  deniedBody?: (access: AccessResult) => unknown;

  // ── Denial mode B: redirect (good for browsers / captive portals) ───────
  /**
   * When set, denied requests are redirected (302) to this URL instead of
   * returning JSON. String (fixed page) or function (dynamic URL).
   *
   * Query params appended automatically:
   *   `status`, `reason`, `plan`, `days`, `business`, `return`
   * (`return` = the original URL the visitor requested, so your page can
   * redirect back after the subscription is regularized).
   */
  redirect?: string | ((access: AccessResult, req: Request) => string);
  /** Redirect status code. Default 302. */
  redirectStatus?: 301 | 302 | 303 | 307 | 308;

  /**
   * Allow the request when the identifier is missing (instead of 400).
   * Useful on public routes where the code is optional.
   */
  optional?: boolean;
}

function extractIdentifier(req: Request, options: ActiveClientOptions): string | undefined {
  if (options.source === "fn" || options.extract) {
    return options.extract?.(req);
  }
  switch (options.source ?? "header") {
    case "query":
      return (req.query[options.queryName ?? "client"] as string) ?? undefined;
    case "param":
      return (req.params[options.paramName ?? "clientId"] as string) ?? undefined;
    case "cookie": {
      const name = options.cookieName ?? "sas_client";
      const raw = req.headers.cookie ?? "";
      const hit = raw
        .split(";")
        .map((p) => p.trim())
        .find((p) => p.startsWith(`${name}=`));
      return hit ? decodeURIComponent(hit.slice(name.length + 1)) : undefined;
    }
    case "header":
    default:
      return (req.headers[options.headerName ?? "x-client-id"] as string) ?? undefined;
  }
}

/** Builds the suspension-redirect URL with context query params. */
function buildRedirectUrl(
  access: AccessResult,
  req: Request,
  target: string
): string {
  const url = new URL(target, `http://${req.headers.host ?? "localhost"}`);
  url.searchParams.set("status", access.status);
  url.searchParams.set("reason", access.reason);
  if (access.plan) url.searchParams.set("plan", String(access.plan));
  if (access.daysUntilSuspension > 0) {
    url.searchParams.set("days", String(access.daysUntilSuspension));
  }
  const business = access.clientId ?? "";
  if (business) url.searchParams.set("business", business);
  // Where the visitor was heading — so your page can bounce them back.
  const original = `${req.originalUrl || req.url}`;
  if (!url.searchParams.has("return")) url.searchParams.set("return", original);
  return url.toString();
}

/**
 * Express middleware: allows the request ONLY when the business (identified
 * by **your code**, RUC, email or SAS id) has an active subscription.
 *
 * **API style** (default) — denied → JSON `402`:
 * ```ts
 * app.get("/api/datos",
 *   activeClient(sas, { source: "header", headerName: "x-business" }),
 *   (req, res) => res.json({ ok: true, business: req.sasAccess?.clientName }));
 * ```
 *
 * **Browser / captive-portal style** — denied → **redirect** to your
 * suspension page (the visitor's original URL comes back as `?return=`):
 * ```ts
 * app.get("/cliente/*",
 *   activeClient(sas, {
 *     source: "query",
 *     queryName: "negocio",              // ?negocio=NEG-1042
 *     redirect: "/portal/suspendido",    // or (access) => `https://pagos…/?c=${access.clientId}`
 *   }),
 *   handleClientArea);
 * ```
 *
 * On success the decision is stored in `req.sasAccess`.
 */
export function activeClient(sas: SasClient, options: ActiveClientOptions = {}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identifier = extractIdentifier(req, options);
      if (!identifier) {
        if (options.optional) {
          next();
          return;
        }
        if (options.redirect) {
          res.redirect(
            options.redirectStatus ?? 302,
            buildRedirectUrl(
              {
                allowed: false,
                status: "missing_identifier",
                reason: "no_business_code_in_request",
                graceDays: 0,
                daysUntilSuspension: 0,
              },
              req,
              typeof options.redirect === "function"
                ? options.redirect(
                    {
                      allowed: false,
                      status: "missing_identifier",
                      reason: "no_business_code_in_request",
                      graceDays: 0,
                      daysUntilSuspension: 0,
                    },
                    req
                  )
                : options.redirect
            )
          );
          return;
        }
        res.status(400).json({
          error: { code: "missing_client", message: "Business identifier missing from request" },
        });
        return;
      }

      const access = await sas.checkAccess(identifier, options.planCode);
      req.sasAccess = access;

      if (!access.allowed) {
        if (options.redirect) {
          const target =
            typeof options.redirect === "function" ? options.redirect(access, req) : options.redirect;
          res.redirect(options.redirectStatus ?? 302, buildRedirectUrl(access, req, target));
          return;
        }
        const status = options.deniedStatus ?? 402;
        const body =
          options.deniedBody?.(access) ??
          {
            error: {
              code: access.status === "grace" ? "grace_period" : "service_suspended",
              message:
                access.status === "grace"
                  ? `Subscription in grace period — ${access.daysUntilSuspension} day(s) left before suspension`
                  : "Service suspended — please regularize your subscription",
              access,
            },
          };
        res.status(status).json(body);
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Standalone helper for non-Express frameworks (Fastify, Koa, bare http…):
 * performs the same check and either returns `null` (allowed) or the
 * redirect URL to use.
 *
 * ```ts
 * const url = await redirectToSuspension(sas, req.query.negocio, {
 *   redirect: "/suspendido",
 * });
 * if (url) return res.redirect(url);
 * ```
 */
export async function redirectToSuspension(
  sas: SasClient,
  identifier: string | undefined,
  options: Pick<ActiveClientOptions, "redirect" | "planCode"> & { req?: Request }
): Promise<string | null> {
  if (!options.redirect) throw new Error("redirectToSuspension requires options.redirect");
  if (!identifier) {
    const target = typeof options.redirect === "function"
      ? options.redirect(
          { allowed: false, status: "missing_identifier", reason: "no_business_code_in_request", graceDays: 0, daysUntilSuspension: 0 },
          options.req as Request
        )
      : options.redirect;
    return buildRedirectUrl(
      { allowed: false, status: "missing_identifier", reason: "no_business_code_in_request", graceDays: 0, daysUntilSuspension: 0 },
      options.req ?? ({ headers: {}, originalUrl: "/", url: "/" } as Request),
      target
    );
  }
  const access = await sas.checkAccess(identifier, options.planCode);
  if (access.allowed) return null;
  const target = typeof options.redirect === "function" ? options.redirect(access, options.req as Request) : options.redirect;
  return buildRedirectUrl(access, options.req ?? ({ headers: {}, originalUrl: "/", url: "/" } as Request), target);
}
