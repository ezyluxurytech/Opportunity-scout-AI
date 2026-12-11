import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IMAGES } from '../data/seed';
import { AccountRole, InterestRequest, Opportunity, UserNotification, UserProfile } from '../types';
import { ROUTES } from '../lib/constants';
import { requestInvestorMatchRationale } from '../services/ai';
import { DashboardSidebar, SidebarNavItem } from '../components/DashboardSidebar';
import { SafeImage } from '../components/SafeImage';
import { ProfileSettingsPanel, ProfileUpdatePayload } from '../components/ProfileSettingsPanel';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import {
  BillingHistoryRecord,
  cancelCurrentSubscription,
  fetchBillingHistory,
  fetchPaystackCatalog,
  fetchSubscriptionWithEntitlements,
  formatPaystackAmount,
  initializePaystackCheckout,
  PaystackCatalogItem,
  PaystackCatalogItemId,
  SubscriptionSummary,
  UserEntitlements,
} from '../services/payments';
import {
  INVESTOR_PLANS,
  PAYMENT_VS_INVESTMENT_DISCLAIMER,
  PREMIUM_REPORT_DEFINITION,
} from '../lib/plans';

interface InvestorDashboardPageProps {
  user: UserProfile;
  opportunities: Opportunity[];
  savedIds: string[];
  interestRequests: InterestRequest[];
  notifications?: UserNotification[];
  entitlements?: UserEntitlements | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUpdatePreferences: (sectors: string[]) => void;
  onToggleSave: (id: string) => void;
  onMarkNotificationRead?: (id: string) => void;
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
  notifications = [],
  entitlements: initialEntitlements = null,
  darkMode,
  onToggleDarkMode,
  onUpdatePreferences,
  onToggleSave,
  onMarkNotificationRead,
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
  const [entitlements, setEntitlements] = useState<UserEntitlements | null>(initialEntitlements);
  const [billingHistory, setBillingHistory] = useState<BillingHistoryRecord[]>([]);
  const [paystackCatalog, setPaystackCatalog] = useState<PaystackCatalogItem[]>([]);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [billingNotice, setBillingNotice] = useState<string | null>(null);
  const [checkoutItemId, setCheckoutItemId] = useState<PaystackCatalogItemId | null>(null);
  const [cancellingSub, setCancellingSub] = useState(false);

  useEffect(() => {
    setEntitlements(initialEntitlements);
  }, [initialEntitlements]);

  useEffect(() => {
    if (activeNav !== 'billing') return;
    let active = true;
    setBillingLoading(true);
    setBillingError(null);
    void Promise.all([
      fetchPaystackCatalog(),
      isLiveSupabaseEnabled()
        ? fetchSubscriptionWithEntitlements()
        : Promise.resolve({ subscription: null, entitlements: null }),
      isLiveSupabaseEnabled() ? fetchBillingHistory() : Promise.resolve([]),
    ])
      .then(([cat, subData, hist]) => {
        if (!active) return;
        setPaystackCatalog(cat.items);
        setSubscription(subData.subscription);
        if (subData.entitlements) {
          setEntitlements(subData.entitlements);
        }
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
    setBillingNotice(null);
    if (!isLiveSupabaseEnabled()) {
      navigate(`${ROUTES.pricing}?tab=investor`);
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

  const handleCancelSubscription = async () => {
    if (cancellingSub) return;
    setBillingError(null);
    setBillingNotice(null);
    setCancellingSub(true);
    try {
      const res = await cancelCurrentSubscription();
      setBillingNotice(res.message);
      setSubscription((prev) =>
        prev ? { ...prev, cancelAtPeriodEnd: true } : prev
      );
    } catch (err: unknown) {
      setBillingError(
        err instanceof Error ? err.message : 'Unable to cancel subscription right now.'
      );
    } finally {
      setCancellingSub(false);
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

  const unreadNotificationsCount = notifications.filter((n) => !n.isRead).length;
  const matchedOpportunities = useMemo(
    () => opportunities.filter((o) => user.focusSectors.includes(o.sector)),
    [opportunities, user.focusSectors]
  );

  const navItems: SidebarNavItem[] = [
    { id: 'overview', label: 'Overview', icon: 'dashboard' },
    { id: 'discover', label: 'Discover Opportunities', icon: 'travel_explore' },
    { id: 'ai-recommendations', label: 'Matched Opportunities', icon: 'recommend' },
    { id: 'saved', label: 'Saved Opportunities', icon: 'bookmark', badge: savedIds.length },
    { id: 'requests', label: 'My Interest Requests', icon: 'outgoing_mail', badge: interestRequests.length },
    { id: 'notifications', label: 'Notifications', icon: 'notifications', badge: unreadNotificationsCount },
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
          {matchedOpportunities.length === 0 ? (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
              <p className="text-title-md">No opportunities match your current focus sectors yet</p>
              <p className="text-body-sm text-light-on-surface-variant max-w-md">
                Update your Investment Preferences or explore the full directory to browse all sectors.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveNav('preferences')}
                  className="px-4 py-2 rounded border border-light-outline-variant text-label-lg cursor-pointer"
                >
                  Update Preferences
                </button>
                <button
                  type="button"
                  onClick={() => navigate(ROUTES.discover)}
                  className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
                >
                  Explore Directory
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {matchedOpportunities.map((opp) => (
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
          )}
        </section>
      )}

      {activeNav === 'saved' && (
        <section className="flex flex-col gap-5">
          <h1 className="font-headline text-headline-lg">Saved Opportunities</h1>
          {savedOpportunities.length === 0 ? (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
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
          {interestRequests.length === 0 ? (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
              <p className="text-title-md">No interest requests submitted yet</p>
              <p className="text-body-sm text-light-on-surface-variant max-w-md">
                Explore published listings and click Express Interest on an opportunity to request a direct owner connection.
              </p>
              <button
                type="button"
                onClick={() => navigate(ROUTES.discover)}
                className="px-5 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
              >
                Explore Opportunities
              </button>
            </div>
          ) : (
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
          )}
        </section>
      )}

      {activeNav === 'notifications' && (
        <section className="flex flex-col gap-5">
          <h1 className="font-headline text-headline-lg">Notifications</h1>
          {notifications.length === 0 ? (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-2">
              <p className="text-title-md">You&apos;re all caught up</p>
              <p className="text-body-sm text-light-on-surface-variant max-w-md">
                Updates about interest approvals, new messages, and billing confirmations will appear here.
              </p>
            </div>
          ) : (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md divide-y divide-light-outline-variant">
              {notifications.map((note) => (
                <div
                  key={note.id}
                  className={`p-5 flex flex-wrap items-start justify-between gap-4 ${
                    note.isRead ? 'opacity-80' : ''
                  }`}
                >
                  <div className="flex flex-col gap-1 max-w-2xl">
                    <div className="flex items-center gap-2">
                      {!note.isRead && (
                        <span className="w-2 h-2 rounded-full bg-light-primary shrink-0" aria-hidden="true" />
                      )}
                      <p className="text-title-md">{note.title}</p>
                    </div>
                    <p className="text-body-sm text-light-on-surface-variant">{note.body}</p>
                    <span className="font-mono text-label-sm text-light-on-surface-variant tabular-nums">
                      {note.createdAt}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {note.actionUrl && note.actionUrl.startsWith('/') && (
                      <button
                        type="button"
                        onClick={() => navigate(note.actionUrl!)}
                        className="px-3 py-1.5 rounded border border-light-outline-variant text-label-md cursor-pointer"
                      >
                        Open
                      </button>
                    )}
                    {!note.isRead && onMarkNotificationRead && (
                      <button
                        type="button"
                        onClick={() => onMarkNotificationRead(note.id)}
                        className="px-3 py-1.5 rounded bg-light-primary text-light-on-primary text-label-md cursor-pointer"
                      >
                        Mark Read
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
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
                Review your active Investor subscription, server-enforced usage limits, unlocked Premium Reports, and verified Paystack receipts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`${ROUTES.pricing}?tab=investor`)}
              className="px-4 py-2 rounded border border-light-outline-variant text-label-lg hover:bg-light-surface-container-low cursor-pointer"
            >
              Compare All Plans &amp; Terms
            </button>
          </div>

          {billingError && (
            <div role="alert" className="rounded-md border border-light-error bg-light-error-container text-light-on-error-container px-4 py-3 text-body-sm">
              {billingError}
            </div>
          )}

          {billingNotice && (
            <div role="status" className="rounded-md border border-success bg-success-container text-on-success-container px-4 py-3 text-body-sm">
              {billingNotice}
            </div>
          )}

          {/* Active Subscription & Usage Quota Summary */}
          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-label-md text-light-on-surface-variant uppercase tracking-wide">
                  Current Investor Plan
                </p>
                <p className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mt-1">
                  {entitlements?.planLabel ??
                    (subscription?.planLabel ||
                      (subscription?.planCode === 'investor_enterprise'
                        ? 'Investor Enterprise'
                        : subscription?.planCode === 'investor_premium'
                        ? 'Investor Premium'
                        : user.plan))}
                </p>
                <p className="text-body-sm text-light-on-surface-variant mt-1">
                  {subscription?.isActive && subscription.currentPeriodEnd
                    ? subscription.cancelAtPeriodEnd
                      ? `Cancellation scheduled · Access remains active until ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}. No automatic renewal will occur.`
                      : `Active 30-day period via Paystack · Ends on ${new Date(subscription.currentPeriodEnd).toLocaleDateString()} (manual renewal — no automatic card debit).`
                    : subscription?.isExpired
                    ? 'Your previous paid period has expired. Your account is currently on Free Investor until you renew via Paystack (NGN). Any previously purchased Premium Reports remain permanently accessible.'
                    : 'Currently on Free Investor (₦0). Upgrade via Paystack (NGN) to unlock Express Interest, approved connections, higher save limits, and Premium Report eligibility.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-3 py-1 rounded text-label-md font-semibold ${
                    subscription?.isActive
                      ? 'bg-success-container text-on-success-container'
                      : 'bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant'
                  }`}
                >
                  {subscription?.isActive
                    ? subscription.cancelAtPeriodEnd
                      ? 'Active (Cancels at Period End)'
                      : 'Active Subscription'
                    : subscription?.isExpired
                    ? 'Expired — Reverted to Free'
                    : 'Free Investor'}
                </span>
                {isLiveSupabaseEnabled() &&
                  subscription?.isActive &&
                  !subscription.cancelAtPeriodEnd && (
                    <button
                      type="button"
                      disabled={cancellingSub}
                      onClick={() => void handleCancelSubscription()}
                      className="px-3 py-1.5 rounded border border-light-outline-variant text-label-md hover:bg-light-surface-container-low cursor-pointer disabled:opacity-60"
                    >
                      {cancellingSub ? 'Scheduling...' : 'Cancel at Period End'}
                    </button>
                  )}
              </div>
            </div>

            {/* Server-Enforced Usage Limits */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-light-outline-variant text-body-sm">
              <div className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-3.5">
                <p className="text-light-on-surface-variant">Saved Opportunities</p>
                <p className="font-mono text-title-md text-light-on-surface dark:text-dark-on-surface tabular-nums mt-0.5">
                  {savedIds.length} / {entitlements?.limits.maxSavedOpportunities ?? 5}
                </p>
              </div>
              <div className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-3.5">
                <p className="text-light-on-surface-variant">Express Interest &amp; Connections</p>
                <p className="font-semibold text-title-sm text-light-on-surface dark:text-dark-on-surface mt-0.5">
                  {entitlements?.limits.canExpressInterest ? 'Enabled' : 'Requires Paid Plan'}
                </p>
              </div>
              <div className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-3.5">
                <p className="text-light-on-surface-variant">Premium Reports (₦15,000 each)</p>
                <p className="font-semibold text-title-sm text-light-on-surface dark:text-dark-on-surface mt-0.5">
                  {entitlements?.limits.canPurchasePremiumReports ? 'Eligible to Purchase' : 'Requires Paid Plan'}
                </p>
              </div>
            </div>
          </div>

          {/* Transparent Investor Upgrade Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {INVESTOR_PLANS.filter((p) => p.catalogItemId !== null).map((plan) => {
              const catalogItem = paystackCatalog.find((i) => i.id === plan.catalogItemId);
              const priceLabel = formatPaystackAmount(
                catalogItem?.amountMinor ?? plan.priceMinor,
                catalogItem?.currency ?? 'NGN'
              );
              return (
                <article
                  key={plan.id}
                  className={`bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-md p-6 flex flex-col justify-between gap-5 ${
                    plan.recommended
                      ? 'border-2 border-light-primary'
                      : 'border border-light-outline-variant'
                  }`}
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-body text-title-lg text-light-on-surface dark:text-dark-on-surface">
                        {plan.name}
                      </h2>
                      {plan.recommended && (
                        <span className="px-2.5 py-0.5 rounded text-label-sm font-semibold bg-light-primary text-light-on-primary">
                          Recommended
                        </span>
                      )}
                    </div>
                    <p className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                      {priceLabel}
                      <span className="font-body text-body-sm text-light-on-surface-variant">
                        {' '}
                        / month (30 days · NGN)
                      </span>
                    </p>
                    <p className="font-mono text-body-sm text-light-primary dark:text-dark-primary">
                      {plan.usageLimitSummary}
                    </p>
                    <ul className="list-disc list-inside text-body-sm text-light-on-surface-variant space-y-1">
                      {plan.includedFeatures.map((feat) => (
                        <li key={feat}>{feat}</li>
                      ))}
                    </ul>
                    {plan.plannedFeatures.length > 0 && (
                      <div className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-3 text-body-sm text-light-on-surface-variant">
                        <p className="font-semibold text-light-on-surface dark:text-dark-on-surface mb-1">
                          Planned / In Development (Not Yet Live):
                        </p>
                        <ul className="list-disc list-inside space-y-0.5">
                          {plan.plannedFeatures.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      disabled={checkoutItemId !== null}
                      onClick={() => void handlePaystackUpgrade(plan.catalogItemId!)}
                      className="w-full py-2.5 px-4 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-body text-label-lg cursor-pointer disabled:opacity-60"
                    >
                      {checkoutItemId === plan.catalogItemId
                        ? 'Redirecting to Paystack...'
                        : `Pay ${priceLabel} with Paystack (NGN)`}
                    </button>
                    <p className="text-label-sm text-light-on-surface-variant text-center">
                      Platform service fee · 30-day manual renewal · No auto-debit
                    </p>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Permanently Unlocked Premium Opportunity Reports */}
          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                My Unlocked Premium Opportunity Reports
              </h2>
              <span className="font-mono text-body-sm text-light-on-surface-variant">
                {PREMIUM_REPORT_DEFINITION.priceDisplay} one-time per opportunity
              </span>
            </div>
            <p className="text-body-sm text-light-on-surface-variant">
              {PREMIUM_REPORT_DEFINITION.retentionGuarantee}
            </p>
            {(entitlements?.unlockedReportOpportunityIds.length ?? 0) === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant pt-1">
                No Premium Opportunity Reports purchased yet. Active Investor Premium and Enterprise members can unlock individual reports directly from any live opportunity page.
              </p>
            ) : (
              <div className="divide-y divide-light-outline-variant border border-light-outline-variant rounded-md">
                {entitlements!.unlockedReportOpportunityIds.map((oppId) => {
                  const opp = opportunities.find((o) => o.id === oppId);
                  return (
                    <div key={oppId} className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-body text-title-sm font-semibold">
                          {opp?.title ?? `Opportunity ${oppId.slice(0, 8)}`}
                        </p>
                        <p className="text-body-sm text-light-on-surface-variant">
                          Permanent report access unlocked
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(ROUTES.opportunityDetails(oppId))}
                        className="px-4 py-2 rounded border border-light-outline-variant text-label-md hover:bg-light-surface-container-low cursor-pointer"
                      >
                        Open Report
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Billing History */}
          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md overflow-hidden">
            <div className="px-6 py-4 border-b border-light-outline-variant flex items-center justify-between">
              <h2 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                Payment History &amp; Verified Receipts
              </h2>
              {billingLoading && (
                <span className="text-body-sm text-light-on-surface-variant">Loading...</span>
              )}
            </div>
            {billingHistory.length === 0 ? (
              <div className="p-6 text-body-sm text-light-on-surface-variant">
                No Paystack transactions recorded yet. Completed payments appear here with their verified reference numbers. Failed or cancelled attempts never activate a plan.
              </div>
            ) : (
              <div className="divide-y divide-light-outline-variant">
                {billingHistory.map((rec) => (
                  <div key={rec.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                        {rec.itemLabel ??
                          (rec.purpose === 'premium_report'
                            ? 'Premium Opportunity Report'
                            : 'Investor Subscription')}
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

          {/* Payment vs. Investment Distinction */}
          <div
            role="note"
            className="rounded-md border border-gold-accent/60 bg-soft-beige/60 dark:bg-dark-surface-container-low p-5 flex flex-col gap-2 text-body-sm"
          >
            <p className="font-semibold text-charcoal dark:text-dark-on-surface">
              {PAYMENT_VS_INVESTMENT_DISCLAIMER.heading}
            </p>
            <ul className="list-disc list-inside text-light-on-surface-variant space-y-1">
              {PAYMENT_VS_INVESTMENT_DISCLAIMER.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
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
