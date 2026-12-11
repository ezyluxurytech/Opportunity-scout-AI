import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import fs from 'fs';
import http from 'http';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, DbAccountRole } from '../src/lib/supabase/database.types';
import { createApiApp } from '../server/app';
import { fetchLiveConversations, fetchLiveNotifications } from '../src/services/supabaseData';

const ROOT = path.resolve(import.meta.dir, '..');

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf-8');
}

function makeUuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

function createMinimalOpportunityStore() {
  const ownerId = makeUuid(101);
  const insertedOpps: Array<Record<string, unknown>> = [];

  const futureIso = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString();
  const tables: Record<string, Array<Record<string, unknown>>> = {
    profiles: [
      {
        id: ownerId,
        email: 'owner@opportunityscout.test',
        full_name: 'Owner Test',
        role: 'owner' as DbAccountRole,
        account_status: 'active',
      },
    ],
    subscriptions: [
      {
        id: makeUuid(201),
        user_id: ownerId,
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'SUB_TEST_OWNER_STARTER',
        current_period_start: new Date().toISOString(),
        current_period_end: futureIso,
        cancel_at_period_end: false,
        canceled_at: null,
        created_at: new Date().toISOString(),
      },
    ],
    payment_records: [
      {
        id: makeUuid(301),
        user_id: ownerId,
        purpose: 'subscription',
        opportunity_id: null,
        status: 'succeeded',
        metadata: { item_id: 'owner_growth' },
        paid_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      },
    ],
    opportunities: insertedOpps,
  };

  function makeQuery(tableName: string) {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let isHeadCount = false;
    let pendingInsert: Record<string, unknown> | null = null;

    const execute = async () => {
      if (pendingInsert) {
        const created = {
          id: makeUuid(500 + insertedOpps.length),
          created_at: new Date().toISOString(),
          published_at: pendingInsert.published_at ?? new Date().toISOString(),
          ...pendingInsert,
        };
        insertedOpps.push(created);
        return { data: created, error: null };
      }

      const rows = (tables[tableName] ?? []).filter((r) => filters.every((fn) => fn(r)));
      if (isHeadCount) {
        return { data: null, count: rows.length, error: null };
      }
      return { data: rows, error: null };
    };

    const builder: Record<string, unknown> = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) isHeadCount = true;
        return builder;
      },
      insert(payload: Record<string, unknown>) {
        pendingInsert = payload;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      async maybeSingle() {
        const res = await execute();
        if (Array.isArray(res.data)) {
          return { data: res.data[0] ?? null, error: null };
        }
        return res;
      },
      async single() {
        const res = await execute();
        if (Array.isArray(res.data)) {
          return { data: res.data[0] ?? null, error: res.data[0] ? null : { message: 'Not found' } };
        }
        return res;
      },
      then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
        return execute().then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  const fakeClient = {
    auth: {
      async getUser(token?: string) {
        if (token === 'owner-token') {
          return {
            data: { user: { id: ownerId, email: 'owner@opportunityscout.test' } },
            error: null,
          };
        }
        return { data: { user: null }, error: { message: 'Invalid token' } };
      },
    },
    from(tableName: string) {
      return makeQuery(tableName);
    },
  } as unknown as SupabaseClient<Database>;

  return {
    ownerId,
    insertedOpps,
    createUserClient: () => fakeClient,
    getAdminClient: () => fakeClient,
  };
}

describe('OpportunityScout Full Application Audit — Regression Suite', () => {
  let server: http.Server;
  let baseUrl = '';
  const mockStore = createMinimalOpportunityStore();

  beforeAll(async () => {
    const app = createApiApp({
      createUserClient: mockStore.createUserClient,
      getAdminClient: mockStore.getAdminClient,
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('BUG #1 regression: POST /api/opportunities accepts { title, status, date } milestones sent by OwnerDashboardPage', async () => {
    const res = await fetch(`${baseUrl}/api/opportunities`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({
        title: 'Lagos Solar Cold-Chain Hubs',
        category: 'Business',
        sector: 'Clean Energy',
        location: 'Lagos, Nigeria',
        stage: 'Growth Stage',
        shortDescription: 'Modular solar-powered cold storage hubs serving fresh produce markets.',
        fullDescription:
          'Operating 6 profitable solar cold-storage nodes with 92% utilization and expanding to 18 sites.',
        fundingTarget: '$500K Seed',
        metrics: [{ label: 'Target Raise', value: '$500K' }],
        milestones: [
          { title: 'Initial Submission & Review Queued', status: 'In Progress', date: 'Today' },
        ],
      }),
    });

    const data = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(201);
    expect(typeof data.id).toBe('string');
    const saved = mockStore.insertedOpps[mockStore.insertedOpps.length - 1];
    expect(saved.milestones).toEqual([
      { title: 'Initial Submission & Review Queued', status: 'In Progress', date: 'Today' },
    ]);
  });

  it('BUG #1 regression: POST /api/opportunities also accepts legacy { phase, status, date } milestones and normalizes to title', async () => {
    const res = await fetch(`${baseUrl}/api/opportunities`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({
        title: 'Abuja Agri-Logistics Network',
        category: 'Business',
        sector: 'Agriculture',
        location: 'Abuja, Nigeria',
        stage: 'Early Stage',
        shortDescription: 'Farm-to-market aggregation and refrigerated freight platform.',
        fullDescription:
          'Connecting 400 smallholder cooperatives directly with commercial off-takers across North-Central Nigeria.',
        fundingTarget: '$300K Pre-Seed',
        milestones: [{ phase: 'Pilot Distribution Rollout', status: 'Completed', date: 'Q1 2026' }],
      }),
    });

    expect(res.status).toBe(201);
    const saved = mockStore.insertedOpps[mockStore.insertedOpps.length - 1];
    expect(saved.milestones).toEqual([
      { title: 'Pilot Distribution Rollout', status: 'Completed', date: 'Q1 2026' },
    ]);
  });

  it('BUG #2 regression: OpportunityDetailsPage declares zero React hooks after the !opportunity early return', () => {
    const source = readProjectFile('src/pages/OpportunityDetailsPage.tsx');
    const earlyReturnIdx = source.indexOf('if (!opportunity)');
    expect(earlyReturnIdx).toBeGreaterThan(0);
    const afterEarlyReturn = source.slice(earlyReturnIdx);
    expect(afterEarlyReturn).not.toMatch(/\buse(State|Effect|Memo|Callback|Ref|SearchParams)\s*\(/);
  });

  it('BUG #3 regression: OpportunityDetailsPage links with ?opportunity= and AIAnalysisWorkspacePage reads ?opportunity= or ?id=', () => {
    const detailsSource = readProjectFile('src/pages/OpportunityDetailsPage.tsx');
    const aiSource = readProjectFile('src/pages/AIAnalysisWorkspacePage.tsx');
    expect(detailsSource).toContain('`${ROUTES.aiAnalysis}?opportunity=${opportunity.id}`');
    expect(detailsSource).not.toContain('`${ROUTES.aiAnalysis}?id=${opportunity.id}`');
    expect(aiSource).toContain("searchParams.get('opportunity') || searchParams.get('id')");
  });

  it('BUG #4 regression: MessagesPage uses a real file input, signed downloads, and ?tab=Documents without hardcoded PDF string', () => {
    const msgSource = readProjectFile('src/pages/MessagesPage.tsx');
    const detailsSource = readProjectFile('src/pages/OpportunityDetailsPage.tsx');
    expect(msgSource).not.toContain('Investment_Terms_Draft.pdf');
    expect(msgSource).toContain('type="file"');
    expect(msgSource).toContain('getAuthorizedAttachmentDownloadUrl');
    expect(msgSource).toContain('?tab=Documents');
    expect(detailsSource).toContain("searchParams.get('tab')");
  });

  it('BUG #4 & #8 regression: fetchLiveConversations maps message_attachments and fetchLiveNotifications maps actionUrl', async () => {
    const userId = makeUuid(1);
    const partnerId = makeUuid(2);
    const connId = makeUuid(10);
    const msgId = makeUuid(20);
    const attId = makeUuid(30);
    const oppId = makeUuid(40);

    const mockSupabase = {
      from(table: string) {
        const rowsByTable: Record<string, unknown[]> = {
          connections: [
            {
              id: connId,
              opportunity_id: oppId,
              investor_id: userId,
              owner_id: partnerId,
              status: 'active',
              last_message_at: '2026-04-01T10:00:00Z',
            },
          ],
          messages: [
            {
              id: msgId,
              connection_id: connId,
              sender_id: partnerId,
              body: 'Here is our financial model.',
              created_at: '2026-04-01T10:05:00Z',
            },
          ],
          connected_profile_summaries: [
            {
              id: partnerId,
              full_name: 'Ada Founder',
              organization: 'SolarCo',
              avatar_url: null,
            },
          ],
          message_attachments: [
            {
              id: attId,
              message_id: msgId,
              connection_id: connId,
              file_name: 'SolarCo_Model_2026.pdf',
            },
          ],
          notifications: [
            {
              id: makeUuid(50),
              user_id: userId,
              type: 'interest_accepted',
              title: 'Interest Request Accepted',
              body: 'You can now message Ada Founder directly.',
              action_url: '/messages',
              is_read: false,
              created_at: '2026-04-01T10:06:00Z',
            },
          ],
        };

        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          order: () => chain,
          limit: () => chain,
          then: (resolve: (v: unknown) => unknown) =>
            Promise.resolve({ data: rowsByTable[table] ?? [], error: null }).then(resolve),
        };
        return chain;
      },
    } as unknown as SupabaseClient<Database>;

    const convs = await fetchLiveConversations(mockSupabase, userId, []);
    expect(convs).toHaveLength(1);
    expect(convs[0].messages).toHaveLength(1);
    expect(convs[0].messages[0].attachment).toBe('SolarCo_Model_2026.pdf');
    expect(convs[0].messages[0].attachmentId).toBe(attId);

    const notes = await fetchLiveNotifications(mockSupabase, userId);
    expect(notes).toHaveLength(1);
    expect(notes[0].actionUrl).toBe('/messages');
    expect(notes[0].isRead).toBe(false);
  });

  it('BUG #5, #6, #7, #9, #10, #11, #12 regression: critical UI & state guards remain in place', () => {
    const appSource = readProjectFile('src/App.tsx');
    const marketingSource = readProjectFile('src/pages/MarketingPages.tsx');
    const aiSource = readProjectFile('src/pages/AIAnalysisWorkspacePage.tsx');
    const discoverSource = readProjectFile('src/pages/DiscoverPage.tsx');
    const adminSource = readProjectFile('src/pages/AdminDashboardPage.tsx');
    const publicLayoutSource = readProjectFile('src/components/PublicLayout.tsx');
    const ownerSource = readProjectFile('src/pages/OwnerDashboardPage.tsx');
    const investorSource = readProjectFile('src/pages/InvestorDashboardPage.tsx');

    // BUG #5: Accepting interest refreshes live conversations
    expect(appSource).toContain("if (status === 'Accepted')");
    expect(appSource).toContain('fetchLiveConversations(client, currentUserId, opportunities)');

    // BUG #6: Premium report verification triggers workspace refresh even when activatedPlan is null
    expect(marketingSource).toContain('if (res.verified && onPlanVerified)');
    expect(appSource).toContain('const handlePlanVerified = (plan: UserProfile[\'plan\'] | null)');

    // BUG #7: AIAnalysisWorkspacePage restricts Edit/Refresh to authorized owner/admin
    expect(aiSource).toContain('canManageOpportunity');
    expect(ownerSource).toContain('Edit Opportunity');

    // BUG #8: Notifications tabs exist on Investor & Owner dashboards
    expect(investorSource).toContain("activeNav === 'notifications'");
    expect(ownerSource).toContain("activeNav === 'notifications'");

    // BUG #9: DiscoverPage hides sample notice in live mode and resets activeTab & searchParams
    expect(discoverSource).toContain('showSampleNotice');
    expect(discoverSource).toContain("setActiveTab('All');");
    expect(appSource).toContain('if (isLiveSupabaseEnabled() && !currentUserId)');

    // BUG #11: AdminDashboardPage prevents self-suspension & removes hardcoded Phase 1 in live mode
    expect(adminSource).toContain('Current Admin');
    expect(adminSource).toContain('Registered Users');
    expect(appSource).toContain('Administrators cannot suspend their own active account.');

    // BUG #12: PublicLayout includes Pricing and hides Login when signed in
    expect(publicLayoutSource).toContain("{ label: 'Pricing', to: ROUTES.pricing }");
    expect(publicLayoutSource).toContain("...(!currentRole ? [{ label: 'Login', to: ROUTES.login }] : [])");
  });

  it('Project constraints check: migrations 0001-0004 only (no 0005), no OpportunityScout AI branding in app code', () => {
    const migrations = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).sort();
    expect(migrations).toEqual([
      '0001_initial_schema.sql',
      '0002_rls_policies.sql',
      '0003_storage_buckets_and_policies.sql',
      '0004_auth_views_grants_and_oauth_onboarding.sql',
    ]);

    const indexHtml = readProjectFile('index.html');
    expect(indexHtml).not.toMatch(/Opportunity\s*Scout\s*AI/i);
    expect(indexHtml).toContain('OpportunityScout');
  });

  it('Google OAuth callback regression: AuthCallbackPage never strands spinner on parent re-render or PKCE race', () => {
    const authPagesSource = readProjectFile('src/pages/AuthPages.tsx');
    const appSource = readProjectFile('src/App.tsx');
    const supabaseDataSource = readProjectFile('src/services/supabaseData.ts');

    // App memoizes handleAuthSuccess
    expect(appSource).toContain('const handleAuthSuccess = useCallback(');

    // AuthCallbackPage keeps callbacks in refs, reuses in-flight promise across remounts, and has timeout/catch recovery
    const callbackSection = authPagesSource.slice(
      authPagesSource.indexOf('export const AuthCallbackPage')
    );
    expect(callbackSection).toContain('onAuthSuccessRef');
    expect(callbackSection).toContain('inFlightCallbackRef');
    expect(callbackSection).toContain('[location.search, location.hash, attemptId]');
    expect(callbackSection).not.toContain('[location.search, location.hash, navigate, onAuthSuccess]');
    expect(callbackSection).toContain('Try Again');

    // completeOAuthCallbackLive checks post-error getSession() and waits for detectSessionInUrl SIGNED_IN
    expect(supabaseDataSource).toContain('waitForOAuthSession');
    expect(supabaseDataSource).toContain('const controller = new AbortController()');
  });
});
