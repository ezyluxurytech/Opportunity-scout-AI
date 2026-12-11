import 'dotenv/config';
import express from 'express';
import { z } from 'zod';
import {
  createUserSupabaseClient,
  getPublicSupabaseConfig,
  getServerSupabaseConfigStatus,
  getSupabaseAdminClient,
} from './supabase.js';
import { getDetailedEnvDiagnostics, isConfiguredEnvValue, isValidSupabaseUrl } from './env.js';
import {
  AuthenticatedRequest,
  AuthMiddlewareDeps,
  createAuthMiddleware,
  UUID_PATTERN,
} from './middleware/auth.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import {
  getOpenAIClient,
  persistOpportunityAnalysis,
  resolveOpenAIModel,
  runOpenAIInvestorRecommendations,
  runOpenAIOpportunityAnalysis,
} from './openai.js';
import {
  checkCatalogItemEligibility,
  EffectiveSubscriptionState,
  fetchVerifiedPaystackTransaction,
  getPaystackMode,
  getPaystackStatus,
  initializePaystackTransaction,
  isPaystackWebhookEnabled,
  isValidPaystackReference,
  PAYSTACK_CATALOG,
  PaystackCatalogItemId,
  PaystackVerifiedTransaction,
  RawSubscriptionRow,
  reconcileVerifiedPaystackTransaction,
  resolveEffectiveSubscription,
  resolvePaystackSecretKey,
  resolvePaystackWebhookSecret,
  verifyPaystackWebhookSignature,
} from './paystack.js';

/**
 * Resolves the canonical application base URL for server-side callbacks (e.g. Paystack return URLs).
 * Priority:
 *  1. APP_URL (Production permanent domain)
 *  2. VERCEL_URL (Vercel Preview / automatic deployment host)
 *  3. http://localhost:<PORT> (Local development fallback)
 */
export function resolveCanonicalAppUrl(
  env: Record<string, string | undefined> = process.env,
  fallbackPort = Number(env.PORT) || 3000
): string {
  const configuredAppUrl = env.APP_URL?.trim();
  if (configuredAppUrl && /^https?:\/\//i.test(configuredAppUrl)) {
    return configuredAppUrl.replace(/\/+$/, '');
  }

  const vercelUrl = env.VERCEL_URL?.trim();
  if (vercelUrl) {
    const withProtocol = /^https?:\/\//i.test(vercelUrl) ? vercelUrl : `https://${vercelUrl}`;
    return withProtocol.replace(/\/+$/, '');
  }

  return `http://localhost:${fallbackPort}`;
}

/**
 * Creates the reusable Express API application for OpportunityScout.
 *
 * Architectural boundary:
 * - Zero Vite dev-server imports and zero app.listen() calls so it runs identically
 *   inside Vercel Node.js Serverless Functions (api/index.ts) and local/standalone Node (server.ts).
 * - All secrets (SUPABASE_SERVICE_ROLE_KEY, OPENAI_API_KEY, PAYSTACK_SECRET_KEY,
 *   PAYSTACK_WEBHOOK_SECRET) remain strictly server-side.
 */
export function createApiApp(customDeps?: Partial<AuthMiddlewareDeps>): express.Express {
  const app = express();
  app.disable('x-powered-by');

  const resolveAdminClient = customDeps?.getAdminClient ?? getSupabaseAdminClient;
  const resolveUserClient = customDeps?.createUserClient ?? createUserSupabaseClient;
  const {
    requireAuth,
    requireActiveAccount,
    requireRole,
    issueAuthorizedDocumentSignedUrl,
    issueAuthorizedMessageAttachmentSignedUrl,
  } = createAuthMiddleware({
    createUserClient: resolveUserClient,
    getAdminClient: resolveAdminClient,
  });

  const aiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 10,
    keyPrefix: 'ai',
  });

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'OpportunityScout' });
  });

  // Safe configuration readiness check (exposes boolean flags only — never secrets)
  app.get('/api/supabase/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getServerSupabaseConfigStatus());
  });

  const authRegisterRateLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 10,
    keyPrefix: 'auth-register',
    keyGenerator: (req) => {
      const forwarded = req.headers['x-forwarded-for'];
      const forwardedIp = Array.isArray(forwarded)
        ? forwarded[0]
        : typeof forwarded === 'string'
        ? forwarded.split(',')[0]?.trim()
        : '';
      return forwardedIp || req.ip || req.socket?.remoteAddress || 'anonymous';
    },
    errorMessage: (retryAfterSec) =>
      `Too many registration attempts. Please wait ${retryAfterSec} seconds before trying again.`,
  });

  const serverRegisterSchema = z.object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(120),
    email: z.string().trim().toLowerCase().email('Please enter a valid email address.'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be 128 characters or fewer.')
      .regex(/[A-Z]/, 'Password must include at least one uppercase letter.')
      .regex(/[0-9]/, 'Password must include at least one number.'),
    accountType: z.enum(['investor', 'owner'], {
      error: 'Account type must be either investor or owner.',
    }),
    agreedToTerms: z.literal(true, {
      error: 'You must agree to the Terms & Conditions and Privacy Policy.',
    }),
  });

  const oauthOnboardingSchema = z.object({
    targetRole: z.enum(['investor', 'owner'], {
      error: 'Account type must be either investor or owner.',
    }),
  });

  // Public Supabase browser config (Project URL + public anon key ONLY — NEVER service_role)
  app.get('/api/supabase/public-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPublicSupabaseConfig());
  });

  // Server-side self-registration endpoint (Investor & Owner ONLY; strictly blocks Admin).
  // Reconciles the newly created profile and role-specific table atomically on creation so the
  // user's selected role is persisted reliably across refreshes and never lands on the wrong workspace.
  app.post('/api/auth/register', authRegisterRateLimiter, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');

    const parsed = serverRegisterSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please check your registration details and try again.',
      });
    }

    if (process.env.AUTH_REQUIRE_EMAIL_CONFIRMATION === 'true') {
      return res.status(200).json({
        autoConfirmed: false,
        fallbackToClientSignup: true,
      });
    }

    const adminClient = resolveAdminClient();
    if (!adminClient) {
      return res.status(200).json({
        autoConfirmed: false,
        fallbackToClientSignup: true,
      });
    }

    const { fullName, email, password, accountType } = parsed.data;
    const { data, error } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        account_type: accountType,
      },
    });

    if (error) {
      const msg = (error.message || '').toLowerCase();
      const code = (error.code || '').toLowerCase();
      if (
        code === 'email_exists' ||
        code === 'user_already_exists' ||
        msg.includes('already been registered') ||
        msg.includes('already exists') ||
        msg.includes('already registered')
      ) {
        return res.status(409).json({
          error:
            'An account with this email address already exists. Please sign in or reset your password.',
        });
      }

      return res.status(400).json({
        error: error.message || 'Unable to create your account right now. Please try again.',
      });
    }

    const createdUserId = data.user?.id ?? null;
    if (createdUserId) {
      // Ensure the newly created user's profile and role-specific table match the exact selected role
      const nowIso = new Date().toISOString();
      await adminClient
        .from('profiles')
        .upsert(
          {
            id: createdUserId,
            email,
            full_name: fullName,
            role: accountType,
            account_status: 'active',
            email_verified_at: nowIso,
          },
          { onConflict: 'id' }
        );

      if (accountType === 'owner') {
        await adminClient
          .from('owner_profiles')
          .upsert({ user_id: createdUserId }, { onConflict: 'user_id' });
        await adminClient.from('investor_profiles').delete().eq('user_id', createdUserId);
      } else {
        await adminClient
          .from('investor_profiles')
          .upsert({ user_id: createdUserId }, { onConflict: 'user_id' });
      }
    }

    return res.status(201).json({
      autoConfirmed: true,
      userId: createdUserId,
      role: accountType,
    });
  });

  // Server-validated one-time Google OAuth role onboarding endpoint.
  // Preserves selected Investor or Opportunity Owner role for genuinely new OAuth accounts within 30 minutes
  // and zero prior marketplace activity, while NEVER allowing 'admin' or overwriting existing users' roles.
  app.post(
    '/api/auth/complete-onboarding',
    requireAuth,
    requireActiveAccount,
    authRegisterRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');

      const rawBody = (req.body ?? {}) as Record<string, unknown>;
      const parsed = oauthOnboardingSchema.safeParse({
        targetRole: rawBody.targetRole ?? rawBody.accountType,
      });
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Select either Investor or Opportunity Owner.',
        });
      }

      const adminClient = resolveAdminClient();
      if (!adminClient) {
        return res.status(503).json({ error: 'Onboarding service is not configured.' });
      }

      const userId = req.authUser!.id;
      const currentRole = req.authUser!.role;
      const targetRole = parsed.data.targetRole;

      // Existing non-default accounts (admin, owner, etc.) NEVER have their role overwritten
      if (currentRole !== 'investor') {
        return res.json({
          role: currentRole,
          applied: false,
          onboardingApplied: false,
          alreadyFinalized: true,
        });
      }

      // Inspect authoritative auth user record via Supabase Admin API
      const { data: authRecord, error: authErr } = await adminClient.auth.admin.getUserById(userId);
      if (authErr || !authRecord?.user) {
        return res.status(404).json({ error: 'Authentication record not found.' });
      }

      const authUser = authRecord.user;
      const appMeta = (authUser.app_metadata ?? {}) as Record<string, unknown>;
      const userMeta = (authUser.user_metadata ?? {}) as Record<string, unknown>;
      const providers = Array.isArray(appMeta.providers)
        ? appMeta.providers.map((p) => String(p).toLowerCase())
        : [];
      const identities = Array.isArray(authUser.identities) ? authUser.identities : [];

      const hasEmailIdentity =
        String(appMeta.provider ?? '').toLowerCase() === 'email' ||
        providers.includes('email') ||
        identities.some((ident) => String(ident.provider ?? '').toLowerCase() === 'email');

      const explicitEmailSignupRole =
        typeof userMeta.account_type === 'string' && userMeta.account_type.trim().length > 0;

      const onboardingFinalizedInMeta = Boolean(appMeta.onboarding_role_finalized);

      // Existing or email-registered accounts retain their current database role untouched
      if (hasEmailIdentity || explicitEmailSignupRole || onboardingFinalizedInMeta) {
        return res.json({
          role: currentRole,
          applied: false,
          onboardingApplied: false,
          alreadyFinalized: true,
        });
      }

      // Enforce 30-minute onboarding freshness window from account creation
      const createdAtMs = Date.parse(authUser.created_at || '');
      if (Number.isNaN(createdAtMs) || Date.now() - createdAtMs > 30 * 60_000) {
        return res.json({
          role: currentRole,
          applied: false,
          onboardingApplied: false,
          alreadyFinalized: true,
        });
      }

      // Ensure zero prior marketplace activity before applying initial OAuth role
      const [opps, saved, interests, conns, msgs, subs, payments] = await Promise.all([
        adminClient.from('opportunities').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
        adminClient.from('saved_opportunities').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        adminClient
          .from('interest_requests')
          .select('id', { count: 'exact', head: true })
          .or(`investor_id.eq.${userId},owner_id.eq.${userId}`),
        adminClient
          .from('connections')
          .select('id', { count: 'exact', head: true })
          .or(`investor_id.eq.${userId},owner_id.eq.${userId}`),
        adminClient.from('messages').select('id', { count: 'exact', head: true }).eq('sender_id', userId),
        adminClient.from('subscriptions').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        adminClient.from('payment_records').select('id', { count: 'exact', head: true }).eq('user_id', userId),
      ]);

      const hasActivity = [opps, saved, interests, conns, msgs, subs, payments].some(
        (r) => (r.count ?? 0) > 0
      );
      if (hasActivity) {
        return res.json({
          role: currentRole,
          applied: false,
          onboardingApplied: false,
          alreadyFinalized: true,
        });
      }

      // Update profile & owner_profiles for Opportunity Owner; lock app_metadata so it is single-use
      if (targetRole === 'owner') {
        const { error: updateErr } = await adminClient
          .from('profiles')
          .update({ role: 'owner' })
          .eq('id', userId);
        if (updateErr) {
          return res.status(500).json({ error: 'Unable to finalize account role.' });
        }

        await adminClient.from('investor_profiles').delete().eq('user_id', userId);
        await adminClient
          .from('owner_profiles')
          .upsert({ user_id: userId }, { onConflict: 'user_id' });
      }

      // Mark onboarding finalized in server-controlled app_metadata (client cannot modify app_metadata)
      await adminClient.auth.admin.updateUserById(userId, {
        app_metadata: {
          ...appMeta,
          onboarding_role_finalized: true,
          onboarding_role: targetRole,
        },
      });

      return res.json({
        role: targetRole,
        applied: true,
        onboardingApplied: true,
        alreadyFinalized: false,
      });
    }
  );

  // Protected runtime environment readiness check (names & booleans ONLY — ZERO secret values).
  // Accessible only via direct non-proxied localhost in dev OR by an authenticated active admin.
  app.get(
    '/api/system/env-readiness',
    (req: AuthenticatedRequest, res, next) => {
      const remoteAddr = req.socket?.remoteAddress || '';
      const isDirectLoopbackDev =
        process.env.NODE_ENV !== 'production' &&
        !process.env.VERCEL &&
        !req.headers['x-forwarded-for'] &&
        (remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1');

      if (isDirectLoopbackDev) {
        return next();
      }
      return requireAuth(req, res, () =>
        requireActiveAccount(req, res, () => requireRole('admin')(req, res, next))
      );
    },
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const diagnostics = getDetailedEnvDiagnostics();
      const adminClient = getSupabaseAdminClient();
      const userClient = createUserSupabaseClient('verification.placeholder.jwt');
      const openAiClient = getOpenAIClient();
      const paystackStatus = getPaystackStatus();
      const paystackResolved = resolvePaystackSecretKey();

      res.json({
        ...diagnostics,
        sdkInitialization: {
          supabasePublicConfigReady: getPublicSupabaseConfig().isConfigured,
          supabaseUserClientInitialized: Boolean(userClient),
          supabaseAdminClientInitialized: Boolean(adminClient),
          openAiClientInitialized: Boolean(openAiClient),
          openAiResolvedModel: resolveOpenAIModel(),
          paystackStatus,
          paystackTestKeyAccepted: 'key' in paystackResolved,
          paystackErrorStatus: 'error' in paystackResolved ? paystackResolved.status : null,
        },
        failSafeChecks: {
          insecureSupabaseUrlRejected: !isValidSupabaseUrl('http://insecure.example.com'),
          livePaystackKeyBlockedInTestMode: 'error' in resolvePaystackSecretKey('sk_live_dummy_check', 'test'),
          placeholderSecretRejected: !isConfiguredEnvValue('MY_OPENAI_API_KEY'),
          emptyPaystackKeyRejected: 'error' in resolvePaystackSecretKey('', 'test'),
        },
      });
    }
  );

  // --------------------------------------------------------------------------
  // OPPORTUNITY SUBMISSION ENDPOINT (Immediate Published Visibility, Pending Admin Verification)
  // --------------------------------------------------------------------------
  const opportunityCreateRateLimiter = createRateLimiter({
    windowMs: 15 * 60_000,
    maxRequests: 15,
    keyPrefix: 'opp-create',
    errorMessage: (retryAfterSec) =>
      `Too many opportunity submissions. Please wait ${retryAfterSec} seconds before submitting another listing.`,
  });

  const createOpportunitySchema = z.object({
    title: z.string().trim().min(3, 'Opportunity title must be at least 3 characters.').max(180),
    category: z.enum(['Business', 'Ideas', 'Talent']),
    sector: z.string().trim().min(2, 'Sector must be at least 2 characters.').max(100),
    location: z.string().trim().min(2, 'Location must be at least 2 characters.').max(140),
    stage: z.string().trim().min(2, 'Stage is required.').max(80),
    ownerPrivacyMode: z.enum(['protected', 'public']).default('protected'),
    shortDescription: z
      .string()
      .trim()
      .min(10, 'One-line summary must be at least 10 characters.')
      .max(600),
    fullDescription: z.string().trim().min(10, 'Detailed overview must be at least 10 characters.').max(10_000),
    background: z.string().trim().max(5_000).optional(),
    goalsAndRequirements: z.string().trim().max(5_000).optional(),
    fundingTarget: z.string().trim().max(160).optional(),
    coverImagePath: z.string().trim().max(500).nullable().optional(),
    imageAlt: z.string().trim().max(240).optional(),
    metrics: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(80),
          value: z.string().trim().min(1).max(120),
        })
      )
      .max(12)
      .default([]),
    milestones: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(120).optional(),
            phase: z.string().trim().min(1).max(120).optional(),
            status: z.enum(['Completed', 'In Progress', 'Upcoming']),
            date: z.string().trim().min(1).max(60),
          })
          .refine((m) => Boolean(m.title || m.phase), {
            message: 'Each milestone must include a title.',
          })
          .transform((m) => ({
            title: (m.title ?? m.phase ?? '').trim(),
            status: m.status,
            date: m.date,
          }))
      )
      .max(12)
      .default([]),
  });

  async function loadUserSubscriptionAndReports(
    client: NonNullable<AuthenticatedRequest['userSupabase']>,
    userId: string,
    role: NonNullable<AuthenticatedRequest['authUser']>['role']
  ): Promise<{
    effective: EffectiveSubscriptionState;
    rawSubscriptionRow: RawSubscriptionRow | null;
    unlockedReportOpportunityIds: string[];
  }> {
    const [{ data: subRow }, { data: paymentRows }] = await Promise.all([
      client
        .from('subscriptions')
        .select(
          'id, plan_code, status, provider, provider_subscription_code, current_period_start, current_period_end, cancel_at_period_end, canceled_at'
        )
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      client
        .from('payment_records')
        .select('purpose, opportunity_id, status, metadata, paid_at, created_at')
        .eq('user_id', userId)
        .eq('status', 'succeeded')
        .order('created_at', { ascending: false }),
    ]);

    const succeededPayments = paymentRows ?? [];
    const latestSubPayment = succeededPayments.find((p) => p.purpose === 'subscription');
    const latestMeta =
      latestSubPayment?.metadata && typeof latestSubPayment.metadata === 'object'
        ? (latestSubPayment.metadata as Record<string, unknown>)
        : null;
    const latestPaymentItemId =
      typeof latestMeta?.item_id === 'string' ? latestMeta.item_id : null;

    // Purchased Premium Opportunity Reports stay unlocked permanently for the buyer
    // independent of monthly subscription expiration.
    const unlockedReportOpportunityIds = Array.from(
      new Set(
        succeededPayments
          .filter((p) => p.purpose === 'premium_report' && typeof p.opportunity_id === 'string')
          .map((p) => p.opportunity_id as string)
      )
    );

    const rawSubscriptionRow = (subRow as RawSubscriptionRow | null) ?? null;
    const effective = resolveEffectiveSubscription({
      subscriptionRow: rawSubscriptionRow,
      latestPaymentItemId,
      userRole: role,
    });

    return { effective, rawSubscriptionRow, unlockedReportOpportunityIds };
  }

  app.post(
    '/api/opportunities',
    requireAuth,
    requireActiveAccount,
    requireRole('owner', 'admin'),
    opportunityCreateRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');

      const parsed = createOpportunitySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Please check your opportunity details and try again.',
        });
      }

      const adminClient = resolveAdminClient();
      if (!adminClient) {
        return res.status(503).json({
          error: 'Database submission service is not configured on the server.',
        });
      }

      // Enforce Opportunity Owner publishing limits on the backend (Admin exempt).
      // Counts active/in-progress listings only (excludes archived and rejected).
      if (req.authUser!.role !== 'admin') {
        const [{ effective }, { count: activeCount, error: countError }] = await Promise.all([
          loadUserSubscriptionAndReports(adminClient, req.authUser!.id, req.authUser!.role),
          adminClient
            .from('opportunities')
            .select('id', { count: 'exact', head: true })
            .eq('owner_id', req.authUser!.id)
            .in('status', ['published', 'pending_review', 'needs_info', 'draft']),
        ]);

        if (countError) {
          return res.status(500).json({
            error: 'Unable to verify your Opportunity Owner publishing quota right now.',
          });
        }

        const used = activeCount ?? 0;
        const limit = effective.limits.maxPublishedOpportunities;

        if (limit <= 0) {
          return res.status(403).json({
            error:
              'An active Opportunity Owner subscription (Owner Starter, Growth, or Enterprise) is required to publish opportunities. Open Billing & Plan or Pricing to subscribe.',
            code: 'SUBSCRIPTION_REQUIRED',
            limit: 0,
            used,
            upgradeUrl: '/pricing?tab=owner',
          });
        }

        if (used >= limit) {
          return res.status(403).json({
            error: `Your ${effective.planLabel} plan allows up to ${limit} active published ${
              limit === 1 ? 'opportunity' : 'opportunities'
            }. Upgrade your Opportunity Owner plan to publish additional listings.`,
            code: 'PLAN_LIMIT_REACHED',
            limit,
            used,
            upgradeUrl: '/pricing?tab=owner',
          });
        }
      }

      const input = parsed.data;
      const nowIso = new Date().toISOString();

      // Server enforces ownership & governance fields:
      // - owner_id is always bound to the verified JWT caller
      // - status is 'published' so investors can discover the listing immediately
      // - verification_state remains 'pending' until an admin explicitly verifies it
      const { data, error } = await adminClient
        .from('opportunities')
        .insert({
          owner_id: req.authUser!.id,
          title: input.title,
          category: input.category,
          sector: input.sector,
          location: input.location,
          stage: input.stage,
          status: 'published',
          verification_state: 'pending',
          owner_privacy_mode: input.ownerPrivacyMode,
          is_sample_data: false,
          short_description: input.shortDescription,
          full_description: input.fullDescription,
          background: input.background ?? null,
          goals_and_requirements: input.goalsAndRequirements ?? null,
          funding_target_label: input.fundingTarget ?? null,
          cover_image_path: input.coverImagePath ?? null,
          cover_image_alt: input.imageAlt ?? input.title,
          key_metrics: input.metrics,
          milestones: input.milestones,
          published_at: nowIso,
          reviewed_by: null,
          reviewed_at: null,
        })
        .select('id, created_at, published_at')
        .single();

      if (error || !data) {
        return res.status(500).json({
          error: error?.message || 'Unable to publish opportunity right now.',
        });
      }

      return res.status(201).json({
        id: data.id,
        ownerId: req.authUser!.id,
        status: 'published',
        verificationState: 'pending',
        createdAt: data.created_at,
        publishedAt: data.published_at,
      });
    }
  );

  // --------------------------------------------------------------------------
  // INVESTOR PLAN-ENFORCED WORKSPACE ENDPOINTS (Saved Watchlist & Express Interest)
  // --------------------------------------------------------------------------
  app.post(
    '/api/investor/saved-opportunities',
    requireAuth,
    requireActiveAccount,
    async (req: AuthenticatedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const { opportunityId } = (req.body ?? {}) as { opportunityId?: string };
      if (!opportunityId || !UUID_PATTERN.test(opportunityId)) {
        return res.status(400).json({ error: 'A valid opportunity identifier is required.' });
      }

      const { data: existing } = await req.userSupabase!
        .from('saved_opportunities')
        .select('opportunity_id')
        .eq('user_id', req.authUser!.id)
        .eq('opportunity_id', opportunityId)
        .maybeSingle();

      if (existing) {
        return res.json({ saved: true, opportunityId });
      }

      const [{ effective }, { count: savedCount, error: countErr }] = await Promise.all([
        loadUserSubscriptionAndReports(req.userSupabase!, req.authUser!.id, req.authUser!.role),
        req.userSupabase!
          .from('saved_opportunities')
          .select('opportunity_id', { count: 'exact', head: true })
          .eq('user_id', req.authUser!.id),
      ]);

      if (countErr) {
        return res.status(500).json({ error: 'Unable to check your saved opportunities quota.' });
      }

      const used = savedCount ?? 0;
      const limit = effective.limits.maxSavedOpportunities;
      if (used >= limit) {
        return res.status(403).json({
          error: `Your ${effective.planLabel} plan allows up to ${limit} saved opportunities. Upgrade your subscription in Pricing or Billing & Plan to save more.`,
          code: 'PLAN_LIMIT_REACHED',
          limit,
          used,
          upgradeUrl: '/pricing?tab=investor',
        });
      }

      // Verify target opportunity exists and is visible/published under caller RLS BEFORE
      // inserting via service_role so callers cannot save or probe private/draft opportunity UUIDs.
      const { data: targetOpportunity, error: oppLookupErr } = await req.userSupabase!
        .from('opportunities')
        .select('id, status')
        .eq('id', opportunityId)
        .maybeSingle();

      if (oppLookupErr) {
        return res.status(500).json({ error: 'Unable to verify the target opportunity.' });
      }
      if (!targetOpportunity || targetOpportunity.status !== 'published') {
        return res.status(404).json({ error: 'Opportunity not found or not available to save.' });
      }

      // Use the service-role client after verifying JWT identity, active account, target visibility,
      // and saved-listing quota so a future approved DB migration revoking direct INSERT stays seamless.
      const writeClient = resolveAdminClient() ?? req.userSupabase!;
      const { error: insertErr } = await writeClient.from('saved_opportunities').insert({
        user_id: req.authUser!.id,
        opportunity_id: opportunityId,
      });

      if (insertErr) {
        return res.status(500).json({ error: 'Unable to save this opportunity right now.' });
      }

      return res.status(201).json({ saved: true, opportunityId, used: used + 1, limit });
    }
  );

  app.delete(
    '/api/investor/saved-opportunities/:opportunityId',
    requireAuth,
    requireActiveAccount,
    async (req: AuthenticatedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const { opportunityId } = req.params;
      if (!opportunityId || !UUID_PATTERN.test(opportunityId)) {
        return res.status(400).json({ error: 'A valid opportunity identifier is required.' });
      }

      const { error } = await req.userSupabase!
        .from('saved_opportunities')
        .delete()
        .eq('user_id', req.authUser!.id)
        .eq('opportunity_id', opportunityId);

      if (error) {
        return res.status(500).json({ error: 'Unable to remove this saved opportunity.' });
      }

      return res.json({ saved: false, opportunityId });
    }
  );

  const expressInterestBodySchema = z.object({
    opportunityId: z.string().regex(UUID_PATTERN, 'A valid opportunity identifier is required.'),
    ticketSize: z.string().trim().min(1, 'Indicative commitment is required.').max(120),
    message: z
      .string()
      .trim()
      .min(10, 'Introduction note must be at least 10 characters.')
      .max(3000),
  });

  app.post(
    '/api/investor/interest-requests',
    requireAuth,
    requireActiveAccount,
    requireRole('investor', 'admin'),
    async (req: AuthenticatedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const parsed = expressInterestBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Please check your interest request details.',
        });
      }

      if (req.authUser!.role !== 'admin') {
        const { effective } = await loadUserSubscriptionAndReports(
          req.userSupabase!,
          req.authUser!.id,
          req.authUser!.role
        );
        if (!effective.limits.canExpressInterest) {
          return res.status(403).json({
            error:
              'An active Investor Premium (₦25,000/month) or Investor Enterprise (₦100,000/month) subscription is required to submit Express Interest requests.',
            code: 'SUBSCRIPTION_REQUIRED',
            upgradeUrl: '/pricing?tab=investor',
          });
        }
      }

      const { opportunityId, ticketSize, message } = parsed.data;
      const { data: targetOpportunity, error: oppLookupError } = await req.userSupabase!
        .from('opportunities')
        .select('id, owner_id, status')
        .eq('id', opportunityId)
        .maybeSingle();

      if (oppLookupError) {
        return res.status(500).json({ error: 'Unable to verify the target opportunity.' });
      }
      if (!targetOpportunity || targetOpportunity.status !== 'published') {
        return res.status(404).json({ error: 'Target opportunity not found or no longer available.' });
      }
      if (targetOpportunity.owner_id === req.authUser!.id) {
        return res.status(400).json({ error: 'You cannot express interest in your own opportunity.' });
      }

      // Use the service-role client after verifying JWT identity, role, paid subscription, and
      // target opportunity visibility so a future DB migration revoking direct INSERT stays seamless.
      const writeClient = resolveAdminClient() ?? req.userSupabase!;
      const { data, error } = await writeClient
        .from('interest_requests')
        .insert({
          opportunity_id: opportunityId,
          investor_id: req.authUser!.id,
          owner_id: targetOpportunity.owner_id,
          indicative_ticket_range: ticketSize,
          intro_message: message,
          status: 'pending',
        })
        .select('id, opportunity_id, status, created_at')
        .single();

      if (error || !data) {
        return res.status(500).json({
          error: error?.message || 'Unable to submit your interest request right now.',
        });
      }

      return res.status(201).json({
        id: data.id,
        opportunityId: data.opportunity_id,
        status: data.status,
        createdAt: data.created_at,
      });
    }
  );

  // --------------------------------------------------------------------------
  // PAYSTACK PAYMENT ENDPOINTS (Test Mode Enforced; Server-Side Verification)
  // --------------------------------------------------------------------------
  app.get('/api/payments/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPaystackStatus());
  });

  app.get('/api/payments/catalog', (_req, res) => {
    res.json({
      provider: 'paystack',
      mode: getPaystackMode(),
      items: Object.values(PAYSTACK_CATALOG),
    });
  });

  app.get('/api/payments/subscription', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const { effective, unlockedReportOpportunityIds } = await loadUserSubscriptionAndReports(
        req.userSupabase!,
        req.authUser!.id,
        req.authUser!.role
      );

      return res.json({
        subscription: effective.subscription,
        entitlements: {
          planId: effective.planId,
          planLabel: effective.planLabel,
          isActiveSubscription: effective.isActive,
          isExpired: effective.isExpired,
          limits: effective.limits,
          unlockedReportOpportunityIds,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Unable to load subscription status.' });
    }
  });

  // --------------------------------------------------------------------------
  // SERVER-ENFORCED PREMIUM OPPORTUNITY REPORT ACCESS ENDPOINT
  // Unpaid users are denied (403); buyers retain permanent access even after subscription expiry.
  // --------------------------------------------------------------------------
  app.get(
    '/api/opportunities/:opportunityId/premium-report',
    requireAuth,
    requireActiveAccount,
    async (req: AuthenticatedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const { opportunityId } = req.params;
      if (!opportunityId || !UUID_PATTERN.test(opportunityId)) {
        return res.status(400).json({ error: 'A valid opportunity identifier is required.' });
      }

      const isAdmin = req.authUser!.role === 'admin';
      const { unlockedReportOpportunityIds } = await loadUserSubscriptionAndReports(
        req.userSupabase!,
        req.authUser!.id,
        req.authUser!.role
      );

      if (!isAdmin && !unlockedReportOpportunityIds.includes(opportunityId)) {
        return res.status(403).json({
          error:
            'Premium Opportunity Report access requires a verified ₦15,000 one-time purchase for this specific opportunity.',
          code: 'PREMIUM_REPORT_LOCKED',
          priceMinor: PAYSTACK_CATALOG.premium_report.amountMinor,
          currency: PAYSTACK_CATALOG.premium_report.currency,
        });
      }

      // Read premium analysis fields via the service-role client AFTER explicit payment/admin
      // authorization above, preparing for a future DB migration that revokes column-level SELECT
      // on investment_thesis and risk_considerations from direct authenticated PostgREST callers.
      const reportReadClient = resolveAdminClient() ?? req.userSupabase!;
      const [{ data: opp, error: oppErr }, { data: analysis }, { data: receipt }] = await Promise.all([
        req.userSupabase!
          .from('opportunities')
          .select(
            'id, title, category, sector, location, stage, short_description, full_description, background, goals_and_requirements, funding_target_label, key_metrics, milestones'
          )
          .eq('id', opportunityId)
          .maybeSingle(),
        reportReadClient
          .from('opportunity_ai_analyses')
          .select(
            'summary, suggested_category, missing_information, review_questions, investment_thesis, risk_considerations, created_at'
          )
          .eq('opportunity_id', opportunityId)
          .eq('is_latest', true)
          .maybeSingle(),
        req.userSupabase!
          .from('payment_records')
          .select('provider_reference, paid_at, amount_minor, currency')
          .eq('user_id', req.authUser!.id)
          .eq('opportunity_id', opportunityId)
          .eq('purpose', 'premium_report')
          .eq('status', 'succeeded')
          .order('paid_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (oppErr || !opp) {
        return res.status(404).json({ error: 'Opportunity not found or inaccessible.' });
      }

      return res.json({
        opportunityId: opp.id,
        title: opp.title,
        unlocked: true,
        permanentAccess: true,
        paymentReference: receipt?.provider_reference ?? null,
        unlockedAt: receipt?.paid_at ?? null,
        executiveSummary:
          analysis?.summary ||
          `Structured due-diligence summary for ${opp.title} (${opp.sector}, ${opp.stage}).`,
        investmentThesis:
          analysis?.investment_thesis ||
          `${opp.title} targets ${opp.funding_target_label || 'growth capital'} in ${opp.sector} (${opp.location}) at the ${opp.stage} stage.`,
        riskConsiderations: Array.isArray(analysis?.risk_considerations)
          ? analysis.risk_considerations
          : [
              'Verify independent financial statements, unit economics, and regulatory clearances during direct owner diligence.',
            ],
        missingInformation: Array.isArray(analysis?.missing_information)
          ? analysis.missing_information
          : ['Audited financial statements', 'Capital deployment milestones'],
        reviewQuestions: Array.isArray(analysis?.review_questions)
          ? analysis.review_questions
          : ['What are the key revenue and execution milestones over the next 12 months?'],
        keyMetrics: Array.isArray(opp.key_metrics) ? opp.key_metrics : [],
        milestones: Array.isArray(opp.milestones) ? opp.milestones : [],
        analysisDate: analysis?.created_at ?? null,
        disclaimer:
          'This Premium Opportunity Report provides structured informational evaluation only and does not constitute financial, legal, or investment advice.',
      });
    }
  );

  app.post(
    '/api/payments/subscription/cancel',
    requireAuth,
    requireActiveAccount,
    async (req: AuthenticatedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const adminClient = resolveAdminClient();
      if (!adminClient) {
        return res.status(503).json({
          error: 'Subscription management service is not configured on the server.',
        });
      }

      const { effective, rawSubscriptionRow: latestSub } = await loadUserSubscriptionAndReports(
        adminClient,
        req.authUser!.id,
        req.authUser!.role
      );

      if (!latestSub || !effective.isActive) {
        return res.status(404).json({
          error: 'No active subscription was found to cancel on your account.',
        });
      }

      if (latestSub.cancel_at_period_end) {
        return res.json({
          cancelled: true,
          cancelAtPeriodEnd: true,
          currentPeriodEnd: latestSub.current_period_end,
          message:
            'Cancellation is already scheduled for the end of your current 30-day billing period. Your paid features remain active until then.',
        });
      }

      const nowIso = new Date().toISOString();
      const { error: updateErr } = await adminClient
        .from('subscriptions')
        .update({
          cancel_at_period_end: true,
          canceled_at: nowIso,
        })
        .eq('id', latestSub.id)
        .eq('user_id', req.authUser!.id);

      if (updateErr) {
        return res.status(500).json({ error: 'Unable to schedule subscription cancellation right now.' });
      }

      return res.json({
        cancelled: true,
        cancelAtPeriodEnd: true,
        currentPeriodEnd: latestSub.current_period_end,
        message:
          'Cancellation scheduled for the end of your current 30-day billing period. Your paid features remain active until then, and no automatic renewal will occur.',
      });
    }
  );

  app.get('/api/payments/history', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { data, error } = await req.userSupabase!
      .from('payment_records')
      .select(
        'id, provider, purpose, provider_reference, amount_minor, currency, status, opportunity_id, metadata, paid_at, created_at'
      )
      .eq('user_id', req.authUser!.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Unable to load billing history.' });
    }

    return res.json({
      records: (data ?? []).map((row) => {
        const meta =
          row.metadata && typeof row.metadata === 'object'
            ? (row.metadata as Record<string, unknown>)
            : null;
        const rawItemId =
          typeof meta?.item_id === 'string' && meta.item_id in PAYSTACK_CATALOG
            ? (meta.item_id as PaystackCatalogItemId)
            : null;
        const catalogLabel = rawItemId ? PAYSTACK_CATALOG[rawItemId].label : undefined;

        return {
          id: row.id,
          provider: row.provider,
          purpose: row.purpose,
          itemId: rawItemId,
          itemLabel:
            catalogLabel ??
            (row.purpose === 'premium_report'
              ? 'Premium Opportunity Report'
              : 'OpportunityScout Subscription'),
          providerReference: row.provider_reference,
          amountMinor: row.amount_minor,
          currency: row.currency,
          status: row.status,
          opportunityId: row.opportunity_id,
          paidAt: row.paid_at,
          createdAt: row.created_at,
        };
      }),
    });
  });

  app.post('/api/payments/paystack/initialize', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { itemId, opportunityId } = (req.body ?? {}) as {
      itemId?: string;
      opportunityId?: string;
    };

    if (!itemId || !(itemId in PAYSTACK_CATALOG)) {
      return res.status(400).json({ error: 'Select a valid Paystack subscription tier or premium report.' });
    }

    const typedItemId = itemId as PaystackCatalogItemId;

    // Server-side role matching & Premium Opportunity Report active-subscription eligibility gate
    const { effective, unlockedReportOpportunityIds } = await loadUserSubscriptionAndReports(
      req.userSupabase!,
      req.authUser!.id,
      req.authUser!.role
    );
    const eligibility = checkCatalogItemEligibility({
      role: req.authUser!.role,
      itemId: typedItemId,
      effectiveSubscription: effective,
    });
    if (!eligibility.ok) {
      return res.status(eligibility.status).json({
        error: eligibility.error,
        code: eligibility.code,
      });
    }

    if (typedItemId === 'premium_report') {
      if (!opportunityId || !UUID_PATTERN.test(opportunityId)) {
        return res.status(400).json({ error: 'A valid opportunity identifier is required for a premium report.' });
      }
      if (unlockedReportOpportunityIds.includes(opportunityId)) {
        return res.status(409).json({
          error:
            'You have already unlocked the Premium Opportunity Report for this listing. Open the opportunity page to view it anytime.',
          code: 'REPORT_ALREADY_UNLOCKED',
        });
      }
      const { data: opp, error: oppErr } = await req.userSupabase!
        .from('opportunities')
        .select('id')
        .eq('id', opportunityId)
        .single();
      if (oppErr || !opp) {
        return res.status(404).json({ error: 'Opportunity not found or inaccessible.' });
      }
    } else if (opportunityId && !UUID_PATTERN.test(opportunityId)) {
      return res.status(400).json({ error: 'Invalid opportunity identifier.' });
    }

    const appUrl = resolveCanonicalAppUrl();
    const result = await initializePaystackTransaction({
      userId: req.authUser!.id,
      email: req.authUser!.email,
      itemId: typedItemId,
      opportunityId: opportunityId ?? null,
      callbackUrl: `${appUrl}/pricing`,
      adminSupabase: resolveAdminClient(),
    });

    if ('error' in result) {
      return res.status(result.status).json({ error: result.error });
    }

    return res.json(result);
  });

  app.post('/api/payments/paystack/verify', requireAuth, requireActiveAccount, async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const { reference } = (req.body ?? {}) as { reference?: string };
    if (!reference || !isValidPaystackReference(reference)) {
      return res.status(400).json({
        error: 'Valid Paystack transaction reference is required.',
        paymentStatus: 'invalid',
      });
    }

    const verifyResult = await fetchVerifiedPaystackTransaction(reference);
    if ('error' in verifyResult) {
      return res.status(verifyResult.status).json({
        error: verifyResult.error,
        paymentStatus: verifyResult.paymentStatus,
      });
    }

    const reconciled = await reconcileVerifiedPaystackTransaction({
      transaction: verifyResult.transaction,
      expectedUserId: req.authUser!.id,
      expectedUserRole: req.authUser!.role,
      mode: verifyResult.mode,
      adminSupabase: resolveAdminClient(),
    });

    if ('error' in reconciled) {
      return res.status(reconciled.status).json({
        error: reconciled.error,
        paymentStatus: reconciled.paymentStatus,
      });
    }

    return res.json(reconciled);
  });

  // Paystack webhook handler — HMAC-SHA512 raw-body signature verification with idempotent reconciliation.
  // Intentionally gated by PAYSTACK_WEBHOOK_ENABLED="true" until enabled for staging validation.
  app.post('/api/payments/paystack/webhook', async (req, res) => {
    if (!isPaystackWebhookEnabled()) {
      return res.status(503).json({
        error: 'Paystack webhook processing is currently disabled (development Test Mode).',
      });
    }

    const webhookSecretResult = resolvePaystackWebhookSecret();
    if ('error' in webhookSecretResult) {
      return res.status(webhookSecretResult.status).json({ error: webhookSecretResult.error });
    }

    const rawBody = (req as express.Request & { rawBody?: Buffer }).rawBody;
    const signature = req.headers['x-paystack-signature'];
    const sigValue = Array.isArray(signature) ? signature[0] : signature;

    if (!rawBody || !verifyPaystackWebhookSignature(rawBody, sigValue, webhookSecretResult.secret)) {
      return res.status(401).json({ error: 'Invalid Paystack webhook signature.' });
    }

    const event = (req.body ?? {}) as {
      event?: string;
      data?: PaystackVerifiedTransaction & { id?: number | string };
    };

    if (
      (event.event === 'charge.success' || event.event === 'charge.failed') &&
      event.data?.reference &&
      isValidPaystackReference(event.data.reference) &&
      event.data.metadata?.user_id &&
      UUID_PATTERN.test(event.data.metadata.user_id)
    ) {
      const adminClient = resolveAdminClient();
      let expectedUserRole: NonNullable<AuthenticatedRequest['authUser']>['role'] | undefined;
      if (adminClient) {
        const { data: userProfile } = await adminClient
          .from('profiles')
          .select('role')
          .eq('id', event.data.metadata.user_id)
          .maybeSingle();
        if (userProfile?.role) {
          expectedUserRole = userProfile.role as NonNullable<AuthenticatedRequest['authUser']>['role'];
        }
      }

      const normalizedTx: PaystackVerifiedTransaction = {
        ...event.data,
        status: event.event === 'charge.failed' ? 'failed' : event.data.status,
      };
      const reconciled = await reconcileVerifiedPaystackTransaction({
        transaction: normalizedTx,
        expectedUserId: event.data.metadata.user_id,
        expectedUserRole,
        mode: webhookSecretResult.mode,
        webhookEventId: event.data.id ? `paystack_${event.data.id}` : `paystack_ref_${event.data.reference}`,
        adminSupabase: adminClient,
      });

      if ('error' in reconciled) {
        // Propagate the actual HTTP status (e.g., 503 on transient DB activation failures so
        // Paystack automatically retries the webhook without losing the payment).
        return res.status(reconciled.status).json({ error: reconciled.error });
      }
    }

    return res.json({ received: true });
  });

  // Authenticated profile verification endpoint powered by Supabase JWT + RLS
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  // Private document download endpoint (verifies RLS authorization before issuing 60s signed URL)
  app.get('/api/documents/:documentId/signed-url', requireAuth, async (req: AuthenticatedRequest, res) => {
    const result = await issueAuthorizedDocumentSignedUrl(req, req.params.documentId, 60);
    if ('error' in result) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json(result);
  });

  // Private message attachment download endpoint (verifies connection participation via RLS before signing)
  app.get('/api/attachments/:attachmentId/signed-url', requireAuth, async (req: AuthenticatedRequest, res) => {
    const result = await issueAuthorizedMessageAttachmentSignedUrl(req, req.params.attachmentId, 60);
    if ('error' in result) {
      return res.status(result.status).json({ error: result.error });
    }
    return res.json(result);
  });

  // --------------------------------------------------------------------------
  // OPENAI DECISION-SUPPORT ENDPOINTS (Authenticated, Authorized, Rate-Limited)
  // --------------------------------------------------------------------------
  app.post(
    '/api/opportunities/:opportunityId/analyze',
    requireAuth,
    requireActiveAccount,
    aiRateLimiter,
    requireRole('owner', 'admin'),
    async (req: AuthenticatedRequest, res) => {
      const opportunityId = req.params.opportunityId;
      if (!UUID_PATTERN.test(opportunityId)) {
        return res.status(400).json({ error: 'Invalid opportunity identifier.' });
      }

      const openai = getOpenAIClient();
      if (!openai) {
        return res.status(503).json({
          error: 'AI analysis service is temporarily unavailable. Server configuration is incomplete.',
        });
      }

      // Verify caller access under RLS and enforce owner-or-admin authorization
      const { data: opp, error: oppErr } = await req.userSupabase!
        .from('opportunities')
        .select('id, owner_id, owner_privacy_mode, title, category, sector, location, stage, short_description, full_description, funding_target_label, key_metrics')
        .eq('id', opportunityId)
        .single();

      if (oppErr || !opp) {
        return res.status(404).json({ error: 'Opportunity not found or access denied.' });
      }

      if (req.authUser!.role !== 'admin' && opp.owner_id !== req.authUser!.id) {
        return res.status(403).json({
          error: 'Forbidden: only the opportunity owner or an administrator may run persisted AI analysis.',
        });
      }

      try {
        const analysis = await runOpenAIOpportunityAnalysis(openai, {
          title: opp.title,
          category: opp.category,
          sector: opp.sector,
          location: opp.location,
          stage: opp.stage,
          ownerPrivacyMode: opp.owner_privacy_mode,
          shortDescription: opp.short_description,
          fullDescription: opp.full_description,
          fundingTarget: opp.funding_target_label ?? undefined,
          metrics: opp.key_metrics,
        });

        const stored = await persistOpportunityAnalysis({
          adminSupabase: getSupabaseAdminClient(),
          opportunityId: opp.id,
          requestedByUserId: req.authUser!.id,
          analysis,
        });

        return res.json({
          summary: analysis.summary,
          suggestedCategory: analysis.suggestedCategory,
          missingInformation: analysis.missingInformation,
          reviewQuestions: analysis.reviewQuestions,
          investmentThesis: analysis.investmentThesis,
          riskConsiderations: analysis.riskConsiderations,
          analysisDate: analysis.analysisDate,
          disclaimer: analysis.disclaimer,
          persisted: stored.persisted,
          versionNumber: stored.versionNumber,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to analyze opportunity via OpenAI.';
        console.error('OpenAI opportunity analysis error:', message);
        return res.status(500).json({ error: 'Unable to complete AI opportunity analysis.' });
      }
    }
  );

  app.post(
    '/api/analyze-opportunity',
    requireAuth,
    requireActiveAccount,
    aiRateLimiter,
    requireRole('owner', 'admin'),
    async (req: AuthenticatedRequest, res) => {
      const openai = getOpenAIClient();
      if (!openai) {
        return res.status(503).json({
          error: 'AI analysis service is temporarily unavailable. Server configuration is incomplete.',
        });
      }

      const {
        opportunityId,
        title,
        category,
        sector,
        location,
        stage,
        shortDescription,
        fullDescription,
        ownerName,
        ownerPrivacyMode,
        fundingTarget,
        metrics,
      } = req.body ?? {};

      // If linked to a persisted opportunity UUID, verify ownership/admin and persist versioned output
      if (opportunityId !== undefined && opportunityId !== null && opportunityId !== '') {
        if (typeof opportunityId !== 'string' || !UUID_PATTERN.test(opportunityId)) {
          return res.status(400).json({ error: 'Invalid opportunity identifier.' });
        }

        const { data: opp, error: oppErr } = await req.userSupabase!
          .from('opportunities')
          .select('id, owner_id, owner_privacy_mode, title, category, sector, location, stage, short_description, full_description, funding_target_label, key_metrics')
          .eq('id', opportunityId)
          .single();

        if (oppErr || !opp) {
          return res.status(404).json({ error: 'Opportunity not found or access denied.' });
        }

        if (req.authUser!.role !== 'admin' && opp.owner_id !== req.authUser!.id) {
          return res.status(403).json({
            error: 'Forbidden: only the opportunity owner or an administrator may analyze this opportunity.',
          });
        }

        try {
          const analysis = await runOpenAIOpportunityAnalysis(openai, {
            title: opp.title,
            category: opp.category,
            sector: opp.sector,
            location: opp.location,
            stage: opp.stage,
            ownerPrivacyMode: opp.owner_privacy_mode,
            shortDescription: opp.short_description,
            fullDescription: opp.full_description,
            fundingTarget: opp.funding_target_label ?? undefined,
            metrics: opp.key_metrics,
          });

          const stored = await persistOpportunityAnalysis({
            adminSupabase: getSupabaseAdminClient(),
            opportunityId: opp.id,
            requestedByUserId: req.authUser!.id,
            analysis,
          });

          return res.json({
            summary: analysis.summary,
            suggestedCategory: analysis.suggestedCategory,
            missingInformation: analysis.missingInformation,
            reviewQuestions: analysis.reviewQuestions,
            investmentThesis: analysis.investmentThesis,
            riskConsiderations: analysis.riskConsiderations,
            analysisDate: analysis.analysisDate,
            disclaimer: analysis.disclaimer,
            persisted: stored.persisted,
            versionNumber: stored.versionNumber,
          });
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : 'Failed to analyze opportunity via OpenAI.';
          console.error('OpenAI analyze-opportunity (persisted) error:', message);
          return res.status(500).json({ error: 'Unable to complete AI opportunity analysis.' });
        }
      }

      if (typeof title !== 'string' || !title.trim() || typeof sector !== 'string' || !sector.trim()) {
        return res.status(400).json({ error: 'Opportunity title and sector are required for AI analysis.' });
      }

      try {
        const analysis = await runOpenAIOpportunityAnalysis(openai, {
          title,
          category,
          sector,
          location,
          stage,
          shortDescription,
          fullDescription,
          ownerName,
          ownerPrivacyMode,
          fundingTarget,
          metrics,
        });

        return res.json({
          summary: analysis.summary,
          suggestedCategory: analysis.suggestedCategory,
          missingInformation: analysis.missingInformation,
          reviewQuestions: analysis.reviewQuestions,
          investmentThesis: analysis.investmentThesis,
          riskConsiderations: analysis.riskConsiderations,
          analysisDate: analysis.analysisDate,
          disclaimer: analysis.disclaimer,
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to analyze opportunity via OpenAI.';
        console.error('OpenAI analyze-opportunity error:', message);
        return res.status(500).json({ error: 'Unable to complete AI opportunity analysis.' });
      }
    }
  );

  app.post(
    '/api/ai-recommendations',
    requireAuth,
    requireActiveAccount,
    aiRateLimiter,
    requireRole('investor', 'admin'),
    async (req: AuthenticatedRequest, res) => {
      const openai = getOpenAIClient();
      if (!openai) {
        return res.status(503).json({
          error: 'AI recommendation service is temporarily unavailable. Server configuration is incomplete.',
        });
      }

      const { focusSectors = [], preferredLocations = [], opportunities = [] } = req.body ?? {};
      if (!Array.isArray(opportunities)) {
        return res.status(400).json({ error: 'Opportunities list must be an array.' });
      }

      try {
        const result = await runOpenAIInvestorRecommendations(openai, {
          focusSectors: Array.isArray(focusSectors) ? focusSectors : [],
          preferredLocations: Array.isArray(preferredLocations) ? preferredLocations : [],
          opportunities,
        });
        return res.json(result);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to generate AI recommendations via OpenAI.';
        console.error('OpenAI ai-recommendations error:', message);
        return res.status(500).json({ error: 'Unable to generate AI recommendations.' });
      }
    }
  );

  // Explicit JSON 404 for unknown /api/* paths so API requests never fall back to index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Safe JSON error handler for malformed payloads or unexpected API exceptions
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        return next(err);
      }
      if (
        err instanceof SyntaxError &&
        typeof (err as { status?: number }).status === 'number' &&
        (err as { status?: number }).status === 400
      ) {
        return res.status(400).json({ error: 'Invalid JSON request payload.' });
      }
      console.error('Unhandled Express API error:', err instanceof Error ? err.message : 'Unknown error');
      return res.status(500).json({ error: 'Internal server error.' });
    }
  );

  return app;
}

export const apiApp = createApiApp();
