import { getBearerAuthHeaders } from '../lib/supabase/client';
import type {
  DbPaymentPurpose,
  DbPaymentStatus,
  DbSubscriptionPlan,
  DbSubscriptionStatus,
} from '../lib/supabase/database.types';

import type {
  PaidCatalogItemId,
  PlanDisplayLabel,
  PlanLimits,
  PlanRoleCategory,
  SubscriptionPlanId,
} from '../lib/plans';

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
export type PaystackCatalogItemId = PaidCatalogItemId;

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
  itemId?: PaystackCatalogItemId;
  purpose: DbPaymentPurpose;
  planCode: DbSubscriptionPlan | null;
  planId?: SubscriptionPlanId | null;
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
  roleCategory?: PlanRoleCategory;
  purpose: DbPaymentPurpose;
  planCode?: Exclude<DbSubscriptionPlan, 'free'>;
  planId?: SubscriptionPlanId;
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
  itemId?: PaystackCatalogItemId | null;
  itemLabel?: string;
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
  planId?: SubscriptionPlanId | null;
  planLabel?: PlanDisplayLabel;
  planCode: DbSubscriptionPlan;
  status: DbSubscriptionStatus | 'expired';
  provider: 'paystack' | 'manual';
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt?: string | null;
  isActive?: boolean;
  isExpired?: boolean;
}

export interface UserEntitlements {
  planId: SubscriptionPlanId | null;
  planLabel: PlanDisplayLabel;
  isActiveSubscription: boolean;
  isExpired: boolean;
  limits: PlanLimits;
  unlockedReportOpportunityIds: string[];
}

export interface SubscriptionWithEntitlements {
  subscription: SubscriptionSummary | null;
  entitlements: UserEntitlements | null;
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
          roleCategory: 'investor',
          purpose: 'subscription',
          planCode: 'investor_premium',
          planId: 'investor_premium',
          amountMinor: 2_500_000,
          currency: 'NGN',
          billingInterval: 'monthly',
        },
        {
          id: 'investor_enterprise',
          label: 'Investor Enterprise Subscription',
          roleCategory: 'investor',
          purpose: 'subscription',
          planCode: 'investor_enterprise',
          planId: 'investor_enterprise',
          amountMinor: 10_000_000,
          currency: 'NGN',
          billingInterval: 'monthly',
        },
        {
          id: 'owner_starter',
          label: 'Owner Starter Subscription',
          roleCategory: 'owner',
          purpose: 'subscription',
          planCode: 'investor_premium',
          planId: 'owner_starter',
          amountMinor: 1_500_000,
          currency: 'NGN',
          billingInterval: 'monthly',
        },
        {
          id: 'owner_growth',
          label: 'Owner Growth Subscription',
          roleCategory: 'owner',
          purpose: 'subscription',
          planCode: 'investor_premium',
          planId: 'owner_growth',
          amountMinor: 3_500_000,
          currency: 'NGN',
          billingInterval: 'monthly',
        },
        {
          id: 'owner_enterprise',
          label: 'Owner Enterprise Subscription',
          roleCategory: 'owner',
          purpose: 'subscription',
          planCode: 'investor_enterprise',
          planId: 'owner_enterprise',
          amountMinor: 7_500_000,
          currency: 'NGN',
          billingInterval: 'monthly',
        },
        {
          id: 'premium_report',
          label: 'Premium Opportunity Report',
          roleCategory: 'investor',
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

export async function fetchSubscriptionWithEntitlements(): Promise<SubscriptionWithEntitlements> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) {
    return { subscription: null, entitlements: null };
  }
  const res = await fetch('/api/payments/subscription', { headers, cache: 'no-store' });
  if (!res.ok) {
    return { subscription: null, entitlements: null };
  }
  const data = (await res.json()) as SubscriptionWithEntitlements;
  return {
    subscription: data.subscription ?? null,
    entitlements: data.entitlements ?? null,
  };
}

export async function fetchCurrentSubscription(): Promise<SubscriptionSummary | null> {
  const data = await fetchSubscriptionWithEntitlements();
  return data.subscription;
}

export async function cancelCurrentSubscription(): Promise<{
  cancelled: boolean;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string | null;
  message: string;
}> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Please sign in to manage your subscription.');
  }
  const res = await fetch('/api/payments/subscription/cancel', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Unable to schedule subscription cancellation right now.');
  }
  return data;
}

export async function fetchBillingHistory(): Promise<BillingHistoryRecord[]> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) return [];
  const res = await fetch('/api/payments/history', { headers, cache: 'no-store' });
  if (!res.ok) return [];
  const data = (await res.json()) as { records: BillingHistoryRecord[] };
  return data.records ?? [];
}

export async function saveInvestorOpportunityViaApi(opportunityId: string): Promise<void> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Please sign in to save opportunities.');
  }
  const res = await fetch('/api/investor/saved-opportunities', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({ opportunityId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Unable to save this opportunity.');
  }
}

export async function unsaveInvestorOpportunityViaApi(opportunityId: string): Promise<void> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Please sign in to update saved opportunities.');
  }
  const res = await fetch(`/api/investor/saved-opportunities/${encodeURIComponent(opportunityId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Unable to remove saved opportunity.');
  }
}

export async function createInterestRequestViaApi(params: {
  opportunityId: string;
  ticketSize: string;
  message: string;
}): Promise<{ id: string; opportunityId: string; status: string }> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Please sign in as an Investor to express interest.');
  }
  const res = await fetch('/api/investor/interest-requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Unable to submit your interest request.');
  }
  return data;
}

export interface UnlockedPremiumReport {
  opportunityId: string;
  title: string;
  unlocked: boolean;
  permanentAccess: boolean;
  paymentReference: string | null;
  unlockedAt: string | null;
  executiveSummary: string;
  investmentThesis: string;
  riskConsiderations: string[];
  missingInformation: string[];
  reviewQuestions: string[];
  keyMetrics: { label: string; value: string }[];
  milestones: { phase?: string; title?: string; status: string; date: string }[];
  analysisDate: string | null;
  disclaimer: string;
}

export async function fetchUnlockedPremiumReport(
  opportunityId: string
): Promise<UnlockedPremiumReport> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Please sign in to access your unlocked Premium Opportunity Report.');
  }
  const res = await fetch(
    `/api/opportunities/${encodeURIComponent(opportunityId)}/premium-report`,
    {
      headers,
      cache: 'no-store',
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Premium Opportunity Report access is locked.');
  }
  return data as UnlockedPremiumReport;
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
