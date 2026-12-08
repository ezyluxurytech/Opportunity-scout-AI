-- ============================================================================
-- OpportunityScout AI — Transactional RLS, Trigger, Grant & Storage Security Test Suite
-- Target: Supabase PostgreSQL project AFTER applying migrations 0001-0004
-- Safety:
--   1. Runs deterministic fixture collision preflight checks BEFORE inserting
--      any rows (aborts cleanly if any deterministic test ID/path exists).
--   2. Explicitly controls BOTH SQL role and request.jwt.claims at every
--      privileged setup and simulated-user transition (never relies on RESET ROLE
--      alone to clear JWT claims).
--   3. Wrapped in BEGIN ... ROLLBACK so ZERO test data persists.
--
-- How to execute (only after approving live Supabase setup):
--   Paste into Supabase SQL Editor (postgres role) and click "Run".
--   Every assertion raises an exception immediately if any security control fails.
--   Every negative security check validates the exact SQLSTATE (e.g. 42501)
--   or expected error message so unrelated SQL runtime errors can NEVER
--   falsely count as a passing test.
--   On success, the transaction prints NOTICE lines and rolls back cleanly.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  -- Deterministic test user UUIDs
  v_admin_id            UUID := '11111111-1111-4111-8111-111111111111';
  v_owner_a_id          UUID := '22222222-2222-4222-8222-222222222222';
  v_owner_b_id          UUID := '22222222-2222-4222-8222-222222222223';
  v_investor_a_id       UUID := '33333333-3333-4333-8333-333333333333';
  v_investor_b_id       UUID := '33333333-3333-4333-8333-333333333334';
  v_scout_id            UUID := '44444444-4444-4444-8444-444444444444';
  v_suspended_id        UUID := '55555555-5555-4555-8555-555555555555';
  v_wannabe_admin_id    UUID := '66666666-6666-4666-8666-666666666666';
  v_oauth_user_id       UUID := '77777777-7777-4777-8777-777777777777';
  v_oauth_inv_id        UUID := '77777777-7777-4777-8777-777777777778';
  v_oauth_expired_id    UUID := '77777777-7777-4777-8777-777777777779';
  v_oauth_active_id     UUID := '77777777-7777-4777-8777-77777777777a';
  v_linked_google_id    UUID := '77777777-7777-4777-8777-77777777777b';
  v_oauth_late_id       UUID := '77777777-7777-4777-8777-77777777777c';
  v_oauth_sub_id        UUID := '77777777-7777-4777-8777-77777777777d';
  v_oauth_conn_id       UUID := '77777777-7777-4777-8777-77777777777e';
  v_oauth_opp_id        UUID := '77777777-7777-4777-8777-77777777777f';
  v_oauth_custom_inv_id UUID := '77777777-7777-4777-8777-777777777780';

  -- Deterministic entity UUIDs
  v_opp_pub_id          UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  v_opp_draft_id        UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
  v_opp_queue_id        UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
  v_opp_oauth_id        UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
  v_doc_pub_id          UUID := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  v_doc_priv_id         UUID := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  v_doc_draft_id        UUID := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
  v_req_id              UUID := 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
  v_req_oauth_id        UUID := 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
  v_conn_id             UUID := 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
  v_conn_oauth_id       UUID := 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2';
  v_msg_id              UUID := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
  v_msg_oauth_id        UUID := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
  v_attach_id           UUID := 'ffffffff-ffff-4fff-8fff-fffffffffff1';
  v_sub_id              UUID := '99999999-9999-4999-8999-999999999991';
  v_sub_oauth_id        UUID := '99999999-9999-4999-8999-999999999995';
  v_pay_id              UUID := '99999999-9999-4999-8999-999999999992';
  v_pay_oauth_id        UUID := '99999999-9999-4999-8999-999999999996';
  v_notif_id            UUID := '99999999-9999-4999-8999-999999999993';
  v_audit_id            UUID := '99999999-9999-4999-8999-999999999994';

  -- Deterministic storage object paths (matching Migration 0003 path conventions)
  v_path_doc_pub        TEXT;
  v_path_doc_priv       TEXT;
  v_path_doc_draft      TEXT;
  v_path_msg_attach     TEXT;
  v_path_cover_pub      TEXT;
  v_path_avatar_pub     TEXT;

  -- Preflight UUID arrays
  v_all_user_ids        UUID[];
  v_all_opp_ids         UUID[];
  v_all_storage_paths   TEXT[];

  -- Runtime test helpers
  v_count               INTEGER;
  v_failed              BOOLEAN;
  v_has_anon_storage    BOOLEAN;
  v_role_out            public.account_role;
  v_private_tbl         TEXT;
  v_display_name        TEXT;
  v_public_summary      TEXT;
  v_privacy_mode        public.privacy_mode;
  v_opp_id_out          UUID;
  v_opp_title_out       TEXT;
  v_ai_summary_out      TEXT;
  v_ai_ver_out          INTEGER;
BEGIN
  -- --------------------------------------------------------------------------
  -- PRIVILEGED SETUP CONTEXT: Explicitly reset SQL role AND clear JWT claims
  -- so auth.uid() is guaranteed NULL before preflight checks and seeding.
  -- --------------------------------------------------------------------------
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);

  -- Build deterministic Storage object paths matching Migration 0003 rules:
  --   opportunity-documents: {opportunity_id}/{document_id}/{filename}
  --   message-attachments:   {connection_id}/{message_id}/{filename}
  --   opportunity-covers:    {owner_id}/{opportunity_id}/{filename}
  --   user-avatars:          {user_id}/{filename}
  v_path_doc_pub    := v_opp_pub_id::TEXT   || '/' || v_doc_pub_id::TEXT   || '/teaser.pdf';
  v_path_doc_priv   := v_opp_pub_id::TEXT   || '/' || v_doc_priv_id::TEXT  || '/financials.pdf';
  v_path_doc_draft  := v_opp_draft_id::TEXT || '/' || v_doc_draft_id::TEXT || '/secret.pdf';
  v_path_msg_attach := v_conn_id::TEXT      || '/' || v_msg_id::TEXT       || '/terms.pdf';
  v_path_cover_pub  := v_owner_a_id::TEXT   || '/' || v_opp_pub_id::TEXT   || '/cover.png';
  v_path_avatar_pub := v_owner_a_id::TEXT   || '/avatar.png';

  v_all_user_ids := ARRAY[
    v_admin_id, v_owner_a_id, v_owner_b_id, v_investor_a_id, v_investor_b_id,
    v_scout_id, v_suspended_id, v_wannabe_admin_id, v_oauth_user_id, v_oauth_inv_id,
    v_oauth_expired_id, v_oauth_active_id, v_linked_google_id, v_oauth_late_id,
    v_oauth_sub_id, v_oauth_conn_id, v_oauth_opp_id, v_oauth_custom_inv_id
  ];
  v_all_opp_ids := ARRAY[v_opp_pub_id, v_opp_draft_id, v_opp_queue_id, v_opp_oauth_id];
  v_all_storage_paths := ARRAY[
    v_path_doc_pub, v_path_doc_priv, v_path_doc_draft,
    v_path_msg_attach, v_path_cover_pub, v_path_avatar_pub
  ];

  -- --------------------------------------------------------------------------
  -- PREFLIGHT: DETERMINISTIC FIXTURE COLLISION DETECTION (Stage 2.3)
  -- Abort immediately if ANY deterministic test UUID, email, provider_id,
  -- payment reference, or storage path already exists in the target database.
  -- Never delete or overwrite pre-existing project data.
  -- --------------------------------------------------------------------------
  SELECT COUNT(*) INTO v_count
  FROM auth.users
  WHERE id = ANY(v_all_user_ids)
     OR email IN (
       'admin@test.local', 'owner.a@test.local', 'owner.b@test.local',
       'investor.a@test.local', 'investor.b@test.local', 'scout@test.local',
       'suspended@test.local', 'wannabe.admin@test.local',
       'oauth.owner@test.local', 'oauth.inv@test.local', 'oauth.old@test.local',
       'oauth.active@test.local', 'linked.google@test.local',
       'oauth.late@test.local', 'oauth.sub@test.local', 'oauth.conn@test.local',
       'oauth.opp@test.local', 'oauth.custom@test.local'
     );
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in auth.users (% existing row(s) match deterministic test UUIDs/emails). Aborting safely.', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM auth.identities
  WHERE user_id = ANY(v_all_user_ids)
     OR provider_id IN (
       'google-sub-owner', 'google-sub-inv', 'google-sub-expired',
       'google-sub-active', 'google-sub-linked', 'google-sub-late',
       'google-sub-sub', 'google-sub-conn', 'google-sub-opp', 'google-sub-custom'
     );
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in auth.identities (% existing row(s)). Aborting safely.', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.profiles WHERE id = ANY(v_all_user_ids);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.profiles (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.investor_profiles WHERE user_id = ANY(v_all_user_ids);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.investor_profiles (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.owner_profiles WHERE user_id = ANY(v_all_user_ids);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.owner_profiles (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.scout_profiles WHERE user_id = ANY(v_all_user_ids);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.scout_profiles (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.onboarding_role_claims WHERE user_id = ANY(v_all_user_ids);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.onboarding_role_claims (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.opportunities WHERE id = ANY(v_all_opp_ids);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.opportunities (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.saved_opportunities WHERE user_id = ANY(v_all_user_ids) OR opportunity_id = ANY(v_all_opp_ids);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.saved_opportunities (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.opportunity_documents WHERE id IN (v_doc_pub_id, v_doc_priv_id, v_doc_draft_id);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.opportunity_documents (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.opportunity_ai_analyses WHERE opportunity_id = ANY(v_all_opp_ids);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.opportunity_ai_analyses (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.interest_requests WHERE id IN (v_req_id, v_req_oauth_id);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.interest_requests (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.connections WHERE id IN (v_conn_id, v_conn_oauth_id);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.connections (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.messages WHERE id IN (v_msg_id, v_msg_oauth_id);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.messages (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.message_attachments WHERE id = v_attach_id;
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.message_attachments (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.subscriptions WHERE id IN (v_sub_id, v_sub_oauth_id);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.subscriptions (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.payment_records WHERE id IN (v_pay_id, v_pay_oauth_id) OR provider_reference IN ('PSK_TEST_001', 'PSK_TEST_OAUTH_002');
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.payment_records (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.notifications WHERE id = v_notif_id;
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.notifications (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.scout_activities WHERE scout_id = v_scout_id OR opportunity_id = ANY(v_all_opp_ids);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.scout_activities (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM public.admin_audit_logs WHERE id = v_audit_id;
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in public.admin_audit_logs (% row(s)).', v_count; END IF;

  SELECT COUNT(*) INTO v_count FROM storage.objects WHERE name = ANY(v_all_storage_paths);
  IF v_count <> 0 THEN RAISE EXCEPTION 'PREFLIGHT ABORT: Fixture collision in storage.objects (% row(s) match deterministic storage paths).', v_count; END IF;

  -- --------------------------------------------------------------------------
  -- 0. FIXTURE SEEDING (privileged postgres context; auth.uid() IS NULL)
  -- --------------------------------------------------------------------------
  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  VALUES
    (v_admin_id,            '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.local',         'x', NOW(), '{"provider":"email","providers":["email"]}'::jsonb,          '{"full_name":"Admin User","account_type":"investor"}'::jsonb, NOW(), NOW()),
    (v_owner_a_id,          '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner.a@test.local',       'x', NOW(), '{"provider":"email","providers":["email"]}'::jsonb,          '{"full_name":"Owner A","account_type":"owner"}'::jsonb, NOW(), NOW()),
    (v_owner_b_id,          '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner.b@test.local',       'x', NOW(), '{"provider":"email","providers":["email"]}'::jsonb,          '{"full_name":"Owner B","account_type":"owner"}'::jsonb, NOW(), NOW()),
    (v_investor_a_id,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'investor.a@test.local',    'x', NOW(), '{"provider":"email","providers":["email"]}'::jsonb,          '{"full_name":"Investor A","account_type":"investor"}'::jsonb, NOW(), NOW()),
    (v_investor_b_id,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'investor.b@test.local',    'x', NOW(), '{"provider":"email","providers":["email"]}'::jsonb,          '{"full_name":"Investor B","account_type":"investor"}'::jsonb, NOW(), NOW()),
    (v_scout_id,            '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'scout@test.local',         'x', NOW(), '{"provider":"email","providers":["email"]}'::jsonb,          '{"full_name":"Field Scout","account_type":"investor"}'::jsonb, NOW(), NOW()),
    (v_suspended_id,        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'suspended@test.local',     'x', NOW(), '{"provider":"email","providers":["email"]}'::jsonb,          '{"full_name":"Suspended User","account_type":"investor"}'::jsonb, NOW(), NOW()),
    -- Fresh Google OAuth users (no account_type metadata; minimal varying Google metadata)
    (v_oauth_user_id,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oauth.owner@test.local',   '',  NOW(), '{"provider":"google","providers":["google"]}'::jsonb,        '{"full_name":"Google OAuth Owner"}'::jsonb, NOW(), NOW()),
    (v_oauth_inv_id,        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oauth.inv@test.local',     '',  NOW(), '{"provider":"google","providers":["google"]}'::jsonb,        '{"name":"Google OAuth Investor"}'::jsonb, NOW(), NOW()),
    -- Expired Google OAuth user (>30m old, never completed onboarding)
    (v_oauth_expired_id,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oauth.old@test.local',     '',  NOW(), '{"provider":"google","providers":["google"]}'::jsonb,        '{"full_name":"Expired OAuth User"}'::jsonb, NOW() - INTERVAL '45 minutes', NOW() - INTERVAL '45 minutes'),
    -- Fresh Google OAuth user who already saved an opportunity
    (v_oauth_active_id,     '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oauth.active@test.local',  '',  NOW(), '{"provider":"google","providers":["google"]}'::jsonb,        '{"full_name":"Active OAuth User"}'::jsonb, NOW(), NOW()),
    -- Existing email investor who later linked a Google identity
    (v_linked_google_id,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'linked.google@test.local', 'x', NOW(), '{"provider":"email","providers":["email","google"]}'::jsonb, '{"full_name":"Email Linked Google","account_type":"investor"}'::jsonb, NOW(), NOW()),
    -- Account created 10m ago whose Google identity was linked >2m later (tests 2-min OAuth identity check)
    (v_oauth_late_id,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oauth.late@test.local',    '',  NOW(), '{"provider":"google","providers":["google"]}'::jsonb,        '{"full_name":"Late Linked Google"}'::jsonb, NOW() - INTERVAL '10 minutes', NOW() - INTERVAL '10 minutes'),
    -- Fresh Google OAuth users for activity-specific negative tests (subscriptions/payments, connections/messages, opportunities)
    (v_oauth_sub_id,        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oauth.sub@test.local',     '',  NOW(), '{"provider":"google","providers":["google"]}'::jsonb,        '{"full_name":"OAuth Subscribed"}'::jsonb, NOW(), NOW()),
    (v_oauth_conn_id,       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oauth.conn@test.local',    '',  NOW(), '{"provider":"google","providers":["google"]}'::jsonb,        '{"full_name":"OAuth Connected"}'::jsonb, NOW(), NOW()),
    (v_oauth_opp_id,        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oauth.opp@test.local',     '',  NOW(), '{"provider":"google","providers":["google"]}'::jsonb,        '{"full_name":"OAuth With Opp"}'::jsonb, NOW(), NOW()),
    -- Fresh Google OAuth user with customized investor_profiles data (tests F-07 preservation of non-empty investor profile)
    (v_oauth_custom_inv_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'oauth.custom@test.local',  '',  NOW(), '{"provider":"google","providers":["google"]}'::jsonb,        '{"full_name":"OAuth Custom Inv"}'::jsonb, NOW(), NOW());

  -- Seed realistic auth.identities rows mirroring Supabase Auth provider linkage
  INSERT INTO auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  VALUES
    (gen_random_uuid(), v_admin_id::TEXT,            v_admin_id,            jsonb_build_object('sub', v_admin_id::TEXT),         'email',  NOW(), NOW(), NOW()),
    (gen_random_uuid(), v_owner_a_id::TEXT,          v_owner_a_id,          jsonb_build_object('sub', v_owner_a_id::TEXT),       'email',  NOW(), NOW(), NOW()),
    (gen_random_uuid(), v_owner_b_id::TEXT,          v_owner_b_id,          jsonb_build_object('sub', v_owner_b_id::TEXT),       'email',  NOW(), NOW(), NOW()),
    (gen_random_uuid(), v_investor_a_id::TEXT,       v_investor_a_id,       jsonb_build_object('sub', v_investor_a_id::TEXT),    'email',  NOW(), NOW(), NOW()),
    (gen_random_uuid(), v_investor_b_id::TEXT,       v_investor_b_id,       jsonb_build_object('sub', v_investor_b_id::TEXT),    'email',  NOW(), NOW(), NOW()),
    (gen_random_uuid(), v_scout_id::TEXT,            v_scout_id,            jsonb_build_object('sub', v_scout_id::TEXT),         'email',  NOW(), NOW(), NOW()),
    (gen_random_uuid(), v_suspended_id::TEXT,        v_suspended_id,        jsonb_build_object('sub', v_suspended_id::TEXT),     'email',  NOW(), NOW(), NOW()),
    (gen_random_uuid(), 'google-sub-owner',          v_oauth_user_id,       jsonb_build_object('sub', 'google-sub-owner'),       'google', NOW(), NOW(), NOW()),
    (gen_random_uuid(), 'google-sub-inv',            v_oauth_inv_id,        jsonb_build_object('sub', 'google-sub-inv'),         'google', NOW(), NOW(), NOW()),
    (gen_random_uuid(), 'google-sub-expired',        v_oauth_expired_id,    jsonb_build_object('sub', 'google-sub-expired'),     'google', NOW() - INTERVAL '45 minutes', NOW() - INTERVAL '45 minutes', NOW() - INTERVAL '45 minutes'),
    (gen_random_uuid(), 'google-sub-active',         v_oauth_active_id,     jsonb_build_object('sub', 'google-sub-active'),      'google', NOW(), NOW(), NOW()),
    -- Email user who later linked Google has BOTH email and google identities
    (gen_random_uuid(), v_linked_google_id::TEXT,    v_linked_google_id,    jsonb_build_object('sub', v_linked_google_id::TEXT), 'email',  NOW(), NOW(), NOW()),
    (gen_random_uuid(), 'google-sub-linked',         v_linked_google_id,    jsonb_build_object('sub', 'google-sub-linked'),      'google', NOW(), NOW(), NOW()),
    -- Google identity created 10 minutes AFTER auth.users.created_at (fails 2-minute initial OAuth check)
    (gen_random_uuid(), 'google-sub-late',           v_oauth_late_id,       jsonb_build_object('sub', 'google-sub-late'),        'google', NOW(), NOW(), NOW()),
    (gen_random_uuid(), 'google-sub-sub',            v_oauth_sub_id,        jsonb_build_object('sub', 'google-sub-sub'),         'google', NOW(), NOW(), NOW()),
    (gen_random_uuid(), 'google-sub-conn',           v_oauth_conn_id,       jsonb_build_object('sub', 'google-sub-conn'),        'google', NOW(), NOW(), NOW()),
    (gen_random_uuid(), 'google-sub-opp',            v_oauth_opp_id,        jsonb_build_object('sub', 'google-sub-opp'),         'google', NOW(), NOW(), NOW()),
    (gen_random_uuid(), 'google-sub-custom',         v_oauth_custom_inv_id, jsonb_build_object('sub', 'google-sub-custom'),      'google', NOW(), NOW(), NOW());

  -- Verify handle_new_auth_user() properly provisioned owner accounts and owner_profiles
  SELECT COUNT(*) INTO v_count
  FROM public.profiles p
  JOIN public.owner_profiles op ON op.user_id = p.id
  WHERE p.id IN (v_owner_a_id, v_owner_b_id) AND p.role = 'owner';
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL [T0.0]: Owner self-signup via account_type=owner did not provision 2 owner profiles (got %)', v_count;
  END IF;

  -- Verify handle_new_auth_user() prevents self-signup as admin even when account_type=admin is supplied
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES (v_wannabe_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wannabe.admin@test.local', 'x', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"Wannabe","account_type":"admin"}'::jsonb, NOW(), NOW());

  SELECT COUNT(*) INTO v_count FROM public.profiles
  WHERE id = v_wannabe_admin_id AND role = 'investor';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T0.1]: Self-signup with metadata account_type=admin was not coerced to investor';
  END IF;

  -- Provision privileged roles & private owner PII fields (postgres role, auth.uid() IS NULL)
  UPDATE public.profiles SET role = 'admin', account_status = 'active' WHERE id = v_admin_id;
  UPDATE public.profiles SET role = 'scout', account_status = 'active' WHERE id = v_scout_id;
  UPDATE public.profiles SET account_status = 'suspended' WHERE id = v_suspended_id;
  UPDATE public.profiles
  SET phone = '+234-800-SECRET',
      organization = 'Confidential Holdings Ltd',
      bio = 'Private founder biography that must stay masked on protected listings.'
  WHERE id = v_owner_a_id;

  -- Customize investor_profiles for v_oauth_custom_inv_id so F-07 preservation can be verified in T8.15
  UPDATE public.investor_profiles
  SET firm_name = 'Custom Family Office'
  WHERE user_id = v_oauth_custom_inv_id;

  INSERT INTO public.scout_profiles (user_id, assigned_regions, assigned_sectors, is_active, supervisor_admin_id)
  VALUES (v_scout_id, ARRAY['East Africa'], ARRAY['Clean Energy'], TRUE, v_admin_id);

  -- Opportunities: 1 published (protected privacy mode), 1 private draft, 1 pending_review
  INSERT INTO public.opportunities (id, owner_id, title, category, sector, location, stage, status, verification_state, owner_privacy_mode, short_description, full_description)
  VALUES
    (v_opp_pub_id,   v_owner_a_id, 'Published Solar Grid', 'Business', 'Clean Energy', 'Nairobi, Kenya', 'Growth', 'published',      'verified', 'protected', 'Published solar mini-grid project', 'Full published solar mini-grid project details'),
    (v_opp_draft_id, v_owner_a_id, 'Secret Owner Draft',   'Ideas',    'FinTech',      'Lagos, Nigeria', 'Seed',   'draft',          'pending',  'protected', 'Private owner draft summary',       'Full private owner draft details'),
    (v_opp_queue_id, v_owner_b_id, 'Review Queue Deal',    'Business', 'Agriculture',  'Accra, Ghana',   'Early',  'pending_review', 'pending',  'protected', 'Pending review deal summary',       'Full pending review deal details');

  -- Saved opportunity for v_oauth_active_id (tests expanded saved_opportunities activity check)
  INSERT INTO public.saved_opportunities (user_id, opportunity_id)
  VALUES (v_oauth_active_id, v_opp_pub_id);

  -- Documents: exact Migration 0003 path convention {opportunity_id}/{document_id}/{filename}
  INSERT INTO public.opportunity_documents (id, opportunity_id, uploaded_by, title, access_level, storage_bucket, storage_path, mime_type, file_size_bytes)
  VALUES
    (v_doc_pub_id,   v_opp_pub_id,   v_owner_a_id, 'Teaser.pdf',      'public_preview', 'opportunity-documents', v_path_doc_pub,   'application/pdf', 1024),
    (v_doc_priv_id,  v_opp_pub_id,   v_owner_a_id, 'Financials.pdf',  'approved_only',  'opportunity-documents', v_path_doc_priv,  'application/pdf', 2048),
    (v_doc_draft_id, v_opp_draft_id, v_owner_a_id, 'DraftSecret.pdf', 'approved_only',  'opportunity-documents', v_path_doc_draft, 'application/pdf', 2048);

  -- Accepted interest request & active connection between Investor A and Owner A for Published Solar Grid
  INSERT INTO public.interest_requests (id, opportunity_id, investor_id, owner_id, indicative_ticket_range, intro_message, status)
  VALUES (v_req_id, v_opp_pub_id, v_investor_a_id, v_owner_a_id, '$250k - $500k', 'Interested in solar grid.', 'accepted');

  INSERT INTO public.connections (id, opportunity_id, interest_request_id, investor_id, owner_id, status)
  VALUES (v_conn_id, v_opp_pub_id, v_req_id, v_investor_a_id, v_owner_a_id, 'active');

  INSERT INTO public.messages (id, connection_id, sender_id, body)
  VALUES (v_msg_id, v_conn_id, v_investor_a_id, 'Confidential term sheet question');

  INSERT INTO public.message_attachments (id, message_id, connection_id, uploaded_by, storage_bucket, storage_path, file_name, mime_type, file_size_bytes)
  VALUES (v_attach_id, v_msg_id, v_conn_id, v_investor_a_id, 'message-attachments', v_path_msg_attach, 'terms.pdf', 'application/pdf', 1024);

  -- Subscription, Payment Record, Notification, Admin Audit Log
  INSERT INTO public.subscriptions (id, user_id, plan_code, status, provider)
  VALUES (v_sub_id, v_investor_a_id, 'investor_premium', 'active', 'paystack');

  INSERT INTO public.payment_records (id, user_id, subscription_id, provider, provider_reference, amount_minor, currency, status)
  VALUES (v_pay_id, v_investor_a_id, v_sub_id, 'paystack', 'PSK_TEST_001', 9900, 'USD', 'succeeded');

  INSERT INTO public.notifications (id, user_id, type, title, body)
  VALUES (v_notif_id, v_investor_a_id, 'interest_accepted', 'Request Accepted', 'Owner A approved your request');

  INSERT INTO public.admin_audit_logs (id, actor_id, actor_role, action, target_table, target_id)
  VALUES (v_audit_id, v_admin_id, 'admin', 'verify_opportunity', 'opportunities', v_opp_pub_id);

  -- AI Analysis fixtures: historical v1 (is_latest=FALSE) + current v2 (is_latest=TRUE) on published opp,
  -- plus latest v1 on private draft opp (anon & active investors must see strictly v2 on published opp)
  INSERT INTO public.opportunity_ai_analyses (opportunity_id, requested_by, version_number, is_latest, provider, model_name, summary, suggested_category)
  VALUES
    (v_opp_pub_id,   v_owner_a_id, 1, FALSE, 'openai', 'gpt-4o-mini', 'Historical superseded published AI summary', 'Clean Energy'),
    (v_opp_pub_id,   v_owner_a_id, 2, TRUE,  'openai', 'gpt-4o-mini', 'Public published opportunity AI summary',    'Clean Energy'),
    (v_opp_draft_id, v_owner_a_id, 1, TRUE,  'openai', 'gpt-4o-mini', 'Confidential draft AI summary',              'FinTech');

  -- Storage object fixtures across BOTH private and public buckets (Migration 0003 path conventions)
  INSERT INTO storage.objects (bucket_id, name, owner)
  VALUES
    ('opportunity-documents', v_path_doc_priv,   v_owner_a_id),
    ('opportunity-documents', v_path_doc_draft,  v_owner_a_id),
    ('message-attachments',   v_path_msg_attach, v_investor_a_id),
    ('opportunity-covers',    v_path_cover_pub,  v_owner_a_id),
    ('user-avatars',          v_path_avatar_pub, v_owner_a_id);

  -- --------------------------------------------------------------------------
  -- METADATA & SCHEMA SECURITY ASSERTIONS (privileged postgres context)
  -- --------------------------------------------------------------------------
  -- Verify public.opportunity_public_owner_summary exposes zero PII columns (F-05 / F-06)
  SELECT COUNT(*) INTO v_count
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'opportunity_public_owner_summary'
    AND column_name IN ('email', 'phone', 'avatar_url', 'account_status', 'role', 'owner_id');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T0.1b]: opportunity_public_owner_summary exposes % private/PII columns!', v_count;
  END IF;

  -- Verify security_barrier = true is enabled on opportunity_public_owner_summary (F-05)
  SELECT COUNT(*) INTO v_count
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'opportunity_public_owner_summary'
    AND 'security_barrier=true' = ANY(COALESCE(c.reloptions, ARRAY[]::TEXT[]));
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T0.1c]: opportunity_public_owner_summary is missing WITH (security_barrier = true)!';
  END IF;

  -- Verify legacy combined policies are absent in pg_policies (Stage 2.2)
  SELECT COUNT(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND policyname IN ('opportunities_select_published_public', 'ai_analyses_select_published_latest');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T0.1d]: Legacy combined public policies still exist in pg_policies (found %)!', v_count;
  END IF;

  -- Verify ZERO anon-applicable or PUBLIC-applicable policies in public schema reference revoked helper functions
  SELECT COUNT(*) INTO v_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND (roles && ARRAY['anon'::NAME, 'public'::NAME])
    AND (
      COALESCE(qual, '') ~* '(is_active_account|current_user_role|is_admin|is_active_scout|is_opportunity_owner|scout_can_review_opportunity|has_approved_opportunity_access|is_connection_participant|is_active_connection_participant|shares_connection_with|try_parse_uuid)\s*\('
      OR COALESCE(with_check, '') ~* '(is_active_account|current_user_role|is_admin|is_active_scout|is_opportunity_owner|scout_can_review_opportunity|has_approved_opportunity_access|is_connection_participant|is_active_connection_participant|shares_connection_with|try_parse_uuid)\s*\('
    );
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T0.1e]: Found % anon/public RLS policies referencing revoked helper functions!', v_count;
  END IF;

  -- Verify Storage bucket privacy, file size limits, and MIME restrictions (Migration 0003)
  SELECT COUNT(*) INTO v_count
  FROM storage.buckets
  WHERE (id = 'opportunity-documents' AND public = FALSE AND file_size_limit = 26214400 AND 'application/pdf' = ANY(allowed_mime_types))
     OR (id = 'message-attachments'   AND public = FALSE AND file_size_limit = 15728640 AND 'application/pdf' = ANY(allowed_mime_types))
     OR (id = 'opportunity-covers'    AND public = TRUE  AND file_size_limit = 5242880  AND 'image/png' = ANY(allowed_mime_types))
     OR (id = 'user-avatars'          AND public = TRUE  AND file_size_limit = 2097152  AND 'image/png' = ANY(allowed_mime_types));
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'FAIL [T0.1f]: Storage buckets do not match expected privacy/size/MIME configuration (matched % of 4)!', v_count;
  END IF;

  -- Record actual anon SELECT privilege on storage.objects BEFORE switching roles
  -- so T0.15 can cleanly distinguish table-privilege denial (42501) from RLS row filtering (0 rows)
  v_has_anon_storage := has_table_privilege('anon', 'storage.objects', 'SELECT');

  -- --------------------------------------------------------------------------
  -- TEST 0: ANONYMOUS (anon) — Permitted Public Browsing & Strict 42501 Isolation
  -- --------------------------------------------------------------------------
  -- Transition to simulated anon visitor: reset role, clear JWT claims, switch to anon
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  EXECUTE 'SET LOCAL ROLE anon';

  -- Anon CAN browse published opportunities without SQLSTATE 42501 permission denied
  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.opportunities;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION 'FAIL [T0.2]: Anonymous SELECT on public.opportunities failed with SQLSTATE 42501 (%): revoked helper leaked into anon RLS policy!', SQLERRM;
  END;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T0.2]: Anonymous user saw % opportunities (expected 1 published)', v_count;
  END IF;

  -- Verify anon receives strictly the published opportunity (never draft or pending_review)
  BEGIN
    SELECT id, title INTO v_opp_id_out, v_opp_title_out FROM public.opportunities;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION 'FAIL [T0.2b]: Anonymous SELECT of published opportunity fields failed with SQLSTATE 42501: %', SQLERRM;
  END;
  IF v_opp_id_out <> v_opp_pub_id OR v_opp_title_out <> 'Published Solar Grid' THEN
    RAISE EXCEPTION 'FAIL [T0.2b]: Anonymous user received unexpected opportunity (id=%, title=%)', v_opp_id_out, v_opp_title_out;
  END IF;

  -- Anon CAN read latest AI analysis on published opportunity without SQLSTATE 42501
  -- and CANNOT see historical (is_latest=FALSE) or draft AI analyses
  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.opportunity_ai_analyses;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION 'FAIL [T0.3]: Anonymous SELECT on public.opportunity_ai_analyses failed with SQLSTATE 42501 (%): revoked helper leaked into anon RLS policy!', SQLERRM;
  END;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T0.3]: Anonymous user saw % AI analyses (expected 1 published latest)', v_count;
  END IF;

  BEGIN
    SELECT version_number, summary INTO v_ai_ver_out, v_ai_summary_out FROM public.opportunity_ai_analyses;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION 'FAIL [T0.3b]: Anonymous SELECT of published AI analysis fields failed with SQLSTATE 42501: %', SQLERRM;
  END;
  IF v_ai_ver_out <> 2 OR v_ai_summary_out <> 'Public published opportunity AI summary' THEN
    RAISE EXCEPTION 'FAIL [T0.3b]: Anonymous user received non-latest or non-published AI analysis (v%, summary=%)', v_ai_ver_out, v_ai_summary_out;
  END IF;

  -- Anon CAN read non-PII public owner summary for published opportunity without SQLSTATE 42501
  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.opportunity_public_owner_summary;
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION 'FAIL [T0.4]: Anonymous SELECT on public.opportunity_public_owner_summary failed with SQLSTATE 42501: %', SQLERRM;
  END;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T0.4]: Anonymous user saw % public owner summaries (expected 1)', v_count;
  END IF;

  -- Protected owner summary MUST return exact masked display_name & redacted summary (zero PII leak)
  SELECT owner_privacy_mode, display_name, public_summary
  INTO v_privacy_mode, v_display_name, v_public_summary
  FROM public.opportunity_public_owner_summary
  WHERE opportunity_id = v_opp_pub_id;

  IF v_privacy_mode <> 'protected'
     OR v_display_name <> 'Protected Opportunity Owner'
     OR v_public_summary <> 'Owner identity and confidential documents unlock upon approved interest request.'
     OR v_display_name ILIKE '%owner.a%'
     OR v_display_name ILIKE '%Confidential Holdings%'
     OR COALESCE(v_public_summary, '') ILIKE '%Private founder%'
     OR COALESCE(v_public_summary, '') ILIKE '%800-SECRET%' THEN
    RAISE EXCEPTION 'FAIL [T0.4c]: Protected owner summary leaked identity/PII or failed masking (got display_name=%, summary=%)', v_display_name, v_public_summary;
  END IF;

  -- Anon MUST be denied EXECUTE on public.is_active_account() with SQLSTATE 42501
  v_failed := FALSE;
  BEGIN
    PERFORM public.is_active_account();
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T0.4b]: Anonymous user was allowed to execute public.is_active_account()!';
  END IF;

  -- Anon MUST be denied EXECUTE on public.complete_initial_account_type(TEXT) with SQLSTATE 42501
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T0.4d]: Anonymous user was allowed to execute public.complete_initial_account_type()!';
  END IF;

  -- Anon MUST fail with strict SQLSTATE 42501 (insufficient_privilege) on ALL 16 private tables
  FOREACH v_private_tbl IN ARRAY ARRAY[
    'profiles',
    'investor_profiles',
    'owner_profiles',
    'scout_profiles',
    'saved_opportunities',
    'opportunity_documents',
    'interest_requests',
    'connections',
    'messages',
    'message_attachments',
    'subscriptions',
    'payment_records',
    'notifications',
    'scout_activities',
    'admin_audit_logs',
    'onboarding_role_claims'
  ]
  LOOP
    v_failed := FALSE;
    BEGIN
      EXECUTE format('SELECT COUNT(*) FROM public.%I', v_private_tbl) INTO v_count;
    EXCEPTION WHEN insufficient_privilege THEN
      v_failed := TRUE;
    END;
    IF NOT v_failed THEN
      RAISE EXCEPTION 'FAIL [T0.5]: Anonymous user did not receive strict SQLSTATE 42501 on private table public.% (returned % rows)!', v_private_tbl, v_count;
    END IF;
  END LOOP;

  -- Anon MUST also fail with strict SQLSTATE 42501 on connected_profile_summaries view
  v_failed := FALSE;
  BEGIN
    SELECT COUNT(*) INTO v_count FROM public.connected_profile_summaries;
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T0.5b]: Anonymous user did not receive SQLSTATE 42501 on public.connected_profile_summaries!';
  END IF;

  -- Hardened Storage test (Stage 2.3): Explicitly distinguish table-privilege denial (42501)
  -- from RLS-enforced 0-row denial on private buckets, and verify public bucket visibility
  IF v_has_anon_storage THEN
    -- Table privilege exists (standard Supabase storage schema): RLS MUST hide all private objects
    BEGIN
      SELECT COUNT(*) INTO v_count
      FROM storage.objects
      WHERE bucket_id IN ('opportunity-documents', 'message-attachments')
        AND name = ANY(v_all_storage_paths);
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE EXCEPTION 'FAIL [T0.15]: Unexpected SQLSTATE 42501 on storage.objects despite anon SELECT privilege: %', SQLERRM;
    END;
    IF v_count <> 0 THEN
      RAISE EXCEPTION 'FAIL [T0.15]: Anonymous user accessed % private storage object(s)!', v_count;
    END IF;

    -- Anon CAN read ONLY the intended public bucket fixtures (opportunity-covers & user-avatars)
    SELECT COUNT(*) INTO v_count
    FROM storage.objects
    WHERE (bucket_id = 'opportunity-covers' AND name = v_path_cover_pub)
       OR (bucket_id = 'user-avatars' AND name = v_path_avatar_pub);
    IF v_count <> 2 THEN
      RAISE EXCEPTION 'FAIL [T0.15b]: Anonymous user saw % public storage fixture(s) (expected 2: cover + avatar)', v_count;
    END IF;
  ELSE
    -- Hardened storage.objects with no anon SELECT grant: MUST fail with exact SQLSTATE 42501
    v_failed := FALSE;
    BEGIN
      SELECT COUNT(*) INTO v_count
      FROM storage.objects
      WHERE bucket_id IN ('opportunity-documents', 'message-attachments');
    EXCEPTION WHEN insufficient_privilege THEN
      v_failed := TRUE;
    END;
    IF NOT v_failed THEN
      RAISE EXCEPTION 'FAIL [T0.15]: Anonymous user bypassed missing storage.objects SELECT privilege without SQLSTATE 42501!';
    END IF;
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 1: INVESTOR B (UNAPPROVED EMAIL INVESTOR) — Cross-User & Document Isolation
  -- --------------------------------------------------------------------------
  -- Transition to simulated authenticated user: Investor B
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_investor_b_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Can see published opportunity and public owner summary, cannot see Owner A draft or Owner B pending_review
  SELECT COUNT(*) INTO v_count FROM public.opportunities;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T1.1]: Unapproved Investor B saw % opportunities (expected 1 published)', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.opportunity_public_owner_summary;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T1.1b]: Active Investor B saw % public owner summaries (expected 1)', v_count;
  END IF;

  -- Active Investor B sees strictly 1 latest published AI analysis (never historical or draft)
  SELECT COUNT(*) INTO v_count FROM public.opportunity_ai_analyses;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T1.1c]: Active Investor B saw % AI analyses (expected 1 published latest)', v_count;
  END IF;

  -- Can see public_preview doc, CANNOT see approved_only doc or draft doc
  SELECT COUNT(*) INTO v_count FROM public.opportunity_documents;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T1.2]: Unapproved Investor B saw % docs (expected 1 public_preview)', v_count;
  END IF;

  -- Storage RLS: Unapproved Investor B sees 0 private opportunity-documents objects
  SELECT COUNT(*) INTO v_count
  FROM storage.objects
  WHERE bucket_id = 'opportunity-documents'
    AND name = ANY(v_all_storage_paths);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T1.3]: Unapproved Investor B accessed % private storage objects', v_count;
  END IF;

  -- Storage RLS: Investor B CANNOT upload into Owner A's private opportunity-documents folder (42501)
  v_failed := FALSE;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('opportunity-documents', v_opp_pub_id::TEXT || '/' || v_doc_priv_id::TEXT || '/unauthorized.pdf', v_investor_b_id);
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T1.3b]: Unapproved Investor B uploaded into Owner A private opportunity-documents folder!';
  END IF;

  -- Cross-user PII isolation: Investor B can ONLY see own profile row
  SELECT COUNT(*) INTO v_count FROM public.profiles;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T1.4]: Investor B saw % profiles (expected strictly 1 self)', v_count;
  END IF;

  -- Cannot read Investor A private connection, messages, or message attachments
  SELECT COUNT(*) INTO v_count FROM public.connections;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.5]: Investor B saw foreign connections'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.messages;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.6]: Investor B saw foreign messages'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.message_attachments;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.7]: Investor B saw foreign message attachments'; END IF;
  SELECT COUNT(*) INTO v_count FROM storage.objects WHERE bucket_id = 'message-attachments' AND name = v_path_msg_attach;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.8]: Investor B saw foreign message-attachment storage objects'; END IF;

  -- Cannot read Investor A subscriptions, payment records, or notifications
  SELECT COUNT(*) INTO v_count FROM public.subscriptions;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.9]: Investor B saw foreign subscriptions'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.payment_records;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.10]: Investor B saw foreign payment records'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.notifications;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.11]: Investor B saw foreign notifications'; END IF;

  -- --------------------------------------------------------------------------
  -- TEST 2: ROLE ESCALATION & UNAUTHORIZED FINANCIAL / AI WRITES (as Investor B)
  -- --------------------------------------------------------------------------
  v_failed := FALSE;
  BEGIN
    UPDATE public.profiles SET role = 'admin' WHERE id = v_investor_b_id;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot modify account role%' THEN
      RAISE EXCEPTION 'FAIL [T2.1]: Unexpected error message: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.1]: Investor B escalated own role to admin!';
  END IF;

  -- Direct UPDATE to role = 'owner' without onboarding RPC MUST ALSO FAIL
  v_failed := FALSE;
  BEGIN
    UPDATE public.profiles SET role = 'owner' WHERE id = v_investor_b_id;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot modify account role%' THEN
      RAISE EXCEPTION 'FAIL [T2.1b]: Unexpected error message: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.1b]: Investor B directly updated own role to owner without guarded RPC!';
  END IF;

  -- Existing zero-activity email investor MUST BE REJECTED by complete_initial_account_type('owner') (F-01)
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%already finalized for email-registered accounts%' THEN
      RAISE EXCEPTION 'FAIL [T2.1c]: Unexpected error for email investor onboarding attempt: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.1c]: Zero-activity email investor switched role to owner via onboarding RPC!';
  END IF;

  -- Financial & AI tables: browser-authenticated sessions have SELECT-only grants (strict 42501)
  v_failed := FALSE;
  BEGIN
    INSERT INTO public.subscriptions (user_id, plan_code, status, provider)
    VALUES (v_investor_b_id, 'investor_enterprise', 'active', 'manual');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.2]: Investor B forged own enterprise subscription!';
  END IF;

  v_failed := FALSE;
  BEGIN
    INSERT INTO public.payment_records (user_id, provider, provider_reference, amount_minor, status)
    VALUES (v_investor_b_id, 'manual', 'FORGED_REF', 0, 'succeeded');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.3]: Investor B forged a payment_record!';
  END IF;

  v_failed := FALSE;
  BEGIN
    INSERT INTO public.opportunity_ai_analyses (opportunity_id, requested_by, version_number, is_latest, provider, model_name, summary)
    VALUES (v_opp_pub_id, v_investor_b_id, 99, TRUE, 'openai', 'gpt-4o-mini', 'Forged analysis');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.3b]: Authenticated user inserted directly into opportunity_ai_analyses!';
  END IF;

  -- Investor B CANNOT submit an interest_request with a forged owner_id that does not own the opportunity
  v_failed := FALSE;
  BEGIN
    INSERT INTO public.interest_requests (opportunity_id, investor_id, owner_id, indicative_ticket_range, intro_message)
    VALUES (v_opp_pub_id, v_investor_b_id, v_owner_b_id, '$100k - $250k', 'Forged owner target check for solar deal.');
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE '%row-level security policy%' THEN
      RAISE EXCEPTION 'FAIL [T2.4]: Expected RLS policy denial, got: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.4]: Investor B inserted an interest_request with a mismatched owner_id!';
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 3: INVESTOR A (APPROVED) — Scoped Data Room, Messaging & Read-Receipt Integrity
  -- --------------------------------------------------------------------------
  -- Transition to simulated authenticated user: Investor A
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_investor_a_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Approved investor sees both public_preview and approved_only docs on published opp (still NOT draft doc)
  SELECT COUNT(*) INTO v_count FROM public.opportunity_documents;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL [T3.1]: Approved Investor A saw % docs (expected 2)', v_count;
  END IF;

  -- Approved investor sees authorized private storage file for published opp (still NOT draft file)
  SELECT COUNT(*) INTO v_count
  FROM storage.objects
  WHERE bucket_id = 'opportunity-documents'
    AND name = ANY(v_all_storage_paths);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T3.2]: Approved Investor A saw % storage docs (expected 1)', v_count;
  END IF;

  -- Approved investor sees own private message-attachments storage object
  SELECT COUNT(*) INTO v_count
  FROM storage.objects
  WHERE bucket_id = 'message-attachments'
    AND name = v_path_msg_attach;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T3.2b]: Approved Investor A saw % message-attachment storage objects (expected 1)', v_count;
  END IF;

  -- Sees own connection, message, attachment, and connected counterpart summary (without email/phone)
  SELECT COUNT(*) INTO v_count FROM public.messages WHERE connection_id = v_conn_id;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL [T3.3]: Investor A missing own connection message'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.connected_profile_summaries WHERE id = v_owner_a_id;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL [T3.4]: Investor A missing connected_profile_summaries for Owner A'; END IF;

  -- Cannot modify own subscription status (strict 42501 under F-04 SELECT-only grant)
  v_failed := FALSE;
  BEGIN
    UPDATE public.subscriptions SET plan_code = 'investor_enterprise' WHERE id = v_sub_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T3.5]: Investor A modified own subscription plan!';
  END IF;

  -- Investor A (existing email user with prior activity) MUST FAIL onboarding RPC to owner
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%already finalized%' AND SQLERRM NOT LIKE '%platform activity has started%' THEN
      RAISE EXCEPTION 'FAIL [T3.6]: Unexpected error message: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T3.6]: Active Investor A with existing platform activity switched role to owner!';
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 4: OWNER A & OWNER B — Governance, Role Lock, Storage Depth/Ownership & Onboarding Rejection
  -- --------------------------------------------------------------------------
  -- Transition to simulated authenticated user: Owner A
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Owner A cannot self-publish draft opportunity
  v_failed := FALSE;
  BEGIN
    UPDATE public.opportunities SET status = 'published' WHERE id = v_opp_draft_id;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%only administrators may publish or reject opportunities%' THEN
      RAISE EXCEPTION 'FAIL [T4.1]: Unexpected error message: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.1]: Owner A self-published a draft opportunity!';
  END IF;

  -- Owner A cannot mark own opportunity verification_state = verified
  v_failed := FALSE;
  BEGIN
    UPDATE public.opportunities SET verification_state = 'verified' WHERE id = v_opp_draft_id;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%opportunity review and governance fields are admin-controlled%' THEN
      RAISE EXCEPTION 'FAIL [T4.2]: Unexpected error message: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.2]: Owner A self-verified own opportunity!';
  END IF;

  -- Owner A (recipient of Investor A's message) CANNOT alter message body on read-receipt update
  v_failed := FALSE;
  BEGIN
    UPDATE public.messages SET body = 'TAMPERED TEXT', read_at = NOW() WHERE id = v_msg_id;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%Messages are immutable%' THEN
      RAISE EXCEPTION 'FAIL [T4.3]: Unexpected error message: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.3]: Message recipient tampered with sender message body!';
  END IF;

  -- Owner A CAN legally mark message as read_at without modifying body
  UPDATE public.messages SET read_at = NOW() WHERE id = v_msg_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T4.4]: Message recipient could not mark message read_at!';
  END IF;

  -- Owner A CANNOT directly downgrade own profile role to 'investor' via UPDATE public.profiles
  v_failed := FALSE;
  BEGIN
    UPDATE public.profiles SET role = 'investor' WHERE id = v_owner_a_id;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot modify account role%' THEN
      RAISE EXCEPTION 'FAIL [T4.4b]: Unexpected error on owner direct profile downgrade: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.4b]: Owner A directly changed own role to investor via profile update!';
  END IF;

  -- Existing Owner A MUST be rejected by onboarding RPC (both investor downgrade & owner replay)
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('investor');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot be modified for existing owner accounts%' THEN
      RAISE EXCEPTION 'FAIL [T4.5]: Unexpected error for owner downgrade attempt: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.5]: Existing Owner A was allowed to call complete_initial_account_type(investor)!';
  END IF;

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot be modified for existing owner accounts%' THEN
      RAISE EXCEPTION 'FAIL [T4.6]: Unexpected error for owner replay attempt: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.6]: Existing Owner A was allowed to replay complete_initial_account_type(owner)!';
  END IF;

  -- Storage path-depth & path-traversal checks (Migration 0003 requires >=2 folder segments & no '..')
  v_failed := FALSE;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('opportunity-documents', v_opp_pub_id::TEXT || '/flat-single-folder.pdf', v_owner_a_id);
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.7]: Storage RLS allowed single-folder opportunity-documents upload (must require {opp_id}/{doc_id}/{filename})!';
  END IF;

  v_failed := FALSE;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('opportunity-documents', v_opp_pub_id::TEXT || '/' || v_doc_pub_id::TEXT || '/../escape.pdf', v_owner_a_id);
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.7b]: Storage RLS allowed path-traversal (..) upload!';
  END IF;

  -- Transition to simulated authenticated user: Owner B (cross-owner Storage isolation check)
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_b_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  SELECT COUNT(*) INTO v_count
  FROM storage.objects
  WHERE bucket_id = 'opportunity-documents'
    AND name IN (v_path_doc_priv, v_path_doc_draft);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T4.7c]: Owner B read % private storage object(s) belonging to Owner A!', v_count;
  END IF;

  v_failed := FALSE;
  BEGIN
    INSERT INTO storage.objects (bucket_id, name, owner)
    VALUES ('opportunity-documents', v_opp_pub_id::TEXT || '/' || v_doc_pub_id::TEXT || '/hijack.pdf', v_owner_b_id);
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.7d]: Owner B uploaded into Owner A private opportunity-documents folder!';
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 5: SCOUT — Scoped Review Queue Access & Onboarding Rejection
  -- --------------------------------------------------------------------------
  -- Transition to simulated authenticated user: Scout
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_scout_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Scout sees published + pending_review (2), CANNOT see Owner A private draft
  SELECT COUNT(*) INTO v_count FROM public.opportunities;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL [T5.1]: Scout saw % opportunities (expected 2: published + pending_review)', v_count;
  END IF;

  -- Scout CANNOT see confidential document on private draft opportunity
  SELECT COUNT(*) INTO v_count FROM public.opportunity_documents WHERE id = v_doc_draft_id;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T5.2]: Scout accessed confidential document on a private owner draft!';
  END IF;

  -- Scout CANNOT read private messages
  SELECT COUNT(*) INTO v_count FROM public.messages;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T5.3]: Scout read private connection messages!';
  END IF;

  -- Scout CAN log scout activity
  INSERT INTO public.scout_activities (scout_id, opportunity_id, activity_type, summary)
  VALUES (v_scout_id, v_opp_queue_id, 'field_verification', 'Completed site check');

  -- Scout MUST be rejected by onboarding RPC
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot be modified for privileged roles%' THEN
      RAISE EXCEPTION 'FAIL [T5.4]: Unexpected error for scout onboarding attempt: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T5.4]: Scout was allowed to call complete_initial_account_type!';
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 6: SUSPENDED ACCOUNT LOCKOUT (Immediate DB-layer Denial)
  -- --------------------------------------------------------------------------
  -- Transition to simulated authenticated user: Suspended User
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_suspended_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Suspended user can read own profile status row (so UI/Express can show suspended notice)
  SELECT COUNT(*) INTO v_count FROM public.profiles WHERE id = v_suspended_id;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T6.1]: Suspended user could not read own status row';
  END IF;

  -- Suspended user CANNOT read opportunities, AI analyses, public owner summary, documents, or update own profile
  SELECT COUNT(*) INTO v_count FROM public.opportunities;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T6.2]: Suspended user read opportunities!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.opportunity_ai_analyses;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T6.2a]: Suspended user read published AI analyses!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.opportunity_public_owner_summary;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T6.2b]: Suspended user read public owner summary!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.opportunity_documents;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T6.3]: Suspended user read opportunity documents!'; END IF;

  UPDATE public.profiles SET full_name = 'Hacked' WHERE id = v_suspended_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T6.4]: Suspended user updated own profile!';
  END IF;

  -- Suspended user MUST be rejected by onboarding RPC
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%Account is not active%' THEN
      RAISE EXCEPTION 'FAIL [T6.5]: Unexpected error for suspended onboarding attempt: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T6.5]: Suspended user was allowed to call complete_initial_account_type!';
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 7: ADMINISTRATOR — Governance, Append-Only Audit Logs & Backend-Only Financial/AI Guards
  -- --------------------------------------------------------------------------
  -- Transition to simulated authenticated user: Administrator
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Admin sees all 3 core opportunities and can verify/publish pending_review deal
  SELECT COUNT(*) INTO v_count FROM public.opportunities;
  IF v_count <> 3 THEN RAISE EXCEPTION 'FAIL [T7.1]: Admin saw % opportunities (expected 3)', v_count; END IF;

  UPDATE public.opportunities
  SET status = 'published', verification_state = 'verified', reviewed_by = v_admin_id, reviewed_at = NOW(), published_at = NOW()
  WHERE id = v_opp_queue_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL [T7.2]: Admin could not approve/publish opportunity'; END IF;

  -- Admin CAN append new audit log
  INSERT INTO public.admin_audit_logs (actor_id, actor_role, action, target_table, target_id)
  VALUES (v_admin_id, 'admin', 'publish_opportunity', 'opportunities', v_opp_queue_id);

  -- Admin CANNOT tamper with or delete existing audit logs (strict 42501 grant denial)
  v_failed := FALSE;
  BEGIN
    UPDATE public.admin_audit_logs SET action = 'erased' WHERE id = v_audit_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T7.3]: Admin modified immutable audit log!';
  END IF;

  v_failed := FALSE;
  BEGIN
    DELETE FROM public.admin_audit_logs WHERE id = v_audit_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T7.4]: Admin deleted immutable audit log!';
  END IF;

  -- Browser-authenticated admin JWT CANNOT mutate financial or AI-analysis records (SELECT-only grants)
  v_failed := FALSE;
  BEGIN
    DELETE FROM public.payment_records WHERE id = v_pay_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T7.5]: Browser-authenticated admin deleted payment_records row!';
  END IF;

  v_failed := FALSE;
  BEGIN
    UPDATE public.payment_records SET status = 'refunded' WHERE id = v_pay_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T7.5b]: Browser-authenticated admin updated payment_records row!';
  END IF;

  v_failed := FALSE;
  BEGIN
    UPDATE public.opportunity_ai_analyses SET summary = 'Tampered' WHERE opportunity_id = v_opp_pub_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T7.5c]: Browser-authenticated admin updated opportunity_ai_analyses row!';
  END IF;

  -- Admin MUST be rejected by onboarding RPC
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot be modified for privileged roles%' THEN
      RAISE EXCEPTION 'FAIL [T7.6]: Unexpected error for admin onboarding attempt: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T7.6]: Admin was allowed to call complete_initial_account_type!';
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 8: HARDENED ONE-TIME GOOGLE OAUTH ONBOARDING RPC (Migration 0004 Stage 2.3)
  -- --------------------------------------------------------------------------
  -- Transition to simulated authenticated user: fresh Google OAuth user (v_oauth_user_id)
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_user_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Must reject privileged target roles ('admin', 'scout') with exact error message
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('admin');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%Only investor or owner is permitted%' THEN
      RAISE EXCEPTION 'FAIL [T8.1]: Unexpected error message: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.1]: Onboarding RPC accepted admin role!';
  END IF;

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('scout');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%Only investor or owner is permitted%' THEN
      RAISE EXCEPTION 'FAIL [T8.2]: Unexpected error message: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.2]: Onboarding RPC accepted scout role!';
  END IF;

  -- Must reject direct INSERT, UPDATE, and DELETE on public.onboarding_role_claims (strict 42501)
  v_failed := FALSE;
  BEGIN
    INSERT INTO public.onboarding_role_claims (user_id, claimed_role)
    VALUES (v_oauth_user_id, 'owner');
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.3]: Authenticated user inserted directly into onboarding_role_claims!';
  END IF;

  v_failed := FALSE;
  BEGIN
    UPDATE public.onboarding_role_claims SET consumed_at = NULL WHERE user_id = v_oauth_user_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.3b]: Authenticated user updated onboarding_role_claims directly!';
  END IF;

  v_failed := FALSE;
  BEGIN
    DELETE FROM public.onboarding_role_claims WHERE user_id = v_oauth_user_id;
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.3c]: Authenticated user deleted onboarding_role_claims directly!';
  END IF;

  -- Fresh OAuth user CAN finalize initial account type to 'owner' exactly once
  SELECT public.complete_initial_account_type('owner') INTO v_role_out;
  IF v_role_out <> 'owner' THEN
    RAISE EXCEPTION 'FAIL [T8.4]: Onboarding RPC did not return owner (got %)', v_role_out;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.owner_profiles WHERE user_id = v_oauth_user_id;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T8.5]: Onboarding RPC did not create owner_profiles row';
  END IF;

  -- F-07: Untouched auto-created empty investor_profiles row MUST have been cleaned up on conversion
  SELECT COUNT(*) INTO v_count FROM public.investor_profiles WHERE user_id = v_oauth_user_id;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T8.5b]: Stale empty investor_profiles row remained after owner conversion!';
  END IF;

  -- Repeat onboarding attempt (to 'investor' OR 'owner') MUST FAIL
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('investor');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot be modified for existing owner accounts%'
       AND SQLERRM NOT LIKE '%already been finalized%' THEN
      RAISE EXCEPTION 'FAIL [T8.6]: Unexpected error on repeat onboarding (investor): %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.6]: Onboarding RPC permitted changing role after lock!';
  END IF;

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot be modified for existing owner accounts%'
       AND SQLERRM NOT LIKE '%already been finalized%' THEN
      RAISE EXCEPTION 'FAIL [T8.6b]: Unexpected error on repeat onboarding (owner): %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.6b]: Onboarding RPC permitted repeat owner invocation!';
  END IF;

  -- F-02 & Stage 2.3 Context Fix (T8.7):
  -- Transition cleanly to privileged postgres context: BOTH reset SQL role AND
  -- explicitly clear request.jwt.claims so auth.uid() IS NULL before privileged
  -- inspection and administrative demotion (prevents stale OAuth JWT leakage).
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);

  SELECT COUNT(*) INTO v_count
  FROM public.onboarding_role_claims
  WHERE user_id = v_oauth_user_id
    AND claimed_role = 'owner'
    AND consumed_at IS NOT NULL;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T8.7]: Onboarding claim was not marked consumed_at IS NOT NULL in same transaction!';
  END IF;

  -- Privileged administrative demotion back to 'investor' (succeeds cleanly because auth.uid() IS NULL)
  UPDATE public.profiles SET role = 'investor' WHERE id = v_oauth_user_id;

  -- Restore simulated authenticated user context for v_oauth_user_id and verify 0ms replay prevention
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_user_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_failed := FALSE;
  BEGIN
    UPDATE public.profiles SET role = 'owner' WHERE id = v_oauth_user_id;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%cannot modify account role%' THEN
      RAISE EXCEPTION 'FAIL [T8.7b]: Unexpected error on post-consumption replay attempt: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.7b]: Consumed onboarding claim was replayed after admin demotion!';
  END IF;

  -- Fresh Google OAuth user (minimal metadata) CAN finalize initial account type as 'investor'
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_inv_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  SELECT public.complete_initial_account_type('investor') INTO v_role_out;
  IF v_role_out <> 'investor' THEN
    RAISE EXCEPTION 'FAIL [T8.8]: Fresh OAuth user could not finalize initial account type as investor (got %)', v_role_out;
  END IF;

  -- That same user CANNOT subsequently switch to 'owner'
  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%already been finalized%' THEN
      RAISE EXCEPTION 'FAIL [T8.8b]: Unexpected error when finalized OAuth investor attempted switch to owner: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.8b]: OAuth user who chose investor was later allowed to switch to owner!';
  END IF;

  -- Existing email user who later linked a Google identity MUST BE REJECTED (F-01)
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_linked_google_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%already finalized for email-registered accounts%' THEN
      RAISE EXCEPTION 'FAIL [T8.9]: Unexpected error for email+linked-Google account: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.9]: Email investor who linked Google was allowed to switch to owner!';
  END IF;

  -- Expired (>30 minutes old) Google OAuth account MUST BE REJECTED (F-01)
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_expired_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%onboarding window has expired%' THEN
      RAISE EXCEPTION 'FAIL [T8.10]: Unexpected error for expired OAuth account: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.10]: Expired (>30m) Google OAuth user was allowed to switch to owner!';
  END IF;

  -- Account whose Google identity was linked >2 minutes after auth.users.created_at MUST BE REJECTED
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_late_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%Only newly created OAuth accounts%' THEN
      RAISE EXCEPTION 'FAIL [T8.10b]: Unexpected error for late-linked Google identity: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.10b]: Account with late-linked (>2m) Google identity bypassed initial OAuth check!';
  END IF;

  -- Fresh Google OAuth user who already saved an opportunity MUST BE REJECTED (saved_opportunities)
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_active_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%platform activity has started%' THEN
      RAISE EXCEPTION 'FAIL [T8.11]: Unexpected error for OAuth user with saved opportunity: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.11]: OAuth user with saved_opportunities activity was allowed to switch to owner!';
  END IF;

  -- Privileged setup (cleared JWT claims) for activity-specific OAuth negative tests T8.12 - T8.14
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);

  INSERT INTO public.subscriptions (id, user_id, plan_code, status, provider)
  VALUES (v_sub_oauth_id, v_oauth_sub_id, 'investor_premium', 'active', 'paystack');
  INSERT INTO public.payment_records (id, user_id, subscription_id, provider, provider_reference, amount_minor, currency, status)
  VALUES (v_pay_oauth_id, v_oauth_sub_id, v_sub_oauth_id, 'paystack', 'PSK_TEST_OAUTH_002', 9900, 'USD', 'succeeded');

  INSERT INTO public.interest_requests (id, opportunity_id, investor_id, owner_id, indicative_ticket_range, intro_message, status)
  VALUES (v_req_oauth_id, v_opp_pub_id, v_oauth_conn_id, v_owner_a_id, '$100k - $250k', 'OAuth connection activity test.', 'accepted');
  INSERT INTO public.connections (id, opportunity_id, interest_request_id, investor_id, owner_id, status)
  VALUES (v_conn_oauth_id, v_opp_pub_id, v_req_oauth_id, v_oauth_conn_id, v_owner_a_id, 'active');
  INSERT INTO public.messages (id, connection_id, sender_id, body)
  VALUES (v_msg_oauth_id, v_conn_oauth_id, v_oauth_conn_id, 'OAuth message activity test.');

  INSERT INTO public.opportunities (id, owner_id, title, category, sector, location, stage, status, verification_state, short_description, full_description)
  VALUES (v_opp_oauth_id, v_oauth_opp_id, 'OAuth Activity Draft', 'Ideas', 'Clean Energy', 'Kigali, Rwanda', 'Seed', 'draft', 'pending', 'Draft opportunity activity test', 'Full draft opportunity activity test details');

  -- T8.12: Fresh OAuth user with subscriptions/payment_records MUST BE REJECTED
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_sub_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%platform activity has started%' THEN
      RAISE EXCEPTION 'FAIL [T8.12]: Unexpected error for OAuth user with subscription/payment: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.12]: OAuth user with subscriptions/payment_records was allowed to switch to owner!';
  END IF;

  -- T8.13: Fresh OAuth user with interest_requests/connections/messages MUST BE REJECTED
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_conn_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%platform activity has started%' THEN
      RAISE EXCEPTION 'FAIL [T8.13]: Unexpected error for OAuth user with connection/message: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.13]: OAuth user with connections/messages was allowed to switch to owner!';
  END IF;

  -- T8.14: Fresh OAuth user with opportunities MUST BE REJECTED
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_opp_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  v_failed := FALSE;
  BEGIN
    PERFORM public.complete_initial_account_type('owner');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%platform activity has started%' THEN
      RAISE EXCEPTION 'FAIL [T8.14]: Unexpected error for OAuth user with opportunity: %', SQLERRM;
    END IF;
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T8.14]: OAuth user with opportunities activity was allowed to switch to owner!';
  END IF;

  -- T8.15: F-07 safety — customized investor_profiles data MUST BE PRESERVED on conversion
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_oauth_custom_inv_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  SELECT public.complete_initial_account_type('owner') INTO v_role_out;
  IF v_role_out <> 'owner' THEN
    RAISE EXCEPTION 'FAIL [T8.15]: Eligible OAuth user with customized investor profile failed conversion (got %)', v_role_out;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM public.investor_profiles
  WHERE user_id = v_oauth_custom_inv_id
    AND firm_name = 'Custom Family Office';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T8.15b]: User-entered investor_profiles data was unexpectedly deleted during owner conversion!';
  END IF;

  -- Clean privileged context before completing transaction & rolling back all fixtures
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  RAISE NOTICE 'ALL OPPORTUNITYSCOUT AI RLS, GRANT, TRIGGER, ONBOARDING & STORAGE SECURITY TESTS PASSED (rolling back fixture data).';
END $$;

ROLLBACK;
