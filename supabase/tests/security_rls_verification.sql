-- ============================================================================
-- OpportunityScout AI — Transactional RLS, Trigger & Storage Security Test Suite
-- Target: Fresh Supabase PostgreSQL project AFTER applying migrations 0001-0003
-- Safety: Wrapped in BEGIN ... ROLLBACK so ZERO test data persists.
--
-- How to execute (only after approving live Supabase setup):
--   Paste into Supabase SQL Editor (postgres role) and click "Run".
--   Every assertion raises an exception immediately if any security control fails.
--   On success, the transaction prints NOTICE lines and rolls back cleanly.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  -- Deterministic test user UUIDs
  v_admin_id      UUID := '11111111-1111-4111-8111-111111111111';
  v_owner_a_id    UUID := '22222222-2222-4222-8222-222222222222';
  v_owner_b_id    UUID := '22222222-2222-4222-8222-222222222223';
  v_investor_a_id UUID := '33333333-3333-4333-8333-333333333333';
  v_investor_b_id UUID := '33333333-3333-4333-8333-333333333334';
  v_scout_id      UUID := '44444444-4444-4444-8444-444444444444';
  v_suspended_id  UUID := '55555555-5555-4555-8555-555555555555';

  -- Deterministic entity UUIDs
  v_opp_pub_id    UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  v_opp_draft_id  UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
  v_opp_queue_id  UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
  v_doc_pub_id    UUID := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  v_doc_priv_id   UUID := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  v_doc_draft_id  UUID := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
  v_req_id        UUID := 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
  v_conn_id       UUID := 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
  v_msg_id        UUID := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
  v_attach_id     UUID := 'ffffffff-ffff-4fff-8fff-fffffffffff1';
  v_sub_id        UUID := '99999999-9999-4999-8999-999999999991';
  v_pay_id        UUID := '99999999-9999-4999-8999-999999999992';
  v_notif_id      UUID := '99999999-9999-4999-8999-999999999993';
  v_audit_id      UUID := '99999999-9999-4999-8999-999999999994';

  v_count         INTEGER;
  v_failed        BOOLEAN;
BEGIN
  -- --------------------------------------------------------------------------
  -- 0. FIXTURE SEEDING (runs as postgres / migration owner before role switch)
  -- --------------------------------------------------------------------------
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_admin_id,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin@test.local',      'x', NOW(), '{"full_name":"Admin User","account_type":"investor"}'::jsonb, NOW(), NOW()),
    (v_owner_a_id,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner.a@test.local',    'x', NOW(), '{"full_name":"Owner A","account_type":"owner"}'::jsonb, NOW(), NOW()),
    (v_owner_b_id,    '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner.b@test.local',    'x', NOW(), '{"full_name":"Owner B","account_type":"owner"}'::jsonb, NOW(), NOW()),
    (v_investor_a_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'investor.a@test.local', 'x', NOW(), '{"full_name":"Investor A","account_type":"investor"}'::jsonb, NOW(), NOW()),
    (v_investor_b_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'investor.b@test.local', 'x', NOW(), '{"full_name":"Investor B","account_type":"investor"}'::jsonb, NOW(), NOW()),
    (v_scout_id,      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'scout@test.local',      'x', NOW(), '{"full_name":"Field Scout","account_type":"investor"}'::jsonb, NOW(), NOW()),
    (v_suspended_id,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'suspended@test.local',  'x', NOW(), '{"full_name":"Suspended User","account_type":"investor"}'::jsonb, NOW(), NOW());

  -- Verify handle_new_auth_user() properly provisioned owner accounts and owner_profiles
  SELECT COUNT(*) INTO v_count
  FROM public.profiles p
  JOIN public.owner_profiles op ON op.user_id = p.id
  WHERE p.id IN (v_owner_a_id, v_owner_b_id) AND p.role = 'owner';
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL [T0.0]: Owner self-signup via account_type=owner did not provision 2 owner profiles (got %)', v_count;
  END IF;

  -- Verify handle_new_auth_user() prevents self-signup as admin even when account_type=admin is supplied
  INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
  VALUES ('66666666-6666-4666-8666-666666666666', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wannabe.admin@test.local', 'x', NOW(), '{"full_name":"Wannabe","account_type":"admin"}'::jsonb, NOW(), NOW());

  SELECT COUNT(*) INTO v_count FROM public.profiles
  WHERE id = '66666666-6666-4666-8666-666666666666' AND role = 'investor';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T0.1]: Self-signup with metadata account_type=admin was not coerced to investor';
  END IF;

  -- Provision privileged roles server-side (postgres role)
  UPDATE public.profiles SET role = 'admin', account_status = 'active' WHERE id = v_admin_id;
  UPDATE public.profiles SET role = 'scout', account_status = 'active' WHERE id = v_scout_id;
  UPDATE public.profiles SET account_status = 'suspended' WHERE id = v_suspended_id;

  INSERT INTO public.scout_profiles (user_id, assigned_regions, assigned_sectors, is_active, supervisor_admin_id)
  VALUES (v_scout_id, ARRAY['East Africa'], ARRAY['Clean Energy'], TRUE, v_admin_id);

  -- Opportunities: 1 published, 1 private draft, 1 pending_review (all short_description >= 10 chars)
  INSERT INTO public.opportunities (id, owner_id, title, category, sector, location, stage, status, verification_state, short_description, full_description)
  VALUES
    (v_opp_pub_id,   v_owner_a_id, 'Published Solar Grid', 'Business', 'Clean Energy', 'Nairobi, Kenya', 'Growth', 'published', 'verified', 'Published solar mini-grid project', 'Full published solar mini-grid project details'),
    (v_opp_draft_id, v_owner_a_id, 'Secret Owner Draft',   'Ideas',    'FinTech',      'Lagos, Nigeria', 'Seed',   'draft',     'pending',  'Private owner draft summary',       'Full private owner draft details'),
    (v_opp_queue_id, v_owner_b_id, 'Review Queue Deal',    'Business', 'Agriculture',  'Accra, Ghana',   'Early',  'pending_review', 'pending', 'Pending review deal summary', 'Full pending review deal details');

  -- Documents: public preview on published, approved_only on published, approved_only on private draft
  INSERT INTO public.opportunity_documents (id, opportunity_id, uploaded_by, title, access_level, storage_bucket, storage_path, mime_type, file_size_bytes)
  VALUES
    (v_doc_pub_id,   v_opp_pub_id,   v_owner_a_id, 'Teaser.pdf',       'public_preview', 'opportunity-documents', v_opp_pub_id::TEXT || '/teaser.pdf',     'application/pdf', 1024),
    (v_doc_priv_id,  v_opp_pub_id,   v_owner_a_id, 'Financials.pdf',   'approved_only',  'opportunity-documents', v_opp_pub_id::TEXT || '/financials.pdf', 'application/pdf', 2048),
    (v_doc_draft_id, v_opp_draft_id, v_owner_a_id, 'DraftSecret.pdf',  'approved_only',  'opportunity-documents', v_opp_draft_id::TEXT || '/secret.pdf',   'application/pdf', 2048);

  -- Accepted interest request & active connection between Investor A and Owner A for Published Solar Grid
  INSERT INTO public.interest_requests (id, opportunity_id, investor_id, owner_id, indicative_ticket_range, intro_message, status)
  VALUES (v_req_id, v_opp_pub_id, v_investor_a_id, v_owner_a_id, '$250k - $500k', 'Interested in solar grid.', 'accepted');

  INSERT INTO public.connections (id, opportunity_id, interest_request_id, investor_id, owner_id, status)
  VALUES (v_conn_id, v_opp_pub_id, v_req_id, v_investor_a_id, v_owner_a_id, 'active');

  INSERT INTO public.messages (id, connection_id, sender_id, body)
  VALUES (v_msg_id, v_conn_id, v_investor_a_id, 'Confidential term sheet question');

  INSERT INTO public.message_attachments (id, message_id, connection_id, uploaded_by, storage_bucket, storage_path, file_name, mime_type, file_size_bytes)
  VALUES (v_attach_id, v_msg_id, v_conn_id, v_investor_a_id, 'message-attachments', v_conn_id::TEXT || '/' || v_msg_id::TEXT || '/terms.pdf', 'terms.pdf', 'application/pdf', 1024);

  -- Subscription, Payment Record, Notification, Admin Audit Log
  INSERT INTO public.subscriptions (id, user_id, plan_code, status, provider)
  VALUES (v_sub_id, v_investor_a_id, 'investor_premium', 'active', 'paystack');

  INSERT INTO public.payment_records (id, user_id, subscription_id, provider, provider_reference, amount_minor, currency, status)
  VALUES (v_pay_id, v_investor_a_id, v_sub_id, 'paystack', 'PSK_TEST_001', 9900, 'USD', 'succeeded');

  INSERT INTO public.notifications (id, user_id, type, title, body)
  VALUES (v_notif_id, v_investor_a_id, 'interest_accepted', 'Request Accepted', 'Owner A approved your request');

  INSERT INTO public.admin_audit_logs (id, actor_id, actor_role, action, target_table, target_id)
  VALUES (v_audit_id, v_admin_id, 'admin', 'verify_opportunity', 'opportunities', v_opp_pub_id);

  -- AI Analysis fixtures: 1 latest on published opportunity, 1 latest on private draft
  INSERT INTO public.opportunity_ai_analyses (opportunity_id, requested_by, version_number, is_latest, provider, model_name, summary, suggested_category)
  VALUES
    (v_opp_pub_id,   v_owner_a_id, 1, TRUE, 'openai', 'gpt-4o-mini', 'Public published opportunity AI summary', 'Clean Energy'),
    (v_opp_draft_id, v_owner_a_id, 1, TRUE, 'openai', 'gpt-4o-mini', 'Confidential draft AI summary',          'FinTech');

  -- Storage object fixtures
  INSERT INTO storage.objects (bucket_id, name, owner)
  VALUES
    ('opportunity-documents', v_opp_pub_id::TEXT || '/financials.pdf', v_owner_a_id),
    ('opportunity-documents', v_opp_draft_id::TEXT || '/secret.pdf',   v_owner_a_id),
    ('message-attachments',   v_conn_id::TEXT || '/' || v_msg_id::TEXT || '/terms.pdf', v_investor_a_id);

  -- --------------------------------------------------------------------------
  -- TEST 0: ANONYMOUS (anon) — Permitted Public Browsing & Strict Private Isolation
  -- --------------------------------------------------------------------------
  PERFORM set_config('request.jwt.claims', '{}', TRUE);
  EXECUTE 'SET LOCAL ROLE anon';

  -- Anon CAN browse published opportunities (must not fail with permission denied on is_active_account)
  SELECT COUNT(*) INTO v_count FROM public.opportunities;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T0.2]: Anonymous user saw % opportunities (expected 1 published)', v_count;
  END IF;

  -- Anon CAN read latest AI analysis on published opportunity, CANNOT see draft AI analysis
  SELECT COUNT(*) INTO v_count FROM public.opportunity_ai_analyses;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T0.3]: Anonymous user saw % AI analyses (expected 1 published latest)', v_count;
  END IF;

  -- Anon CAN read non-PII public owner summary for published opportunity
  SELECT COUNT(*) INTO v_count FROM public.opportunity_public_owner_summary;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T0.4]: Anonymous user saw % public owner summaries (expected 1)', v_count;
  END IF;

  -- Anon CANNOT access private profiles, documents, interest requests, connections, messages, payments, notifications, or audit logs
  SELECT COUNT(*) INTO v_count FROM public.profiles;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.5]: Anonymous user accessed private profiles!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.opportunity_documents;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.6]: Anonymous user accessed opportunity documents!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.interest_requests;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.7]: Anonymous user accessed interest requests!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.connections;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.8]: Anonymous user accessed private connections!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.messages;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.9]: Anonymous user accessed private messages!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.message_attachments;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.10]: Anonymous user accessed message attachments!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.subscriptions;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.11]: Anonymous user accessed subscriptions!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.payment_records;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.12]: Anonymous user accessed payment records!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.notifications;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.13]: Anonymous user accessed notifications!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.admin_audit_logs;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.14]: Anonymous user accessed admin audit logs!'; END IF;
  SELECT COUNT(*) INTO v_count FROM storage.objects WHERE bucket_id IN ('opportunity-documents', 'message-attachments');
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T0.15]: Anonymous user accessed private storage buckets!'; END IF;

  -- --------------------------------------------------------------------------
  -- TEST 1: INVESTOR B (UNAPPROVED) — Cross-User & Unauthorized Document Isolation
  -- --------------------------------------------------------------------------
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_investor_b_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Can see published opportunity, cannot see Owner A draft or Owner B pending_review
  SELECT COUNT(*) INTO v_count FROM public.opportunities;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T1.1]: Unapproved Investor B saw % opportunities (expected 1 published)', v_count;
  END IF;

  -- Can see public_preview doc, CANNOT see approved_only doc or draft doc
  SELECT COUNT(*) INTO v_count FROM public.opportunity_documents;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T1.2]: Unapproved Investor B saw % docs (expected 1 public_preview)', v_count;
  END IF;

  -- Storage RLS: Investor B CANNOT see approved_only storage object
  SELECT COUNT(*) INTO v_count FROM storage.objects WHERE bucket_id = 'opportunity-documents';
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T1.3]: Unapproved Investor B accessed % private storage objects', v_count;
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
  SELECT COUNT(*) INTO v_count FROM storage.objects WHERE bucket_id = 'message-attachments';
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.8]: Investor B saw foreign message-attachment storage objects'; END IF;

  -- Cannot read Investor A subscriptions, payment records, or notifications
  SELECT COUNT(*) INTO v_count FROM public.subscriptions;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.9]: Investor B saw foreign subscriptions'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.payment_records;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.10]: Investor B saw foreign payment records'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.notifications;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T1.11]: Investor B saw foreign notifications'; END IF;

  -- --------------------------------------------------------------------------
  -- TEST 2: ROLE ESCALATION & UNAUTHORIZED PAYMENT MODIFICATION
  -- --------------------------------------------------------------------------
  v_failed := FALSE;
  BEGIN
    UPDATE public.profiles SET role = 'admin' WHERE id = v_investor_b_id;
  EXCEPTION WHEN OTHERS THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.1]: Investor B escalated own role to admin!';
  END IF;

  v_failed := FALSE;
  BEGIN
    INSERT INTO public.subscriptions (user_id, plan_code, status, provider)
    VALUES (v_investor_b_id, 'investor_enterprise', 'active', 'manual');
  EXCEPTION WHEN OTHERS THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.2]: Investor B forged own enterprise subscription!';
  END IF;

  v_failed := FALSE;
  BEGIN
    INSERT INTO public.payment_records (user_id, provider, provider_reference, amount_minor, status)
    VALUES (v_investor_b_id, 'manual', 'FORGED_REF', 0, 'succeeded');
  EXCEPTION WHEN OTHERS THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.3]: Investor B forged a payment_record!';
  END IF;

  -- Investor B CANNOT submit an interest_request with a forged owner_id that does not own the opportunity
  v_failed := FALSE;
  BEGIN
    INSERT INTO public.interest_requests (opportunity_id, investor_id, owner_id, indicative_ticket_range, intro_message)
    VALUES (v_opp_pub_id, v_investor_b_id, v_owner_b_id, '$100k - $250k', 'Forged owner target check for solar deal.');
  EXCEPTION WHEN OTHERS THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T2.4]: Investor B inserted an interest_request with a mismatched owner_id!';
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 3: INVESTOR A (APPROVED) — Scoped Data Room, Messaging & Read-Receipt Integrity
  -- --------------------------------------------------------------------------
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_investor_a_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Approved investor sees both public_preview and approved_only docs on published opp (still NOT draft doc)
  SELECT COUNT(*) INTO v_count FROM public.opportunity_documents;
  IF v_count <> 2 THEN
    RAISE EXCEPTION 'FAIL [T3.1]: Approved Investor A saw % docs (expected 2)', v_count;
  END IF;

  -- Approved investor sees own private storage file for published opp (still NOT draft file)
  SELECT COUNT(*) INTO v_count FROM storage.objects WHERE bucket_id = 'opportunity-documents';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T3.2]: Approved Investor A saw % storage docs (expected 1)', v_count;
  END IF;

  -- Sees own connection, message, attachment, and connected counterpart summary (without email/phone)
  SELECT COUNT(*) INTO v_count FROM public.messages WHERE connection_id = v_conn_id;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL [T3.3]: Investor A missing own connection message'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.connected_profile_summaries WHERE id = v_owner_a_id;
  IF v_count <> 1 THEN RAISE EXCEPTION 'FAIL [T3.4]: Investor A missing connected_profile_summaries for Owner A'; END IF;

  -- Cannot modify own subscription status
  UPDATE public.subscriptions SET plan_code = 'investor_enterprise' WHERE id = v_sub_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T3.5]: Investor A modified own subscription plan!';
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 4: OWNER A — Governance Column Protection & Message Body Immutability
  -- --------------------------------------------------------------------------
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_a_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Owner A cannot self-publish draft opportunity
  v_failed := FALSE;
  BEGIN
    UPDATE public.opportunities SET status = 'published' WHERE id = v_opp_draft_id;
  EXCEPTION WHEN OTHERS THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.1]: Owner A self-published a draft opportunity!';
  END IF;

  -- Owner A cannot mark own opportunity verification_state = verified
  v_failed := FALSE;
  BEGIN
    UPDATE public.opportunities SET verification_state = 'verified' WHERE id = v_opp_draft_id;
  EXCEPTION WHEN OTHERS THEN
    v_failed := TRUE;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'FAIL [T4.2]: Owner A self-verified own opportunity!';
  END IF;

  -- Owner A (recipient of Investor A's message) CANNOT alter message body on read-receipt update
  v_failed := FALSE;
  BEGIN
    UPDATE public.messages SET body = 'TAMPERED TEXT', read_at = NOW() WHERE id = v_msg_id;
  EXCEPTION WHEN OTHERS THEN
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

  -- --------------------------------------------------------------------------
  -- TEST 5: SCOUT — Scoped Review Queue Access (Blocked from Private Drafts & Messages)
  -- --------------------------------------------------------------------------
  EXECUTE 'RESET ROLE';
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

  -- --------------------------------------------------------------------------
  -- TEST 6: SUSPENDED ACCOUNT LOCKOUT (Immediate DB-layer Denial)
  -- --------------------------------------------------------------------------
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_suspended_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Suspended user can read own profile status row (so UI/Express can show suspended notice)
  SELECT COUNT(*) INTO v_count FROM public.profiles WHERE id = v_suspended_id;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL [T6.1]: Suspended user could not read own status row';
  END IF;

  -- Suspended user CANNOT read opportunities, documents, or update own profile
  SELECT COUNT(*) INTO v_count FROM public.opportunities;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T6.2]: Suspended user read opportunities!'; END IF;
  SELECT COUNT(*) INTO v_count FROM public.opportunity_documents;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T6.3]: Suspended user read opportunity documents!'; END IF;

  UPDATE public.profiles SET full_name = 'Hacked' WHERE id = v_suspended_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL [T6.4]: Suspended user updated own profile!';
  END IF;

  -- --------------------------------------------------------------------------
  -- TEST 7: ADMINISTRATOR — Governance Authority + Append-Only Audit Log Enforcement
  -- --------------------------------------------------------------------------
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_id, 'role', 'authenticated')::TEXT, TRUE);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- Admin sees all 3 opportunities and can verify/publish pending_review deal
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

  -- Admin CANNOT tamper with or delete existing audit logs (append-only RLS)
  UPDATE public.admin_audit_logs SET action = 'erased' WHERE id = v_audit_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T7.3]: Admin modified immutable audit log!'; END IF;

  DELETE FROM public.admin_audit_logs WHERE id = v_audit_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL [T7.4]: Admin deleted immutable audit log!'; END IF;

  EXECUTE 'RESET ROLE';
  RAISE NOTICE 'ALL OPPORTUNITYSCOUT AI RLS, TRIGGER & STORAGE SECURITY TESTS PASSED (rolling back fixture data).';
END $$;

ROLLBACK;
