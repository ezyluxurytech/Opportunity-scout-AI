import { describe, expect, it } from 'bun:test';
import fs from 'fs';
import path from 'path';
import {
  buildOpportunityDocumentStoragePath,
  getDashboardPathForRole,
  isEmailNotConfirmedError,
  isEmailRateLimitError,
  isPathAuthorizedForRole,
  normalizeAuthErrorMessage,
  OPPORTUNITY_DOCUMENT_ACCEPT_ATTRIBUTE,
  OPPORTUNITY_DOCUMENT_ALLOWED_MIME_TYPES,
  OPPORTUNITY_DOCUMENT_MAX_BYTES,
  parseOAuthCallbackParams,
  resolvePostAuthRedirectPath,
  sanitizePostAuthRedirectPath,
  sanitizeStorageFileName,
  uploadOpportunityDocument,
} from '../src/services/supabaseData';
import { registerSchema, resetPasswordSchema } from '../src/lib/validation';
import { BRAND, ROUTES } from '../src/lib/constants';
import { createApiApp } from '../server/app';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--[^\n]*/g, '');
}

// ============================================================================
// 1. EMAIL AUTHENTICATION, RATE LIMIT & VALIDATION REGRESSION TESTS
// ============================================================================
describe('Email Authentication, Rate Limit Normalization & Validation', () => {
  it('classifies and normalizes Supabase email rate-limit errors clearly', () => {
    expect(isEmailRateLimitError({ code: 'over_email_send_rate_limit', message: 'Email rate limit exceeded' })).toBe(true);
    expect(isEmailRateLimitError(new Error('For security purposes, you can only request this after 58 seconds.'))).toBe(true);
    expect(isEmailRateLimitError(new Error('Invalid login credentials'))).toBe(false);

    const normalized = normalizeAuthErrorMessage({
      code: 'over_email_send_rate_limit',
      message: 'Email rate limit exceeded',
    });
    expect(normalized.toLowerCase()).toContain('temporarily rate-limited');
    expect(normalized.toLowerCase()).toContain('wait');
  });

  it('detects unconfirmed email errors and normalizes invalid credentials & provider errors', () => {
    expect(isEmailNotConfirmedError({ code: 'email_not_confirmed', message: 'Email not confirmed' })).toBe(true);
    expect(isEmailNotConfirmedError(new Error('Invalid login credentials'))).toBe(false);

    expect(
      normalizeAuthErrorMessage(new Error('Invalid login credentials')).toLowerCase()
    ).toContain('incorrect email address or password');

    expect(
      normalizeAuthErrorMessage(new Error('Unsupported provider: provider is not enabled')).toLowerCase()
    ).toContain('google sign-in is not yet enabled');

    expect(
      normalizeAuthErrorMessage({ code: 'otp_expired', message: 'Email link is invalid or has expired' }).toLowerCase()
    ).toContain('expired');

    expect(
      normalizeAuthErrorMessage(new Error('User already registered')).toLowerCase()
    ).toContain('already exists');
  });

  it('requires matching confirmPassword and rejects privileged roles in registerSchema', () => {
    const valid = registerSchema.safeParse({
      fullName: 'Adaeze Okonkwo',
      email: 'adaeze@example.com',
      password: 'Password1',
      confirmPassword: 'Password1',
      accountType: 'owner',
      agreedToTerms: true,
    });
    expect(valid.success).toBe(true);

    const mismatch = registerSchema.safeParse({
      fullName: 'Adaeze Okonkwo',
      email: 'adaeze@example.com',
      password: 'Password1',
      confirmPassword: 'Password2',
      accountType: 'owner',
      agreedToTerms: true,
    });
    expect(mismatch.success).toBe(false);

    const adminAttempt = registerSchema.safeParse({
      fullName: 'Malicious User',
      email: 'bad@example.com',
      password: 'Password1',
      confirmPassword: 'Password1',
      accountType: 'admin',
      agreedToTerms: true,
    });
    expect(adminAttempt.success).toBe(false);

    const resetOk = resetPasswordSchema.safeParse({
      password: 'NewPassword1',
      confirmPassword: 'NewPassword1',
    });
    expect(resetOk.success).toBe(true);
  });
});

// ============================================================================
// 2. GOOGLE OAUTH CALLBACK, PKCE & POST-AUTH REDIRECT SAFETY TESTS
// ============================================================================
describe('Google OAuth Callback Parsing, PKCE & Redirect Safety', () => {
  it('parses PKCE authorization codes, implicit hash tokens, cancellation, and error states', () => {
    const pkce = parseOAuthCallbackParams('?code=abc123pkce&type=signup', '');
    expect(pkce.code).toBe('abc123pkce');
    expect(pkce.type).toBe('signup');
    expect(pkce.errorCode).toBeNull();
    expect(pkce.isCancelled).toBe(false);

    const implicit = parseOAuthCallbackParams('', '#access_token=tok1&refresh_token=ref1&type=recovery');
    expect(implicit.accessToken).toBe('tok1');
    expect(implicit.refreshToken).toBe('ref1');
    expect(implicit.type).toBe('recovery');

    const cancelled = parseOAuthCallbackParams(
      '?error=access_denied&error_description=The+user+cancelled+sign-in',
      ''
    );
    expect(cancelled.errorCode).toBe('access_denied');
    expect(cancelled.isCancelled).toBe(true);

    const expired = parseOAuthCallbackParams(
      '',
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
    );
    expect(expired.errorCode).toBe('otp_expired');
    expect(expired.errorDescription).toContain('expired');
  });

  it('sanitizes post-auth redirect paths to prevent open redirects and auth redirect loops', () => {
    expect(sanitizePostAuthRedirectPath('/investor')).toBe('/investor');
    expect(sanitizePostAuthRedirectPath('/opportunities/123?tab=documents')).toBe('/opportunities/123?tab=documents');

    // Open redirect payloads blocked
    expect(sanitizePostAuthRedirectPath('https://evil.example.com/phish')).toBeNull();
    expect(sanitizePostAuthRedirectPath('//evil.example.com/phish')).toBeNull();
    expect(sanitizePostAuthRedirectPath('/\\evil.example.com')).toBeNull();
    expect(sanitizePostAuthRedirectPath('javascript:alert(1)')).toBeNull();

    // Auth loop routes blocked
    expect(sanitizePostAuthRedirectPath('/login')).toBeNull();
    expect(sanitizePostAuthRedirectPath('/register')).toBeNull();
    expect(sanitizePostAuthRedirectPath('/auth/callback')).toBeNull();
    expect(sanitizePostAuthRedirectPath('/auth/callback?code=123')).toBeNull();
    expect(sanitizePostAuthRedirectPath('/reset-password')).toBeNull();
    expect(sanitizePostAuthRedirectPath('/forgot-password')).toBeNull();
    expect(sanitizePostAuthRedirectPath('/verify-email')).toBeNull();
  });

  it('configures PKCE flow, /auth/callback route, and StrictMode-safe callback handling', () => {
    const supabaseClient = readProjectFile('src/lib/supabase/client.ts');
    const appCode = readProjectFile('src/App.tsx');
    const authPages = readProjectFile('src/pages/AuthPages.tsx');
    const supabaseData = readProjectFile('src/services/supabaseData.ts');

    expect(ROUTES.authCallback).toBe('/auth/callback');
    expect(supabaseClient).toContain("flowType: 'pkce'");
    expect(appCode).toContain('path={ROUTES.authCallback}');
    expect(appCode).toContain('<AuthCallbackPage');
    expect(authPages).toContain('export const AuthCallbackPage');
    expect(authPages).toContain('RESEND_COOLDOWN_SECONDS');
    expect(authPages).not.toContain('Continue to Set New Password');
    expect(authPages).not.toContain('Settings &gt; Secrets');
    expect(supabaseData).toContain('inFlightCodeExchanges');
    expect(supabaseData).toContain('exchangeCodeForSession');
    expect(supabaseData).toContain('/auth/callback');
  });
});

// ============================================================================
// 3. LIVE SUPABASE PERSISTENCE, NO DEMO FALLBACKS & STORAGE SAFETY
// ============================================================================
describe('Live Persistence, Zero Live Mock Fallbacks & Storage Sanitization', () => {
  it('sanitizes uploaded storage filenames against traversal and special characters', () => {
    expect(sanitizeStorageFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeStorageFileName('C:\\Users\\demo\\Pitch Deck (v2).pdf')).toBe('Pitch_Deck__v2_.pdf');
    expect(sanitizeStorageFileName('..hidden..file.pdf')).toBe('.hidden.file.pdf');
    expect(sanitizeStorageFileName('')).toBe('attachment');
  });

  it('removes hardcoded demo-data fallbacks in live Supabase mode and wires real persistence', () => {
    const appCode = readProjectFile('src/App.tsx');
    const ownerDash = readProjectFile('src/pages/OwnerDashboardPage.tsx');
    const detailsPage = readProjectFile('src/pages/OpportunityDetailsPage.tsx');

    // Must not fall back to INITIAL_OPPORTUNITIES inside live refresh
    expect(appCode).not.toContain('liveOpps.length > 0 ? liveOpps : INITIAL_OPPORTUNITIES');
    expect(appCode).toContain('initialLiveMode ? [] : INITIAL_OPPORTUNITIES');
    expect(appCode).toContain("if (event === 'INITIAL_SESSION') return;");
    expect(appCode).toContain('updateLiveOpportunity(');
    expect(appCode).toContain('uploadOpportunityCover(');
    expect(appCode).toContain('uploadOpportunityDocument(');

    // Owner dashboard filters by authoritative ownerId in live mode
    expect(ownerDash).toContain('o.ownerId === currentUserId');

    // Details page downloads live UUID documents through RLS-verified signed-URL endpoint
    expect(detailsPage).toContain('getAuthorizedDocumentDownloadUrl');
    expect(detailsPage).not.toContain('(Phase 1 Preview)');
  });
});

// ============================================================================
// 4. VERCEL NODE 22 ESM COMPATIBILITY & SERVERLESS HANDLER VERIFICATION
// ============================================================================
describe('Vercel Node 22 ESM Relative Import Compatibility', () => {
  it('uses explicit .js extensions on ALL relative imports across api/ and server/ modules', () => {
    const serverFiles = [
      'api/index.ts',
      'server.ts',
      'server/app.ts',
      'server/env.ts',
      'server/supabase.ts',
      'server/openai.ts',
      'server/paystack.ts',
      'server/middleware/auth.ts',
      'server/middleware/rateLimit.ts',
    ];

    const relativeImportRegex = /(?:from|import)\s+['"](\.\.?\/[^'"]+)['"]/g;

    for (const relFile of serverFiles) {
      const content = readProjectFile(relFile)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
      const matches = [...content.matchAll(relativeImportRegex)];
      for (const m of matches) {
        const specifier = m[1];
        expect(
          specifier.endsWith('.js'),
          `Missing .js extension on relative import "${specifier}" in ${relFile}`
        ).toBe(true);
      }
    }
  });

  it('exports a working Express serverless handler from api/index.ts and server/app.ts', async () => {
    const apiModule = await import('../api/index.js');
    expect(typeof apiModule.default).toBe('function');

    const app = createApiApp();
    expect(typeof app).toBe('function');
  });
});

// ============================================================================
// 5. MIGRATION 0004 & UPDATED RLS VERIFICATION SQL SECURITY INVARIANTS
// ============================================================================
describe('Additive Migration 0004 & RLS Verification SQL Security Invariants', () => {
  const sql0002 = readProjectFile('supabase/migrations/0002_rls_policies.sql');
  const sql0003 = readProjectFile('supabase/migrations/0003_storage_buckets_and_policies.sql');
  const sql0004 = readProjectFile('supabase/migrations/0004_auth_views_grants_and_oauth_onboarding.sql');
  const stripped0004 = stripSqlComments(sql0004);
  const verificationSql = readProjectFile('supabase/tests/security_rls_verification.sql');
  const strippedVerify = stripSqlComments(verificationSql);

  const APP_TABLES = [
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

  it('is transaction-wrapped, contains zero destructive DDL, and preserves RLS on all tables', () => {
    expect(stripped0004).toMatch(/^\s*BEGIN;/i);
    expect(stripped0004).toMatch(/COMMIT;\s*$/i);
    expect(stripped0004).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(stripped0004).not.toMatch(/\bDROP\s+TYPE\b/i);
    expect(stripped0004).not.toMatch(/\bTRUNCATE\b/i);
    expect(stripped0004).not.toMatch(/\bDISABLE\s+ROW\s+LEVEL\s+SECURITY\b/i);
    expect(sql0004).toContain('ROLLBACK REFERENCE');
  });

  it('replaces schema-wide revocations with explicit table/view revocations and enforces least-privilege grants', () => {
    // Must NEVER use schema-wide REVOKE ALL ON ALL TABLES IN SCHEMA public
    expect(stripped0004).not.toMatch(/\bREVOKE\s+ALL\s+ON\s+ALL\s+TABLES\s+IN\s+SCHEMA\s+public\b/i);

    const revokeTablesBlock = stripped0004.match(
      /REVOKE\s+ALL\s+ON\s+TABLE[\s\S]*?FROM\s+PUBLIC,\s*anon,\s*authenticated;/i
    )?.[0];
    expect(revokeTablesBlock).toBeDefined();
    for (const tbl of APP_TABLES) {
      expect(revokeTablesBlock).toContain(`public.${tbl}`);
    }

    expect(stripped0004).toContain('REVOKE ALL ON TABLE public.onboarding_role_claims FROM PUBLIC, anon, authenticated;');
    expect(stripped0004).toMatch(
      /REVOKE\s+ALL\s+ON[\s\S]*?public\.opportunity_public_owner_summary[\s\S]*?public\.connected_profile_summaries[\s\S]*?FROM\s+PUBLIC,\s*anon,\s*authenticated;/i
    );

    // Explicit least-privilege anon grants strictly limited to 3 public catalog resources
    expect(stripped0004).toContain('GRANT SELECT ON public.opportunities TO anon;');
    expect(stripped0004).toContain('GRANT SELECT ON public.opportunity_ai_analyses TO anon;');
    expect(stripped0004).toContain('GRANT SELECT ON public.opportunity_public_owner_summary TO anon;');
    expect(stripped0004).not.toMatch(/GRANT\s+[^;]+\s+ON\s+public\.profiles\s+TO\s+[^;]*anon/i);

    // Financial & AI tables are SELECT-only for browser-authenticated sessions
    expect(stripped0004).toContain('GRANT SELECT ON public.opportunity_ai_analyses TO authenticated;');
    expect(stripped0004).toContain('GRANT SELECT ON public.subscriptions TO authenticated;');
    expect(stripped0004).toContain('GRANT SELECT ON public.payment_records TO authenticated;');
    expect(stripped0004).not.toMatch(/GRANT\s+[^;]*(INSERT|UPDATE|DELETE)[^;]*\s+ON\s+public\.(subscriptions|payment_records|opportunity_ai_analyses)\b/i);

    // Audit logs stay strictly append-only (SELECT, INSERT only)
    expect(stripped0004).toContain('GRANT SELECT, INSERT ON public.admin_audit_logs TO authenticated;');
    expect(stripped0004).not.toMatch(/GRANT\s+[^;]*(UPDATE|DELETE)[^;]*\s+ON\s+public\.admin_audit_logs/i);
  });

  it('secures opportunity_public_owner_summary with security_barrier and reconciles split anon/authenticated policies', () => {
    const viewBlock = stripped0004.match(
      /CREATE OR REPLACE VIEW public\.opportunity_public_owner_summary[\s\S]*?;/
    )?.[0];
    expect(viewBlock).toBeDefined();
    expect(viewBlock).toMatch(/WITH\s*\(\s*security_barrier\s*=\s*true\s*\)/i);
    expect(viewBlock).not.toContain('is_active_account');
    expect(viewBlock).toContain('viewer.account_status');

    // Never grant is_active_account to anon or PUBLIC
    expect(stripped0004).toContain('REVOKE ALL ON FUNCTION public.is_active_account() FROM PUBLIC, anon;');
    expect(stripped0004).not.toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.is_active_account\(\)\s+TO\s+[^;]*anon/i);

    // Reconciles split policies and drops legacy combined policies
    expect(stripped0004).toContain('DROP POLICY IF EXISTS "opportunities_select_published_public" ON public.opportunities;');
    expect(stripped0004).toContain('CREATE POLICY "opportunities_select_published_anon"');
    expect(stripped0004).toContain('CREATE POLICY "opportunities_select_published_authenticated"');
    expect(stripped0004).toContain('DROP POLICY IF EXISTS "ai_analyses_select_published_latest" ON public.opportunity_ai_analyses;');
    expect(stripped0004).toContain('CREATE POLICY "ai_analyses_select_published_latest_anon"');
    expect(stripped0004).toContain('CREATE POLICY "ai_analyses_select_published_latest_authenticated"');

    // Zero anon/PUBLIC policies across 0002, 0003, 0004 reference revoked helper functions
    const revokedHelpers = /(is_active_account|current_user_role|is_admin|is_active_scout|is_opportunity_owner|scout_can_review_opportunity|has_approved_opportunity_access|is_connection_participant|is_active_connection_participant|shares_connection_with|try_parse_uuid)\s*\(/i;
    for (const sql of [stripSqlComments(sql0002), stripSqlComments(sql0003), stripped0004]) {
      const policies = sql.match(/CREATE\s+POLICY[\s\S]*?;/gi) ?? [];
      for (const pol of policies) {
        const toMatch = pol.match(/\bTO\s+([^;\n]+?)(?:\s+USING|\s+WITH\s+CHECK|\n)/i);
        const roles = toMatch ? toMatch[1].toLowerCase() : 'public';
        if (roles.includes('anon') || roles.includes('public')) {
          expect(revokedHelpers.test(pol)).toBe(false);
        }
      }
    }
  });

  it('hardens complete_initial_account_type RPC, single-use consumed_at claims, and verification SQL harness', () => {
    const fnBlocks = stripped0004.match(/CREATE\s+OR\s+REPLACE\s+FUNCTION[\s\S]*?\$\$;/gi) ?? [];
    expect(fnBlocks.length).toBe(2);
    for (const fn of fnBlocks) {
      expect(fn).toMatch(/SET\s+search_path\s*=\s*pg_catalog,\s*public/i);
    }

    expect(stripped0004).toContain('ALTER TABLE public.onboarding_role_claims ENABLE ROW LEVEL SECURITY;');
    expect(stripped0004).toContain('c.consumed_at IS NULL');
    expect(stripped0004).not.toContain('5 seconds');
    expect(stripped0004).toContain("IF v_normalized NOT IN ('investor', 'owner') THEN");
    expect(stripped0004).toContain('REVOKE ALL ON FUNCTION public.complete_initial_account_type(TEXT) FROM PUBLIC, anon;');
    expect(stripped0004).toContain('GRANT EXECUTE ON FUNCTION public.complete_initial_account_type(TEXT) TO authenticated;');

    // Verification SQL harness invariants: preflight checks, clean role/JWT transitions, storage privilege check, zero broad WHEN OTHERS
    expect(strippedVerify).toContain('PREFLIGHT ABORT');
    expect(strippedVerify).toContain("has_table_privilege('anon', 'storage.objects', 'SELECT')");
    expect(strippedVerify).not.toMatch(/EXCEPTION\s+WHEN\s+OTHERS/i);
    expect(strippedVerify).toMatch(/ROLLBACK;\s*$/i);

    // Every RESET ROLE in verification SQL must be immediately paired with clearing request.jwt.claims
    const resetMatches = [...strippedVerify.matchAll(/EXECUTE\s+'RESET ROLE';\s*\n\s*([^\n]+)/g)];
    expect(resetMatches.length).toBeGreaterThanOrEqual(15);
    for (const m of resetMatches) {
      expect(m[1]).toContain("PERFORM set_config('request.jwt.claims', '{}', TRUE);");
    }

    expect(verificationSql).toContain('FAIL [T0.4b]');
    expect(verificationSql).toContain('FAIL [T2.1b]');
    expect(verificationSql).toContain('FAIL [T8.1]');
    expect(verificationSql).toContain('FAIL [T8.6]');
    expect(verificationSql).toContain('FAIL [T8.7b]');
    expect(verificationSql).toContain('FAIL [T8.15b]');
  });
});

// ============================================================================
// 6. OPPORTUNITY DOCUMENT UPLOAD PATH, MIME/SIZE VALIDATION & CLEANUP TESTS
// ============================================================================
describe('Opportunity Document Upload Path, MIME/Size Validation & Cleanup', () => {
  const UUID_V4_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const OPP_ID = '11111111-1111-4111-8111-111111111111';
  const OWNER_ID = '22222222-2222-4222-8222-222222222222';

  function makeMockFile(name: string, type: string, sizeBytes = 1024): File {
    const file = new File(['x'], name, { type });
    Object.defineProperty(file, 'size', { value: sizeBytes, configurable: true });
    return file;
  }

  interface MockSupabaseCapture {
    uploads: Array<{ bucket: string; path: string; options: Record<string, unknown> }>;
    removals: Array<{ bucket: string; paths: string[] }>;
    inserts: Array<{ table: string; payload: Record<string, unknown> }>;
  }

  function createMockSupabase(options?: {
    uploadError?: { message: string } | null;
    insertError?: { message: string } | null;
    insertThrows?: Error | null;
    removeError?: { message: string } | null;
    removeThrows?: Error | null;
  }) {
    const capture: MockSupabaseCapture = {
      uploads: [],
      removals: [],
      inserts: [],
    };

    const client = {
      storage: {
        from(bucket: string) {
          return {
            async upload(storagePath: string, _file: File, uploadOpts: Record<string, unknown>) {
              capture.uploads.push({ bucket, path: storagePath, options: uploadOpts });
              if (options?.uploadError) {
                return { data: null, error: options.uploadError };
              }
              return { data: { path: storagePath }, error: null };
            },
            async remove(paths: string[]) {
              capture.removals.push({ bucket, paths });
              if (options?.removeThrows) {
                throw options.removeThrows;
              }
              if (options?.removeError) {
                return { data: null, error: options.removeError };
              }
              return { data: paths.map((name) => ({ name })), error: null };
            },
          };
        },
      },
      from(table: string) {
        return {
          insert(payload: Record<string, unknown>) {
            capture.inserts.push({ table, payload });
            return {
              select(_cols: string) {
                return {
                  async single() {
                    if (options?.insertThrows) {
                      throw options.insertThrows;
                    }
                    if (options?.insertError) {
                      return { data: null, error: options.insertError };
                    }
                    return {
                      data: {
                        id: payload.id,
                        opportunity_id: payload.opportunity_id,
                        uploaded_by: payload.uploaded_by,
                        title: payload.title,
                        document_category: payload.document_category,
                        description: payload.description,
                        access_level: payload.access_level,
                        storage_bucket: payload.storage_bucket,
                        storage_path: payload.storage_path,
                        mime_type: payload.mime_type,
                        file_size_bytes: payload.file_size_bytes,
                        updated_at: '2026-12-08T00:00:00.000Z',
                      },
                      error: null,
                    };
                  },
                };
              },
            };
          },
        };
      },
    };

    return {
      client: client as unknown as Parameters<typeof uploadOpportunityDocument>[0],
      capture,
    };
  }

  it('matches migration 0003 opportunity-documents bucket MIME allowlist and 25 MB limit exactly', () => {
    const sql0003 = readProjectFile('supabase/migrations/0003_storage_buckets_and_policies.sql');
    const bucketMatch = sql0003.match(
      /'opportunity-documents',\s*'opportunity-documents',\s*FALSE,\s*(\d+),[\s\S]*?ARRAY\[([\s\S]*?)\]/
    );
    expect(bucketMatch).not.toBeNull();

    const sqlMaxBytes = Number(bucketMatch![1]);
    const sqlMimes = [...bucketMatch![2].matchAll(/'([^']+)'/g)].map((m) => m[1]);

    expect(OPPORTUNITY_DOCUMENT_MAX_BYTES).toBe(26214400);
    expect(OPPORTUNITY_DOCUMENT_MAX_BYTES).toBe(sqlMaxBytes);
    expect([...OPPORTUNITY_DOCUMENT_ALLOWED_MIME_TYPES]).toEqual(sqlMimes);
    expect(OPPORTUNITY_DOCUMENT_ALLOWED_MIME_TYPES).not.toContain('text/csv');
    expect(OPPORTUNITY_DOCUMENT_ALLOWED_MIME_TYPES).not.toContain('text/plain');

    // UI file picker accept attribute stays aligned and excludes unsupported csv/txt
    const ownerDash = readProjectFile('src/pages/OwnerDashboardPage.tsx');
    expect(ownerDash).toContain('accept={OPPORTUNITY_DOCUMENT_ACCEPT_ATTRIBUTE}');
    expect(OPPORTUNITY_DOCUMENT_ACCEPT_ATTRIBUTE).not.toContain('.csv');
    expect(OPPORTUNITY_DOCUMENT_ACCEPT_ATTRIBUTE).not.toContain('.txt');
  });

  it('uploads with 3-segment {opportunity_id}/{document_id}/{filename} path and matching DB id', async () => {
    const { client, capture } = createMockSupabase();
    const file = makeMockFile('../../Series A Pitch Deck (2026).pdf', 'application/pdf', 2048);

    const doc = await uploadOpportunityDocument(client, OPP_ID, OWNER_ID, file, {
      title: 'Series A Pitch Deck',
      description: 'Confidential financial deck',
      accessLevel: 'approved_only',
    });

    expect(capture.uploads.length).toBe(1);
    expect(capture.inserts.length).toBe(1);
    expect(capture.removals.length).toBe(0);

    const uploaded = capture.uploads[0];
    const inserted = capture.inserts[0];

    expect(uploaded.bucket).toBe('opportunity-documents');
    expect(uploaded.options.contentType).toBe('application/pdf');
    expect(uploaded.options.upsert).toBe(false);
    expect(uploaded.path).not.toContain('..');

    // Verify 3-segment path {opportunity_id}/{document_id}/{timestamp}-{safeName}
    const segments = uploaded.path.split('/');
    expect(segments.length).toBe(3);
    expect(segments[0]).toBe(OPP_ID);
    expect(segments[1]).toMatch(UUID_V4_RE);
    expect(segments[2]).toMatch(/^\d+-Series_A_Pitch_Deck__2026_.pdf$/);

    // Simulate PostgreSQL storage.foldername(name): all path segments except the final filename
    const folderSegments = segments.slice(0, -1);
    expect(folderSegments.length).toBeGreaterThanOrEqual(2);
    expect(folderSegments[0]).toBe(OPP_ID);

    // DB record id must match Storage path document_id segment and exact storage_path
    expect(inserted.table).toBe('opportunity_documents');
    expect(inserted.payload.id).toBe(segments[1]);
    expect(inserted.payload.opportunity_id).toBe(OPP_ID);
    expect(inserted.payload.uploaded_by).toBe(OWNER_ID);
    expect(inserted.payload.storage_bucket).toBe('opportunity-documents');
    expect(inserted.payload.storage_path).toBe(uploaded.path);
    expect(inserted.payload.mime_type).toBe('application/pdf');
    expect(inserted.payload.file_size_bytes).toBe(2048);

    // Returned OpportunityDocument shape preserved
    expect(doc.id).toBe(segments[1]);
    expect(doc.title).toBe('Series A Pitch Deck');
    expect(doc.type).toBe('PDF');
    expect(doc.accessLevel).toBe('Available Upon Request');

    // Pure path builder check
    const deterministicPath = buildOpportunityDocumentStoragePath(
      OPP_ID,
      segments[1],
      'deck.pdf',
      1700000000000
    );
    expect(deterministicPath).toBe(`${OPP_ID}/${segments[1]}/1700000000000-deck.pdf`);
  });

  it('accepts all 10 migration-0003 supported MIME types and exact 25 MB boundary', async () => {
    for (const mime of OPPORTUNITY_DOCUMENT_ALLOWED_MIME_TYPES) {
      const { client, capture } = createMockSupabase();
      const file = makeMockFile('supporting-file.bin', mime, OPPORTUNITY_DOCUMENT_MAX_BYTES);
      const result = await uploadOpportunityDocument(client, OPP_ID, OWNER_ID, file);
      expect(result.id).toMatch(UUID_V4_RE);
      expect(capture.uploads.length).toBe(1);
      expect(capture.uploads[0].options.contentType).toBe(mime);
      expect(capture.inserts.length).toBe(1);
      expect(capture.inserts[0].payload.mime_type).toBe(mime);
    }
  });

  it('rejects unsupported MIME types (including CSV, TXT, scripts, and missing MIME) before Storage upload', async () => {
    const unsupportedCases = [
      { name: 'metrics.csv', mime: 'text/csv' },
      { name: 'notes.txt', mime: 'text/plain' },
      { name: 'payload.js', mime: 'application/javascript' },
      { name: 'page.html', mime: 'text/html' },
      { name: 'binary.exe', mime: 'application/x-msdownload' },
      // Extension spoofing with empty MIME must be rejected (validates MIME, not extension)
      { name: 'spoofed.pdf', mime: '' },
    ];

    for (const testCase of unsupportedCases) {
      const { client, capture } = createMockSupabase();
      const file = makeMockFile(testCase.name, testCase.mime, 1024);

      await expect(
        uploadOpportunityDocument(client, OPP_ID, OWNER_ID, file)
      ).rejects.toThrow(/Unsupported file type/i);

      expect(capture.uploads.length).toBe(0);
      expect(capture.inserts.length).toBe(0);
      expect(capture.removals.length).toBe(0);
    }
  });

  it('rejects files exceeding 25 MB or empty 0-byte files before Storage upload', async () => {
    const { client: oversizedClient, capture: oversizedCapture } = createMockSupabase();
    const oversizedFile = makeMockFile('huge.pdf', 'application/pdf', OPPORTUNITY_DOCUMENT_MAX_BYTES + 1);

    await expect(
      uploadOpportunityDocument(oversizedClient, OPP_ID, OWNER_ID, oversizedFile)
    ).rejects.toThrow(/25 MB or smaller/i);
    expect(oversizedCapture.uploads.length).toBe(0);
    expect(oversizedCapture.inserts.length).toBe(0);

    const { client: emptyClient, capture: emptyCapture } = createMockSupabase();
    const emptyFile = makeMockFile('empty.pdf', 'application/pdf', 0);

    await expect(
      uploadOpportunityDocument(emptyClient, OPP_ID, OWNER_ID, emptyFile)
    ).rejects.toThrow(/cannot be empty/i);
    expect(emptyCapture.uploads.length).toBe(0);
    expect(emptyCapture.inserts.length).toBe(0);
  });

  it('does not insert a DB row or create duplicates when Storage upload fails (e.g. cross-owner RLS denial)', async () => {
    const { client, capture } = createMockSupabase({
      uploadError: { message: 'new row violates row-level security policy' },
    });
    const file = makeMockFile('pitch.pdf', 'application/pdf', 4096);

    await expect(
      uploadOpportunityDocument(client, OPP_ID, OWNER_ID, file)
    ).rejects.toThrow(/row-level security policy/i);

    expect(capture.uploads.length).toBe(1);
    expect(capture.inserts.length).toBe(0);
    expect(capture.removals.length).toBe(0);
  });

  it('cleans up ONLY the newly uploaded Storage object when DB insert fails and preserves original DB error', async () => {
    const { client, capture } = createMockSupabase({
      insertError: { message: 'insert violates RLS policy on opportunity_documents' },
    });
    const file = makeMockFile('financials.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 8192);

    await expect(
      uploadOpportunityDocument(client, OPP_ID, OWNER_ID, file)
    ).rejects.toThrow('insert violates RLS policy on opportunity_documents');

    expect(capture.uploads.length).toBe(1);
    expect(capture.inserts.length).toBe(1);
    expect(capture.removals.length).toBe(1);
    expect(capture.removals[0].bucket).toBe('opportunity-documents');
    // Must remove ONLY the exact newly uploaded path
    expect(capture.removals[0].paths).toEqual([capture.uploads[0].path]);
  });

  it('preserves original DB error and reports cleanup failure when Storage cleanup also fails', async () => {
    const origConsoleError = console.error;
    const loggedErrors: string[] = [];
    console.error = (...args: unknown[]) => {
      loggedErrors.push(args.map(String).join(' '));
    };

    try {
      const { client, capture } = createMockSupabase({
        insertError: { message: 'DB constraint failure: chk_opp_doc_storage_path_confined' },
        removeError: { message: 'Storage delete permission denied' },
      });
      const file = makeMockFile('deck.pdf', 'application/pdf', 4096);

      await expect(
        uploadOpportunityDocument(client, OPP_ID, OWNER_ID, file)
      ).rejects.toThrow(
        /DB constraint failure: chk_opp_doc_storage_path_confined[\s\S]*Storage delete permission denied/
      );

      expect(capture.removals.length).toBe(1);
      expect(capture.removals[0].paths).toEqual([capture.uploads[0].path]);
      expect(loggedErrors.some((msg) => msg.includes('Storage delete permission denied'))).toBe(true);

      // Also verify thrown cleanup exception still preserves original DB error
      const { client: throwClient, capture: throwCapture } = createMockSupabase({
        insertThrows: new Error('Network error during DB insert'),
        removeThrows: new Error('Storage cleanup timeout'),
      });

      await expect(
        uploadOpportunityDocument(throwClient, OPP_ID, OWNER_ID, file)
      ).rejects.toThrow(/Network error during DB insert[\s\S]*Storage cleanup timeout/);
      expect(throwCapture.removals[0].paths).toEqual([throwCapture.uploads[0].path]);
    } finally {
      console.error = origConsoleError;
    }
  });
});

// ============================================================================
// 7. SERVER-SIDE REGISTRATION, AUTH HYDRATION RACE & VITE HMR SAFETY TESTS
// ============================================================================
describe('Server-Side Self-Registration, Auth Hydration & Vite Middleware HMR Safety', () => {
  it('attaches Vite WebSocket transport to the Express httpServer in middlewareMode', () => {
    const serverEntry = readProjectFile('server.ts');
    expect(serverEntry).toContain('middlewareMode: true');
    expect(serverEntry).toContain('ws: { server: httpServer }');
  });

  it('awaits initSupabaseBrowserClient across AuthPages instead of relying on stale sync checks', () => {
    const authPages = readProjectFile('src/pages/AuthPages.tsx');
    expect(authPages).toContain('function useLiveSupabaseMode()');
    const initCalls = authPages.match(/await initSupabaseBrowserClient\(\)/g) ?? [];
    expect(initCalls.length).toBeGreaterThanOrEqual(7);
  });

  it('validates POST /api/auth/register inputs, permits investor and owner only, blocks admin and scout self-registration, and supports email-confirmation fallback', async () => {
    const app = createApiApp();
    const server = app.listen(0);
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;
    const prevRequireConfirm = process.env.AUTH_REQUIRE_EMAIL_CONFIRMATION;

    try {
      // 1. Rejects privileged admin, scout, and arbitrary role escalation attempts
      for (const badRole of ['admin', 'scout', 'superadmin', 'moderator']) {
        const res = await fetch(`${baseUrl}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Test User',
            email: 'escalation@example.com',
            password: 'Password1',
            accountType: badRole,
            agreedToTerms: true,
          }),
        });
        expect(res.status).toBe(400);
        const body = (await res.json()) as { error?: string };
        expect(body.error).toBeDefined();
      }

      // 2. Rejects weak passwords & unchecked terms
      const weakRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Test User',
          email: 'weak@example.com',
          password: 'short',
          accountType: 'investor',
          agreedToTerms: true,
        }),
      });
      expect(weakRes.status).toBe(400);

      // 3. Accepts investor and owner self-registration cleanly
      process.env.AUTH_REQUIRE_EMAIL_CONFIRMATION = 'true';
      for (const validRole of ['investor', 'owner'] as const) {
        const fallbackRes = await fetch(`${baseUrl}/api/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: 'Adaeze Okonkwo',
            email: `${validRole}@example.com`,
            password: 'Password1',
            accountType: validRole,
            agreedToTerms: true,
          }),
        });
        expect(fallbackRes.status).toBe(200);
        const fallbackBody = (await fallbackRes.json()) as {
          autoConfirmed?: boolean;
          fallbackToClientSignup?: boolean;
        };
        expect(fallbackBody.autoConfirmed).toBe(false);
        expect(fallbackBody.fallbackToClientSignup).toBe(true);
      }

      // 4. POST /api/auth/complete-onboarding requires authentication
      const unauthOnboardRes = await fetch(`${baseUrl}/api/auth/complete-onboarding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetRole: 'owner' }),
      });
      expect(unauthOnboardRes.status).toBe(401);
    } finally {
      if (prevRequireConfirm === undefined) {
        delete process.env.AUTH_REQUIRE_EMAIL_CONFIRMATION;
      } else {
        process.env.AUTH_REQUIRE_EMAIL_CONFIRMATION = prevRequireConfirm;
      }
      server.close();
    }
  });
});

// ============================================================================
// 8. ROLE-BASED REGISTRATION, OAUTH INTENT, ROUTING & ADMIN PRESERVATION TESTS
// ============================================================================
describe('Role-Based Registration, OAuth Onboarding, Routing & Admin Preservation', () => {
  it('allows investor and owner only in registerSchema while blocking admin and scout', () => {
    for (const validRole of ['investor', 'owner'] as const) {
      const parsed = registerSchema.safeParse({
        fullName: 'Chidi Nwosu',
        email: `${validRole}@example.com`,
        password: 'Password1',
        confirmPassword: 'Password1',
        accountType: validRole,
        agreedToTerms: true,
      });
      expect(parsed.success).toBe(true);
    }

    for (const blockedRole of ['admin', 'scout']) {
      const blockedParsed = registerSchema.safeParse({
        fullName: 'Chidi Nwosu',
        email: `${blockedRole}@example.com`,
        password: 'Password1',
        confirmPassword: 'Password1',
        accountType: blockedRole,
        agreedToTerms: true,
      });
      expect(blockedParsed.success).toBe(false);
    }
  });

  it('maps Investor, Owner, and Admin to canonical dashboards and blocks cross-role redirect carryover', () => {
    expect(getDashboardPathForRole('investor')).toBe('/investor');
    expect(getDashboardPathForRole('owner')).toBe('/owner');
    expect(getDashboardPathForRole('admin')).toBe('/admin');

    // Cross-role unauthorized path attempts are blocked and fall back to the user's own dashboard
    expect(isPathAuthorizedForRole('investor', '/owner')).toBe(false);
    expect(isPathAuthorizedForRole('investor', '/admin')).toBe(false);
    expect(resolvePostAuthRedirectPath('investor', '/owner')).toBe('/investor');
    expect(resolvePostAuthRedirectPath('investor', '/admin')).toBe('/investor');

    expect(isPathAuthorizedForRole('owner', '/investor')).toBe(false);
    expect(isPathAuthorizedForRole('owner', '/admin')).toBe(false);
    expect(resolvePostAuthRedirectPath('owner', '/investor')).toBe('/owner');
    expect(resolvePostAuthRedirectPath('owner', '/admin')).toBe('/owner');

    // Admin has access to /admin and workspace oversight routes
    expect(isPathAuthorizedForRole('admin', '/admin')).toBe(true);
    expect(resolvePostAuthRedirectPath('admin', '/admin')).toBe('/admin');
    expect(resolvePostAuthRedirectPath('admin', null)).toBe('/admin');

    // Public/payment return paths remain authorized for all signed-in roles
    expect(resolvePostAuthRedirectPath('investor', '/pricing?reference=OSA_SUB_123456')).toBe(
      '/pricing?reference=OSA_SUB_123456'
    );
    expect(resolvePostAuthRedirectPath('owner', '/pricing?reference=OSA_SUB_123456')).toBe(
      '/pricing?reference=OSA_SUB_123456'
    );

    // Open redirect payloads still fall back to canonical dashboard
    expect(resolvePostAuthRedirectPath('owner', '//evil.example.com/phish')).toBe('/owner');
    expect(resolvePostAuthRedirectPath('investor', 'https://evil.example.com')).toBe('/investor');
  });

  it('extracts valid OAuth intent_role (investor/owner) and next params while rejecting scout and admin', () => {
    const ownerCallback = parseOAuthCallbackParams(
      '?code=pkce123&intent_role=owner&next=%2Fpricing%3Freference%3DOSA_SUB_999',
      ''
    );
    expect(ownerCallback.intentRole).toBe('owner');
    expect(ownerCallback.nextPath).toBe('/pricing?reference=OSA_SUB_999');

    const investorCallback = parseOAuthCallbackParams('?code=pkce456&intent_role=investor', '');
    expect(investorCallback.intentRole).toBe('investor');

    const scoutTamper = parseOAuthCallbackParams('?code=pkce457&intent_role=scout', '');
    expect(scoutTamper.intentRole).toBeNull();

    const adminTamper = parseOAuthCallbackParams(
      '?code=pkce789&intent_role=admin&next=//evil.example.com',
      ''
    );
    expect(adminTamper.intentRole).toBeNull();
    expect(adminTamper.nextPath).toBeNull();
  });

  it('protects dashboards with non-silent access notices, isolates auth hydration, and exposes only Investor & Owner self-registration', () => {
    const protectedRoute = readProjectFile('src/components/ProtectedRoute.tsx');
    const sidebar = readProjectFile('src/components/DashboardSidebar.tsx');
    const appCode = readProjectFile('src/App.tsx');
    const authPages = readProjectFile('src/pages/AuthPages.tsx');

    // Unauthenticated redirect preserves full path + query string
    expect(protectedRoute).toContain('const fullPath = `${location.pathname}${location.search}`;');
    expect(protectedRoute).toContain('?redirect=${encodeURIComponent(fullPath)}');
    // Unauthorized role redirect passes explicit accessDenied state (not silent)
    expect(protectedRoute).toContain('accessDenied:');
    expect(sidebar).toContain('Access restricted:');

    // App.tsx defers auth state refresh on /auth/callback and isolates secondary data errors
    expect(appCode).toContain('window.location.pathname === ROUTES.authCallback');
    expect(appCode).toContain('Supabase workspace data sync error:');

    // RegisterPage includes Investor and Opportunity Owner cards ONLY (no Scout registration)
    expect(authPages).toContain("handleSelectAccountType('investor')");
    expect(authPages).toContain("handleSelectAccountType('owner')");
    expect(authPages).not.toContain("handleSelectAccountType('scout')");
  });

  it('confirms Migration 0005 is removed and existing migrations 0001-0004 already enforce payment webhook uniqueness and investor/owner onboarding', () => {
    const migration0005Path = path.join(
      ROOT,
      'supabase/migrations/0005_scout_onboarding_and_idempotent_payments.sql'
    );
    expect(fs.existsSync(migration0005Path)).toBe(false);

    // Migration 0001 already enforces UNIQUE on both provider_reference and webhook_event_id
    const sql0001 = stripSqlComments(readProjectFile('supabase/migrations/0001_initial_schema.sql'));
    expect(sql0001).toContain('provider_reference TEXT NOT NULL UNIQUE');
    expect(sql0001).toContain('webhook_event_id TEXT UNIQUE');

    // Backend paystack reconciler handles concurrent 23505 unique-constraint conflicts & conditional claims idempotently
    const paystackBackend = readProjectFile('server/paystack.ts');
    expect(paystackBackend).toContain("insertErr?.code === '23505'");
    expect(paystackBackend).toContain(".neq('status', 'succeeded')");
  });

  it('enforces consistent OpportunityScout branding, tagline, and marketplace description with zero OpportunityScout AI remnants', async () => {
    expect(BRAND.name).toBe('OpportunityScout');
    expect(BRAND.tagline).toBe('Where Great Ideas Meet the Right Investors.');
    expect(BRAND.description).toBe(
      'OpportunityScout is a digital investment marketplace that connects investors with promising business opportunities, enabling opportunity owners to showcase their ventures and connect with potential investors.'
    );

    const html = readProjectFile('index.html');
    expect(html).toContain('<title>OpportunityScout — Where Great Ideas Meet the Right Investors.</title>');
    expect(html).toContain(BRAND.description);

    const checkedFiles = [
      'index.html',
      'src/components/BrandLogo.tsx',
      'src/components/PublicLayout.tsx',
      'src/pages/LandingPage.tsx',
      'src/pages/MarketingPages.tsx',
      'src/pages/AuthPages.tsx',
      'src/pages/OpportunityDetailsPage.tsx',
      'src/pages/OwnerDashboardPage.tsx',
      'src/pages/InvestorDashboardPage.tsx',
      'src/pages/AdminDashboardPage.tsx',
      'src/pages/SharedScreensPage.tsx',
      'src/pages/AIAnalysisWorkspacePage.tsx',
      'src/App.tsx',
      'server/app.ts',
      'server/openai.ts',
      'server/paystack.ts',
      'server.ts',
      '.env.example',
    ];
    for (const file of checkedFiles) {
      const contents = readProjectFile(file);
      expect(contents).not.toMatch(/Opportunity\s*Scout\s+AI/i);
    }

    const app = createApiApp();
    const server = app.listen(0);
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { status?: string; service?: string };
      expect(body).toEqual({ status: 'ok', service: 'OpportunityScout' });
    } finally {
      server.close();
    }
  });
});



