-- ============================================================================
-- OpportunityScout AI — Migration 0004 (Stage 2.3 Security Hardened):
--   1. Recreate public.opportunity_public_owner_summary WITH (security_barrier = true)
--      for safe anonymous & active-authenticated browsing without granting
--      EXECUTE on public.is_active_account() to anon or PUBLIC.
--   1b. Idempotently drop legacy combined public policies and enforce split
--       TO anon / TO authenticated policies on public.opportunities and
--       public.opportunity_ai_analyses.
--   2. Create public.onboarding_role_claims (with single-use consumed_at state)
--      and backfill all pre-existing investor & owner accounts BEFORE exposing
--      the onboarding flow.
--   3. Apply atomic, least-privilege SQL REVOKE / GRANT statements explicitly
--      targeting ONLY OpportunityScout AI's 17 application tables,
--      onboarding_role_claims, and 2 application views (zero schema-wide
--      REVOKE ALL ON ALL TABLES; SELECT-only on server-written AI/subscription/
--      payment tables; append-only admin_audit_logs; zero client grants on
--      onboarding_role_claims).
--   4. Harden prevent_profile_role_escalation() to require an unconsumed
--      single-use claim (consumed_at IS NULL) instead of a wall-clock window.
--   5. Harden complete_initial_account_type(TEXT) to permit ONLY genuinely new,
--      unfinalized OAuth accounts within a 30-minute onboarding window and zero
--      marketplace activity, rejecting email-registered accounts (including
--      those that later link Google), existing users, suspended/privileged
--      accounts, and repeat invocations, while cleaning up ONLY the untouched
--      auto-created empty investor_profiles row on investor -> owner conversion.
--
-- SAFETY GUARANTEES:
--   - Wrapped in explicit BEGIN; ... COMMIT; transaction (all-or-nothing).
--   - Strictly additive & idempotent (ZERO DROP TABLE / DROP TYPE / TRUNCATE).
--   - Does NOT disable RLS on any table.
--   - Does NOT modify migrations 0001, 0002, or 0003.
--   - Does NOT grant anon access to any private table or helper function.
--   - All functions enforce SET search_path = pg_catalog, public.
--   - Execute ONLY after human review & approval in Supabase SQL Editor.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. RECREATE public.opportunity_public_owner_summary WITH security_barrier
--    Fixes anonymous 42501 without granting public.is_active_account() to anon,
--    enforces security_barrier = true against predicate pushdown / leaky probes,
--    preserves published-only & active-owner filtering, protected-owner masking,
--    suspended-user blocking, and zero PII exposure (no email/phone/avatar).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.opportunity_public_owner_summary
WITH (security_barrier = true) AS
SELECT
  o.id AS opportunity_id,
  o.owner_privacy_mode,
  CASE
    WHEN o.owner_privacy_mode = 'protected' THEN 'Protected Opportunity Owner'
    ELSE COALESCE(op.company_name, p.organization, p.full_name)
  END AS display_name,
  COALESCE(o.location, p.location) AS location,
  CASE
    WHEN o.owner_privacy_mode = 'protected' THEN 'Owner identity and confidential documents unlock upon approved interest request.'
    ELSE p.bio
  END AS public_summary
FROM public.opportunities o
JOIN public.profiles p ON p.id = o.owner_id
LEFT JOIN public.owner_profiles op ON op.user_id = o.owner_id
WHERE o.status = 'published'
  AND p.account_status = 'active'
  AND (
    auth.uid() IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.profiles viewer
      WHERE viewer.id = auth.uid()
        AND viewer.account_status = 'active'
    )
  );

-- ----------------------------------------------------------------------------
-- 1b. IDEMPOTENT ANONYMOUS vs AUTHENTICATED RLS POLICY RECONCILIATION
--     Ensures that even if an earlier pre-split Migration 0002 was previously
--     executed in the target Supabase project, any legacy combined policy
--     referencing public.is_active_account() for anon is dropped and replaced
--     by strict split TO anon / TO authenticated policies.
--     - TO anon: published / latest-only checks with ZERO helper function calls.
--     - TO authenticated: enforces public.is_active_account() (blocks suspended).
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "opportunities_select_published_public" ON public.opportunities;
DROP POLICY IF EXISTS "opportunities_select_published_anon" ON public.opportunities;
CREATE POLICY "opportunities_select_published_anon"
  ON public.opportunities FOR SELECT
  TO anon
  USING (status = 'published');

DROP POLICY IF EXISTS "opportunities_select_published_authenticated" ON public.opportunities;
CREATE POLICY "opportunities_select_published_authenticated"
  ON public.opportunities FOR SELECT
  TO authenticated
  USING (
    status = 'published'
    AND public.is_active_account()
  );

DROP POLICY IF EXISTS "ai_analyses_select_published_latest" ON public.opportunity_ai_analyses;
DROP POLICY IF EXISTS "ai_analyses_select_published_latest_anon" ON public.opportunity_ai_analyses;
CREATE POLICY "ai_analyses_select_published_latest_anon"
  ON public.opportunity_ai_analyses FOR SELECT
  TO anon
  USING (
    is_latest = TRUE
    AND EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_ai_analyses.opportunity_id
        AND o.status = 'published'
    )
  );

DROP POLICY IF EXISTS "ai_analyses_select_published_latest_authenticated" ON public.opportunity_ai_analyses;
CREATE POLICY "ai_analyses_select_published_latest_authenticated"
  ON public.opportunity_ai_analyses FOR SELECT
  TO authenticated
  USING (
    is_latest = TRUE
    AND public.is_active_account()
    AND EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_ai_analyses.opportunity_id
        AND o.status = 'published'
    )
  );

-- ----------------------------------------------------------------------------
-- 2. ONE-TIME ONBOARDING LOCK TABLE & PRE-EXISTING ACCOUNT BACKFILL (F-01/F-02)
--    Single-use consumed_at state replaces any time-based claim window.
--    Backfills all existing investor and owner profiles as already finalized
--    and consumed so pre-existing users can NEVER invoke OAuth onboarding.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.onboarding_role_claims (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  claimed_role public.account_role NOT NULL CHECK (claimed_role IN ('investor', 'owner')),
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  consumed_at TIMESTAMPTZ
);

-- Idempotent column upgrade if onboarding_role_claims already existed without consumed_at
ALTER TABLE public.onboarding_role_claims
  ADD COLUMN IF NOT EXISTS consumed_at TIMESTAMPTZ;

ALTER TABLE public.onboarding_role_claims ENABLE ROW LEVEL SECURITY;

-- Backfill all pre-existing investor & owner accounts as finalized/consumed
-- BEFORE exposing complete_initial_account_type(TEXT)
INSERT INTO public.onboarding_role_claims (user_id, claimed_role, claimed_at, consumed_at)
SELECT
  p.id,
  p.role,
  COALESCE(p.created_at, NOW()),
  COALESCE(p.created_at, NOW())
FROM public.profiles p
WHERE p.role IN ('investor', 'owner')
ON CONFLICT (user_id) DO NOTHING;

-- Ensure any pre-existing claim row without consumed_at is marked consumed
UPDATE public.onboarding_role_claims
SET consumed_at = COALESCE(claimed_at, NOW())
WHERE consumed_at IS NULL;

-- ----------------------------------------------------------------------------
-- 3. ATOMIC LEAST-PRIVILEGE REVOKE & GRANT SEQUENCE (F-03 / F-04 / Stage 2.3)
--    Explicitly targets ONLY OpportunityScout AI's 17 application tables,
--    public.onboarding_role_claims, and 2 application views (never schema-wide
--    REVOKE ALL ON ALL TABLES IN SCHEMA public, preserving extension-managed
--    and Supabase-managed objects). All REVOKEs execute before final GRANTs.
--    Every table remains governed by Row Level Security (0002_rls_policies.sql).
-- ----------------------------------------------------------------------------

-- 3a. REVOKE phase — explicit application tables, views & helper function ONLY
REVOKE ALL ON FUNCTION public.is_active_account() FROM PUBLIC, anon;

REVOKE ALL ON TABLE
  public.profiles,
  public.investor_profiles,
  public.owner_profiles,
  public.scout_profiles,
  public.opportunities,
  public.saved_opportunities,
  public.opportunity_documents,
  public.opportunity_ai_analyses,
  public.interest_requests,
  public.connections,
  public.messages,
  public.message_attachments,
  public.notifications,
  public.subscriptions,
  public.payment_records,
  public.scout_activities,
  public.admin_audit_logs
FROM PUBLIC, anon, authenticated;

-- Explicit zero-client-access lock on public.onboarding_role_claims
REVOKE ALL ON TABLE public.onboarding_role_claims FROM PUBLIC, anon, authenticated;

-- Explicit revocations on application views
REVOKE ALL ON
  public.opportunity_public_owner_summary,
  public.connected_profile_summaries
FROM PUBLIC, anon, authenticated;

-- 3b. GRANT phase — Schema & helper function
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_account() TO authenticated;

-- 3c. GRANT phase — Anonymous (unauthenticated) role: strictly 3 public catalog resources ONLY
GRANT SELECT ON public.opportunities TO anon;
GRANT SELECT ON public.opportunity_ai_analyses TO anon;
GRANT SELECT ON public.opportunity_public_owner_summary TO anon;

-- 3d. GRANT phase — Authenticated role: least-privilege per table aligned with RLS
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.investor_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.owner_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.scout_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunities TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.saved_opportunities TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunity_documents TO authenticated;
-- Server-written exclusively via Express service_role backend (server/openai.ts)
GRANT SELECT ON public.opportunity_ai_analyses TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.interest_requests TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.connections TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.messages TO authenticated;
GRANT SELECT, INSERT ON public.message_attachments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notifications TO authenticated;
-- Financial & billing tables: written exclusively via Express service_role backend (server/paystack.ts);
-- zero INSERT, UPDATE, or DELETE grants for browser-authenticated JWT sessions
GRANT SELECT ON public.subscriptions TO authenticated;
GRANT SELECT ON public.payment_records TO authenticated;
GRANT SELECT, INSERT ON public.scout_activities TO authenticated;
-- Audit logs remain strictly append-only (NO UPDATE, NO DELETE grants)
GRANT SELECT, INSERT ON public.admin_audit_logs TO authenticated;

-- Safe non-PII views
GRANT SELECT ON public.opportunity_public_owner_summary TO authenticated;
GRANT SELECT ON public.connected_profile_summaries TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. HARDENED ANTI-ESCALATION TRIGGER FUNCTION (F-02)
--    Replaces the 5-second wall-clock window with an exact single-use
--    unconsumed claim check (consumed_at IS NULL). Because the onboarding RPC
--    marks consumed_at = NOW() inside the same transaction immediately after
--    updating public.profiles, the post-commit replay window is strictly 0ms.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_role public.account_role;
  caller_status public.account_status;
  has_valid_onboarding_claim BOOLEAN;
BEGIN
  -- Allow trusted service_role / SQL Editor admin sessions where auth.uid() is NULL
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role, account_status
  INTO caller_role, caller_status
  FROM public.profiles
  WHERE id = auth.uid();

  IF caller_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Account is not active and cannot modify profiles.';
  END IF;

  IF caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.onboarding_role_claims c
        WHERE c.user_id = auth.uid()
          AND c.claimed_role = 'owner'
          AND c.consumed_at IS NULL
      ) INTO has_valid_onboarding_claim;

      IF NOT (
        NEW.id = auth.uid()
        AND OLD.role = 'investor'
        AND NEW.role = 'owner'
        AND has_valid_onboarding_claim
      ) THEN
        RAISE EXCEPTION 'Insufficient privileges: cannot modify account role.';
      END IF;
    END IF;

    IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
      RAISE EXCEPTION 'Insufficient privileges: cannot modify account status.';
    END IF;
    IF NEW.email_verified_at IS DISTINCT FROM OLD.email_verified_at THEN
      RAISE EXCEPTION 'Insufficient privileges: cannot modify email verification state.';
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'Insufficient privileges: update email via Supabase Auth flow.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_profile_role_escalation() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. STRICTLY GUARDED ONE-TIME OAUTH ONBOARDING RPC (F-01 / F-02 / F-07)
--    Security guarantees:
--      - Authenticated active callers ONLY (never anon, never suspended).
--      - Accepts ONLY 'investor' or 'owner' (never 'admin' or 'scout').
--      - Rejects privileged roles ('admin', 'scout') and existing 'owner' accounts.
--      - One-time per user (SELECT ... FOR UPDATE on profiles + PRIMARY KEY lock
--        on onboarding_role_claims; rejects ALL repeat invocations).
--      - Rejects email-registered accounts (checked via raw_user_meta_data
--        account_type, raw_app_meta_data provider/providers, and auth.identities
--        provider = 'email'), including email accounts that later link Google.
--      - Requires an initial OAuth identity created with the account (within
--        2 minutes of auth.users.created_at) and does NOT assume optional Google
--        profile fields like avatar_url or picture exist.
--      - Enforces a strict 30-minute onboarding freshness window from account
--        creation on both auth.users.created_at and public.profiles.created_at.
--      - Rejects any account with prior activity across opportunities,
--        saved_opportunities, interest_requests, connections, messages,
--        subscriptions, or payment_records.
--      - Consumes the single-use onboarding claim (consumed_at = NOW()) in the
--        exact same transaction; any error rolls back the entire transaction.
--      - On investor -> owner conversion, removes ONLY the untouched auto-created
--        default investor_profiles row and creates the owner_profiles row.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_initial_account_type(target_role TEXT)
RETURNS public.account_role
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid UUID;
  v_normalized TEXT;
  v_target public.account_role;
  v_profile RECORD;
  v_auth_user RECORD;
  v_existing_claim public.account_role;
  v_has_email_identity BOOLEAN;
  v_has_initial_oauth_identity BOOLEAN;
  v_has_activity BOOLEAN;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  v_normalized := LOWER(TRIM(COALESCE(target_role, '')));
  IF v_normalized NOT IN ('investor', 'owner') THEN
    RAISE EXCEPTION 'Invalid account type. Only investor or owner is permitted.';
  END IF;
  v_target := v_normalized::public.account_role;

  -- Lock profile row to serialize concurrent onboarding calls for the same user
  SELECT id, role, account_status, created_at
  INTO v_profile
  FROM public.profiles
  WHERE id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'User profile not found.';
  END IF;

  IF v_profile.account_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'Account is not active.';
  END IF;

  -- Privileged roles (admin, scout) can never be altered via onboarding
  IF v_profile.role NOT IN ('investor', 'owner') THEN
    RAISE EXCEPTION 'Account type cannot be modified for privileged roles.';
  END IF;

  -- Existing owners cannot invoke initial OAuth onboarding (neither downgrade nor replay)
  IF v_profile.role <> 'investor' THEN
    RAISE EXCEPTION 'Initial account type cannot be modified for existing owner accounts.';
  END IF;

  -- Strict one-time onboarding lock (rejects all repeat attempts & pre-existing backfilled users)
  SELECT claimed_role
  INTO v_existing_claim
  FROM public.onboarding_role_claims
  WHERE user_id = v_uid;

  IF FOUND THEN
    RAISE EXCEPTION 'Initial account type has already been finalized.';
  END IF;

  -- Verify OAuth provenance from auth.users & auth.identities
  SELECT id, raw_user_meta_data, raw_app_meta_data, created_at
  INTO v_auth_user
  FROM auth.users
  WHERE id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authentication record not found.';
  END IF;

  -- Reject any account whose signup carried an explicit account_type metadata choice (email registration)
  IF NULLIF(TRIM(COALESCE(v_auth_user.raw_user_meta_data ->> 'account_type', '')), '') IS NOT NULL THEN
    RAISE EXCEPTION 'Account type is already finalized for email-registered accounts.';
  END IF;

  -- Reject any account whose app metadata records email as primary or linked provider
  IF LOWER(COALESCE(v_auth_user.raw_app_meta_data ->> 'provider', '')) = 'email'
     OR (
       jsonb_typeof(v_auth_user.raw_app_meta_data -> 'providers') = 'array'
       AND (v_auth_user.raw_app_meta_data -> 'providers') ? 'email'
     ) THEN
    RAISE EXCEPTION 'Account type is already finalized for email-registered accounts.';
  END IF;

  -- Reject any account possessing an email identity (catches email users who later link Google)
  SELECT EXISTS (
    SELECT 1
    FROM auth.identities i
    WHERE i.user_id = v_uid
      AND LOWER(i.provider) = 'email'
  ) INTO v_has_email_identity;

  IF v_has_email_identity THEN
    RAISE EXCEPTION 'Account type is already finalized for email-registered accounts.';
  END IF;

  -- Require an initial non-email OAuth identity created alongside the auth.users record
  SELECT EXISTS (
    SELECT 1
    FROM auth.identities i
    WHERE i.user_id = v_uid
      AND LOWER(i.provider) <> 'email'
      AND COALESCE(i.created_at, v_auth_user.created_at) <= v_auth_user.created_at + INTERVAL '2 minutes'
  ) INTO v_has_initial_oauth_identity;

  IF NOT v_has_initial_oauth_identity THEN
    RAISE EXCEPTION 'Only newly created OAuth accounts may complete initial account type onboarding.';
  END IF;

  -- Enforce strict 30-minute onboarding window from account creation
  IF v_auth_user.created_at < NOW() - INTERVAL '30 minutes'
     OR v_profile.created_at < NOW() - INTERVAL '30 minutes' THEN
    RAISE EXCEPTION 'Initial account type onboarding window has expired.';
  END IF;

  -- Require zero prior marketplace activity across all core user-activity tables
  SELECT (
    EXISTS (SELECT 1 FROM public.opportunities WHERE owner_id = v_uid)
    OR EXISTS (SELECT 1 FROM public.saved_opportunities WHERE user_id = v_uid)
    OR EXISTS (SELECT 1 FROM public.interest_requests WHERE investor_id = v_uid OR owner_id = v_uid)
    OR EXISTS (SELECT 1 FROM public.connections WHERE investor_id = v_uid OR owner_id = v_uid)
    OR EXISTS (SELECT 1 FROM public.messages WHERE sender_id = v_uid)
    OR EXISTS (SELECT 1 FROM public.subscriptions WHERE user_id = v_uid)
    OR EXISTS (SELECT 1 FROM public.payment_records WHERE user_id = v_uid)
  ) INTO v_has_activity;

  IF v_has_activity THEN
    RAISE EXCEPTION 'Account type cannot be changed after platform activity has started.';
  END IF;

  -- Finalize as investor: insert already-consumed one-time lock without mutating role
  IF v_target = 'investor' THEN
    INSERT INTO public.onboarding_role_claims (user_id, claimed_role, claimed_at, consumed_at)
    VALUES (v_uid, 'investor', NOW(), NOW());
    RETURN 'investor'::public.account_role;
  END IF;

  -- Finalize as owner: insert unconsumed single-use claim, update role, consume immediately
  INSERT INTO public.onboarding_role_claims (user_id, claimed_role, claimed_at, consumed_at)
  VALUES (v_uid, 'owner', NOW(), NULL);

  UPDATE public.profiles
  SET role = 'owner'
  WHERE id = v_uid;

  UPDATE public.onboarding_role_claims
  SET consumed_at = NOW()
  WHERE user_id = v_uid;

  -- F-07: Clean up ONLY the untouched auto-created default investor_profiles row
  DELETE FROM public.investor_profiles
  WHERE user_id = v_uid
    AND investor_type = 'Individual'
    AND firm_name IS NULL
    AND focus_sectors = '{}'::TEXT[]
    AND preferred_categories = ARRAY['Business', 'Ideas', 'Talent']::public.opportunity_category[]
    AND preferred_locations = '{}'::TEXT[]
    AND preferred_stages = '{}'::TEXT[]
    AND ticket_min_usd IS NULL
    AND ticket_max_usd IS NULL
    AND investment_thesis IS NULL
    AND linkedin_url IS NULL
    AND is_accredited = FALSE;

  INSERT INTO public.owner_profiles (user_id)
  VALUES (v_uid)
  ON CONFLICT (user_id) DO NOTHING;

  RETURN 'owner'::public.account_role;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_initial_account_type(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_initial_account_type(TEXT) TO authenticated;

COMMIT;

-- ============================================================================
-- ROLLBACK REFERENCE (EXECUTABLE PROCEDURE — DO NOT RUN DURING FORWARD MIGRATION)
--
-- DESIGN NOTES BEFORE EXECUTING ROLLBACK:
--   1. PRESERVE public.onboarding_role_claims: Do NOT drop this table on
--      rollback. It remains locked with ENABLE ROW LEVEL SECURITY, zero
--      policies, and zero client grants (zero attack surface), avoids
--      destructive DDL, and retains the onboarding audit trail so previously
--      onboarded users remain locked if Migration 0004 is re-applied later.
--   2. LEAST-PRIVILEGE GRANTS WARNING: Do NOT restore Supabase's broad default
--      table grants (ALL PRIVILEGES to anon/authenticated) as a shortcut.
--      Rolling back ONLY the onboarding RPC and trigger (Steps 1-3 below) while
--      KEEPING Migration 0004's explicit least-privilege grants AND the
--      security_barrier view fix is strongly recommended in production.
--      Only run Step 4 (view revert) if you specifically need to revert the
--      view definition to pre-0004 (note: reverting the view reintroduces the
--      anonymous 42501 error on opportunity_public_owner_summary).
--
-- Copy and run the block below (uncommenting the leading '-- ' prefix) ONLY
-- after explicit human approval:
--
-- BEGIN;
--
-- -- Step 1: Remove Migration 0004 onboarding RPC
-- REVOKE ALL ON FUNCTION public.complete_initial_account_type(TEXT) FROM PUBLIC, anon, authenticated;
-- DROP FUNCTION IF EXISTS public.complete_initial_account_type(TEXT);
--
-- -- Step 2: Restore exact pre-0004 prevent_profile_role_escalation() from 0001_initial_schema.sql
-- --         (blocks ALL non-admin NEW.role IS DISTINCT FROM OLD.role changes)
-- CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
-- RETURNS TRIGGER
-- LANGUAGE plpgsql
-- SECURITY DEFINER
-- SET search_path = pg_catalog, public
-- AS $$
-- DECLARE
--   caller_role public.account_role;
--   caller_status public.account_status;
-- BEGIN
--   IF auth.uid() IS NULL THEN
--     RETURN NEW;
--   END IF;
--
--   SELECT role, account_status
--   INTO caller_role, caller_status
--   FROM public.profiles
--   WHERE id = auth.uid();
--
--   IF caller_status IS DISTINCT FROM 'active' THEN
--     RAISE EXCEPTION 'Account is not active and cannot modify profiles.';
--   END IF;
--
--   IF caller_role IS DISTINCT FROM 'admin' THEN
--     IF NEW.role IS DISTINCT FROM OLD.role THEN
--       RAISE EXCEPTION 'Insufficient privileges: cannot modify account role.';
--     END IF;
--     IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
--       RAISE EXCEPTION 'Insufficient privileges: cannot modify account status.';
--     END IF;
--     IF NEW.email_verified_at IS DISTINCT FROM OLD.email_verified_at THEN
--       RAISE EXCEPTION 'Insufficient privileges: cannot modify email verification state.';
--     END IF;
--     IF NEW.email IS DISTINCT FROM OLD.email THEN
--       RAISE EXCEPTION 'Insufficient privileges: update email via Supabase Auth flow.';
--     END IF;
--   END IF;
--
--   RETURN NEW;
-- END;
-- $$;
--
-- REVOKE ALL ON FUNCTION public.prevent_profile_role_escalation() FROM PUBLIC, anon, authenticated;
--
-- -- Step 3: Preserve public.onboarding_role_claims strictly locked (zero client access)
-- DO $$
-- BEGIN
--   IF to_regclass('public.onboarding_role_claims') IS NOT NULL THEN
--     EXECUTE 'ALTER TABLE public.onboarding_role_claims ENABLE ROW LEVEL SECURITY';
--     EXECUTE 'REVOKE ALL ON TABLE public.onboarding_role_claims FROM PUBLIC, anon, authenticated';
--   END IF;
-- END $$;
--
-- -- Step 4 (OPTIONAL — only if reverting view definition to exact 0002 state;
-- --         warning: restores 0002 call to is_active_account() which causes 42501 for anon):
-- -- CREATE OR REPLACE VIEW public.opportunity_public_owner_summary AS
-- -- SELECT
-- --   o.id AS opportunity_id,
-- --   o.owner_privacy_mode,
-- --   CASE
-- --     WHEN o.owner_privacy_mode = 'protected' THEN 'Protected Opportunity Owner'
-- --     ELSE COALESCE(op.company_name, p.organization, p.full_name)
-- --   END AS display_name,
-- --   COALESCE(o.location, p.location) AS location,
-- --   CASE
-- --     WHEN o.owner_privacy_mode = 'protected' THEN 'Owner identity and confidential documents unlock upon approved interest request.'
-- --     ELSE p.bio
-- --   END AS public_summary
-- -- FROM public.opportunities o
-- -- JOIN public.profiles p ON p.id = o.owner_id
-- -- LEFT JOIN public.owner_profiles op ON op.user_id = o.owner_id
-- -- WHERE o.status = 'published'
-- --   AND p.account_status = 'active'
-- --   AND (auth.uid() IS NULL OR public.is_active_account());
-- -- REVOKE ALL ON public.opportunity_public_owner_summary FROM PUBLIC, anon, authenticated;
-- -- GRANT SELECT ON public.opportunity_public_owner_summary TO anon, authenticated;
--
-- -- Security Note: Migration 0004's least-privilege table grants are intentionally
-- -- retained by this rollback because restoring Supabase's broad default grants
-- -- (ALL PRIVILEGES to anon/authenticated) weakens defense-in-depth without
-- -- restoring any required application behavior.
--
-- COMMIT;
-- ============================================================================
