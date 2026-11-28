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
   * How to identify the client in the incoming request:
   *  - `header`: read `headerName` (default `x-client-id`) — id, RUC or email
   *  - `query`: read `queryName` (default `client`)
   *  - `param`: read `paramName` (default `clientId`) from route params
   *  - `fn`: custom extractor
   */
  source?: "header" | "query" | "param" | "fn";
  headerName?: string;
  queryName?: string;
  paramName?: string;
  extract?: (req: Request) => string | undefined;
  /** Plan code to restrict the check to (optional). */
  planCode?: string;
  /** HTTP status when access is denied. Default 402 (Payment Required). */
  deniedStatus?: number;
  /** Custom body when access is denied. */
  deniedBody?: (access: AccessResult) => unknown;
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
    case "header":
    default:
      return (req.headers[options.headerName ?? "x-client-id"] as string) ?? undefined;
  }
}

/**
 * Express middleware that blocks the request unless the client (identified by
 * header/query/param) has an active subscription for this application.
 *
 * On success it stores the decision in `req.sasAccess`.
 *
 * ```ts
 * app.get("/api/reports",
 *   activeClient(sas, { source: "header", headerName: "x-tenant" }),
 *   (req, res) => res.json({ ok: true, client: req.sasAccess?.clientName }));
 * ```
 */
export function activeClient(sas: SasClient, options: ActiveClientOptions = {}) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const identifier = extractIdentifier(req, options);
      if (!identifier) {
        res.status(400).json({
          error: { code: "missing_client", message: "Client identifier missing from request" },
        });
        return;
      }

      const access = await sas.checkAccess(identifier, options.planCode);
      req.sasAccess = access;

      if (!access.allowed) {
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
