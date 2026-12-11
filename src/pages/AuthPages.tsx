import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import { AccountRole } from '../types';
import { ROUTES } from '../lib/constants';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '../lib/validation';
import { PublicLayout } from '../components/PublicLayout';
import { SafeImage } from '../components/SafeImage';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { initSupabaseBrowserClient, isLiveSupabaseEnabled } from '../lib/supabase/client';
import {
  AuthActionError,
  completeOAuthCallbackLive,
  getDashboardPathForRole,
  isSelfRegisterRole,
  normalizeAuthErrorMessage,
  parseOAuthCallbackParams,
  requestPasswordResetLive,
  resendVerificationEmailLive,
  resolvePostAuthRedirectPath,
  sanitizePostAuthRedirectPath,
  SelfRegisterRole,
  signInLiveUser,
  signInWithGoogleLive,
  signOutLiveUser,
  signUpLiveUser,
  updatePasswordLive,
} from '../services/supabaseData';
import {
  buildPaystackVerificationPath,
  getPendingPaystackPayment,
} from '../services/payments';

const RESEND_COOLDOWN_SECONDS = 60;

interface AuthLoginProps {
  currentRole: AccountRole | null;
  onAuthSuccess: (role: AccountRole, details?: { id?: string; name?: string; email?: string }) => void;
}

interface AuthRegisterProps {
  currentRole: AccountRole | null;
  onAuthSuccess?: (role: AccountRole, details?: { id?: string; name?: string; email?: string }) => void;
}

const GoogleMark: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.29 14.3a7.21 7.21 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l4-3.1Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l4 3.1C6.23 6.86 8.88 4.75 12 4.75Z"
    />
  </svg>
);

export function getDashboardRouteForRole(role: AccountRole): string {
  return getDashboardPathForRole(role);
}

function getAccountTypeLabel(role: SelfRegisterRole): string {
  return role === 'owner' ? 'Opportunity Owner' : 'Investor';
}

function extractPaystackReferenceFromPath(path: string | null): string | null {
  if (!path) return null;
  const queryStart = path.indexOf('?');
  if (queryStart === -1) return null;
  const params = new URLSearchParams(path.slice(queryStart + 1));
  const ref = (params.get('reference') || params.get('trxref') || '').trim();
  return ref || null;
}

function useCooldownTimer(initialSeconds = 0) {
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  return {
    secondsLeft,
    isCoolingDown: secondsLeft > 0,
    startCooldown: (seconds = RESEND_COOLDOWN_SECONDS) => setSecondsLeft(seconds),
  };
}

function useLiveSupabaseMode(): boolean {
  const [live, setLive] = useState<boolean>(() => isLiveSupabaseEnabled());

  useEffect(() => {
    let active = true;
    void initSupabaseBrowserClient().then((client) => {
      if (active) {
        setLive(Boolean(client));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return live;
}

/* ============================================================================
   1. LOGIN PAGE (/login)
   ============================================================================ */
export const LoginPage: React.FC<AuthLoginProps> = ({ currentRole, onAuthSuccess }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const routeState =
    (location.state as {
      from?: string;
      authRequired?: boolean;
      resetSuccess?: boolean;
      authError?: string;
      emailVerified?: boolean;
      paymentReference?: string;
    } | null) ?? null;

  const queryRedirect = searchParams.get('redirect');
  const pendingPayment = getPendingPaystackPayment();
  const safeRequestedPath =
    sanitizePostAuthRedirectPath(queryRedirect) ||
    sanitizePostAuthRedirectPath(routeState?.from) ||
    (pendingPayment ? buildPaystackVerificationPath(pendingPayment.reference) : null);

  const pendingPaymentReference =
    routeState?.paymentReference ||
    extractPaystackReferenceFromPath(safeRequestedPath) ||
    pendingPayment?.reference ||
    null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [selectedRole, setSelectedRole] = useState<AccountRole>('investor');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [authError, setAuthError] = useState<string | null>(routeState?.authError ?? null);
  const [needsEmailResend, setNeedsEmailResend] = useState(false);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [googleNotice, setGoogleNotice] = useState(false);

  const submitLockRef = useRef(false);
  const resendCooldown = useCooldownTimer(0);
  const liveSupabase = useLiveSupabaseMode();

  // Handle any OAuth error query/hash parameters redirected directly to /login
  useEffect(() => {
    const parsed = parseOAuthCallbackParams(location.search, location.hash);
    if (parsed.errorCode || parsed.errorDescription) {
      setAuthError(
        normalizeAuthErrorMessage(
          { code: parsed.errorCode ?? '', message: parsed.errorDescription ?? parsed.errorCode ?? '' },
          'Sign-in could not be completed. Please try again.'
        )
      );
    }
  }, [location.search, location.hash]);

  // Redirect already authenticated users away from /login without looping, respecting role authorization
  useEffect(() => {
    if (currentRole && !isSubmitting) {
      navigate(resolvePostAuthRedirectPath(currentRole, safeRequestedPath), { replace: true });
    }
  }, [currentRole, isSubmitting, navigate, safeRequestedPath]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting || isGoogleLoading) return;

    setGoogleNotice(false);
    setAuthError(null);
    setNeedsEmailResend(false);
    setResendStatus(null);

    const parsed = loginSchema.safeParse({ email, password });

    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    submitLockRef.current = true;
    setIsSubmitting(true);

    const liveClient = await initSupabaseBrowserClient();
    if (liveClient) {
      try {
        const liveProfile = await signInLiveUser(parsed.data.email, parsed.data.password);
        onAuthSuccess(liveProfile.role, {
          id: liveProfile.id,
          name: liveProfile.profile.name,
          email: liveProfile.profile.email,
        });
        navigate(resolvePostAuthRedirectPath(liveProfile.role, safeRequestedPath), {
          replace: true,
        });
      } catch (err: unknown) {
        setAuthError(
          normalizeAuthErrorMessage(err, 'Unable to sign in. Please check your credentials.')
        );
        if (err instanceof AuthActionError && err.isEmailNotConfirmed) {
          setNeedsEmailResend(true);
        }
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
      return;
    }

    // Preview fallback when Supabase environment is not configured — always respect selectedRole
    const targetRole: AccountRole = selectedRole;

    window.setTimeout(() => {
      onAuthSuccess(targetRole, { email: parsed.data.email });
      submitLockRef.current = false;
      setIsSubmitting(false);
      navigate(resolvePostAuthRedirectPath(targetRole, safeRequestedPath), { replace: true });
    }, 250);
  };

  const handleResendFromLogin = async () => {
    if (isResending || resendCooldown.isCoolingDown || !email.trim()) return;
    setIsResending(true);
    setResendStatus(null);
    try {
      await resendVerificationEmailLive(email.trim());
      setResendStatus(
        'Verification email sent. Please check your inbox and spam folder before signing in.'
      );
      resendCooldown.startCooldown();
    } catch (err: unknown) {
      setAuthError(
        normalizeAuthErrorMessage(err, 'Unable to resend verification email right now.')
      );
      resendCooldown.startCooldown();
    } finally {
      setIsResending(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isGoogleLoading || isSubmitting) return;
    setAuthError(null);
    setGoogleNotice(false);
    const liveClient = await initSupabaseBrowserClient();
    if (!liveClient) {
      setGoogleNotice(true);
      return;
    }
    setIsGoogleLoading(true);
    try {
      await signInWithGoogleLive({ nextPath: safeRequestedPath });
    } catch (err: unknown) {
      setAuthError(
        normalizeAuthErrorMessage(err, 'Unable to start Google sign-in. Please try again.')
      );
      setIsGoogleLoading(false);
    }
  };

  return (
    <PublicLayout currentRole={currentRole} minimalHeader>
      <main className="flex-1 flex items-center justify-center px-6 py-12 md:py-16">
        <div className="max-w-md w-full bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-10 shadow-sm flex flex-col gap-6">
          <header className="flex flex-col gap-2 text-center">
            <h1 className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface">
              Welcome Back
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Sign in to access your OpportunityScout workspace.
            </p>
          </header>

          {pendingPaymentReference && (
            <div
              role="status"
              className="rounded-md bg-soft-beige/80 dark:bg-dark-surface-container-low border border-gold-accent/50 px-4 py-3 text-body-sm text-charcoal dark:text-dark-on-surface flex items-start gap-2.5"
            >
              <CreditCard className="w-4 h-4 text-gold-accent shrink-0 mt-0.5" />
              <span>
                Sign in to complete server-side verification of your Paystack payment (
                <strong className="font-mono">{pendingPaymentReference}</strong>). You will be
                returned automatically once signed in.
              </span>
            </div>
          )}

          {routeState?.authRequired && safeRequestedPath && !pendingPaymentReference && (
            <div
              role="status"
              className="rounded-md bg-soft-beige/80 dark:bg-dark-surface-container-low border border-gold-accent/40 px-4 py-3 text-body-sm text-charcoal dark:text-dark-on-surface flex items-start gap-2.5"
            >
              <Lock className="w-4 h-4 text-gold-accent shrink-0 mt-0.5" />
              <span>
                Please sign in to access <strong className="font-semibold">{safeRequestedPath}</strong>. Private dashboards are protected.
              </span>
            </div>
          )}

          {routeState?.resetSuccess && (
            <div
              role="status"
              className="rounded-md bg-success-container border border-success/40 px-4 py-3 text-body-sm text-on-success-container flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Your password has been updated. Sign in with your new credentials.</span>
            </div>
          )}

          {routeState?.emailVerified && (
            <div
              role="status"
              className="rounded-md bg-success-container border border-success/40 px-4 py-3 text-body-sm text-on-success-container flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Your email address is verified. Sign in to access your workspace.</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-email" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                Email Address
              </label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                disabled={isSubmitting || isGoogleLoading}
                error={Boolean(fieldErrors.email)}
              />
              {fieldErrors.email && (
                <p role="alert" className="text-body-sm text-light-error">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="login-password" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                  Password
                </label>
                <Link
                  to={ROUTES.forgotPassword}
                  className="font-body text-body-sm text-light-primary dark:text-dark-primary hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  disabled={isSubmitting || isGoogleLoading}
                  error={Boolean(fieldErrors.password)}
                  className="pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-light-on-surface-variant hover:text-charcoal cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {fieldErrors.password && (
                <p role="alert" className="text-body-sm text-light-error">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            {authError && (
              <div
                role="alert"
                className="rounded-md bg-light-error-container border border-light-error/40 px-4 py-3 text-body-sm text-light-on-error-container flex flex-col gap-2"
              >
                <span>{authError}</span>
                {needsEmailResend && liveSupabase && (
                  <button
                    type="button"
                    disabled={isResending || resendCooldown.isCoolingDown}
                    onClick={handleResendFromLogin}
                    className="self-start font-semibold underline disabled:opacity-60 cursor-pointer"
                  >
                    {isResending
                      ? 'Sending verification email...'
                      : resendCooldown.isCoolingDown
                      ? `Resend available in ${resendCooldown.secondsLeft}s`
                      : 'Resend verification email'}
                  </button>
                )}
              </div>
            )}

            {resendStatus && (
              <div
                role="status"
                className="rounded-md bg-success-container border border-success/40 px-4 py-3 text-body-sm text-on-success-container"
              >
                {resendStatus}
              </div>
            )}

            {!liveSupabase && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="login-role" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                  Workspace Role (Preview Mode)
                </label>
                <select
                  id="login-role"
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value as AccountRole)}
                  className="h-11 w-full rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 text-body-md text-charcoal dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
                >
                  <option value="investor">Investor Workspace (/investor)</option>
                  <option value="owner">Opportunity Owner Workspace (/owner)</option>
                  <option value="admin">Administrator Workspace (/admin)</option>
                </select>
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isSubmitting || isGoogleLoading}
              className="w-full mt-1"
            >
              {isSubmitting ? 'Signing In...' : 'Sign In'}
            </Button>
          </form>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-light-outline-variant dark:bg-dark-outline-variant" />
            <span className="font-body text-label-sm text-light-on-surface-variant">or continue with</span>
            <div className="h-px flex-1 bg-light-outline-variant dark:bg-dark-outline-variant" />
          </div>

          <Button
            type="button"
            variant="secondary"
            size="lg"
            disabled={isSubmitting || isGoogleLoading}
            onClick={handleGoogleSignIn}
            className="w-full"
          >
            {isGoogleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <GoogleMark />
            )}
            <span>{isGoogleLoading ? 'Redirecting to Google...' : 'Continue with Google'}</span>
          </Button>

          {googleNotice && (
            <p role="status" className="rounded bg-cream dark:bg-dark-surface-container-low border border-light-outline-variant px-3.5 py-2.5 text-body-sm text-light-on-surface-variant">
              Google sign-in is unavailable in local preview mode.
            </p>
          )}

          <p className="font-body text-body-sm text-center text-light-on-surface-variant dark:text-dark-on-surface-variant pt-2 border-t border-light-outline-variant/60">
            New to OpportunityScout?{' '}
            <Link
              to={
                safeRequestedPath
                  ? `${ROUTES.register}?redirect=${encodeURIComponent(safeRequestedPath)}`
                  : ROUTES.register
              }
              className="text-light-primary dark:text-dark-primary font-semibold hover:underline"
            >
              Create an account
            </Link>
          </p>
        </div>
      </main>
    </PublicLayout>
  );
};

/* ============================================================================
   2. REGISTER PAGE (/register) — Account Type Selection -> Registration Form
   ============================================================================ */
export const RegisterPage: React.FC<AuthRegisterProps> = ({ currentRole, onAuthSuccess }) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const roleParam = searchParams.get('role');
  const redirectParam = searchParams.get('redirect');
  const pendingPayment = getPendingPaystackPayment();
  const safeRequestedPath =
    sanitizePostAuthRedirectPath(redirectParam) ||
    (pendingPayment ? buildPaystackVerificationPath(pendingPayment.reference) : null);

  const initialRole: SelfRegisterRole | null = isSelfRegisterRole(roleParam) ? roleParam : null;

  const [step, setStep] = useState<'account-type' | 'details'>(initialRole ? 'details' : 'account-type');
  const [accountType, setAccountType] = useState<SelfRegisterRole>(initialRole ?? 'investor');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [googleNotice, setGoogleNotice] = useState(false);

  const submitLockRef = useRef(false);
  const liveSupabase = useLiveSupabaseMode();

  // Keep selected registration role synchronized when navigating via /register?role=... links
  useEffect(() => {
    if (isSelfRegisterRole(roleParam)) {
      setAccountType(roleParam);
      setStep('details');
    }
  }, [roleParam]);

  useEffect(() => {
    if (currentRole && !isSubmitting) {
      navigate(resolvePostAuthRedirectPath(currentRole, safeRequestedPath), { replace: true });
    }
  }, [currentRole, isSubmitting, navigate, safeRequestedPath]);

  const handleSelectAccountType = (type: SelfRegisterRole) => {
    setAccountType(type);
    setStep('details');
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('role', type);
    setSearchParams(nextParams, { replace: true });
  };

  const handleChangeAccountType = () => {
    setStep('account-type');
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('role');
    setSearchParams(nextParams, { replace: true });
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting || isGoogleLoading) return;

    setGoogleNotice(false);
    setSubmitError(null);
    const parsed = registerSchema.safeParse({
      fullName,
      email,
      password,
      confirmPassword,
      accountType,
      agreedToTerms,
    });

    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    submitLockRef.current = true;
    setIsSubmitting(true);

    const liveClient = await initSupabaseBrowserClient();
    if (liveClient) {
      try {
        const result = await signUpLiveUser({
          email: parsed.data.email,
          password: parsed.data.password,
          fullName: parsed.data.fullName,
          accountType: parsed.data.accountType,
        });

        if (!result.needsEmailConfirmation) {
          if (result.authProfile) {
            onAuthSuccess?.(result.authProfile.role, {
              id: result.authProfile.id,
              name: result.authProfile.profile.name,
              email: result.authProfile.profile.email,
            });
            navigate(resolvePostAuthRedirectPath(result.authProfile.role, safeRequestedPath), {
              replace: true,
            });
          } else {
            navigate(
              safeRequestedPath
                ? `${ROUTES.login}?redirect=${encodeURIComponent(safeRequestedPath)}`
                : ROUTES.login,
              {
                state: { emailVerified: true, from: safeRequestedPath ?? undefined },
                replace: true,
              }
            );
          }
          return;
        }

        navigate(ROUTES.verifyEmail, {
          state: {
            email: parsed.data.email,
            fullName: parsed.data.fullName,
            accountType: parsed.data.accountType,
            possibleExistingAccount: result.possibleExistingAccount,
          },
          replace: true,
        });
        return;
      } catch (err: unknown) {
        setSubmitError(
          normalizeAuthErrorMessage(err, 'Unable to create your account. Please try again.')
        );
        return;
      } finally {
        submitLockRef.current = false;
        setIsSubmitting(false);
      }
    }

    submitLockRef.current = false;
    setIsSubmitting(false);
    navigate(ROUTES.verifyEmail, {
      state: {
        email: parsed.data.email,
        fullName: parsed.data.fullName,
        accountType: parsed.data.accountType,
      },
    });
  };

  const handleGoogleRegister = async () => {
    if (isGoogleLoading || isSubmitting) return;
    setSubmitError(null);
    setGoogleNotice(false);
    const liveClient = await initSupabaseBrowserClient();
    if (!liveClient) {
      setGoogleNotice(true);
      return;
    }
    setIsGoogleLoading(true);
    try {
      await signInWithGoogleLive({ accountType, nextPath: safeRequestedPath });
    } catch (err: unknown) {
      setSubmitError(
        normalizeAuthErrorMessage(err, 'Unable to start Google sign-up. Please try again.')
      );
      setIsGoogleLoading(false);
    }
  };

  return (
    <PublicLayout currentRole={currentRole} minimalHeader>
      <main className="flex-1 flex items-center justify-center px-6 py-12 md:py-16">
        {step === 'account-type' ? (
          <section className="max-w-4xl w-full flex flex-col items-center gap-8">
            <header className="text-center flex flex-col gap-3 max-w-xl">
              <p className="font-body text-label-md uppercase tracking-widest text-gold-accent">
                Step 1 of 2 · Account Type
              </p>
              <h1 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface">
                How Will You Use OpportunityScout?
              </h1>
              <p className="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Select your account type before completing registration so we can tailor your workspace.
              </p>
            </header>

            <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
              {/* Investor Card */}
              <article className="bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg overflow-hidden shadow-sm hover:border-gold-accent transition-colors flex flex-col justify-between">
                <div>
                  <SafeImage
                    src={IMAGES.investorPortrait}
                    alt="Investor reviewing curated investment opportunities"
                    fallbackTitle="Investor"
                    className="w-full h-56 object-cover"
                  />
                  <div className="p-6 flex flex-col gap-2.5">
                    <div className="flex items-center gap-2 text-gold-accent">
                      <TrendingUp className="w-5 h-5" />
                      <span className="font-body text-label-md uppercase tracking-wider">Investor Account</span>
                    </div>
                    <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                      I&apos;m an Investor
                    </h2>
                    <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                      Discover promising businesses, innovative ideas, and executive talent with structured due-diligence briefs and direct introductions.
                    </p>
                  </div>
                </div>
                <div className="px-6 pb-6">
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    onClick={() => handleSelectAccountType('investor')}
                    className="w-full"
                  >
                    <span>Continue as Investor</span>
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </div>
              </article>

              {/* Opportunity Owner Card */}
              <article className="bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg overflow-hidden shadow-sm hover:border-gold-accent transition-colors flex flex-col justify-between">
                <div>
                  <SafeImage
                    src={IMAGES.ownerPortrait}
                    alt="Entrepreneur preparing an opportunity profile for investors"
                    fallbackTitle="Opportunity Owner"
                    className="w-full h-56 object-cover"
                  />
                  <div className="p-6 flex flex-col gap-2.5">
                    <div className="flex items-center gap-2 text-gold-accent">
                      <Briefcase className="w-5 h-5" />
                      <span className="font-body text-label-md uppercase tracking-wider">Owner Account</span>
                    </div>
                    <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                      I&apos;m an Opportunity Owner
                    </h2>
                    <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                      Showcase your business, concept, or specialized talent to aligned investors while maintaining control over confidential documents.
                    </p>
                  </div>
                </div>
                <div className="px-6 pb-6">
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    onClick={() => handleSelectAccountType('owner')}
                    className="w-full"
                  >
                    <span>Continue as Opportunity Owner</span>
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </div>
              </article>
            </div>

            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Already have an account?{' '}
              <Link
                to={
                  safeRequestedPath
                    ? `${ROUTES.login}?redirect=${encodeURIComponent(safeRequestedPath)}`
                    : ROUTES.login
                }
                className="text-light-primary dark:text-dark-primary font-semibold hover:underline"
              >
                Sign in
              </Link>
            </p>
          </section>
        ) : (
          <div className="max-w-lg w-full bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-10 shadow-sm flex flex-col gap-6">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleChangeAccountType}
                disabled={isSubmitting || isGoogleLoading}
                className="inline-flex items-center gap-1.5 font-body text-label-md text-light-on-surface-variant hover:text-charcoal cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Change account type</span>
              </button>
              <span className="font-body text-label-sm uppercase tracking-wider text-gold-accent font-semibold">
                Step 2 of 2
              </span>
            </div>

            <header className="flex flex-col gap-1.5">
              <h1 className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface">
                Create Your {getAccountTypeLabel(accountType)} Account
              </h1>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Complete your profile details to begin using OpportunityScout.
              </p>
            </header>

            <form onSubmit={handleRegisterSubmit} noValidate className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="reg-fullname" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                  Full Name
                </label>
                <Input
                  id="reg-fullname"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  disabled={isSubmitting || isGoogleLoading}
                  error={Boolean(fieldErrors.fullName)}
                />
                {fieldErrors.fullName && (
                  <p role="alert" className="text-body-sm text-light-error">
                    {fieldErrors.fullName}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="reg-email" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                  Email Address
                </label>
                <Input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  disabled={isSubmitting || isGoogleLoading}
                  error={Boolean(fieldErrors.email)}
                />
                {fieldErrors.email && (
                  <p role="alert" className="text-body-sm text-light-error">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="reg-password" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                  Password
                </label>
                <div className="relative">
                  <Input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters, 1 uppercase, 1 number"
                    disabled={isSubmitting || isGoogleLoading}
                    error={Boolean(fieldErrors.password)}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-light-on-surface-variant hover:text-charcoal cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p role="alert" className="text-body-sm text-light-error">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="reg-confirm-password" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                  Confirm Password
                </label>
                <div className="relative">
                  <Input
                    id="reg-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your password"
                    disabled={isSubmitting || isGoogleLoading}
                    error={Boolean(fieldErrors.confirmPassword)}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-light-on-surface-variant hover:text-charcoal cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.confirmPassword && (
                  <p role="alert" className="text-body-sm text-light-error">
                    {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={agreedToTerms}
                    disabled={isSubmitting || isGoogleLoading}
                    onChange={(e) => setAgreedToTerms(e.target.checked)}
                    className="mt-1 rounded border-light-outline-variant text-light-primary focus:ring-light-primary"
                  />
                  <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    I agree to the{' '}
                    <Link to={ROUTES.shared} className="text-light-primary hover:underline">
                      Terms &amp; Conditions
                    </Link>{' '}
                    and{' '}
                    <Link to={ROUTES.shared} className="text-light-primary hover:underline">
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>
                {fieldErrors.agreedToTerms && (
                  <p role="alert" className="text-body-sm text-light-error">
                    {fieldErrors.agreedToTerms}
                  </p>
                )}
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="rounded-md bg-light-error-container border border-light-error/40 px-4 py-3 text-body-sm text-light-on-error-container"
                >
                  {submitError}
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={isSubmitting || isGoogleLoading}
                className="w-full mt-1"
              >
                {isSubmitting ? 'Creating Account...' : 'Create Account'}
              </Button>
            </form>

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-light-outline-variant dark:bg-dark-outline-variant" />
              <span className="font-body text-label-sm text-light-on-surface-variant">or register with</span>
              <div className="h-px flex-1 bg-light-outline-variant dark:bg-dark-outline-variant" />
            </div>

            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={isSubmitting || isGoogleLoading}
              onClick={handleGoogleRegister}
              className="w-full"
            >
              {isGoogleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <GoogleMark />
              )}
              <span>{isGoogleLoading ? 'Redirecting to Google...' : 'Continue with Google'}</span>
            </Button>

            {googleNotice && (
              <p role="status" className="rounded bg-cream dark:bg-dark-surface-container-low border border-light-outline-variant px-3.5 py-2.5 text-body-sm text-light-on-surface-variant">
                Google registration is unavailable in local preview mode.
              </p>
            )}

            <p className="font-body text-body-sm text-center text-light-on-surface-variant dark:text-dark-on-surface-variant pt-2 border-t border-light-outline-variant/60">
              Already registered?{' '}
              <Link
                to={
                  safeRequestedPath
                    ? `${ROUTES.login}?redirect=${encodeURIComponent(safeRequestedPath)}`
                    : ROUTES.login
                }
                className="text-light-primary dark:text-dark-primary font-semibold hover:underline"
              >
                Sign in
              </Link>
            </p>
          </div>
        )}
      </main>
    </PublicLayout>
  );
};

/* ============================================================================
   3. FORGOT PASSWORD PAGE (/forgot-password)
   ============================================================================ */
export const ForgotPasswordPage: React.FC<{ currentRole: AccountRole | null }> = ({ currentRole }) => {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submitLockRef = useRef(false);
  const cooldown = useCooldownTimer(0);

  const sendResetEmail = async (targetEmail: string) => {
    if (submitLockRef.current || isSubmitting || cooldown.isCoolingDown) return;

    submitLockRef.current = true;
    setIsSubmitting(true);
    setError(null);

    try {
      const liveClient = await initSupabaseBrowserClient();
      if (liveClient) {
        await requestPasswordResetLive(targetEmail);
      }
      setSubmitted(true);
      cooldown.startCooldown();
    } catch (err: unknown) {
      setError(
        normalizeAuthErrorMessage(
          err,
          'Unable to send password reset instructions right now. Please try again later.'
        )
      );
      if (err instanceof AuthActionError && err.isRateLimited) {
        cooldown.startCooldown();
      }
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
      return;
    }
    await sendResetEmail(parsed.data.email);
  };

  return (
    <PublicLayout currentRole={currentRole} minimalHeader>
      <main className="flex-1 flex items-center justify-center px-6 py-12 md:py-16">
        <div className="max-w-md w-full bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-10 shadow-sm flex flex-col gap-6">
          <div className="w-12 h-12 rounded-full bg-soft-beige dark:bg-dark-surface-container-low text-gold-accent flex items-center justify-center mx-auto">
            <KeyRound className="w-6 h-6" />
          </div>

          <header className="text-center flex flex-col gap-2">
            <h1 className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface">
              Reset Your Password
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Enter your registered email address and we will send a secure link to set a new password.
            </p>
          </header>

          {submitted ? (
            <div className="flex flex-col gap-5">
              <div
                role="status"
                className="rounded-md bg-success-container border border-success/40 p-4 text-body-sm text-on-success-container flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  If an account matches <strong>{email}</strong>, password reset instructions have been sent. Open the link in your email to choose a new password.
                </span>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-md bg-light-error-container border border-light-error/40 px-4 py-3 text-body-sm text-light-on-error-container"
                >
                  {error}
                </div>
              )}

              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={isSubmitting || cooldown.isCoolingDown}
                onClick={() => void sendResetEmail(email)}
                className="w-full"
              >
                <RefreshCw className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? 'Sending...'
                    : cooldown.isCoolingDown
                    ? `Resend Available in ${cooldown.secondsLeft}s`
                    : 'Send Reset Email Again'}
                </span>
              </Button>

              <Link to={ROUTES.login} className="text-center font-body text-body-sm text-light-primary hover:underline">
                Return to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="forgot-email" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                  Email Address
                </label>
                <Input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  disabled={isSubmitting}
                  error={Boolean(error)}
                />
                {error && (
                  <p role="alert" className="text-body-sm text-light-error">
                    {error}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={isSubmitting || cooldown.isCoolingDown}
                className="w-full"
              >
                {isSubmitting
                  ? 'Sending Reset Link...'
                  : cooldown.isCoolingDown
                  ? `Please Wait (${cooldown.secondsLeft}s)`
                  : 'Send Reset Link'}
              </Button>

              <Link
                to={ROUTES.login}
                className="inline-flex items-center justify-center gap-1.5 font-body text-body-sm text-light-on-surface-variant hover:text-charcoal pt-2"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Sign In</span>
              </Link>
            </form>
          )}
        </div>
      </main>
    </PublicLayout>
  );
};

/* ============================================================================
   4. RESET PASSWORD PAGE (/reset-password)
   ============================================================================ */
export const ResetPasswordPage: React.FC<{ currentRole: AccountRole | null }> = ({ currentRole }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [recoveryState, setRecoveryState] = useState<'checking' | 'ready' | 'invalid'>(
    isLiveSupabaseEnabled() ? 'checking' : 'ready'
  );
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);

  const submitLockRef = useRef(false);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const verifyRecoverySession = async () => {
      const parsed = parseOAuthCallbackParams(location.search, location.hash);
      if (parsed.errorCode || parsed.errorDescription) {
        if (!active) return;
        setRecoveryMessage(
          normalizeAuthErrorMessage(
            {
              code: parsed.errorCode ?? '',
              message: parsed.errorDescription ?? parsed.errorCode ?? '',
            },
            'This password reset link is invalid or has expired.'
          )
        );
        setRecoveryState('invalid');
        return;
      }

      const client = await initSupabaseBrowserClient();
      if (!active) return;
      if (!client) {
        setRecoveryState('ready');
        return;
      }

      const { data: authSub } = client.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if (event === 'PASSWORD_RECOVERY' || session) {
          setRecoveryState('ready');
        }
      });
      unsubscribe = () => authSub.subscription.unsubscribe();

      try {
        if (parsed.code) {
          const { data: existing } = await client.auth.getSession();
          if (!existing.session) {
            const { error } = await client.auth.exchangeCodeForSession(parsed.code);
            if (error && active) {
              setRecoveryMessage(
                normalizeAuthErrorMessage(
                  error,
                  'This password reset link has expired or was already used.'
                )
              );
              setRecoveryState('invalid');
              return;
            }
          }
        } else if (parsed.accessToken && parsed.refreshToken) {
          const { error } = await client.auth.setSession({
            access_token: parsed.accessToken,
            refresh_token: parsed.refreshToken,
          });
          if (error && active) {
            setRecoveryMessage(
              normalizeAuthErrorMessage(
                error,
                'This password reset link has expired or was already used.'
              )
            );
            setRecoveryState('invalid');
            return;
          }
        }

        const { data: sessionData } = await client.auth.getSession();
        if (!active) return;
        if (sessionData.session) {
          setRecoveryState('ready');
        } else {
          setRecoveryMessage(
            'Your password reset link is missing or has expired. Please request a fresh reset link.'
          );
          setRecoveryState('invalid');
        }
      } catch (err: unknown) {
        if (!active) return;
        setRecoveryMessage(
          normalizeAuthErrorMessage(
            err,
            'Your password reset link could not be verified. Please request a new link.'
          )
        );
        setRecoveryState('invalid');
      }
    };

    void verifyRecoverySession();

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [location.search, location.hash]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting) return;

    setSubmitError(null);
    const parsed = resetPasswordSchema.safeParse({ password, confirmPassword });
    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    submitLockRef.current = true;
    setIsSubmitting(true);

    try {
      if (isLiveSupabaseEnabled()) {
        await updatePasswordLive(parsed.data.password);
        await signOutLiveUser();
      }
      navigate(ROUTES.login, { state: { resetSuccess: true }, replace: true });
    } catch (err: unknown) {
      setSubmitError(
        normalizeAuthErrorMessage(err, 'Unable to update your password. Please try again.')
      );
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <PublicLayout currentRole={currentRole} minimalHeader>
      <main className="flex-1 flex items-center justify-center px-6 py-12 md:py-16">
        <div className="max-w-md w-full bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-10 shadow-sm flex flex-col gap-6">
          <div className="w-12 h-12 rounded-full bg-soft-beige dark:bg-dark-surface-container-low text-gold-accent flex items-center justify-center mx-auto">
            {recoveryState === 'checking' ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : recoveryState === 'invalid' ? (
              <AlertCircle className="w-6 h-6 text-light-error" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </div>

          <header className="text-center flex flex-col gap-2">
            <h1 className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface">
              {recoveryState === 'checking'
                ? 'Verifying Reset Link'
                : recoveryState === 'invalid'
                ? 'Reset Link Expired'
                : 'Create New Password'}
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {recoveryState === 'checking'
                ? 'Please wait while we verify your password recovery session...'
                : recoveryState === 'invalid'
                ? recoveryMessage ||
                  'Your password reset link is invalid or expired. Request a new link to continue.'
                : 'Choose a strong password with at least 8 characters, one uppercase letter, and one number.'}
            </p>
          </header>

          {recoveryState === 'invalid' ? (
            <div className="flex flex-col gap-3">
              <Link to={ROUTES.forgotPassword} className="block">
                <Button variant="primary" size="lg" className="w-full">
                  Request New Reset Link
                </Button>
              </Link>
              <Link to={ROUTES.login} className="text-center font-body text-body-sm text-light-primary hover:underline">
                Return to Sign In
              </Link>
            </div>
          ) : recoveryState === 'ready' ? (
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="reset-password" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                  New Password
                </label>
                <div className="relative">
                  <Input
                    id="reset-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter new password"
                    disabled={isSubmitting}
                    error={Boolean(fieldErrors.password)}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-light-on-surface-variant hover:text-charcoal cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p role="alert" className="text-body-sm text-light-error">
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="reset-confirm" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Input
                    id="reset-confirm"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    disabled={isSubmitting}
                    error={Boolean(fieldErrors.confirmPassword)}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-light-on-surface-variant hover:text-charcoal cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.confirmPassword && (
                  <p role="alert" className="text-body-sm text-light-error">
                    {fieldErrors.confirmPassword}
                  </p>
                )}
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="rounded-md bg-light-error-container border border-light-error/40 px-4 py-3 text-body-sm text-light-on-error-container"
                >
                  {submitError}
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                disabled={isSubmitting}
                className="w-full mt-1"
              >
                {isSubmitting ? 'Updating Password...' : 'Update Password'}
              </Button>
            </form>
          ) : null}
        </div>
      </main>
    </PublicLayout>
  );
};

/* ============================================================================
   5. EMAIL VERIFICATION PAGE (/verify-email)
   ============================================================================ */
export const VerifyEmailPage: React.FC<{ currentRole: AccountRole | null }> = ({ currentRole }) => {
  const location = useLocation();
  const state =
    (location.state as {
      email?: string;
      fullName?: string;
      accountType?: SelfRegisterRole;
      possibleExistingAccount?: boolean;
    } | null) ?? null;

  const [emailInput, setEmailInput] = useState(state?.email ?? '');
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);

  const cooldown = useCooldownTimer(state?.email ? RESEND_COOLDOWN_SECONDS : 0);
  const targetEmail = (state?.email || emailInput).trim();

  const handleResend = async () => {
    if (isResending || cooldown.isCoolingDown) return;
    if (!targetEmail || !targetEmail.includes('@')) {
      setResendError('Enter the email address you registered with to resend the verification link.');
      return;
    }

    setResendError(null);
    setResent(false);
    setIsResending(true);

    try {
      const liveClient = await initSupabaseBrowserClient();
      if (liveClient) {
        await resendVerificationEmailLive(targetEmail);
      }
      setResent(true);
      cooldown.startCooldown();
    } catch (err: unknown) {
      setResendError(
        normalizeAuthErrorMessage(err, 'Unable to resend verification email right now.')
      );
      if (err instanceof AuthActionError && err.isRateLimited) {
        cooldown.startCooldown();
      }
    } finally {
      setIsResending(false);
    }
  };

  return (
    <PublicLayout currentRole={currentRole} minimalHeader>
      <main className="flex-1 flex items-center justify-center px-6 py-12 md:py-16">
        <div className="max-w-md w-full bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-10 shadow-sm flex flex-col items-center text-center gap-6">
          <div className="w-14 h-14 rounded-full bg-soft-beige dark:bg-dark-surface-container-low text-gold-accent flex items-center justify-center">
            <MailCheck className="w-7 h-7" />
          </div>

          <header className="flex flex-col gap-2">
            <h1 className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface">
              Verify Your Email Address
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
              {state?.email ? (
                <>
                  We have sent a verification link to{' '}
                  <strong className="text-charcoal dark:text-dark-on-surface">{state.email}</strong>. Open the link in your inbox (or spam folder) to activate your{' '}
                  {getAccountTypeLabel(state.accountType ?? 'investor')} account.
                </>
              ) : (
                'Check your inbox for your OpportunityScout verification link to complete account activation.'
              )}
            </p>
          </header>

          {state?.possibleExistingAccount && (
            <div
              role="status"
              className="w-full rounded-md bg-soft-beige/80 dark:bg-dark-surface-container-low border border-gold-accent/40 px-4 py-3 text-body-sm text-charcoal dark:text-dark-on-surface text-left"
            >
              If you already registered with this email address earlier, try signing in or resetting your password instead of requesting another verification email.
            </div>
          )}

          {!state?.email && (
            <div className="w-full text-left flex flex-col gap-1.5">
              <label htmlFor="verify-email-input" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                Email Address
              </label>
              <Input
                id="verify-email-input"
                type="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="name@company.com"
                disabled={isResending}
              />
            </div>
          )}

          {resendError && (
            <div
              role="alert"
              className="w-full rounded-md bg-light-error-container border border-light-error/40 px-4 py-3 text-body-sm text-light-on-error-container text-left"
            >
              {resendError}
            </div>
          )}

          {resent && (
            <div
              role="status"
              className="w-full rounded-md bg-success-container border border-success/40 px-4 py-3 text-body-sm text-on-success-container"
            >
              A fresh verification email has been sent. Please allow a minute for delivery.
            </div>
          )}

          <div className="w-full flex flex-col gap-3">
            <Button
              type="button"
              variant="secondary"
              size="lg"
              disabled={isResending || cooldown.isCoolingDown}
              onClick={handleResend}
              className="w-full"
            >
              <RefreshCw className={`w-4 h-4 ${isResending ? 'animate-spin' : ''}`} />
              <span>
                {isResending
                  ? 'Sending Verification Email...'
                  : cooldown.isCoolingDown
                  ? `Resend Available in ${cooldown.secondsLeft}s`
                  : 'Resend Verification Email'}
              </span>
            </Button>

            <Link to={ROUTES.login} className="block">
              <Button variant="primary" size="lg" className="w-full">
                Continue to Sign In
              </Button>
            </Link>
          </div>
        </div>
      </main>
    </PublicLayout>
  );
};

/* ============================================================================
   6. OAUTH & EMAIL VERIFICATION CALLBACK PAGE (/auth/callback)
   ============================================================================ */
export const AuthCallbackPage: React.FC<AuthLoginProps> = ({ currentRole, onAuthSuccess }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [status, setStatus] = useState<'processing' | 'error' | 'cancelled'>('processing');
  const [message, setMessage] = useState<string>('Completing secure sign-in...');
  const [attemptId, setAttemptId] = useState(0);

  // Keep latest callbacks in refs so parent re-renders (e.g. App authHydrating flipping false)
  // NEVER cancel the in-flight OAuth completion effect.
  const onAuthSuccessRef = useRef(onAuthSuccess);
  onAuthSuccessRef.current = onAuthSuccess;
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  // Store the in-flight promise by callback key so React StrictMode remounts attach to
  // the same completion result instead of bailing out and stranding the spinner forever.
  const inFlightCallbackRef = useRef<{
    key: string;
    promise: Promise<Awaited<ReturnType<typeof completeOAuthCallbackLive>> | null>;
  } | null>(null);

  useEffect(() => {
    let mounted = true;
    const callbackKey = `${location.search}|${location.hash}|${attemptId}`;

    setStatus('processing');
    setMessage('Completing secure sign-in...');

    const timeoutHandle = window.setTimeout(() => {
      if (!mounted) return;
      setStatus('error');
      setMessage(
        'Sign-in is taking longer than expected. Please retry or return to the Sign In page.'
      );
    }, 20_000);

    let callbackPromise =
      inFlightCallbackRef.current?.key === callbackKey
        ? inFlightCallbackRef.current.promise
        : null;

    if (!callbackPromise) {
      callbackPromise = (async () => {
        const liveClient = await initSupabaseBrowserClient();
        if (!liveClient) {
          return null;
        }
        return completeOAuthCallbackLive(location.search, location.hash);
      })();
      inFlightCallbackRef.current = { key: callbackKey, promise: callbackPromise };
    }

    callbackPromise
      .then((result) => {
        window.clearTimeout(timeoutHandle);
        if (!mounted) return;

        if (!result) {
          navigateRef.current(ROUTES.login, { replace: true });
          return;
        }

        if (result.status === 'authenticated') {
          onAuthSuccessRef.current(result.authProfile.role, {
            id: result.authProfile.id,
            name: result.authProfile.profile.name,
            email: result.authProfile.profile.email,
          });
          const pendingPayment = getPendingPaystackPayment();
          const fallbackNext =
            result.nextPath ||
            (pendingPayment ? buildPaystackVerificationPath(pendingPayment.reference) : null);
          const target = resolvePostAuthRedirectPath(result.authProfile.role, fallbackNext);
          navigateRef.current(target, { replace: true });
          return;
        }

        if (result.status === 'recovery') {
          navigateRef.current(result.nextPath, { replace: true });
          return;
        }

        setStatus(result.status);
        setMessage(result.message);
      })
      .catch((err: unknown) => {
        window.clearTimeout(timeoutHandle);
        if (!mounted) return;
        setStatus('error');
        setMessage(
          normalizeAuthErrorMessage(
            err,
            'Unable to complete sign-in right now. Please try signing in again.'
          )
        );
      });

    return () => {
      mounted = false;
      window.clearTimeout(timeoutHandle);
    };
  }, [location.search, location.hash, attemptId]);

  const handleRetry = () => {
    inFlightCallbackRef.current = null;
    setAttemptId((prev) => prev + 1);
  };

  return (
    <PublicLayout currentRole={currentRole} minimalHeader>
      <main className="flex-1 flex items-center justify-center px-6 py-16">
        <div className="max-w-md w-full bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-10 shadow-sm flex flex-col items-center text-center gap-6">
          <div className="w-14 h-14 rounded-full bg-soft-beige dark:bg-dark-surface-container-low text-gold-accent flex items-center justify-center">
            {status === 'processing' ? (
              <Loader2 className="w-7 h-7 animate-spin" />
            ) : (
              <AlertCircle className="w-7 h-7 text-light-error" />
            )}
          </div>

          <header className="flex flex-col gap-2">
            <h1 className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface">
              {status === 'processing'
                ? 'Completing Sign-In'
                : status === 'cancelled'
                ? 'Sign-In Cancelled'
                : 'Authentication Issue'}
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
              {message}
            </p>
          </header>

          {status !== 'processing' && (
            <div className="w-full flex flex-col gap-3">
              {status === 'error' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  onClick={handleRetry}
                  className="w-full"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Try Again</span>
                </Button>
              )}
              <Link to={ROUTES.login} className="block">
                <Button variant="primary" size="lg" className="w-full">
                  Return to Sign In
                </Button>
              </Link>
              <Link to={ROUTES.register} className="block">
                <Button variant="outline" size="lg" className="w-full">
                  Create an Account
                </Button>
              </Link>
            </div>
          )}
        </div>
      </main>
    </PublicLayout>
  );
};
