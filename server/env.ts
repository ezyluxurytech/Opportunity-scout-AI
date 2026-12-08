/**
 * Server-Only Environment Configuration & Readiness Inspector
 *
 * Security boundary:
 * - Evaluates presence and structural validity of environment variables strictly on the server.
 * - NEVER returns, logs, or echoes raw API keys, tokens, or secret values.
 */

export const REQUIRED_PHASE3_ENV_VARS = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'OPENAI_API_KEY',
  'PAYSTACK_SECRET_KEY',
  'PAYSTACK_WEBHOOK_SECRET',
  'PAYSTACK_MODE',
  'PAYSTACK_WEBHOOK_ENABLED',
] as const;

export type Phase3EnvVarName = (typeof REQUIRED_PHASE3_ENV_VARS)[number];

export interface EnvReadinessSummary {
  detected: Phase3EnvVarName[];
  missing: Phase3EnvVarName[];
  warnings: string[];
  supabaseReady: boolean;
  openAiReady: boolean;
  paystackTestReady: boolean;
}

const PLACEHOLDER_PATTERN = /(YOUR_|MY_|PLACEHOLDER|CHANGE_ME)/i;

export function isConfiguredEnvValue(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && !PLACEHOLDER_PATTERN.test(trimmed);
}

export function isValidSupabaseUrl(value: string | undefined): boolean {
  if (!isConfiguredEnvValue(value)) return false;
  try {
    const parsed = new URL(value!.trim());
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getEnvironmentReadiness(
  env: Record<string, string | undefined> = process.env
): EnvReadinessSummary {
  const detected: Phase3EnvVarName[] = [];
  const missing: Phase3EnvVarName[] = [];
  const warnings: string[] = [];

  for (const name of REQUIRED_PHASE3_ENV_VARS) {
    const raw = env[name];
    if (name === 'PAYSTACK_MODE' || name === 'PAYSTACK_WEBHOOK_ENABLED') {
      if (raw !== undefined && raw.trim().length > 0) {
        detected.push(name);
      } else {
        missing.push(name);
      }
      continue;
    }

    if (isConfiguredEnvValue(raw)) {
      detected.push(name);
    } else {
      missing.push(name);
    }
  }

  const effectiveSupabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const effectiveSupabaseAnon = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;

  if (isConfiguredEnvValue(effectiveSupabaseUrl) && !isValidSupabaseUrl(effectiveSupabaseUrl)) {
    warnings.push('Supabase URL is configured but does not use a valid HTTPS URL.');
  }

  const paystackMode = (env.PAYSTACK_MODE || 'test').trim().toLowerCase();
  if (paystackMode !== 'test') {
    warnings.push('PAYSTACK_MODE is not set to "test". Keep Paystack in Test Mode during development.');
  }

  if (isConfiguredEnvValue(env.PAYSTACK_SECRET_KEY) && env.PAYSTACK_SECRET_KEY!.trim().startsWith('sk_live_')) {
    warnings.push('Live Paystack key detected while in development; replace with a Test Mode key (sk_test_...).');
  }

  if ((env.PAYSTACK_WEBHOOK_ENABLED || 'false').trim().toLowerCase() === 'true') {
    warnings.push('PAYSTACK_WEBHOOK_ENABLED is set to true; keep webhooks disabled until deployment is approved.');
  }

  const supabaseReady =
    isValidSupabaseUrl(effectiveSupabaseUrl) &&
    isConfiguredEnvValue(effectiveSupabaseAnon) &&
    isConfiguredEnvValue(env.SUPABASE_SERVICE_ROLE_KEY);

  const openAiReady = isConfiguredEnvValue(env.OPENAI_API_KEY);
  const paystackTestReady =
    paystackMode === 'test' &&
    isConfiguredEnvValue(env.PAYSTACK_SECRET_KEY) &&
    Boolean(env.PAYSTACK_SECRET_KEY?.trim().startsWith('sk_test_'));

  return {
    detected,
    missing,
    warnings,
    supabaseReady,
    openAiReady,
    paystackTestReady,
  };
}

export type SupabaseKeyFormatClassification =
  | 'missing_or_placeholder'
  | 'jwt_anon'
  | 'jwt_service_role'
  | 'jwt_other'
  | 'sb_publishable'
  | 'sb_secret'
  | 'unrecognized_format';

/**
 * Classifies a Supabase API key format strictly in memory without exposing any characters of the key.
 * Supports both legacy JWT keys (anon / service_role) and modern sb_publishable_ / sb_secret_ keys.
 */
export function classifySupabaseKeyFormat(value: string | undefined): SupabaseKeyFormatClassification {
  if (!isConfiguredEnvValue(value)) return 'missing_or_placeholder';
  const trimmed = value!.trim();

  if (/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(trimmed)) {
    return 'sb_publishable';
  }
  if (/^sb_secret_[A-Za-z0-9_-]{10,}$/.test(trimmed)) {
    return 'sb_secret';
  }

  const parts = trimmed.split('.');
  if (parts.length === 3 && parts.every((p) => /^[A-Za-z0-9_-]+$/.test(p))) {
    try {
      const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
      const payload = JSON.parse(payloadJson) as { role?: unknown };
      if (payload.role === 'anon') return 'jwt_anon';
      if (payload.role === 'service_role') return 'jwt_service_role';
      return 'jwt_other';
    } catch {
      return 'unrecognized_format';
    }
  }

  return 'unrecognized_format';
}

export function getDetailedEnvDiagnostics(
  env: Record<string, string | undefined> = process.env
) {
  const readiness = getEnvironmentReadiness(env);

  const viteUrl = env.VITE_SUPABASE_URL;
  const serverUrl = env.SUPABASE_URL;
  const viteAnon = env.VITE_SUPABASE_ANON_KEY;
  const serverAnon = env.SUPABASE_ANON_KEY;
  const serviceRole = env.SUPABASE_SERVICE_ROLE_KEY;
  const openAiKey = env.OPENAI_API_KEY;
  const paystackSecret = env.PAYSTACK_SECRET_KEY;
  const paystackWebhook = env.PAYSTACK_WEBHOOK_SECRET;

  const viteAnonFormat = classifySupabaseKeyFormat(viteAnon);
  const serverAnonFormat = classifySupabaseKeyFormat(serverAnon);
  const serviceRoleFormat = classifySupabaseKeyFormat(serviceRole);

  return {
    readiness,
    supabase: {
      viteUrlValidHttps: isValidSupabaseUrl(viteUrl),
      serverUrlValidHttps: isValidSupabaseUrl(serverUrl),
      viteAndServerUrlMatch: Boolean(
        isValidSupabaseUrl(viteUrl) &&
          isValidSupabaseUrl(serverUrl) &&
          viteUrl!.trim() === serverUrl!.trim()
      ),
      viteAnonFormat,
      serverAnonFormat,
      viteAnonCompatible: viteAnonFormat === 'jwt_anon' || viteAnonFormat === 'sb_publishable',
      serverAnonCompatible: serverAnonFormat === 'jwt_anon' || serverAnonFormat === 'sb_publishable',
      viteAndServerAnonMatch: Boolean(
        isConfiguredEnvValue(viteAnon) &&
          isConfiguredEnvValue(serverAnon) &&
          viteAnon!.trim() === serverAnon!.trim()
      ),
      serviceRoleFormat,
      serviceRoleCompatible:
        serviceRoleFormat === 'jwt_service_role' || serviceRoleFormat === 'sb_secret',
      serviceRoleDistinctFromAnon: Boolean(
        isConfiguredEnvValue(serviceRole) &&
          isConfiguredEnvValue(serverAnon) &&
          serviceRole!.trim() !== serverAnon!.trim()
      ),
    },
    openai: {
      apiKeyConfigured: isConfiguredEnvValue(openAiKey),
      keyFormatValid: Boolean(openAiKey && /^sk-[A-Za-z0-9._-]{10,}$/.test(openAiKey.trim())),
    },
    paystack: {
      mode: (env.PAYSTACK_MODE || 'test').trim().toLowerCase(),
      modeIsTest: (env.PAYSTACK_MODE || 'test').trim().toLowerCase() === 'test',
      webhookEnabled: (env.PAYSTACK_WEBHOOK_ENABLED || 'false').trim().toLowerCase() === 'true',
      secretKeyIsTestKey: Boolean(
        isConfiguredEnvValue(paystackSecret) && paystackSecret!.trim().startsWith('sk_test_')
      ),
      secretKeyIsLiveKey: Boolean(
        isConfiguredEnvValue(paystackSecret) && paystackSecret!.trim().startsWith('sk_live_')
      ),
      webhookSecretConfigured: isConfiguredEnvValue(paystackWebhook),
    },
  };
}

