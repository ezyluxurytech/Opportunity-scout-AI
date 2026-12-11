import { describe, expect, it } from 'bun:test';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import { hasPermission, Permission, ROLE_PERMISSIONS, STORAGE_BUCKETS } from '../src/lib/rbac';
import {
  AuthenticatedRequest,
  createAuthMiddleware,
  extractBearerToken,
  isSafeConfinedStoragePath,
} from '../server/middleware/auth';
import {
  checkCatalogItemEligibility,
  classifyPaystackTransactionStatus,
  getPaystackStatus,
  isValidPaystackReference,
  PAYSTACK_CATALOG,
  reconcileVerifiedPaystackTransaction,
  resolveEffectiveSubscription,
  resolvePaystackSecretKey,
  validatePaystackTransactionForActivation,
  verifyPaystackWebhookSignature,
} from '../server/paystack';
import {
  getEnvironmentReadiness,
  isValidSupabaseUrl,
  REQUIRED_PHASE3_ENV_VARS,
} from '../server/env';
import { createRateLimiter } from '../server/middleware/rateLimit';
import {
  AI_DECISION_SUPPORT_DISCLAIMER,
  persistOpportunityAnalysis,
  runOpenAIInvestorRecommendations,
  runOpenAIOpportunityAnalysis,
} from '../server/openai';
import type { DbAccountRole, DbAccountStatus } from '../src/lib/supabase/database.types';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    headers: {} as Record<string, string>,
    setHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & {
    statusCode: number;
    body: unknown;
    headers: Record<string, string>;
  };
}

function createMockReq(overrides: Partial<AuthenticatedRequest> = {}): AuthenticatedRequest {
  return {
    headers: {},
    params: {},
    ...overrides,
  } as AuthenticatedRequest;
}

const VALID_UUID_1 = '11111111-1111-4111-8111-111111111111';
const VALID_UUID_2 = '22222222-2222-4222-8222-222222222222';
const VALID_UUID_3 = '33333333-3333-4333-8333-333333333333';
const VALID_UUID_4 = '44444444-4444-4444-8444-444444444444';

// ============================================================================
// 1. RBAC PERMISSION MATRIX TESTS
// ============================================================================
describe('RBAC Permission Matrix (src/lib/rbac.ts)', () => {
  it('enforces least-privilege permissions for Investor', () => {
    expect(hasPermission('investor', 'opportunities:read_published')).toBe(true);
    expect(hasPermission('investor', 'interest_requests:create')).toBe(true);
    expect(hasPermission('investor', 'connections:message_own')).toBe(true);
    expect(hasPermission('investor', 'billing:view_own')).toBe(true);

    // Must NOT hold owner, scout, or admin privileges
    expect(hasPermission('investor', 'opportunities:create')).toBe(false);
    expect(hasPermission('investor', 'opportunities:verify_and_publish')).toBe(false);
    expect(hasPermission('investor', 'documents:upload_own')).toBe(false);
    expect(hasPermission('investor', 'documents:audit_all')).toBe(false);
    expect(hasPermission('investor', 'scout_activities:log')).toBe(false);
    expect(hasPermission('investor', 'users:manage_all')).toBe(false);
    expect(hasPermission('investor', 'audit_logs:read')).toBe(false);
  });

  it('enforces least-privilege permissions for Opportunity Owner', () => {
    expect(hasPermission('owner', 'opportunities:create')).toBe(true);
    expect(hasPermission('owner', 'opportunities:edit_own')).toBe(true);
    expect(hasPermission('owner', 'documents:upload_own')).toBe(true);
    expect(hasPermission('owner', 'interest_requests:decide_own')).toBe(true);
    expect(hasPermission('owner', 'connections:message_own')).toBe(true);

    // Must NOT self-publish, submit investor requests, or hold admin/scout powers
    expect(hasPermission('owner', 'opportunities:verify_and_publish')).toBe(false);
    expect(hasPermission('owner', 'interest_requests:create')).toBe(false);
    expect(hasPermission('owner', 'documents:audit_all')).toBe(false);
    expect(hasPermission('owner', 'users:manage_all')).toBe(false);
    expect(hasPermission('owner', 'audit_logs:read')).toBe(false);
  });

  it('enforces least-privilege permissions for Scout', () => {
    expect(hasPermission('scout', 'opportunities:review_queue')).toBe(true);
    expect(hasPermission('scout', 'scout_activities:log')).toBe(true);
    expect(hasPermission('scout', 'ai_analysis:read_latest')).toBe(true);

    // Must NOT publish, create deals, message privately, or manage users
    expect(hasPermission('scout', 'opportunities:verify_and_publish')).toBe(false);
    expect(hasPermission('scout', 'opportunities:create')).toBe(false);
    expect(hasPermission('scout', 'connections:message_own')).toBe(false);
    expect(hasPermission('scout', 'users:manage_all')).toBe(false);
    expect(hasPermission('scout', 'audit_logs:read')).toBe(false);
  });

  it('grants governance permissions to Administrator and denies unauthenticated callers', () => {
    expect(hasPermission('admin', 'opportunities:verify_and_publish')).toBe(true);
    expect(hasPermission('admin', 'users:manage_all')).toBe(true);
    expect(hasPermission('admin', 'audit_logs:read')).toBe(true);
    expect(hasPermission('admin', 'documents:audit_all')).toBe(true);

    const allPerms = Object.values(ROLE_PERMISSIONS).flat() as Permission[];
    for (const perm of allPerms) {
      expect(hasPermission(null, perm)).toBe(false);
      expect(hasPermission(undefined, perm)).toBe(false);
    }
  });
});

// ============================================================================
// 2. EXPRESS AUTH, OWNERSHIP & SIGNED-URL AUTHORIZATION TESTS
// ============================================================================
describe('Express Auth & Authorization Middleware (server/middleware/auth.ts)', () => {
  it('validates Bearer token format and rejects malformed/oversized/control-char tokens', () => {
    expect(extractBearerToken({ headers: {} })).toBeNull();
    expect(extractBearerToken({ headers: { authorization: 'Basic abc' } })).toBeNull();
    expect(extractBearerToken({ headers: { authorization: 'Bearer   ' } })).toBeNull();
    expect(extractBearerToken({ headers: { authorization: 'Bearer tok en' } })).toBeNull();
    expect(extractBearerToken({ headers: { authorization: 'Bearer tok\r\nen' } })).toBeNull();
    expect(extractBearerToken({ headers: { authorization: `Bearer ${'a'.repeat(9000)}` } })).toBeNull();
    expect(extractBearerToken({ headers: { authorization: 'Bearer header.payload.sig' } })).toBe(
      'header.payload.sig'
    );
  });

  it('validates Storage path confinement and blocks path traversal / escape attacks', () => {
    expect(isSafeConfinedStoragePath(`${VALID_UUID_1}/deck.pdf`, `${VALID_UUID_1}/`)).toBe(true);
    expect(
      isSafeConfinedStoragePath(`${VALID_UUID_1}/${VALID_UUID_2}/terms.pdf`, `${VALID_UUID_1}/${VALID_UUID_2}/`)
    ).toBe(true);

    // Traversal & prefix-escape payloads
    expect(isSafeConfinedStoragePath(`${VALID_UUID_1}/../${VALID_UUID_2}/secret.pdf`, `${VALID_UUID_1}/`)).toBe(false);
    expect(isSafeConfinedStoragePath(`${VALID_UUID_2}/secret.pdf`, `${VALID_UUID_1}/`)).toBe(false);
    expect(isSafeConfinedStoragePath(`/${VALID_UUID_1}/deck.pdf`, `${VALID_UUID_1}/`)).toBe(false);
    expect(isSafeConfinedStoragePath(`${VALID_UUID_1}\\deck.pdf`, `${VALID_UUID_1}/`)).toBe(false);
    expect(isSafeConfinedStoragePath(`${VALID_UUID_1}/deck\u0000.pdf`, `${VALID_UUID_1}/`)).toBe(false);
    expect(isSafeConfinedStoragePath(`${VALID_UUID_1}/`, `${VALID_UUID_1}/`)).toBe(false);
  });

  function makeMockAuthStack(options: {
    authUserId?: string | null;
    profile?: {
      id: string;
      email: string;
      full_name: string;
      role: DbAccountRole;
      account_status: DbAccountStatus;
    } | null;
    opportunityRow?: { id: string; owner_id: string } | null;
    documentRow?: {
      id: string;
      opportunity_id: string;
      title: string;
      storage_bucket: string;
      storage_path: string;
    } | null;
    attachmentRow?: {
      id: string;
      connection_id: string;
      message_id: string;
      file_name: string;
      storage_bucket: string;
      storage_path: string;
    } | null;
  }) {
    let signedUrlCalls = 0;
    let lastSignArgs: { bucket: string; path: string; ttl: number } | null = null;

    const fakeUserClient = {
      auth: {
        getUser: async () =>
          options.authUserId
            ? { data: { user: { id: options.authUserId } }, error: null }
            : { data: { user: null }, error: { message: 'Invalid JWT' } },
      },
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            single: async () => {
              if (table === 'profiles') {
                return options.profile
                  ? { data: options.profile, error: null }
                  : { data: null, error: { message: 'Not found' } };
              }
              if (table === 'opportunities') {
                return options.opportunityRow
                  ? { data: options.opportunityRow, error: null }
                  : { data: null, error: { message: 'Denied by RLS' } };
              }
              if (table === 'opportunity_documents') {
                return options.documentRow
                  ? { data: options.documentRow, error: null }
                  : { data: null, error: { message: 'Denied by RLS' } };
              }
              if (table === 'message_attachments') {
                return options.attachmentRow
                  ? { data: options.attachmentRow, error: null }
                  : { data: null, error: { message: 'Denied by RLS' } };
              }
              return { data: null, error: { message: 'Unexpected table' } };
            },
          }),
        }),
      }),
    };

    const fakeAdminClient = {
      storage: {
        from: (bucket: string) => ({
          createSignedUrl: async (filePath: string, ttl: number) => {
            signedUrlCalls += 1;
            lastSignArgs = { bucket, path: filePath, ttl };
            return {
              data: { signedUrl: `https://storage.local/signed/${bucket}/${filePath}?ttl=${ttl}` },
              error: null,
            };
          },
        }),
      },
    };

    const mw = createAuthMiddleware({
      createUserClient: () => fakeUserClient as never,
      getAdminClient: () => fakeAdminClient as never,
    });

    return {
      mw,
      fakeUserClient: fakeUserClient as never,
      getSignedUrlCalls: () => signedUrlCalls,
      getLastSignArgs: () => lastSignArgs,
    };
  }

  it('rejects unauthenticated and invalid-JWT requests with 401', async () => {
    const { mw } = makeMockAuthStack({ authUserId: null });

    const reqNoHeader = createMockReq();
    const resNoHeader = createMockRes();
    let nextCalled = false;
    await mw.requireAuth(reqNoHeader, resNoHeader, (() => { nextCalled = true; }) as NextFunction);
    expect(resNoHeader.statusCode).toBe(401);
    expect(nextCalled).toBe(false);

    const reqBadJwt = createMockReq({ headers: { authorization: 'Bearer invalid.jwt.token' } });
    const resBadJwt = createMockRes();
    await mw.requireAuth(reqBadJwt, resBadJwt, (() => { nextCalled = true; }) as NextFunction);
    expect(resBadJwt.statusCode).toBe(401);
    expect(nextCalled).toBe(false);
  });

  it('blocks suspended accounts immediately with 403 at requireAuth', async () => {
    const { mw } = makeMockAuthStack({
      authUserId: VALID_UUID_1,
      profile: {
        id: VALID_UUID_1,
        email: 'suspended@example.com',
        full_name: 'Suspended User',
        role: 'investor',
        account_status: 'suspended',
      },
    });

    const req = createMockReq({ headers: { authorization: 'Bearer valid.jwt.token' } });
    const res = createMockRes();
    let nextCalled = false;
    await mw.requireAuth(req, res, (() => { nextCalled = true; }) as NextFunction);

    expect(res.statusCode).toBe(403);
    expect(nextCalled).toBe(false);
    expect(req.authUser).toBeUndefined();
  });

  it('enforces role, permission, and active-account guards on protected routes', () => {
    const { mw } = makeMockAuthStack({});

    // Pending account blocked from role-gated routes
    const pendingReq = createMockReq({
      authUser: {
        id: VALID_UUID_1,
        email: 'pending@example.com',
        fullName: 'Pending Owner',
        role: 'owner',
        accountStatus: 'pending_verification',
      },
    });
    const pendingRes = createMockRes();
    let called = false;
    mw.requireRole('owner')(pendingReq, pendingRes, (() => { called = true; }) as NextFunction);
    expect(pendingRes.statusCode).toBe(403);
    expect(called).toBe(false);

    // Active investor blocked from admin-only permission
    const invReq = createMockReq({
      authUser: {
        id: VALID_UUID_1,
        email: 'investor@example.com',
        fullName: 'Investor',
        role: 'investor',
        accountStatus: 'active',
      },
    });
    const invRes = createMockRes();
    mw.requirePermission('users:manage_all')(invReq, invRes, (() => { called = true; }) as NextFunction);
    expect(invRes.statusCode).toBe(403);
    expect(called).toBe(false);

    // Active admin allowed
    const adminReq = createMockReq({
      authUser: {
        id: VALID_UUID_2,
        email: 'admin@example.com',
        fullName: 'Admin',
        role: 'admin',
        accountStatus: 'active',
      },
    });
    const adminRes = createMockRes();
    mw.requirePermission('users:manage_all')(adminReq, adminRes, (() => { called = true; }) as NextFunction);
    expect(called).toBe(true);
  });

  it('blocks cross-owner opportunity mutations while permitting the true owner or admin', async () => {
    const { mw, fakeUserClient } = makeMockAuthStack({
      opportunityRow: { id: VALID_UUID_3, owner_id: VALID_UUID_1 },
    });

    // Owner B attempting to mutate Owner A's opportunity
    const crossOwnerReq = createMockReq({
      params: { opportunityId: VALID_UUID_3 },
      userSupabase: fakeUserClient,
      authUser: {
        id: VALID_UUID_2,
        email: 'owner.b@example.com',
        fullName: 'Owner B',
        role: 'owner',
        accountStatus: 'active',
      },
    });
    const crossRes = createMockRes();
    let nextCalled = false;
    await mw.requireOpportunityOwnershipOrAdmin()(
      crossOwnerReq,
      crossRes,
      (() => { nextCalled = true; }) as NextFunction
    );
    expect(crossRes.statusCode).toBe(403);
    expect(nextCalled).toBe(false);

    // True Owner A succeeds
    const ownerAReq = createMockReq({
      params: { opportunityId: VALID_UUID_3 },
      userSupabase: fakeUserClient,
      authUser: {
        id: VALID_UUID_1,
        email: 'owner.a@example.com',
        fullName: 'Owner A',
        role: 'owner',
        accountStatus: 'active',
      },
    });
    const ownerARes = createMockRes();
    await mw.requireOpportunityOwnershipOrAdmin()(
      ownerAReq,
      ownerARes,
      (() => { nextCalled = true; }) as NextFunction
    );
    expect(nextCalled).toBe(true);
  });

  it('NEVER calls createSignedUrl when RLS denies private document access or path is unsafe', async () => {
    // Case A: Unauthorized user (RLS returns null)
    const deniedStack = makeMockAuthStack({ documentRow: null });
    const reqDenied = createMockReq({
      userSupabase: deniedStack.fakeUserClient,
      authUser: {
        id: VALID_UUID_2,
        email: 'unapproved@example.com',
        fullName: 'Unapproved Investor',
        role: 'investor',
        accountStatus: 'active',
      },
    });
    const deniedRes = await deniedStack.mw.issueAuthorizedDocumentSignedUrl(reqDenied, VALID_UUID_4);
    expect('error' in deniedRes && deniedRes.status).toBe(403);
    expect(deniedStack.getSignedUrlCalls()).toBe(0);

    // Case B: Path traversal / cross-opportunity storage path tampering
    const traversalStack = makeMockAuthStack({
      documentRow: {
        id: VALID_UUID_4,
        opportunity_id: VALID_UUID_1,
        title: 'Evil.pdf',
        storage_bucket: STORAGE_BUCKETS.opportunityDocuments,
        storage_path: `${VALID_UUID_1}/../${VALID_UUID_2}/other_secret.pdf`,
      },
    });
    const reqTraversal = createMockReq({
      userSupabase: traversalStack.fakeUserClient,
      authUser: {
        id: VALID_UUID_1,
        email: 'owner@example.com',
        fullName: 'Owner',
        role: 'owner',
        accountStatus: 'active',
      },
    });
    const traversalRes = await traversalStack.mw.issueAuthorizedDocumentSignedUrl(reqTraversal, VALID_UUID_4);
    expect('error' in traversalRes && traversalRes.status).toBe(400);
    expect(traversalStack.getSignedUrlCalls()).toBe(0);

    // Case C: Pending/suspended account blocked before signing
    const pendingStack = makeMockAuthStack({
      documentRow: {
        id: VALID_UUID_4,
        opportunity_id: VALID_UUID_1,
        title: 'Deck.pdf',
        storage_bucket: STORAGE_BUCKETS.opportunityDocuments,
        storage_path: `${VALID_UUID_1}/deck.pdf`,
      },
    });
    const reqPending = createMockReq({
      userSupabase: pendingStack.fakeUserClient,
      authUser: {
        id: VALID_UUID_1,
        email: 'pending@example.com',
        fullName: 'Pending',
        role: 'investor',
        accountStatus: 'pending_verification',
      },
    });
    const pendingRes = await pendingStack.mw.issueAuthorizedDocumentSignedUrl(reqPending, VALID_UUID_4);
    expect('error' in pendingRes && pendingRes.status).toBe(403);
    expect(pendingStack.getSignedUrlCalls()).toBe(0);

    // Case D: Authorized active user gets short-lived signed URL with clamped TTL
    const okStack = makeMockAuthStack({
      documentRow: {
        id: VALID_UUID_4,
        opportunity_id: VALID_UUID_1,
        title: 'Audited Financials.pdf',
        storage_bucket: STORAGE_BUCKETS.opportunityDocuments,
        storage_path: `${VALID_UUID_1}/financials.pdf`,
      },
    });
    const reqOk = createMockReq({
      userSupabase: okStack.fakeUserClient,
      authUser: {
        id: VALID_UUID_2,
        email: 'approved@example.com',
        fullName: 'Approved Investor',
        role: 'investor',
        accountStatus: 'active',
      },
    });
    const okRes = await okStack.mw.issueAuthorizedDocumentSignedUrl(reqOk, VALID_UUID_4, 9999);
    expect('signedUrl' in okRes).toBe(true);
    expect(okStack.getSignedUrlCalls()).toBe(1);
    expect(okStack.getLastSignArgs()?.ttl).toBe(300); // clamped max 300s
  });

  it('enforces RLS and connection/message path confinement before signing message attachments', async () => {
    // Non-participant blocked by RLS
    const deniedStack = makeMockAuthStack({ attachmentRow: null });
    const reqDenied = createMockReq({
      userSupabase: deniedStack.fakeUserClient,
      authUser: {
        id: VALID_UUID_3,
        email: 'outsider@example.com',
        fullName: 'Outsider',
        role: 'investor',
        accountStatus: 'active',
      },
    });
    const denied = await deniedStack.mw.issueAuthorizedMessageAttachmentSignedUrl(reqDenied, VALID_UUID_4);
    expect('error' in denied && denied.status).toBe(403);
    expect(deniedStack.getSignedUrlCalls()).toBe(0);

    // Mismatched connection/message path rejected
    const badPathStack = makeMockAuthStack({
      attachmentRow: {
        id: VALID_UUID_4,
        connection_id: VALID_UUID_1,
        message_id: VALID_UUID_2,
        file_name: 'terms.pdf',
        storage_bucket: STORAGE_BUCKETS.messageAttachments,
        storage_path: `${VALID_UUID_3}/${VALID_UUID_2}/terms.pdf`,
      },
    });
    const reqBadPath = createMockReq({
      userSupabase: badPathStack.fakeUserClient,
      authUser: {
        id: VALID_UUID_1,
        email: 'participant@example.com',
        fullName: 'Participant',
        role: 'investor',
        accountStatus: 'active',
      },
    });
    const badPath = await badPathStack.mw.issueAuthorizedMessageAttachmentSignedUrl(reqBadPath, VALID_UUID_4);
    expect('error' in badPath && badPath.status).toBe(400);
    expect(badPathStack.getSignedUrlCalls()).toBe(0);

    // Valid participant gets signed URL
    const validStack = makeMockAuthStack({
      attachmentRow: {
        id: VALID_UUID_4,
        connection_id: VALID_UUID_1,
        message_id: VALID_UUID_2,
        file_name: 'terms.pdf',
        storage_bucket: STORAGE_BUCKETS.messageAttachments,
        storage_path: `${VALID_UUID_1}/${VALID_UUID_2}/terms.pdf`,
      },
    });
    const reqValid = createMockReq({
      userSupabase: validStack.fakeUserClient,
      authUser: {
        id: VALID_UUID_1,
        email: 'participant@example.com',
        fullName: 'Participant',
        role: 'investor',
        accountStatus: 'active',
      },
    });
    const valid = await validStack.mw.issueAuthorizedMessageAttachmentSignedUrl(reqValid, VALID_UUID_4, 60);
    expect('signedUrl' in valid).toBe(true);
    expect(validStack.getSignedUrlCalls()).toBe(1);
    expect(validStack.getLastSignArgs()?.bucket).toBe('message-attachments');
  });
});

// ============================================================================
// 3. SQL MIGRATION, RLS, STORAGE & TYPESCRIPT SCHEMA CONSISTENCY INVARIANTS
// ============================================================================
describe('SQL Migrations, Security Policies & TypeScript Schema Consistency', () => {
  const sql0001 = readProjectFile('supabase/migrations/0001_initial_schema.sql');
  const sql0002 = readProjectFile('supabase/migrations/0002_rls_policies.sql');
  const sql0003 = readProjectFile('supabase/migrations/0003_storage_buckets_and_policies.sql');
  const dbTypes = readProjectFile('src/lib/supabase/database.types.ts');
  const clientFile = readProjectFile('src/lib/supabase/client.ts');
  const envExample = readProjectFile('.env.example');

  const ALL_TABLES = [
    'profiles',
    'investor_profiles',
    'owner_profiles',
    'scout_profiles',
    'opportunities',
    'saved_opportunities',
    'opportunity_documents',
    'opportunity_ai_analyses',
    'interest_requests',
    'connections',
    'messages',
    'message_attachments',
    'notifications',
    'subscriptions',
    'payment_records',
    'scout_activities',
    'admin_audit_logs',
  ];

  function stripSqlComments(sql: string): string {
    return sql
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/--[^\n]*/g, '');
  }

  function stripJsComments(code: string): string {
    return code
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
  }

  it('contains zero destructive DDL statements across all migrations', () => {
    for (const sql of [sql0001, sql0002, sql0003]) {
      const stripped = stripSqlComments(sql);
      expect(stripped).not.toMatch(/\bDROP\s+TABLE\b/i);
      expect(stripped).not.toMatch(/\bDROP\s+TYPE\b/i);
      expect(stripped).not.toMatch(/\bTRUNCATE\b/i);
    }
  });

  it('enables Row Level Security on every single application table (17/17)', () => {
    for (const table of ALL_TABLES) {
      expect(sql0001).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(sql0002).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
      expect(dbTypes).toContain(`${table}: {`);
    }
  });

  it('hardens every SQL function with SET search_path = pg_catalog, public and revokes PUBLIC/anon', () => {
    const combinedSql = [sql0001, sql0002, sql0003].join('\n');
    const fnBlocks = combinedSql.match(/CREATE\s+OR\s+REPLACE\s+FUNCTION[\s\S]*?\$\$;/gi) ?? [];
    expect(fnBlocks.length).toBeGreaterThanOrEqual(20);

    for (const fn of fnBlocks) {
      expect(fn).toMatch(/SET\s+search_path\s*=\s*pg_catalog,\s*public/i);
    }

    const rlsHelpers = [
      'is_active_account()',
      'current_user_role()',
      'is_admin()',
      'is_active_scout()',
      'is_opportunity_owner(UUID)',
      'scout_can_review_opportunity(UUID)',
      'has_approved_opportunity_access(UUID)',
      'is_connection_participant(UUID)',
      'is_active_connection_participant(UUID)',
      'shares_connection_with(UUID)',
    ];
    for (const helper of rlsHelpers) {
      expect(sql0002).toContain(`REVOKE ALL ON FUNCTION public.${helper} FROM PUBLIC, anon;`);
      expect(sql0002).toContain(`GRANT EXECUTE ON FUNCTION public.${helper} TO authenticated;`);
    }
    expect(sql0003).toContain('REVOKE ALL ON FUNCTION public.try_parse_uuid(TEXT) FROM PUBLIC, anon;');
  });

  it('enforces column-immutability & anti-escalation triggers on all sensitive tables', () => {
    const expectedTriggers = [
      'trg_profiles_prevent_escalation',
      'trg_owner_profiles_protect_admin',
      'trg_opportunities_protect_governance',
      'trg_opportunity_documents_protect',
      'trg_interest_requests_protect',
      'trg_connections_protect',
      'trg_messages_immutable',
      'trg_notifications_protect',
    ];
    for (const trg of expectedTriggers) {
      expect(sql0001).toContain(`CREATE TRIGGER ${trg}`);
    }
  });

  it('enforces append-only admin_audit_logs and admin/server-only payment & subscription writes', () => {
    const stripped0002 = stripSqlComments(sql0002);
    // Zero UPDATE/DELETE policies on admin_audit_logs
    expect(stripped0002).not.toMatch(/ON\s+public\.admin_audit_logs\s+FOR\s+(UPDATE|DELETE|ALL)/i);

    // Payment & subscription writes must be admin-only (service_role bypasses RLS for verified webhooks)
    expect(stripped0002).toContain('CREATE POLICY "subscriptions_manage_admin_only"');
    expect(stripped0002).toContain('CREATE POLICY "payment_records_manage_admin_only"');
    expect(stripped0002).not.toMatch(/ON\s+public\.(subscriptions|payment_records)\s+FOR\s+(INSERT|UPDATE|DELETE)/i);
  });

  it('splits anon vs authenticated public read policies and qualifies all RLS EXISTS outer references', () => {
    const stripped0002 = stripSqlComments(sql0002);
    const verificationSql = readProjectFile('supabase/tests/security_rls_verification.sql');

    // Split anon policies must exist and must NOT call is_active_account()
    expect(stripped0002).toContain('CREATE POLICY "opportunities_select_published_anon"');
    expect(stripped0002).toContain('CREATE POLICY "opportunities_select_published_authenticated"');
    expect(stripped0002).toContain('CREATE POLICY "ai_analyses_select_published_latest_anon"');
    expect(stripped0002).toContain('CREATE POLICY "ai_analyses_select_published_latest_authenticated"');

    const anonOppPolicy = stripped0002.match(
      /CREATE POLICY "opportunities_select_published_anon"[\s\S]*?;/
    )?.[0];
    const anonAiPolicy = stripped0002.match(
      /CREATE POLICY "ai_analyses_select_published_latest_anon"[\s\S]*?;/
    )?.[0];
    expect(anonOppPolicy).toBeDefined();
    expect(anonAiPolicy).toBeDefined();
    expect(anonOppPolicy).not.toContain('is_active_account');
    expect(anonAiPolicy).not.toContain('is_active_account');

    // Outer table qualifications preventing column-shadowing tautologies
    expect(stripped0002).toContain('o.owner_id = interest_requests.owner_id');
    expect(stripped0002).toContain('ir.investor_id = connections.investor_id');
    expect(stripped0002).toContain('ir.opportunity_id = connections.opportunity_id');
    expect(stripped0002).toContain('m.connection_id = message_attachments.connection_id');

    // Verification SQL uses account_type (not role), valid >= 10 char short_description, and tests anon role
    expect(verificationSql).not.toContain("'Short pub'");
    expect(verificationSql).toContain('"account_type":"owner"');
    expect(verificationSql).toContain('"account_type":"admin"');
    expect(verificationSql).toContain("EXECUTE 'SET LOCAL ROLE anon'");
  });

  it('enforces Storage bucket privacy, traversal protection, and scoped Scout access', () => {
    expect(sql0003).toMatch(/'opportunity-documents',\s*'opportunity-documents',\s*FALSE/i);
    expect(sql0003).toMatch(/'message-attachments',\s*'message-attachments',\s*FALSE/i);
    expect(sql0003).toContain('public.scout_can_review_opportunity(');
    expect(sql0003).toContain("name NOT LIKE '%..%'");
    // Explicit WITH CHECK on Storage UPDATE policies
    const updatePolicies = sql0003.match(/FOR\s+UPDATE[\s\S]*?;/gi) ?? [];
    expect(updatePolicies.length).toBeGreaterThanOrEqual(2);
    for (const pol of updatePolicies) {
      expect(pol).toMatch(/WITH\s+CHECK/i);
    }
  });

  it('never exposes Supabase service_role key to browser code, public-config, or .env.example secrets', () => {
    const clientCodeOnly = stripJsComments(clientFile);
    const dataServiceCodeOnly = stripJsComments(readProjectFile('src/services/supabaseData.ts'));
    const serverSupabaseCode = readProjectFile('server/supabase.ts');

    expect(clientCodeOnly).not.toContain('SERVICE_ROLE');
    expect(clientCodeOnly).not.toContain('service_role');
    expect(dataServiceCodeOnly).not.toContain('SERVICE_ROLE');
    expect(dataServiceCodeOnly).not.toContain('service_role');
    // getPublicSupabaseConfig must return only url, anonKey, isConfigured
    expect(serverSupabaseCode).toContain('export function getPublicSupabaseConfig()');
    expect(envExample).toContain('SUPABASE_SERVICE_ROLE_KEY="YOUR_SUPABASE_SERVICE_ROLE_KEY"');
    expect(envExample).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/); // no real JWTs
  });

  it('keeps TypeScript database definitions synchronized with SQL views and nullable FKs', () => {
    expect(dbTypes).toContain('uploaded_by: string | null;');
    expect(dbTypes).toContain('opportunity_public_owner_summary:');
    expect(dbTypes).toContain('connected_profile_summaries:');
    expect(dbTypes).toContain('is_active_account:');
    expect(dbTypes).toContain('scout_can_review_opportunity:');
    expect(dbTypes).toContain('shares_connection_with:');
    expect(dbTypes).toContain('try_parse_uuid:');
    expect(dbTypes).toContain("export type DbPaymentProvider = 'paystack' | 'manual';");
    expect(dbTypes).toContain("export type DbPaymentPurpose = 'subscription' | 'premium_report';");
  });

  it('removes all Flutterwave references and keeps Paystack secret keys strictly server-side', () => {
    const filesToCheck = [
      '.env.example',
      'supabase/migrations/0001_initial_schema.sql',
      'src/lib/supabase/database.types.ts',
      'src/services/payments.ts',
      'src/pages/MarketingPages.tsx',
      'server/paystack.ts',
      'server/app.ts',
      'server.ts',
    ];
    for (const file of filesToCheck) {
      expect(readProjectFile(file).toLowerCase()).not.toContain('flutterwave');
    }

    const frontendPaymentCode = stripJsComments(readProjectFile('src/services/payments.ts'));
    expect(frontendPaymentCode).not.toContain('PAYSTACK_SECRET_KEY');
    expect(frontendPaymentCode).not.toContain('sk_test_');
    expect(frontendPaymentCode).not.toContain('sk_live_');
  });
});

// ============================================================================
// 4. PAYSTACK SOLE PAYMENT GATEWAY (TEST MODE & VERIFICATION SECURITY)
// ============================================================================
describe('Paystack Sole Payment Gateway (server/paystack.ts)', () => {
  it('defaults to Test Mode with webhook disabled and blocks sk_live_ keys in Test Mode', () => {
    const status = getPaystackStatus();
    expect(status.provider).toBe('paystack');
    expect(status.mode).toBe('test');
    expect(status.livePaymentsEnabled).toBe(false);
    expect(status.webhookEnabled).toBe(false);

    // Live keys must be strictly blocked while in test mode
    const liveBlocked = resolvePaystackSecretKey('sk_live_fake_live_key_123456', 'test');
    expect('error' in liveBlocked && liveBlocked.status).toBe(403);

    // Placeholder keys rejected with 503
    const placeholderBlocked = resolvePaystackSecretKey('sk_test_YOUR_PAYSTACK_TEST_SECRET_KEY', 'test');
    expect('error' in placeholderBlocked && placeholderBlocked.status).toBe(503);

    // Valid test key accepted in test mode
    const testAccepted = resolvePaystackSecretKey('sk_test_abcdef1234567890', 'test');
    expect('key' in testAccepted).toBe(true);
  });

  it('verifies Paystack HMAC-SHA512 webhook signatures with constant-time comparison', () => {
    const secret = 'test_webhook_secret_xyz';
    const rawBody = Buffer.from(JSON.stringify({ event: 'charge.success', data: { reference: 'OSA_SUB_123456' } }));
    const validSig = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');

    expect(verifyPaystackWebhookSignature(rawBody, validSig, secret)).toBe(true);
    expect(verifyPaystackWebhookSignature(rawBody, '0'.repeat(128), secret)).toBe(false);
    expect(verifyPaystackWebhookSignature(Buffer.from('{"tampered":true}'), validSig, secret)).toBe(false);
    expect(verifyPaystackWebhookSignature(rawBody, 'short-invalid', secret)).toBe(false);
    expect(verifyPaystackWebhookSignature(rawBody, undefined, secret)).toBe(false);
  });

  it('activates subscriptions ONLY after verified successful Test Mode NGN payment with matching user, amount, and currency', async () => {
    expect(isValidPaystackReference('OSA_SUB_1733550000_a1b2c3d4')).toBe(true);
    expect(isValidPaystackReference('../evil/ref')).toBe(false);
    expect(isValidPaystackReference('short')).toBe(false);

    // All server-side Paystack catalog items are priced in NGN (kobo)
    for (const catalogItem of Object.values(PAYSTACK_CATALOG)) {
      expect(catalogItem.currency).toBe('NGN');
      expect(catalogItem.amountMinor).toBeGreaterThan(0);
    }

    const item = PAYSTACK_CATALOG.investor_premium;
    const baseTx = {
      reference: 'OSA_SUB_1733550000_a1b2c3d4',
      status: 'success',
      domain: 'test',
      amount: item.amountMinor,
      currency: 'NGN',
      metadata: {
        user_id: VALID_UUID_1,
        item_id: item.id,
        purpose: item.purpose,
        plan_code: item.planCode,
      },
    };

    // Valid verified transaction passes
    expect(
      validatePaystackTransactionForActivation({
        transaction: baseTx,
        expectedUserId: VALID_UUID_1,
        expectedItem: item,
        expectedMode: 'test',
      }).ok
    ).toBe(true);

    // Failed/pending status rejected
    expect(
      validatePaystackTransactionForActivation({
        transaction: { ...baseTx, status: 'failed' },
        expectedUserId: VALID_UUID_1,
        expectedItem: item,
        expectedMode: 'test',
      }).ok
    ).toBe(false);

    // Live domain rejected while in Test Mode
    expect(
      validatePaystackTransactionForActivation({
        transaction: { ...baseTx, domain: 'live' },
        expectedUserId: VALID_UUID_1,
        expectedItem: item,
        expectedMode: 'test',
      }).ok
    ).toBe(false);

    // Cross-user reference hijack rejected
    expect(
      validatePaystackTransactionForActivation({
        transaction: baseTx,
        expectedUserId: VALID_UUID_2,
        expectedItem: item,
        expectedMode: 'test',
      }).ok
    ).toBe(false);

    // Underpaid amount tampering rejected
    expect(
      validatePaystackTransactionForActivation({
        transaction: { ...baseTx, amount: item.amountMinor - 100 },
        expectedUserId: VALID_UUID_1,
        expectedItem: item,
        expectedMode: 'test',
      }).ok
    ).toBe(false);

    // Currency mismatch rejected (USD rejected when catalog requires NGN)
    expect(
      validatePaystackTransactionForActivation({
        transaction: { ...baseTx, currency: 'USD' },
        expectedUserId: VALID_UUID_1,
        expectedItem: item,
        expectedMode: 'test',
      }).ok
    ).toBe(false);

    // Browser redirect guard only permits official HTTPS Paystack checkout URLs
    const { isSafePaystackAuthorizationUrl } = await import('../src/services/payments');
    expect(isSafePaystackAuthorizationUrl('https://checkout.paystack.com/abc123')).toBe(true);
    expect(isSafePaystackAuthorizationUrl('http://checkout.paystack.com/abc123')).toBe(false);
    expect(isSafePaystackAuthorizationUrl('javascript:alert(1)')).toBe(false);
    expect(isSafePaystackAuthorizationUrl('https://evil.example.com/paystack')).toBe(false);

    // Server-side opportunity publishing route enforces auth, active status, owner/admin role, and server-bound governance
    const serverAppCode = readProjectFile('server/app.ts');
    expect(serverAppCode).toMatch(
      /app\.post\(\s*'\/api\/opportunities',\s*requireAuth,\s*requireActiveAccount,\s*requireRole\('owner',\s*'admin'\),\s*opportunityCreateRateLimiter/s
    );
    expect(serverAppCode).toContain("status: 'published'");
    expect(serverAppCode).toContain("verification_state: 'pending'");
  });
});

// ============================================================================
// 5. PHASE 3 ENVIRONMENT CONFIGURATION & SECRET ISOLATION VERIFICATION
// ============================================================================
describe('Phase 3 Environment & Secret Isolation (server/env.ts, .env.example, .gitignore)', () => {
  it('declares all 10 required Phase 3 variables in .env.example and excludes .env files from Git', () => {
    const envExample = readProjectFile('.env.example');
    const gitignore = readProjectFile('.gitignore');

    for (const varName of REQUIRED_PHASE3_ENV_VARS) {
      expect(envExample).toContain(`${varName}=`);
    }
    expect(envExample).toContain('PAYSTACK_MODE="test"');
    expect(envExample).toContain('PAYSTACK_WEBHOOK_ENABLED="false"');

    expect(gitignore).toContain('.env*');
    expect(gitignore).toContain('!.env.example');
  });

  it('never leaks raw secret values in readiness reports and validates Supabase URLs safely', () => {
    const fakeSecret = 'sk_test_super_secret_should_never_appear';
    const report = getEnvironmentReadiness({
      VITE_SUPABASE_URL: 'https://demo-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon_public_key_value',
      SUPABASE_URL: 'https://demo-project.supabase.co',
      SUPABASE_ANON_KEY: 'anon_public_key_value',
      SUPABASE_SERVICE_ROLE_KEY: 'service_role_secret_value',
      OPENAI_API_KEY: 'sk-proj-fake-openai',
      PAYSTACK_SECRET_KEY: fakeSecret,
      PAYSTACK_WEBHOOK_SECRET: 'whsec_fake_secret',
      PAYSTACK_MODE: 'test',
      PAYSTACK_WEBHOOK_ENABLED: 'false',
    });

    expect(report.missing).toEqual([]);
    expect(report.supabaseReady).toBe(true);
    expect(report.openAiReady).toBe(true);
    expect(report.paystackTestReady).toBe(true);
    expect(JSON.stringify(report)).not.toContain(fakeSecret);
    expect(JSON.stringify(report)).not.toContain('service_role_secret_value');

    // Rejects non-HTTPS external URLs and flags live Paystack keys
    expect(isValidSupabaseUrl('http://evil.example.com')).toBe(false);
    expect(isValidSupabaseUrl('https://valid.supabase.co')).toBe(true);

    const liveKeyReport = getEnvironmentReadiness({
      PAYSTACK_MODE: 'test',
      PAYSTACK_SECRET_KEY: 'sk_live_not_allowed_in_test',
    });
    expect(liveKeyReport.paystackTestReady).toBe(false);
    expect(liveKeyReport.warnings.some((w) => w.includes('Live Paystack key'))).toBe(true);
  });

  it('restricts VITE_ env usage in src/ strictly to public Supabase URL and anon key', () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) srcFiles.push(full);
      }
    };
    walk(path.join(ROOT, 'src'));

    const forbiddenServerSecrets = [
      'SUPABASE_SERVICE_ROLE_KEY',
      'OPENAI_API_KEY',
      'PAYSTACK_SECRET_KEY',
      'PAYSTACK_WEBHOOK_SECRET',
    ];

    for (const filePath of srcFiles) {
      const code = fs.readFileSync(filePath, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
      for (const secretName of forbiddenServerSecrets) {
        expect(code).not.toContain(secretName);
      }
    }
  });

  it('classifies Supabase JWT and modern sb_ keys accurately without ever echoing raw values', async () => {
    const { classifySupabaseKeyFormat, getDetailedEnvDiagnostics } = await import('../server/env');
    const makeFakeJwt = (role: string) => {
      const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const p = Buffer.from(JSON.stringify({ role, iss: 'supabase' })).toString('base64url');
      return `${h}.${p}.fakeSignatureSegment123`;
    };

    const anonJwt = makeFakeJwt('anon');
    const serviceJwt = makeFakeJwt('service_role');

    expect(classifySupabaseKeyFormat(anonJwt)).toBe('jwt_anon');
    expect(classifySupabaseKeyFormat(serviceJwt)).toBe('jwt_service_role');
    expect(classifySupabaseKeyFormat('sb_publishable_demoKeyValue12345')).toBe('sb_publishable');
    expect(classifySupabaseKeyFormat('sb_secret_demoKeyValue12345')).toBe('sb_secret');
    expect(classifySupabaseKeyFormat('YOUR_SUPABASE_ANON_KEY')).toBe('missing_or_placeholder');

    const diag = getDetailedEnvDiagnostics({
      VITE_SUPABASE_URL: 'https://demo.supabase.co',
      SUPABASE_URL: 'https://demo.supabase.co',
      VITE_SUPABASE_ANON_KEY: anonJwt,
      SUPABASE_ANON_KEY: anonJwt,
      SUPABASE_SERVICE_ROLE_KEY: serviceJwt,
      OPENAI_API_KEY: 'sk-proj-secretOpenAiKeyValue123456',
      PAYSTACK_SECRET_KEY: 'sk_test_secretPaystackKeyValue123456',
      PAYSTACK_WEBHOOK_SECRET: 'whsec_secretWebhookValue123456',
      PAYSTACK_MODE: 'test',
      PAYSTACK_WEBHOOK_ENABLED: 'false',
    });

    expect(diag.readiness.detected.length).toBe(10);
    expect(diag.readiness.missing).toEqual([]);
    expect(diag.supabase.viteAnonCompatible).toBe(true);
    expect(diag.supabase.serverAnonCompatible).toBe(true);
    expect(diag.supabase.serviceRoleCompatible).toBe(true);
    expect(diag.supabase.serviceRoleDistinctFromAnon).toBe(true);
    expect(diag.openai.keyFormatValid).toBe(true);
    expect(diag.paystack.modeIsTest).toBe(true);
    expect(diag.paystack.webhookEnabled).toBe(false);

    const serialized = JSON.stringify(diag);
    expect(serialized).not.toContain(anonJwt);
    expect(serialized).not.toContain(serviceJwt);
    expect(serialized).not.toContain('sk-proj-secretOpenAiKeyValue123456');
    expect(serialized).not.toContain('sk_test_secretPaystackKeyValue123456');
    expect(serialized).not.toContain('whsec_secretWebhookValue123456');
    expect(serialized).not.toContain('https://demo.supabase.co');
  });
});

// ============================================================================
// 6. OPENAI SOLE AI PROVIDER, ENDPOINT SECURITY, RATE LIMITING & PERSISTENCE
// ============================================================================
describe('OpenAI Sole AI Provider, Endpoint Security, Rate Limiting & Persistence', () => {
  it('removes all Gemini SDK and GEMINI_API_KEY references from application code and config', () => {
    const pkg = readProjectFile('package.json');
    const envExample = readProjectFile('.env.example');
    const serverEntry = readProjectFile('server.ts');
    const serverApp = readProjectFile('server/app.ts');
    const vercelApiEntry = readProjectFile('api/index.ts');
    const aiService = readProjectFile('src/services/ai.ts');
    const investorDash = readProjectFile('src/pages/InvestorDashboardPage.tsx');

    expect(pkg).not.toContain('@google/genai');
    expect(pkg).toContain('"openai"');
    expect(envExample).not.toContain('GEMINI_API_KEY');
    expect(envExample).toContain('OPENAI_API_KEY=');

    for (const fileContent of [serverEntry, serverApp, vercelApiEntry, aiService, investorDash]) {
      expect(fileContent.toLowerCase()).not.toContain('@google/genai');
      expect(fileContent.toLowerCase()).not.toContain('gemini');
    }
  });

  it('enforces auth, active-account, role authorization, and rate limiting on ALL 3 Express AI endpoints', () => {
    const serverApp = readProjectFile('server/app.ts');

    // Verify all 3 AI routes are wired with requireAuth, requireActiveAccount, aiRateLimiter, and requireRole
    expect(serverApp).toMatch(
      /app\.post\(\s*'\/api\/opportunities\/:opportunityId\/analyze',\s*requireAuth,\s*requireActiveAccount,\s*aiRateLimiter,\s*requireRole\('owner',\s*'admin'\)/s
    );
    expect(serverApp).toMatch(
      /app\.post\(\s*'\/api\/analyze-opportunity',\s*requireAuth,\s*requireActiveAccount,\s*aiRateLimiter,\s*requireRole\('owner',\s*'admin'\)/s
    );
    expect(serverApp).toMatch(
      /app\.post\(\s*'\/api\/ai-recommendations',\s*requireAuth,\s*requireActiveAccount,\s*aiRateLimiter,\s*requireRole\('investor',\s*'admin'\)/s
    );
  });

  it('enforces per-user sliding-window rate limits and returns 429 with Retry-After', () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 2,
      keyPrefix: 'test-ai',
    });

    const userAReq = createMockReq({
      authUser: {
        id: VALID_UUID_1,
        email: 'a@example.com',
        fullName: 'User A',
        role: 'owner',
        accountStatus: 'active',
      },
    });
    const userBReq = createMockReq({
      authUser: {
        id: VALID_UUID_2,
        email: 'b@example.com',
        fullName: 'User B',
        role: 'owner',
        accountStatus: 'active',
      },
    });

    // First two requests for User A pass
    let nextCount = 0;
    const res1 = createMockRes();
    limiter(userAReq, res1, (() => { nextCount += 1; }) as NextFunction);
    expect(nextCount).toBe(1);
    expect(res1.headers['ratelimit-remaining']).toBe('1');

    const res2 = createMockRes();
    limiter(userAReq, res2, (() => { nextCount += 1; }) as NextFunction);
    expect(nextCount).toBe(2);
    expect(res2.headers['ratelimit-remaining']).toBe('0');

    // Third request for User A is blocked with 429 + Retry-After
    const res3 = createMockRes();
    limiter(userAReq, res3, (() => { nextCount += 1; }) as NextFunction);
    expect(nextCount).toBe(2);
    expect(res3.statusCode).toBe(429);
    expect(Number(res3.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // Separate user bucket (User B) is unaffected
    const resB = createMockRes();
    limiter(userBReq, resB, (() => { nextCount += 1; }) as NextFunction);
    expect(nextCount).toBe(3);
  });

  it('enforces AI safety prompts, disclaimer, and allowlists returned recommendation IDs', async () => {
    const openaiCode = readProjectFile('server/openai.ts');
    expect(openaiCode).toContain('decision support ONLY');
    expect(openaiCode).toContain('independently verified');
    expect(openaiCode).toContain('Missing Information');
    expect(openaiCode).toContain('Not Disclosed');
    expect(openaiCode).toContain('NEVER invent, extrapolate, or fabricate financial figures');

    // Mock OpenAI client returning one valid ID and one fabricated ID
    const mockOpenAI = {
      chat: {
        completions: {
          create: async () => ({
            model: 'gpt-4o-mini',
            usage: { prompt_tokens: 140, completion_tokens: 95 },
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    rationale: 'Aligned with East Africa Clean Energy mandate.',
                    recommendedIds: [VALID_UUID_1, 'fabricated-nonexistent-id'],
                  }),
                },
              },
            ],
          }),
        },
      },
    };

    const rec = await runOpenAIInvestorRecommendations(mockOpenAI as never, {
      focusSectors: ['Clean Energy'],
      preferredLocations: ['Kenya'],
      opportunities: [
        { id: VALID_UUID_1, title: 'Solar Cold Chain', sector: 'Clean Energy', location: 'Kenya' },
      ],
    });

    expect(rec.recommendedIds).toEqual([VALID_UUID_1]);
    expect(rec.disclaimer).toBe(AI_DECISION_SUPPORT_DISCLAIMER);

    // Mock OpenAI client for opportunity analysis
    const mockAnalysisClient = {
      chat: {
        completions: {
          create: async () => ({
            model: 'gpt-4o-mini',
            usage: { prompt_tokens: 210, completion_tokens: 180 },
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: 'Clean energy cold-chain operator seeking Series A capital.',
                    suggestedCategory: 'Clean Energy',
                    missingInformation: ['Audited 2025 statements (Missing Information)', 'Cap table (Not Disclosed)'],
                    reviewQuestions: ['What is current hub utilization across regions?'],
                    investmentThesis: 'Addresses post-harvest loss based on submitted metrics.',
                    riskConsiderations: ['Hardware maintenance and tariff policy changes.'],
                  }),
                },
              },
            ],
          }),
        },
      },
    };

    const analysis = await runOpenAIOpportunityAnalysis(mockAnalysisClient as never, {
      title: 'Solar Cold Chain',
      sector: 'Clean Energy',
      location: 'Kenya',
    });

    expect(analysis.disclaimer).toBe(AI_DECISION_SUPPORT_DISCLAIMER);
    expect(analysis.modelName).toBe('gpt-4o-mini');
    expect(analysis.promptTokens).toBe(210);
    expect(analysis.completionTokens).toBe(180);
  });

  it('persists versioned OpenAI analyses to opportunity_ai_analyses and flips prior is_latest to false', async () => {
    const recordedOps: Array<{ op: string; payload?: Record<string, unknown> }> = [];

    const fakeAdminSupabase = {
      from: (table: string) => {
        expect(table).toBe('opportunity_ai_analyses');
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => {
                  recordedOps.push({ op: 'select_latest' });
                  return { data: [{ version_number: 2 }], error: null };
                },
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: () => ({
              eq: async () => {
                recordedOps.push({ op: 'unset_previous_latest', payload });
                return { error: null };
              },
            }),
          }),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                recordedOps.push({ op: 'insert_new_version', payload });
                return { data: { id: VALID_UUID_4 }, error: null };
              },
            }),
          }),
        };
      },
    };

    const result = await persistOpportunityAnalysis({
      adminSupabase: fakeAdminSupabase as never,
      opportunityId: VALID_UUID_1,
      requestedByUserId: VALID_UUID_2,
      analysis: {
        summary: 'Decision-support summary.',
        suggestedCategory: 'Clean Energy',
        missingInformation: ['Audited financials (Missing Information)'],
        reviewQuestions: ['How are off-takers contracted?'],
        investmentThesis: 'Stated thesis.',
        riskConsiderations: ['FX risk.'],
        analysisDate: 'Dec 7, 2026',
        disclaimer: AI_DECISION_SUPPORT_DISCLAIMER,
        modelName: 'gpt-4o-mini',
        promptTokens: 300,
        completionTokens: 220,
      },
    });

    expect(result.persisted).toBe(true);
    expect(result.versionNumber).toBe(3);
    expect(result.analysisId).toBe(VALID_UUID_4);

    const unsetOp = recordedOps.find((o) => o.op === 'unset_previous_latest');
    const insertOp = recordedOps.find((o) => o.op === 'insert_new_version');
    expect(unsetOp?.payload).toEqual({ is_latest: false });
    expect(insertOp?.payload?.provider).toBe('openai');
    expect(insertOp?.payload?.version_number).toBe(3);
    expect(insertOp?.payload?.is_latest).toBe(true);
    expect(insertOp?.payload?.opportunity_id).toBe(VALID_UUID_1);
    expect(insertOp?.payload?.requested_by).toBe(VALID_UUID_2);
    expect(insertOp?.payload?.prompt_tokens).toBe(300);
    expect(insertOp?.payload?.completion_tokens).toBe(220);
  });
});

// ============================================================================
// 7. VERCEL PRODUCTION DEPLOYMENT READINESS, SERVERLESS ISOLATION & HYDRATION
// ============================================================================
describe('Vercel Production Deployment Readiness, Serverless Isolation & Auth Hydration', () => {
  it('configures vercel.json with Vite output, API rewrite before SPA fallback, maxDuration, and security headers', () => {
    const raw = readProjectFile('vercel.json');
    const cfg = JSON.parse(raw) as {
      framework: string;
      buildCommand: string;
      outputDirectory: string;
      functions: Record<string, { maxDuration: number }>;
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
      rewrites: Array<{ source: string; destination: string }>;
    };

    expect(cfg.framework).toBe('vite');
    expect(cfg.buildCommand).toBe('npm run build');
    expect(cfg.outputDirectory).toBe('dist');
    expect(cfg.functions['api/index.ts']?.maxDuration).toBeGreaterThanOrEqual(30);

    // API rewrite MUST come before SPA fallback so /api/* never returns index.html
    const apiIdx = cfg.rewrites.findIndex((r) => r.source === '/api/(.*)' && r.destination === '/api');
    const spaIdx = cfg.rewrites.findIndex((r) => r.source === '/(.*)' && r.destination === '/index.html');
    expect(apiIdx).toBeGreaterThanOrEqual(0);
    expect(spaIdx).toBeGreaterThan(apiIdx);

    // Essential production HTTP security headers
    const globalHeaders = cfg.headers.find((h) => h.source === '/(.*)')?.headers ?? [];
    const headerKeys = globalHeaders.map((h) => h.key.toLowerCase());
    expect(headerKeys).toContain('x-content-type-options');
    expect(headerKeys).toContain('x-frame-options');
    expect(headerKeys).toContain('referrer-policy');
    expect(headerKeys).toContain('permissions-policy');
    expect(headerKeys).toContain('strict-transport-security');
  });

  it('keeps Vercel serverless entrypoint (api/index.ts & server/app.ts) free of Vite imports and app.listen()', () => {
    const apiEntry = readProjectFile('api/index.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    const serverApp = readProjectFile('server/app.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '');
    const localServer = readProjectFile('server.ts');

    expect(apiEntry).toContain("from '../server/app.js'");
    expect(apiEntry).toContain('export default apiApp');
    expect(apiEntry).not.toContain('vite');
    expect(apiEntry).not.toContain('.listen(');

    expect(serverApp).not.toMatch(/import\(['"]vite['"]\)|from\s+['"]vite['"]/);
    expect(serverApp).not.toContain('.listen(');
    expect(serverApp).toContain("app.disable('x-powered-by')");
    expect(serverApp).toContain("app.use('/api',");
    expect(serverApp).toContain('Invalid JSON request payload.');

    // Local/AI Studio server preserves Vite dev middleware & app.listen() while mounting createApiApp()
    expect(localServer).toContain('createApiApp');
    expect(localServer).toContain("import('vite')");
    expect(localServer).toContain('app.listen(');
  });

  it('resolves canonical callback URL with priority APP_URL -> VERCEL_URL -> localhost', async () => {
    const { resolveCanonicalAppUrl } = await import('../server/app');

    expect(
      resolveCanonicalAppUrl({
        APP_URL: 'https://opportunityscout.example.com/',
        VERCEL_URL: 'preview-abc.vercel.app',
      })
    ).toBe('https://opportunityscout.example.com');

    expect(
      resolveCanonicalAppUrl({
        APP_URL: '',
        VERCEL_URL: 'opportunityscout-git-feat.vercel.app',
      })
    ).toBe('https://opportunityscout-git-feat.vercel.app');

    expect(resolveCanonicalAppUrl({ PORT: '3000' })).toBe('http://localhost:3000');
  });

  it('uses account_type in live owner signup metadata and waits for auth hydration on protected routes', () => {
    const supabaseData = readProjectFile('src/services/supabaseData.ts');
    const appFile = readProjectFile('src/App.tsx');
    const protectedRoute = readProjectFile('src/components/ProtectedRoute.tsx');
    const pkg = JSON.parse(readProjectFile('package.json')) as { engines?: { node?: string } };

    expect(supabaseData).toContain('account_type: params.accountType');
    expect(supabaseData).not.toContain('role: params.accountType');

    expect(appFile).toContain('authHydrating');
    expect(appFile).toContain('isLoading={authHydrating}');
    expect(protectedRoute).toContain('if (isLoading && !currentRole)');
    expect(pkg.engines?.node).toBe('22.x');
  });
});

// ============================================================================
// 8. PAYSTACK VERIFICATION STATUSES, STRICT IDEMPOTENCY & REFERENCE PRESERVATION
// ============================================================================
function readMockColumnValue(row: Record<string, unknown>, col: string): unknown {
  if (col.includes('->>')) {
    const [root, nestedKey] = col.split('->>');
    const obj = row[root];
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      return (obj as Record<string, unknown>)[nestedKey] ?? null;
    }
    return null;
  }
  return row[col] ?? null;
}

function createMockPaystackAdminDb() {
    const paymentRecords: Array<Record<string, unknown>> = [];
    const subscriptions: Array<Record<string, unknown>> = [];
    const notifications: Array<Record<string, unknown>> = [];
    const auditLogs: Array<Record<string, unknown>> = [];

    let paymentInsertCount = 0;
    let subscriptionWriteCount = 0;

    const adminClient = {
      from(table: string) {
        if (table === 'profiles') {
          return {
            select(_cols?: string) {
              const query = {
                eq() {
                  return query;
                },
                async maybeSingle() {
                  return { data: null, error: null };
                },
              };
              return query;
            },
          };
        }

        if (table === 'payment_records') {
          return {
            select(_cols?: string) {
              const filters: Array<(row: Record<string, unknown>) => boolean> = [];
              const query = {
                eq(col: string, val: unknown) {
                  filters.push((r) => readMockColumnValue(r, col) === val);
                  return query;
                },
                neq(col: string, val: unknown) {
                  filters.push((r) => readMockColumnValue(r, col) !== val);
                  return query;
                },
                is(col: string, val: unknown) {
                  filters.push((r) => readMockColumnValue(r, col) === val);
                  return query;
                },
                async maybeSingle() {
                  const found =
                    paymentRecords.find((r) => filters.every((fn) => fn(r))) ?? null;
                  return { data: found ? { ...found } : null, error: null };
                },
              };
              return query;
            },
            insert(row: Record<string, unknown>) {
              const dupRef = paymentRecords.find(
                (r) => r.provider_reference && r.provider_reference === row.provider_reference
              );
              const dupWh = paymentRecords.find(
                (r) => r.webhook_event_id && r.webhook_event_id === row.webhook_event_id
              );
              if (dupRef || dupWh) {
                const err = { code: '23505', message: 'duplicate key value violates unique constraint' };
                return {
                  select: () => ({
                    single: async () => ({ data: null, error: err }),
                    maybeSingle: async () => ({ data: null, error: err }),
                  }),
                  then: (resolve: (v: unknown) => unknown) =>
                    Promise.resolve({ data: null, error: err }).then(resolve),
                };
              }
              paymentInsertCount += 1;
              const now = new Date().toISOString();
              const created = {
                id: `pay-${paymentRecords.length + 1}`,
                subscription_id: null,
                webhook_event_id: null,
                created_at: now,
                updated_at: now,
                ...row,
              };
              paymentRecords.push(created);
              return {
                select: () => ({
                  single: async () => ({ data: { ...created }, error: null }),
                  maybeSingle: async () => ({ data: { ...created }, error: null }),
                }),
                then: (resolve: (v: unknown) => unknown) =>
                  Promise.resolve({ data: { ...created }, error: null }).then(resolve),
              };
            },
            upsert(row: Record<string, unknown>, opts?: { onConflict?: string }) {
              const conflictKey = opts?.onConflict || 'provider_reference';
              const existing = paymentRecords.find((r) => r[conflictKey] === row[conflictKey]);
              if (existing) {
                Object.assign(existing, row);
                return Promise.resolve({ data: existing, error: null });
              }
              paymentInsertCount += 1;
              const created = { id: `pay-${paymentRecords.length + 1}`, ...row };
              paymentRecords.push(created);
              return Promise.resolve({ data: created, error: null });
            },
            update(patch: Record<string, unknown>) {
              const predicates: Array<(row: Record<string, unknown>) => boolean> = [];
              const apply = () => {
                const matched = paymentRecords.filter((r) => predicates.every((fn) => fn(r)));
                if (patch.webhook_event_id) {
                  const conflict = paymentRecords.find(
                    (r) => !matched.includes(r) && r.webhook_event_id === patch.webhook_event_id
                  );
                  if (conflict) {
                    return {
                      data: null,
                      error: { code: '23505', message: 'duplicate webhook_event_id' },
                    };
                  }
                }
                for (const target of matched) {
                  Object.assign(target, { updated_at: new Date().toISOString() }, patch);
                }
                return { data: matched.map((m) => ({ ...m })), error: null };
              };
              const chain = {
                eq(col: string, val: unknown) {
                  predicates.push((r) => readMockColumnValue(r, col) === val);
                  return chain;
                },
                neq(col: string, val: unknown) {
                  predicates.push((r) => readMockColumnValue(r, col) !== val);
                  return chain;
                },
                is(col: string, val: unknown) {
                  predicates.push((r) => readMockColumnValue(r, col) === val);
                  return chain;
                },
                select(_cols?: string) {
                  return Promise.resolve(apply());
                },
                then(resolve: (v: unknown) => unknown) {
                  return Promise.resolve(apply()).then(resolve);
                },
              };
              return chain;
            },
          };
        }

        if (table === 'subscriptions') {
          return {
            select(_cols?: string) {
              const filters: Array<[string, unknown]> = [];
              const query = {
                eq(col: string, val: unknown) {
                  filters.push([col, val]);
                  return query;
                },
                order() {
                  return query;
                },
                limit() {
                  return query;
                },
                async maybeSingle() {
                  const found =
                    subscriptions.find((s) => filters.every(([k, v]) => s[k] === v)) ?? null;
                  return { data: found ? { ...found } : null, error: null };
                },
              };
              return query;
            },
            insert(row: Record<string, unknown>) {
              subscriptionWriteCount += 1;
              const created = { id: `sub-${subscriptions.length + 1}`, ...row };
              subscriptions.push(created);
              return {
                select(_cols?: string) {
                  return {
                    async single() {
                      return { data: { ...created }, error: null };
                    },
                    async maybeSingle() {
                      return { data: { ...created }, error: null };
                    },
                  };
                },
              };
            },
            update(patch: Record<string, unknown>) {
              const predicates: Array<(row: Record<string, unknown>) => boolean> = [];
              const apply = () => {
                subscriptionWriteCount += 1;
                const matched = subscriptions.filter((s) => predicates.every((fn) => fn(s)));
                for (const target of matched) {
                  Object.assign(target, patch);
                }
                return { data: matched[0] ?? null, error: null };
              };
              const chain = {
                eq(col: string, val: unknown) {
                  predicates.push((r) => r[col] === val);
                  return chain;
                },
                then(resolve: (v: unknown) => unknown) {
                  return Promise.resolve(apply()).then(resolve);
                },
              };
              return chain;
            },
          };
        }

        if (table === 'notifications') {
          return {
            insert(row: Record<string, unknown>) {
              notifications.push(row);
              return Promise.resolve({ data: row, error: null });
            },
          };
        }

        if (table === 'admin_audit_logs') {
          return {
            insert(row: Record<string, unknown>) {
              auditLogs.push(row);
              return Promise.resolve({ data: row, error: null });
            },
          };
        }

        throw new Error(`Unexpected mock table: ${table}`);
      },
    };

    return {
      adminClient: adminClient as never,
      paymentRecords,
      subscriptions,
      notifications,
      auditLogs,
      getPaymentInsertCount: () => paymentInsertCount,
      getSubscriptionWriteCount: () => subscriptionWriteCount,
    };
}

describe('Paystack Verification Statuses, Idempotency & Reference Preservation', () => {
  it('classifies all Paystack transaction states accurately', () => {
    expect(classifyPaystackTransactionStatus('success')).toBe('succeeded');
    expect(classifyPaystackTransactionStatus('pending')).toBe('pending');
    expect(classifyPaystackTransactionStatus('ongoing')).toBe('pending');
    expect(classifyPaystackTransactionStatus('processing')).toBe('pending');
    expect(classifyPaystackTransactionStatus('queued')).toBe('pending');
    expect(classifyPaystackTransactionStatus('abandoned')).toBe('cancelled');
    expect(classifyPaystackTransactionStatus('cancelled')).toBe('cancelled');
    expect(classifyPaystackTransactionStatus('reversed')).toBe('cancelled');
    expect(classifyPaystackTransactionStatus('failed')).toBe('failed');
  });

  it('enforces strict idempotency on repeated callbacks, browser refreshes, and duplicate webhooks', async () => {
    const db = createMockPaystackAdminDb();
    const item = PAYSTACK_CATALOG.investor_premium;
    const tx = {
      reference: 'OSA_SUB_1733550000_idemp01',
      status: 'success',
      domain: 'test',
      amount: item.amountMinor,
      currency: 'NGN',
      paid_at: '2026-12-10T10:00:00.000Z',
      metadata: {
        user_id: VALID_UUID_1,
        item_id: item.id,
        purpose: item.purpose,
        plan_code: item.planCode,
      },
    };

    // 1. First verification activates subscription once
    const first = await reconcileVerifiedPaystackTransaction({
      adminSupabase: db.adminClient,
      transaction: tx,
      expectedUserId: VALID_UUID_1,
      mode: 'test',
    });
    expect('error' in first).toBe(false);
    if (!('error' in first)) {
      expect(first.verified).toBe(true);
      expect(first.paymentStatus).toBe('succeeded');
      expect(first.activated).toBe(true);
      expect(first.alreadyProcessed).toBe(false);
      expect(first.currency).toBe('NGN');
      expect(first.amountMinor).toBe(2_500_000);
    }
    expect(db.paymentRecords.length).toBe(1);
    expect(db.subscriptions.length).toBe(1);
    expect(db.getPaymentInsertCount()).toBe(1);
    expect(db.getSubscriptionWriteCount()).toBe(1);

    // 2. Repeated callback / page refresh does NOT insert duplicate payment or double-activate
    const second = await reconcileVerifiedPaystackTransaction({
      adminSupabase: db.adminClient,
      transaction: tx,
      expectedUserId: VALID_UUID_1,
      mode: 'test',
    });
    expect('error' in second).toBe(false);
    if (!('error' in second)) {
      expect(second.verified).toBe(true);
      expect(second.paymentStatus).toBe('succeeded');
      expect(second.alreadyProcessed).toBe(true);
      expect(second.activated).toBe(true);
    }
    expect(db.paymentRecords.length).toBe(1);
    expect(db.subscriptions.length).toBe(1);
    expect(db.getPaymentInsertCount()).toBe(1);
    expect(db.getSubscriptionWriteCount()).toBe(1);

    // 3. Repeated webhook with same reference or webhook_event_id stays strictly idempotent
    const webhookDup = await reconcileVerifiedPaystackTransaction({
      adminSupabase: db.adminClient,
      transaction: tx,
      expectedUserId: VALID_UUID_1,
      mode: 'test',
      webhookEventId: 'evt_paystack_001',
    });
    expect('error' in webhookDup).toBe(false);
    if (!('error' in webhookDup)) {
      expect(webhookDup.alreadyProcessed).toBe(true);
    }
    expect(db.paymentRecords.length).toBe(1);
    expect(db.getSubscriptionWriteCount()).toBe(1);

    // 4. Cross-user verification attempt on existing reference is strictly blocked (403)
    const hijack = await reconcileVerifiedPaystackTransaction({
      adminSupabase: db.adminClient,
      transaction: tx,
      expectedUserId: VALID_UUID_2,
      mode: 'test',
    });
    expect('error' in hijack).toBe(true);
    if ('error' in hijack) {
      expect(hijack.status).toBe(403);
    }
  });

  it('handles failed, cancelled, and pending payments honestly without activating subscriptions', async () => {
    const db = createMockPaystackAdminDb();
    const item = PAYSTACK_CATALOG.investor_enterprise;
    const baseTx = {
      domain: 'test',
      amount: item.amountMinor,
      currency: 'NGN',
      metadata: {
        user_id: VALID_UUID_1,
        item_id: item.id,
        purpose: item.purpose,
        plan_code: item.planCode,
      },
    };

    // Pending payment
    const pendingRes = await reconcileVerifiedPaystackTransaction({
      adminSupabase: db.adminClient,
      transaction: { ...baseTx, reference: 'OSA_SUB_1733550000_pend01', status: 'pending' },
      expectedUserId: VALID_UUID_1,
      mode: 'test',
    });
    expect('error' in pendingRes).toBe(false);
    if (!('error' in pendingRes)) {
      expect(pendingRes.verified).toBe(false);
      expect(pendingRes.paymentStatus).toBe('pending');
      expect(pendingRes.activated).toBe(false);
    }
    expect(db.subscriptions.length).toBe(0);

    // Failed payment
    const failedRes = await reconcileVerifiedPaystackTransaction({
      adminSupabase: db.adminClient,
      transaction: { ...baseTx, reference: 'OSA_SUB_1733550000_fail01', status: 'failed' },
      expectedUserId: VALID_UUID_1,
      mode: 'test',
    });
    expect('error' in failedRes).toBe(false);
    if (!('error' in failedRes)) {
      expect(failedRes.verified).toBe(false);
      expect(failedRes.paymentStatus).toBe('failed');
      expect(failedRes.activated).toBe(false);
    }
    expect(db.subscriptions.length).toBe(0);

    // Cancelled / abandoned payment
    const cancelledRes = await reconcileVerifiedPaystackTransaction({
      adminSupabase: db.adminClient,
      transaction: { ...baseTx, reference: 'OSA_SUB_1733550000_canc01', status: 'abandoned' },
      expectedUserId: VALID_UUID_1,
      mode: 'test',
    });
    expect('error' in cancelledRes).toBe(false);
    if (!('error' in cancelledRes)) {
      expect(cancelledRes.verified).toBe(false);
      expect(cancelledRes.paymentStatus).toBe('cancelled');
      expect(cancelledRes.activated).toBe(false);
    }
    expect(db.subscriptions.length).toBe(0);
  });

  it('preserves Paystack transaction reference across login redirects and renders full status handling', async () => {
    const {
      buildPaystackVerificationPath,
      isValidPaystackReferenceFormat,
    } = await import('../src/services/payments');

    expect(buildPaystackVerificationPath('OSA_SUB_123456')).toBe('/pricing?reference=OSA_SUB_123456');
    expect(isValidPaystackReferenceFormat('OSA_SUB_123456')).toBe(true);
    expect(isValidPaystackReferenceFormat('bad')).toBe(false);
    expect(isValidPaystackReferenceFormat('../evil')).toBe(false);

    const marketingCode = readProjectFile('src/pages/MarketingPages.tsx');
    const authPagesCode = readProjectFile('src/pages/AuthPages.tsx');

    // PricingPage preserves ?reference= in login redirect & sessionStorage
    expect(marketingCode).toContain('savePendingPaystackPayment');
    expect(marketingCode).toContain('buildPaystackVerificationPath(verifyState.reference)');
    expect(marketingCode).toContain("verifyState.status === 'auth_required'");
    expect(marketingCode).toContain("verifyState.status === 'pending'");
    expect(marketingCode).toContain("verifyState.status === 'cancelled'");
    expect(marketingCode).toContain("verifyState.status === 'not_found'");

    // LoginPage reads ?redirect= query param AND pending payment reference
    expect(authPagesCode).toContain("searchParams.get('redirect')");
    expect(authPagesCode).toContain('getPendingPaystackPayment()');
    expect(authPagesCode).toContain('resolvePostAuthRedirectPath(');
  });
});

describe('Subscription Plan Transparency, NGN Pricing & Backend Limit Enforcement', () => {
  it('defines exact NGN kobo pricing and explicit numeric usage caps across all Investor, Owner, and Report offerings', async () => {
    const {
      INVESTOR_PLANS,
      OWNER_PLANS,
      PREMIUM_REPORT_DEFINITION,
      BILLING_TRANSPARENCY_FAQ,
      PAYMENT_VS_INVESTMENT_DISCLAIMER,
    } = await import('../src/lib/plans');

    // Investor plans: ₦0, ₦25,000, ₦100,000
    expect(INVESTOR_PLANS.map((p) => [p.id, p.priceMinor, p.limits.maxSavedOpportunities])).toEqual([
      ['free', 0, 5],
      ['investor_premium', 2_500_000, 50],
      ['investor_enterprise', 10_000_000, 200],
    ]);

    // Opportunity Owner plans: ₦15,000 (1 listing), ₦35,000 (5 listings), ₦75,000 (20 listings)
    expect(OWNER_PLANS.map((p) => [p.id, p.priceMinor, p.limits.maxPublishedOpportunities])).toEqual([
      ['owner_starter', 1_500_000, 1],
      ['owner_growth', 3_500_000, 5],
      ['owner_enterprise', 7_500_000, 20],
    ]);

    // Server-side Paystack catalog matches all 6 paid NGN items exactly
    expect(PAYSTACK_CATALOG.investor_premium.amountMinor).toBe(2_500_000);
    expect(PAYSTACK_CATALOG.investor_enterprise.amountMinor).toBe(10_000_000);
    expect(PAYSTACK_CATALOG.owner_starter.amountMinor).toBe(1_500_000);
    expect(PAYSTACK_CATALOG.owner_growth.amountMinor).toBe(3_500_000);
    expect(PAYSTACK_CATALOG.owner_enterprise.amountMinor).toBe(7_500_000);
    expect(PAYSTACK_CATALOG.premium_report.amountMinor).toBe(1_500_000);

    // Separate Premium Opportunity Report & 8-question transparency guide present
    expect(PREMIUM_REPORT_DEFINITION.priceMinor).toBe(1_500_000);
    expect(PREMIUM_REPORT_DEFINITION.includedContents.length).toBeGreaterThanOrEqual(5);
    expect(BILLING_TRANSPARENCY_FAQ.length).toBe(8);
    expect(PAYMENT_VS_INVESTMENT_DISCLAIMER.points.length).toBeGreaterThanOrEqual(4);
  });

  it('resolves active and expired Investor/Owner plans accurately without requiring migrations beyond 0001–0004', () => {
    const futureIso = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    const pastIso = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

    // Free Investor (no subscription row)
    const freeInvestor = resolveEffectiveSubscription({
      subscriptionRow: null,
      userRole: 'investor',
    });
    expect(freeInvestor.isActive).toBe(false);
    expect(freeInvestor.limits.maxSavedOpportunities).toBe(5);
    expect(freeInvestor.limits.canExpressInterest).toBe(false);
    expect(freeInvestor.limits.canPurchasePremiumReports).toBe(false);

    // Active Investor Premium
    const activeInvestorPremium = resolveEffectiveSubscription({
      subscriptionRow: {
        id: 'sub-1',
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:investor_premium:OSA_SUB_111',
        current_period_start: pastIso,
        current_period_end: futureIso,
        cancel_at_period_end: false,
      },
      userRole: 'investor',
    });
    expect(activeInvestorPremium.isActive).toBe(true);
    expect(activeInvestorPremium.planId).toBe('investor_premium');
    expect(activeInvestorPremium.limits.maxSavedOpportunities).toBe(50);
    expect(activeInvestorPremium.limits.canExpressInterest).toBe(true);
    expect(activeInvestorPremium.limits.canPurchasePremiumReports).toBe(true);

    // Expired Investor Enterprise reverts cleanly to Free Investor limits
    const expiredInvestor = resolveEffectiveSubscription({
      subscriptionRow: {
        id: 'sub-2',
        plan_code: 'investor_enterprise',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:investor_enterprise:OSA_SUB_222',
        current_period_start: pastIso,
        current_period_end: pastIso,
        cancel_at_period_end: false,
      },
      userRole: 'investor',
    });
    expect(expiredInvestor.isActive).toBe(false);
    expect(expiredInvestor.isExpired).toBe(true);
    expect(expiredInvestor.planId).toBe('free');
    expect(expiredInvestor.limits.maxSavedOpportunities).toBe(5);
    expect(expiredInvestor.limits.canExpressInterest).toBe(false);
    expect(expiredInvestor.limits.canPurchasePremiumReports).toBe(false);

    // Active Owner Growth (persisted via provider_subscription_code inside existing 0001 schema)
    const activeOwnerGrowth = resolveEffectiveSubscription({
      subscriptionRow: {
        id: 'sub-3',
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:owner_growth:OSA_SUB_333',
        current_period_start: pastIso,
        current_period_end: futureIso,
        cancel_at_period_end: false,
      },
      userRole: 'owner',
    });
    expect(activeOwnerGrowth.isActive).toBe(true);
    expect(activeOwnerGrowth.planId).toBe('owner_growth');
    expect(activeOwnerGrowth.planLabel).toBe('Owner Growth');
    expect(activeOwnerGrowth.limits.maxPublishedOpportunities).toBe(5);

    // Unsubscribed Owner cannot publish until subscribed
    const unsubscribedOwner = resolveEffectiveSubscription({
      subscriptionRow: null,
      userRole: 'owner',
    });
    expect(unsubscribedOwner.isActive).toBe(false);
    expect(unsubscribedOwner.limits.maxPublishedOpportunities).toBe(0);
  });

  it('enforces role-to-plan matching and requires active paid Investor subscription for Premium Opportunity Reports', () => {
    const futureIso = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    const freeInvestorSub = resolveEffectiveSubscription({
      subscriptionRow: null,
      userRole: 'investor',
    });
    const paidInvestorSub = resolveEffectiveSubscription({
      subscriptionRow: {
        id: 'sub-paid',
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:investor_premium:OSA_SUB_999',
        current_period_start: null,
        current_period_end: futureIso,
        cancel_at_period_end: false,
      },
      userRole: 'investor',
    });
    const ownerSub = resolveEffectiveSubscription({
      subscriptionRow: {
        id: 'sub-owner',
        plan_code: 'investor_premium',
        status: 'active',
        provider: 'paystack',
        provider_subscription_code: 'plan:owner_starter:OSA_SUB_888',
        current_period_start: null,
        current_period_end: futureIso,
        cancel_at_period_end: false,
      },
      userRole: 'owner',
    });

    // Free Investor blocked from buying ₦15,000 Premium Report
    const freeReportCheck = checkCatalogItemEligibility({
      role: 'investor',
      itemId: 'premium_report',
      effectiveSubscription: freeInvestorSub,
    });
    expect(freeReportCheck.ok).toBe(false);
    if (!freeReportCheck.ok) {
      expect(freeReportCheck.status).toBe(403);
      expect(freeReportCheck.code).toBe('SUBSCRIPTION_REQUIRED');
    }

    // Active Investor Premium allowed to purchase ₦15,000 Premium Report
    expect(
      checkCatalogItemEligibility({
        role: 'investor',
        itemId: 'premium_report',
        effectiveSubscription: paidInvestorSub,
      }).ok
    ).toBe(true);

    // Investor blocked from purchasing Owner plans
    const invBuyingOwner = checkCatalogItemEligibility({
      role: 'investor',
      itemId: 'owner_growth',
      effectiveSubscription: paidInvestorSub,
    });
    expect(invBuyingOwner.ok).toBe(false);

    // Owner blocked from purchasing Investor plans or Premium Report
    expect(
      checkCatalogItemEligibility({
        role: 'owner',
        itemId: 'investor_premium',
        effectiveSubscription: ownerSub,
      }).ok
    ).toBe(false);
    expect(
      checkCatalogItemEligibility({
        role: 'owner',
        itemId: 'premium_report',
        effectiveSubscription: ownerSub,
      }).ok
    ).toBe(false);

    // Owner allowed to purchase Owner plans
    expect(
      checkCatalogItemEligibility({
        role: 'owner',
        itemId: 'owner_enterprise',
        effectiveSubscription: ownerSub,
      }).ok
    ).toBe(true);
  });

  it('reconciles verified Owner Growth Paystack payments into subscriptions without Migration 0005', async () => {
    const db = createMockPaystackAdminDb();
    const item = PAYSTACK_CATALOG.owner_growth;
    const res = await reconcileVerifiedPaystackTransaction({
      adminSupabase: db.adminClient,
      transaction: {
        reference: 'OSA_SUB_1733559999_owner01',
        status: 'success',
        domain: 'test',
        amount: item.amountMinor,
        currency: 'NGN',
        metadata: {
          user_id: VALID_UUID_1,
          item_id: 'owner_growth',
          purpose: 'subscription',
          plan_code: 'investor_premium',
        },
      },
      expectedUserId: VALID_UUID_1,
      mode: 'test',
    });

    expect('error' in res).toBe(false);
    if (!('error' in res)) {
      expect(res.verified).toBe(true);
      expect(res.itemId).toBe('owner_growth');
      expect(res.planId).toBe('owner_growth');
      expect(res.activated).toBe(true);
    }
    expect(db.subscriptions.length).toBe(1);
    expect(db.subscriptions[0].provider_subscription_code).toBe(
      'plan:owner_growth:OSA_SUB_1733559999_owner01'
    );
  });

  it('enforces backend limits in server/app.ts and renders consistent transparency disclosures across Pricing, Dashboards, and Opportunity Details', () => {
    const serverCode = readProjectFile('server/app.ts');
    const pricingCode = readProjectFile('src/pages/MarketingPages.tsx');
    const investorDash = readProjectFile('src/pages/InvestorDashboardPage.tsx');
    const ownerDash = readProjectFile('src/pages/OwnerDashboardPage.tsx');
    const detailsPage = readProjectFile('src/pages/OpportunityDetailsPage.tsx');

    // Backend enforcement endpoints & gates
    expect(serverCode).toContain('/api/payments/subscription/cancel');
    expect(serverCode).toContain('/api/investor/saved-opportunities');
    expect(serverCode).toContain('/api/investor/interest-requests');
    expect(serverCode).toContain('checkCatalogItemEligibility');
    expect(serverCode).toContain('REPORT_ALREADY_UNLOCKED');
    expect(serverCode).toContain('PLAN_LIMIT_REACHED');

    // UI transparency consistency across all 4 surfaces
    expect(pricingCode).toContain('OWNER_PLANS');
    expect(pricingCode).toContain('INVESTOR_PLANS');
    expect(pricingCode).toContain('PREMIUM_REPORT_DEFINITION');
    expect(pricingCode).toContain('BILLING_TRANSPARENCY_FAQ');
    expect(pricingCode).toContain('PAYMENT_VS_INVESTMENT_DISCLAIMER');

    expect(investorDash).toContain('Cancel at Period End');
    expect(investorDash).toContain('My Unlocked Premium Opportunity Reports');
    expect(investorDash).toContain('PAYMENT_VS_INVESTMENT_DISCLAIMER');

    expect(ownerDash).toContain("id: 'billing'");
    expect(ownerDash).toContain('Owner Billing &amp; Plan');
    expect(ownerDash).toContain('Cancel at Period End');
    expect(ownerDash).toContain('PAYMENT_VS_INVESTMENT_DISCLAIMER');

    expect(detailsPage).toContain('PREMIUM_REPORT_DEFINITION');
    expect(detailsPage).toContain('Premium Opportunity Report Unlocked (Permanent Access)');
    expect(detailsPage).toContain('PAYMENT_VS_INVESTMENT_DISCLAIMER');

    // Confirm Migration 0005 was not created
    expect(
      fs.existsSync(
        path.join(process.cwd(), 'supabase/migrations/0005_scout_onboarding_and_idempotent_payments.sql')
      )
    ).toBe(false);
  });
});



