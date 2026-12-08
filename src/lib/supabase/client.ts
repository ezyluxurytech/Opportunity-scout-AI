import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Database } from './database.types';

/**
 * Browser Supabase Client (Public Anon Key ONLY)
 *
 * Security boundary:
 * - Uses ONLY the public project URL and public anon key (from VITE_SUPABASE_* or
 *   runtime /api/supabase/public-config).
 * - Never receives or touches the server-side admin secret key.
 * - All database & storage access from this client is strictly constrained
 *   by PostgreSQL Row Level Security (0002_rls_policies.sql & 0003_storage_buckets_and_policies.sql).
 */

export interface SupabaseBrowserConfig {
  url: string | undefined;
  anonKey: string | undefined;
  isConfigured: boolean;
}

function isPlaceholder(value: string | undefined | null): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return (
    trimmed.length === 0 ||
    trimmed.includes('YOUR_SUPABASE') ||
    trimmed.includes('MY_SUPABASE')
  );
}

let runtimeConfig: SupabaseBrowserConfig | null = null;
let initPromise: Promise<SupabaseClient<Database> | null> | null = null;
let browserClient: SupabaseClient<Database> | null = null;

function readBuildTimeConfig(): SupabaseBrowserConfig {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  return {
    url,
    anonKey,
    isConfigured: !isPlaceholder(url) && !isPlaceholder(anonKey),
  };
}

export function getSupabaseConfig(): SupabaseBrowserConfig {
  if (runtimeConfig) {
    return runtimeConfig;
  }
  return readBuildTimeConfig();
}

export function isLiveSupabaseEnabled(): boolean {
  return getSupabaseConfig().isConfigured;
}

/**
 * Returns the initialized typed singleton Supabase client for browser usage,
 * or null when Supabase environment variables have not yet been configured.
 */
export function getSupabaseBrowserClient(): SupabaseClient<Database> | null {
  const config = getSupabaseConfig();
  if (!config.isConfigured || !config.url || !config.anonKey) {
    return null;
  }

  if (!browserClient) {
    browserClient = createClient<Database>(config.url, config.anonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }

  return browserClient;
}

/**
 * Initializes the browser Supabase client, automatically resolving runtime secrets
 * from Express (/api/supabase/public-config) if build-time VITE_* env vars were not set.
 */
export async function initSupabaseBrowserClient(): Promise<SupabaseClient<Database> | null> {
  const existing = getSupabaseBrowserClient();
  if (existing) return existing;

  if (!initPromise) {
    initPromise = (async () => {
      try {
        const res = await fetch('/api/supabase/public-config', {
          cache: 'no-store',
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          url?: string | null;
          anonKey?: string | null;
          isConfigured?: boolean;
        };
        if (data.isConfigured && !isPlaceholder(data.url) && !isPlaceholder(data.anonKey)) {
          runtimeConfig = {
            url: data.url ?? undefined,
            anonKey: data.anonKey ?? undefined,
            isConfigured: true,
          };
          return getSupabaseBrowserClient();
        }
      } catch {
        // Gracefully remain in unconfigured preview state if server config is absent
      }
      runtimeConfig = { url: undefined, anonKey: undefined, isConfigured: false };
      return null;
    })();
  }

  return initPromise;
}

/**
 * Retrieves the current Supabase session access token and builds an
 * Authorization Bearer header for authenticated requests to Express /api/* routes.
 */
export async function getBearerAuthHeaders(): Promise<Record<string, string>> {
  const client = getSupabaseBrowserClient();
  if (!client) return {};

  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return {};

  return {
    Authorization: `Bearer ${token}`,
  };
}
