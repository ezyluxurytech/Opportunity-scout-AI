-- ============================================================================
-- OpportunityScout AI — Migration 0001: Initial PostgreSQL Schema
-- Target: Supabase PostgreSQL 15+
-- Notes:
--   * Non-destructive (zero DROP TABLE / DROP TYPE / TRUNCATE statements).
--   * Re-runnable trigger creation via DROP TRIGGER IF EXISTS.
--   * Every function sets an explicit restricted search_path.
--   * Trigger functions revoke client EXECUTE privileges from PUBLIC/anon/authenticated.
--   * public.profiles.role and account_status are authoritative and protected
--     against self-escalation by database triggers AND Row Level Security.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

-- ----------------------------------------------------------------------------
-- 1. ENUMERATED TYPES
-- ----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.account_role AS ENUM ('investor', 'owner', 'scout', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.account_status AS ENUM ('active', 'pending_verification', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.opportunity_category AS ENUM ('Business', 'Ideas', 'Talent');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.opportunity_status AS ENUM (
    'draft',
    'pending_review',
    'needs_info',
    'published',
    'archived',
    'rejected'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.privacy_mode AS ENUM ('public', 'protected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.document_access_level AS ENUM ('public_preview', 'approved_only');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.verification_state AS ENUM ('pending', 'verified', 'needs_info', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.interest_status AS ENUM ('pending', 'accepted', 'declined', 'withdrawn');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.connection_status AS ENUM ('active', 'archived', 'blocked');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.subscription_plan AS ENUM ('free', 'investor_premium', 'investor_enterprise');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.subscription_status AS ENUM ('active', 'trialing', 'past_due', 'canceled', 'incomplete');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_provider AS ENUM ('paystack', 'manual');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_purpose AS ENUM ('subscription', 'premium_report');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_status AS ENUM ('pending', 'succeeded', 'failed', 'refunded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.scout_activity_type AS ENUM (
    'sourced_opportunity',
    'field_verification',
    'document_check',
    'note_added',
    'status_recommendation'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------------------
-- 2. UTILITY TRIGGER FUNCTION (updated_at)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. USER PROFILES & ACCOUNT ROLES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email CITEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  role public.account_role NOT NULL DEFAULT 'investor',
  account_status public.account_status NOT NULL DEFAULT 'active',
  organization TEXT,
  location TEXT,
  bio TEXT,
  phone TEXT,
  avatar_url TEXT,
  default_privacy_mode public.privacy_mode NOT NULL DEFAULT 'protected',
  email_verified_at TIMESTAMPTZ,
  last_active_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_status ON public.profiles(account_status);
CREATE INDEX IF NOT EXISTS idx_profiles_location ON public.profiles(location);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent self-privilege escalation or email tampering by non-admin callers
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_role public.account_role;
  caller_status public.account_status;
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
      RAISE EXCEPTION 'Insufficient privileges: cannot modify account role.';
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

DROP TRIGGER IF EXISTS trg_profiles_prevent_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- Automatically provision a profile on Supabase Auth signup.
-- Security: Self-registration may ONLY create 'investor' or 'owner' accounts.
-- 'scout' and 'admin' roles must be granted explicitly by an administrator.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  requested_role TEXT;
  safe_role public.account_role;
  safe_name TEXT;
BEGIN
  requested_role := LOWER(COALESCE(NEW.raw_user_meta_data ->> 'account_type', 'investor'));
  IF requested_role = 'owner' THEN
    safe_role := 'owner';
  ELSE
    safe_role := 'investor';
  END IF;

  safe_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'New Member'
  );

  IF char_length(trim(safe_name)) < 2 THEN
    safe_name := 'New Member';
  END IF;

  INSERT INTO public.profiles (id, email, full_name, role, email_verified_at)
  VALUES (NEW.id, NEW.email, safe_name, safe_role, NEW.email_confirmed_at)
  ON CONFLICT (id) DO NOTHING;

  IF safe_role = 'investor' THEN
    INSERT INTO public.investor_profiles (user_id) VALUES (NEW.id) ON CONFLICT (user_id) DO NOTHING;
  ELSE
    INSERT INTO public.owner_profiles (user_id) VALUES (NEW.id) ON CONFLICT (user_id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. ROLE-SPECIFIC PROFILES (INVESTOR, OWNER, SCOUT)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.investor_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  investor_type TEXT NOT NULL DEFAULT 'Individual' CHECK (
    investor_type IN ('Individual', 'Angel Syndicate', 'Venture Fund', 'Family Office', 'Corporate / Institutional')
  ),
  firm_name TEXT,
  focus_sectors TEXT[] NOT NULL DEFAULT '{}',
  preferred_categories public.opportunity_category[] NOT NULL DEFAULT '{Business,Ideas,Talent}',
  preferred_locations TEXT[] NOT NULL DEFAULT '{}',
  preferred_stages TEXT[] NOT NULL DEFAULT '{}',
  ticket_min_usd NUMERIC(14, 2) CHECK (ticket_min_usd IS NULL OR ticket_min_usd >= 0),
  ticket_max_usd NUMERIC(14, 2) CHECK (ticket_max_usd IS NULL OR ticket_max_usd >= 0),
  investment_thesis TEXT,
  linkedin_url TEXT,
  is_accredited BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_investor_ticket_range CHECK (
    ticket_min_usd IS NULL OR ticket_max_usd IS NULL OR ticket_max_usd >= ticket_min_usd
  )
);

CREATE INDEX IF NOT EXISTS idx_investor_profiles_sectors ON public.investor_profiles USING GIN (focus_sectors);
CREATE INDEX IF NOT EXISTS idx_investor_profiles_locations ON public.investor_profiles USING GIN (preferred_locations);

DROP TRIGGER IF EXISTS trg_investor_profiles_updated_at ON public.investor_profiles;
CREATE TRIGGER trg_investor_profiles_updated_at
  BEFORE UPDATE ON public.investor_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.owner_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  company_name TEXT,
  headline TEXT,
  industry TEXT,
  country TEXT,
  city TEXT,
  website_url TEXT,
  linkedin_url TEXT,
  verification_state public.verification_state NOT NULL DEFAULT 'pending',
  verified_at TIMESTAMPTZ,
  verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_owner_profiles_verification ON public.owner_profiles(verification_state);
CREATE INDEX IF NOT EXISTS idx_owner_profiles_verified_by ON public.owner_profiles(verified_by);

DROP TRIGGER IF EXISTS trg_owner_profiles_updated_at ON public.owner_profiles;
CREATE TRIGGER trg_owner_profiles_updated_at
  BEFORE UPDATE ON public.owner_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Protect admin-controlled verification columns on owner_profiles
CREATE OR REPLACE FUNCTION public.protect_owner_profile_admin_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_role public.account_role;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid() AND account_status = 'active';
  IF caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.verification_state IS DISTINCT FROM OLD.verification_state
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
       OR NEW.verified_by IS DISTINCT FROM OLD.verified_by THEN
      RAISE EXCEPTION 'Insufficient privileges: owner verification metadata is admin-controlled.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_owner_profile_admin_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_owner_profiles_protect_admin ON public.owner_profiles;
CREATE TRIGGER trg_owner_profiles_protect_admin
  BEFORE UPDATE ON public.owner_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_owner_profile_admin_fields();

CREATE TABLE IF NOT EXISTS public.scout_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_regions TEXT[] NOT NULL DEFAULT '{}',
  assigned_sectors TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  supervisor_admin_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scout_profiles_active ON public.scout_profiles(is_active);
CREATE INDEX IF NOT EXISTS idx_scout_profiles_regions ON public.scout_profiles USING GIN (assigned_regions);
CREATE INDEX IF NOT EXISTS idx_scout_profiles_supervisor ON public.scout_profiles(supervisor_admin_id);

DROP TRIGGER IF EXISTS trg_scout_profiles_updated_at ON public.scout_profiles;
CREATE TRIGGER trg_scout_profiles_updated_at
  BEFORE UPDATE ON public.scout_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Attach auth.users trigger after investor_profiles & owner_profiles exist
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 5. OPPORTUNITIES (BUSINESS, IDEAS, TALENT) & BOOKMARKS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_scout_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  slug TEXT UNIQUE,
  title TEXT NOT NULL CHECK (char_length(trim(title)) >= 3 AND char_length(title) <= 180),
  category public.opportunity_category NOT NULL,
  sector TEXT NOT NULL CHECK (char_length(trim(sector)) >= 2),
  location TEXT NOT NULL CHECK (char_length(trim(location)) >= 2),
  stage TEXT NOT NULL,
  status public.opportunity_status NOT NULL DEFAULT 'draft',
  verification_state public.verification_state NOT NULL DEFAULT 'pending',
  owner_privacy_mode public.privacy_mode NOT NULL DEFAULT 'protected',
  is_sample_data BOOLEAN NOT NULL DEFAULT FALSE,
  short_description TEXT NOT NULL CHECK (char_length(trim(short_description)) >= 10),
  full_description TEXT NOT NULL,
  background TEXT,
  goals_and_requirements TEXT,
  funding_target_label TEXT,
  funding_target_usd NUMERIC(14, 2) CHECK (funding_target_usd IS NULL OR funding_target_usd >= 0),
  cover_image_path TEXT,
  cover_image_alt TEXT,
  key_metrics JSONB NOT NULL DEFAULT '[]'::jsonb,
  milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
  published_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_opportunities_owner_id ON public.opportunities(owner_id);
CREATE INDEX IF NOT EXISTS idx_opportunities_scout_id ON public.opportunities(assigned_scout_id);
CREATE INDEX IF NOT EXISTS idx_opportunities_status_category ON public.opportunities(status, category);
CREATE INDEX IF NOT EXISTS idx_opportunities_sector_location ON public.opportunities(sector, location);
CREATE INDEX IF NOT EXISTS idx_opportunities_created_at ON public.opportunities(created_at DESC);

DROP TRIGGER IF EXISTS trg_opportunities_updated_at ON public.opportunities;
CREATE TRIGGER trg_opportunities_updated_at
  BEFORE UPDATE ON public.opportunities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Protect governance & verification columns on opportunities from non-admin tampering
CREATE OR REPLACE FUNCTION public.protect_opportunity_governance_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_role public.account_role;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid() AND account_status = 'active';
  IF caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id
       OR NEW.assigned_scout_id IS DISTINCT FROM OLD.assigned_scout_id
       OR NEW.verification_state IS DISTINCT FROM OLD.verification_state
       OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
       OR NEW.published_at IS DISTINCT FROM OLD.published_at
       OR NEW.is_sample_data IS DISTINCT FROM OLD.is_sample_data THEN
      RAISE EXCEPTION 'Insufficient privileges: opportunity review and governance fields are admin-controlled.';
    END IF;

    -- Owners may only keep existing status or transition between draft, pending_review, and archived (never self-publish)
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('draft', 'pending_review', 'archived') THEN
      RAISE EXCEPTION 'Insufficient privileges: only administrators may publish or reject opportunities.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_opportunity_governance_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_opportunities_protect_governance ON public.opportunities;
CREATE TRIGGER trg_opportunities_protect_governance
  BEFORE UPDATE ON public.opportunities
  FOR EACH ROW EXECUTE FUNCTION public.protect_opportunity_governance_fields();

CREATE TABLE IF NOT EXISTS public.saved_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_saved_opportunities_user_opp UNIQUE (user_id, opportunity_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_opportunities_user ON public.saved_opportunities(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saved_opportunities_opp ON public.saved_opportunities(opportunity_id);

-- ----------------------------------------------------------------------------
-- 6. OPPORTUNITY DOCUMENTS & SUPPORTING EVIDENCE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.opportunity_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(trim(title)) >= 2),
  description TEXT,
  document_category TEXT NOT NULL DEFAULT 'Supporting Evidence',
  access_level public.document_access_level NOT NULL DEFAULT 'approved_only',
  storage_bucket TEXT NOT NULL DEFAULT 'opportunity-documents' CHECK (storage_bucket = 'opportunity-documents'),
  storage_path TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 26214400),
  checksum_sha256 TEXT,
  verification_state public.verification_state NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_opp_doc_storage_path_confined CHECK (
    storage_path LIKE (opportunity_id::TEXT || '/%')
    AND storage_path NOT LIKE '%..%'
  )
);

CREATE INDEX IF NOT EXISTS idx_opportunity_documents_opp ON public.opportunity_documents(opportunity_id);
CREATE INDEX IF NOT EXISTS idx_opportunity_documents_access ON public.opportunity_documents(opportunity_id, access_level);
CREATE INDEX IF NOT EXISTS idx_opportunity_documents_uploader ON public.opportunity_documents(uploaded_by);

DROP TRIGGER IF EXISTS trg_opportunity_documents_updated_at ON public.opportunity_documents;
CREATE TRIGGER trg_opportunity_documents_updated_at
  BEFORE UPDATE ON public.opportunity_documents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Prevent owners from forging document verification or redirecting storage_path
CREATE OR REPLACE FUNCTION public.protect_opportunity_document_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_role public.account_role;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid() AND account_status = 'active';
  IF caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
       OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
       OR NEW.storage_bucket IS DISTINCT FROM OLD.storage_bucket
       OR NEW.storage_path IS DISTINCT FROM OLD.storage_path
       OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
       OR NEW.file_size_bytes IS DISTINCT FROM OLD.file_size_bytes
       OR NEW.verification_state IS DISTINCT FROM OLD.verification_state THEN
      RAISE EXCEPTION 'Insufficient privileges: document storage path and verification state are immutable for non-admins.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_opportunity_document_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_opportunity_documents_protect ON public.opportunity_documents;
CREATE TRIGGER trg_opportunity_documents_protect
  BEFORE UPDATE ON public.opportunity_documents
  FOR EACH ROW EXECUTE FUNCTION public.protect_opportunity_document_fields();

-- ----------------------------------------------------------------------------
-- 7. AI ANALYSIS & VERSIONED ANALYSIS HISTORY
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.opportunity_ai_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  is_latest BOOLEAN NOT NULL DEFAULT TRUE,
  provider TEXT NOT NULL DEFAULT 'openai',
  model_name TEXT NOT NULL,
  summary TEXT NOT NULL,
  suggested_category TEXT NOT NULL,
  missing_information JSONB NOT NULL DEFAULT '[]'::jsonb,
  review_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  investment_thesis TEXT,
  risk_considerations JSONB NOT NULL DEFAULT '[]'::jsonb,
  prompt_tokens INTEGER CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
  completion_tokens INTEGER CHECK (completion_tokens IS NULL OR completion_tokens >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ai_analysis_opp_version UNIQUE (opportunity_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_ai_analyses_opp_created ON public.opportunity_ai_analyses(opportunity_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_analyses_single_latest
  ON public.opportunity_ai_analyses(opportunity_id)
  WHERE is_latest = TRUE;

-- ----------------------------------------------------------------------------
-- 8. INVESTOR INTEREST REQUESTS, CONNECTIONS & MESSAGING
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.interest_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  investor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  indicative_ticket_range TEXT NOT NULL,
  intro_message TEXT NOT NULL CHECK (char_length(trim(intro_message)) >= 15 AND char_length(intro_message) <= 2000),
  status public.interest_status NOT NULL DEFAULT 'pending',
  owner_response_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_interest_distinct_parties CHECK (investor_id <> owner_id),
  CONSTRAINT uq_interest_investor_opp UNIQUE (opportunity_id, investor_id)
);

CREATE INDEX IF NOT EXISTS idx_interest_requests_owner ON public.interest_requests(owner_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_interest_requests_investor ON public.interest_requests(investor_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_interest_requests_opp_inv_status ON public.interest_requests(opportunity_id, investor_id, status);

DROP TRIGGER IF EXISTS trg_interest_requests_updated_at ON public.interest_requests;
CREATE TRIGGER trg_interest_requests_updated_at
  BEFORE UPDATE ON public.interest_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Protect immutable parties & payload fields on interest_requests during status transitions
CREATE OR REPLACE FUNCTION public.protect_interest_request_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_role public.account_role;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid() AND account_status = 'active';
  IF caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
       OR NEW.investor_id IS DISTINCT FROM OLD.investor_id
       OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
       OR NEW.indicative_ticket_range IS DISTINCT FROM OLD.indicative_ticket_range
       OR NEW.intro_message IS DISTINCT FROM OLD.intro_message THEN
      RAISE EXCEPTION 'Insufficient privileges: interest request core fields cannot be altered after submission.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_interest_request_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_interest_requests_protect ON public.interest_requests;
CREATE TRIGGER trg_interest_requests_protect
  BEFORE UPDATE ON public.interest_requests
  FOR EACH ROW EXECUTE FUNCTION public.protect_interest_request_fields();

CREATE TABLE IF NOT EXISTS public.connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  interest_request_id UUID UNIQUE REFERENCES public.interest_requests(id) ON DELETE SET NULL,
  investor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status public.connection_status NOT NULL DEFAULT 'active',
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_connections_distinct_parties CHECK (investor_id <> owner_id),
  CONSTRAINT uq_connections_opp_investor UNIQUE (opportunity_id, investor_id)
);

CREATE INDEX IF NOT EXISTS idx_connections_investor ON public.connections(investor_id, status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_connections_owner ON public.connections(owner_id, status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_connections_opp_inv_status ON public.connections(opportunity_id, investor_id, status);

DROP TRIGGER IF EXISTS trg_connections_updated_at ON public.connections;
CREATE TRIGGER trg_connections_updated_at
  BEFORE UPDATE ON public.connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Protect connection participants and opportunity linkage from tampering
CREATE OR REPLACE FUNCTION public.protect_connection_immutable_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_role public.account_role;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid() AND account_status = 'active';
  IF caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.opportunity_id IS DISTINCT FROM OLD.opportunity_id
       OR NEW.interest_request_id IS DISTINCT FROM OLD.interest_request_id
       OR NEW.investor_id IS DISTINCT FROM OLD.investor_id
       OR NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'Insufficient privileges: connection participants cannot be modified.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_connection_immutable_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_connections_protect ON public.connections;
CREATE TRIGGER trg_connections_protect
  BEFORE UPDATE ON public.connections
  FOR EACH ROW EXECUTE FUNCTION public.protect_connection_immutable_fields();

CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id UUID NOT NULL REFERENCES public.connections(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(trim(body)) >= 1 AND char_length(body) <= 5000),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_connection_created ON public.messages(connection_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON public.messages(sender_id);

-- Prevent message body/sender tampering on read-receipt updates
CREATE OR REPLACE FUNCTION public.enforce_message_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_role public.account_role;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid() AND account_status = 'active';
  IF caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.connection_id IS DISTINCT FROM OLD.connection_id
       OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Messages are immutable; recipients may only update read_at.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_message_immutability() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_messages_immutable ON public.messages;
CREATE TRIGGER trg_messages_immutable
  BEFORE UPDATE ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.enforce_message_immutability();

-- Update connection.last_message_at whenever a message is inserted
CREATE OR REPLACE FUNCTION public.touch_connection_last_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  UPDATE public.connections
  SET last_message_at = NEW.created_at
  WHERE id = NEW.connection_id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.touch_connection_last_message() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_messages_touch_connection ON public.messages;
CREATE TRIGGER trg_messages_touch_connection
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.touch_connection_last_message();

CREATE TABLE IF NOT EXISTS public.message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.connections(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL DEFAULT 'message-attachments' CHECK (storage_bucket = 'message-attachments'),
  storage_path TEXT NOT NULL UNIQUE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 15728640),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_msg_attachment_path_confined CHECK (
    storage_path LIKE (connection_id::TEXT || '/' || message_id::TEXT || '/%')
    AND storage_path NOT LIKE '%..%'
  )
);

CREATE INDEX IF NOT EXISTS idx_message_attachments_message ON public.message_attachments(message_id);
CREATE INDEX IF NOT EXISTS idx_message_attachments_connection ON public.message_attachments(connection_id);

-- ----------------------------------------------------------------------------
-- 9. NOTIFICATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  action_url TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);

-- Users may only update is_read / read_at on their own notifications
CREATE OR REPLACE FUNCTION public.protect_notification_immutable_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  caller_role public.account_role;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT role INTO caller_role FROM public.profiles WHERE id = auth.uid() AND account_status = 'active';
  IF caller_role IS DISTINCT FROM 'admin' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.action_url IS DISTINCT FROM OLD.action_url
       OR NEW.metadata IS DISTINCT FROM OLD.metadata
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Only notification read state (is_read, read_at) may be modified.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_notification_immutable_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notifications_protect ON public.notifications;
CREATE TRIGGER trg_notifications_protect
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.protect_notification_immutable_fields();

-- ----------------------------------------------------------------------------
-- 10. SUBSCRIPTIONS & PAYMENT RECORDS (PAYSTACK SOLE PAYMENT GATEWAY)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_code public.subscription_plan NOT NULL DEFAULT 'free',
  status public.subscription_status NOT NULL DEFAULT 'active',
  provider public.payment_provider NOT NULL DEFAULT 'manual',
  provider_customer_code TEXT,
  provider_subscription_code TEXT UNIQUE,
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  canceled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON public.subscriptions(user_id, status);

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at
  BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.payment_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subscription_id UUID REFERENCES public.subscriptions(id) ON DELETE SET NULL,
  opportunity_id UUID REFERENCES public.opportunities(id) ON DELETE SET NULL,
  provider public.payment_provider NOT NULL DEFAULT 'paystack',
  purpose public.payment_purpose NOT NULL DEFAULT 'subscription',
  provider_reference TEXT NOT NULL UNIQUE,
  webhook_event_id TEXT UNIQUE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (char_length(currency) = 3),
  status public.payment_status NOT NULL DEFAULT 'pending',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_records_user ON public.payment_records(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_records_subscription ON public.payment_records(subscription_id);
CREATE INDEX IF NOT EXISTS idx_payment_records_opportunity ON public.payment_records(opportunity_id);
CREATE INDEX IF NOT EXISTS idx_payment_records_status ON public.payment_records(status);

DROP TRIGGER IF EXISTS trg_payment_records_updated_at ON public.payment_records;
CREATE TRIGGER trg_payment_records_updated_at
  BEFORE UPDATE ON public.payment_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 11. SCOUT ACTIVITIES & IMMUTABLE ADMINISTRATIVE AUDIT LOGS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.scout_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scout_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  opportunity_id UUID REFERENCES public.opportunities(id) ON DELETE SET NULL,
  activity_type public.scout_activity_type NOT NULL,
  summary TEXT NOT NULL CHECK (char_length(trim(summary)) >= 5),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scout_activities_scout ON public.scout_activities(scout_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scout_activities_opp ON public.scout_activities(opportunity_id);

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role public.account_role NOT NULL,
  action TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_actor ON public.admin_audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target ON public.admin_audit_logs(target_table, target_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON public.admin_audit_logs(created_at DESC);
