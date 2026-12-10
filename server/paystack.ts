import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Database,
  DbPaymentPurpose,
  DbSubscriptionPlan,
  Json,
} from '../src/lib/supabase/database.types.js';

/**
 * Server-Only Paystack Payment Gateway Module (Test Mode Enforced)
 *
 * Security invariants:
 * - Paystack is the sole payment provider for OpportunityScout AI.
 * - Secret keys (PAYSTACK_SECRET_KEY, PAYSTACK_WEBHOOK_SECRET) live strictly in Express process.env.
 * - While PAYSTACK_MODE !== 'live' (default 'test'), any live key (sk_live_*) is rejected
 *   to guarantee no accidental live charges during development.
 * - Pricing is derived exclusively from the server-side PAYSTACK_CATALOG (never from client bodies).
 * - Subscriptions and premium reports are activated ONLY AFTER server-side verification confirms
 *   status === 'success', expected amount, currency, user ownership, and transaction domain.
 * - Webhook handling verifies HMAC-SHA512 over raw request bytes via crypto.timingSafeEqual
 *   and remains disabled by default until PAYSTACK_WEBHOOK_ENABLED="true" is explicitly set.
 */

const PAYSTACK_API_BASE = 'https://api.paystack.co';
export const PAYSTACK_REFERENCE_PATTERN = /^[a-zA-Z0-9._-]{6,120}$/;

export type PaystackMode = 'test' | 'live';
export type PaystackCatalogItemId = 'investor_premium' | 'investor_enterprise' | 'premium_report';

export interface PaystackCatalogItem {
  id: PaystackCatalogItemId;
  label: string;
  purpose: DbPaymentPurpose;
  planCode?: Exclude<DbSubscriptionPlan, 'free'>;
  amountMinor: number;
  currency: 'NGN';
  billingInterval: 'monthly' | 'one_time';
}

export const PAYSTACK_CATALOG: Readonly<Record<PaystackCatalogItemId, PaystackCatalogItem>> = {
  investor_premium: {
    id: 'investor_premium',
    label: 'Investor Premium Subscription',
    purpose: 'subscription',
    planCode: 'investor_premium',
    amountMinor: 2_500_000, // ₦25,000.00/month (in kobo)
    currency: 'NGN',
    billingInterval: 'monthly',
  },
  investor_enterprise: {
    id: 'investor_enterprise',
    label: 'Investor Enterprise Subscription',
    purpose: 'subscription',
    planCode: 'investor_enterprise',
    amountMinor: 10_000_000, // ₦100,000.00/month institutional tier (in kobo)
    currency: 'NGN',
    billingInterval: 'monthly',
  },
  premium_report: {
    id: 'premium_report',
    label: 'Premium Opportunity Due-Diligence Report',
    purpose: 'premium_report',
    amountMinor: 1_500_000, // ₦15,000.00 one-time report unlock (in kobo)
    currency: 'NGN',
    billingInterval: 'one_time',
  },
} as const;

export interface PaystackStatus {
  provider: 'paystack';
  mode: PaystackMode;
  isConfigured: boolean;
  livePaymentsEnabled: boolean;
  webhookEnabled: boolean;
  testKeyValid: boolean;
}

export interface PaystackVerifiedTransaction {
  reference: string;
  status: string;
  domain: string;
  amount: number;
  currency: string;
  paid_at?: string | null;
  customer?: {
    email?: string;
    customer_code?: string;
  };
  metadata?: {
    user_id?: string;
    item_id?: string;
    purpose?: string;
    plan_code?: string;
    opportunity_id?: string | null;
  };
}

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return (
    trimmed.length === 0 ||
    trimmed.includes('YOUR_PAYSTACK') ||
    trimmed.includes('MY_PAYSTACK')
  );
}

export function getPaystackMode(): PaystackMode {
  return process.env.PAYSTACK_MODE?.trim().toLowerCase() === 'live' ? 'live' : 'test';
}

export function isPaystackWebhookEnabled(): boolean {
  return process.env.PAYSTACK_WEBHOOK_ENABLED?.trim().toLowerCase() === 'true';
}

/**
 * Resolves the server-side Paystack secret key and enforces Test Mode boundaries.
 * Rejects sk_live_* keys whenever PAYSTACK_MODE is not explicitly 'live'.
 */
export function resolvePaystackSecretKey(
  rawKey = process.env.PAYSTACK_SECRET_KEY,
  mode: PaystackMode = getPaystackMode()
): { key: string } | { error: string; status: number } {
  if (isPlaceholder(rawKey)) {
    return {
      error: 'Paystack Test Mode secret key is not configured on the server yet.',
      status: 503,
    };
  }

  const trimmed = rawKey!.trim();
  if (mode === 'test' && trimmed.startsWith('sk_live_')) {
    return {
      error: 'Live Paystack keys are blocked while PAYSTACK_MODE is set to test. Use an sk_test_ key.',
      status: 403,
    };
  }

  if (mode === 'test' && !trimmed.startsWith('sk_test_')) {
    return {
      error: 'Invalid Paystack Test Mode key format. Expected a test secret key (sk_test_...).',
      status: 400,
    };
  }

  return { key: trimmed };
}

export function getPaystackStatus(): PaystackStatus {
  const mode = getPaystackMode();
  const resolved = resolvePaystackSecretKey(process.env.PAYSTACK_SECRET_KEY, mode);
  const isConfigured = 'key' in resolved;

  return {
    provider: 'paystack',
    mode,
    isConfigured,
    livePaymentsEnabled: mode === 'live' && isConfigured,
    webhookEnabled: isPaystackWebhookEnabled(),
    testKeyValid: mode === 'test' && isConfigured,
  };
}

export function isValidPaystackReference(reference: string): boolean {
  return PAYSTACK_REFERENCE_PATTERN.test(reference);
}

export function generatePaystackReference(purpose: DbPaymentPurpose): string {
  const prefix = purpose === 'premium_report' ? 'OSA_RPT' : 'OSA_SUB';
  const rand = crypto.randomBytes(8).toString('hex');
  return `${prefix}_${Date.now()}_${rand}`;
}

/**
 * Verifies the Paystack x-paystack-signature header (HMAC-SHA512 over raw request body)
 * using constant-time comparison to prevent timing attacks.
 */
export function verifyPaystackWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secret = process.env.PAYSTACK_WEBHOOK_SECRET || process.env.PAYSTACK_SECRET_KEY
): boolean {
  if (!signatureHeader || isPlaceholder(secret)) {
    return false;
  }

  const normalizedSig = signatureHeader.trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(normalizedSig)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha512', secret!.trim())
    .update(rawBody)
    .digest('hex');

  const actualBuf = Buffer.from(normalizedSig, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Pure server-side verification gate ensuring a Paystack transaction cannot activate
 * a subscription or unlock a premium report unless status, domain, ownership,
 * amount, and currency all strictly match server expectations.
 */
export function validatePaystackTransactionForActivation(params: {
  transaction: PaystackVerifiedTransaction;
  expectedUserId: string;
  expectedItem: PaystackCatalogItem;
  expectedMode: PaystackMode;
}): { ok: true } | { ok: false; reason: string } {
  const { transaction, expectedUserId, expectedItem, expectedMode } = params;

  if (transaction.status !== 'success') {
    return {
      ok: false,
      reason: `Payment has not succeeded (status: ${transaction.status || 'unknown'}).`,
    };
  }

  if (expectedMode === 'test' && transaction.domain !== 'test') {
    return {
      ok: false,
      reason: 'Non-test Paystack transaction rejected while Test Mode is enforced.',
    };
  }

  if (transaction.metadata?.user_id !== expectedUserId) {
    return {
      ok: false,
      reason: 'Payment reference does not belong to the authenticated account.',
    };
  }

  if (transaction.metadata?.purpose !== expectedItem.purpose) {
    return {
      ok: false,
      reason: 'Payment purpose mismatch.',
    };
  }

  if ((transaction.currency || '').toUpperCase() !== expectedItem.currency.toUpperCase()) {
    return {
      ok: false,
      reason: `Currency mismatch: expected ${expectedItem.currency}, received ${transaction.currency}.`,
    };
  }

  if (typeof transaction.amount !== 'number' || transaction.amount < expectedItem.amountMinor) {
    return {
      ok: false,
      reason: 'Verified payment amount is lower than the required server-side price.',
    };
  }

  return { ok: true };
}

/**
 * Initializes a Paystack Test Mode transaction server-side using catalog pricing
 * and records a pending payment_records entry before returning the checkout authorization URL.
 */
export async function initializePaystackTransaction(params: {
  userId: string;
  email: string;
  itemId: PaystackCatalogItemId;
  opportunityId?: string | null;
  callbackUrl?: string;
  adminSupabase: SupabaseClient<Database> | null;
}): Promise<
  | {
      reference: string;
      authorizationUrl: string;
      accessCode: string;
      amountMinor: number;
      currency: string;
      mode: PaystackMode;
    }
  | { error: string; status: number }
> {
  const mode = getPaystackMode();
  const keyResult = resolvePaystackSecretKey(process.env.PAYSTACK_SECRET_KEY, mode);
  if ('error' in keyResult) {
    return keyResult;
  }

  const item = PAYSTACK_CATALOG[params.itemId];
  if (!item) {
    return { error: 'Unknown Paystack billing item.', status: 400 };
  }

  const reference = generatePaystackReference(item.purpose);

  const response = await fetch(`${PAYSTACK_API_BASE}/transaction/initialize`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${keyResult.key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: params.email,
      amount: item.amountMinor,
      currency: item.currency,
      reference,
      callback_url: params.callbackUrl,
      metadata: {
        user_id: params.userId,
        item_id: item.id,
        purpose: item.purpose,
        plan_code: item.planCode ?? null,
        opportunity_id: params.opportunityId ?? null,
      },
    }),
  });

  const payload = (await response.json()) as {
    status?: boolean;
    message?: string;
    data?: { authorization_url?: string; access_code?: string; reference?: string };
  };

  if (!response.ok || !payload.status || !payload.data?.authorization_url) {
    return {
      error: payload.message || 'Unable to initialize Paystack transaction.',
      status: 502,
    };
  }

  if (params.adminSupabase) {
    await params.adminSupabase.from('payment_records').insert({
      user_id: params.userId,
      opportunity_id: params.opportunityId ?? null,
      provider: 'paystack',
      purpose: item.purpose,
      provider_reference: reference,
      amount_minor: item.amountMinor,
      currency: item.currency,
      status: 'pending',
      metadata: {
        item_id: item.id,
        plan_code: item.planCode ?? null,
        mode,
      } as unknown as Json,
    });
  }

  return {
    reference,
    authorizationUrl: payload.data.authorization_url,
    accessCode: payload.data.access_code ?? '',
    amountMinor: item.amountMinor,
    currency: item.currency,
    mode,
  };
}

/**
 * Verifies a Paystack transaction directly with Paystack's Verify API server-side.
 */
export async function fetchVerifiedPaystackTransaction(
  reference: string
): Promise<{ transaction: PaystackVerifiedTransaction; mode: PaystackMode } | { error: string; status: number }> {
  if (!isValidPaystackReference(reference)) {
    return { error: 'Invalid Paystack payment reference format.', status: 400 };
  }

  const mode = getPaystackMode();
  const keyResult = resolvePaystackSecretKey(process.env.PAYSTACK_SECRET_KEY, mode);
  if ('error' in keyResult) {
    return keyResult;
  }

  const response = await fetch(
    `${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${keyResult.key}`,
      },
    }
  );

  const payload = (await response.json()) as {
    status?: boolean;
    message?: string;
    data?: PaystackVerifiedTransaction;
  };

  if (!response.ok || !payload.status || !payload.data) {
    return {
      error: payload.message || 'Unable to verify Paystack transaction.',
      status: 502,
    };
  }

  return { transaction: payload.data, mode };
}

/**
 * Reconciles a verified Paystack transaction into Supabase PostgreSQL via adminSupabase.
 * Activates subscriptions ONLY after validatePaystackTransactionForActivation passes.
 */
export async function reconcileVerifiedPaystackTransaction(params: {
  transaction: PaystackVerifiedTransaction;
  expectedUserId: string;
  mode: PaystackMode;
  webhookEventId?: string | null;
  adminSupabase: SupabaseClient<Database> | null;
}): Promise<
  | {
      verified: true;
      reference: string;
      purpose: DbPaymentPurpose;
      planCode: DbSubscriptionPlan | null;
      activated: boolean;
    }
  | { error: string; status: number }
> {
  const rawItemId = params.transaction.metadata?.item_id as PaystackCatalogItemId | undefined;
  if (!rawItemId || !(rawItemId in PAYSTACK_CATALOG)) {
    return { error: 'Unrecognized Paystack catalog item in transaction metadata.', status: 400 };
  }

  const expectedItem = PAYSTACK_CATALOG[rawItemId];
  const validation = validatePaystackTransactionForActivation({
    transaction: params.transaction,
    expectedUserId: params.expectedUserId,
    expectedItem,
    expectedMode: params.mode,
  });

  if (!validation.ok) {
    return { error: validation.reason, status: 402 };
  }

  const now = new Date();
  const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  let subscriptionId: string | null = null;

  if (params.adminSupabase) {
    if (expectedItem.purpose === 'subscription' && expectedItem.planCode) {
      const { data: existingSub } = await params.adminSupabase
        .from('subscriptions')
        .select('id')
        .eq('user_id', params.expectedUserId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingSub?.id) {
        await params.adminSupabase
          .from('subscriptions')
          .update({
            plan_code: expectedItem.planCode,
            status: 'active',
            provider: 'paystack',
            provider_customer_code: params.transaction.customer?.customer_code ?? null,
            current_period_start: now.toISOString(),
            current_period_end: periodEnd.toISOString(),
            cancel_at_period_end: false,
            canceled_at: null,
          })
          .eq('id', existingSub.id);
        subscriptionId = existingSub.id;
      } else {
        const { data: createdSub } = await params.adminSupabase
          .from('subscriptions')
          .insert({
            user_id: params.expectedUserId,
            plan_code: expectedItem.planCode,
            status: 'active',
            provider: 'paystack',
            provider_customer_code: params.transaction.customer?.customer_code ?? null,
            current_period_start: now.toISOString(),
            current_period_end: periodEnd.toISOString(),
          })
          .select('id')
          .single();
        subscriptionId = createdSub?.id ?? null;
      }
    }

    await params.adminSupabase.from('payment_records').upsert(
      {
        user_id: params.expectedUserId,
        subscription_id: subscriptionId,
        opportunity_id: params.transaction.metadata?.opportunity_id ?? null,
        provider: 'paystack',
        purpose: expectedItem.purpose,
        provider_reference: params.transaction.reference,
        webhook_event_id: params.webhookEventId ?? null,
        amount_minor: params.transaction.amount,
        currency: params.transaction.currency.toUpperCase(),
        status: 'succeeded',
        paid_at: params.transaction.paid_at || now.toISOString(),
        metadata: {
          item_id: expectedItem.id,
          plan_code: expectedItem.planCode ?? null,
          domain: params.transaction.domain,
        } as unknown as Json,
      },
      { onConflict: 'provider_reference' }
    );
  }

  return {
    verified: true,
    reference: params.transaction.reference,
    purpose: expectedItem.purpose,
    planCode: expectedItem.planCode ?? null,
    activated: true,
  };
}
