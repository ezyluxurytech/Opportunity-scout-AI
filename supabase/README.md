# OpportunityScout AI — Supabase Database & Storage Setup

This directory contains the non-destructive PostgreSQL migrations and RLS security verification script prepared in **Phase 2**.
Do **not** apply these migrations to a production project until environment credentials are verified and approved.

## Migration Execution Order

Run the SQL scripts in order inside the **Supabase SQL Editor** or via the **Supabase CLI** (`supabase db push`):

1. `migrations/0001_initial_schema.sql` — Extensions, custom enums, 17 core tables, constraints, FK/composite indexes, `updated_at` triggers, column-immutability & anti-escalation triggers, and the `auth.users` signup provisioning trigger.
2. `migrations/0002_rls_policies.sql` — Hardened `SECURITY DEFINER` authorization helpers (`SET search_path = pg_catalog, public`, revoked from `PUBLIC`/`anon`), non-PII cross-party views (`opportunity_public_owner_summary`, `connected_profile_summaries`), and Row Level Security (RLS) policies on all 17 tables.
3. `migrations/0003_storage_buckets_and_policies.sql` — Storage buckets (`opportunity-documents`, `message-attachments`, `opportunity-covers`, `user-avatars`) and path-confined `storage.objects` policies.

## Optional Post-Migration SQL Security Verification

After applying `0001`–`0003` to a **fresh staging/development Supabase project**, run:
- `tests/security_rls_verification.sql` in the Supabase SQL Editor.

It executes inside a `BEGIN; ... ROLLBACK;` transaction (leaving zero test rows behind) and asserts all role permissions, cross-user isolation, role-escalation blocks, suspended-account lockouts, private document gates, and payment write protections directly inside PostgreSQL.

## Secure First Administrator Provisioning

Self-registration intentionally only permits `investor` or `owner` roles. To securely provision the first administrator:

1. Create the administrator user in **Supabase Dashboard → Authentication → Users** (or sign up with email verification enabled and MFA turned on).
2. In the **Supabase SQL Editor** (which runs as a privileged DB role where `auth.uid()` is `NULL`, bypassing client self-escalation blocks while keeping all client API paths locked), promote the verified account and record an audit trail entry in a single transaction:

```sql
BEGIN;

UPDATE public.profiles
SET role = 'admin', account_status = 'active'
WHERE email = 'admin@yourdomain.com';

INSERT INTO public.admin_audit_logs (actor_id, actor_role, action, target_table, target_id, metadata)
SELECT id, 'admin', 'bootstrap_first_admin', 'profiles', id, jsonb_build_object('source', 'supabase_sql_editor')
FROM public.profiles
WHERE email = 'admin@yourdomain.com';

COMMIT;
```

3. Never hardcode admin passwords, never expose an unauthenticated admin-signup endpoint, and enforce MFA for all administrator accounts in Supabase Auth settings.
