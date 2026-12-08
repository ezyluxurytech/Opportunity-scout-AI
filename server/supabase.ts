import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../src/lib/supabase/database.types.js';
import { isConfiguredEnvValue, isValidSupabaseUrl } from './env.js';

/**
 * Server-Only Supabase Integration Module (Express / Node.js)
 *
 * Security boundary:
 * - Lives outside src/ so Vite never bundles server secrets into browser assets.
 * - Prefer `createUserSupabaseClient(accessToken)` for all user-initiated reads/writes
 *   so PostgreSQL Row Level Security remains active on every query.
 * - Reserve `getSupabaseAdminClient()` strictly for trusted server-only tasks:
 *   payment webhook reconciliation, immutable audit logs, and issuing short-lived
 *   signed Storage URLs *after* explicit authorization verification.
 */

export interface ServerSupabaseConfigStatus {
  hasUrl: boolean;
  hasAnonKey: boolean;
  hasServiceRoleKey: boolean;
  isUserAuthReady: boolean;
  isAdminReady: boolean;
}

function resolveSupabaseUrl(): string | undefined {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  return isValidSupabaseUrl(url) ? url!.trim() : undefined;
}

function resolveSupabaseAnonKey(): string | undefined {
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  return isConfiguredEnvValue(key) ? key!.trim() : undefined;
}

function resolveServiceRoleKey(): string | undefined {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return isConfiguredEnvValue(key) ? key!.trim() : undefined;
}

export interface PublicSupabaseConfig {
  url: string | null;
  anonKey: string | null;
  isConfigured: boolean;
}

export function getPublicSupabaseConfig(): PublicSupabaseConfig {
  const url = resolveSupabaseUrl() ?? null;
  const anonKey = resolveSupabaseAnonKey() ?? null;
  return {
    url,
    anonKey,
    isConfigured: Boolean(url && anonKey),
  };
}

export function getServerSupabaseConfigStatus(): ServerSupabaseConfigStatus {
  const hasUrl = Boolean(resolveSupabaseUrl());
  const hasAnonKey = Boolean(resolveSupabaseAnonKey());
  const hasServiceRoleKey = Boolean(resolveServiceRoleKey());

  return {
    hasUrl,
    hasAnonKey,
    hasServiceRoleKey,
    isUserAuthReady: hasUrl && hasAnonKey,
    isAdminReady: hasUrl && hasServiceRoleKey,
  };
}

/**
 * Creates a stateless, per-request Supabase client authenticated as the caller's JWT.
 * All queries run under the caller's PostgreSQL RLS policies.
 */
export function createUserSupabaseClient(accessToken: string): SupabaseClient<Database> | null {
  const url = resolveSupabaseUrl();
  const anonKey = resolveSupabaseAnonKey();
  if (!url || !anonKey) return null;

  return createClient<Database>(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

let adminClient: SupabaseClient<Database> | null = null;

/**
 * Returns the privileged server-only Supabase admin client (service_role).
 * NEVER call this to bypass authorization on user requests without explicit checks first.
 */
export function getSupabaseAdminClient(): SupabaseClient<Database> | null {
  const url = resolveSupabaseUrl();
  const serviceRoleKey = resolveServiceRoleKey();
  if (!url || !serviceRoleKey) return null;

  if (!adminClient) {
    adminClient = createClient<Database>(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }

  return adminClient;
}
