/**
 * sas-connect — SAS Platform SDK for Node.js / TypeScript.
 *
 * ```ts
 * import { SasClient, activeClient, verifyWebhook } from "sas-connect";
 * ```
 */
export { SasClient } from "./client";
export { verifyWebhook } from "./client";
export { activeClient, redirectToSuspension, type ActiveClientOptions } from "./middleware";
export {
  SasError,
  type AccessResult,
  type BusinessSyncRow,
  type BusinessSyncResult,
  type SasClientOptions,
  type SasClientInfo,
  type SasClientRecord,
  type SasBusiness,
  type SasBusinessDetail,
  type SasPlan,
  type SasEvent,
} from "./types";
