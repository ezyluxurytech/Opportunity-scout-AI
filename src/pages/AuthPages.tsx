import React, { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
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
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import {
  requestPasswordResetLive,
  resendVerificationEmailLive,
  signInLiveUser,
  signInWithGoogleLive,
  signUpLiveUser,
  updatePasswordLive,
} from '../services/supabaseData';

interface AuthLoginProps {
  currentRole: AccountRole | null;
  onAuthSuccess: (role: AccountRole, details?: { name?: string; email?: string }) => void;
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

function getDashboardRouteForRole(role: AccountRole): string {
  if (role === 'admin') return ROUTES.admin;
  if (role === 'investor') return ROUTES.investor;
  if (role === 'scout') return ROUTES.scout;
  return ROUTES.owner;
}

/* ============================================================================
   1. LOGIN PAGE (/login)
   ============================================================================ */
export const LoginPage: React.FC<AuthLoginProps> = ({ currentRole, onAuthSuccess }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const routeState = (location.state as { from?: string; authRequired?: boolean; resetSuccess?: boolean } | null) ?? null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [selectedRole, setSelectedRole] = useState<AccountRole>('investor');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleNotice, setGoogleNotice] = useState(false);
  const liveSupabase = isLiveSupabaseEnabled();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGoogleNotice(false);
    setAuthError(null);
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
    setIsSubmitting(true);

    const requestedPath = routeState?.from;

    if (liveSupabase) {
      try {
        const liveProfile = await signInLiveUser(parsed.data.email, parsed.data.password);
        onAuthSuccess(liveProfile.role, {
          name: liveProfile.profile.name,
          email: liveProfile.profile.email,
        });
        navigate(requestedPath || getDashboardRouteForRole(liveProfile.role), { replace: true });
      } catch (err: unknown) {
        setAuthError(err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Preview fallback when Supabase keys are not yet configured in Settings > Secrets
    let targetRole: AccountRole = selectedRole;
    if (requestedPath === ROUTES.owner) targetRole = 'owner';
    if (requestedPath === ROUTES.investor) targetRole = 'investor';
    if (requestedPath === ROUTES.admin) targetRole = 'admin';
    if (requestedPath === ROUTES.scout) targetRole = 'scout';

    setTimeout(() => {
      onAuthSuccess(targetRole, { email: parsed.data.email });
      setIsSubmitting(false);
      navigate(requestedPath || getDashboardRouteForRole(targetRole), { replace: true });
    }, 250);
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    if (!liveSupabase) {
      setGoogleNotice(true);
      return;
    }
    try {
      await signInWithGoogleLive();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Unable to start Google sign-in.');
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
              Sign in to access your OpportunityScout AI workspace.
            </p>
          </header>

          {routeState?.authRequired && (
            <div
              role="status"
              className="rounded-md bg-soft-beige/80 dark:bg-dark-surface-container-low border border-gold-accent/40 px-4 py-3 text-body-sm text-charcoal dark:text-dark-on-surface flex items-start gap-2.5"
            >
              <Lock className="w-4 h-4 text-gold-accent shrink-0 mt-0.5" />
              <span>
                Please sign in to access <strong className="font-semibold">{routeState.from}</strong>. Private dashboards are protected.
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
                className="rounded-md bg-light-error-container border border-light-error/40 px-4 py-3 text-body-sm text-light-on-error-container"
              >
                {authError}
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
                  <option value="scout">Opportunity Scout Workspace (/scout)</option>
                  <option value="admin">Administrator Workspace (/admin)</option>
                </select>
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" disabled={isSubmitting} className="w-full mt-1">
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
            onClick={handleGoogleSignIn}
            className="w-full"
          >
            <GoogleMark />
            <span>Continue with Google</span>
          </Button>

          {googleNotice && (
            <p role="status" className="rounded bg-cream dark:bg-dark-surface-container-low border border-light-outline-variant px-3.5 py-2.5 text-body-sm text-light-on-surface-variant">
              Configure your Supabase keys in Settings &gt; Secrets to enable live Google OAuth sign-in.
            </p>
          )}

          <p className="font-body text-body-sm text-center text-light-on-surface-variant dark:text-dark-on-surface-variant pt-2 border-t border-light-outline-variant/60">
            New to OpportunityScout AI?{' '}
            <Link to={ROUTES.register} className="text-light-primary dark:text-dark-primary font-semibold hover:underline">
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
export const RegisterPage: React.FC<{ currentRole: AccountRole | null }> = ({ currentRole }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const roleParam = searchParams.get('role');
  const initialRole: 'investor' | 'owner' | null =
    roleParam === 'investor' || roleParam === 'owner' ? roleParam : null;

  const [step, setStep] = useState<'account-type' | 'details'>(initialRole ? 'details' : 'account-type');
  const [accountType, setAccountType] = useState<'investor' | 'owner'>(initialRole ?? 'investor');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleNotice, setGoogleNotice] = useState(false);
  const liveSupabase = isLiveSupabaseEnabled();

  const handleSelectAccountType = (type: 'investor' | 'owner') => {
    setAccountType(type);
    setStep('details');
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGoogleNotice(false);
    setSubmitError(null);
    const parsed = registerSchema.safeParse({
      fullName,
      email,
      password,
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

    if (liveSupabase) {
      setIsSubmitting(true);
      try {
        const { needsEmailConfirmation } = await signUpLiveUser({
          email: parsed.data.email,
          password: parsed.data.password,
          fullName: parsed.data.fullName,
          accountType: parsed.data.accountType,
        });
        if (!needsEmailConfirmation) {
          navigate(getDashboardRouteForRole(parsed.data.accountType), { replace: true });
          return;
        }
      } catch (err: unknown) {
        setSubmitError(err instanceof Error ? err.message : 'Unable to create account.');
        setIsSubmitting(false);
        return;
      } finally {
        setIsSubmitting(false);
      }
    }

    navigate(ROUTES.verifyEmail, {
      state: {
        email: parsed.data.email,
        fullName: parsed.data.fullName,
        accountType: parsed.data.accountType,
      },
    });
  };

  const handleGoogleRegister = async () => {
    setSubmitError(null);
    if (!liveSupabase) {
      setGoogleNotice(true);
      return;
    }
    try {
      await signInWithGoogleLive();
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to start Google sign-up.');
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
                How Will You Use OpportunityScout AI?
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
                      Discover promising businesses, innovative ideas, and executive talent with AI-assisted analysis and structured introductions.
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
              <Link to={ROUTES.login} className="text-light-primary dark:text-dark-primary font-semibold hover:underline">
                Sign in
              </Link>
            </p>
          </section>
        ) : (
          <div className="max-w-lg w-full bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-10 shadow-sm flex flex-col gap-6">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStep('account-type')}
                className="inline-flex items-center gap-1.5 font-body text-label-md text-light-on-surface-variant hover:text-charcoal cursor-pointer"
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
                Create Your {accountType === 'investor' ? 'Investor' : 'Opportunity Owner'} Account
              </h1>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Complete your profile details to begin using OpportunityScout AI.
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

              <div className="flex flex-col gap-1">
                <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={agreedToTerms}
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

              <Button type="submit" variant="primary" size="lg" disabled={isSubmitting} className="w-full mt-1">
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
              onClick={handleGoogleRegister}
              className="w-full"
            >
              <GoogleMark />
              <span>Continue with Google</span>
            </Button>

            {googleNotice && (
              <p role="status" className="rounded bg-cream dark:bg-dark-surface-container-low border border-light-outline-variant px-3.5 py-2.5 text-body-sm text-light-on-surface-variant">
                Configure your Supabase keys in Settings &gt; Secrets to enable live Google OAuth registration.
              </p>
            )}

            <p className="font-body text-body-sm text-center text-light-on-surface-variant dark:text-dark-on-surface-variant pt-2 border-t border-light-outline-variant/60">
              Already registered?{' '}
              <Link to={ROUTES.login} className="text-light-primary dark:text-dark-primary font-semibold hover:underline">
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
      return;
    }
    setError(null);
    if (isLiveSupabaseEnabled()) {
      try {
        await requestPasswordResetLive(parsed.data.email);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
        return;
      }
    }
    setSubmitted(true);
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
              Enter your registered email address and we will send instructions to reset your password.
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
                  If an account matches <strong>{email}</strong>, password reset instructions have been sent.
                </span>
              </div>
              <Link to={ROUTES.resetPassword} className="block">
                <Button variant="primary" size="lg" className="w-full">
                  Continue to Set New Password
                </Button>
              </Link>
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
                  error={Boolean(error)}
                />
                {error && (
                  <p role="alert" className="text-body-sm text-light-error">
                    {error}
                  </p>
                )}
              </div>

              <Button type="submit" variant="primary" size="lg" className="w-full">
                Send Reset Link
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
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
    if (isLiveSupabaseEnabled()) {
      try {
        await updatePasswordLive(parsed.data.password);
      } catch (err: unknown) {
        setFieldErrors({
          password: err instanceof Error ? err.message : 'Unable to update password.',
        });
        return;
      }
    }
    navigate(ROUTES.login, { state: { resetSuccess: true }, replace: true });
  };

  return (
    <PublicLayout currentRole={currentRole} minimalHeader>
      <main className="flex-1 flex items-center justify-center px-6 py-12 md:py-16">
        <div className="max-w-md w-full bg-white dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-10 shadow-sm flex flex-col gap-6">
          <div className="w-12 h-12 rounded-full bg-soft-beige dark:bg-dark-surface-container-low text-gold-accent flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>

          <header className="text-center flex flex-col gap-2">
            <h1 className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface">
              Create New Password
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Choose a strong password with at least 8 characters, one uppercase letter, and one number.
            </p>
          </header>

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="reset-password" className="font-body text-label-md text-charcoal dark:text-dark-on-surface">
                New Password
              </label>
              <Input
                id="reset-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter new password"
                error={Boolean(fieldErrors.password)}
              />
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
              <Input
                id="reset-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                error={Boolean(fieldErrors.confirmPassword)}
              />
              {fieldErrors.confirmPassword && (
                <p role="alert" className="text-body-sm text-light-error">
                  {fieldErrors.confirmPassword}
                </p>
              )}
            </div>

            <Button type="submit" variant="primary" size="lg" className="w-full mt-1">
              Update Password
            </Button>
          </form>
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
  const state = (location.state as { email?: string; fullName?: string; accountType?: 'investor' | 'owner' } | null) ?? null;
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState<string | null>(null);

  const handleResend = async () => {
    setResendError(null);
    if (isLiveSupabaseEnabled() && state?.email) {
      try {
        await resendVerificationEmailLive(state.email);
      } catch (err: unknown) {
        setResendError(err instanceof Error ? err.message : 'Unable to resend verification email.');
        return;
      }
    }
    setResent(true);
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
                  We have prepared a verification link for <strong className="text-charcoal dark:text-dark-on-surface">{state.email}</strong>. Confirm your inbox to activate your{' '}
                  {state.accountType === 'owner' ? 'Opportunity Owner' : 'Investor'} account.
                </>
              ) : (
                'Check your inbox for your OpportunityScout AI verification link to complete account activation.'
              )}
            </p>
          </header>

          {resendError && (
            <div
              role="alert"
              className="w-full rounded-md bg-light-error-container border border-light-error/40 px-4 py-3 text-body-sm text-light-on-error-container"
            >
              {resendError}
            </div>
          )}

          {resent && (
            <div
              role="status"
              className="w-full rounded-md bg-success-container border border-success/40 px-4 py-3 text-body-sm text-on-success-container"
            >
              A fresh verification email has been queued.
            </div>
          )}

          <div className="w-full flex flex-col gap-3">
            <Button
              type="button"
              variant="secondary"
              size="lg"
              onClick={handleResend}
              className="w-full"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Resend Verification Email</span>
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
