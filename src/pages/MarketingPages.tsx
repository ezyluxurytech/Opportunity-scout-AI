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
  onPlanVerified?: (plan: UserProfile['plan']) => void;
}

function mapPlanCodeToLabel(planCode: string | null | undefined): UserProfile['plan'] | null {
  if (planCode === 'investor_premium') return 'Investor Premium';
  if (planCode === 'investor_enterprise') return 'Investor Enterprise';
  if (planCode === 'free') return 'Free';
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
        const activatedPlan = mapPlanCodeToLabel(res.planCode);
        if (res.verified && activatedPlan && onPlanVerified) {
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
    [clearReferenceQueryParams, onPlanVerified]
  );

  // Preserve Paystack reference across login redirects and refreshes, and automatically verify
  // once authentication hydration completes.
  useEffect(() => {
    const urlRef = (searchParams.get('reference') || searchParams.get('trxref') || '').trim();
    const storedPending = getPendingPaystackPayment();
    const activeReference = urlRef || storedPending?.reference || '';

    if (!activeReference) return;

    // Immediately persist any callback reference from the URL into sessionStorage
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

  const premiumItem = catalog.find((i) => i.id === 'investor_premium');
  const enterpriseItem = catalog.find((i) => i.id === 'investor_enterprise');

  const premiumPriceLabel = formatPaystackAmount(
    premiumItem?.amountMinor ?? 2_500_000,
    premiumItem?.currency ?? 'NGN'
  );
  const enterprisePriceLabel = formatPaystackAmount(
    enterpriseItem?.amountMinor ?? 10_000_000,
    enterpriseItem?.currency ?? 'NGN'
  );

  const handleStartPaystackCheckout = async (itemId: PaystackCatalogItemId, planLabel: UserProfile['plan']) => {
    setCheckoutError(null);

    if (!isLiveSupabaseEnabled()) {
      onSelectPlan(planLabel);
      setVerifyState({
        status: 'succeeded',
        message: `${planLabel} selected in preview mode. Connect Supabase & Paystack keys to process live test checkouts.`,
      });
      return;
    }

    if (!isAuthenticated) {
      navigate(`${ROUTES.login}?redirect=${encodeURIComponent(ROUTES.pricing)}`, {
        state: { from: ROUTES.pricing, authRequired: true },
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

  return (
    <main className="flex-1 flex items-center justify-center px-6 md:px-8 py-14">
      <section className="max-w-5xl w-full flex flex-col items-center gap-8">
        <div className="text-center flex flex-col gap-2">
          <h1 className="font-headline text-display-lg text-charcoal dark:text-dark-on-surface text-balance">
            Choose Your Plan
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Secure NGN checkout powered by Paystack ({gatewayStatus?.mode === 'live' ? 'Live Mode' : 'Test Mode'}). Subscriptions activate strictly after server-side payment verification.
          </p>
        </div>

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
                          View Opportunity Report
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

        <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 shadow-xs flex flex-col justify-between text-center h-full">
            <div className="flex flex-col gap-3">
              <h2 className="font-body text-title-lg text-charcoal dark:text-dark-on-surface">Free</h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Explore published opportunities, save listings, and send interest requests.
              </p>
              <p className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface py-4 tabular-nums">
                ₦0
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              onClick={() => navigate(isAuthenticated ? ROUTES.discover : ROUTES.register)}
            >
              {currentPlan === 'Free' && isAuthenticated ? 'Current Plan' : 'Get Started Free'}
            </Button>
          </article>

          <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border-2 border-light-primary rounded-md p-8 shadow-xs flex flex-col justify-between text-center h-full">
            <div className="flex flex-col gap-3">
              <h2 className="font-body text-title-lg text-charcoal dark:text-dark-on-surface">
                Investor Premium
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Unlock advanced due-diligence reports, priority deal access, and curated alerts.
              </p>
              <p className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface py-4 tabular-nums">
                {premiumPriceLabel}
                <span className="font-body text-body-md text-light-on-surface-variant">/month</span>
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="w-full"
              disabled={checkoutLoadingId !== null}
              onClick={() => void handleStartPaystackCheckout('investor_premium', 'Investor Premium')}
            >
              {checkoutLoadingId === 'investor_premium' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Redirecting to Paystack...</span>
                </>
              ) : (
                <>
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {currentPlan === 'Investor Premium' && isAuthenticated
                      ? 'Renew with Paystack'
                      : 'Pay with Paystack'}
                  </span>
                </>
              )}
            </Button>
          </article>

          <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 shadow-xs flex flex-col justify-between text-center h-full">
            <div className="flex flex-col gap-3">
              <h2 className="font-body text-title-lg text-charcoal dark:text-dark-on-surface">
                Investor Enterprise
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                Institutional deal sourcing, priority deal review, and portfolio-wide diligence support.
              </p>
              <p className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface py-4 tabular-nums">
                {enterprisePriceLabel}
                <span className="font-body text-body-md text-light-on-surface-variant">/month</span>
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="w-full"
              disabled={checkoutLoadingId !== null}
              onClick={() => void handleStartPaystackCheckout('investor_enterprise', 'Investor Enterprise')}
            >
              {checkoutLoadingId === 'investor_enterprise' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Redirecting to Paystack...</span>
                </>
              ) : (
                <>
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {currentPlan === 'Investor Enterprise' && isAuthenticated
                      ? 'Renew with Paystack'
                      : 'Pay with Paystack'}
                  </span>
                </>
              )}
            </Button>
          </article>
        </div>

        <p className="font-body text-body-sm text-light-on-surface-variant text-center max-w-2xl">
          All card, bank transfer, and USSD checkouts are processed securely on Paystack&apos;s hosted payment page in Nigerian Naira (NGN). No card details touch OpportunityScout servers.
        </p>
      </section>
    </main>
  );
};
