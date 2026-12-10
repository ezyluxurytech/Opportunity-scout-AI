import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IMAGES } from '../data/seed';
import { AccountRole, InterestRequest, Opportunity, UserProfile } from '../types';
import { ROUTES } from '../lib/constants';
import { requestInvestorMatchRationale } from '../services/ai';
import { DashboardSidebar, SidebarNavItem } from '../components/DashboardSidebar';
import { SafeImage } from '../components/SafeImage';
import { ProfileSettingsPanel, ProfileUpdatePayload } from '../components/ProfileSettingsPanel';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import {
  BillingHistoryRecord,
  fetchBillingHistory,
  fetchCurrentSubscription,
  fetchPaystackCatalog,
  formatPaystackAmount,
  initializePaystackCheckout,
  PaystackCatalogItem,
  PaystackCatalogItemId,
  SubscriptionSummary,
} from '../services/payments';

interface InvestorDashboardPageProps {
  user: UserProfile;
  opportunities: Opportunity[];
  savedIds: string[];
  interestRequests: InterestRequest[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUpdatePreferences: (sectors: string[]) => void;
  onToggleSave: (id: string) => void;
  onUpdateProfile: (updates: ProfileUpdatePayload) => Promise<void>;
  onUploadAvatar: (file: File) => Promise<string>;
  onSwitchRole: (role: AccountRole) => void;
  onLogout: () => void;
}

export const InvestorDashboardPage: React.FC<InvestorDashboardPageProps> = ({
  user,
  opportunities,
  savedIds,
  interestRequests,
  darkMode,
  onToggleDarkMode,
  onUpdatePreferences,
  onToggleSave,
  onUpdateProfile,
  onUploadAvatar,
  onSwitchRole,
  onLogout,
}) => {
  const navigate = useNavigate();
  const [activeNav, setActiveNav] = useState('overview');
  const [matchRationale, setMatchRationale] = useState(
    'Why these match: Focus on clean energy and agricultural innovation.'
  );
  const [aiError, setAiError] = useState<string | null>(null);
  const [isMatching, setIsMatching] = useState(false);

  // Paystack Billing & Subscription state
  const [subscription, setSubscription] = useState<SubscriptionSummary | null>(null);
  const [billingHistory, setBillingHistory] = useState<BillingHistoryRecord[]>([]);
  const [paystackCatalog, setPaystackCatalog] = useState<PaystackCatalogItem[]>([]);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [checkoutItemId, setCheckoutItemId] = useState<PaystackCatalogItemId | null>(null);

  useEffect(() => {
    if (activeNav !== 'billing') return;
    let active = true;
    setBillingLoading(true);
    setBillingError(null);
    void Promise.all([
      fetchPaystackCatalog(),
      isLiveSupabaseEnabled() ? fetchCurrentSubscription() : Promise.resolve(null),
      isLiveSupabaseEnabled() ? fetchBillingHistory() : Promise.resolve([]),
    ])
      .then(([cat, sub, hist]) => {
        if (!active) return;
        setPaystackCatalog(cat.items);
        setSubscription(sub);
        setBillingHistory(hist);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBillingError(err instanceof Error ? err.message : 'Unable to load billing information.');
      })
      .finally(() => {
        if (active) setBillingLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeNav]);

  const handlePaystackUpgrade = async (itemId: PaystackCatalogItemId) => {
    setBillingError(null);
    if (!isLiveSupabaseEnabled()) {
      navigate(ROUTES.pricing);
      return;
    }
    setCheckoutItemId(itemId);
    try {
      const checkout = await initializePaystackCheckout({ itemId });
      window.location.assign(checkout.authorizationUrl);
    } catch (err: unknown) {
      setBillingError(err instanceof Error ? err.message : 'Unable to initialize Paystack checkout.');
      setCheckoutItemId(null);
    }
  };

  // Show all recent available opportunities on Overview (prioritizing focus sectors first,
  // while still surfacing newly submitted opportunities in other sectors right away)
  const recommended = useMemo(() => {
    const matched = opportunities.filter((o) => user.focusSectors.includes(o.sector));
    const others = opportunities.filter((o) => !user.focusSectors.includes(o.sector));
    return [...matched, ...others].slice(0, 6);
  }, [opportunities, user.focusSectors]);

  const savedOpportunities = useMemo(
    () => opportunities.filter((o) => savedIds.includes(o.id)),
    [opportunities, savedIds]
  );

  const navItems: SidebarNavItem[] = [
    { id: 'overview', label: 'Overview', icon: 'dashboard' },
    { id: 'discover', label: 'Discover Opportunities', icon: 'travel_explore' },
    { id: 'ai-recommendations', label: 'Matched Opportunities', icon: 'recommend' },
    { id: 'saved', label: 'Saved Opportunities', icon: 'bookmark', badge: savedIds.length },
    { id: 'requests', label: 'My Interest Requests', icon: 'outgoing_mail', badge: interestRequests.length },
    { id: 'connections', label: 'Connections', icon: 'handshake' },
    { id: 'messages', label: 'Messages', icon: 'chat' },
    { id: 'tracking', label: 'Opportunity Tracking', icon: 'monitoring' },
    { id: 'billing', label: 'Billing & Plan', icon: 'payments' },
    { id: 'preferences', label: 'Investment Preferences', icon: 'tune' },
    { id: 'profile', label: 'My Profile', icon: 'person' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
  ];

  const handleSelectNav = (id: string) => {
    if (id === 'discover') {
      navigate(ROUTES.discover);
      return;
    }
    if (id === 'messages' || id === 'connections') {
      navigate(ROUTES.messages);
      return;
    }
    setActiveNav(id);
  };

  const handleRefreshAIMatch = async () => {
    setIsMatching(true);
    setAiError(null);
    try {
      const data = await requestInvestorMatchRationale({
        focusSectors: user.focusSectors,
        preferredLocations: user.preferredLocations,
        opportunities,
      });
      if (data.rationale) {
        setMatchRationale(`Why these match: ${data.rationale}`);
      }
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Unable to refresh recommendations.');
    } finally {
      setIsMatching(false);
    }
  };

  const toggleSectorPref = (sector: string) => {
    const next = user.focusSectors.includes(sector)
      ? user.focusSectors.filter((s) => s !== sector)
      : [...user.focusSectors, sector];
    if (next.length > 0) {
      onUpdatePreferences(next);
    }
  };

  const firstName = user.name.split(' ')[0];

  return (
    <DashboardSidebar
      roleLabel="Investor Navigation"
      role="investor"
      navItems={navItems}
      activeItem={activeNav}
      onSelectItem={handleSelectNav}
      onSwitchRole={onSwitchRole}
      onLogout={onLogout}
    >
      {activeNav === 'overview' && (
        <>
          <header className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                Welcome back, {firstName}!
              </h1>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Discover opportunities that match your interests.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(ROUTES.discover)}
              className="px-4 py-2.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container text-label-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Browse All Deals
            </button>
          </header>

          <section className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <h2 className="font-body text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Available Opportunities ({opportunities.length})
              </h2>
              <button
                type="button"
                onClick={() => navigate(ROUTES.discover)}
                className="inline-flex items-center gap-1 font-body text-label-lg text-light-primary dark:text-dark-primary hover:underline cursor-pointer"
              >
                View All <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_forward</span>
              </button>
            </div>

            {recommended.length === 0 ? (
              <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
                <p className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                  No published opportunities available yet
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant max-w-md">
                  As soon as Opportunity Owners submit listings, they will appear here and in Discover Opportunities.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
                {recommended.map((opp) => {
                  const isSaved = savedIds.includes(opp.id);
                  return (
                    <article
                      key={opp.id}
                      className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md overflow-hidden shadow-sm flex flex-col justify-between h-full"
                    >
                      <div>
                        <SafeImage
                          src={opp.image}
                          alt={opp.imageAlt}
                          fallbackTitle={opp.title}
                          className="w-full h-48 object-cover"
                        />
                        <div className="p-5 flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2 text-body-sm">
                            <span className="font-medium text-light-primary dark:text-dark-primary">
                              {opp.category}
                            </span>
                            <span className="text-light-on-surface-variant">
                              {opp.isSampleData ? 'Sample Data' : opp.verification}
                            </span>
                          </div>
                          <h3 className="font-body text-title-lg text-light-on-surface dark:text-dark-on-surface">
                            {opp.title}
                          </h3>
                          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {opp.sector} · {opp.location}
                          </p>
                        </div>
                      </div>
                      <footer className="px-5 pb-5 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => navigate(ROUTES.opportunityDetails(opp.id))}
                          className="px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container font-body text-label-lg cursor-pointer"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleSave(opp.id)}
                          aria-label={`Bookmark ${opp.title}`}
                          className={`w-9 h-9 rounded border flex items-center justify-center cursor-pointer ${
                            isSaved
                              ? 'border-light-primary bg-light-secondary-container text-light-primary'
                              : 'border-light-outline-variant text-light-on-surface-variant'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            {isSaved ? 'bookmark' : 'bookmark_border'}
                          </span>
                        </button>
                      </footer>
                    </article>
                  );
                })}
              </div>
            )}

            <div className="bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant rounded px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {matchRationale}
              </p>
              <button
                type="button"
                disabled={isMatching}
                onClick={handleRefreshAIMatch}
                className="text-label-md text-light-primary dark:text-dark-primary font-semibold hover:underline cursor-pointer disabled:opacity-60"
              >
                {isMatching ? 'Updating Matches...' : 'Refresh Match Summary'}
              </button>
            </div>
            {aiError && (
              <p role="alert" className="text-body-sm text-light-error">
                {aiError}
              </p>
            )}
          </section>
        </>
      )}

      {activeNav === 'ai-recommendations' && (
        <section className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-headline text-headline-lg">Matched Opportunities</h1>
              <p className="text-body-md text-light-on-surface-variant">{matchRationale}</p>
            </div>
            <button
              type="button"
              onClick={handleRefreshAIMatch}
              disabled={isMatching}
              className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
            >
              {isMatching ? 'Updating...' : 'Refresh Recommendations'}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {opportunities
              .filter((o) => user.focusSectors.includes(o.sector))
              .map((opp) => (
                <article
                  key={opp.id}
                  className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex flex-col gap-2">
                    <h2 className="text-title-lg">{opp.title}</h2>
                    <p className="text-body-sm text-light-on-surface-variant">
                      {opp.sector} · {opp.location} · {opp.fundingTarget}
                    </p>
                    <p className="text-body-md text-light-on-surface-variant">{opp.aiAnalysis.summary}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate(ROUTES.opportunityDetails(opp.id))}
                      className="flex-1 py-2 px-4 rounded border border-light-outline-variant text-label-lg cursor-pointer"
                    >
                      View Opportunity
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`${ROUTES.aiAnalysis}?opportunity=${opp.id}`)}
                      className="flex-1 py-2 px-4 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
                    >
                      Deep Diligence
                    </button>
                  </div>
                </article>
              ))}
          </div>
        </section>
      )}

      {activeNav === 'saved' && (
        <section className="flex flex-col gap-5">
          <h1 className="font-headline text-headline-lg">Saved Opportunities</h1>
          {savedOpportunities.length === 0 ? (
            <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
              <p className="text-title-md">No saved opportunities yet</p>
              <button
                type="button"
                onClick={() => navigate(ROUTES.discover)}
                className="px-5 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
              >
                Explore Directory
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {savedOpportunities.map((opp) => (
                <article
                  key={opp.id}
                  className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <h2 className="text-title-lg">{opp.title}</h2>
                    <p className="text-body-sm text-light-on-surface-variant">
                      {opp.sector} · {opp.location}
                    </p>
                    <p className="text-body-md mt-2 text-light-on-surface-variant">{opp.shortDescription}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate(ROUTES.opportunityDetails(opp.id))}
                      className="flex-1 py-2 px-4 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
                    >
                      View Details
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleSave(opp.id)}
                      className="py-2 px-4 rounded border border-light-outline-variant text-label-lg cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {(activeNav === 'requests' || activeNav === 'tracking') && (
        <section className="flex flex-col gap-5">
          <h1 className="font-headline text-headline-lg">
            {activeNav === 'requests' ? 'My Interest Requests' : 'Opportunity Tracking'}
          </h1>
          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md divide-y divide-light-outline-variant">
            {interestRequests.map((req) => (
              <div key={req.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-title-md">{req.opportunityTitle}</p>
                  <p className="text-body-sm text-light-on-surface-variant">
                    Owner: {req.ownerName} · Ticket: <span className="font-mono tabular-nums">{req.ticketSize}</span> · {req.createdAt}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`font-semibold text-label-md ${
                      req.status === 'Accepted'
                        ? 'text-success'
                        : req.status === 'Pending'
                        ? 'text-warning'
                        : 'text-light-outline'
                    }`}
                  >
                    {req.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate(ROUTES.opportunityDetails(req.opportunityId))}
                    className="px-4 py-2 rounded border border-light-outline-variant text-label-md cursor-pointer"
                  >
                    Open Deal
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeNav === 'preferences' && (
        <section className="max-w-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 flex flex-col gap-5">
          <h1 className="font-headline text-headline-md">Investment Preferences</h1>
          <p className="text-body-md text-light-on-surface-variant">
            Select target sectors to calibrate your recommended opportunities.
          </p>
          <div className="flex flex-col gap-3">
            {['Clean Energy', 'Agriculture', 'Healthcare'].map((sector) => (
              <label key={sector} className="flex items-center justify-between p-3 rounded border border-light-outline-variant cursor-pointer">
                <span className="text-title-md">{sector}</span>
                <input
                  type="checkbox"
                  checked={user.focusSectors.includes(sector)}
                  onChange={() => toggleSectorPref(sector)}
                  className="rounded border-light-outline-variant text-light-primary"
                />
              </label>
            ))}
          </div>
        </section>
      )}

      {activeNav === 'billing' && (
        <section className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                Billing &amp; Plan (Paystack NGN)
              </h1>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Manage your investor membership and view verified Paystack payment receipts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(ROUTES.pricing)}
              className="px-4 py-2 rounded border border-light-outline-variant text-label-lg hover:bg-light-surface-container-low cursor-pointer"
            >
              Compare All Plans
            </button>
          </div>

          {billingError && (
            <div role="alert" className="rounded-md border border-light-error bg-light-error-container text-light-on-error-container px-4 py-3 text-body-sm">
              {billingError}
            </div>
          )}

          {/* Active Subscription Card */}
          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-label-md text-light-on-surface-variant uppercase tracking-wide">
                Active Plan
              </p>
              <p className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mt-1">
                {subscription?.planCode === 'investor_enterprise'
                  ? 'Investor Enterprise'
                  : subscription?.planCode === 'investor_premium'
                  ? 'Investor Premium'
                  : user.plan}
              </p>
              <p className="text-body-sm text-light-on-surface-variant mt-1">
                {subscription?.status === 'active' && subscription.currentPeriodEnd
                  ? `Active via Paystack · Renews on ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}`
                  : 'Upgrade anytime using Paystack (NGN). Activation occurs automatically after server-side verification.'}
              </p>
            </div>
            <span
              className={`px-3 py-1 rounded text-label-md font-semibold ${
                subscription?.status === 'active'
                  ? 'bg-success-container text-on-success-container'
                  : 'bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant'
              }`}
            >
              {subscription?.status === 'active' ? 'Active Subscription' : 'Free Tier'}
            </span>
          </div>

          {/* Paystack NGN Upgrade Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {(['investor_premium', 'investor_enterprise'] as const).map((itemId) => {
              const catalogItem = paystackCatalog.find((i) => i.id === itemId);
              const isPremium = itemId === 'investor_premium';
              const priceLabel = formatPaystackAmount(
                catalogItem?.amountMinor ?? (isPremium ? 2_500_000 : 10_000_000),
                catalogItem?.currency ?? 'NGN'
              );
              return (
                <article
                  key={itemId}
                  className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col justify-between gap-5"
                >
                  <div className="flex flex-col gap-2">
                    <h2 className="font-body text-title-lg text-light-on-surface dark:text-dark-on-surface">
                      {isPremium ? 'Investor Premium' : 'Investor Enterprise'}
                    </h2>
                    <p className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                      {priceLabel}
                      <span className="font-body text-body-sm text-light-on-surface-variant"> / month</span>
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      {isPremium
                        ? 'Priority access to newly submitted deals, deeper due-diligence briefs, and sector alerts.'
                        : 'Institutional deal sourcing, priority verification reviews, and team-level deal tracking.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={checkoutItemId !== null}
                    onClick={() => void handlePaystackUpgrade(itemId)}
                    className="w-full py-2.5 px-4 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-body text-label-lg cursor-pointer disabled:opacity-60"
                  >
                    {checkoutItemId === itemId ? 'Redirecting to Paystack...' : 'Pay with Paystack (NGN)'}
                  </button>
                </article>
              );
            })}
          </div>

          {/* Billing History */}
          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md overflow-hidden">
            <div className="px-6 py-4 border-b border-light-outline-variant flex items-center justify-between">
              <h2 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                Payment History
              </h2>
              {billingLoading && (
                <span className="text-body-sm text-light-on-surface-variant">Loading...</span>
              )}
            </div>
            {billingHistory.length === 0 ? (
              <div className="p-6 text-body-sm text-light-on-surface-variant">
                No Paystack transactions recorded yet. Completed payments will appear here with their verified reference numbers.
              </div>
            ) : (
              <div className="divide-y divide-light-outline-variant">
                {billingHistory.map((rec) => (
                  <div key={rec.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                        {rec.purpose === 'premium_report'
                          ? 'Premium Due-Diligence Report'
                          : 'Investor Subscription'}
                      </p>
                      <p className="font-mono text-body-sm text-light-on-surface-variant">
                        Ref: {rec.providerReference} · {new Date(rec.paidAt || rec.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-mono text-title-md tabular-nums">
                        {formatPaystackAmount(rec.amountMinor, rec.currency)}
                      </span>
                      <span
                        className={`text-label-md font-semibold capitalize ${
                          rec.status === 'succeeded'
                            ? 'text-success'
                            : rec.status === 'pending'
                            ? 'text-warning'
                            : 'text-light-error'
                        }`}
                      >
                        {rec.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {(activeNav === 'profile' || activeNav === 'settings') && (
        <ProfileSettingsPanel
          title={activeNav === 'profile' ? 'Investor Profile' : 'Settings'}
          user={user}
          fallbackAvatar={IMAGES.investorPortrait}
          subtitleExtra={`Plan: ${user.plan}`}
          darkMode={darkMode}
          onToggleDarkMode={onToggleDarkMode}
          onUpdateProfile={onUpdateProfile}
          onUploadAvatar={onUploadAvatar}
        />
      )}
    </DashboardSidebar>
  );
};
