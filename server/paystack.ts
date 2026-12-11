import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Database,
  DbAccountRole,
  DbPaymentPurpose,
  DbSubscriptionPlan,
  DbSubscriptionStatus,
  Json,
} from '../src/lib/supabase/database.types.js';
import {
  extractPlanIdFromSubscriptionCode,
  getEffectiveLimitsForRole,
  getPlanDisplayLabel,
  isOwnerPlanId,
  isPaidInvestorPlanId,
  isSubscriptionPlanId,
  PLAN_BY_ID,
  SUBSCRIPTION_PERIOD_DAYS,
  type PaidCatalogItemId,
  type PlanDisplayLabel,
  type PlanLimits,
  type PlanRoleCategory,
  type SubscriptionPlanId,
} from '../src/lib/plans.js';

/**
 * Server-Only Paystack Payment Gateway Module (Test Mode Enforced)
 *
 * Security invariants:
 * - Paystack is the sole payment provider for OpportunityScout.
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
export type PaystackCatalogItemId = PaidCatalogItemId;

export interface PaystackCatalogItem {
  id: PaystackCatalogItemId;
  label: string;
  roleCategory: PlanRoleCategory;
  purpose: DbPaymentPurpose;
  planCode?: Exclude<DbSubscriptionPlan, 'free'>;
  planId?: SubscriptionPlanId;
  amountMinor: number;
  currency: 'NGN';
  billingInterval: 'monthly' | 'one_time';
}

export const PAYSTACK_CATALOG: Readonly<Record<PaystackCatalogItemId, PaystackCatalogItem>> = {
  investor_premium: {
    id: 'investor_premium',
    label: 'Investor Premium Subscription',
    roleCategory: 'investor',
    purpose: 'subscription',
    planCode: 'investor_premium',
    planId: 'investor_premium',
    amountMinor: PLAN_BY_ID.investor_premium.priceMinor, // ₦25,000.00/month (in kobo)
    currency: 'NGN',
    billingInterval: 'monthly',
  },
  investor_enterprise: {
    id: 'investor_enterprise',
    label: 'Investor Enterprise Subscription',
    roleCategory: 'investor',
    purpose: 'subscription',
    planCode: 'investor_enterprise',
    planId: 'investor_enterprise',
    amountMinor: PLAN_BY_ID.investor_enterprise.priceMinor, // ₦100,000.00/month (in kobo)
    currency: 'NGN',
    billingInterval: 'monthly',
  },
  owner_starter: {
    id: 'owner_starter',
    label: 'Owner Starter Subscription',
    roleCategory: 'owner',
    purpose: 'subscription',
    planCode: 'investor_premium', // Stored within 0001 subscription_plan enum; exact tier persisted in provider_subscription_code & payment metadata
    planId: 'owner_starter',
    amountMinor: PLAN_BY_ID.owner_starter.priceMinor, // ₦15,000.00/month (in kobo)
    currency: 'NGN',
    billingInterval: 'monthly',
  },
  owner_growth: {
    id: 'owner_growth',
    label: 'Owner Growth Subscription',
    roleCategory: 'owner',
    purpose: 'subscription',
    planCode: 'investor_premium',
    planId: 'owner_growth',
    amountMinor: PLAN_BY_ID.owner_growth.priceMinor, // ₦35,000.00/month (in kobo)
    currency: 'NGN',
    billingInterval: 'monthly',
  },
  owner_enterprise: {
    id: 'owner_enterprise',
    label: 'Owner Enterprise Subscription',
    roleCategory: 'owner',
    purpose: 'subscription',
    planCode: 'investor_enterprise',
    planId: 'owner_enterprise',
    amountMinor: PLAN_BY_ID.owner_enterprise.priceMinor, // ₦75,000.00/month (in kobo)
    currency: 'NGN',
    billingInterval: 'monthly',
  },
  premium_report: {
    id: 'premium_report',
    label: 'Premium Opportunity Report',
    roleCategory: 'investor',
    purpose: 'premium_report',
    amountMinor: 1_500_000, // ₦15,000.00 one-time per opportunity (in kobo)
    currency: 'NGN',
    billingInterval: 'one_time',
  },
} as const;

export interface RawSubscriptionRow {
  id: string;
  plan_code: DbSubscriptionPlan;
  status: DbSubscriptionStatus;
  provider: 'paystack' | 'manual';
  provider_subscription_code?: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  canceled_at?: string | null;
}

export type EffectiveSubscriptionStatus = DbSubscriptionStatus | 'expired';

export interface EffectiveSubscriptionState {
  planId: SubscriptionPlanId | null;
  planLabel: PlanDisplayLabel;
  dbPlanCode: DbSubscriptionPlan;
  status: EffectiveSubscriptionStatus | 'none';
  isActive: boolean;
  isExpired: boolean;
  limits: PlanLimits;
  subscription: {
    id: string;
    planId: SubscriptionPlanId | null;
    planLabel: PlanDisplayLabel;
    planCode: DbSubscriptionPlan;
    status: EffectiveSubscriptionStatus;
    provider: 'paystack' | 'manual';
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    canceledAt: string | null;
    isActive: boolean;
    isExpired: boolean;
  } | null;
}

/**
 * Resolves a user's authoritative active plan, expiration state, and usage limits
 * without requiring schema migrations beyond 0001–0004.
 */
export function resolveEffectiveSubscription(params: {
  subscriptionRow: RawSubscriptionRow | null;
  latestPaymentItemId?: string | null;
  userRole: DbAccountRole;
  nowMs?: number;
}): EffectiveSubscriptionState {
  const { subscriptionRow, latestPaymentItemId, userRole } = params;
  const nowMs = params.nowMs ?? Date.now();

  if (!subscriptionRow) {
    const fallbackPlanId: SubscriptionPlanId | null = userRole === 'owner' ? null : 'free';
    return {
      planId: fallbackPlanId,
      planLabel: getPlanDisplayLabel(fallbackPlanId, userRole),
      dbPlanCode: 'free',
      status: 'none',
      isActive: false,
      isExpired: false,
      limits: getEffectiveLimitsForRole(fallbackPlanId, userRole, false),
      subscription: null,
    };
  }

  const periodEndMs = subscriptionRow.current_period_end
    ? Date.parse(subscriptionRow.current_period_end)
    : Number.NaN;
  const pastPeriodEnd = !Number.isNaN(periodEndMs) && periodEndMs <= nowMs;
  const isActive = subscriptionRow.status === 'active' && !pastPeriodEnd;
  const isExpired =
    (subscriptionRow.status === 'active' ||
      subscriptionRow.status === 'canceled' ||
      subscriptionRow.status === 'past_due') &&
    pastPeriodEnd;

  const codePlanId = extractPlanIdFromSubscriptionCode(subscriptionRow.provider_subscription_code);
  const metaPlanId = isSubscriptionPlanId(latestPaymentItemId) ? latestPaymentItemId : null;

  let storedPlanId: SubscriptionPlanId | null = codePlanId ?? metaPlanId;
  if (!storedPlanId) {
    if (userRole === 'owner') {
      storedPlanId =
        subscriptionRow.plan_code === 'investor_enterprise'
          ? 'owner_enterprise'
          : subscriptionRow.plan_code === 'investor_premium'
          ? 'owner_starter'
          : null;
    } else {
      storedPlanId = subscriptionRow.plan_code;
    }
  }

  // Ensure role alignment so an investor record never claims an owner plan or vice versa
  if (userRole === 'owner' && storedPlanId && !isOwnerPlanId(storedPlanId)) {
    storedPlanId = null;
  } else if (userRole === 'investor' && storedPlanId && isOwnerPlanId(storedPlanId)) {
    storedPlanId = 'free';
  }

  const hasValidRolePlan =
    userRole === 'owner'
      ? Boolean(storedPlanId && isOwnerPlanId(storedPlanId))
      : userRole === 'investor'
      ? Boolean(storedPlanId && isPaidInvestorPlanId(storedPlanId))
      : Boolean(storedPlanId && storedPlanId !== 'free');

  const isEffectiveActive = isActive && hasValidRolePlan;

  const effectivePlanId: SubscriptionPlanId | null = isEffectiveActive
    ? storedPlanId
    : userRole === 'owner'
    ? null
    : 'free';

  const effectiveStatus: EffectiveSubscriptionStatus = isExpired ? 'expired' : subscriptionRow.status;
  const planLabel = getPlanDisplayLabel(effectivePlanId, userRole);
  const limits = getEffectiveLimitsForRole(effectivePlanId, userRole, isEffectiveActive);

  return {
    planId: effectivePlanId,
    planLabel,
    dbPlanCode: effectivePlanId ? PLAN_BY_ID[effectivePlanId].dbPlanCode : 'free',
    status: effectiveStatus,
    isActive: isEffectiveActive,
    isExpired,
    limits,
    subscription: {
      id: subscriptionRow.id,
      planId: effectivePlanId,
      planLabel,
      planCode: subscriptionRow.plan_code,
      status: effectiveStatus,
      provider: subscriptionRow.provider,
      currentPeriodStart: subscriptionRow.current_period_start,
      currentPeriodEnd: subscriptionRow.current_period_end,
      cancelAtPeriodEnd: subscriptionRow.cancel_at_period_end,
      canceledAt: subscriptionRow.canceled_at ?? null,
      isActive: isEffectiveActive,
      isExpired,
    },
  };
}

/**
 * Enforces role-to-plan matching and paid-investor eligibility for Premium Opportunity Reports.
 */
export function checkCatalogItemEligibility(params: {
  role: DbAccountRole;
  itemId: PaystackCatalogItemId;
  effectiveSubscription: EffectiveSubscriptionState;
}): { ok: true } | { ok: false; status: number; error: string; code: string } {
  const { role, itemId, effectiveSubscription } = params;
  const item = PAYSTACK_CATALOG[itemId];

  if (role === 'admin') {
    return { ok: true };
  }

  if (itemId === 'premium_report') {
    if (role !== 'investor') {
      return {
        ok: false,
        status: 403,
        code: 'ROLE_MISMATCH',
        error: 'Premium Opportunity Reports are available exclusively to Investor accounts with an active paid subscription.',
      };
    }
    const hasPaidInvestorSub =
      effectiveSubscription.isActive && isPaidInvestorPlanId(effectiveSubscription.planId);
    if (!hasPaidInvestorSub) {
      return {
        ok: false,
        status: 403,
        code: 'SUBSCRIPTION_REQUIRED',
        error:
          'An active Investor Premium (₦25,000/month) or Investor Enterprise (₦100,000/month) subscription is required before purchasing individual ₦15,000 Premium Opportunity Reports.',
      };
    }
    return { ok: true };
  }

  if (item.roleCategory === 'owner' && role !== 'owner') {
    return {
      ok: false,
      status: 403,
      code: 'ROLE_MISMATCH',
      error:
        'Opportunity Owner plans are only available to Opportunity Owner accounts. Select an Investor plan for your Investor account.',
    };
  }

  if (item.roleCategory === 'investor' && role !== 'investor') {
    return {
      ok: false,
      status: 403,
      code: 'ROLE_MISMATCH',
      error:
        'Investor subscription plans are only available to Investor accounts. Select an Opportunity Owner plan (Starter, Growth, or Enterprise) for your Owner account.',
    };
  }

  return { ok: true };
}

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
 * Resolves the Paystack webhook signing secret while enforcing Test Mode boundaries.
 * Rejects sk_live_* keys whenever PAYSTACK_MODE is not explicitly 'live'.
 */
export function resolvePaystackWebhookSecret(
  rawWebhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET,
  rawApiSecret = process.env.PAYSTACK_SECRET_KEY,
  mode: PaystackMode = getPaystackMode()
): { secret: string; mode: PaystackMode } | { error: string; status: number } {
  const candidate = !isPlaceholder(rawWebhookSecret) ? rawWebhookSecret!.trim() : rawApiSecret?.trim();
  if (isPlaceholder(candidate)) {
    return {
      error: 'Paystack webhook secret is not configured on the server.',
      status: 503,
    };
  }
  if (mode === 'test' && candidate!.startsWith('sk_live_')) {
    return {
      error: 'Live Paystack secrets are blocked for webhooks while PAYSTACK_MODE is set to test.',
      status: 403,
    };
  }
  return { secret: candidate!, mode };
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

  if (typeof transaction.amount !== 'number' || transaction.amount !== expectedItem.amountMinor) {
    return {
      ok: false,
      reason: 'Verified payment amount does not match the exact server-side NGN price.',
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

export type PaystackVerificationState =
  | 'succeeded'
  | 'pending'
  | 'failed'
  | 'cancelled'
  | 'invalid'
  | 'not_found'
  | 'unavailable';

export interface ReconciledPaystackResult {
  verified: boolean;
  paymentStatus: 'succeeded' | 'pending' | 'failed' | 'cancelled';
  reference: string;
  itemId: PaystackCatalogItemId;
  purpose: DbPaymentPurpose;
  planCode: DbSubscriptionPlan | null;
  planId: SubscriptionPlanId | null;
  itemLabel: string;
  amountMinor: number;
  currency: string;
  opportunityId: string | null;
  paidAt: string | null;
  activated: boolean;
  alreadyProcessed: boolean;
  message: string;
}

/**
 * Classifies a Paystack transaction status into a clear user-facing payment state.
 */
export function classifyPaystackTransactionStatus(
  rawStatus: string | undefined
): 'succeeded' | 'pending' | 'failed' | 'cancelled' {
  const normalized = (rawStatus || '').trim().toLowerCase();
  if (normalized === 'success') return 'succeeded';
  if (
    normalized === 'pending' ||
    normalized === 'ongoing' ||
    normalized === 'processing' ||
    normalized === 'queued'
  ) {
    return 'pending';
  }
  if (normalized === 'abandoned' || normalized === 'reversed' || normalized === 'cancelled') {
    return 'cancelled';
  }
  return 'failed';
}

/**
 * Verifies a Paystack transaction directly with Paystack's Verify API server-side.
 * Distinguishes invalid references (400), missing/expired transactions (404),
 * and Paystack gateway unavailability (502/503).
 */
export async function fetchVerifiedPaystackTransaction(
  reference: string
): Promise<
  | { transaction: PaystackVerifiedTransaction; mode: PaystackMode }
  | { error: string; status: number; paymentStatus: PaystackVerificationState }
> {
  if (!isValidPaystackReference(reference)) {
    return {
      error: 'Invalid Paystack payment reference format.',
      status: 400,
      paymentStatus: 'invalid',
    };
  }

  const mode = getPaystackMode();
  const keyResult = resolvePaystackSecretKey(process.env.PAYSTACK_SECRET_KEY, mode);
  if ('error' in keyResult) {
    return { ...keyResult, paymentStatus: 'unavailable' };
  }

  let response: globalThis.Response;
  try {
    response = await fetch(
      `${PAYSTACK_API_BASE}/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${keyResult.key}`,
        },
      }
    );
  } catch {
    return {
      error: 'Unable to reach Paystack verification service right now. Please try again shortly.',
      status: 503,
      paymentStatus: 'unavailable',
    };
  }

  const payload = (await response.json().catch(() => ({}))) as {
    status?: boolean;
    message?: string;
    data?: PaystackVerifiedTransaction;
  };

  if (!response.ok || !payload.status || !payload.data) {
    const msgLower = (payload.message || '').toLowerCase();
    const isNotFound =
      response.status === 404 ||
      msgLower.includes('not found') ||
      msgLower.includes('invalid transaction reference') ||
      msgLower.includes('could not find');
    if (isNotFound) {
      return {
        error: 'This Paystack transaction reference was not found or has expired.',
        status: 404,
        paymentStatus: 'not_found',
      };
    }

    return {
      error: payload.message || 'Unable to verify Paystack transaction right now.',
      status: response.status >= 500 ? 503 : 502,
      paymentStatus: 'unavailable',
    };
  }

  return { transaction: payload.data, mode };
}

export const ACTIVATION_CLAIM_LEASE_MS = 30_000;

interface StoredPaymentRecord {
  id: string;
  user_id: string;
  subscription_id: string | null;
  status: string;
  amount_minor: number;
  currency: string;
  purpose: DbPaymentPurpose;
  opportunity_id: string | null;
  paid_at: string | null;
  webhook_event_id: string | null;
  metadata?: Json | null;
  updated_at?: string | null;
}

function asMetaRecord(value: Json | null | undefined): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function extractPgErrorCode(result: unknown): { code?: string; message?: string } | null {
  if (!result || typeof result !== 'object' || !('error' in result)) return null;
  const err = (result as { error?: { code?: string; message?: string } | null }).error;
  return err ?? null;
}

function buildAlreadyProcessedResult(params: {
  reference: string;
  expectedItem: PaystackCatalogItem;
  amountMinor: number;
  currency: string;
  opportunityId: string | null;
  paidAt: string | null;
  activated: boolean;
  message?: string;
}): ReconciledPaystackResult {
  const { reference, expectedItem, amountMinor, currency, opportunityId, paidAt, activated, message } =
    params;
  return {
    verified: true,
    paymentStatus: 'succeeded',
    reference,
    itemId: expectedItem.id,
    purpose: expectedItem.purpose,
    planCode: expectedItem.planCode ?? null,
    planId: expectedItem.planId ?? null,
    itemLabel: expectedItem.label,
    amountMinor,
    currency,
    opportunityId,
    paidAt,
    activated,
    alreadyProcessed: true,
    message:
      message ??
      (expectedItem.purpose === 'premium_report'
        ? 'This payment was already verified and your Premium Opportunity Report is unlocked permanently for your account.'
        : `This payment was already verified and your ${expectedItem.label} is active.`),
  };
}

/**
 * Reconciles a verified Paystack transaction into Supabase PostgreSQL via adminSupabase.
 *
 * Security, Concurrency & Recovery Guarantees:
 * - Never activates a subscription or report unless Paystack status === 'success',
 *   transaction domain matches mode, ownership & account role match, and exact NGN amount/currency
 *   match server-side PAYSTACK_CATALOG.
 * - Concurrency-safe across distributed serverless instances: only ONE concurrent request may
 *   claim a payment row via conditional UPDATE (... WHERE status <> 'succeeded' RETURNING) or
 *   pure INSERT (enforcing PostgreSQL UNIQUE constraints on provider_reference & webhook_event_id).
 * - Interrupted reconciliation recovery: if subscription activation fails or crashes after the
 *   verified payment is recorded (status = 'succeeded', subscription_id IS NULL), subsequent retries
 *   claim recovery via Compare-And-Swap on (subscription_id IS NULL AND updated_at = $prev) and
 *   guard against period double-extension via subscriptions.provider_subscription_code matching.
 */
export async function reconcileVerifiedPaystackTransaction(params: {
  transaction: PaystackVerifiedTransaction;
  expectedUserId: string;
  expectedUserRole?: DbAccountRole;
  mode: PaystackMode;
  webhookEventId?: string | null;
  adminSupabase: SupabaseClient<Database> | null;
  activationClaimLeaseMs?: number;
}): Promise<
  | ReconciledPaystackResult
  | { error: string; status: number; paymentStatus: PaystackVerificationState }
> {
  const rawItemId = params.transaction.metadata?.item_id as PaystackCatalogItemId | undefined;
  if (!rawItemId || !(rawItemId in PAYSTACK_CATALOG)) {
    return {
      error: 'Unrecognized Paystack billing item in transaction metadata.',
      status: 400,
      paymentStatus: 'invalid',
    };
  }

  const expectedItem = PAYSTACK_CATALOG[rawItemId];
  const txOpportunityId = params.transaction.metadata?.opportunity_id ?? null;
  const leaseMs = params.activationClaimLeaseMs ?? ACTIVATION_CLAIM_LEASE_MS;

  // Verify transaction ownership BEFORE disclosing or updating any transaction state
  if (params.transaction.metadata?.user_id !== params.expectedUserId) {
    return {
      error: 'Payment reference does not belong to the authenticated account.',
      status: 403,
      paymentStatus: 'invalid',
    };
  }

  // Enforce strict Investor vs Opportunity Owner role separation (admin exempt)
  if (
    params.expectedUserRole &&
    params.expectedUserRole !== 'admin' &&
    expectedItem.roleCategory !== params.expectedUserRole
  ) {
    return {
      error: 'This Paystack billing item does not match the account category of the target user.',
      status: 403,
      paymentStatus: 'invalid',
    };
  }

  const selectColumns =
    'id, user_id, subscription_id, status, amount_minor, currency, purpose, opportunity_id, paid_at, webhook_event_id, metadata, updated_at';

  let existingRecord: StoredPaymentRecord | null = null;

  if (params.adminSupabase) {
    const { data: existingByRef } = await params.adminSupabase
      .from('payment_records')
      .select(selectColumns)
      .eq('provider_reference', params.transaction.reference)
      .maybeSingle();

    if (existingByRef) {
      if (existingByRef.user_id !== params.expectedUserId) {
        return {
          error: 'Payment reference does not belong to the authenticated account.',
          status: 403,
          paymentStatus: 'invalid',
        };
      }
      existingRecord = existingByRef as StoredPaymentRecord;
    }

    // Duplicate webhook delivery lookup
    if (!existingRecord && params.webhookEventId) {
      const { data: existingByWebhook } = await params.adminSupabase
        .from('payment_records')
        .select(selectColumns)
        .eq('webhook_event_id', params.webhookEventId)
        .maybeSingle();

      if (existingByWebhook) {
        if (existingByWebhook.user_id !== params.expectedUserId) {
          return {
            error: 'Webhook payment event does not belong to the expected user.',
            status: 403,
            paymentStatus: 'invalid',
          };
        }
        existingRecord = existingByWebhook as StoredPaymentRecord;
      }
    }

    // Cross-check initialized server-side record integrity (blocks purpose/item/amount/opportunity tampering)
    if (existingRecord) {
      const existingMeta = asMetaRecord(existingRecord.metadata);
      const recordedItemId = typeof existingMeta.item_id === 'string' ? existingMeta.item_id : null;
      if (
        existingRecord.purpose !== expectedItem.purpose ||
        existingRecord.amount_minor !== expectedItem.amountMinor ||
        (existingRecord.opportunity_id ?? null) !== (txOpportunityId ?? null) ||
        (recordedItemId && recordedItemId !== expectedItem.id)
      ) {
        return {
          error: 'Transaction metadata does not match the server-initialized payment record.',
          status: 400,
          paymentStatus: 'invalid',
        };
      }
    }

    // Inspect already-succeeded records: distinguish completed vs in-flight vs interrupted recovery
    if (existingRecord && existingRecord.status === 'succeeded') {
      const meta = asMetaRecord(existingRecord.metadata);
      const state = typeof meta.reconciliation_state === 'string' ? meta.reconciliation_state : null;
      const isSubscription = expectedItem.purpose === 'subscription' && Boolean(expectedItem.planCode);
      const isFullyReconciled =
        !isSubscription ||
        existingRecord.subscription_id !== null ||
        state === 'completed';

      if (isFullyReconciled) {
        // Safely attach webhook_event_id if a webhook arrives after interactive verification
        if (params.webhookEventId && !existingRecord.webhook_event_id) {
          await params.adminSupabase
            .from('payment_records')
            .update({ webhook_event_id: params.webhookEventId })
            .eq('id', existingRecord.id)
            .is('webhook_event_id', null);
        }
        return buildAlreadyProcessedResult({
          reference: params.transaction.reference,
          expectedItem,
          amountMinor: existingRecord.amount_minor,
          currency: existingRecord.currency,
          opportunityId: existingRecord.opportunity_id ?? txOpportunityId,
          paidAt: existingRecord.paid_at,
          activated: true,
        });
      }

      // Subscription payment is marked succeeded with subscription_id === null.
      // If another worker actively holds an unexpired claim lease, short-circuit without double-activating.
      const claimedAtMs =
        typeof meta.activation_claimed_at === 'string'
          ? Date.parse(meta.activation_claimed_at)
          : Number.NaN;
      const hasActiveInFlightClaim =
        state === 'activating' && !Number.isNaN(claimedAtMs) && Date.now() - claimedAtMs < leaseMs;

      if (hasActiveInFlightClaim) {
        return buildAlreadyProcessedResult({
          reference: params.transaction.reference,
          expectedItem,
          amountMinor: existingRecord.amount_minor,
          currency: existingRecord.currency,
          opportunityId: existingRecord.opportunity_id ?? txOpportunityId,
          paidAt: existingRecord.paid_at,
          activated: false,
          message: `Payment ${params.transaction.reference} is already being finalized by another verification request.`,
        });
      }
      // Otherwise (state === 'retry_required', stale lease, or interrupted write): fall through to CAS recovery!
    }
  }

  // Classify non-success Paystack statuses honestly without ever activating
  const classifiedStatus = classifyPaystackTransactionStatus(params.transaction.status);

  if (classifiedStatus === 'pending') {
    return {
      verified: false,
      paymentStatus: 'pending',
      reference: params.transaction.reference,
      itemId: expectedItem.id,
      purpose: expectedItem.purpose,
      planCode: expectedItem.planCode ?? null,
      planId: expectedItem.planId ?? null,
      itemLabel: expectedItem.label,
      amountMinor:
        typeof params.transaction.amount === 'number'
          ? params.transaction.amount
          : expectedItem.amountMinor,
      currency: (params.transaction.currency || expectedItem.currency).toUpperCase(),
      opportunityId: txOpportunityId,
      paidAt: null,
      activated: false,
      alreadyProcessed: false,
      message:
        'Your Paystack payment is still pending confirmation. Please wait a few moments and check status again.',
    };
  }

  if (classifiedStatus === 'cancelled' || classifiedStatus === 'failed') {
    if (params.adminSupabase) {
      const failedPayload = {
        user_id: params.expectedUserId,
        opportunity_id: txOpportunityId,
        provider: 'paystack' as const,
        purpose: expectedItem.purpose,
        provider_reference: params.transaction.reference,
        webhook_event_id: params.webhookEventId ?? existingRecord?.webhook_event_id ?? null,
        amount_minor:
          typeof params.transaction.amount === 'number'
            ? params.transaction.amount
            : expectedItem.amountMinor,
        currency: (params.transaction.currency || expectedItem.currency).toUpperCase(),
        status: 'failed' as const,
        metadata: {
          ...asMetaRecord(existingRecord?.metadata),
          item_id: expectedItem.id,
          plan_code: expectedItem.planCode ?? null,
          paystack_status: params.transaction.status,
          domain: params.transaction.domain,
        } as unknown as Json,
      };

      if (existingRecord) {
        // Never allow a late out-of-order failure event to downgrade a succeeded payment
        await params.adminSupabase
          .from('payment_records')
          .update({
            webhook_event_id: failedPayload.webhook_event_id,
            status: 'failed',
            metadata: failedPayload.metadata,
          })
          .eq('provider_reference', params.transaction.reference)
          .eq('user_id', params.expectedUserId)
          .neq('status', 'succeeded');
      } else {
        await params.adminSupabase.from('payment_records').insert(failedPayload);
      }
    }

    return {
      verified: false,
      paymentStatus: classifiedStatus,
      reference: params.transaction.reference,
      itemId: expectedItem.id,
      purpose: expectedItem.purpose,
      planCode: expectedItem.planCode ?? null,
      planId: expectedItem.planId ?? null,
      itemLabel: expectedItem.label,
      amountMinor:
        typeof params.transaction.amount === 'number'
          ? params.transaction.amount
          : expectedItem.amountMinor,
      currency: (params.transaction.currency || expectedItem.currency).toUpperCase(),
      opportunityId: txOpportunityId,
      paidAt: null,
      activated: false,
      alreadyProcessed: false,
      message:
        classifiedStatus === 'cancelled'
          ? 'Your Paystack payment was cancelled before completion. No charge was activated.'
          : 'Your Paystack payment failed and was not activated. Please try again with a different payment method.',
    };
  }

  // Status is 'success' — run full strict activation gate
  const validation = validatePaystackTransactionForActivation({
    transaction: params.transaction,
    expectedUserId: params.expectedUserId,
    expectedItem,
    expectedMode: params.mode,
  });

  if (!validation.ok) {
    return {
      error: validation.reason,
      status: 402,
      paymentStatus: 'failed',
    };
  }

  const now = new Date();
  const periodEnd = new Date(now.getTime() + SUBSCRIPTION_PERIOD_DAYS * 24 * 60 * 60 * 1000);
  const paidAtIso = existingRecord?.paid_at || params.transaction.paid_at || now.toISOString();
  const encodedSubCode = `plan:${expectedItem.id}:${params.transaction.reference}`;
  const needsSubscriptionActivation =
    expectedItem.purpose === 'subscription' && Boolean(expectedItem.planCode);
  const claimId = crypto.randomBytes(8).toString('hex');
  const prevUpdatedMs = existingRecord?.updated_at ? Date.parse(existingRecord.updated_at) : NaN;
  const claimMs =
    Number.isFinite(prevUpdatedMs) && prevUpdatedMs >= now.getTime()
      ? prevUpdatedMs + 1
      : now.getTime();
  const claimIso = new Date(claimMs).toISOString();
  const prevMeta = asMetaRecord(existingRecord?.metadata);
  const prevClaimId =
    typeof prevMeta.activation_claim_id === 'string' && prevMeta.activation_claim_id.length > 0
      ? prevMeta.activation_claim_id
      : null;
  const baseMeta: Record<string, unknown> = {
    ...prevMeta,
    item_id: expectedItem.id,
    plan_id: expectedItem.planId ?? null,
    plan_code: expectedItem.planCode ?? null,
    domain: params.transaction.domain,
  };
  const claimedMeta: Record<string, unknown> = {
    ...baseMeta,
    reconciliation_state: needsSubscriptionActivation ? 'activating' : 'completed',
    activation_claim_id: needsSubscriptionActivation ? claimId : null,
    activation_claimed_at: needsSubscriptionActivation ? claimIso : null,
  };

  if (params.adminSupabase) {
    const attemptConditionalPendingClaim = async (): Promise<
      'claimed' | 'lost_race' | { error: string; status: number }
    > => {
      const claimRes = await params.adminSupabase!
        .from('payment_records')
        .update({
          webhook_event_id: params.webhookEventId ?? existingRecord?.webhook_event_id ?? null,
          status: 'succeeded',
          paid_at: paidAtIso,
          metadata: claimedMeta as unknown as Json,
        })
        .eq('provider_reference', params.transaction.reference)
        .eq('user_id', params.expectedUserId)
        .neq('status', 'succeeded')
        .select('id');

      const claimErr = extractPgErrorCode(claimRes);
      if (claimErr?.code === '23505') {
        return 'lost_race';
      }
      if (claimErr) {
        return {
          error: 'Unable to claim payment record for reconciliation right now.',
          status: 503,
        };
      }
      const rows = (claimRes as { data?: unknown[] | null }).data;
      return Array.isArray(rows) && rows.length > 0 ? 'claimed' : 'lost_race';
    };

    if (existingRecord && existingRecord.status === 'succeeded') {
      // Path B: Interrupted reconciliation recovery — Compare-And-Swap on
      // (subscription_id IS NULL AND metadata->>activation_claim_id AND updated_at)
      let recoveryQuery = params.adminSupabase
        .from('payment_records')
        .update({
          webhook_event_id: params.webhookEventId ?? existingRecord.webhook_event_id ?? null,
          metadata: claimedMeta as unknown as Json,
        })
        .eq('id', existingRecord.id)
        .eq('user_id', params.expectedUserId)
        .is('subscription_id', null);

      if (prevClaimId) {
        recoveryQuery = recoveryQuery.eq('metadata->>activation_claim_id', prevClaimId);
      } else {
        recoveryQuery = recoveryQuery.is('metadata->>activation_claim_id', null);
      }

      if (existingRecord.updated_at) {
        recoveryQuery = recoveryQuery.eq('updated_at', existingRecord.updated_at);
      }

      const recoveryRes = await recoveryQuery.select('id');
      const recoveryErr = extractPgErrorCode(recoveryRes);
      const recoveredRows = (recoveryRes as { data?: unknown[] | null }).data;

      if (recoveryErr?.code === '23505' || !Array.isArray(recoveredRows) || recoveredRows.length === 0) {
        return buildAlreadyProcessedResult({
          reference: params.transaction.reference,
          expectedItem,
          amountMinor: params.transaction.amount,
          currency: params.transaction.currency.toUpperCase(),
          opportunityId: txOpportunityId,
          paidAt: paidAtIso,
          activated: false,
          message: `Payment ${params.transaction.reference} is already being finalized by another request.`,
        });
      }
      if (recoveryErr) {
        return {
          error: 'Unable to resume payment activation right now. Please retry shortly.',
          status: 503,
          paymentStatus: 'unavailable',
        };
      }
    } else if (existingRecord) {
      // Path A: Existing pending/failed payment record — atomic conditional UPDATE (status <> 'succeeded')
      const outcome = await attemptConditionalPendingClaim();
      if (typeof outcome === 'object') {
        return { error: outcome.error, status: outcome.status, paymentStatus: 'unavailable' };
      }
      if (outcome === 'lost_race') {
        return buildAlreadyProcessedResult({
          reference: params.transaction.reference,
          expectedItem,
          amountMinor: params.transaction.amount,
          currency: params.transaction.currency.toUpperCase(),
          opportunityId: txOpportunityId,
          paidAt: paidAtIso,
          activated: expectedItem.purpose === 'premium_report',
          message: `Payment ${params.transaction.reference} was already claimed and verified.`,
        });
      }
    } else {
      // Path C: No prior row — pure INSERT relying on UNIQUE (provider_reference) & UNIQUE (webhook_event_id)
      const insertRes = await params.adminSupabase
        .from('payment_records')
        .insert({
          user_id: params.expectedUserId,
          subscription_id: null,
          opportunity_id: txOpportunityId,
          provider: 'paystack',
          purpose: expectedItem.purpose,
          provider_reference: params.transaction.reference,
          webhook_event_id: params.webhookEventId ?? null,
          amount_minor: params.transaction.amount,
          currency: params.transaction.currency.toUpperCase(),
          status: 'succeeded',
          paid_at: paidAtIso,
          metadata: claimedMeta as unknown as Json,
        })
        .select('id')
        .single();

      const insertErr = extractPgErrorCode(insertRes);
      if (insertErr?.code === '23505') {
        // Race with either another concurrent verification OR concurrent initialize inserting a pending row
        const { data: racedRow } = await params.adminSupabase
          .from('payment_records')
          .select(selectColumns)
          .eq('provider_reference', params.transaction.reference)
          .maybeSingle();

        if (racedRow) {
          if (racedRow.user_id !== params.expectedUserId) {
            return {
              error: 'Payment reference does not belong to the authenticated account.',
              status: 403,
              paymentStatus: 'invalid',
            };
          }
          if (racedRow.status !== 'succeeded') {
            existingRecord = racedRow as StoredPaymentRecord;
            const outcome = await attemptConditionalPendingClaim();
            if (typeof outcome === 'object') {
              return { error: outcome.error, status: outcome.status, paymentStatus: 'unavailable' };
            }
            if (outcome === 'lost_race') {
              return buildAlreadyProcessedResult({
                reference: params.transaction.reference,
                expectedItem,
                amountMinor: params.transaction.amount,
                currency: params.transaction.currency.toUpperCase(),
                opportunityId: txOpportunityId,
                paidAt: paidAtIso,
                activated: expectedItem.purpose === 'premium_report',
                message: `Payment ${params.transaction.reference} was already claimed and verified.`,
              });
            }
          } else {
            return buildAlreadyProcessedResult({
              reference: params.transaction.reference,
              expectedItem,
              amountMinor: params.transaction.amount,
              currency: params.transaction.currency.toUpperCase(),
              opportunityId: txOpportunityId,
              paidAt: paidAtIso,
              activated: expectedItem.purpose === 'premium_report',
              message: `Payment ${params.transaction.reference} was already verified and activated.`,
            });
          }
        } else {
          return buildAlreadyProcessedResult({
            reference: params.transaction.reference,
            expectedItem,
            amountMinor: params.transaction.amount,
            currency: params.transaction.currency.toUpperCase(),
            opportunityId: txOpportunityId,
            paidAt: paidAtIso,
            activated: expectedItem.purpose === 'premium_report',
            message: `Payment ${params.transaction.reference} was already verified and activated.`,
          });
        }
      } else if (insertErr) {
        return {
          error: 'Unable to record verified Paystack payment right now. Please retry shortly.',
          status: 503,
          paymentStatus: 'unavailable',
        };
      }
    }

    // Exclusive claim acquired! Activate subscription safely with crash/failure recovery.
    if (needsSubscriptionActivation && expectedItem.planCode) {
      try {
        let subscriptionId: string | null = null;

        const { data: existingSub, error: subLookupErr } = await params.adminSupabase
          .from('subscriptions')
          .select('id, provider_subscription_code')
          .eq('user_id', params.expectedUserId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (subLookupErr) {
          throw new Error(subLookupErr.message || 'Unable to inspect subscription state.');
        }

        if (existingSub?.provider_subscription_code === encodedSubCode) {
          // Subscription was already activated for this exact payment reference before a prior interruption;
          // do NOT extend current_period_end a second time—only finish back-linking payment_records.
          subscriptionId = existingSub.id;
        } else if (existingSub?.id) {
          const updateSubRes = await params.adminSupabase
            .from('subscriptions')
            .update({
              plan_code: expectedItem.planCode,
              status: 'active',
              provider: 'paystack',
              provider_customer_code: params.transaction.customer?.customer_code ?? null,
              provider_subscription_code: encodedSubCode,
              current_period_start: now.toISOString(),
              current_period_end: periodEnd.toISOString(),
              cancel_at_period_end: false,
              canceled_at: null,
            })
            .eq('id', existingSub.id);

          const updateSubErr = extractPgErrorCode(updateSubRes);
          if (updateSubErr) {
            throw new Error(updateSubErr.message || 'Unable to update subscription record.');
          }
          subscriptionId = existingSub.id;
        } else {
          const { data: createdSub, error: createSubErr } = await params.adminSupabase
            .from('subscriptions')
            .insert({
              user_id: params.expectedUserId,
              plan_code: expectedItem.planCode,
              status: 'active',
              provider: 'paystack',
              provider_customer_code: params.transaction.customer?.customer_code ?? null,
              provider_subscription_code: encodedSubCode,
              current_period_start: now.toISOString(),
              current_period_end: periodEnd.toISOString(),
            })
            .select('id')
            .single();

          if (createSubErr) {
            throw new Error(createSubErr.message || 'Unable to create subscription record.');
          }
          subscriptionId = createdSub?.id ?? null;
        }

        if (!subscriptionId) {
          throw new Error('Subscription activation did not return a subscription identifier.');
        }

        const linkRes = await params.adminSupabase
          .from('payment_records')
          .update({
            subscription_id: subscriptionId,
            metadata: {
              ...baseMeta,
              reconciliation_state: 'completed',
              activation_claim_id: null,
              activation_claimed_at: null,
              activated_at: new Date().toISOString(),
            } as unknown as Json,
          })
          .eq('provider_reference', params.transaction.reference)
          .eq('user_id', params.expectedUserId);

        const linkErr = extractPgErrorCode(linkRes);
        if (linkErr) {
          throw new Error(linkErr.message || 'Unable to link subscription to payment record.');
        }
      } catch (activationErr: unknown) {
        // Preserve the verified succeeded payment record and mark retry_required so a subsequent
        // verification or webhook retry safely resumes activation without losing the payment.
        try {
          await params.adminSupabase
            .from('payment_records')
            .update({
              metadata: {
                ...baseMeta,
                reconciliation_state: 'retry_required',
                activation_claim_id: null,
                activation_claimed_at: null,
                last_activation_error:
                  activationErr instanceof Error
                    ? activationErr.message
                    : 'Transient subscription activation error',
              } as unknown as Json,
            })
            .eq('provider_reference', params.transaction.reference)
            .eq('user_id', params.expectedUserId)
            .is('subscription_id', null);
        } catch {
          // Even if releasing the claim fails, stale lease expiry allows automatic recovery on retry
        }

        return {
          error:
            'Your Paystack payment was verified and recorded, but subscription activation encountered a temporary error. Please retry verification to finish activating your plan.',
          status: 503,
          paymentStatus: 'unavailable',
        };
      }
    }
  }

  return {
    verified: true,
    paymentStatus: 'succeeded',
    reference: params.transaction.reference,
    itemId: expectedItem.id,
    purpose: expectedItem.purpose,
    planCode: expectedItem.planCode ?? null,
    planId: expectedItem.planId ?? null,
    itemLabel: expectedItem.label,
    amountMinor: params.transaction.amount,
    currency: params.transaction.currency.toUpperCase(),
    opportunityId: txOpportunityId,
    paidAt: paidAtIso,
    activated: true,
    alreadyProcessed: false,
    message:
      expectedItem.purpose === 'premium_report'
        ? 'Payment verified! Your Premium Opportunity Report is now permanently unlocked for your account.'
        : `Payment verified! Your ${expectedItem.label} is now active for 30 days.`,
  };
}
