import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Compass,
  CreditCard,
  Handshake,
  Loader2,
  Lock,
  RefreshCw,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import { BRAND, ROUTES } from '../lib/constants';
import { AccountRole, UserProfile } from '../types';
import { Button } from '../components/ui/button';
import { SafeImage } from '../components/SafeImage';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import {
  buildPaystackVerificationPath,
  clearPendingPaystackPayment,
  fetchPaystackCatalog,
  fetchPaystackGatewayStatus,
  formatPaystackAmount,
  getPendingPaystackPayment,
  initializePaystackCheckout,
  PaystackCatalogItem,
  PaystackCatalogItemId,
  PaystackGatewayStatus,
  PaystackVerificationError,
  PaystackVerificationResult,
  PaystackVerificationState,
  savePendingPaystackPayment,
  verifyPaystackPayment,
} from '../services/payments';
import { getDashboardPathForRole } from '../services/supabaseData';
import {
  BILLING_TRANSPARENCY_FAQ,
  INVESTOR_PLANS,
  OWNER_PLANS,
  PAYMENT_VS_INVESTMENT_DISCLAIMER,
  PREMIUM_REPORT_DEFINITION,
} from '../lib/plans';

export const HowItWorksPage: React.FC = () => {
  const steps = [
    {
      icon: UserPlus,
      title: '1. Create Your Profile',
      desc: 'Sign up as an Investor or Opportunity Owner and define your sector, stage, and regional focus.',
    },
    {
      icon: Compass,
      title: '2. Submit or Discover Opportunities',
      desc: 'Present your business, idea, or talent clearly—or filter opportunities across categories and sectors.',
    },
    {
      icon: ClipboardCheck,
      title: '3. Evaluate Opportunities',
      desc: 'Review structured summaries, category alignment, missing-information checks, and due-diligence questions.',
    },
    {
      icon: Handshake,
      title: '4. Connect & Track Progress',
      desc: 'Express interest, unlock confidential documents upon mutual approval, and track milestones.',
    },
  ];

  return (
    <main className="flex-1 flex flex-col items-center justify-center px-6 md:px-8 py-14 gap-10">
      <section className="max-w-6xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 md:p-12 shadow-xs flex flex-col items-center gap-12">
        <div className="text-center flex flex-col gap-3 max-w-2xl">
          <h1 className="font-headline text-display-lg text-charcoal dark:text-dark-on-surface text-balance">
            How It Works
          </h1>
          <p className="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">
            A simple process to discover, evaluate and connect.
          </p>
        </div>

        <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 items-start">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="flex flex-col items-center text-center gap-4">
                <div className="w-20 h-20 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-primary dark:text-dark-primary shadow-xs">
                  <Icon className="w-8 h-8" aria-hidden="true" />
                </div>
                <h2 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                  {step.title}
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {step.desc}
                </p>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
          <Link to={ROUTES.register}>
            <Button variant="primary" size="lg">
              Create Your Account
            </Button>
          </Link>
          <Link to={ROUTES.discover}>
            <Button variant="outline" size="lg">
              Explore Opportunities
            </Button>
          </Link>
        </div>
      </section>
    </main>
  );
};

export const AboutPage: React.FC = () => {
  return (
    <main className="flex-1 flex flex-col items-center justify-center px-6 md:px-8 py-14 gap-10">
      {/* Main About Split matching Stitch Screen 5 */}
      <section className="max-w-6xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg overflow-hidden shadow-xs grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-6 p-8 md:p-12 flex flex-col justify-center gap-6">
          <h1 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface text-balance">
            About OpportunityScout
          </h1>
          <p className="font-body text-body-lg text-charcoal dark:text-dark-on-surface max-w-prose">
            {BRAND.tagline}
          </p>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
            {BRAND.description}
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <Link to={ROUTES.howItWorks}>
              <Button variant="primary" size="lg">
                How It Works
              </Button>
            </Link>
            <Link to={ROUTES.discover}>
              <Button variant="outline" size="lg">
                Explore Opportunities
              </Button>
            </Link>
          </div>
        </div>
        <div className="lg:col-span-6">
          <SafeImage
            src={IMAGES.aboutFounder}
            alt="OpportunityScout leadership collaborating in a modern glass office"
            fallbackTitle="OpportunityScout"
            className="w-full h-full min-h-[360px] object-cover"
          />
        </div>
      </section>

      {/* Mission, Vision & Ecosystem Connection (No invented history or fake statistics) */}
      <section className="max-w-6xl w-full grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
        <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-7 flex flex-col gap-3">
          <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
            Platform Mission
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Lower the friction between high-potential builders and aligned capital by bringing clarity, structured documentation, and disciplined review to early discovery.
          </p>
        </article>

        <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-7 flex flex-col gap-3">
          <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
            Our Vision
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            A trusted marketplace where promising businesses, early ideas, and exceptional talent are evaluated on merit, readiness, and clear alignment with investor mandates.
          </p>
        </article>

        <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-7 flex flex-col gap-3">
          <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
            How We Connect the Ecosystem
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Opportunity Owners present businesses, ideas, or talent with privacy controls. Investors discover curated categories, inspect opportunity readiness briefs, and initiate direct connections.
          </p>
        </article>
      </section>
    </main>
  );
};

interface PricingPageProps {
  currentPlan: UserProfile['plan'];
  currentRole: AccountRole | null;
  isAuthenticated: boolean;
  authHydrating?: boolean;
  onSelectPlan: (plan: UserProfile['plan']) => void;
  onPlanVerified?: (plan: UserProfile['plan'] | null) => void;
}

function mapVerifiedPlanToLabel(
  planId: string | null | undefined,
  planCode: string | null | undefined,
  role: AccountRole | null
): UserProfile['plan'] | null {
  if (planId === 'owner_starter') return 'Owner Starter';
  if (planId === 'owner_growth') return 'Owner Growth';
  if (planId === 'owner_enterprise') return 'Owner Enterprise';
  if (planId === 'investor_premium') return 'Investor Premium';
  if (planId === 'investor_enterprise') return 'Investor Enterprise';
  if (planId === 'free') return 'Free Investor';
  if (planCode === 'investor_enterprise') {
    return role === 'owner' ? 'Owner Enterprise' : 'Investor Enterprise';
  }
  if (planCode === 'investor_premium') {
    return role === 'owner' ? 'Owner Starter' : 'Investor Premium';
  }
  if (planCode === 'free') return 'Free Investor';
  return null;
}

type PricingVerifyUiState = {
  status: 'idle' | 'verifying' | PaystackVerificationState;
  message: string;
  reference?: string;
  result?: PaystackVerificationResult;
};

const TERMINAL_PAYMENT_STATES = new Set<PaystackVerificationState>([
  'succeeded',
  'failed',
  'cancelled',
  'invalid',
  'not_found',
]);

export const PricingPage: React.FC<PricingPageProps> = ({
  currentPlan,
  currentRole,
  isAuthenticated,
  authHydrating = false,
  onSelectPlan,
  onPlanVerified,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [catalog, setCatalog] = useState<PaystackCatalogItem[]>([]);
  const [gatewayStatus, setGatewayStatus] = useState<PaystackGatewayStatus | null>(null);
  const [checkoutLoadingId, setCheckoutLoadingId] = useState<PaystackCatalogItemId | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [verifyState, setVerifyState] = useState<PricingVerifyUiState>({
    status: 'idle',
    message: '',
  });

  const requestedTab = searchParams.get('tab');
  const [activeCategory, setActiveCategory] = useState<'investor' | 'owner'>(
    requestedTab === 'owner' || (!requestedTab && currentRole === 'owner') ? 'owner' : 'investor'
  );

  useEffect(() => {
    if (requestedTab === 'owner' || requestedTab === 'investor') {
      setActiveCategory(requestedTab);
    } else if (currentRole === 'owner') {
      setActiveCategory('owner');
    }
  }, [requestedTab, currentRole]);

  const autoVerifiedRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([fetchPaystackCatalog(), fetchPaystackGatewayStatus()]).then(
      ([catRes, statusRes]) => {
        if (!active) return;
        setCatalog(catRes.items);
        setGatewayStatus(statusRes);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  const clearReferenceQueryParams = useCallback(() => {
    const nextParams = new URLSearchParams(searchParams);
    if (nextParams.has('reference') || nextParams.has('trxref')) {
      nextParams.delete('reference');
      nextParams.delete('trxref');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const runVerification = useCallback(
    async (reference: string) => {
      const trimmedRef = reference.trim();
      if (!trimmedRef) return;

      setVerifyState({
        status: 'verifying',
        reference: trimmedRef,
        message: 'Verifying your Paystack transaction with our server...',
      });

      try {
        const res = await verifyPaystackPayment(trimmedRef);
        const activatedPlan = mapVerifiedPlanToLabel(res.planId ?? res.itemId, res.planCode, currentRole);
        if (res.verified && onPlanVerified) {
          onPlanVerified(activatedPlan);
        }

        setVerifyState({
          status: res.paymentStatus,
          reference: res.reference,
          result: res,
          message: res.message,
        });

        if (TERMINAL_PAYMENT_STATES.has(res.paymentStatus)) {
          clearPendingPaystackPayment();
          clearReferenceQueryParams();
        }
      } catch (err: unknown) {
        if (err instanceof PaystackVerificationError) {
          setVerifyState({
            status: err.paymentStatus,
            reference: trimmedRef,
            message: err.message,
          });
          if (TERMINAL_PAYMENT_STATES.has(err.paymentStatus)) {
            clearPendingPaystackPayment();
            clearReferenceQueryParams();
          }
          return;
        }

        setVerifyState({
          status: 'unavailable',
          reference: trimmedRef,
          message:
            err instanceof Error
              ? err.message
              : 'Unable to verify Paystack payment right now. Please try again.',
        });
      }
    },
    [clearReferenceQueryParams, currentRole, onPlanVerified]
  );

  // Preserve Paystack reference across login redirects and refreshes, and automatically verify
  // once authentication hydration completes.
  useEffect(() => {
    const urlRef = (searchParams.get('reference') || searchParams.get('trxref') || '').trim();
    const storedPending = getPendingPaystackPayment();
    const activeReference = urlRef || storedPending?.reference || '';

    if (!activeReference) return;

    if (urlRef) {
      savePendingPaystackPayment({ reference: urlRef });
    }

    if (authHydrating) {
      setVerifyState({
        status: 'verifying',
        reference: activeReference,
        message: 'Restoring your session before verifying your Paystack payment...',
      });
      return;
    }

    if (!isAuthenticated) {
      setVerifyState({
        status: 'auth_required',
        reference: activeReference,
        message:
          'Please sign in to complete server-side verification of your Paystack payment. Your transaction reference has been saved and will verify automatically once you sign in.',
      });
      return;
    }

    if (autoVerifiedRef.current === activeReference) return;
    autoVerifiedRef.current = activeReference;
    void runVerification(activeReference);
  }, [searchParams, authHydrating, isAuthenticated, runVerification]);

  const getCatalogPriceLabel = (itemId: PaystackCatalogItemId | null, fallbackMinor: number): string => {
    if (!itemId) return '₦0';
    const found = catalog.find((i) => i.id === itemId);
    return formatPaystackAmount(found?.amountMinor ?? fallbackMinor, found?.currency ?? 'NGN');
  };

  const handleStartPaystackCheckout = async (
    itemId: PaystackCatalogItemId,
    planLabel: UserProfile['plan']
  ) => {
    setCheckoutError(null);

    if (!isLiveSupabaseEnabled()) {
      onSelectPlan(planLabel);
      setVerifyState({
        status: 'succeeded',
        message: `${planLabel} selected in preview mode. Connect Supabase & Paystack keys to process live Paystack checkouts.`,
      });
      return;
    }

    if (!isAuthenticated) {
      navigate(`${ROUTES.login}?redirect=${encodeURIComponent(`${ROUTES.pricing}?tab=${activeCategory}`)}`, {
        state: { from: `${ROUTES.pricing}?tab=${activeCategory}`, authRequired: true },
      });
      return;
    }

    setCheckoutLoadingId(itemId);
    try {
      const checkout = await initializePaystackCheckout({ itemId });
      window.location.assign(checkout.authorizationUrl);
    } catch (err: unknown) {
      setCheckoutError(
        err instanceof Error ? err.message : 'Unable to start Paystack checkout right now.'
      );
      setCheckoutLoadingId(null);
    }
  };

  const dashboardRoute = currentRole ? getDashboardPathForRole(currentRole) : ROUTES.investor;
  const preservedLoginPath = verifyState.reference
    ? `${ROUTES.login}?redirect=${encodeURIComponent(
        buildPaystackVerificationPath(verifyState.reference)
      )}`
    : `${ROUTES.login}?redirect=${encodeURIComponent(ROUTES.pricing)}`;

  const isErrorTone =
    verifyState.status === 'failed' ||
    verifyState.status === 'cancelled' ||
    verifyState.status === 'invalid' ||
    verifyState.status === 'not_found' ||
    verifyState.status === 'unavailable';

  const isWarningTone =
    verifyState.status === 'pending' || verifyState.status === 'auth_required';

  const activePlans = activeCategory === 'owner' ? OWNER_PLANS : INVESTOR_PLANS;

  const isPlanCurrent = (planName: string, shortLabel: string): boolean => {
    if (!isAuthenticated) return false;
    if (shortLabel === 'Free Investor' && (currentPlan === 'Free' || currentPlan === 'Free Investor')) {
      return currentRole !== 'owner';
    }
    return currentPlan === shortLabel || currentPlan === planName;
  };

  return (
    <main className="flex-1 flex flex-col items-center px-6 md:px-8 py-14">
      <section className="max-w-6xl w-full flex flex-col gap-12">
        {/* Hero Header */}
        <header className="text-center flex flex-col items-center gap-4 max-w-3xl mx-auto">
          <h1 className="font-headline text-display-lg text-charcoal dark:text-dark-on-surface text-balance">
            Transparent Plans for Investors &amp; Opportunity Owners
          </h1>
          <p className="font-body text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Know exactly what you are paying for before checkout. All plans are priced in Nigerian Naira (NGN), cover a 30-day access period, and activate strictly after server-side Paystack verification ({gatewayStatus?.mode === 'live' ? 'Live Mode' : 'Test Mode'}).
          </p>

          {/* Role Plan Switcher */}
          <div
            role="tablist"
            aria-label="Subscription plan categories"
            className="inline-flex flex-wrap items-center justify-center gap-2 p-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant mt-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === 'investor'}
              onClick={() => {
                setActiveCategory('investor');
                setCheckoutError(null);
              }}
              className={`px-5 py-2.5 rounded-md font-body text-label-lg transition-colors cursor-pointer ${
                activeCategory === 'investor'
                  ? 'bg-light-primary text-light-on-primary shadow-xs'
                  : 'text-charcoal dark:text-dark-on-surface hover:bg-light-surface-container'
              }`}
            >
              Investor Plans (₦0 – ₦100,000/mo)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === 'owner'}
              onClick={() => {
                setActiveCategory('owner');
                setCheckoutError(null);
              }}
              className={`px-5 py-2.5 rounded-md font-body text-label-lg transition-colors cursor-pointer ${
                activeCategory === 'owner'
                  ? 'bg-light-primary text-light-on-primary shadow-xs'
                  : 'text-charcoal dark:text-dark-on-surface hover:bg-light-surface-container'
              }`}
            >
              Opportunity Owner Plans (₦15,000 – ₦75,000/mo)
            </button>
          </div>
        </header>

        {/* Payment Verification Result Card */}
        {verifyState.status !== 'idle' && (
          <div
            role={isErrorTone ? 'alert' : 'status'}
            className={`w-full rounded-md border px-5 py-4 flex flex-col gap-4 ${
              verifyState.status === 'succeeded'
                ? 'bg-success-container border-success text-on-success-container'
                : isErrorTone
                ? 'bg-light-error-container border-light-error text-light-on-error-container'
                : isWarningTone
                ? 'bg-soft-beige/80 dark:bg-dark-surface-container-low border-gold-accent/60 text-charcoal dark:text-dark-on-surface'
                : 'bg-light-surface-container-low border-light-outline-variant text-charcoal dark:text-dark-on-surface'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                {verifyState.status === 'verifying' && (
                  <Loader2 className="w-5 h-5 animate-spin shrink-0 mt-0.5" />
                )}
                {verifyState.status === 'succeeded' && (
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                )}
                {verifyState.status === 'pending' && (
                  <Clock className="w-5 h-5 shrink-0 mt-0.5 text-gold-accent" />
                )}
                {verifyState.status === 'auth_required' && (
                  <Lock className="w-5 h-5 shrink-0 mt-0.5 text-gold-accent" />
                )}
                {(verifyState.status === 'failed' || verifyState.status === 'cancelled') && (
                  <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
                )}
                {(verifyState.status === 'invalid' ||
                  verifyState.status === 'not_found' ||
                  verifyState.status === 'unavailable') && (
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                )}

                <div className="flex flex-col gap-1 min-w-0">
                  <p className="font-body text-title-sm font-semibold">
                    {verifyState.status === 'verifying' && 'Verifying Payment'}
                    {verifyState.status === 'succeeded' &&
                      (verifyState.result?.alreadyProcessed
                        ? 'Payment Already Verified'
                        : 'Payment Verified')}
                    {verifyState.status === 'pending' && 'Payment Pending Confirmation'}
                    {verifyState.status === 'failed' && 'Payment Failed'}
                    {verifyState.status === 'cancelled' && 'Payment Cancelled'}
                    {verifyState.status === 'invalid' && 'Invalid Payment Reference'}
                    {verifyState.status === 'not_found' && 'Transaction Not Found'}
                    {verifyState.status === 'auth_required' && 'Sign In Required to Verify Payment'}
                    {verifyState.status === 'unavailable' && 'Verification Temporarily Unavailable'}
                  </p>
                  <p className="font-body text-body-md">{verifyState.message}</p>
                  {verifyState.reference && (
                    <p className="font-mono text-body-sm opacity-80 break-all">
                      Reference: {verifyState.reference}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {verifyState.status === 'succeeded' && (
                  <>
                    {verifyState.result?.purpose === 'premium_report' &&
                    verifyState.result.opportunityId ? (
                      <Link to={ROUTES.opportunityDetails(verifyState.result.opportunityId)}>
                        <Button type="button" variant="primary" size="sm">
                          View Unlocked Report
                        </Button>
                      </Link>
                    ) : null}
                    <Link to={dashboardRoute}>
                      <Button type="button" variant="primary" size="sm">
                        Open Dashboard
                      </Button>
                    </Link>
                  </>
                )}

                {verifyState.status === 'auth_required' && (
                  <Link
                    to={preservedLoginPath}
                    state={{
                      from: verifyState.reference
                        ? buildPaystackVerificationPath(verifyState.reference)
                        : ROUTES.pricing,
                      paymentReference: verifyState.reference,
                    }}
                  >
                    <Button type="button" variant="primary" size="sm">
                      Sign In to Verify
                    </Button>
                  </Link>
                )}

                {(verifyState.status === 'pending' || verifyState.status === 'unavailable') &&
                  verifyState.reference &&
                  isAuthenticated && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void runVerification(verifyState.reference as string)}
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Check Status Again</span>
                    </Button>
                  )}
              </div>
            </div>

            {verifyState.result && verifyState.status === 'succeeded' && (
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-success/30 text-body-sm">
                <div>
                  <dt className="opacity-75">Item</dt>
                  <dd className="font-semibold">{verifyState.result.itemLabel}</dd>
                </div>
                <div>
                  <dt className="opacity-75">Verified Amount</dt>
                  <dd className="font-mono font-semibold tabular-nums">
                    {formatPaystackAmount(
                      verifyState.result.amountMinor,
                      verifyState.result.currency
                    )}{' '}
                    ({verifyState.result.currency})
                  </dd>
                </div>
                <div>
                  <dt className="opacity-75">Status</dt>
                  <dd className="font-semibold">
                    {verifyState.result.alreadyProcessed
                      ? 'Active (Previously Confirmed)'
                      : 'Active & Confirmed'}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        )}

        {checkoutError && (
          <div
            role="alert"
            className="w-full rounded-md border border-light-error bg-light-error-container text-light-on-error-container px-5 py-3.5 flex items-center gap-3 text-body-md"
          >
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{checkoutError}</span>
          </div>
        )}

        {/* Active Role Context Hint */}
        {isAuthenticated &&
          currentRole &&
          currentRole !== 'admin' &&
          ((activeCategory === 'owner' && currentRole === 'investor') ||
            (activeCategory === 'investor' && currentRole === 'owner')) && (
            <div
              role="note"
              className="rounded-md border border-gold-accent/60 bg-soft-beige/60 dark:bg-dark-surface-container-low px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-body-sm text-charcoal dark:text-dark-on-surface"
            >
              <span>
                You are currently signed in as an{' '}
                <strong>{currentRole === 'owner' ? 'Opportunity Owner' : 'Investor'}</strong>. You can review all tiers below, and subscribe directly from the{' '}
                <strong>{currentRole === 'owner' ? 'Opportunity Owner Plans' : 'Investor Plans'}</strong> tab.
              </span>
              <button
                type="button"
                onClick={() => setActiveCategory(currentRole === 'owner' ? 'owner' : 'investor')}
                className="font-semibold text-light-primary dark:text-dark-primary underline cursor-pointer shrink-0"
              >
                Switch to {currentRole === 'owner' ? 'Owner Plans' : 'Investor Plans'}
              </button>
            </div>
          )}

        {/* Subscription Plan Cards Grid */}
        <section className="flex flex-col gap-6" aria-labelledby="active-plans-heading">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2
                id="active-plans-heading"
                className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface"
              >
                {activeCategory === 'owner'
                  ? 'Opportunity Owner Subscription Plans'
                  : 'Investor Subscription Plans'}
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                {activeCategory === 'owner'
                  ? 'Choose a publishing tier based on how many active opportunities your business or organization showcases at once.'
                  : 'Start with Free Investor to explore the marketplace, or subscribe to unlock detailed opportunities, Express Interest, approved connections, and Premium Report eligibility.'}
              </p>
            </div>
            <span className="font-mono text-body-sm text-light-on-surface-variant">
              Currency: Nigerian Naira (NGN) · 30-day manual renewal
            </span>
          </div>

          <div className="w-full grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {activePlans.map((plan) => {
              const priceLabel = getCatalogPriceLabel(plan.catalogItemId, plan.priceMinor);
              const isCurrent = isPlanCurrent(plan.name, plan.shortLabel);
              const wrongRoleForCheckout =
                isAuthenticated &&
                currentRole !== null &&
                currentRole !== 'admin' &&
                ((plan.roleCategory === 'owner' && currentRole !== 'owner') ||
                  (plan.roleCategory === 'investor' && currentRole !== 'investor'));

              return (
                <article
                  key={plan.id}
                  className={`bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-lg p-7 shadow-xs flex flex-col justify-between gap-6 h-full ${
                    plan.recommended
                      ? 'border-2 border-light-primary dark:border-dark-primary'
                      : 'border border-light-outline-variant dark:border-dark-outline-variant'
                  }`}
                >
                  <div className="flex flex-col gap-5">
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                          {plan.name}
                        </h3>
                        {plan.recommended && (
                          <span className="px-2.5 py-1 rounded text-label-sm font-semibold bg-light-primary text-light-on-primary">
                            Recommended
                          </span>
                        )}
                      </div>
                      <p className="font-body text-body-sm text-light-on-surface-variant">
                        {plan.audience}
                      </p>
                    </div>

                    <div className="pb-4 border-b border-light-outline-variant dark:border-dark-outline-variant">
                      <p className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface tabular-nums">
                        {priceLabel}
                        {plan.priceMinor > 0 && (
                          <span className="font-body text-body-md text-light-on-surface-variant">
                            {' '}
                            / month
                          </span>
                        )}
                      </p>
                      <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
                        {plan.billingCycleLabel}
                      </p>
                      <p className="font-mono text-body-sm font-medium text-light-primary dark:text-dark-primary mt-2">
                        Limit: {plan.usageLimitSummary}
                      </p>
                    </div>

                    {/* Included Features */}
                    <div className="flex flex-col gap-2">
                      <p className="font-body text-label-md font-semibold text-charcoal dark:text-dark-on-surface uppercase tracking-wide">
                        What You Receive
                      </p>
                      <ul className="flex flex-col gap-2 text-body-sm text-charcoal dark:text-dark-on-surface">
                        {plan.includedFeatures.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <CheckCircle2
                              className="w-4 h-4 text-success shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Not Included */}
                    {plan.notIncluded.length > 0 && (
                      <div className="flex flex-col gap-1.5 pt-3 border-t border-light-outline-variant/60">
                        <p className="font-body text-label-sm font-semibold text-light-on-surface-variant uppercase tracking-wide">
                          Not Included
                        </p>
                        <ul className="flex flex-col gap-1.5 text-body-sm text-light-on-surface-variant">
                          {plan.notIncluded.map((excl) => (
                            <li key={excl} className="flex items-start gap-2">
                              <XCircle
                                className="w-4 h-4 text-light-outline shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                              <span>{excl}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Planned / In Development (Honesty Guarantee) */}
                    {plan.plannedFeatures.length > 0 && (
                      <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-3.5 flex flex-col gap-1.5">
                        <p className="font-body text-label-sm font-semibold text-charcoal dark:text-dark-on-surface">
                          Roadmap (Not Yet Live — Not Billed Today)
                        </p>
                        <ul className="list-disc list-inside text-body-sm text-light-on-surface-variant space-y-1">
                          {plan.plannedFeatures.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Action CTA */}
                  <div className="flex flex-col gap-2 pt-2">
                    {plan.catalogItemId === null ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        className="w-full"
                        onClick={() => navigate(isAuthenticated ? ROUTES.discover : `${ROUTES.register}?role=investor`)}
                      >
                        {isCurrent ? 'Current Active Plan' : 'Start Free Investor Account'}
                      </Button>
                    ) : wrongRoleForCheckout ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        className="w-full"
                        disabled
                      >
                        {plan.roleCategory === 'owner'
                          ? 'Available for Opportunity Owner Accounts'
                          : 'Available for Investor Accounts'}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant={plan.recommended ? 'primary' : 'outline'}
                        size="lg"
                        className="w-full"
                        disabled={checkoutLoadingId !== null}
                        onClick={() =>
                          void handleStartPaystackCheckout(plan.catalogItemId!, plan.shortLabel)
                        }
                      >
                        {checkoutLoadingId === plan.catalogItemId ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Redirecting to Paystack...</span>
                          </>
                        ) : (
                          <>
                            <CreditCard className="w-4 h-4" />
                            <span>
                              {isCurrent
                                ? `Renew ${plan.name} (Paystack NGN)`
                                : `Subscribe to ${plan.name} (NGN)`}
                            </span>
                          </>
                        )}
                      </Button>
                    )}
                    <p className="font-body text-label-sm text-light-on-surface-variant text-center">
                      {plan.priceMinor === 0
                        ? 'Upgrade anytime from your Investor Dashboard.'
                        : 'Platform access fee only · 30-day manual renewal · No auto-debit'}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Side-by-Side Comparison Table */}
        <section
          aria-labelledby="comparison-table-heading"
          className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg overflow-hidden"
        >
          <div className="px-6 py-5 border-b border-light-outline-variant">
            <h2
              id="comparison-table-heading"
              className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface"
            >
              {activeCategory === 'owner'
                ? 'Opportunity Owner Plan Comparison'
                : 'Investor Plan Comparison'}
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
              Side-by-side summary of verified features and server-enforced usage limits.
            </p>
          </div>

          <div className="overflow-x-auto">
            {activeCategory === 'investor' ? (
              <table className="w-full text-left border-collapse text-body-sm">
                <thead>
                  <tr className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant">
                    <th className="py-3.5 px-5 font-semibold text-charcoal dark:text-dark-on-surface">
                      Capability / Limit
                    </th>
                    <th className="py-3.5 px-5 font-semibold text-charcoal dark:text-dark-on-surface">
                      Free Investor (₦0)
                    </th>
                    <th className="py-3.5 px-5 font-semibold text-light-primary dark:text-dark-primary">
                      Investor Premium (₦25,000/mo)
                    </th>
                    <th className="py-3.5 px-5 font-semibold text-charcoal dark:text-dark-on-surface">
                      Investor Enterprise (₦100,000/mo)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant">
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Browse public opportunity summaries</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Saved opportunities limit</td>
                    <td className="py-3.5 px-5 font-mono">Up to 5</td>
                    <td className="py-3.5 px-5 font-mono">Up to 50</td>
                    <td className="py-3.5 px-5 font-mono">Up to 200</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Detailed opportunity info &amp; tracking</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Basic summary only</td>
                    <td className="py-3.5 px-5">Full access</td>
                    <td className="py-3.5 px-5">Full access</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Submit Express Interest requests</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Requires paid plan</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Approved owner connections &amp; messaging</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Requires paid plan</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Buy individual ₦15,000 Premium Reports</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Not eligible</td>
                    <td className="py-3.5 px-5">Eligible (₦15,000 each)</td>
                    <td className="py-3.5 px-5">Eligible (₦15,000 each)</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Multi-seat teams &amp; CSV/PDF exports</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Not included</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Not included</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Planned / In Development</td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse text-body-sm">
                <thead>
                  <tr className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant">
                    <th className="py-3.5 px-5 font-semibold text-charcoal dark:text-dark-on-surface">
                      Capability / Limit
                    </th>
                    <th className="py-3.5 px-5 font-semibold text-charcoal dark:text-dark-on-surface">
                      Owner Starter (₦15,000/mo)
                    </th>
                    <th className="py-3.5 px-5 font-semibold text-light-primary dark:text-dark-primary">
                      Owner Growth (₦35,000/mo)
                    </th>
                    <th className="py-3.5 px-5 font-semibold text-charcoal dark:text-dark-on-surface">
                      Owner Enterprise (₦75,000/mo)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant">
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Active published opportunities limit</td>
                    <td className="py-3.5 px-5 font-mono">1 active listing</td>
                    <td className="py-3.5 px-5 font-mono">Up to 5 active listings</td>
                    <td className="py-3.5 px-5 font-mono">Up to 20 active listings</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Cover image &amp; private pitch-deck uploads</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Receive &amp; decide investor interest requests</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Approved investor messaging &amp; document control</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Evaluation workspace &amp; milestone tracking</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                    <td className="py-3.5 px-5">Included</td>
                  </tr>
                  <tr>
                    <td className="py-3.5 px-5 font-medium">Organization team seats &amp; engagement exports</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Not included</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Not included</td>
                    <td className="py-3.5 px-5 text-light-on-surface-variant">Planned / In Development</td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* Separate Premium Opportunity Report Section (₦15,000 One-Time) */}
        <section
          id="premium-report"
          aria-labelledby="premium-report-heading"
          className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-7 md:p-9 flex flex-col gap-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-light-outline-variant">
            <div className="max-w-2xl flex flex-col gap-2">
              <span className="font-mono text-label-md uppercase tracking-wide text-light-primary dark:text-dark-primary">
                Optional Per-Opportunity Add-On (Separate from Monthly Subscriptions)
              </span>
              <h2
                id="premium-report-heading"
                className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface"
              >
                {PREMIUM_REPORT_DEFINITION.name} — {PREMIUM_REPORT_DEFINITION.priceDisplay}
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                {PREMIUM_REPORT_DEFINITION.summary}
              </p>
            </div>
            <div className="text-left md:text-right">
              <p className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface tabular-nums">
                {getCatalogPriceLabel('premium_report', PREMIUM_REPORT_DEFINITION.priceMinor)}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {PREMIUM_REPORT_DEFINITION.billingCycleLabel}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="flex flex-col gap-3">
              <h3 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                Exactly What You Receive in Each Report
              </h3>
              <ul className="flex flex-col gap-2 text-body-sm text-charcoal dark:text-dark-on-surface">
                {PREMIUM_REPORT_DEFINITION.includedContents.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-4">
              <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-4 flex flex-col gap-2">
                <h3 className="font-body text-title-sm font-semibold text-charcoal dark:text-dark-on-surface">
                  Eligibility &amp; Permanent Access Guarantee
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  <strong>Eligibility:</strong> {PREMIUM_REPORT_DEFINITION.eligibilityRequirement}
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant">
                  <strong>Permanent Retention:</strong> {PREMIUM_REPORT_DEFINITION.retentionGuarantee}
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <p className="font-body text-label-sm font-semibold text-light-on-surface-variant uppercase tracking-wide">
                  Important Conditions
                </p>
                <ul className="flex flex-col gap-1.5 text-body-sm text-light-on-surface-variant">
                  {PREMIUM_REPORT_DEFINITION.exclusions.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <XCircle className="w-4 h-4 text-light-outline shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-1">
                <Link to={ROUTES.discover}>
                  <Button type="button" variant="outline" size="md">
                    Browse Published Opportunities to Unlock a Report
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Prominent Billing, Renewal, Cancellation & Expiration Guide (8 Clear Questions) */}
        <section
          aria-labelledby="billing-terms-heading"
          className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-7 md:p-9 flex flex-col gap-6"
        >
          <div>
            <h2
              id="billing-terms-heading"
              className="font-headline text-headline-md text-charcoal dark:text-dark-on-surface"
            >
              Billing, Renewal, Cancellation &amp; Usage Transparency
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant mt-1">
              Clear answers to every billing question before you make a payment on OpportunityScout.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {BILLING_TRANSPARENCY_FAQ.map((item) => (
              <article
                key={item.question}
                className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-5 flex flex-col gap-2"
              >
                <h3 className="font-body text-title-sm font-semibold text-charcoal dark:text-dark-on-surface">
                  {item.question}
                </h3>
                <p className="font-body text-body-sm text-light-on-surface-variant leading-relaxed">
                  {item.answer}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Prominent Payment vs. Investment Distinction Notice */}
        <section
          role="note"
          aria-labelledby="investment-distinction-heading"
          className="rounded-lg border-2 border-gold-accent/70 bg-soft-beige/60 dark:bg-dark-surface-container-low p-6 md:p-8 flex flex-col gap-3"
        >
          <h2
            id="investment-distinction-heading"
            className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface"
          >
            {PAYMENT_VS_INVESTMENT_DISCLAIMER.heading}
          </h2>
          <ul className="list-disc list-inside space-y-1.5 font-body text-body-md text-charcoal dark:text-dark-on-surface">
            {PAYMENT_VS_INVESTMENT_DISCLAIMER.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <p className="font-body text-body-sm text-light-on-surface-variant pt-2 border-t border-gold-accent/30">
            All card, bank transfer, and USSD checkouts are processed securely on Paystack&apos;s hosted payment page in Nigerian Naira (NGN). No card details touch OpportunityScout servers.
          </p>
        </section>
      </section>
    </main>
  );
};
