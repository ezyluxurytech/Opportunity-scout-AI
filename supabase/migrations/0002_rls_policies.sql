-- ============================================================================
-- OpportunityScout AI — Migration 0002: Row Level Security (RLS) Policies
-- Target: Supabase PostgreSQL 15+
-- Security guarantees:
--   * Default-deny RLS enabled on all 17 tables.
--   * Suspended accounts are blocked immediately at the database layer across
--     all tables (allowed only to read their own profile status).
--   * Cross-user PII (email/phone) is never exposed via public.profiles.
--   * All SECURITY DEFINER helpers lock search_path = pg_catalog, public and
--     revoke PUBLIC / anon execute privileges.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SECURITY DEFINER HELPER FUNCTIONS (Hardened search_path & Grants)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_active_account()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.account_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT role
  FROM public.profiles
  WHERE id = auth.uid()
    AND account_status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_scout()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.scout_profiles sp ON sp.user_id = p.id
    WHERE p.id = auth.uid()
      AND p.role = 'scout'
      AND p.account_status = 'active'
      AND sp.is_active = TRUE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_opportunity_owner(target_opp_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.opportunities o
    JOIN public.profiles p ON p.id = o.owner_id
    WHERE o.id = target_opp_id
      AND o.owner_id = auth.uid()
      AND p.account_status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.scout_can_review_opportunity(target_opp_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_active_scout()
  AND EXISTS (
    SELECT 1
    FROM public.opportunities o
    WHERE o.id = target_opp_id
      AND (
        o.assigned_scout_id = auth.uid()
        OR o.status IN ('pending_review', 'needs_info', 'published')
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.has_approved_opportunity_access(target_opp_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_active_account()
  AND (
    EXISTS (
      SELECT 1
      FROM public.interest_requests ir
      WHERE ir.opportunity_id = target_opp_id
        AND ir.investor_id = auth.uid()
        AND ir.status = 'accepted'
    )
    OR EXISTS (
      SELECT 1
      FROM public.connections c
      WHERE c.opportunity_id = target_opp_id
        AND c.investor_id = auth.uid()
        AND c.status = 'active'
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_connection_participant(target_conn_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_active_account()
  AND EXISTS (
    SELECT 1
    FROM public.connections c
    WHERE c.id = target_conn_id
      AND (c.investor_id = auth.uid() OR c.owner_id = auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_connection_participant(target_conn_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_active_account()
  AND EXISTS (
    SELECT 1
    FROM public.connections c
    WHERE c.id = target_conn_id
      AND c.status = 'active'
      AND (c.investor_id = auth.uid() OR c.owner_id = auth.uid())
  );
$$;

-- Strictly checks ACTIVE mutual connections (never pending interest requests)
CREATE OR REPLACE FUNCTION public.shares_connection_with(other_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.is_active_account()
  AND EXISTS (
    SELECT 1
    FROM public.connections c
    WHERE c.status = 'active'
      AND (
        (c.investor_id = auth.uid() AND c.owner_id = other_user_id)
        OR (c.owner_id = auth.uid() AND c.investor_id = other_user_id)
      )
  );
$$;

-- Lock down EXECUTE grants on SECURITY DEFINER helpers (never callable by anon)
REVOKE ALL ON FUNCTION public.is_active_account() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_scout() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_opportunity_owner(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.scout_can_review_opportunity(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_approved_opportunity_access(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_connection_participant(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_connection_participant(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.shares_connection_with(UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_active_account() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_scout() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_opportunity_owner(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scout_can_review_opportunity(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_approved_opportunity_access(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_connection_participant(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_connection_participant(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.shares_connection_with(UUID) TO authenticated;

-- Safe non-PII views for cross-party display without ever exposing email/phone
CREATE OR REPLACE VIEW public.opportunity_public_owner_summary AS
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
  AND (auth.uid() IS NULL OR public.is_active_account());

REVOKE ALL ON public.opportunity_public_owner_summary FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.opportunity_public_owner_summary TO anon, authenticated;

-- Non-PII profile summary strictly for active connection counterparts
CREATE OR REPLACE VIEW public.connected_profile_summaries AS
SELECT
  p.id,
  p.full_name,
  p.role,
  p.organization,
  p.location,
  p.avatar_url
FROM public.profiles p
WHERE p.account_status = 'active'
  AND (
    (p.id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
    OR public.shares_connection_with(p.id)
  );

REVOKE ALL ON public.connected_profile_summaries FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.connected_profile_summaries TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. ENABLE ROW LEVEL SECURITY ON EVERY APPLICATION TABLE
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.owner_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scout_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunity_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunity_ai_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interest_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scout_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 3. PROFILES POLICIES (Strictly self or active admin — never cross-user PII)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_self_connected_or_admin" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_self_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "profiles_update_self_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_self_or_admin"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (
    (id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  )
  WITH CHECK (
    (id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  );

-- ----------------------------------------------------------------------------
-- 4. INVESTOR PROFILES POLICIES (Strictly private to active investor + admins)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "investor_profiles_select_self_or_admin" ON public.investor_profiles;
CREATE POLICY "investor_profiles_select_self_or_admin"
  ON public.investor_profiles FOR SELECT
  TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "investor_profiles_insert_self_or_admin" ON public.investor_profiles;
CREATE POLICY "investor_profiles_insert_self_or_admin"
  ON public.investor_profiles FOR INSERT
  TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND public.current_user_role() = 'investor')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "investor_profiles_update_self_or_admin" ON public.investor_profiles;
CREATE POLICY "investor_profiles_update_self_or_admin"
  ON public.investor_profiles FOR UPDATE
  TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  )
  WITH CHECK (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  );

-- ----------------------------------------------------------------------------
-- 5. OWNER PROFILES POLICIES
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "owner_profiles_select_authorized" ON public.owner_profiles;
CREATE POLICY "owner_profiles_select_authorized"
  ON public.owner_profiles FOR SELECT
  TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
    OR public.is_active_scout()
    OR public.shares_connection_with(user_id)
  );

DROP POLICY IF EXISTS "owner_profiles_insert_self_or_admin" ON public.owner_profiles;
CREATE POLICY "owner_profiles_insert_self_or_admin"
  ON public.owner_profiles FOR INSERT
  TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND public.current_user_role() = 'owner')
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "owner_profiles_update_self_or_admin" ON public.owner_profiles;
CREATE POLICY "owner_profiles_update_self_or_admin"
  ON public.owner_profiles FOR UPDATE
  TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  )
  WITH CHECK (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  );

-- ----------------------------------------------------------------------------
-- 6. SCOUT PROFILES POLICIES
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "scout_profiles_select_self_or_admin" ON public.scout_profiles;
CREATE POLICY "scout_profiles_select_self_or_admin"
  ON public.scout_profiles FOR SELECT
  TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "scout_profiles_manage_admin_only" ON public.scout_profiles;
CREATE POLICY "scout_profiles_manage_admin_only"
  ON public.scout_profiles FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 7. OPPORTUNITIES POLICIES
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

DROP POLICY IF EXISTS "opportunities_select_owner_scout_admin" ON public.opportunities;
CREATE POLICY "opportunities_select_owner_scout_admin"
  ON public.opportunities FOR SELECT
  TO authenticated
  USING (
    (owner_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
    OR (
      public.is_active_scout()
      AND (assigned_scout_id = auth.uid() OR status IN ('pending_review', 'needs_info', 'published'))
    )
  );

DROP POLICY IF EXISTS "opportunities_insert_owner_or_admin" ON public.opportunities;
CREATE POLICY "opportunities_insert_owner_or_admin"
  ON public.opportunities FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (
      owner_id = auth.uid()
      AND public.current_user_role() = 'owner'
      AND status IN ('draft', 'pending_review')
      AND verification_state = 'pending'
      AND assigned_scout_id IS NULL
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
      AND published_at IS NULL
      AND is_sample_data = FALSE
    )
  );

DROP POLICY IF EXISTS "opportunities_update_owner_or_admin" ON public.opportunities;
CREATE POLICY "opportunities_update_owner_or_admin"
  ON public.opportunities FOR UPDATE
  TO authenticated
  USING (
    (owner_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  )
  WITH CHECK (
    public.is_admin()
    OR (
      owner_id = auth.uid()
      AND public.is_active_account()
    )
  );

DROP POLICY IF EXISTS "opportunities_delete_draft_owner_or_admin" ON public.opportunities;
CREATE POLICY "opportunities_delete_draft_owner_or_admin"
  ON public.opportunities FOR DELETE
  TO authenticated
  USING (
    public.is_admin()
    OR (owner_id = auth.uid() AND status = 'draft' AND public.is_active_account())
  );

-- ----------------------------------------------------------------------------
-- 8. SAVED OPPORTUNITIES POLICIES
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "saved_opportunities_manage_own" ON public.saved_opportunities;
CREATE POLICY "saved_opportunities_manage_own"
  ON public.saved_opportunities FOR ALL
  TO authenticated
  USING (user_id = auth.uid() AND public.is_active_account())
  WITH CHECK (user_id = auth.uid() AND public.is_active_account());

-- ----------------------------------------------------------------------------
-- 9. OPPORTUNITY DOCUMENTS POLICIES (Strict Private Data Room Enforcement)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "opportunity_documents_select_authorized" ON public.opportunity_documents;
CREATE POLICY "opportunity_documents_select_authorized"
  ON public.opportunity_documents FOR SELECT
  TO authenticated
  USING (
    public.is_active_account()
    AND (
      public.is_opportunity_owner(opportunity_id)
      OR public.is_admin()
      OR public.scout_can_review_opportunity(opportunity_id)
      OR (
        access_level = 'public_preview'
        AND EXISTS (
          SELECT 1 FROM public.opportunities o
          WHERE o.id = opportunity_id AND o.status = 'published'
        )
      )
      OR (
        access_level = 'approved_only'
        AND public.has_approved_opportunity_access(opportunity_id)
      )
    )
  );

DROP POLICY IF EXISTS "opportunity_documents_insert_owner_or_admin" ON public.opportunity_documents;
CREATE POLICY "opportunity_documents_insert_owner_or_admin"
  ON public.opportunity_documents FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (
      uploaded_by = auth.uid()
      AND verification_state = 'pending'
      AND public.is_opportunity_owner(opportunity_id)
    )
  );

DROP POLICY IF EXISTS "opportunity_documents_update_owner_or_admin" ON public.opportunity_documents;
CREATE POLICY "opportunity_documents_update_owner_or_admin"
  ON public.opportunity_documents FOR UPDATE
  TO authenticated
  USING (public.is_opportunity_owner(opportunity_id) OR public.is_admin())
  WITH CHECK (public.is_opportunity_owner(opportunity_id) OR public.is_admin());

DROP POLICY IF EXISTS "opportunity_documents_delete_owner_or_admin" ON public.opportunity_documents;
CREATE POLICY "opportunity_documents_delete_owner_or_admin"
  ON public.opportunity_documents FOR DELETE
  TO authenticated
  USING (public.is_opportunity_owner(opportunity_id) OR public.is_admin());

-- ----------------------------------------------------------------------------
-- 10. AI ANALYSES POLICIES (Server-written; read scoped to role & status)
-- ----------------------------------------------------------------------------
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

DROP POLICY IF EXISTS "ai_analyses_select_owner_scout_admin_history" ON public.opportunity_ai_analyses;
CREATE POLICY "ai_analyses_select_owner_scout_admin_history"
  ON public.opportunity_ai_analyses FOR SELECT
  TO authenticated
  USING (
    public.is_opportunity_owner(opportunity_id)
    OR public.scout_can_review_opportunity(opportunity_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "ai_analyses_write_admin_only" ON public.opportunity_ai_analyses;
CREATE POLICY "ai_analyses_write_admin_only"
  ON public.opportunity_ai_analyses FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 11. INVESTOR INTEREST REQUESTS POLICIES
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "interest_requests_select_parties_or_admin" ON public.interest_requests;
CREATE POLICY "interest_requests_select_parties_or_admin"
  ON public.interest_requests FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_account()
      AND (investor_id = auth.uid() OR owner_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "interest_requests_insert_investor_only" ON public.interest_requests;
CREATE POLICY "interest_requests_insert_investor_only"
  ON public.interest_requests FOR INSERT
  TO authenticated
  WITH CHECK (
    investor_id = auth.uid()
    AND public.current_user_role() = 'investor'
    AND status = 'pending'
    AND owner_response_note IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = interest_requests.opportunity_id
        AND o.owner_id = interest_requests.owner_id
        AND o.status = 'published'
    )
  );

DROP POLICY IF EXISTS "interest_requests_update_investor_withdraw" ON public.interest_requests;
CREATE POLICY "interest_requests_update_investor_withdraw"
  ON public.interest_requests FOR UPDATE
  TO authenticated
  USING (
    investor_id = auth.uid()
    AND status = 'pending'
    AND public.is_active_account()
  )
  WITH CHECK (
    investor_id = auth.uid()
    AND status = 'withdrawn'
    AND public.is_active_account()
  );

DROP POLICY IF EXISTS "interest_requests_update_owner_decision" ON public.interest_requests;
CREATE POLICY "interest_requests_update_owner_decision"
  ON public.interest_requests FOR UPDATE
  TO authenticated
  USING (
    owner_id = auth.uid()
    AND status = 'pending'
    AND public.is_active_account()
  )
  WITH CHECK (
    owner_id = auth.uid()
    AND status IN ('accepted', 'declined')
    AND public.is_active_account()
  );

DROP POLICY IF EXISTS "interest_requests_manage_admin" ON public.interest_requests;
CREATE POLICY "interest_requests_manage_admin"
  ON public.interest_requests FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 12. CONNECTIONS POLICIES
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "connections_select_participants_or_admin" ON public.connections;
CREATE POLICY "connections_select_participants_or_admin"
  ON public.connections FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_account()
      AND (investor_id = auth.uid() OR owner_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "connections_insert_owner_or_admin" ON public.connections;
CREATE POLICY "connections_insert_owner_or_admin"
  ON public.connections FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR (
      owner_id = auth.uid()
      AND public.is_active_account()
      AND EXISTS (
        SELECT 1 FROM public.interest_requests ir
        WHERE ir.id = connections.interest_request_id
          AND ir.owner_id = auth.uid()
          AND ir.investor_id = connections.investor_id
          AND ir.opportunity_id = connections.opportunity_id
          AND ir.status = 'accepted'
      )
    )
  );

DROP POLICY IF EXISTS "connections_update_participants_or_admin" ON public.connections;
CREATE POLICY "connections_update_participants_or_admin"
  ON public.connections FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_account()
      AND (investor_id = auth.uid() OR owner_id = auth.uid())
    )
  )
  WITH CHECK (
    public.is_admin()
    OR (
      public.is_active_account()
      AND (investor_id = auth.uid() OR owner_id = auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- 13. MESSAGES & MESSAGE ATTACHMENTS POLICIES
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "messages_select_participants_or_admin" ON public.messages;
CREATE POLICY "messages_select_participants_or_admin"
  ON public.messages FOR SELECT
  TO authenticated
  USING (
    public.is_connection_participant(connection_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "messages_insert_active_participant" ON public.messages;
CREATE POLICY "messages_insert_active_participant"
  ON public.messages FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND read_at IS NULL
    AND public.is_active_connection_participant(connection_id)
  );

DROP POLICY IF EXISTS "messages_update_read_receipt_recipient" ON public.messages;
CREATE POLICY "messages_update_read_receipt_recipient"
  ON public.messages FOR UPDATE
  TO authenticated
  USING (
    public.is_connection_participant(connection_id)
    AND sender_id <> auth.uid()
  )
  WITH CHECK (
    public.is_connection_participant(connection_id)
    AND sender_id <> auth.uid()
  );

DROP POLICY IF EXISTS "message_attachments_select_participants_or_admin" ON public.message_attachments;
CREATE POLICY "message_attachments_select_participants_or_admin"
  ON public.message_attachments FOR SELECT
  TO authenticated
  USING (
    public.is_connection_participant(connection_id)
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "message_attachments_insert_active_participant" ON public.message_attachments;
CREATE POLICY "message_attachments_insert_active_participant"
  ON public.message_attachments FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND public.is_active_connection_participant(connection_id)
    AND EXISTS (
      SELECT 1 FROM public.messages m
      WHERE m.id = message_attachments.message_id
        AND m.connection_id = message_attachments.connection_id
        AND m.sender_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 14. NOTIFICATIONS POLICIES
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "notifications_select_own_or_admin" ON public.notifications;
CREATE POLICY "notifications_select_own_or_admin"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "notifications_update_own_read_state" ON public.notifications;
CREATE POLICY "notifications_update_own_read_state"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() AND public.is_active_account())
  WITH CHECK (user_id = auth.uid() AND public.is_active_account());

DROP POLICY IF EXISTS "notifications_insert_admin_only" ON public.notifications;
CREATE POLICY "notifications_insert_admin_only"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 15. SUBSCRIPTIONS & PAYMENT RECORDS POLICIES (Read-only for account owner;
--     writes exclusively via server-side verified payment webhooks / admins)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "subscriptions_select_own_or_admin" ON public.subscriptions;
CREATE POLICY "subscriptions_select_own_or_admin"
  ON public.subscriptions FOR SELECT
  TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "subscriptions_manage_admin_only" ON public.subscriptions;
CREATE POLICY "subscriptions_manage_admin_only"
  ON public.subscriptions FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "payment_records_select_own_or_admin" ON public.payment_records;
CREATE POLICY "payment_records_select_own_or_admin"
  ON public.payment_records FOR SELECT
  TO authenticated
  USING (
    (user_id = auth.uid() AND public.is_active_account())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "payment_records_manage_admin_only" ON public.payment_records;
CREATE POLICY "payment_records_manage_admin_only"
  ON public.payment_records FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 16. SCOUT ACTIVITIES & IMMUTABLE ADMIN AUDIT LOGS POLICIES
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "scout_activities_select_self_or_admin" ON public.scout_activities;
CREATE POLICY "scout_activities_select_self_or_admin"
  ON public.scout_activities FOR SELECT
  TO authenticated
  USING (
    (scout_id = auth.uid() AND public.is_active_scout())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "scout_activities_insert_active_scout_or_admin" ON public.scout_activities;
CREATE POLICY "scout_activities_insert_active_scout_or_admin"
  ON public.scout_activities FOR INSERT
  TO authenticated
  WITH CHECK (
    (scout_id = auth.uid() AND public.is_active_scout())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "admin_audit_logs_select_admin_only" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_select_admin_only"
  ON public.admin_audit_logs FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "admin_audit_logs_insert_admin_only" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_insert_admin_only"
  ON public.admin_audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin() AND actor_id = auth.uid());

-- Intentionally NO UPDATE or DELETE policies on public.admin_audit_logs
-- so audit logs remain append-only and tamper-resistant.
