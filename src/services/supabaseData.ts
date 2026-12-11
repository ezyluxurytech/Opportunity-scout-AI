import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Database,
  DbAccountRole,
  DbAccountStatus,
  DbDocumentAccessLevel,
  DbInterestStatus,
  DbOpportunityStatus,
  DbSubscriptionPlan,
  DbVerificationState,
  Json,
} from '../lib/supabase/database.types';
import {
  getBearerAuthHeaders,
  getSupabaseBrowserClient,
  initSupabaseBrowserClient,
} from '../lib/supabase/client';
import { STORAGE_BUCKETS } from '../lib/rbac';
import { IMAGES } from '../data/seed';
import {
  extractPlanIdFromSubscriptionCode,
  getPlanDisplayLabel,
  isOwnerPlanId,
} from '../lib/plans';
import type {
  AIAnalysisData,
  AccountRole,
  ChatMessage,
  Conversation,
  InterestRequest,
  Opportunity,
  OpportunityDocument,
  PlatformUser,
  UserNotification,
  UserProfile,
  VerificationStatus,
} from '../types';

export interface LiveAuthProfile {
  id: string;
  role: AccountRole;
  accountStatus: DbAccountStatus;
  profile: UserProfile;
}

export class AuthActionError extends Error {
  readonly code?: string;
  readonly isRateLimited: boolean;
  readonly isEmailNotConfirmed: boolean;

  constructor(
    message: string,
    options?: { code?: string; isRateLimited?: boolean; isEmailNotConfirmed?: boolean }
  ) {
    super(message);
    this.name = 'AuthActionError';
    this.code = options?.code;
    this.isRateLimited = Boolean(options?.isRateLimited);
    this.isEmailNotConfirmed = Boolean(options?.isEmailNotConfirmed);
  }
}

export type SelfRegisterRole = 'investor' | 'owner';

export function isSelfRegisterRole(value: unknown): value is SelfRegisterRole {
  return value === 'investor' || value === 'owner';
}

export interface ParsedOAuthCallbackParams {
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  type: string | null;
  errorCode: string | null;
  errorDescription: string | null;
  isCancelled: boolean;
  intentRole: SelfRegisterRole | null;
  nextPath: string | null;
}

export type OAuthCallbackResult =
  | {
      status: 'authenticated';
      authProfile: LiveAuthProfile;
      nextPath: string | null;
      roleOnboardingApplied?: boolean;
    }
  | {
      status: 'recovery';
      nextPath: string;
    }
  | {
      status: 'cancelled';
      message: string;
    }
  | {
      status: 'error';
      message: string;
    };

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const PENDING_OAUTH_STORAGE_KEY = 'opportunityscout_pending_oauth_v1';

const AUTH_LOOP_PATHS = new Set([
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/auth/callback',
]);

const inFlightCodeExchanges = new Map<string, Promise<void>>();

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

/* ============================================================================
   0. PURE AUTH ERROR NORMALIZATION, CALLBACK PARSING & STORAGE HELPERS
   ============================================================================ */

function extractErrorDetails(err: unknown): { message: string; code: string } {
  if (!err) return { message: '', code: '' };
  if (typeof err === 'string') return { message: err, code: '' };
  if (typeof err === 'object') {
    const record = err as Record<string, unknown>;
    const message = typeof record.message === 'string' ? record.message : '';
    const code = typeof record.code === 'string' ? record.code : '';
    return { message, code };
  }
  return { message: '', code: '' };
}

export function isEmailRateLimitError(err: unknown): boolean {
  const { message, code } = extractErrorDetails(err);
  const lower = `${code} ${message}`.toLowerCase();
  return (
    lower.includes('over_email_send_rate_limit') ||
    lower.includes('email rate limit') ||
    lower.includes('email limit exceeded') ||
    lower.includes('for security purposes, you can only request this after') ||
    lower.includes('rate limit exceeded') ||
    lower.includes('too many requests')
  );
}

export function isEmailNotConfirmedError(err: unknown): boolean {
  const { message, code } = extractErrorDetails(err);
  const lower = `${code} ${message}`.toLowerCase();
  return lower.includes('email_not_confirmed') || lower.includes('email not confirmed');
}

export function normalizeAuthErrorMessage(
  err: unknown,
  fallback = 'Authentication failed. Please try again.'
): string {
  const { message, code } = extractErrorDetails(err);
  const lower = `${code} ${message}`.toLowerCase();

  if (!lower.trim()) return fallback;

  if (isEmailRateLimitError(err)) {
    return 'Email sending is temporarily rate-limited. Please wait a few minutes before requesting another email, or check your inbox and spam folder for a link already sent.';
  }

  if (isEmailNotConfirmedError(err)) {
    return 'Please verify your email address before signing in. Check your inbox or request a fresh verification link below.';
  }

  if (
    lower.includes('invalid login credentials') ||
    lower.includes('invalid_credentials')
  ) {
    return 'Incorrect email address or password. Please check your credentials and try again.';
  }

  if (
    lower.includes('user already registered') ||
    lower.includes('user_already_exists') ||
    lower.includes('already been registered')
  ) {
    return 'An account with this email address already exists. Please sign in or reset your password.';
  }

  if (
    lower.includes('unsupported provider') ||
    lower.includes('provider is not enabled')
  ) {
    return 'Google sign-in is not yet enabled on the authentication service. Please sign in with email and password, or contact the administrator to enable Google OAuth.';
  }

  if (
    lower.includes('access_denied') ||
    lower.includes('cancelled') ||
    lower.includes('canceled')
  ) {
    return 'Google sign-in was cancelled. You can try again or sign in with your email and password.';
  }

  if (
    lower.includes('otp_expired') ||
    lower.includes('expired') ||
    lower.includes('invalid_grant') ||
    lower.includes('bad_oauth_state') ||
    lower.includes('flow_state_not_found') ||
    lower.includes('code verifier')
  ) {
    return 'This verification or sign-in link has expired or was already used. Please request a new link or sign in again.';
  }

  if (lower.includes('same_password') || lower.includes('different from the old password')) {
    return 'Your new password must be different from your previous password.';
  }

  if (lower.includes('weak_password') || lower.includes('password should be at least')) {
    return 'Please choose a stronger password with at least 8 characters, including an uppercase letter and a number.';
  }

  if (lower.includes('suspended')) {
    return 'Your account has been suspended. Please contact platform administration.';
  }

  return message || fallback;
}

function toAuthActionError(err: unknown, fallback: string): AuthActionError {
  if (err instanceof AuthActionError) return err;
  const { code } = extractErrorDetails(err);
  return new AuthActionError(normalizeAuthErrorMessage(err, fallback), {
    code: code || undefined,
    isRateLimited: isEmailRateLimitError(err),
    isEmailNotConfirmed: isEmailNotConfirmedError(err),
  });
}

export function sanitizePostAuthRedirectPath(rawPath: string | null | undefined): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/')) return null;
  // Block protocol-relative URLs (//evil.com), backslashes, and control characters
  if (trimmed.startsWith('//') || trimmed.includes('\\') || /[\r\n\0]/.test(trimmed)) {
    return null;
  }
  const pathOnly = trimmed.split('?')[0].split('#')[0];
  if (AUTH_LOOP_PATHS.has(pathOnly)) {
    return null;
  }
  return trimmed;
}

export function getDashboardPathForRole(role: AccountRole): string {
  if (role === 'admin') return '/admin';
  if (role === 'investor') return '/investor';
  return '/owner';
}

export function isPathAuthorizedForRole(role: AccountRole, rawPath: string): boolean {
  const safePath = sanitizePostAuthRedirectPath(rawPath);
  if (!safePath) return false;
  const pathname = safePath.split('?')[0].split('#')[0];

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return role === 'admin';
  }
  if (pathname === '/owner' || pathname.startsWith('/owner/')) {
    return role === 'owner' || role === 'admin';
  }
  if (pathname === '/investor' || pathname.startsWith('/investor/')) {
    return role === 'investor' || role === 'admin';
  }
  return true;
}

export function resolvePostAuthRedirectPath(
  role: AccountRole,
  requestedPath: string | null | undefined
): string {
  const safePath = sanitizePostAuthRedirectPath(requestedPath);
  if (safePath && isPathAuthorizedForRole(role, safePath)) {
    return safePath;
  }
  return getDashboardPathForRole(role);
}

export function parseOAuthCallbackParams(search: string, hash: string): ParsedOAuthCallbackParams {
  const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const cleanHash = hash.startsWith('#') ? hash.slice(1) : hash;
  const hashParams = new URLSearchParams(cleanHash);

  const code = queryParams.get('code') || hashParams.get('code');
  const accessToken = hashParams.get('access_token') || queryParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token') || queryParams.get('refresh_token');
  const type = queryParams.get('type') || hashParams.get('type');
  const errorCode =
    queryParams.get('error_code') ||
    queryParams.get('error') ||
    hashParams.get('error_code') ||
    hashParams.get('error');
  const errorDescription =
    queryParams.get('error_description') || hashParams.get('error_description');

  const rawIntentRole = queryParams.get('intent_role') || hashParams.get('intent_role');
  const intentRole: SelfRegisterRole | null = isSelfRegisterRole(rawIntentRole)
    ? rawIntentRole
    : null;
  const nextPath = sanitizePostAuthRedirectPath(
    queryParams.get('next') || hashParams.get('next')
  );

  const combinedErr = `${errorCode ?? ''} ${errorDescription ?? ''}`.toLowerCase();
  const isCancelled =
    Boolean(errorCode) &&
    (combinedErr.includes('access_denied') ||
      combinedErr.includes('cancel') ||
      combinedErr.includes('user_denied'));

  return {
    code,
    accessToken,
    refreshToken,
    type,
    errorCode,
    errorDescription,
    isCancelled,
    intentRole,
    nextPath,
  };
}

export function sanitizeStorageFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120);
  return cleaned || 'attachment';
}

export function savePendingOAuthIntent(intent: {
  accountType?: SelfRegisterRole;
  nextPath?: string | null;
}): void {
  if (typeof window === 'undefined') return;
  try {
    const safeNext = sanitizePostAuthRedirectPath(intent.nextPath);
    const payload: { accountType?: SelfRegisterRole; nextPath?: string } = {};
    if (isSelfRegisterRole(intent.accountType)) {
      payload.accountType = intent.accountType;
    }
    if (safeNext) {
      payload.nextPath = safeNext;
    }
    window.sessionStorage.setItem(PENDING_OAUTH_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage unavailability (e.g., strict privacy mode)
  }
}

export function consumePendingOAuthIntent(): {
  accountType?: SelfRegisterRole;
  nextPath?: string | null;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_OAUTH_STORAGE_KEY);
    window.sessionStorage.removeItem(PENDING_OAUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const accountType = isSelfRegisterRole(parsed.accountType)
      ? parsed.accountType
      : undefined;
    const nextPath = sanitizePostAuthRedirectPath(
      typeof parsed.nextPath === 'string' ? parsed.nextPath : null
    );
    return { accountType, nextPath };
  } catch {
    return null;
  }
}

function formatPlanLabel(
  sub:
    | {
        plan_code: DbSubscriptionPlan;
        status?: string | null;
        provider_subscription_code?: string | null;
        current_period_end?: string | null;
      }
    | undefined,
  role: AccountRole
): UserProfile['plan'] {
  if (!sub) {
    return role === 'owner' ? 'Owner Free' : 'Free Investor';
  }
  const periodEndMs = sub.current_period_end ? Date.parse(sub.current_period_end) : Number.NaN;
  const isActive = sub.status === 'active' && (Number.isNaN(periodEndMs) || periodEndMs > Date.now());
  if (!isActive) {
    return role === 'owner' ? 'Owner Free' : 'Free Investor';
  }
  const encodedPlanId = extractPlanIdFromSubscriptionCode(sub.provider_subscription_code);
  if (encodedPlanId) {
    if (role === 'owner' && isOwnerPlanId(encodedPlanId)) {
      return getPlanDisplayLabel(encodedPlanId, role);
    }
    if (role !== 'owner' && !isOwnerPlanId(encodedPlanId)) {
      return getPlanDisplayLabel(encodedPlanId, role);
    }
  }
  if (role === 'owner') {
    if (sub.plan_code === 'investor_enterprise') return 'Owner Enterprise';
    if (sub.plan_code === 'investor_premium') return 'Owner Starter';
    return 'Owner Free';
  }
  if (sub.plan_code === 'investor_enterprise') return 'Investor Enterprise';
  if (sub.plan_code === 'investor_premium') return 'Investor Premium';
  return 'Free Investor';
}

function mapVerificationFromDb(
  verificationState: DbVerificationState,
  isSampleData: boolean
): VerificationStatus {
  if (isSampleData) return 'Sample Listing';
  if (verificationState === 'verified') return 'Verified';
  if (verificationState === 'needs_info') return 'Needs Info';
  return 'Pending Review';
}

function mapVerificationToDb(status: VerificationStatus): {
  verification_state: DbVerificationState;
  oppStatus?: DbOpportunityStatus;
} {
  if (status === 'Verified') {
    return { verification_state: 'verified', oppStatus: 'published' };
  }
  if (status === 'Needs Info') {
    return { verification_state: 'needs_info', oppStatus: 'needs_info' };
  }
  return { verification_state: 'pending', oppStatus: 'pending_review' };
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return 'Recently';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

function mapAccountStatusLabel(status: DbAccountStatus): PlatformUser['status'] {
  if (status === 'suspended') return 'Suspended';
  if (status === 'pending_verification') return 'Pending Verification';
  return 'Active';
}

function parseJsonStringArray(value: Json | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function parseMetrics(value: Json | null | undefined): { label: string; value: string }[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is { label: string; value: string } =>
      Boolean(item) &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      typeof (item as Record<string, unknown>).label === 'string' &&
      typeof (item as Record<string, unknown>).value === 'string'
  );
}

function parseMilestones(
  value: Json | null | undefined
): { title: string; status: 'Completed' | 'In Progress' | 'Upcoming'; date: string }[] {
  if (!Array.isArray(value)) return [];
  const results: { title: string; status: 'Completed' | 'In Progress' | 'Upcoming'; date: string }[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const rawTitle =
      typeof record.title === 'string' && record.title.trim()
        ? record.title.trim()
        : typeof record.phase === 'string' && record.phase.trim()
          ? record.phase.trim()
          : '';
    if (!rawTitle) continue;
    const rawStatus = record.status;
    const status: 'Completed' | 'In Progress' | 'Upcoming' =
      rawStatus === 'Completed' || rawStatus === 'In Progress' || rawStatus === 'Upcoming'
        ? rawStatus
        : 'Upcoming';
    const date = typeof record.date === 'string' && record.date.trim() ? record.date.trim() : 'TBD';
    results.push({ title: rawTitle, status, date });
  }
  return results;
}

function resolveCoverUrl(client: SupabaseClient<Database>, coverPath: string | null): string {
  if (!coverPath) return IMAGES.solarEnergy;
  if (
    coverPath.startsWith('http://') ||
    coverPath.startsWith('https://') ||
    coverPath.startsWith('/')
  ) {
    return coverPath;
  }
  const { data } = client.storage.from(STORAGE_BUCKETS.opportunityCovers).getPublicUrl(coverPath);
  return data.publicUrl || IMAGES.solarEnergy;
}

async function ensureBrowserClient(): Promise<SupabaseClient<Database>> {
  const existing = getSupabaseBrowserClient();
  if (existing) return existing;
  const initialized = await initSupabaseBrowserClient();
  if (!initialized) {
    throw new AuthActionError('Authentication service is not configured yet.');
  }
  return initialized;
}

/* ============================================================================
   1. AUTHENTICATION, GOOGLE OAUTH CALLBACK & AUTHORITATIVE PROFILE LOADING
   ============================================================================ */

export async function loadCurrentLiveAuthProfile(
  client: SupabaseClient<Database>
): Promise<LiveAuthProfile | null> {
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) {
    throw toAuthActionError(sessionError, 'Unable to read authentication session.');
  }

  const user = sessionData.session?.user;
  if (!user) return null;

  let { data: profileRow, error } = await client
    .from('profiles')
    .select('id, email, full_name, role, account_status, organization, location, avatar_url')
    .eq('id', user.id)
    .maybeSingle();

  // Brief retries to accommodate post-OAuth signup trigger replication
  for (const delayMs of [250, 500]) {
    if (profileRow || error) break;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const retry = await client
      .from('profiles')
      .select('id, email, full_name, role, account_status, organization, location, avatar_url')
      .eq('id', user.id)
      .maybeSingle();
    profileRow = retry.data;
    error = retry.error;
  }

  if (error) {
    throw new AuthActionError(
      'Unable to load your profile from the database. Please try signing in again.'
    );
  }

  if (!profileRow) {
    return null;
  }

  // Suspended accounts are immediately signed out and denied workspace entry
  if (profileRow.account_status === 'suspended') {
    await client.auth.signOut();
    throw new AuthActionError(
      'Your account has been suspended. Please contact platform administration.'
    );
  }

  const [{ data: investorProfile }, { data: ownerProfile }, { data: subRows }] = await Promise.all([
    client
      .from('investor_profiles')
      .select('focus_sectors, preferred_locations, ticket_min_usd, ticket_max_usd')
      .eq('user_id', user.id)
      .maybeSingle(),
    client
      .from('owner_profiles')
      .select('company_name')
      .eq('user_id', user.id)
      .maybeSingle(),
    client
      .from('subscriptions')
      .select('plan_code, status, provider_subscription_code, current_period_end')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1),
  ]);

  const activeSub = subRows?.[0];
  const ticketRange =
    investorProfile?.ticket_min_usd && investorProfile?.ticket_max_usd
      ? `$${investorProfile.ticket_min_usd.toLocaleString()} – $${investorProfile.ticket_max_usd.toLocaleString()}`
      : '$100,000 – $500,000';

  const resolvedOrg =
    profileRow.organization ||
    ownerProfile?.company_name ||
    'OpportunityScout Member';

  return {
    id: profileRow.id,
    role: profileRow.role,
    accountStatus: profileRow.account_status,
    profile: {
      name: profileRow.full_name,
      email: profileRow.email,
      role: profileRow.role,
      organization: resolvedOrg,
      location: profileRow.location || 'Global',
      avatarUrl: profileRow.avatar_url ?? undefined,
      focusSectors: investorProfile?.focus_sectors ?? ['Clean Energy', 'Agriculture'],
      preferredLocations: investorProfile?.preferred_locations ?? ['East Africa', 'West Africa'],
      ticketRange,
      plan: formatPlanLabel(activeSub, profileRow.role),
    },
  };
}

export async function signInLiveUser(email: string, password: string): Promise<LiveAuthProfile> {
  const client = await ensureBrowserClient();

  const { error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) {
    throw toAuthActionError(
      error,
      'Unable to sign in. Please check your email and password.'
    );
  }

  const authProfile = await loadCurrentLiveAuthProfile(client);
  if (!authProfile) {
    await client.auth.signOut();
    throw new AuthActionError(
      'Your user profile could not be loaded. Please verify your email or contact support.'
    );
  }
  return authProfile;
}

export async function signUpLiveUser(params: {
  email: string;
  password: string;
  fullName: string;
  accountType: SelfRegisterRole;
}): Promise<{
  needsEmailConfirmation: boolean;
  possibleExistingAccount: boolean;
  authProfile: LiveAuthProfile | null;
}> {
  if (!isSelfRegisterRole(params.accountType)) {
    throw new AuthActionError('Invalid account type selected.');
  }

  const client = await ensureBrowserClient();
  const normalizedEmail = params.email.trim().toLowerCase();
  const trimmedName = params.fullName.trim();

  // Attempt server-side auto-confirmed registration first so new Investor/Owner accounts
  // activate cleanly with authoritative role persistence in public.profiles and role tables.
  let shouldFallbackToClientSignUp = false;
  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: trimmedName,
        email: normalizedEmail,
        password: params.password,
        accountType: params.accountType,
        agreedToTerms: true,
      }),
    });

    const body = (await res.json().catch(() => ({}))) as {
      autoConfirmed?: boolean;
      fallbackToClientSignup?: boolean;
      error?: string;
    };

    if (res.status === 201 && body.autoConfirmed) {
      const { error: signInError } = await client.auth.signInWithPassword({
        email: normalizedEmail,
        password: params.password,
      });
      if (signInError) {
        throw toAuthActionError(
          signInError,
          'Your account was created, but automatic sign-in failed. Please sign in with your email and password.'
        );
      }

      const authProfile = await loadCurrentLiveAuthProfile(client);
      return {
        needsEmailConfirmation: false,
        possibleExistingAccount: false,
        authProfile,
      };
    }

    if (res.ok && body.fallbackToClientSignup) {
      shouldFallbackToClientSignUp = true;
    } else if (res.status === 409 || res.status === 400 || res.status === 429) {
      throw new AuthActionError(
        body.error || 'Unable to create your account. Please check your details and try again.',
        {
          isRateLimited: res.status === 429,
        }
      );
    } else {
      shouldFallbackToClientSignUp = true;
    }
  } catch (err: unknown) {
    if (err instanceof AuthActionError) {
      throw err;
    }
    shouldFallbackToClientSignUp = true;
  }

  if (!shouldFallbackToClientSignUp) {
    throw new AuthActionError('Unable to create your account. Please try again.');
  }

  const { data, error } = await client.auth.signUp({
    email: normalizedEmail,
    password: params.password,
    options: {
      emailRedirectTo: `${window.location.origin}/auth/callback?type=signup`,
      data: {
        full_name: trimmedName,
        account_type: params.accountType,
      },
    },
  });

  if (error) {
    throw toAuthActionError(error, 'Unable to create your account. Please try again.');
  }

  // Supabase returns a user object with an empty identities array when email already exists
  // and Confirm Email is enabled (prevents account enumeration while allowing safe UX guidance).
  const identities = data.user?.identities;
  const possibleExistingAccount = Boolean(
    data.user && !data.session && Array.isArray(identities) && identities.length === 0
  );

  if (data.session) {
    const authProfile = await loadCurrentLiveAuthProfile(client);
    return {
      needsEmailConfirmation: false,
      possibleExistingAccount: false,
      authProfile,
    };
  }

  return {
    needsEmailConfirmation: true,
    possibleExistingAccount,
    authProfile: null,
  };
}

export async function signInWithGoogleLive(options?: {
  accountType?: SelfRegisterRole;
  nextPath?: string | null;
}): Promise<void> {
  const client = await ensureBrowserClient();
  const safeNext = sanitizePostAuthRedirectPath(options?.nextPath);
  const validRole = isSelfRegisterRole(options?.accountType) ? options?.accountType : undefined;

  if (validRole || safeNext) {
    savePendingOAuthIntent({
      accountType: validRole,
      nextPath: safeNext,
    });
  }

  // Attach intent_role and next to callback URL as a durable complement to sessionStorage
  // (server-side /api/auth/complete-onboarding strictly validates single-use eligibility).
  const callbackUrl = new URL('/auth/callback', window.location.origin);
  if (validRole) {
    callbackUrl.searchParams.set('intent_role', validRole);
  }
  if (safeNext) {
    callbackUrl.searchParams.set('next', safeNext);
  }

  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: callbackUrl.toString(),
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    throw toAuthActionError(
      error,
      'Unable to start Google sign-in. Please try again.'
    );
  }
}

async function applyOAuthRoleOnboarding(
  client: SupabaseClient<Database>,
  targetRole: SelfRegisterRole
): Promise<boolean> {
  // Primary path: Express server endpoint validates OAuth provider, freshness, zero-activity,
  // and single-use flag via admin client so Investor and Opportunity Owner onboarding work reliably.
  try {
    const authHeaders = await getBearerAuthHeaders();
    if (authHeaders.Authorization) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch('/api/auth/complete-onboarding', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({ targetRole }),
          signal: controller.signal,
        });

        if (res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            applied?: boolean;
            onboardingApplied?: boolean;
          };
          return Boolean(body.applied ?? body.onboardingApplied);
        }

        // 4xx means the server explicitly rejected onboarding (e.g. existing user or already claimed);
        // do not override or retry via RPC.
        if (res.status >= 400 && res.status < 500) {
          return false;
        }
      } finally {
        clearTimeout(timeoutId);
      }
    }
  } catch {
    // Fall through to DB RPC fallback if API route is momentarily unreachable or timed out
  }

  try {
    const { error: rpcErr } = await client.rpc('complete_initial_account_type', {
      target_role: targetRole,
    });
    return !rpcErr;
  } catch {
    return false;
  }
}

async function waitForOAuthSession(
  client: SupabaseClient<Database>,
  timeoutMs = 3500
): Promise<boolean> {
  const initial = await client.auth.getSession();
  if (initial.data.session) return true;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (found: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      subscription.unsubscribe();
      resolve(found);
    };

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, session) => {
      if (session) {
        finish(true);
      }
    });

    const timer = setTimeout(async () => {
      try {
        const latest = await client.auth.getSession();
        finish(Boolean(latest.data.session));
      } catch {
        finish(false);
      }
    }, timeoutMs);
  });
}

export async function completeOAuthCallbackLive(
  search: string,
  hash: string
): Promise<OAuthCallbackResult> {
  const parsed = parseOAuthCallbackParams(search, hash);

  if (parsed.errorCode || parsed.errorDescription) {
    const raw = parsed.errorDescription || parsed.errorCode || 'Authentication failed';
    return {
      status: parsed.isCancelled ? 'cancelled' : 'error',
      message: normalizeAuthErrorMessage(
        { code: parsed.errorCode ?? '', message: raw },
        'Authentication could not be completed.'
      ),
    };
  }

  const client = await ensureBrowserClient();

  try {
    if (parsed.code) {
      let pending = inFlightCodeExchanges.get(parsed.code);
      if (!pending) {
        pending = (async () => {
          const { data: existing } = await client.auth.getSession();
          if (existing.session) return;
          const { error } = await client.auth.exchangeCodeForSession(parsed.code as string);
          if (error) {
            // Supabase detectSessionInUrl may have already exchanged this single-use PKCE code
            // concurrently; verify whether a valid session is now active before surfacing an error.
            const { data: postCheck } = await client.auth.getSession();
            if (postCheck.session) return;
            throw toAuthActionError(
              error,
              'Your sign-in link has expired or was already used. Please sign in again.'
            );
          }
        })();
        inFlightCodeExchanges.set(parsed.code, pending);
      }

      try {
        await pending;
      } finally {
        // Keep brief deduplication window across React StrictMode remounts, then release
        setTimeout(() => {
          inFlightCodeExchanges.delete(parsed.code as string);
        }, 5000);
      }
    } else if (parsed.accessToken && parsed.refreshToken) {
      const { error } = await client.auth.setSession({
        access_token: parsed.accessToken,
        refresh_token: parsed.refreshToken,
      });
      if (error) {
        const { data: postCheck } = await client.auth.getSession();
        if (!postCheck.session) {
          throw toAuthActionError(
            error,
            'Unable to complete your sign-in session. Please try again.'
          );
        }
      }
    }

    const hasSession = await waitForOAuthSession(client);
    if (!hasSession) {
      return {
        status: 'error',
        message:
          'No active authentication session was found for this link. The link may have expired or already been used.',
      };
    }

    if (parsed.type === 'recovery') {
      return {
        status: 'recovery',
        nextPath: '/reset-password',
      };
    }

    const pendingIntent = consumePendingOAuthIntent();
    const requestedIntentRole: SelfRegisterRole | null =
      parsed.intentRole ?? pendingIntent?.accountType ?? null;
    const resolvedNextPath = sanitizePostAuthRedirectPath(
      parsed.nextPath ?? pendingIntent?.nextPath
    );

    let roleOnboardingApplied = false;
    if (requestedIntentRole) {
      roleOnboardingApplied = await applyOAuthRoleOnboarding(client, requestedIntentRole);
    }

    const authProfile = await loadCurrentLiveAuthProfile(client);
    if (!authProfile) {
      await client.auth.signOut();
      return {
        status: 'error',
        message:
          'Your account session was verified, but your user profile could not be loaded. Please sign in again or contact support.',
      };
    }

    return {
      status: 'authenticated',
      authProfile,
      nextPath: resolvedNextPath,
      roleOnboardingApplied,
    };
  } catch (err: unknown) {
    return {
      status: 'error',
      message: normalizeAuthErrorMessage(
        err,
        'Unable to complete sign-in. Please try again.'
      ),
    };
  }
}

export async function requestPasswordResetLive(email: string): Promise<void> {
  const client = await ensureBrowserClient();

  const { error } = await client.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/reset-password`,
  });
  if (error) {
    throw toAuthActionError(
      error,
      'Unable to send password reset instructions right now. Please try again later.'
    );
  }
}

export async function updatePasswordLive(newPassword: string): Promise<void> {
  const client = await ensureBrowserClient();

  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData.session) {
    throw new AuthActionError(
      'Your password reset link is missing or has expired. Please request a new reset email.'
    );
  }

  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) {
    throw toAuthActionError(error, 'Unable to update your password. Please try again.');
  }
}

export async function resendVerificationEmailLive(email: string): Promise<void> {
  const client = await ensureBrowserClient();

  const { error } = await client.auth.resend({
    type: 'signup',
    email: email.trim().toLowerCase(),
    options: {
      emailRedirectTo: `${window.location.origin}/auth/callback?type=signup`,
    },
  });
  if (error) {
    throw toAuthActionError(
      error,
      'Unable to resend verification email right now. Please wait a moment and try again.'
    );
  }
}

export async function signOutLiveUser(): Promise<void> {
  const client = getSupabaseBrowserClient();
  if (client) {
    await client.auth.signOut();
  }
}

/* ============================================================================
   2. OPPORTUNITIES, DOCUMENTS, STORAGE UPLOADS & SAVED LISTINGS (RLS-SCOPED)
   ============================================================================ */

export async function fetchLiveOpportunities(
  client: SupabaseClient<Database>
): Promise<Opportunity[]> {
  const { data: oppRows, error } = await client
    .from('opportunities')
    .select('*')
    .order('created_at', { ascending: false });

  if (error || !oppRows || oppRows.length === 0) {
    return [];
  }

  const oppIds = oppRows.map((o) => o.id);

  const [ownerSummaryRes, docRes, aiRes] = await Promise.all([
    client
      .from('opportunity_public_owner_summary')
      .select('opportunity_id, display_name, location, public_summary')
      .in('opportunity_id', oppIds),
    client
      .from('opportunity_documents')
      .select('*')
      .in('opportunity_id', oppIds)
      .order('created_at', { ascending: false }),
    client
      .from('opportunity_ai_analyses')
      .select('opportunity_id, summary, suggested_category, missing_information, review_questions, created_at')
      .in('opportunity_id', oppIds)
      .eq('is_latest', true),
  ]);

  const ownerSummaries = ownerSummaryRes.error ? [] : ownerSummaryRes.data ?? [];
  const docRows = docRes.error ? [] : docRes.data ?? [];
  const aiRows = aiRes.error ? [] : aiRes.data ?? [];

  const ownerMap = new Map(ownerSummaries.map((row) => [row.opportunity_id, row]));

  const docsByOpp = new Map<string, OpportunityDocument[]>();
  for (const d of docRows) {
    const list = docsByOpp.get(d.opportunity_id) ?? [];
    list.push({
      id: d.id,
      title: d.title,
      type: d.mime_type.includes('pdf') ? 'PDF' : d.document_category.toUpperCase(),
      size: formatFileSize(d.file_size_bytes),
      updatedAt: formatShortDate(d.updated_at),
      summary: d.description || 'Verified supporting documentation.',
      accessLevel:
        d.access_level === 'public_preview' ? 'Public Preview' : 'Available Upon Request',
    });
    docsByOpp.set(d.opportunity_id, list);
  }

  const aiByOpp = new Map<string, AIAnalysisData>();
  for (const a of aiRows) {
    // Premium report sections (investmentThesis, riskConsiderations) are fetched exclusively
    // from GET /api/opportunities/:opportunityId/premium-report after server-side purchase verification.
    aiByOpp.set(a.opportunity_id, {
      summary: a.summary,
      suggestedCategory: a.suggested_category,
      missingInformation: parseJsonStringArray(a.missing_information),
      reviewQuestions: parseJsonStringArray(a.review_questions),
      analysisDate: formatShortDate(a.created_at),
    });
  }

  return oppRows.map((o) => {
    const ownerInfo = ownerMap.get(o.id);
    return {
      id: o.id,
      ownerId: o.owner_id,
      title: o.title,
      category: o.category,
      sector: o.sector,
      location: o.location,
      stage: o.stage,
      verification: mapVerificationFromDb(o.verification_state, o.is_sample_data),
      isSampleData: o.is_sample_data,
      shortDescription: o.short_description,
      fullDescription: o.full_description,
      background: o.background || o.short_description,
      goalsAndRequirements:
        o.goals_and_requirements || 'Structured growth capital and strategic investor partnership.',
      image: resolveCoverUrl(client, o.cover_image_path),
      coverImagePath: o.cover_image_path ?? undefined,
      imageAlt: o.cover_image_alt || o.title,
      ownerName:
        ownerInfo?.display_name ||
        (o.owner_privacy_mode === 'protected'
          ? 'Protected Opportunity Owner'
          : 'Verified Opportunity Owner'),
      ownerLocation: ownerInfo?.location || o.location,
      ownerAvatar: IMAGES.ownerPortrait,
      ownerBio:
        ownerInfo?.public_summary ||
        'Opportunity owner profile managed under OpportunityScout privacy controls.',
      ownerPrivacyMode: o.owner_privacy_mode,
      fundingTarget: o.funding_target_label || 'Undisclosed',
      metrics: parseMetrics(o.key_metrics),
      milestones: parseMilestones(o.milestones),
      documents: docsByOpp.get(o.id) ?? [],
      aiAnalysis: aiByOpp.get(o.id) ?? {
        summary: 'Due-diligence evaluation has not been run yet for this opportunity.',
        suggestedCategory: o.sector,
        missingInformation: ['Audited financial statements', 'Capital deployment milestones'],
        reviewQuestions: ['What are the key traction milestones for the next 12 months?'],
        analysisDate: formatShortDate(o.created_at),
      },
      createdAt: formatShortDate(o.created_at),
    };
  });
}

export async function fetchLiveSavedOpportunityIds(
  client: SupabaseClient<Database>,
  userId: string
): Promise<string[]> {
  const { data } = await client
    .from('saved_opportunities')
    .select('opportunity_id')
    .eq('user_id', userId);
  return (data ?? []).map((row) => row.opportunity_id);
}

export async function createLiveOpportunity(
  _client: SupabaseClient<Database>,
  ownerId: string,
  opp: Opportunity
): Promise<Opportunity> {
  // Always route live opportunity creation through server-side POST /api/opportunities so
  // Opportunity Owner subscription quotas (Starter: 1, Growth: 5, Enterprise: 20) are
  // strictly enforced on the backend without any unvalidated client fallback.
  const authHeaders = await getBearerAuthHeaders();
  if (!authHeaders.Authorization) {
    throw new Error('Please sign in as an Opportunity Owner to publish an opportunity.');
  }

  const response = await fetch('/api/opportunities', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({
      title: opp.title,
      category: opp.category,
      sector: opp.sector,
      location: opp.location,
      stage: opp.stage,
      ownerPrivacyMode: opp.ownerPrivacyMode,
      shortDescription: opp.shortDescription,
      fullDescription: opp.fullDescription,
      background: opp.background,
      goalsAndRequirements: opp.goalsAndRequirements,
      fundingTarget: opp.fundingTarget,
      coverImagePath: opp.coverImagePath ?? null,
      imageAlt: opp.imageAlt,
      metrics: opp.metrics,
      milestones: opp.milestones,
    }),
  });

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || 'Unable to publish opportunity right now.');
  }

  const created = (await response.json()) as {
    id: string;
    ownerId: string;
    createdAt: string;
  };
  return {
    ...opp,
    id: created.id,
    ownerId: created.ownerId || ownerId,
    isSampleData: false,
    verification: 'Pending Review',
    documents: [],
    createdAt: formatShortDate(created.createdAt),
  };
}

export async function updateLiveOpportunity(
  client: SupabaseClient<Database>,
  opportunityId: string,
  updates: Partial<Opportunity>
): Promise<void> {
  if (!isUuid(opportunityId)) return;

  const payload: Database['public']['Tables']['opportunities']['Update'] = {};
  if (typeof updates.title === 'string') payload.title = updates.title;
  if (updates.category) payload.category = updates.category;
  if (typeof updates.sector === 'string') payload.sector = updates.sector;
  if (typeof updates.location === 'string') payload.location = updates.location;
  if (typeof updates.stage === 'string') payload.stage = updates.stage;
  if (typeof updates.shortDescription === 'string') payload.short_description = updates.shortDescription;
  if (typeof updates.fullDescription === 'string') payload.full_description = updates.fullDescription;
  if (typeof updates.background === 'string') payload.background = updates.background;
  if (typeof updates.goalsAndRequirements === 'string') {
    payload.goals_and_requirements = updates.goalsAndRequirements;
  }
  if (typeof updates.fundingTarget === 'string') {
    payload.funding_target_label = updates.fundingTarget;
  }
  if (updates.ownerPrivacyMode) payload.owner_privacy_mode = updates.ownerPrivacyMode;
  if (typeof updates.coverImagePath === 'string') payload.cover_image_path = updates.coverImagePath;
  if (typeof updates.imageAlt === 'string') payload.cover_image_alt = updates.imageAlt;
  if (updates.metrics) payload.key_metrics = updates.metrics as unknown as Json;
  if (updates.milestones) payload.milestones = updates.milestones as unknown as Json;

  if (Object.keys(payload).length === 0) return;

  const { error } = await client
    .from('opportunities')
    .update(payload)
    .eq('id', opportunityId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function updateLiveOpportunityVerification(
  client: SupabaseClient<Database>,
  adminId: string,
  opportunityId: string,
  status: VerificationStatus
): Promise<void> {
  if (!isUuid(opportunityId)) return;
  const mapped = mapVerificationToDb(status);
  const nowIso = new Date().toISOString();

  const { error } = await client
    .from('opportunities')
    .update({
      verification_state: mapped.verification_state,
      status: mapped.oppStatus,
      reviewed_by: adminId,
      reviewed_at: nowIso,
      published_at: mapped.oppStatus === 'published' ? nowIso : null,
    })
    .eq('id', opportunityId);

  if (error) {
    throw new Error(error.message);
  }

  await client.from('admin_audit_logs').insert({
    actor_id: adminId,
    actor_role: 'admin',
    action: `opportunity_verification_${mapped.verification_state}`,
    target_table: 'opportunities',
    target_id: opportunityId,
    metadata: { status } as unknown as Json,
  });
}

export const USER_AVATAR_MAX_BYTES = 2 * 1024 * 1024; // 2,097,152 bytes (matches 0003)

export const USER_AVATAR_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

const USER_AVATAR_ALLOWED_MIME_SET = new Set<string>(USER_AVATAR_ALLOWED_MIME_TYPES);

export async function uploadUserAvatar(
  client: SupabaseClient<Database>,
  userId: string,
  file: File
): Promise<string> {
  const normalizedMimeType = (file.type || '').trim().toLowerCase();
  if (!normalizedMimeType || !USER_AVATAR_ALLOWED_MIME_SET.has(normalizedMimeType)) {
    throw new Error('Profile picture must be a JPEG, PNG, or WebP image.');
  }
  if (file.size <= 0) {
    throw new Error('Selected image file cannot be empty.');
  }
  if (file.size > USER_AVATAR_MAX_BYTES) {
    throw new Error('Profile picture must be 2 MB or smaller.');
  }

  const safeName = sanitizeStorageFileName(file.name);
  const storagePath = `${userId}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await client.storage
    .from(STORAGE_BUCKETS.userAvatars)
    .upload(storagePath, file, {
      contentType: normalizedMimeType,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const { data } = client.storage.from(STORAGE_BUCKETS.userAvatars).getPublicUrl(storagePath);
  const publicUrl = data.publicUrl;

  const { error: profileErr } = await client
    .from('profiles')
    .update({ avatar_url: publicUrl })
    .eq('id', userId);

  if (profileErr) {
    try {
      await client.storage.from(STORAGE_BUCKETS.userAvatars).remove([storagePath]);
    } catch {
      // Preserve the original database error if cleanup also fails
    }
    throw new Error(profileErr.message);
  }

  return publicUrl;
}

export async function uploadOpportunityCover(
  client: SupabaseClient<Database>,
  ownerId: string,
  opportunityId: string,
  file: File
): Promise<{ storagePath: string; publicUrl: string }> {
  const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!allowedTypes.has(file.type)) {
    throw new Error('Cover image must be a JPEG, PNG, or WebP file.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Cover image must be 5 MB or smaller.');
  }

  const safeName = sanitizeStorageFileName(file.name);
  const storagePath = `${ownerId}/${opportunityId}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await client.storage
    .from(STORAGE_BUCKETS.opportunityCovers)
    .upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const { error: updateErr } = await client
    .from('opportunities')
    .update({ cover_image_path: storagePath })
    .eq('id', opportunityId);

  if (updateErr) {
    throw new Error(updateErr.message);
  }

  const { data } = client.storage
    .from(STORAGE_BUCKETS.opportunityCovers)
    .getPublicUrl(storagePath);

  return { storagePath, publicUrl: data.publicUrl };
}

export const OPPORTUNITY_DOCUMENT_MAX_BYTES = 25 * 1024 * 1024; // 26,214,400 bytes (matches 0003)

export const OPPORTUNITY_DOCUMENT_ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

const OPPORTUNITY_DOCUMENT_ALLOWED_MIME_SET = new Set<string>(
  OPPORTUNITY_DOCUMENT_ALLOWED_MIME_TYPES
);

export const OPPORTUNITY_DOCUMENT_ACCEPT_ATTRIBUTE = [
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  ...OPPORTUNITY_DOCUMENT_ALLOWED_MIME_TYPES,
].join(',');

export function buildOpportunityDocumentStoragePath(
  opportunityId: string,
  documentId: string,
  fileName: string,
  timestamp: number = Date.now()
): string {
  const safeName = sanitizeStorageFileName(fileName);
  return `${opportunityId}/${documentId}/${timestamp}-${safeName}`;
}

export async function uploadOpportunityDocument(
  client: SupabaseClient<Database>,
  opportunityId: string,
  uploaderId: string,
  file: File,
  meta?: {
    title?: string;
    description?: string;
    documentCategory?: string;
    accessLevel?: DbDocumentAccessLevel;
  }
): Promise<OpportunityDocument> {
  const normalizedMimeType = (file.type || '').trim().toLowerCase();
  if (!normalizedMimeType || !OPPORTUNITY_DOCUMENT_ALLOWED_MIME_SET.has(normalizedMimeType)) {
    throw new Error(
      'Unsupported file type. Supporting documents must be PDF, Word (.doc/.docx), Excel (.xls/.xlsx), PowerPoint (.ppt/.pptx), or PNG/JPEG/WebP images.'
    );
  }
  if (file.size <= 0) {
    throw new Error('Supporting document cannot be empty.');
  }
  if (file.size > OPPORTUNITY_DOCUMENT_MAX_BYTES) {
    throw new Error('Supporting document must be 25 MB or smaller.');
  }

  const documentId = crypto.randomUUID();
  const safeName = sanitizeStorageFileName(file.name);
  const storagePath = buildOpportunityDocumentStoragePath(opportunityId, documentId, file.name);

  const { error: uploadError } = await client.storage
    .from(STORAGE_BUCKETS.opportunityDocuments)
    .upload(storagePath, file, {
      contentType: normalizedMimeType,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const rawTitle = meta?.title?.trim() || safeName;
  const title = rawTitle.length >= 2 ? rawTitle : 'Supporting Document';
  const accessLevel: DbDocumentAccessLevel = meta?.accessLevel ?? 'approved_only';

  let insertedData: Database['public']['Tables']['opportunity_documents']['Row'] | null = null;
  let dbErrorMessage: string | null = null;

  try {
    const { data, error: insertError } = await client
      .from('opportunity_documents')
      .insert({
        id: documentId,
        opportunity_id: opportunityId,
        uploaded_by: uploaderId,
        title,
        document_category: meta?.documentCategory || 'pitch_deck',
        description: meta?.description || null,
        access_level: accessLevel,
        storage_bucket: STORAGE_BUCKETS.opportunityDocuments,
        storage_path: storagePath,
        mime_type: normalizedMimeType,
        file_size_bytes: file.size,
      })
      .select('*')
      .single();

    if (insertError || !data) {
      dbErrorMessage = insertError?.message || 'Unable to register uploaded document.';
    } else {
      insertedData = data;
    }
  } catch (err: unknown) {
    dbErrorMessage = err instanceof Error ? err.message : 'Unable to register uploaded document.';
  }

  if (!insertedData) {
    const originalError = dbErrorMessage || 'Unable to register uploaded document.';
    let cleanupFailureDetail: string | null = null;

    try {
      const { error: removeError } = await client.storage
        .from(STORAGE_BUCKETS.opportunityDocuments)
        .remove([storagePath]);
      if (removeError) {
        cleanupFailureDetail = removeError.message;
      }
    } catch (cleanupErr: unknown) {
      cleanupFailureDetail =
        cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr);
    }

    if (cleanupFailureDetail) {
      console.error(
        `[uploadOpportunityDocument] Failed to clean up newly uploaded storage object "${storagePath}": ${cleanupFailureDetail}`
      );
      throw new Error(
        `${originalError} (Storage cleanup warning: ${cleanupFailureDetail})`
      );
    }

    throw new Error(originalError);
  }

  return {
    id: insertedData.id,
    title: insertedData.title,
    type: insertedData.mime_type.includes('pdf')
      ? 'PDF'
      : insertedData.document_category.toUpperCase(),
    size: formatFileSize(insertedData.file_size_bytes),
    updatedAt: formatShortDate(insertedData.updated_at),
    summary: insertedData.description || 'Verified supporting documentation.',
    accessLevel:
      insertedData.access_level === 'public_preview' ? 'Public Preview' : 'Available Upon Request',
  };
}

export async function uploadMessageAttachment(
  client: SupabaseClient<Database>,
  connectionId: string,
  messageId: string,
  uploaderId: string,
  file: File
): Promise<{ id: string; fileName: string }> {
  const allowedTypes = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ]);
  if (!allowedTypes.has(file.type)) {
    throw new Error('Attachment must be a PDF, image, Word, or Excel file.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Message attachment must be 10 MB or smaller.');
  }

  const safeName = sanitizeStorageFileName(file.name);
  const storagePath = `${connectionId}/${messageId}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await client.storage
    .from(STORAGE_BUCKETS.messageAttachments)
    .upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const { data, error: insertError } = await client
    .from('message_attachments')
    .insert({
      message_id: messageId,
      connection_id: connectionId,
      uploaded_by: uploaderId,
      file_name: safeName,
      storage_bucket: STORAGE_BUCKETS.messageAttachments,
      storage_path: storagePath,
      mime_type: file.type,
      file_size_bytes: file.size,
    })
    .select('id, file_name')
    .single();

  if (insertError || !data) {
    throw new Error(insertError?.message || 'Unable to attach file.');
  }

  return { id: data.id, fileName: data.file_name };
}

/**
 * Downloads a private opportunity document strictly through the RLS-verified Express signed URL route.
 */
export async function getAuthorizedDocumentDownloadUrl(
  documentId: string
): Promise<{ signedUrl: string; fileName: string }> {
  const headers = await getBearerAuthHeaders();
  const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/signed-url`, {
    headers,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Document authorization required.');
  }
  return data;
}

/**
 * Downloads a private message attachment strictly through the RLS-verified Express signed URL route.
 */
export async function getAuthorizedAttachmentDownloadUrl(
  attachmentId: string
): Promise<{ signedUrl: string; fileName: string }> {
  const headers = await getBearerAuthHeaders();
  const res = await fetch(`/api/attachments/${encodeURIComponent(attachmentId)}/signed-url`, {
    headers,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Attachment authorization required.');
  }
  return data;
}

/* ============================================================================
   3. INTEREST REQUESTS, CONNECTIONS, MESSAGING & NOTIFICATIONS (RLS-SCOPED)
   ============================================================================ */

export async function fetchLiveInterestRequests(
  client: SupabaseClient<Database>,
  opportunities: Opportunity[]
): Promise<InterestRequest[]> {
  const { data, error } = await client
    .from('interest_requests')
    .select('*')
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  const oppMap = new Map(opportunities.map((o) => [o.id, o]));

  return data.map((req) => {
    const opp = oppMap.get(req.opportunity_id);
    const statusLabel: InterestRequest['status'] =
      req.status === 'accepted'
        ? 'Accepted'
        : req.status === 'declined' || req.status === 'withdrawn'
        ? 'Declined'
        : 'Pending';

    return {
      id: req.id,
      opportunityId: req.opportunity_id,
      opportunityTitle: opp?.title || 'Opportunity Listing',
      investorName: 'Verified Investor',
      investorOrg: 'Registered Investor Account',
      ownerName: opp?.ownerName || 'Opportunity Owner',
      message: req.intro_message,
      ticketSize: req.indicative_ticket_range,
      status: statusLabel,
      createdAt: formatShortDate(req.created_at),
    };
  });
}

export async function decideLiveInterestRequest(
  client: SupabaseClient<Database>,
  requestId: string,
  decision: 'Accepted' | 'Declined'
): Promise<void> {
  if (!isUuid(requestId)) return;
  const dbStatus: DbInterestStatus = decision === 'Accepted' ? 'accepted' : 'declined';

  const { data: updatedReq, error } = await client
    .from('interest_requests')
    .update({
      status: dbStatus,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', requestId)
    .select('id, opportunity_id, investor_id, owner_id')
    .single();

  if (error || !updatedReq) {
    throw new Error(error?.message || 'Unable to update interest request.');
  }

  // Accepting opens a private investor-owner connection thread
  if (decision === 'Accepted') {
    const { error: connError } = await client.from('connections').insert({
      opportunity_id: updatedReq.opportunity_id,
      interest_request_id: updatedReq.id,
      investor_id: updatedReq.investor_id,
      owner_id: updatedReq.owner_id,
      status: 'active',
    });

    // Ignore Postgres unique-violation (23505) if a connection already exists for this request
    if (connError && connError.code !== '23505') {
      throw new Error(connError.message || 'Interest accepted, but failed to open connection thread.');
    }
  }
}

export async function fetchLiveConversations(
  client: SupabaseClient<Database>,
  currentUserId: string,
  opportunities: Opportunity[]
): Promise<Conversation[]> {
  const { data: conns, error } = await client
    .from('connections')
    .select('*')
    .order('last_message_at', { ascending: false, nullsFirst: false });

  if (error || !conns || conns.length === 0) return [];

  const connIds = conns.map((c) => c.id);
  const partnerIds = conns.map((c) => (c.investor_id === currentUserId ? c.owner_id : c.investor_id));

  const [{ data: msgRows }, { data: partnerSummaries }, { data: attachmentRows }] = await Promise.all([
    client
      .from('messages')
      .select('*')
      .in('connection_id', connIds)
      .order('created_at', { ascending: true }),
    client
      .from('connected_profile_summaries')
      .select('id, full_name, organization, avatar_url')
      .in('id', partnerIds),
    client
      .from('message_attachments')
      .select('id, message_id, file_name')
      .in('connection_id', connIds),
  ]);

  const oppMap = new Map(opportunities.map((o) => [o.id, o]));
  const partnerMap = new Map((partnerSummaries ?? []).map((p) => [p.id, p]));
  const attachmentByMsgId = new Map<string, { id: string; fileName: string }>();
  for (const att of attachmentRows ?? []) {
    if (!attachmentByMsgId.has(att.message_id)) {
      attachmentByMsgId.set(att.message_id, { id: att.id, fileName: att.file_name });
    }
  }
  const msgsByConn = new Map<string, ChatMessage[]>();

  for (const m of msgRows ?? []) {
    const isMe = m.sender_id === currentUserId;
    const partner = partnerMap.get(m.sender_id);
    const att = attachmentByMsgId.get(m.id);
    const list = msgsByConn.get(m.connection_id) ?? [];
    list.push({
      id: m.id,
      sender: isMe ? 'me' : 'them',
      senderName: isMe ? 'You' : partner?.full_name || 'Connected Partner',
      text: m.body,
      timestamp: new Date(m.created_at).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
      attachment: att?.fileName,
      attachmentId: att?.id,
    });
    msgsByConn.set(m.connection_id, list);
  }

  return conns.map((c) => {
    const opp = oppMap.get(c.opportunity_id);
    const partnerId = c.investor_id === currentUserId ? c.owner_id : c.investor_id;
    const partner = partnerMap.get(partnerId);
    const partnerName = partner?.full_name || opp?.ownerName || 'Connected Member';

    return {
      id: c.id,
      partnerName,
      partnerAvatar: partner?.avatar_url || opp?.ownerAvatar || IMAGES.ownerPortrait,
      online: c.status === 'active',
      lastSeen: c.status === 'active' ? 'Active Connection' : 'Archived',
      opportunityId: c.opportunity_id,
      opportunityTitle: opp?.title || 'Connected Opportunity',
      opportunityImage: opp?.image || IMAGES.solarEnergy,
      messages: msgsByConn.get(c.id) ?? [],
    };
  });
}

export async function sendLiveMessage(
  client: SupabaseClient<Database>,
  connectionId: string,
  senderId: string,
  body: string
): Promise<string | null> {
  if (!isUuid(connectionId)) return null;

  const { data, error } = await client
    .from('messages')
    .insert({
      connection_id: connectionId,
      sender_id: senderId,
      body,
    })
    .select('id')
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data?.id ?? null;
}

export async function fetchLiveNotifications(
  client: SupabaseClient<Database>,
  userId: string
): Promise<UserNotification[]> {
  const { data, error } = await client
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error || !data) return [];

  return data.map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    actionUrl: n.action_url ?? undefined,
    isRead: n.is_read,
    createdAt: formatShortDate(n.created_at),
  }));
}

export async function markLiveNotificationRead(
  client: SupabaseClient<Database>,
  notificationId: string
): Promise<void> {
  if (!isUuid(notificationId)) return;

  const { error } = await client
    .from('notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('id', notificationId);

  if (error) {
    throw new Error(error.message);
  }
}

/* ============================================================================
   4. USER PROFILE, INVESTOR PREFERENCES & ADMIN USER GOVERNANCE
   ============================================================================ */

export async function updateLiveUserProfile(
  client: SupabaseClient<Database>,
  userId: string,
  updates: {
    fullName?: string;
    organization?: string;
    location?: string;
    avatarUrl?: string;
  }
): Promise<void> {
  const payload: Database['public']['Tables']['profiles']['Update'] = {};
  if (typeof updates.fullName === 'string' && updates.fullName.trim().length >= 2) {
    payload.full_name = updates.fullName.trim();
  }
  if (typeof updates.organization === 'string') {
    payload.organization = updates.organization.trim() || null;
  }
  if (typeof updates.location === 'string') {
    payload.location = updates.location.trim() || null;
  }
  if (typeof updates.avatarUrl === 'string') {
    payload.avatar_url = updates.avatarUrl;
  }

  if (Object.keys(payload).length === 0) return;

  const { error } = await client.from('profiles').update(payload).eq('id', userId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateLiveInvestorFocusSectors(
  client: SupabaseClient<Database>,
  userId: string,
  sectors: string[]
): Promise<void> {
  const { error } = await client
    .from('investor_profiles')
    .upsert({ user_id: userId, focus_sectors: sectors }, { onConflict: 'user_id' });

  if (error) {
    throw new Error(error.message);
  }
}

export async function fetchLivePlatformUsers(
  client: SupabaseClient<Database>
): Promise<PlatformUser[]> {
  const { data, error } = await client
    .from('profiles')
    .select('id, full_name, email, role, location, account_status, created_at')
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  return data.map((u) => ({
    id: u.id,
    name: u.full_name,
    email: u.email,
    role: u.role as DbAccountRole,
    location: u.location || 'Global',
    status: mapAccountStatusLabel(u.account_status),
    joinedAt: formatShortDate(u.created_at),
  }));
}

export async function toggleLivePlatformUserStatus(
  client: SupabaseClient<Database>,
  adminId: string,
  targetUserId: string,
  currentStatus: PlatformUser['status']
): Promise<void> {
  if (!isUuid(targetUserId)) return;
  const nextStatus: DbAccountStatus = currentStatus === 'Active' ? 'suspended' : 'active';

  const { error } = await client
    .from('profiles')
    .update({ account_status: nextStatus })
    .eq('id', targetUserId);

  if (error) {
    throw new Error(error.message);
  }

  await client.from('admin_audit_logs').insert({
    actor_id: adminId,
    actor_role: 'admin',
    action: nextStatus === 'suspended' ? 'suspend_user' : 'reactivate_user',
    target_table: 'profiles',
    target_id: targetUserId,
    metadata: { nextStatus } as unknown as Json,
  });
}
