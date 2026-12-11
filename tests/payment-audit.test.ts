import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, DbAccountRole } from '../src/lib/supabase/database.types';
import { createApiApp } from '../server/app';
import {
  ACTIVATION_CLAIM_LEASE_MS,
  getPaystackStatus,
  PAYSTACK_CATALOG,
  reconcileVerifiedPaystackTransaction,
  resolveEffectiveSubscription,
  resolvePaystackWebhookSecret,
  validatePaystackTransactionForActivation,
} from '../server/paystack';
import {
  INVESTOR_PLANS,
  OWNER_PLANS,
  PREMIUM_REPORT_DEFINITION,
  SUBSCRIPTION_PERIOD_DAYS,
} from '../src/lib/plans';
import { ROUTES } from '../src/lib/constants';

/**
 * End-to-End HTTP Payment System, Premium Report & Plan-Limit Enforcement Audit Suite
 *
 * Boots the real Express API (createApiApp) on an ephemeral localhost port with a
 * deterministic in-memory PostgreSQL/Supabase table store so every HTTP route,
 * auth middleware check, quota boundary, cancellation rule, webhook HMAC signature,
 * and Premium Report access gate is verified through real HTTP requests.
 */

interface TestProfile {
  id: string;
  email: string;
  full_name: string;
  role: DbAccountRole;
  account_status: 'active' | 'pending_verification' | 'suspended';
}

interface InMemoryStore {
  profiles: TestProfile[];
  subscriptions: Array<Record<string, unknown>>;
  payment_records: Array<Record<string, unknown>>;
  opportunities: Array<Record<string, unknown>>;
  opportunity_ai_analyses: Array<Record<string, unknown>>;
  saved_opportunities: Array<Record<string, unknown>>;
  interest_requests: Array<Record<string, unknown>>;
}

function makeUuid(n: number): string {
  const hex = n.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8000-${hex}`;
}

interface StoreInstrumentation {
  paymentClaimAttempts: number;
  subscriptionWrites: number;
  asyncReadYieldMs: number;
  failNextSubWriteError: string | null;
  failNextPaymentLinkError: string | null;
}

function readRowCol(row: Record<string, unknown>, col: string): unknown {
  if (col.includes('->>')) {
    const [root, key] = col.split('->>');
    const obj = row[root];
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      return (obj as Record<string, unknown>)[key] ?? null;
    }
    return null;
  }
  return row[col] ?? null;
}

function createInMemorySupabaseStore(): {
  store: InMemoryStore;
  hooks: StoreInstrumentation;
  createUserClient: (token: string) => SupabaseClient<Database> | null;
  getAdminClient: () => SupabaseClient<Database> | null;
} {
  const store: InMemoryStore = {
    profiles: [],
    subscriptions: [],
    payment_records: [],
    opportunities: [],
    opportunity_ai_analyses: [],
    saved_opportunities: [],
    interest_requests: [],
  };

  const hooks: StoreInstrumentation = {
    paymentClaimAttempts: 0,
    subscriptionWrites: 0,
    asyncReadYieldMs: 0,
    failNextSubWriteError: null,
    failNextPaymentLinkError: null,
  };

  const maybeYield = async () => {
    if (hooks.asyncReadYieldMs > 0) {
      await new Promise((r) => setTimeout(r, hooks.asyncReadYieldMs));
    }
  };

  function getTableRows(table: string): Array<Record<string, unknown>> {
    if (!(table in store)) {
      throw new Error(`Unexpected table queried in audit harness: ${table}`);
    }
    return store[table as keyof InMemoryStore] as Array<Record<string, unknown>>;
  }

  function buildClient(token?: string): SupabaseClient<Database> {
    const client = {
      auth: {
        async getUser(jwt: string) {
          const profile = store.profiles.find((p) => p.id === jwt || `tok:${p.id}` === jwt);
          if (!profile) {
            return { data: { user: null }, error: { message: 'Invalid token' } };
          }
          return {
            data: { user: { id: profile.id, email: profile.email } },
            error: null,
          };
        },
      },
      from(table: string) {
        const rows = getTableRows(table);
        return {
          select(_cols?: string, opts?: { count?: 'exact'; head?: boolean }) {
            const predicates: Array<(row: Record<string, unknown>) => boolean> = [];
            let orderCol: string | null = null;
            let orderAsc = true;
            let limitCount: number | null = null;

            const execute = () => {
              let matched = rows.filter((r) => predicates.every((fn) => fn(r)));
              if (orderCol) {
                const col = orderCol;
                matched = [...matched].sort((a, b) => {
                  const av = String(a[col] ?? '');
                  const bv = String(b[col] ?? '');
                  return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
                });
              }
              const totalCount = matched.length;
              if (limitCount !== null) {
                matched = matched.slice(0, limitCount);
              }
              if (opts?.head) {
                return { data: null, count: totalCount, error: null };
              }
              return {
                data: matched.map((m) => ({
                  ...m,
                  ...(m.metadata && typeof m.metadata === 'object'
                    ? { metadata: { ...(m.metadata as Record<string, unknown>) } }
                    : {}),
                })),
                count: opts?.count === 'exact' ? totalCount : null,
                error: null,
              };
            };

            const query = {
              eq(col: string, val: unknown) {
                predicates.push((r) => readRowCol(r, col) === val);
                return query;
              },
              neq(col: string, val: unknown) {
                predicates.push((r) => readRowCol(r, col) !== val);
                return query;
              },
              is(col: string, val: unknown) {
                predicates.push((r) => readRowCol(r, col) === val);
                return query;
              },
              in(col: string, vals: unknown[]) {
                predicates.push((r) => vals.includes(readRowCol(r, col)));
                return query;
              },
              order(col: string, orderOpts?: { ascending?: boolean }) {
                orderCol = col;
                orderAsc = orderOpts?.ascending ?? true;
                return query;
              },
              limit(n: number) {
                limitCount = n;
                return query;
              },
              async maybeSingle() {
                await maybeYield();
                const res = execute();
                const first = Array.isArray(res.data) ? res.data[0] ?? null : null;
                return { data: first, error: null };
              },
              async single() {
                await maybeYield();
                const res = execute();
                const first = Array.isArray(res.data) ? res.data[0] ?? null : null;
                if (!first) {
                  return { data: null, error: { message: 'No rows found' } };
                }
                return { data: first, error: null };
              },
              then(
                resolve: (value: ReturnType<typeof execute>) => unknown,
                reject?: (reason: unknown) => unknown
              ) {
                return maybeYield().then(() => execute()).then(resolve, reject);
              },
            };
            return query;
          },

          insert(payload: Record<string, unknown>) {
            const runInsert = () => {
              if (table === 'subscriptions') {
                if (hooks.failNextSubWriteError) {
                  const msg = hooks.failNextSubWriteError;
                  hooks.failNextSubWriteError = null;
                  return { data: null, error: { message: msg } };
                }
                hooks.subscriptionWrites += 1;
              }
              if (table === 'payment_records') {
                hooks.paymentClaimAttempts += 1;
              }

              const id = (payload.id as string | undefined) ?? makeUuid(rows.length + 5000);
              const now = new Date().toISOString();
              const created: Record<string, unknown> = {
                id,
                subscription_id: null,
                webhook_event_id: null,
                created_at: now,
                updated_at: now,
                ...payload,
              };

              // Enforce migration 0001 UNIQUE constraints on payment_records
              if (table === 'payment_records') {
                const dupRef = rows.find(
                  (r) => r.provider_reference && r.provider_reference === created.provider_reference
                );
                const dupWh = rows.find(
                  (r) => r.webhook_event_id && r.webhook_event_id === created.webhook_event_id
                );
                if (dupRef || dupWh) {
                  const err = {
                    code: '23505',
                    message: 'duplicate key value violates unique constraint',
                  };
                  return { data: null, error: err };
                }
              }

              rows.push(created);
              return { data: { ...created }, error: null };
            };

            let resultCache: ReturnType<typeof runInsert> | null = null;
            const executeOnce = () => {
              if (!resultCache) {
                resultCache = runInsert();
              }
              return resultCache;
            };

            return {
              select(_cols?: string) {
                return {
                  async single() {
                    return executeOnce();
                  },
                  async maybeSingle() {
                    return executeOnce();
                  },
                };
              },
              then(resolve: (v: unknown) => unknown) {
                return Promise.resolve(executeOnce()).then(resolve);
              },
            };
          },

          upsert(payload: Record<string, unknown>, opts?: { onConflict?: string }) {
            const conflictKey = opts?.onConflict || 'id';
            const existing = rows.find((r) => r[conflictKey] === payload[conflictKey]);
            if (table === 'payment_records' && payload.webhook_event_id) {
              const dupWh = rows.find(
                (r) => r !== existing && r.webhook_event_id === payload.webhook_event_id
              );
              if (dupWh) {
                return Promise.resolve({
                  data: null,
                  error: { code: '23505', message: 'duplicate webhook_event_id' },
                });
              }
            }
            if (existing) {
              Object.assign(existing, payload, { updated_at: new Date().toISOString() });
              return Promise.resolve({ data: existing, error: null });
            }
            const created = {
              id: makeUuid(rows.length + 7000),
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              ...payload,
            };
            rows.push(created);
            return Promise.resolve({ data: created, error: null });
          },

          update(patch: Record<string, unknown>) {
            const predicates: Array<(row: Record<string, unknown>) => boolean> = [];
            const applyUpdate = () => {
              if (table === 'subscriptions') {
                if (hooks.failNextSubWriteError) {
                  const msg = hooks.failNextSubWriteError;
                  hooks.failNextSubWriteError = null;
                  return { data: null, error: { message: msg } };
                }
                hooks.subscriptionWrites += 1;
              }
              if (table === 'payment_records') {
                if (patch.subscription_id && hooks.failNextPaymentLinkError) {
                  const msg = hooks.failNextPaymentLinkError;
                  hooks.failNextPaymentLinkError = null;
                  return { data: null, error: { message: msg } };
                }
                hooks.paymentClaimAttempts += 1;
              }

              const matched = rows.filter((r) => predicates.every((fn) => fn(r)));
              if (table === 'payment_records' && patch.webhook_event_id) {
                const dupWh = rows.find(
                  (r) => !matched.includes(r) && r.webhook_event_id === patch.webhook_event_id
                );
                if (dupWh) {
                  return {
                    data: null,
                    error: { code: '23505', message: 'duplicate webhook_event_id' },
                  };
                }
              }

              for (const row of matched) {
                Object.assign(row, { updated_at: new Date().toISOString() }, patch);
              }
              return { data: matched.map((m) => ({ ...m })), error: null };
            };
            const chain = {
              eq(col: string, val: unknown) {
                predicates.push((r) => readRowCol(r, col) === val);
                return chain;
              },
              neq(col: string, val: unknown) {
                predicates.push((r) => readRowCol(r, col) !== val);
                return chain;
              },
              is(col: string, val: unknown) {
                predicates.push((r) => readRowCol(r, col) === val);
                return chain;
              },
              select(_cols?: string) {
                return Promise.resolve(applyUpdate());
              },
              then(resolve: (v: unknown) => unknown) {
                return Promise.resolve(applyUpdate()).then(resolve);
              },
            };
            return chain;
          },

          delete() {
            const predicates: Array<(row: Record<string, unknown>) => boolean> = [];
            const applyDelete = () => {
              for (let i = rows.length - 1; i >= 0; i -= 1) {
                if (predicates.every((fn) => fn(rows[i]))) {
                  rows.splice(i, 1);
                }
              }
              return { data: null, error: null };
            };
            const chain = {
              eq(col: string, val: unknown) {
                predicates.push((r) => readRowCol(r, col) === val);
                return chain;
              },
              then(resolve: (v: unknown) => unknown) {
                return Promise.resolve(applyDelete()).then(resolve);
              },
            };
            return chain;
          },
        };
      },
    };
    void token;
    return client as unknown as SupabaseClient<Database>;
  }

  return {
    store,
    hooks,
    createUserClient: (token: string) => buildClient(token),
    getAdminClient: () => buildClient('admin'),
  };
}

describe('OpportunityScout Payment System, Premium Report & Plan-Limit HTTP Audit', () => {
  const { store, hooks, createUserClient, getAdminClient } = createInMemorySupabaseStore();
  let server: http.Server;
  let baseUrl = '';

  const FREE_INVESTOR_ID = makeUuid(101);
  const PREMIUM_INVESTOR_ID = makeUuid(102);
  const ENTERPRISE_INVESTOR_ID = makeUuid(103);
  const EXPIRED_INVESTOR_ID = makeUuid(104);
  const UNSUB_OWNER_ID = makeUuid(201);
  const STARTER_OWNER_ID = makeUuid(202);
  const GROWTH_OWNER_ID = makeUuid(203);
  const ENTERPRISE_OWNER_ID = makeUuid(204);
  const ADMIN_ID = makeUuid(301);

  const OPP_A_ID = makeUuid(901);
  const OPP_B_ID = makeUuid(902);

  const futureIso = (days = 25) =>
    new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  const pastIso = (days = 5) =>
    new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  beforeAll(async () => {
    store.profiles.push(
      { id: FREE_INVESTOR_ID, email: 'free-inv@test.ng', full_name: 'Free Investor', role: 'investor', account_status: 'active' },
      { id: PREMIUM_INVESTOR_ID, email: 'prem-inv@test.ng', full_name: 'Premium Investor', role: 'investor', account_status: 'active' },
      { id: ENTERPRISE_INVESTOR_ID, email: 'ent-inv@test.ng', full_name: 'Enterprise Investor', role: 'investor', account_status: 'active' },
      { id: EXPIRED_INVESTOR_ID, email: 'exp-inv@test.ng', full_name: 'Expired Investor', role: 'investor', account_status: 'active' },
      { id: UNSUB_OWNER_ID, email: 'unsub-owner@test.ng', full_name: 'Unsub Owner', role: 'owner', account_status: 'active' },
      { id: STARTER_OWNER_ID, email: 'starter-owner@test.ng', full_name: 'Starter Owner', role: 'owner', account_status: 'active' },
      { id: GROWTH_OWNER_ID, email: 'growth-owner@test.ng', full_name: 'Growth Owner', role: 'owner', account_status: 'active' },
      { id: ENTERPRISE_OWNER_ID, email: 'ent-owner@test.ng', full_name: 'Enterprise Owner', role: 'owner', account_status: 'active' },
      { id: ADMIN_ID, email: 'admin@test.ng', full_name: 'Platform Admin', role: 'admin', account_status: 'active' }
    );

    // Seed active & expired subscriptions across Investor & Owner tiers
    store.subscriptions.push(
      {
        id: makeUuid(1002),
        user_id: PREMIUM_INVESTOR_ID,
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:investor_premium:OSA_SUB_PREM_01',
        current_period_start: pastIso(5),
        current_period_end: futureIso(25),
        cancel_at_period_end: false,
        canceled_at: null,
        created_at: pastIso(5),
      },
      {
        id: makeUuid(1003),
        user_id: ENTERPRISE_INVESTOR_ID,
        plan_code: 'investor_enterprise',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:investor_enterprise:OSA_SUB_ENT_01',
        current_period_start: pastIso(5),
        current_period_end: futureIso(25),
        cancel_at_period_end: false,
        canceled_at: null,
        created_at: pastIso(5),
      },
      {
        id: makeUuid(1004),
        user_id: EXPIRED_INVESTOR_ID,
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:investor_premium:OSA_SUB_EXP_01',
        current_period_start: pastIso(35),
        current_period_end: pastIso(5), // Expired 5 days ago
        cancel_at_period_end: true,
        canceled_at: pastIso(20),
        created_at: pastIso(35),
      },
      {
        id: makeUuid(1005),
        user_id: STARTER_OWNER_ID,
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:owner_starter:OSA_SUB_OWN_S1',
        current_period_start: pastIso(3),
        current_period_end: futureIso(27),
        cancel_at_period_end: false,
        canceled_at: null,
        created_at: pastIso(3),
      },
      {
        id: makeUuid(1006),
        user_id: GROWTH_OWNER_ID,
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:owner_growth:OSA_SUB_OWN_G1',
        current_period_start: pastIso(3),
        current_period_end: futureIso(27),
        cancel_at_period_end: false,
        canceled_at: null,
        created_at: pastIso(3),
      },
      {
        id: makeUuid(1007),
        user_id: ENTERPRISE_OWNER_ID,
        plan_code: 'investor_enterprise',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:owner_enterprise:OSA_SUB_OWN_E1',
        current_period_start: pastIso(3),
        current_period_end: futureIso(27),
        cancel_at_period_end: false,
        canceled_at: null,
        created_at: pastIso(3),
      }
    );

    // Seed two published opportunities & AI analyses containing premium report sections
    store.opportunities.push(
      {
        id: OPP_A_ID,
        owner_id: ADMIN_ID,
        title: 'SunGrid West Africa Mini-Grid',
        category: 'Business',
        sector: 'Clean Energy',
        location: 'Lagos, Nigeria',
        stage: 'Growth',
        status: 'published',
        short_description: 'Solar mini-grid infrastructure for commercial clusters.',
        full_description: 'Detailed solar mini-grid project across Southwest Nigeria.',
        funding_target_label: '$1.2M Series A',
        key_metrics: [{ label: 'ARR', value: '$420K' }],
        milestones: [{ phase: 'Phase 1', status: 'Completed', date: 'Q1 2026' }],
        created_at: pastIso(10),
      },
      {
        id: OPP_B_ID,
        owner_id: ADMIN_ID,
        title: 'AgroCold Cold-Chain Logistics',
        category: 'Business',
        sector: 'Agriculture',
        location: 'Abuja, Nigeria',
        stage: 'Early Stage',
        status: 'published',
        short_description: 'Solar-powered cold storage hubs for smallholder farms.',
        full_description: 'Reducing post-harvest loss across northern agricultural corridors.',
        funding_target_label: '$600K Seed',
        key_metrics: [{ label: 'Hubs', value: '6' }],
        milestones: [],
        created_at: pastIso(9),
      }
    );

    store.opportunity_ai_analyses.push(
      {
        id: makeUuid(1901),
        opportunity_id: OPP_A_ID,
        is_latest: true,
        summary: 'Strong mini-grid demand with predictable commercial off-takers.',
        suggested_category: 'Clean Energy',
        investment_thesis: 'CONFIDENTIAL_PREMIUM_THESIS_OPP_A',
        risk_considerations: ['CONFIDENTIAL_PREMIUM_RISK_FX_OPP_A'],
        missing_information: ['Audited FY25 financials'],
        review_questions: ['What is the collection rate across anchor tenants?'],
        created_at: pastIso(8),
      },
      {
        id: makeUuid(1902),
        opportunity_id: OPP_B_ID,
        is_latest: true,
        summary: 'Cold-chain capacity expansion in high-yield agricultural corridor.',
        suggested_category: 'Agriculture',
        investment_thesis: 'CONFIDENTIAL_PREMIUM_THESIS_OPP_B',
        risk_considerations: ['CONFIDENTIAL_PREMIUM_RISK_COLDCHAIN_OPP_B'],
        missing_information: ['Land lease documentation'],
        review_questions: ['What is average seasonal hub utilization?'],
        created_at: pastIso(8),
      }
    );

    // Seed verified Premium Report purchases:
    // - PREMIUM_INVESTOR_ID unlocked OPP_A_ID
    // - EXPIRED_INVESTOR_ID unlocked OPP_A_ID BEFORE their subscription expired (must remain accessible!)
    store.payment_records.push(
      {
        id: makeUuid(2001),
        user_id: PREMIUM_INVESTOR_ID,
        opportunity_id: OPP_A_ID,
        provider: 'paystack',
        purpose: 'premium_report',
        provider_reference: 'OSA_RPT_PREM_OPPA_01',
        amount_minor: 1_500_000,
        currency: 'NGN',
        status: 'succeeded',
        paid_at: pastIso(2),
        metadata: { item_id: 'premium_report' },
        created_at: pastIso(2),
      },
      {
        id: makeUuid(2002),
        user_id: EXPIRED_INVESTOR_ID,
        opportunity_id: OPP_A_ID,
        provider: 'paystack',
        purpose: 'premium_report',
        provider_reference: 'OSA_RPT_EXP_OPPA_01',
        amount_minor: 1_500_000,
        currency: 'NGN',
        status: 'succeeded',
        paid_at: pastIso(20),
        metadata: { item_id: 'premium_report' },
        created_at: pastIso(20),
      }
    );

    const app = createApiApp({ createUserClient, getAdminClient });
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind ephemeral port for HTTP audit suite');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  function apiFetch(urlPath: string, opts: RequestInit & { token?: string } = {}) {
    const { token, headers, ...rest } = opts;
    return fetch(`${baseUrl}${urlPath}`, {
      ...rest,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers as Record<string, string> | undefined),
      },
    });
  }

  // ==========================================================================
  // 1. VERIFY SUBSCRIPTION PLANS (FRONTEND <-> BACKEND EXACT SYNC)
  // ==========================================================================
  it('1. serves exact matching NGN pricing and limits across GET /api/payments/catalog and src/lib/plans.ts', async () => {
    const res = await apiFetch('/api/payments/catalog');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      provider: string;
      mode: string;
      items: Array<{ id: string; amountMinor: number; currency: string }>;
    };
    expect(body.provider).toBe('paystack');
    expect(body.mode).toBe('test');
    expect(body.items.length).toBe(6);

    const byId = new Map(body.items.map((item) => [item.id, item]));
    expect(byId.get('investor_premium')?.amountMinor).toBe(2_500_000);
    expect(byId.get('investor_enterprise')?.amountMinor).toBe(10_000_000);
    expect(byId.get('owner_starter')?.amountMinor).toBe(1_500_000);
    expect(byId.get('owner_growth')?.amountMinor).toBe(3_500_000);
    expect(byId.get('owner_enterprise')?.amountMinor).toBe(7_500_000);
    expect(byId.get('premium_report')?.amountMinor).toBe(1_500_000);
    for (const item of body.items) {
      expect(item.currency).toBe('NGN');
    }

    // Frontend plans match backend exactly
    expect(INVESTOR_PLANS.map((p) => [p.id, p.priceMinor, p.limits.maxSavedOpportunities])).toEqual([
      ['free', 0, 5],
      ['investor_premium', 2_500_000, 50],
      ['investor_enterprise', 10_000_000, 200],
    ]);
    expect(OWNER_PLANS.map((p) => [p.id, p.priceMinor, p.limits.maxPublishedOpportunities])).toEqual([
      ['owner_starter', 1_500_000, 1],
      ['owner_growth', 3_500_000, 5],
      ['owner_enterprise', 7_500_000, 20],
    ]);
    expect(PREMIUM_REPORT_DEFINITION.priceMinor).toBe(1_500_000);
    expect(PREMIUM_REPORT_DEFINITION.currency).toBe('NGN');
  });

  // ==========================================================================
  // 2. VERIFY PAYMENT PROCESSING, ANTI-TAMPERING, OWNERSHIP & WEBHOOKS
  // ==========================================================================
  it('2. blocks amount manipulation, purpose tampering against initialized records, role mismatch, and invalid webhook signatures', async () => {
    // Role mismatch on initialize
    const ownerBuyingInv = await apiFetch('/api/payments/paystack/initialize', {
      method: 'POST',
      token: STARTER_OWNER_ID,
      body: JSON.stringify({ itemId: 'investor_premium' }),
    });
    expect(ownerBuyingInv.status).toBe(403);

    const invBuyingOwner = await apiFetch('/api/payments/paystack/initialize', {
      method: 'POST',
      token: FREE_INVESTOR_ID,
      body: JSON.stringify({ itemId: 'owner_growth' }),
    });
    expect(invBuyingOwner.status).toBe(403);

    // Exact NGN kobo equality check (neither underpayment nor tampered overpayment accepted)
    expect(
      validatePaystackTransactionForActivation({
        transaction: {
          reference: 'OSA_SUB_TAMPER_01',
          status: 'success',
          domain: 'test',
          amount: 2_499_999,
          currency: 'NGN',
          metadata: { user_id: FREE_INVESTOR_ID, item_id: 'investor_premium', purpose: 'subscription' },
        },
        expectedUserId: FREE_INVESTOR_ID,
        expectedItem: PAYSTACK_CATALOG.investor_premium,
        expectedMode: 'test',
      }).ok
    ).toBe(false);

    expect(
      validatePaystackTransactionForActivation({
        transaction: {
          reference: 'OSA_SUB_TAMPER_02',
          status: 'success',
          domain: 'test',
          amount: 2_500_001,
          currency: 'NGN',
          metadata: { user_id: FREE_INVESTOR_ID, item_id: 'investor_premium', purpose: 'subscription' },
        },
        expectedUserId: FREE_INVESTOR_ID,
        expectedItem: PAYSTACK_CATALOG.investor_premium,
        expectedMode: 'test',
      }).ok
    ).toBe(false);

    // Pending record purpose/item tampering cross-check
    store.payment_records.push({
      id: makeUuid(2099),
      user_id: FREE_INVESTOR_ID,
      opportunity_id: null,
      provider: 'paystack',
      purpose: 'subscription',
      provider_reference: 'OSA_SUB_PENDING_TAMPER_01',
      amount_minor: 2_500_000,
      currency: 'NGN',
      status: 'pending',
      paid_at: null,
      metadata: { item_id: 'investor_premium' },
      created_at: new Date().toISOString(),
    });

    const tamperedPurpose = await reconcileVerifiedPaystackTransaction({
      adminSupabase: getAdminClient(),
      expectedUserId: FREE_INVESTOR_ID,
      mode: 'test',
      transaction: {
        reference: 'OSA_SUB_PENDING_TAMPER_01',
        status: 'success',
        domain: 'test',
        amount: 10_000_000,
        currency: 'NGN',
        metadata: {
          user_id: FREE_INVESTOR_ID,
          item_id: 'investor_enterprise', // Tampered upgrade!
          purpose: 'subscription',
        },
      },
    });
    expect('error' in tamperedPurpose).toBe(true);
    if ('error' in tamperedPurpose) {
      expect(tamperedPurpose.status).toBe(400);
    }

    // Webhook HMAC-SHA512 signature enforcement over HTTP
    const prevEnabled = process.env.PAYSTACK_WEBHOOK_ENABLED;
    const prevSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
    process.env.PAYSTACK_WEBHOOK_ENABLED = 'true';
    process.env.PAYSTACK_WEBHOOK_SECRET = 'whsec_audit_test_secret_12345';
    try {
      const payload = JSON.stringify({
        event: 'charge.success',
        data: {
          id: 998877,
          reference: 'OSA_SUB_WEBHOOK_AUDIT_01',
          status: 'success',
          domain: 'test',
          amount: PAYSTACK_CATALOG.owner_starter.amountMinor,
          currency: 'NGN',
          metadata: {
            user_id: UNSUB_OWNER_ID,
            item_id: 'owner_starter',
            purpose: 'subscription',
          },
        },
      });

      const badSigRes = await fetch(`${baseUrl}/api/payments/paystack/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': '0'.repeat(128),
        },
        body: payload,
      });
      expect(badSigRes.status).toBe(401);

      const validSig = crypto
        .createHmac('sha512', process.env.PAYSTACK_WEBHOOK_SECRET)
        .update(payload)
        .digest('hex');

      const goodSigRes = await fetch(`${baseUrl}/api/payments/paystack/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': validSig,
        },
        body: payload,
      });
      expect(goodSigRes.status).toBe(200);

      // Duplicate webhook delivery must NOT create a duplicate payment record or overwrite period_end
      const subAfterFirst = store.subscriptions.find((s) => s.user_id === UNSUB_OWNER_ID);
      expect(subAfterFirst).toBeDefined();
      const firstPeriodEnd = subAfterFirst?.current_period_end;
      const paymentsBeforeDup = store.payment_records.filter(
        (p) => p.provider_reference === 'OSA_SUB_WEBHOOK_AUDIT_01'
      ).length;
      expect(paymentsBeforeDup).toBe(1);

      const dupSigRes = await fetch(`${baseUrl}/api/payments/paystack/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': validSig,
        },
        body: payload,
      });
      expect(dupSigRes.status).toBe(200);
      expect(
        store.payment_records.filter((p) => p.provider_reference === 'OSA_SUB_WEBHOOK_AUDIT_01')
          .length
      ).toBe(1);
      expect(
        store.subscriptions.find((s) => s.user_id === UNSUB_OWNER_ID)?.current_period_end
      ).toBe(firstPeriodEnd);

      // Clean up UNSUB_OWNER_ID so Section 5 tests unsubscribed owner cleanly
      store.subscriptions = store.subscriptions.filter((s) => s.user_id !== UNSUB_OWNER_ID);
    } finally {
      if (prevEnabled === undefined) delete process.env.PAYSTACK_WEBHOOK_ENABLED;
      else process.env.PAYSTACK_WEBHOOK_ENABLED = prevEnabled;
      if (prevSecret === undefined) delete process.env.PAYSTACK_WEBHOOK_SECRET;
      else process.env.PAYSTACK_WEBHOOK_SECRET = prevSecret;
    }
  });

  // ==========================================================================
  // 3. VERIFY MANUAL RENEWAL, EXPIRATION & CANCELLATION
  // ==========================================================================
  it('3. enforces cancel-at-period-end, blocks cancelling expired subs, revokes expired premium access, and supports manual renewal', async () => {
    // Active Premium Investor cancels -> keeps full paid access until current_period_end
    const cancelRes = await apiFetch('/api/payments/subscription/cancel', {
      method: 'POST',
      token: PREMIUM_INVESTOR_ID,
    });
    expect(cancelRes.status).toBe(200);
    const cancelBody = (await cancelRes.json()) as { cancelled: boolean; cancelAtPeriodEnd: boolean };
    expect(cancelBody.cancelled).toBe(true);
    expect(cancelBody.cancelAtPeriodEnd).toBe(true);

    // Still active until period end
    const subAfterCancel = await apiFetch('/api/payments/subscription', {
      token: PREMIUM_INVESTOR_ID,
    });
    expect(subAfterCancel.status).toBe(200);
    const subAfterCancelBody = (await subAfterCancel.json()) as {
      subscription: { cancelAtPeriodEnd: boolean; isActive: boolean };
      entitlements: { isActiveSubscription: boolean; limits: { maxSavedOpportunities: number; canExpressInterest: boolean } };
    };
    expect(subAfterCancelBody.subscription.cancelAtPeriodEnd).toBe(true);
    expect(subAfterCancelBody.entitlements.isActiveSubscription).toBe(true);
    expect(subAfterCancelBody.entitlements.limits.maxSavedOpportunities).toBe(50);
    expect(subAfterCancelBody.entitlements.limits.canExpressInterest).toBe(true);

    // Cancelling an already-expired subscription returns 404
    const cancelExpiredRes = await apiFetch('/api/payments/subscription/cancel', {
      method: 'POST',
      token: EXPIRED_INVESTOR_ID,
    });
    expect(cancelExpiredRes.status).toBe(404);

    // Expired investor loses premium access (reverts to Free Investor cap of 5, Express Interest blocked)
    const expSubRes = await apiFetch('/api/payments/subscription', { token: EXPIRED_INVESTOR_ID });
    expect(expSubRes.status).toBe(200);
    const expSubBody = (await expSubRes.json()) as {
      entitlements: { isActiveSubscription: boolean; isExpired: boolean; limits: { maxSavedOpportunities: number; canExpressInterest: boolean } };
    };
    expect(expSubBody.entitlements.isActiveSubscription).toBe(false);
    expect(expSubBody.entitlements.isExpired).toBe(true);
    expect(expSubBody.entitlements.limits.maxSavedOpportunities).toBe(5);
    expect(expSubBody.entitlements.limits.canExpressInterest).toBe(false);

    const expInterestRes = await apiFetch('/api/investor/interest-requests', {
      method: 'POST',
      token: EXPIRED_INVESTOR_ID,
      body: JSON.stringify({
        opportunityId: OPP_A_ID,
        ticketSize: '$100,000 – $250,000',
        message: 'Testing expired subscription access enforcement on Express Interest.',
      }),
    });
    expect(expInterestRes.status).toBe(403);

    // Failed renewal must NOT extend or reactivate expired subscription
    const failedRenewal = await reconcileVerifiedPaystackTransaction({
      adminSupabase: getAdminClient(),
      expectedUserId: EXPIRED_INVESTOR_ID,
      mode: 'test',
      transaction: {
        reference: 'OSA_SUB_FAIL_RENEW_01',
        status: 'failed',
        domain: 'test',
        amount: PAYSTACK_CATALOG.investor_premium.amountMinor,
        currency: 'NGN',
        metadata: {
          user_id: EXPIRED_INVESTOR_ID,
          item_id: 'investor_premium',
          purpose: 'subscription',
        },
      },
    });
    expect('error' in failedRenewal).toBe(false);
    if (!('error' in failedRenewal)) {
      expect(failedRenewal.activated).toBe(false);
      expect(failedRenewal.paymentStatus).toBe('failed');
    }

    const stillExpiredRes = await apiFetch('/api/payments/subscription', { token: EXPIRED_INVESTOR_ID });
    const stillExpiredBody = (await stillExpiredRes.json()) as {
      entitlements: { isActiveSubscription: boolean; isExpired: boolean };
    };
    expect(stillExpiredBody.entitlements.isActiveSubscription).toBe(false);
    expect(stillExpiredBody.entitlements.isExpired).toBe(true);

    // Successful manual renewal activates a fresh 30-day period and clears cancel_at_period_end
    const beforeRenewMs = Date.now();
    const manualRenewal = await reconcileVerifiedPaystackTransaction({
      adminSupabase: getAdminClient(),
      expectedUserId: PREMIUM_INVESTOR_ID,
      mode: 'test',
      transaction: {
        reference: 'OSA_SUB_MANUAL_RENEW_01',
        status: 'success',
        domain: 'test',
        amount: PAYSTACK_CATALOG.investor_premium.amountMinor,
        currency: 'NGN',
        metadata: {
          user_id: PREMIUM_INVESTOR_ID,
          item_id: 'investor_premium',
          purpose: 'subscription',
        },
      },
    });
    expect('error' in manualRenewal).toBe(false);
    if (!('error' in manualRenewal)) {
      expect(manualRenewal.activated).toBe(true);
    }

    const renewedSub = store.subscriptions.find((s) => s.user_id === PREMIUM_INVESTOR_ID);
    expect(renewedSub?.cancel_at_period_end).toBe(false);
    expect(renewedSub?.canceled_at).toBeNull();
    const periodEndMs = Date.parse(String(renewedSub?.current_period_end));
    const expectedMinMs = beforeRenewMs + (SUBSCRIPTION_PERIOD_DAYS - 0.1) * 86_400_000;
    const expectedMaxMs = Date.now() + (SUBSCRIPTION_PERIOD_DAYS + 0.1) * 86_400_000;
    expect(periodEndMs).toBeGreaterThanOrEqual(expectedMinMs);
    expect(periodEndMs).toBeLessThanOrEqual(expectedMaxMs);
  });

  // ==========================================================================
  // 4. VERIFY PREMIUM REPORTS (SERVER-SIDE DIRECT API ACCESS & RETENTION)
  // ==========================================================================
  it('4. enforces server-side Premium Report access, blocks unpaid & cross-user/cross-opp access, blocks duplicates, and preserves permanent post-expiry access', async () => {
    // Unauthenticated direct API request blocked (401)
    const unauthReport = await apiFetch(`/api/opportunities/${OPP_A_ID}/premium-report`);
    expect(unauthReport.status).toBe(401);

    // Unpaid Free Investor direct API request blocked (403) with zero leaked premium content
    const freeReport = await apiFetch(`/api/opportunities/${OPP_A_ID}/premium-report`, {
      token: FREE_INVESTOR_ID,
    });
    expect(freeReport.status).toBe(403);
    const freeReportText = await freeReport.text();
    expect(freeReportText).not.toContain('CONFIDENTIAL_PREMIUM_THESIS_OPP_A');
    expect(freeReportText).not.toContain('CONFIDENTIAL_PREMIUM_RISK_FX_OPP_A');

    // Paid Enterprise Investor who has NOT purchased OPP_A_ID is blocked (403)
    const unpaidEntReport = await apiFetch(`/api/opportunities/${OPP_A_ID}/premium-report`, {
      token: ENTERPRISE_INVESTOR_ID,
    });
    expect(unpaidEntReport.status).toBe(403);

    // Investor who bought OPP_A_ID is blocked from OPP_B_ID (403)
    const wrongOppReport = await apiFetch(`/api/opportunities/${OPP_B_ID}/premium-report`, {
      token: PREMIUM_INVESTOR_ID,
    });
    expect(wrongOppReport.status).toBe(403);

    // Investor who bought OPP_A_ID CAN access OPP_A_ID (200)
    const unlockedReport = await apiFetch(`/api/opportunities/${OPP_A_ID}/premium-report`, {
      token: PREMIUM_INVESTOR_ID,
    });
    expect(unlockedReport.status).toBe(200);
    const unlockedBody = (await unlockedReport.json()) as {
      unlocked: boolean;
      permanentAccess: boolean;
      investmentThesis: string;
      riskConsiderations: string[];
    };
    expect(unlockedBody.unlocked).toBe(true);
    expect(unlockedBody.permanentAccess).toBe(true);
    expect(unlockedBody.investmentThesis).toBe('CONFIDENTIAL_PREMIUM_THESIS_OPP_A');
    expect(unlockedBody.riskConsiderations).toEqual(['CONFIDENTIAL_PREMIUM_RISK_FX_OPP_A']);

    // Duplicate purchase for already-unlocked opportunity is blocked (409)
    const dupReportInit = await apiFetch('/api/payments/paystack/initialize', {
      method: 'POST',
      token: PREMIUM_INVESTOR_ID,
      body: JSON.stringify({ itemId: 'premium_report', opportunityId: OPP_A_ID }),
    });
    expect(dupReportInit.status).toBe(409);

    // Free Investor cannot initialize a Premium Report (403)
    const freeReportInit = await apiFetch('/api/payments/paystack/initialize', {
      method: 'POST',
      token: FREE_INVESTOR_ID,
      body: JSON.stringify({ itemId: 'premium_report', opportunityId: OPP_B_ID }),
    });
    expect(freeReportInit.status).toBe(403);

    // Expired Investor RETAINS permanent access to previously purchased OPP_A_ID (200)
    const postExpiryReport = await apiFetch(`/api/opportunities/${OPP_A_ID}/premium-report`, {
      token: EXPIRED_INVESTOR_ID,
    });
    expect(postExpiryReport.status).toBe(200);
    const postExpiryBody = (await postExpiryReport.json()) as {
      unlocked: boolean;
      permanentAccess: boolean;
      investmentThesis: string;
    };
    expect(postExpiryBody.unlocked).toBe(true);
    expect(postExpiryBody.permanentAccess).toBe(true);
    expect(postExpiryBody.investmentThesis).toBe('CONFIDENTIAL_PREMIUM_THESIS_OPP_A');

    // Expired Investor CANNOT buy a NEW report (OPP_B_ID) until renewing (403)
    const expiredNewReportInit = await apiFetch('/api/payments/paystack/initialize', {
      method: 'POST',
      token: EXPIRED_INVESTOR_ID,
      body: JSON.stringify({ itemId: 'premium_report', opportunityId: OPP_B_ID }),
    });
    expect(expiredNewReportInit.status).toBe(403);
  });

  // ==========================================================================
  // 5. VERIFY BACKEND PLAN LIMITS VIA ACTUAL API WRITE PATHS
  // ==========================================================================
  it('5a. enforces Investor saved listing API caps: Free (5), Premium (50), Enterprise (200) and blocks saving/expressing interest on unpublished drafts', async () => {
    // Seed published opportunities for quota boundary tests plus one unpublished draft
    const DRAFT_OPP_ID = makeUuid(3099);
    store.opportunities.push({
      id: DRAFT_OPP_ID,
      owner_id: ADMIN_ID,
      status: 'draft',
      title: 'Private Unpublished Draft',
    });
    for (const idNum of [3001, 3002, 3003, 3004, 3005, 3006, 4150, 4151, 5500, 5501]) {
      store.opportunities.push({
        id: makeUuid(idNum),
        owner_id: ADMIN_ID,
        status: 'published',
        title: `Published Quota Test Listing #${idNum}`,
      });
    }

    // Saving or expressing interest on a draft/nonexistent opportunity is rejected (404)
    const saveDraftRes = await apiFetch('/api/investor/saved-opportunities', {
      method: 'POST',
      token: FREE_INVESTOR_ID,
      body: JSON.stringify({ opportunityId: DRAFT_OPP_ID }),
    });
    expect(saveDraftRes.status).toBe(404);

    const interestDraftRes = await apiFetch('/api/investor/interest-requests', {
      method: 'POST',
      token: PREMIUM_INVESTOR_ID,
      body: JSON.stringify({
        opportunityId: DRAFT_OPP_ID,
        ticketSize: '$100,000',
        message: 'Attempting to express interest in an unpublished draft listing.',
      }),
    });
    expect(interestDraftRes.status).toBe(404);

    // Free Investor: 5 succeed (201), 6th blocked (403 PLAN_LIMIT_REACHED)
    for (let i = 1; i <= 5; i += 1) {
      const r = await apiFetch('/api/investor/saved-opportunities', {
        method: 'POST',
        token: FREE_INVESTOR_ID,
        body: JSON.stringify({ opportunityId: makeUuid(3000 + i) }),
      });
      expect(r.status).toBe(201);
    }
    const free6th = await apiFetch('/api/investor/saved-opportunities', {
      method: 'POST',
      token: FREE_INVESTOR_ID,
      body: JSON.stringify({ opportunityId: makeUuid(3006) }),
    });
    expect(free6th.status).toBe(403);
    expect(((await free6th.json()) as { code?: string }).code).toBe('PLAN_LIMIT_REACHED');

    // Premium Investor: seed 49, 50th succeeds (201), 51st blocked (403 PLAN_LIMIT_REACHED)
    for (let i = 1; i <= 49; i += 1) {
      store.saved_opportunities.push({
        id: makeUuid(4000 + i),
        user_id: PREMIUM_INVESTOR_ID,
        opportunity_id: makeUuid(4100 + i),
      });
    }
    const prem50th = await apiFetch('/api/investor/saved-opportunities', {
      method: 'POST',
      token: PREMIUM_INVESTOR_ID,
      body: JSON.stringify({ opportunityId: makeUuid(4150) }),
    });
    expect(prem50th.status).toBe(201);
    const prem51st = await apiFetch('/api/investor/saved-opportunities', {
      method: 'POST',
      token: PREMIUM_INVESTOR_ID,
      body: JSON.stringify({ opportunityId: makeUuid(4151) }),
    });
    expect(prem51st.status).toBe(403);
    expect(((await prem51st.json()) as { code?: string }).code).toBe('PLAN_LIMIT_REACHED');

    // Enterprise Investor: seed 199, 200th succeeds (201), 201st blocked (403 PLAN_LIMIT_REACHED)
    for (let i = 1; i <= 199; i += 1) {
      store.saved_opportunities.push({
        id: makeUuid(5000 + i),
        user_id: ENTERPRISE_INVESTOR_ID,
        opportunity_id: makeUuid(5300 + i),
      });
    }
    const ent200th = await apiFetch('/api/investor/saved-opportunities', {
      method: 'POST',
      token: ENTERPRISE_INVESTOR_ID,
      body: JSON.stringify({ opportunityId: makeUuid(5500) }),
    });
    expect(ent200th.status).toBe(201);
    const ent201st = await apiFetch('/api/investor/saved-opportunities', {
      method: 'POST',
      token: ENTERPRISE_INVESTOR_ID,
      body: JSON.stringify({ opportunityId: makeUuid(5501) }),
    });
    expect(ent201st.status).toBe(403);
    expect(((await ent201st.json()) as { code?: string }).code).toBe('PLAN_LIMIT_REACHED');
  });

  it('5b. enforces Owner active listing API caps: Unsubscribed (0), Starter (1), Growth (5), Enterprise (20)', async () => {
    const validOppPayload = (idx: number) => ({
      title: `Audit Opportunity Listing #${idx}`,
      category: 'Business',
      sector: 'Clean Energy',
      location: 'Lagos, Nigeria',
      stage: 'Early Stage',
      shortDescription: 'Verified clean energy infrastructure venture serving SMEs.',
      fullDescription: 'Comprehensive venture summary prepared for backend quota verification.',
    });

    // Unsubscribed Owner: 0 allowed (403 SUBSCRIPTION_REQUIRED)
    const unsubRes = await apiFetch('/api/opportunities', {
      method: 'POST',
      token: UNSUB_OWNER_ID,
      body: JSON.stringify(validOppPayload(0)),
    });
    expect(unsubRes.status).toBe(403);
    expect(((await unsubRes.json()) as { code?: string }).code).toBe('SUBSCRIPTION_REQUIRED');

    // Owner Starter: archived & rejected rows do not block the 1 active slot; 1st succeeds (201), 2nd blocked (403)
    store.opportunities.push(
      { id: makeUuid(6001), owner_id: STARTER_OWNER_ID, status: 'archived', title: 'Archived' },
      { id: makeUuid(6002), owner_id: STARTER_OWNER_ID, status: 'rejected', title: 'Rejected' }
    );
    const starter1 = await apiFetch('/api/opportunities', {
      method: 'POST',
      token: STARTER_OWNER_ID,
      body: JSON.stringify(validOppPayload(1)),
    });
    expect(starter1.status).toBe(201);
    const starter2 = await apiFetch('/api/opportunities', {
      method: 'POST',
      token: STARTER_OWNER_ID,
      body: JSON.stringify(validOppPayload(2)),
    });
    expect(starter2.status).toBe(403);
    expect(((await starter2.json()) as { code?: string }).code).toBe('PLAN_LIMIT_REACHED');

    // Owner Growth: 5 succeed (201), 6th blocked (403 PLAN_LIMIT_REACHED)
    for (let i = 1; i <= 5; i += 1) {
      const r = await apiFetch('/api/opportunities', {
        method: 'POST',
        token: GROWTH_OWNER_ID,
        body: JSON.stringify(validOppPayload(10 + i)),
      });
      expect(r.status).toBe(201);
    }
    const growth6 = await apiFetch('/api/opportunities', {
      method: 'POST',
      token: GROWTH_OWNER_ID,
      body: JSON.stringify(validOppPayload(16)),
    });
    expect(growth6.status).toBe(403);
    expect(((await growth6.json()) as { code?: string }).code).toBe('PLAN_LIMIT_REACHED');

    // Owner Enterprise: seed 19 active listings, 20th succeeds (201), 21st blocked (403 PLAN_LIMIT_REACHED)
    for (let i = 1; i <= 19; i += 1) {
      store.opportunities.push({
        id: makeUuid(6100 + i),
        owner_id: ENTERPRISE_OWNER_ID,
        status: 'published',
        title: `Existing Enterprise Listing ${i}`,
      });
    }
    const ent20 = await apiFetch('/api/opportunities', {
      method: 'POST',
      token: ENTERPRISE_OWNER_ID,
      body: JSON.stringify(validOppPayload(20)),
    });
    expect(ent20.status).toBe(201);
    const ent21 = await apiFetch('/api/opportunities', {
      method: 'POST',
      token: ENTERPRISE_OWNER_ID,
      body: JSON.stringify(validOppPayload(21)),
    });
    expect(ent21.status).toBe(403);
    expect(((await ent21.json()) as { code?: string }).code).toBe('PLAN_LIMIT_REACHED');
  });

  // ==========================================================================
  // 6. VERIFY MIGRATION SAFETY & PAYSTACK TEST MODE
  // ==========================================================================
  it('6. confirms migrations 0001-0004 only, no Migration 0005, and Paystack Test Mode active', () => {
    const migrationsDir = path.join(process.cwd(), 'supabase', 'migrations');
    const files = fs.readdirSync(migrationsDir).sort();
    expect(files).toEqual([
      '0001_initial_schema.sql',
      '0002_rls_policies.sql',
      '0003_storage_buckets_and_policies.sql',
      '0004_auth_views_grants_and_oauth_onboarding.sql',
    ]);
    expect(files.some((f) => f.includes('0005'))).toBe(false);

    const status = getPaystackStatus();
    expect(status.mode).toBe('test');
    expect(status.livePaymentsEnabled).toBe(false);
  });

  // ==========================================================================
  // 7. CONCURRENT PAYMENT RECONCILIATION RACE & INTERRUPTED RECOVERY TESTS
  // ==========================================================================
  it('7a. simultaneous verification + webhook (Promise.all) on a pending subscription payment claims strictly once and never extends period twice', async () => {
    const RACE_INVESTOR_ID = makeUuid(701);
    store.profiles.push({
      id: RACE_INVESTOR_ID,
      email: 'race-inv@test.ng',
      full_name: 'Race Investor',
      role: 'investor',
      account_status: 'active',
    });

    const ref = 'OSA_SUB_CONCURRENT_PENDING_01';
    store.payment_records.push({
      id: makeUuid(7001),
      user_id: RACE_INVESTOR_ID,
      subscription_id: null,
      opportunity_id: null,
      provider: 'paystack',
      purpose: 'subscription',
      provider_reference: ref,
      webhook_event_id: null,
      amount_minor: PAYSTACK_CATALOG.investor_premium.amountMinor,
      currency: 'NGN',
      status: 'pending',
      paid_at: null,
      metadata: { item_id: 'investor_premium' },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const tx = {
      reference: ref,
      status: 'success',
      domain: 'test',
      amount: PAYSTACK_CATALOG.investor_premium.amountMinor,
      currency: 'NGN',
      paid_at: new Date().toISOString(),
      metadata: {
        user_id: RACE_INVESTOR_ID,
        item_id: 'investor_premium',
        purpose: 'subscription',
      },
    };

    const subWritesBefore = hooks.subscriptionWrites;
    hooks.asyncReadYieldMs = 15; // Force BOTH callers to read status='pending' before either updates!
    try {
      const [verifyOutcome, webhookOutcome] = await Promise.all([
        reconcileVerifiedPaystackTransaction({
          adminSupabase: getAdminClient(),
          expectedUserId: RACE_INVESTOR_ID,
          expectedUserRole: 'investor',
          mode: 'test',
          transaction: tx,
        }),
        reconcileVerifiedPaystackTransaction({
          adminSupabase: getAdminClient(),
          expectedUserId: RACE_INVESTOR_ID,
          expectedUserRole: 'investor',
          mode: 'test',
          webhookEventId: 'paystack_evt_race_sub_01',
          transaction: tx,
        }),
      ]);

      expect('error' in verifyOutcome).toBe(false);
      expect('error' in webhookOutcome).toBe(false);
      if (!('error' in verifyOutcome) && !('error' in webhookOutcome)) {
        // Strictly ONE winner claims & activates; the concurrent loser gets alreadyProcessed=true
        const winners = [verifyOutcome, webhookOutcome].filter((r) => !r.alreadyProcessed);
        const losers = [verifyOutcome, webhookOutcome].filter((r) => r.alreadyProcessed);
        expect(winners.length).toBe(1);
        expect(losers.length).toBe(1);
        expect(winners[0].activated).toBe(true);
      }
    } finally {
      hooks.asyncReadYieldMs = 0;
    }

    // Strictly ONE subscription write and ONE payment_records row linked to subscription_id
    expect(hooks.subscriptionWrites - subWritesBefore).toBe(1);
    const matchingPayments = store.payment_records.filter((p) => p.provider_reference === ref);
    expect(matchingPayments.length).toBe(1);
    expect(matchingPayments[0].status).toBe('succeeded');
    expect(matchingPayments[0].subscription_id).toBeTruthy();

    const matchingSubs = store.subscriptions.filter((s) => s.user_id === RACE_INVESTOR_ID);
    expect(matchingSubs.length).toBe(1);
    expect(matchingSubs[0].provider_subscription_code).toBe(`plan:investor_premium:${ref}`);

    // Late out-of-order charge.failed webhook MUST NOT downgrade a succeeded payment
    const lateFail = await reconcileVerifiedPaystackTransaction({
      adminSupabase: getAdminClient(),
      expectedUserId: RACE_INVESTOR_ID,
      expectedUserRole: 'investor',
      mode: 'test',
      webhookEventId: 'paystack_evt_late_fail_01',
      transaction: { ...tx, status: 'failed' },
    });
    expect('error' in lateFail).toBe(false);
    expect(store.payment_records.find((p) => p.provider_reference === ref)?.status).toBe('succeeded');
  });

  it('7b. simultaneous verification + webhook (Promise.all) on a Premium Report (with and without prior pending row) creates strictly one record and never duplicates unlocks', async () => {
    const RACE_REPORT_INV = makeUuid(702);
    store.profiles.push({
      id: RACE_REPORT_INV,
      email: 'race-rpt@test.ng',
      full_name: 'Race Report Investor',
      role: 'investor',
      account_status: 'active',
    });

    // Case 1: No prior pending row (tests Path C pure INSERT + 23505 unique constraint race)
    const refInsertRace = 'OSA_RPT_CONCURRENT_INSERT_01';
    const rptTx1 = {
      reference: refInsertRace,
      status: 'success',
      domain: 'test',
      amount: PAYSTACK_CATALOG.premium_report.amountMinor,
      currency: 'NGN',
      paid_at: new Date().toISOString(),
      metadata: {
        user_id: RACE_REPORT_INV,
        item_id: 'premium_report',
        purpose: 'premium_report',
        opportunity_id: OPP_B_ID,
      },
    };

    hooks.asyncReadYieldMs = 15;
    try {
      const [resA, resB] = await Promise.all([
        reconcileVerifiedPaystackTransaction({
          adminSupabase: getAdminClient(),
          expectedUserId: RACE_REPORT_INV,
          expectedUserRole: 'investor',
          mode: 'test',
          transaction: rptTx1,
        }),
        reconcileVerifiedPaystackTransaction({
          adminSupabase: getAdminClient(),
          expectedUserId: RACE_REPORT_INV,
          expectedUserRole: 'investor',
          mode: 'test',
          webhookEventId: 'paystack_evt_rpt_race_01',
          transaction: rptTx1,
        }),
      ]);

      expect('error' in resA).toBe(false);
      expect('error' in resB).toBe(false);
      if (!('error' in resA) && !('error' in resB)) {
        const freshCount = [resA, resB].filter((r) => !r.alreadyProcessed).length;
        const dupCount = [resA, resB].filter((r) => r.alreadyProcessed).length;
        expect(freshCount).toBe(1);
        expect(dupCount).toBe(1);
      }
    } finally {
      hooks.asyncReadYieldMs = 0;
    }

    const rptRows = store.payment_records.filter((p) => p.provider_reference === refInsertRace);
    expect(rptRows.length).toBe(1);
    expect(rptRows[0].status).toBe('succeeded');

    // Buyer can now access OPP_B_ID premium report via server endpoint (200)
    const reportRes = await apiFetch(`/api/opportunities/${OPP_B_ID}/premium-report`, {
      token: RACE_REPORT_INV,
    });
    expect(reportRes.status).toBe(200);
    const reportBody = (await reportRes.json()) as { investmentThesis: string };
    expect(reportBody.investmentThesis).toBe('CONFIDENTIAL_PREMIUM_THESIS_OPP_B');
  });

  it('7c. interrupted reconciliation (DB failure between payment recording and subscription activation) preserves payment and recovers safely under concurrent retry', async () => {
    const RECOVER_INV_ID = makeUuid(703);
    store.profiles.push({
      id: RECOVER_INV_ID,
      email: 'recover-inv@test.ng',
      full_name: 'Recovery Investor',
      role: 'investor',
      account_status: 'active',
    });

    const ref = 'OSA_SUB_INTERRUPTED_RECOVERY_01';
    store.payment_records.push({
      id: makeUuid(7003),
      user_id: RECOVER_INV_ID,
      subscription_id: null,
      opportunity_id: null,
      provider: 'paystack',
      purpose: 'subscription',
      provider_reference: ref,
      webhook_event_id: null,
      amount_minor: PAYSTACK_CATALOG.investor_enterprise.amountMinor,
      currency: 'NGN',
      status: 'pending',
      paid_at: null,
      metadata: { item_id: 'investor_enterprise' },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    const tx = {
      reference: ref,
      status: 'success',
      domain: 'test',
      amount: PAYSTACK_CATALOG.investor_enterprise.amountMinor,
      currency: 'NGN',
      paid_at: new Date().toISOString(),
      metadata: {
        user_id: RECOVER_INV_ID,
        item_id: 'investor_enterprise',
        purpose: 'subscription',
      },
    };

    // Inject transient DB error on subscriptions insert right after payment_records is claimed
    hooks.failNextSubWriteError = 'Simulated transient PostgreSQL timeout on subscriptions write';
    const interruptedRes = await reconcileVerifiedPaystackTransaction({
      adminSupabase: getAdminClient(),
      expectedUserId: RECOVER_INV_ID,
      expectedUserRole: 'investor',
      mode: 'test',
      transaction: tx,
    });

    expect('error' in interruptedRes).toBe(true);
    if ('error' in interruptedRes) {
      expect(interruptedRes.status).toBe(503);
    }

    // Payment MUST remain recorded as 'succeeded' with retry_required (never lost!)
    const afterInterruptRow = store.payment_records.find((p) => p.provider_reference === ref);
    expect(afterInterruptRow?.status).toBe('succeeded');
    expect(afterInterruptRow?.subscription_id).toBeNull();
    expect(
      (afterInterruptRow?.metadata as Record<string, unknown> | undefined)?.reconciliation_state
    ).toBe('retry_required');
    expect(store.subscriptions.filter((s) => s.user_id === RECOVER_INV_ID).length).toBe(0);

    // Now fire TWO simultaneous recovery retries (e.g., user clicks Retry Verify while Paystack retries webhook)
    const subWritesBeforeRecovery = hooks.subscriptionWrites;
    hooks.asyncReadYieldMs = 15;
    try {
      const [retry1, retry2] = await Promise.all([
        reconcileVerifiedPaystackTransaction({
          adminSupabase: getAdminClient(),
          expectedUserId: RECOVER_INV_ID,
          expectedUserRole: 'investor',
          mode: 'test',
          transaction: tx,
        }),
        reconcileVerifiedPaystackTransaction({
          adminSupabase: getAdminClient(),
          expectedUserId: RECOVER_INV_ID,
          expectedUserRole: 'investor',
          mode: 'test',
          webhookEventId: 'paystack_evt_recover_retry_01',
          transaction: tx,
        }),
      ]);

      expect('error' in retry1).toBe(false);
      expect('error' in retry2).toBe(false);
      if (!('error' in retry1) && !('error' in retry2)) {
        const activatedWinners = [retry1, retry2].filter((r) => !r.alreadyProcessed && r.activated);
        const alreadyInFlight = [retry1, retry2].filter((r) => r.alreadyProcessed);
        expect(activatedWinners.length).toBe(1);
        expect(alreadyInFlight.length).toBe(1);
      }
    } finally {
      hooks.asyncReadYieldMs = 0;
    }

    // Exactly 1 subscription created, linked to payment_records, reconciliation_state = 'completed'
    expect(hooks.subscriptionWrites - subWritesBeforeRecovery).toBe(1);
    const recoveredRow = store.payment_records.find((p) => p.provider_reference === ref);
    expect(recoveredRow?.subscription_id).toBeTruthy();
    expect(
      (recoveredRow?.metadata as Record<string, unknown> | undefined)?.reconciliation_state
    ).toBe('completed');
    expect(store.subscriptions.filter((s) => s.user_id === RECOVER_INV_ID).length).toBe(1);
  });

  it('7d. crash after subscription write but before payment_records.subscription_id back-link recovers without extending current_period_end twice', async () => {
    const BACKLINK_INV_ID = makeUuid(704);
    store.profiles.push({
      id: BACKLINK_INV_ID,
      email: 'backlink-inv@test.ng',
      full_name: 'Backlink Investor',
      role: 'investor',
      account_status: 'active',
    });

    const ref = 'OSA_SUB_BACKLINK_CRASH_01';
    const tx = {
      reference: ref,
      status: 'success',
      domain: 'test',
      amount: PAYSTACK_CATALOG.investor_premium.amountMinor,
      currency: 'NGN',
      paid_at: new Date().toISOString(),
      metadata: {
        user_id: BACKLINK_INV_ID,
        item_id: 'investor_premium',
        purpose: 'subscription',
      },
    };

    // Fail the payment_records.subscription_id back-link AFTER subscriptions is written!
    hooks.failNextPaymentLinkError = 'Simulated crash before payment_records.subscription_id link';
    const firstAttempt = await reconcileVerifiedPaystackTransaction({
      adminSupabase: getAdminClient(),
      expectedUserId: BACKLINK_INV_ID,
      expectedUserRole: 'investor',
      mode: 'test',
      transaction: tx,
    });
    expect('error' in firstAttempt).toBe(true);

    const subAfterCrash = store.subscriptions.find((s) => s.user_id === BACKLINK_INV_ID);
    expect(subAfterCrash).toBeDefined();
    const originalPeriodEnd = subAfterCrash?.current_period_end;
    const subWritesAfterCrash = hooks.subscriptionWrites;

    // Retry must recognize provider_subscription_code already matches ref, link subscription_id,
    // and NOT write/extend subscriptions a second time!
    const recovery = await reconcileVerifiedPaystackTransaction({
      adminSupabase: getAdminClient(),
      expectedUserId: BACKLINK_INV_ID,
      expectedUserRole: 'investor',
      mode: 'test',
      activationClaimLeaseMs: ACTIVATION_CLAIM_LEASE_MS,
      transaction: tx,
    });
    expect('error' in recovery).toBe(false);
    expect(hooks.subscriptionWrites).toBe(subWritesAfterCrash);
    expect(
      store.subscriptions.find((s) => s.user_id === BACKLINK_INV_ID)?.current_period_end
    ).toBe(originalPeriodEnd);
    expect(
      store.payment_records.find((p) => p.provider_reference === ref)?.subscription_id
    ).toBe(subAfterCrash?.id);
  });

  // ==========================================================================
  // 8. COMPLETE OWNER SUBSCRIPTION STORAGE & LIFECYCLE VERIFICATION
  // ==========================================================================
  it('8. verifies Owner Starter, Growth, and Enterprise storage, dashboard identification, payment history, upgrade/downgrade, cancellation, expiration, manual renewal, and cross-role isolation', async () => {
    const LIFECYCLE_OWNER_ID = makeUuid(801);
    store.profiles.push({
      id: LIFECYCLE_OWNER_ID,
      email: 'lifecycle-owner@test.ng',
      full_name: 'Lifecycle Owner',
      role: 'owner',
      account_status: 'active',
    });

    // Helper to activate an Owner plan via reconciliation
    const activateOwnerPlan = async (
      itemId: 'owner_starter' | 'owner_growth' | 'owner_enterprise',
      ref: string
    ) => {
      const res = await reconcileVerifiedPaystackTransaction({
        adminSupabase: getAdminClient(),
        expectedUserId: LIFECYCLE_OWNER_ID,
        expectedUserRole: 'owner',
        mode: 'test',
        transaction: {
          reference: ref,
          status: 'success',
          domain: 'test',
          amount: PAYSTACK_CATALOG[itemId].amountMinor,
          currency: 'NGN',
          paid_at: new Date().toISOString(),
          metadata: {
            user_id: LIFECYCLE_OWNER_ID,
            item_id: itemId,
            purpose: 'subscription',
          },
        },
      });
      expect('error' in res).toBe(false);
      return res;
    };

    // 1) Activate Owner Starter (₦15,000 -> 1 active listing)
    await activateOwnerPlan('owner_starter', 'OSA_SUB_OWN_LIFE_S1');
    const starterSubRes = await apiFetch('/api/payments/subscription', { token: LIFECYCLE_OWNER_ID });
    expect(starterSubRes.status).toBe(200);
    const starterBody = (await starterSubRes.json()) as {
      entitlements: {
        planId: string;
        planLabel: string;
        isActiveSubscription: boolean;
        limits: { maxPublishedOpportunities: number; canExpressInterest: boolean };
      };
    };
    expect(starterBody.entitlements.planId).toBe('owner_starter');
    expect(starterBody.entitlements.planLabel).toBe('Owner Starter');
    expect(starterBody.entitlements.isActiveSubscription).toBe(true);
    expect(starterBody.entitlements.limits.maxPublishedOpportunities).toBe(1);
    expect(starterBody.entitlements.limits.canExpressInterest).toBe(false);

    // 2) Upgrade to Owner Growth (₦35,000 -> 5 active listings)
    await activateOwnerPlan('owner_growth', 'OSA_SUB_OWN_LIFE_G1');
    const growthSubRes = await apiFetch('/api/payments/subscription', { token: LIFECYCLE_OWNER_ID });
    const growthBody = (await growthSubRes.json()) as {
      entitlements: { planId: string; planLabel: string; limits: { maxPublishedOpportunities: number } };
    };
    expect(growthBody.entitlements.planId).toBe('owner_growth');
    expect(growthBody.entitlements.planLabel).toBe('Owner Growth');
    expect(growthBody.entitlements.limits.maxPublishedOpportunities).toBe(5);

    // 3) Upgrade to Owner Enterprise (₦75,000 -> 20 active listings)
    await activateOwnerPlan('owner_enterprise', 'OSA_SUB_OWN_LIFE_E1');
    const entSubRes = await apiFetch('/api/payments/subscription', { token: LIFECYCLE_OWNER_ID });
    const entBody = (await entSubRes.json()) as {
      entitlements: { planId: string; planLabel: string; limits: { maxPublishedOpportunities: number } };
    };
    expect(entBody.entitlements.planId).toBe('owner_enterprise');
    expect(entBody.entitlements.planLabel).toBe('Owner Enterprise');
    expect(entBody.entitlements.limits.maxPublishedOpportunities).toBe(20);

    // Publish 2 listings under Enterprise
    for (let i = 1; i <= 2; i += 1) {
      const r = await apiFetch('/api/opportunities', {
        method: 'POST',
        token: LIFECYCLE_OWNER_ID,
        body: JSON.stringify({
          title: `Lifecycle Venture #${i}`,
          category: 'Business',
          sector: 'FinTech',
          location: 'Lagos, Nigeria',
          stage: 'Growth',
          shortDescription: 'Owner lifecycle verification listing for quota testing.',
          fullDescription: 'Detailed venture narrative for Owner plan upgrade and downgrade checks.',
        }),
      });
      expect(r.status).toBe(201);
    }

    // 4) Downgrade to Owner Starter (cap=1): existing 2 listings preserved, 3rd blocked (403)
    await activateOwnerPlan('owner_starter', 'OSA_SUB_OWN_LIFE_DOWN_S2');
    const downgradedRes = await apiFetch('/api/payments/subscription', { token: LIFECYCLE_OWNER_ID });
    const downgradedBody = (await downgradedRes.json()) as {
      entitlements: { planId: string; limits: { maxPublishedOpportunities: number } };
    };
    expect(downgradedBody.entitlements.planId).toBe('owner_starter');
    expect(downgradedBody.entitlements.limits.maxPublishedOpportunities).toBe(1);
    expect(store.opportunities.filter((o) => o.owner_id === LIFECYCLE_OWNER_ID).length).toBe(2);

    const blockedThird = await apiFetch('/api/opportunities', {
      method: 'POST',
      token: LIFECYCLE_OWNER_ID,
      body: JSON.stringify({
        title: 'Lifecycle Venture #3 Should Block',
        category: 'Business',
        sector: 'FinTech',
        location: 'Lagos, Nigeria',
        stage: 'Growth',
        shortDescription: 'Should be blocked after downgrade to Starter.',
        fullDescription: 'Starter allows 1 active listing; 2 already exist.',
      }),
    });
    expect(blockedThird.status).toBe(403);

    // 5) Owner payment history displays accurate labels, NGN amounts, and references
    const historyRes = await apiFetch('/api/payments/history', { token: LIFECYCLE_OWNER_ID });
    expect(historyRes.status).toBe(200);
    const historyBody = (await historyRes.json()) as {
      records: Array<{ itemId: string; itemLabel: string; amountMinor: number; currency: string }>;
    };
    expect(historyBody.records.length).toBe(4);
    expect(historyBody.records.map((r) => r.itemId).sort()).toEqual([
      'owner_enterprise',
      'owner_growth',
      'owner_starter',
      'owner_starter',
    ]);
    expect(historyBody.records.every((r) => r.currency === 'NGN')).toBe(true);

    // 6) Cancel at period end -> retains active status until current_period_end
    const ownerCancelRes = await apiFetch('/api/payments/subscription/cancel', {
      method: 'POST',
      token: LIFECYCLE_OWNER_ID,
    });
    expect(ownerCancelRes.status).toBe(200);
    const afterCancelSub = await apiFetch('/api/payments/subscription', { token: LIFECYCLE_OWNER_ID });
    const afterCancelBody = (await afterCancelSub.json()) as {
      subscription: { cancelAtPeriodEnd: boolean };
      entitlements: { isActiveSubscription: boolean; planId: string };
    };
    expect(afterCancelBody.subscription.cancelAtPeriodEnd).toBe(true);
    expect(afterCancelBody.entitlements.isActiveSubscription).toBe(true);
    expect(afterCancelBody.entitlements.planId).toBe('owner_starter');

    // 7) Expire Owner subscription -> reverts to Owner Free (0 publishing quota), preserves existing records
    const ownerSubRow = store.subscriptions.find((s) => s.user_id === LIFECYCLE_OWNER_ID);
    expect(ownerSubRow).toBeDefined();
    if (ownerSubRow) {
      ownerSubRow.current_period_end = pastIso(2);
    }
    const expiredOwnerSubRes = await apiFetch('/api/payments/subscription', {
      token: LIFECYCLE_OWNER_ID,
    });
    const expiredOwnerBody = (await expiredOwnerSubRes.json()) as {
      entitlements: {
        planId: string;
        planLabel: string;
        isActiveSubscription: boolean;
        isExpired: boolean;
        limits: { maxPublishedOpportunities: number };
      };
    };
    expect(expiredOwnerBody.entitlements.planId).toBeNull();
    expect(expiredOwnerBody.entitlements.isActiveSubscription).toBe(false);
    expect(expiredOwnerBody.entitlements.isExpired).toBe(true);
    expect(expiredOwnerBody.entitlements.limits.maxPublishedOpportunities).toBe(0);

    // 8) Manual Owner renewal restores active Growth plan & clears cancel_at_period_end
    await activateOwnerPlan('owner_growth', 'OSA_SUB_OWN_LIFE_RENEW_G2');
    const renewedOwnerRes = await apiFetch('/api/payments/subscription', {
      token: LIFECYCLE_OWNER_ID,
    });
    const renewedOwnerBody = (await renewedOwnerRes.json()) as {
      subscription: { cancelAtPeriodEnd: boolean };
      entitlements: {
        planId: string;
        isActiveSubscription: boolean;
        isExpired: boolean;
        limits: { maxPublishedOpportunities: number };
      };
    };
    expect(renewedOwnerBody.subscription.cancelAtPeriodEnd).toBe(false);
    expect(renewedOwnerBody.entitlements.planId).toBe('owner_growth');
    expect(renewedOwnerBody.entitlements.isActiveSubscription).toBe(true);
    expect(renewedOwnerBody.entitlements.isExpired).toBe(false);
    expect(renewedOwnerBody.entitlements.limits.maxPublishedOpportunities).toBe(5);

    // 9) Cross-role isolation: an Owner row cannot be interpreted as an Investor plan, and vice versa
    const corruptedOwnerRow = resolveEffectiveSubscription({
      userRole: 'owner',
      subscriptionRow: {
        id: 'corrupt-sub',
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:investor_premium:OSA_SUB_WRONG_ROLE',
        current_period_start: pastIso(1),
        current_period_end: futureIso(29),
        cancel_at_period_end: false,
        canceled_at: null,
      },
    });
    expect(corruptedOwnerRow.isActive).toBe(false);
    expect(corruptedOwnerRow.limits.maxPublishedOpportunities).toBe(0);
    expect(corruptedOwnerRow.limits.canExpressInterest).toBe(false);

    const corruptedInvestorRow = resolveEffectiveSubscription({
      userRole: 'investor',
      subscriptionRow: {
        id: 'corrupt-sub-2',
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:owner_growth:OSA_SUB_WRONG_ROLE_2',
        current_period_start: pastIso(1),
        current_period_end: futureIso(29),
        cancel_at_period_end: false,
        canceled_at: null,
      },
    });
    expect(corruptedInvestorRow.isActive).toBe(false);
    expect(corruptedInvestorRow.planId).toBe('free');
    expect(corruptedInvestorRow.limits.maxSavedOpportunities).toBe(5);
    expect(corruptedInvestorRow.limits.canExpressInterest).toBe(false);

    // Reconciliation strictly rejects cross-role item activation (403)
    const crossRoleAttempt = await reconcileVerifiedPaystackTransaction({
      adminSupabase: getAdminClient(),
      expectedUserId: LIFECYCLE_OWNER_ID,
      expectedUserRole: 'owner',
      mode: 'test',
      transaction: {
        reference: 'OSA_SUB_CROSS_ROLE_BLOCK_01',
        status: 'success',
        domain: 'test',
        amount: PAYSTACK_CATALOG.investor_premium.amountMinor,
        currency: 'NGN',
        metadata: {
          user_id: LIFECYCLE_OWNER_ID,
          item_id: 'investor_premium',
          purpose: 'subscription',
        },
      },
    });
    expect('error' in crossRoleAttempt).toBe(true);
    if ('error' in crossRoleAttempt) {
      expect(crossRoleAttempt.status).toBe(403);
    }
  });

  // ==========================================================================
  // 9. ROLE SEPARATION, ADMIN PRIVILEGES & SCOUT REMOVAL VERIFICATION
  // ==========================================================================
  it('9. enforces Investor/Owner separation, preserves Admin privileges, and confirms Scout registration & /scout route are completely removed', async () => {
    // Investor cannot publish opportunities (403); Owner cannot submit Express Interest (403)
    const invCreateOpp = await apiFetch('/api/opportunities', {
      method: 'POST',
      token: ENTERPRISE_INVESTOR_ID,
      body: JSON.stringify({
        title: 'Unauthorized Investor Listing',
        category: 'Business',
        sector: 'FinTech',
        location: 'Lagos',
        stage: 'Growth',
        shortDescription: 'Investors must never be permitted to create listings.',
        fullDescription: 'Role-separation check for /api/opportunities.',
      }),
    });
    expect(invCreateOpp.status).toBe(403);

    const ownerExpressInterest = await apiFetch('/api/investor/interest-requests', {
      method: 'POST',
      token: ENTERPRISE_OWNER_ID,
      body: JSON.stringify({
        opportunityId: OPP_A_ID,
        ticketSize: '$100,000',
        message: 'Owners must not be permitted to submit investor interest requests.',
      }),
    });
    expect(ownerExpressInterest.status).toBe(403);

    // Admin retains privileged access to Premium Reports and opportunity creation without plan caps
    const adminReport = await apiFetch(`/api/opportunities/${OPP_B_ID}/premium-report`, {
      token: ADMIN_ID,
    });
    expect(adminReport.status).toBe(200);

    const adminCreateOpp = await apiFetch('/api/opportunities', {
      method: 'POST',
      token: ADMIN_ID,
      body: JSON.stringify({
        title: 'Admin Curated Listing Verification',
        category: 'Business',
        sector: 'Clean Energy',
        location: 'Lagos, Nigeria',
        stage: 'Growth',
        shortDescription: 'Admin-created listing verifying privileged access remains intact.',
        fullDescription: 'Confirming admin governance capabilities were not disrupted.',
      }),
    });
    expect(adminCreateOpp.status).toBe(201);

    // Registration rejects 'scout' and 'admin' account types (400)
    const scoutReg = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Rejected Scout',
        email: 'rejected-scout@test.ng',
        password: 'StrongPassword123!',
        accountType: 'scout',
        agreedToTerms: true,
      }),
    });
    expect(scoutReg.status).toBe(400);

    const adminReg = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Rejected Admin',
        email: 'rejected-admin@test.ng',
        password: 'StrongPassword123!',
        accountType: 'admin',
        agreedToTerms: true,
      }),
    });
    expect(adminReg.status).toBe(400);

    // Legacy ScoutDashboardPage & /scout route are completely removed
    expect(fs.existsSync(path.join(process.cwd(), 'src', 'pages', 'ScoutDashboardPage.tsx'))).toBe(false);
    expect('scout' in ROUTES).toBe(false);
    const appSource = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf8');
    expect(appSource).not.toContain('ScoutDashboardPage');
    expect(appSource).not.toContain('ROUTES.scout');
  });

  // ==========================================================================
  // 10. STAGING WEBHOOK TEST MODE SAFETY GUARDS
  // ==========================================================================
  it('10. enforces Test Mode webhook secret guard (blocks sk_live_ in test mode) and propagates 503 on transient DB failure for Paystack retries', async () => {
    const liveKeyBlocked = resolvePaystackWebhookSecret('sk_live_forbidden_key', undefined, 'test');
    expect('error' in liveKeyBlocked).toBe(true);
    if ('error' in liveKeyBlocked) {
      expect(liveKeyBlocked.status).toBe(403);
    }

    const prevEnabled = process.env.PAYSTACK_WEBHOOK_ENABLED;
    const prevSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
    process.env.PAYSTACK_WEBHOOK_ENABLED = 'true';
    process.env.PAYSTACK_WEBHOOK_SECRET = 'sk_test_staging_webhook_secret_01';

    try {
      const WH_RETRY_INV = makeUuid(905);
      store.profiles.push({
        id: WH_RETRY_INV,
        email: 'wh-retry@test.ng',
        full_name: 'Webhook Retry Investor',
        role: 'investor',
        account_status: 'active',
      });

      const payload = JSON.stringify({
        event: 'charge.success',
        data: {
          id: 77889911,
          reference: 'OSA_SUB_WH_503_RETRY_01',
          status: 'success',
          domain: 'test',
          amount: PAYSTACK_CATALOG.investor_premium.amountMinor,
          currency: 'NGN',
          metadata: {
            user_id: WH_RETRY_INV,
            item_id: 'investor_premium',
            purpose: 'subscription',
          },
        },
      });
      const sig = crypto
        .createHmac('sha512', process.env.PAYSTACK_WEBHOOK_SECRET)
        .update(payload)
        .digest('hex');

      // Inject transient DB error -> webhook MUST return 503 (NOT 400 or 200) so Paystack retries
      hooks.failNextSubWriteError = 'Temporary DB failure during webhook';
      const firstWhRes = await fetch(`${baseUrl}/api/payments/paystack/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': sig },
        body: payload,
      });
      expect(firstWhRes.status).toBe(503);

      // Paystack retries the same webhook -> succeeds (200) and activates subscription
      const retryWhRes = await fetch(`${baseUrl}/api/payments/paystack/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-paystack-signature': sig },
        body: payload,
      });
      expect(retryWhRes.status).toBe(200);
      expect(store.subscriptions.find((s) => s.user_id === WH_RETRY_INV)?.status).toBe('active');
    } finally {
      if (prevEnabled === undefined) delete process.env.PAYSTACK_WEBHOOK_ENABLED;
      else process.env.PAYSTACK_WEBHOOK_ENABLED = prevEnabled;
      if (prevSecret === undefined) delete process.env.PAYSTACK_WEBHOOK_SECRET;
      else process.env.PAYSTACK_WEBHOOK_SECRET = prevSecret;
    }
  });
});
