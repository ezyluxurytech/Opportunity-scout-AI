import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
  Compass,
  CreditCard,
  Handshake,
  Loader2,
  UserPlus,
} from 'lucide-react';
import { IMAGES } from '../data/seed';
import { ROUTES } from '../lib/constants';
import { AccountRole, UserProfile } from '../types';
import { Button } from '../components/ui/button';
import { SafeImage } from '../components/SafeImage';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import {
  fetchPaystackCatalog,
  fetchPaystackGatewayStatus,
  formatPaystackAmount,
  initializePaystackCheckout,
  PaystackCatalogItem,
  PaystackCatalogItemId,
  PaystackGatewayStatus,
  verifyPaystackPayment,
} from '../services/payments';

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
      icon: BrainCircuit,
      title: '3. Explore AI Insights',
      desc: 'Review structured AI summaries, category alignment, missing-information checks, and review questions.',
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
            About OpportunityScout AI
          </h1>
          <p className="font-body text-body-lg text-charcoal dark:text-dark-on-surface max-w-prose">
            Our mission is to make opportunities easier to discover and evaluate.
          </p>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
            OpportunityScout AI connects entrepreneurs, business owners, innovators, and skilled individuals seeking capital or strategic backing with investors and organizations looking for well-structured opportunities.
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
            alt="OpportunityScout AI leadership collaborating in a modern glass office"
            fallbackTitle="OpportunityScout AI"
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
            Lower the friction between high-potential builders and aligned capital by bringing clarity, structured documentation, and objective AI-assisted review to early discovery.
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
            Opportunity Owners present businesses, ideas, or talent with privacy controls. Investors discover curated categories, inspect AI readiness insights, and initiate direct connections.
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
  const [verifyState, setVerifyState] = useState<{
    status: 'idle' | 'verifying' | 'success' | 'error';
    message: string;
    reference?: string;
    purpose?: 'subscription' | 'premium_report';
  }>({ status: 'idle', message: '' });

  const verifiedRefOnce = useRef<string | null>(null);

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

  // Automatically verify Paystack payment when redirected back with ?reference=... or ?trxref=...
  useEffect(() => {
    const reference = (searchParams.get('reference') || searchParams.get('trxref') || '').trim();
    if (!reference || authHydrating || verifiedRefOnce.current === reference) return;

    if (!isAuthenticated) {
      setVerifyState({
        status: 'error',
        reference,
        message: 'Sign in to complete verification of your Paystack payment.',
      });
      return;
    }

    verifiedRefOnce.current = reference;
    setVerifyState({
      status: 'verifying',
      reference,
      message: 'Verifying your Paystack payment with the server...',
    });

    void verifyPaystackPayment(reference)
      .then((res) => {
        const activatedPlan = mapPlanCodeToLabel(res.planCode);
        if (activatedPlan && onPlanVerified) {
          onPlanVerified(activatedPlan);
        }
        setVerifyState({
          status: 'success',
          reference: res.reference,
          purpose: res.purpose,
          message:
            res.purpose === 'premium_report'
              ? 'Payment verified! Your Premium Due-Diligence Report has been unlocked.'
              : `Payment verified! Your ${activatedPlan || 'subscription'} plan is now active.`,
        });
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('reference');
        nextParams.delete('trxref');
        setSearchParams(nextParams, { replace: true });
      })
      .catch((err: unknown) => {
        setVerifyState({
          status: 'error',
          reference,
          message:
            err instanceof Error
              ? err.message
              : 'Unable to verify Paystack payment. Please try again.',
        });
      });
  }, [searchParams, authHydrating, isAuthenticated, onPlanVerified, setSearchParams]);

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
        status: 'success',
        message: `${planLabel} selected in preview mode. Connect Supabase & Paystack keys to process live test checkouts.`,
      });
      return;
    }

    if (!isAuthenticated) {
      navigate(`${ROUTES.login}?redirect=${encodeURIComponent(ROUTES.pricing)}`);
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

        {/* Payment Verification Status Banner */}
        {verifyState.status !== 'idle' && (
          <div
            role={verifyState.status === 'error' ? 'alert' : 'status'}
            className={`w-full rounded-md border px-5 py-4 flex flex-wrap items-center justify-between gap-4 ${
              verifyState.status === 'success'
                ? 'bg-success-container border-success text-on-success-container'
                : verifyState.status === 'error'
                ? 'bg-light-error-container border-light-error text-light-on-error-container'
                : 'bg-light-surface-container-low border-light-outline-variant text-charcoal dark:text-dark-on-surface'
            }`}
          >
            <div className="flex items-start gap-3">
              {verifyState.status === 'verifying' && <Loader2 className="w-5 h-5 animate-spin shrink-0 mt-0.5" />}
              {verifyState.status === 'success' && <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />}
              {verifyState.status === 'error' && <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />}
              <div className="flex flex-col gap-0.5">
                <p className="font-body text-body-md font-medium">{verifyState.message}</p>
                {verifyState.reference && (
                  <p className="font-mono text-body-sm opacity-80">Reference: {verifyState.reference}</p>
                )}
              </div>
            </div>
            {verifyState.status === 'success' && (
              <Link to={currentRole === 'owner' ? ROUTES.owner : ROUTES.investor}>
                <Button type="button" variant="primary" size="sm">
                  Open Dashboard
                </Button>
              </Link>
            )}
            {verifyState.status === 'error' && !isAuthenticated && (
              <Link to={`${ROUTES.login}?redirect=${encodeURIComponent(ROUTES.pricing)}`}>
                <Button type="button" variant="primary" size="sm">
                  Sign In to Verify
                </Button>
              </Link>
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
                Unlock advanced AI diligence insights, priority deal access, and curated alerts.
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
                Institutional deal sourcing, priority scouting, and portfolio-wide diligence support.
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
          All card, bank transfer, and USSD checkouts are processed securely on Paystack&apos;s hosted payment page in Nigerian Naira (NGN). No card details touch OpportunityScout AI servers.
        </p>
      </section>
    </main>
  );
};
