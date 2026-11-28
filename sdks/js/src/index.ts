/**
 * sas-connect — SAS Platform SDK for Node.js / TypeScript.
 *
 * ```ts
 * import { SasClient, activeClient, verifyWebhook } from "sas-connect";
 * ```
 */
export { SasClient } from "./client";
export { verifyWebhook } from "./client";
export { activeClient, type ActiveClientOptions } from "./middleware";
export {
  SasError,
  type AccessResult,
  type SasClientOptions,
  type SasClientInfo,
  type SasClientRecord,
  type SasPlan,
  type SasEvent,
} from "./types";
