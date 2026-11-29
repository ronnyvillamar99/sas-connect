/** Types mirroring SAS Platform's integrations API (see docs/API.md). */

export interface SasClientOptions {
  /** API key of your application (`sas_…`). */
  apiKey: string;
  /** Platform base URL. Default: http://localhost:4000 */
  baseUrl?: string;
  /** Request timeout in ms. Default: 10000 */
  timeoutMs?: number;
}

export interface AccessResult {
  allowed: boolean;
  /** active | grace | suspended | cancelled | no_subscription | unknown_client */
  status: string;
  reason: string;
  clientId?: string;
  clientName?: string;
  plan?: string | null;
  graceDays: number;
  /** Only > 0 while in grace: days left before the automatic cut. */
  daysUntilSuspension: number;
  nextInvoiceDate?: string | null;
  subscriptionId?: string;
}

export interface SasPlan {
  _id: string;
  name: string;
  code: string;
  description?: string;
  price: number;
  currency: string;
  billingCycle: "monthly" | "quarterly" | "semiannual" | "annual";
  graceDays: number;
  trialDays: number;
  features: string[];
  limits?: Record<string, number>;
}

export interface SasClientInfo {
  id: string;
  businessName: string;
  rucOrCedula: string;
  email?: string;
  address?: string;
  postalCode?: string;
  city?: string;
  status: string;
}

export interface SasClientRecord {
  id: string;
  businessName: string;
  rucOrCedula: string;
  email?: string;
  externalId?: string | null;
  subscriptionId: string;
  plan: string | null;
  planCode: string | null;
  price: number | null;
  currency: string | null;
  billingCycle: string | null;
  subscriptionStatus: string;
  nextInvoiceDate: string;
  access: boolean;
}

/** One business (negocio) of YOUR application with all the IDs you need. */
export interface SasBusiness {
  /** Your application's code for this business (e.g. `NEG-1042`). `null` if unset. */
  businessId: string | null;
  /** SAS internal client id. */
  clientId: string;
  /** Direct target for suspend/resume (also reachable via `businessId`). */
  subscriptionId: string;
  businessName: string;
  rucOrCedula: string;
  email?: string | null;
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  clientStatus: string;
  plan: string | null;
  planCode: string | null;
  price: number | null;
  currency: string | null;
  billingCycle: string | null;
  graceDays: number | null;
  subscriptionStatus: string;
  nextInvoiceDate: string;
  startDate: string;
  billingDay: number;
  access: boolean;
  accessReason: string;
}

/** One row for `sas.syncBusinesses()` — your business list, keyed by YOUR id. */
export interface BusinessSyncRow {
  /** Your primary key: UUID (`550e8400-e29b-41d4-a716-446655440000`), ULID, prefixed id… ≤128 chars. */
  externalId: string;
  businessName: string;
  /** Unique per client. */
  rucOrCedula: string;
  tradeName?: string;
  email?: string;
  phone?: string;
  address?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  notes?: string;
  status?: "active" | "inactive";
}

export interface BusinessSyncResult {
  ok: boolean;
  received: number;
  valid: number;
  created: number;
  updated: number;
  pruned: number;
  errors: Array<{ index: number; externalId?: string; message: string }>;
  totalErrors: number;
}

export interface SasBusinessDetail {
  business: {
    businessId: string | null;
    clientId: string;
    businessName: string;
    tradeName?: string | null;
    rucOrCedula: string;
    email?: string | null;
    phone?: string | null;
    address: string;
    postalCode: string;
    city?: string | null;
    country?: string | null;
    status: string;
  };
  subscriptions: Array<{
    subscriptionId: string;
    plan: string;
    planCode: string;
    price: number;
    currency: string;
    status: string;
    startDate: string;
    nextInvoiceDate: string;
    access: AccessResult;
  }>;
  invoices: Array<Record<string, unknown>>;
}

export interface SasEvent {
  event: string;
  timestamp: string;
  data: Record<string, unknown>;
}

export class SasError extends Error {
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
