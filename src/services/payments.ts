import { getBearerAuthHeaders } from '../lib/supabase/client';
import type {
  DbPaymentPurpose,
  DbPaymentStatus,
  DbSubscriptionPlan,
  DbSubscriptionStatus,
} from '../lib/supabase/database.types';

/**
 * Paystack Client Service (Sole Payment Gateway — Browser Side)
 *
 * Security boundary:
 * - Communicates strictly with Express /api/payments/* endpoints using Bearer JWT auth.
 * - Never stores or references Paystack secret keys in browser code.
 * - Never calculates or trusts client-side payment amounts or activation status;
 *   all pricing and verification occur exclusively on the Express backend.
 */

export type PaymentProvider = 'paystack';
export type PaystackCatalogItemId = 'investor_premium' | 'investor_enterprise' | 'premium_report';

export type PaystackVerificationState =
  | 'succeeded'
  | 'pending'
  | 'failed'
  | 'cancelled'
  | 'invalid'
  | 'not_found'
  | 'auth_required'
  | 'unavailable';

export interface PaystackVerificationResult {
  verified: boolean;
  paymentStatus: PaystackVerificationState;
  reference: string;
  purpose: DbPaymentPurpose;
  planCode: DbSubscriptionPlan | null;
  itemLabel: string;
  amountMinor: number;
  currency: string;
  opportunityId: string | null;
  paidAt: string | null;
  activated: boolean;
  alreadyProcessed: boolean;
  message: string;
}

export interface PendingPaystackPayment {
  reference: string;
  itemId?: PaystackCatalogItemId;
  opportunityId?: string;
  savedAt: number;
}

export class PaystackVerificationError extends Error {
  readonly paymentStatus: PaystackVerificationState;
  readonly status?: number;
  readonly reference?: string;

  constructor(
    message: string,
    options: {
      paymentStatus: PaystackVerificationState;
      status?: number;
      reference?: string;
    }
  ) {
    super(message);
    this.name = 'PaystackVerificationError';
    this.paymentStatus = options.paymentStatus;
    this.status = options.status;
    this.reference = options.reference;
  }
}

export const PENDING_PAYSTACK_STORAGE_KEY = 'opportunityscout_pending_paystack_v1';
const PENDING_PAYSTACK_TTL_MS = 24 * 60 * 60 * 1000;
const PAYSTACK_REF_REGEX = /^[a-zA-Z0-9._-]{6,120}$/;

export function isValidPaystackReferenceFormat(reference: string | null | undefined): boolean {
  if (!reference || typeof reference !== 'string') return false;
  return PAYSTACK_REF_REGEX.test(reference.trim());
}

export function buildPaystackVerificationPath(reference: string): string {
  const cleaned = reference.trim();
  return `/pricing?reference=${encodeURIComponent(cleaned)}`;
}

export function savePendingPaystackPayment(params: {
  reference: string;
  itemId?: PaystackCatalogItemId;
  opportunityId?: string;
}): void {
  if (typeof window === 'undefined') return;
  const trimmed = params.reference.trim();
  if (!isValidPaystackReferenceFormat(trimmed)) return;
  try {
    const payload: PendingPaystackPayment = {
      reference: trimmed,
      itemId: params.itemId,
      opportunityId: params.opportunityId,
      savedAt: Date.now(),
    };
    window.sessionStorage.setItem(PENDING_PAYSTACK_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage unavailability
  }
}

export function getPendingPaystackPayment(): PendingPaystackPayment | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_PAYSTACK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingPaystackPayment>;
    if (!parsed || typeof parsed.reference !== 'string' || !isValidPaystackReferenceFormat(parsed.reference)) {
      window.sessionStorage.removeItem(PENDING_PAYSTACK_STORAGE_KEY);
      return null;
    }
    const savedAt = typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now();
    if (Date.now() - savedAt > PENDING_PAYSTACK_TTL_MS) {
      window.sessionStorage.removeItem(PENDING_PAYSTACK_STORAGE_KEY);
      return null;
    }
    return {
      reference: parsed.reference.trim(),
      itemId: parsed.itemId,
      opportunityId: parsed.opportunityId,
      savedAt,
    };
  } catch {
    return null;
  }
}

export function clearPendingPaystackPayment(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_PAYSTACK_STORAGE_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

export interface PaystackCatalogItem {
  id: PaystackCatalogItemId;
  label: string;
  purpose: DbPaymentPurpose;
  planCode?: Exclude<DbSubscriptionPlan, 'free'>;
  amountMinor: number;
  currency: string;
  billingInterval: 'monthly' | 'one_time';
}

export interface PaystackGatewayStatus {
  provider: 'paystack';
  mode: 'test' | 'live';
  isConfigured: boolean;
  livePaymentsEnabled: boolean;
  webhookEnabled: boolean;
  testKeyValid: boolean;
}

export interface BillingHistoryRecord {
  id: string;
  provider: 'paystack' | 'manual';
  purpose: DbPaymentPurpose;
  providerReference: string;
  amountMinor: number;
  currency: string;
  status: DbPaymentStatus;
  opportunityId: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface SubscriptionSummary {
  id: string;
  planCode: DbSubscriptionPlan;
  status: DbSubscriptionStatus;
  provider: 'paystack' | 'manual';
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export function formatPaystackAmount(amountMinor: number, currency = 'NGN'): string {
  const major = amountMinor / 100;
  const code = (currency || 'NGN').toUpperCase();
  if (code === 'NGN') {
    return `₦${major.toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;
  }
  if (code === 'USD') {
    return `$${major.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  }
  return `${code} ${major.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

export function isSafePaystackAuthorizationUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'checkout.paystack.com' || host.endsWith('.paystack.com') || host === 'paystack.com';
  } catch {
    return false;
  }
}

export async function fetchPaystackCatalog(): Promise<{
  provider: 'paystack';
  mode: 'test' | 'live';
  items: PaystackCatalogItem[];
}> {
  const res = await fetch('/api/payments/catalog', { cache: 'no-store' });
  if (!res.ok) {
    return {
      provider: 'paystack',
      mode: 'test',
      items: [
        {
          id: 'investor_premium',
          label: 'Investor Premium Subscription',
          purpose: 'subscription',
          planCode: 'investor_premium',
          amountMinor: 2_500_000,
          currency: 'NGN',
          billingInterval: 'monthly',
        },
        {
          id: 'investor_enterprise',
          label: 'Investor Enterprise Subscription',
          purpose: 'subscription',
          planCode: 'investor_enterprise',
          amountMinor: 10_000_000,
          currency: 'NGN',
          billingInterval: 'monthly',
        },
        {
          id: 'premium_report',
          label: 'Premium Opportunity Due-Diligence Report',
          purpose: 'premium_report',
          amountMinor: 1_500_000,
          currency: 'NGN',
          billingInterval: 'one_time',
        },
      ],
    };
  }
  return res.json();
}

export async function fetchPaystackGatewayStatus(): Promise<PaystackGatewayStatus> {
  const res = await fetch('/api/payments/status', { cache: 'no-store' });
  if (!res.ok) {
    return {
      provider: 'paystack',
      mode: 'test',
      isConfigured: false,
      livePaymentsEnabled: false,
      webhookEnabled: false,
      testKeyValid: false,
    };
  }
  return res.json();
}

export async function fetchCurrentSubscription(): Promise<SubscriptionSummary | null> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) return null;
  const res = await fetch('/api/payments/subscription', { headers, cache: 'no-store' });
  if (!res.ok) return null;
  const data = (await res.json()) as { subscription: SubscriptionSummary | null };
  return data.subscription;
}

export async function fetchBillingHistory(): Promise<BillingHistoryRecord[]> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) return [];
  const res = await fetch('/api/payments/history', { headers, cache: 'no-store' });
  if (!res.ok) return [];
  const data = (await res.json()) as { records: BillingHistoryRecord[] };
  return data.records ?? [];
}

export async function initializePaystackCheckout(params: {
  itemId: PaystackCatalogItemId;
  opportunityId?: string;
}): Promise<{
  reference: string;
  authorizationUrl: string;
  accessCode: string;
  amountMinor: number;
  currency: string;
  mode: 'test' | 'live';
}> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Please sign in to your account before starting a Paystack payment.');
  }
  const res = await fetch('/api/payments/paystack/initialize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Unable to initialize Paystack checkout.');
  }
  if (!isSafePaystackAuthorizationUrl(data.authorizationUrl)) {
    throw new Error('Received an unexpected Paystack checkout redirect URL.');
  }
  // Persist pending reference before leaving for Paystack so returning or signing back in
  // can reliably resume server-side payment verification.
  savePendingPaystackPayment({
    reference: data.reference,
    itemId: params.itemId,
    opportunityId: params.opportunityId,
  });
  return data;
}

export async function verifyPaystackPayment(reference: string): Promise<PaystackVerificationResult> {
  const trimmedRef = reference.trim();
  if (!isValidPaystackReferenceFormat(trimmedRef)) {
    throw new PaystackVerificationError(
      'Invalid payment reference format. Please check your transaction link or receipt.',
      {
        paymentStatus: 'invalid',
        status: 400,
        reference: trimmedRef,
      }
    );
  }

  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) {
    throw new PaystackVerificationError(
      'Please sign in to complete server-side verification of your Paystack payment.',
      {
        paymentStatus: 'auth_required',
        status: 401,
        reference: trimmedRef,
      }
    );
  }

  let res: Response;
  try {
    res = await fetch('/api/payments/paystack/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ reference: trimmedRef }),
      cache: 'no-store',
    });
  } catch {
    throw new PaystackVerificationError(
      'Unable to reach the payment verification server. Please check your connection and try again.',
      {
        paymentStatus: 'unavailable',
        status: 503,
        reference: trimmedRef,
      }
    );
  }

  const data = (await res.json().catch(() => ({}))) as Partial<PaystackVerificationResult> & {
    error?: string;
    paymentStatus?: PaystackVerificationState;
  };

  if (!res.ok) {
    const inferredStatus: PaystackVerificationState =
      data.paymentStatus ??
      (res.status === 401
        ? 'auth_required'
        : res.status === 404
        ? 'not_found'
        : res.status === 400 || res.status === 403
        ? 'invalid'
        : res.status === 502 || res.status === 503 || res.status === 504
        ? 'unavailable'
        : 'failed');

    throw new PaystackVerificationError(
      data.error || 'Payment verification failed.',
      {
        paymentStatus: inferredStatus,
        status: res.status,
        reference: trimmedRef,
      }
    );
  }

  return data as PaystackVerificationResult;
}
