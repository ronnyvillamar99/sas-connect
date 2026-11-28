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
