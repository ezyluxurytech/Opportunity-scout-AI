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
  return data;
}

export async function verifyPaystackPayment(reference: string): Promise<{
  verified: boolean;
  reference: string;
  purpose: DbPaymentPurpose;
  planCode: DbSubscriptionPlan | null;
  activated: boolean;
}> {
  const headers = await getBearerAuthHeaders();
  if (!headers.Authorization) {
    throw new Error('Please sign in to verify your Paystack payment.');
  }
  const res = await fetch('/api/payments/paystack/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({ reference }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Payment verification failed.');
  }
  return data;
}
