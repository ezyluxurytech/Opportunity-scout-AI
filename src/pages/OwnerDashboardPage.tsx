import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IMAGES } from '../data/seed';
import { AccountRole, InterestRequest, Opportunity, OpportunityCategory, UserNotification, UserProfile } from '../types';
import { ROUTES } from '../lib/constants';
import { OWNER_PLANS, PAYMENT_VS_INVESTMENT_DISCLAIMER } from '../lib/plans';
import { DashboardSidebar, SidebarNavItem } from '../components/DashboardSidebar';
import { SafeImage } from '../components/SafeImage';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import { OPPORTUNITY_DOCUMENT_ACCEPT_ATTRIBUTE } from '../services/supabaseData';
import { ProfileSettingsPanel, ProfileUpdatePayload } from '../components/ProfileSettingsPanel';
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

interface OwnerDashboardPageProps {
  user: UserProfile;
  currentUserId?: string | null;
  opportunities: Opportunity[];
  interestRequests: InterestRequest[];
  notifications?: UserNotification[];
  connectionsCount: number;
  entitlements?: UserEntitlements | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAddOpportunity: (
    opp: Opportunity,
    files?: { coverFile?: File | null; documentFile?: File | null }
  ) => Promise<void> | void;
  onUpdateOpportunity?: (opportunityId: string, updates: Partial<Opportunity>) => void;
  onUpdateInterestStatus: (id: string, status: 'Accepted' | 'Declined') => void;
  onMarkNotificationRead?: (id: string) => void;
  onUpdateProfile: (updates: ProfileUpdatePayload) => Promise<void>;
  onUploadAvatar: (file: File) => Promise<string>;
  onSwitchRole: (role: AccountRole) => void;
  onLogout: () => void;
}

export const OwnerDashboardPage: React.FC<OwnerDashboardPageProps> = ({
  user,
  currentUserId,
  opportunities,
  interestRequests,
  notifications = [],
  connectionsCount,
  entitlements: initialEntitlements = null,
  darkMode,
  onToggleDarkMode,
  onAddOpportunity,
  onUpdateOpportunity,
  onUpdateInterestStatus,
  onMarkNotificationRead,
  onUpdateProfile,
  onUploadAvatar,
  onSwitchRole,
  onLogout,
}) => {
  const navigate = useNavigate();
  const liveSupabase = isLiveSupabaseEnabled();

  const [activeNav, setActiveNav] = useState('overview');
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<OpportunityCategory>('Business');
  const [formSector, setFormSector] = useState('Clean Energy');
  const [formLocation, setFormLocation] = useState('Lagos, Nigeria');
  const [formStage, setFormStage] = useState('Early Stage');
  const [formTarget, setFormTarget] = useState('$500K Seed');
  const [formShort, setFormShort] = useState('');
  const [formFull, setFormFull] = useState('');
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitBanner, setSubmitBanner] = useState(false);

  // Direct Edit Opportunity Modal state
  const [editingOpp, setEditingOpp] = useState<Opportunity | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editShort, setEditShort] = useState('');
  const [editFull, setEditFull] = useState('');
  const [editFunding, setEditFunding] = useState('');

  // Paystack Owner Billing & Subscription state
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
      liveSupabase
        ? fetchSubscriptionWithEntitlements()
        : Promise.resolve({ subscription: null, entitlements: null }),
      liveSupabase ? fetchBillingHistory() : Promise.resolve([]),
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
  }, [activeNav, liveSupabase]);

  const handlePaystackOwnerCheckout = async (itemId: PaystackCatalogItemId) => {
    setBillingError(null);
    setBillingNotice(null);
    if (!liveSupabase) {
      navigate(`${ROUTES.pricing}?tab=owner`);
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
        err instanceof Error ? err.message : 'Unable to schedule subscription cancellation right now.'
      );
    } finally {
      setCancellingSub(false);
    }
  };

  const ownerOpps = currentUserId
    ? opportunities.filter((o) => o.ownerId === currentUserId)
    : opportunities.filter(
        (o) =>
          o.ownerName.includes('Sarah') ||
          o.ownerName.includes('SunGrid') ||
          o.ownerName.includes('GreenGrowth') ||
          o.ownerName.includes(user.organization)
      );

  const underReviewCount = ownerOpps.filter((o) => o.verification === 'Pending Review').length;
  const pendingInterestCount = interestRequests.filter((r) => r.status === 'Pending').length;
  const unreadNotificationsCount = notifications.filter((n) => !n.isRead).length;
  const maxPublishedLimit = entitlements?.limits.maxPublishedOpportunities ?? 0;

  const navItems: SidebarNavItem[] = [
    { id: 'overview', label: 'Overview', icon: 'dashboard' },
    { id: 'profile', label: 'My Profile', icon: 'person' },
    { id: 'opportunities', label: 'My Opportunities', icon: 'business_center' },
    { id: 'submit', label: 'Submit Opportunity', icon: 'add_circle' },
    { id: 'ai-analysis', label: 'Opportunity Review', icon: 'fact_check' },
    { id: 'interest', label: 'Investor Interest', icon: 'star', badge: pendingInterestCount },
    { id: 'notifications', label: 'Notifications', icon: 'notifications', badge: unreadNotificationsCount },
    { id: 'connections', label: 'Connections', icon: 'handshake' },
    { id: 'messages', label: 'Messages', icon: 'chat' },
    { id: 'progress', label: 'Progress Tracking', icon: 'trending_up' },
    { id: 'billing', label: 'Billing & Plan', icon: 'payments' },
    { id: 'settings', label: 'Settings', icon: 'settings' },
  ];

  const handleSelectNav = (id: string) => {
    if (id === 'ai-analysis') {
      const oppId = ownerOpps[0]?.id || opportunities[0]?.id || '';
      navigate(`${ROUTES.aiAnalysis}?opportunity=${oppId}`);
      return;
    }
    if (id === 'messages' || id === 'connections') {
      navigate(ROUTES.messages);
      return;
    }
    setActiveNav(id);
  };

  const handleCreateOpportunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    const trimmedTitle = formTitle.trim();
    const trimmedShort = formShort.trim();
    const trimmedFull = formFull.trim() || trimmedShort;

    if (trimmedTitle.length < 3) {
      setSubmitError('Opportunity title must be at least 3 characters long.');
      return;
    }
    if (trimmedShort.length < 10) {
      setSubmitError('One-line summary must be at least 10 characters long.');
      return;
    }

    const newOpp: Opportunity = {
      id: `opp-${Date.now()}`,
      ownerId: currentUserId ?? undefined,
      title: trimmedTitle,
      category: formCategory,
      sector: formSector,
      location: formLocation.trim() || 'Global',
      stage: formStage.trim() || 'Early Stage',
      verification: 'Pending Review',
      isSampleData: false,
      shortDescription: trimmedShort,
      fullDescription: trimmedFull,
      background: trimmedFull,
      goalsAndRequirements: `Capital target / mandate: ${formTarget}. Seeking aligned investment partners.`,
      image:
        formSector === 'Agriculture'
          ? IMAGES.agritechGreenhouse
          : formSector === 'Healthcare'
          ? IMAGES.healthtechPlatform
          : IMAGES.solarEnergy,
      imageAlt: `${trimmedTitle} project cover`,
      ownerName: `${user.name} · ${user.organization}`,
      ownerLocation: user.location,
      ownerAvatar: user.avatarUrl || IMAGES.ownerPortrait,
      ownerBio: 'Opportunity Owner profile on OpportunityScout.',
      ownerPrivacyMode: 'protected',
      fundingTarget: formTarget.trim() || 'Undisclosed',
      metrics: [
        { label: 'Target Raise', value: formTarget.trim().split(' ')[0] || 'TBD' },
        { label: 'Stage', value: formStage.trim() || 'Early Stage' },
      ],
      milestones: [
        { title: 'Initial Submission & Review Queued', status: 'In Progress', date: 'Today' },
      ],
      documents: liveSupabase
        ? []
        : [
            {
              id: `doc-${Date.now()}`,
              title: `${trimmedTitle} Executive Summary`,
              type: 'PDF',
              size: '1.2 MB',
              updatedAt: 'Today',
              summary: trimmedShort,
              accessLevel: 'Public Preview',
            },
          ],
      aiAnalysis: {
        summary: `Newly submitted ${formSector} venture in ${formLocation} queued for due-diligence evaluation.`,
        suggestedCategory: formSector,
        missingInformation: ['Audited historical revenue statements', 'Customer acquisition unit economics'],
        reviewQuestions: ['What is the primary capital allocation for the next 18 months?', 'Who are the pilot enterprise partners?'],
        analysisDate: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      },
      createdAt: new Date().toISOString().slice(0, 10),
    };

    setIsSubmitting(true);
    try {
      await onAddOpportunity(newOpp, { coverFile, documentFile });
      setFormTitle('');
      setFormShort('');
      setFormFull('');
      setCoverFile(null);
      setDocumentFile(null);
      setSubmitBanner(true);
      window.setTimeout(() => {
        setSubmitBanner(false);
        setActiveNav('opportunities');
      }, 1200);
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Unable to save opportunity. Please check your details and try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const firstName = user.name.split(' ')[0];

  return (
    <DashboardSidebar
      roleLabel="Owner Navigation"
      role="owner"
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
                Here&apos;s your opportunity overview
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveNav('submit')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container transition-colors font-body text-label-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add_circle</span>
              <span>Submit New Opportunity</span>
            </button>
          </header>

          {/* 4 KPI Cards */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-5 flex flex-col gap-1 h-full">
              <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {ownerOpps.length}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">Total Opportunities</p>
            </article>
            <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-5 flex flex-col gap-1 h-full">
              <p className="font-headline text-headline-lg text-light-primary dark:text-dark-primary tabular-nums">
                {underReviewCount}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">Under Review</p>
            </article>
            <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-5 flex flex-col gap-1 h-full">
              <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {liveSupabase ? interestRequests.length : interestRequests.length + 2}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">Investor Interest</p>
            </article>
            <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-5 flex flex-col gap-1 h-full">
              <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {connectionsCount}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">Connections</p>
            </article>
          </section>

          {/* Recent Activity + Portrait */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <section className="lg:col-span-7 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-6 flex flex-col gap-4">
              <h2 className="font-body text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Recent Activity
              </h2>
              <div className="flex flex-col divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {ownerOpps.length === 0 && interestRequests.length === 0 ? (
                  <p className="py-4 font-body text-body-md text-light-on-surface-variant">
                    Submit your first opportunity to start receiving structured evaluations and verified investor interest.
                  </p>
                ) : (
                  <>
                    {interestRequests[0] && (
                      <div className="py-3.5 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-light-secondary-container text-light-on-secondary-container flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">person_add</span>
                          </div>
                          <span className="font-body text-body-md">
                            Investor interest on {interestRequests[0].opportunityTitle}
                          </span>
                        </div>
                        <span className="font-mono text-mono-md text-light-on-surface-variant tabular-nums">
                          {interestRequests[0].createdAt}
                        </span>
                      </div>
                    )}
                    {ownerOpps[0] && (
                      <div className="py-3.5 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-light-surface-container text-light-primary flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">fact_check</span>
                          </div>
                          <span className="font-body text-body-md">
                            {ownerOpps[0].title} ({ownerOpps[0].verification})
                          </span>
                        </div>
                        <span className="font-mono text-mono-md text-light-on-surface-variant tabular-nums">
                          {ownerOpps[0].createdAt}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>

            <div className="lg:col-span-5 rounded-md overflow-hidden border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container">
              <SafeImage
                src={IMAGES.ownerPortrait}
                alt="Opportunity owner reviewing portfolio"
                fallbackTitle={user.name}
                className="w-full h-64 object-cover"
              />
            </div>
          </div>
        </>
      )}

      {activeNav === 'opportunities' && (
        <section className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="font-headline text-headline-lg">My Opportunities</h1>
            <button
              type="button"
              onClick={() => setActiveNav('submit')}
              className="px-4 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
            >
              + Submit Opportunity
            </button>
          </div>
          {ownerOpps.length === 0 ? (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 text-center flex flex-col items-center gap-3">
              <p className="font-body text-title-md">No opportunities submitted yet</p>
              <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
                Create your first listing to submit it for verification and make it discoverable to aligned investors.
              </p>
              <button
                type="button"
                onClick={() => setActiveNav('submit')}
                className="px-5 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
              >
                Submit Your First Opportunity
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {ownerOpps.map((opp) => (
                <article
                  key={opp.id}
                  className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <SafeImage src={opp.image} alt={opp.imageAlt} className="w-full h-44 object-cover" />
                    <div className="p-5 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-body text-title-lg">{opp.title}</h2>
                        <span
                          className={`text-label-md font-semibold ${
                            opp.verification === 'Verified' ? 'text-success' : 'text-warning'
                          }`}
                        >
                          {opp.verification}
                        </span>
                      </div>
                      <p className="text-body-sm text-light-on-surface-variant">
                        {opp.sector} · {opp.location} · {opp.fundingTarget}
                      </p>
                      <p className="text-body-md text-light-on-surface-variant">{opp.shortDescription}</p>
                    </div>
                  </div>
                  <div className="px-5 pb-5 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => navigate(ROUTES.opportunityDetails(opp.id))}
                      className="flex-1 py-2 px-3 rounded border border-light-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low text-label-lg cursor-pointer"
                    >
                      View Listing
                    </button>
                    {onUpdateOpportunity && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOpp(opp);
                          setEditTitle(opp.title);
                          setEditShort(opp.shortDescription);
                          setEditFull(opp.fullDescription);
                          setEditFunding(opp.fundingTarget);
                        }}
                        className="py-2 px-3 rounded border border-light-outline-variant text-label-lg cursor-pointer"
                      >
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate(`${ROUTES.aiAnalysis}?opportunity=${opp.id}`)}
                      className="flex-1 py-2 px-3 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
                    >
                      Evaluation
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
          {editingOpp && onUpdateOpportunity && (
            <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="max-w-lg w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-6 shadow-lg flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-headline text-headline-sm">Edit Opportunity</h2>
                  <button
                    type="button"
                    aria-label="Close edit modal"
                    onClick={() => setEditingOpp(null)}
                    className="w-8 h-8 rounded-full hover:bg-light-surface-container-low flex items-center justify-center cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[20px]">close</span>
                  </button>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onUpdateOpportunity(editingOpp.id, {
                      title: editTitle.trim() || editingOpp.title,
                      shortDescription: editShort.trim() || editingOpp.shortDescription,
                      fullDescription: editFull.trim() || editingOpp.fullDescription,
                      fundingTarget: editFunding.trim() || editingOpp.fundingTarget,
                    });
                    setEditingOpp(null);
                  }}
                  className="flex flex-col gap-3.5"
                >
                  <label className="flex flex-col gap-1">
                    <span className="text-label-md">Opportunity Title</span>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="px-3.5 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-label-md">Capital Target / Mandate</span>
                    <input
                      type="text"
                      value={editFunding}
                      onChange={(e) => setEditFunding(e.target.value)}
                      className="px-3.5 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-label-md">One-Line Summary</span>
                    <input
                      type="text"
                      required
                      minLength={10}
                      value={editShort}
                      onChange={(e) => setEditShort(e.target.value)}
                      className="px-3.5 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-label-md">Detailed Overview</span>
                    <textarea
                      rows={4}
                      value={editFull}
                      onChange={(e) => setEditFull(e.target.value)}
                      className="px-3.5 py-2 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant text-body-md"
                    />
                  </label>
                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingOpp(null)}
                      className="px-4 py-2 rounded border border-light-outline-variant text-label-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </section>
      )}

      {activeNav === 'submit' && (
        <section className="max-w-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-8 flex flex-col gap-6">
          <div>
            <h1 className="font-headline text-headline-md">Submit New Opportunity</h1>
            <p className="text-body-md text-light-on-surface-variant">
              Present your business, concept, or executive mandate to investors on OpportunityScout.
            </p>
          </div>
          {liveSupabase && (
            <div className="rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-body-sm">
              <div>
                <p className="font-semibold text-light-on-surface dark:text-dark-on-surface">
                  Publishing Quota ({entitlements?.planLabel ?? user.plan}):{' '}
                  <span className="font-mono tabular-nums">
                    {ownerOpps.length} / {maxPublishedLimit} active listings
                  </span>
                </p>
                <p className="text-light-on-surface-variant">
                  {maxPublishedLimit === 0
                    ? 'An active Owner Starter (1 listing), Growth (5 listings), or Enterprise (20 listings) subscription is required to publish.'
                    : ownerOpps.length >= maxPublishedLimit
                    ? 'You have reached your current plan publishing cap. Upgrade in Billing & Plan to add more active listings.'
                    : 'Enforced automatically on our server based on your active Opportunity Owner subscription.'}
                </p>
              </div>
              {(maxPublishedLimit === 0 || ownerOpps.length >= maxPublishedLimit) && (
                <button
                  type="button"
                  onClick={() => setActiveNav('billing')}
                  className="px-3.5 py-2 rounded bg-light-primary text-light-on-primary text-label-md shrink-0 cursor-pointer"
                >
                  Open Billing &amp; Plan
                </button>
              )}
            </div>
          )}
          {submitBanner && (
            <div role="status" className="bg-success-container border border-success text-on-success-container p-4 rounded-md">
              Opportunity submitted for verification and added to your portfolio.
            </div>
          )}
          {submitError && (
            <div role="alert" className="bg-light-error-container border border-light-error/40 text-light-on-error-container p-4 rounded-md text-body-sm flex flex-col gap-1.5">
              <span>{submitError}</span>
              {(submitError.toLowerCase().includes('subscription') ||
                submitError.toLowerCase().includes('plan')) && (
                <button
                  type="button"
                  onClick={() => setActiveNav('billing')}
                  className="font-semibold underline text-left cursor-pointer"
                >
                  View Opportunity Owner Plans →
                </button>
              )}
            </div>
          )}
          <form onSubmit={handleCreateOpportunity} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1">
              <span className="text-label-md">Opportunity Title</span>
              <input
                type="text"
                required
                minLength={3}
                disabled={isSubmitting}
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g., Lagos Cold-Chain Solar Logistics"
                className="px-3.5 py-2.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1">
                <span className="text-label-md">Category</span>
                <select
                  disabled={isSubmitting}
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value as OpportunityCategory)}
                  className="px-3 py-2.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                >
                  <option value="Business">Business</option>
                  <option value="Ideas">Ideas</option>
                  <option value="Talent">Talent</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-label-md">Sector</span>
                <select
                  disabled={isSubmitting}
                  value={formSector}
                  onChange={(e) => setFormSector(e.target.value)}
                  className="px-3 py-2.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                >
                  <option value="Clean Energy">Clean Energy</option>
                  <option value="Agriculture">Agriculture</option>
                  <option value="Healthcare">Healthcare</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-label-md">Location</span>
                <input
                  type="text"
                  disabled={isSubmitting}
                  value={formLocation}
                  onChange={(e) => setFormLocation(e.target.value)}
                  className="px-3 py-2.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1">
                <span className="text-label-md">Stage</span>
                <input
                  type="text"
                  disabled={isSubmitting}
                  value={formStage}
                  onChange={(e) => setFormStage(e.target.value)}
                  className="px-3.5 py-2.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-label-md">Capital Target / Mandate</span>
                <input
                  type="text"
                  disabled={isSubmitting}
                  value={formTarget}
                  onChange={(e) => setFormTarget(e.target.value)}
                  className="px-3.5 py-2.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-label-md">One-Line Summary (minimum 10 characters)</span>
              <input
                type="text"
                required
                minLength={10}
                disabled={isSubmitting}
                value={formShort}
                onChange={(e) => setFormShort(e.target.value)}
                placeholder="Concise pitch summary..."
                className="px-3.5 py-2.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-label-md">Detailed Overview</span>
              <textarea
                rows={4}
                disabled={isSubmitting}
                value={formFull}
                onChange={(e) => setFormFull(e.target.value)}
                placeholder="Describe traction, unit economics, and regional impact..."
                className="px-3.5 py-2.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
              />
            </label>
            {liveSupabase && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <label className="flex flex-col gap-1">
                  <span className="text-label-md">Cover Image (optional, JPEG/PNG/WebP)</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={isSubmitting}
                    onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
                    className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-label-md">Private Pitch Deck (optional, PDF/Office/Image, max 25 MB)</span>
                  <input
                    type="file"
                    accept={OPPORTUNITY_DOCUMENT_ACCEPT_ATTRIBUTE}
                    disabled={isSubmitting}
                    onChange={(e) => setDocumentFile(e.target.files?.[0] ?? null)}
                    className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm"
                  />
                </label>
              </div>
            )}
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setActiveNav('overview')}
                className="px-4 py-2.5 rounded border border-light-outline-variant text-label-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-6 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer disabled:opacity-60"
              >
                {isSubmitting ? 'Submitting...' : 'Submit for Review'}
              </button>
            </div>
          </form>
        </section>
      )}

      {activeNav === 'interest' && (
        <section className="flex flex-col gap-5">
          <h1 className="font-headline text-headline-lg">Investor Interest Requests</h1>
          {interestRequests.length === 0 ? (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 text-center text-body-md text-light-on-surface-variant">
              No investor interest requests yet. Approved requests open private investor-owner connections.
            </div>
          ) : (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md divide-y divide-light-outline-variant">
              {interestRequests.map((req) => (
                <div key={req.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="max-w-xl flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-body text-title-md">{req.investorName}</span>
                      <span className="text-body-sm text-light-on-surface-variant">· {req.investorOrg}</span>
                      <span className="font-mono text-body-sm text-light-primary tabular-nums">{req.ticketSize}</span>
                    </div>
                    <p className="text-body-sm text-light-on-surface-variant">
                      Interested in <strong>{req.opportunityTitle}</strong> · {req.createdAt}
                    </p>
                    <p className="text-body-md mt-1">{req.message}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {req.status === 'Pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onUpdateInterestStatus(req.id, 'Accepted')}
                          className="px-4 py-2 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
                        >
                          Accept &amp; Connect
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateInterestStatus(req.id, 'Declined')}
                          className="px-4 py-2 rounded border border-light-outline-variant text-label-lg cursor-pointer"
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <span
                        className={`font-semibold text-label-lg ${
                          req.status === 'Accepted' ? 'text-success' : 'text-light-outline'
                        }`}
                      >
                        {req.status}
                      </span>
                    )}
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
                Alerts about new investor interest requests, verification updates, and subscription confirmations will appear here.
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

      {activeNav === 'progress' && (
        <section className="flex flex-col gap-5">
          <h1 className="font-headline text-headline-lg">Progress Tracking</h1>
          {ownerOpps.length === 0 ? (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 text-center text-body-md text-light-on-surface-variant">
              Milestones will appear here once you submit an opportunity.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {ownerOpps.map((opp) => (
                <div
                  key={opp.id}
                  className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col gap-3"
                >
                  <h2 className="font-body text-title-lg">{opp.title}</h2>
                  <div className="divide-y divide-light-outline-variant">
                    {opp.milestones.map((m) => (
                      <div key={m.title} className="py-2.5 flex items-center justify-between gap-4">
                        <span className="text-body-md">{m.title}</span>
                        <span className="font-mono text-body-sm text-light-on-surface-variant tabular-nums">
                          {m.status} · {m.date}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeNav === 'billing' && (
        <section className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
                Owner Billing &amp; Plan (Paystack NGN)
              </h1>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Manage your Opportunity Owner publishing tier, active listing quota, and verified Paystack receipts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`${ROUTES.pricing}?tab=owner`)}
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

          {/* Active Owner Plan & Publishing Quota */}
          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-label-md text-light-on-surface-variant uppercase tracking-wide">
                  Current Opportunity Owner Plan
                </p>
                <p className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mt-1">
                  {entitlements?.planLabel ?? subscription?.planLabel ?? user.plan}
                </p>
                <p className="text-body-sm text-light-on-surface-variant mt-1">
                  {subscription?.isActive && subscription.currentPeriodEnd
                    ? subscription.cancelAtPeriodEnd
                      ? `Cancellation scheduled · Publishing access remains active until ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}. No automatic renewal will occur.`
                      : `Active 30-day period via Paystack · Ends on ${new Date(subscription.currentPeriodEnd).toLocaleDateString()} (manual renewal — no automatic card debit).`
                    : subscription?.isExpired
                    ? 'Your previous Owner subscription has expired. Existing records remain safely stored, and renewing restores publishing capacity.'
                    : 'Choose Owner Starter (₦15,000/mo), Owner Growth (₦35,000/mo), or Owner Enterprise (₦75,000/mo) via Paystack (NGN) to publish opportunities.'}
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
                      : 'Active Owner Plan'
                    : subscription?.isExpired
                    ? 'Subscription Expired'
                    : 'No Active Plan'}
                </span>
                {liveSupabase &&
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-light-outline-variant text-body-sm">
              <div className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-3.5">
                <p className="text-light-on-surface-variant">Active Published Opportunities</p>
                <p className="font-mono text-title-md text-light-on-surface dark:text-dark-on-surface tabular-nums mt-0.5">
                  {ownerOpps.length} / {maxPublishedLimit}
                </p>
              </div>
              <div className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-3.5">
                <p className="text-light-on-surface-variant">Protected Pitch-Deck Hosting</p>
                <p className="font-semibold text-title-sm text-light-on-surface dark:text-dark-on-surface mt-0.5">
                  {entitlements?.limits.canUploadDocuments ? 'Enabled' : 'Included with Active Plan'}
                </p>
              </div>
              <div className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-3.5">
                <p className="text-light-on-surface-variant">Billing Cycle</p>
                <p className="font-semibold text-title-sm text-light-on-surface dark:text-dark-on-surface mt-0.5">
                  30 Days (NGN · Manual Renewal)
                </p>
              </div>
            </div>
          </div>

          {/* Transparent Owner Subscription Plans */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {OWNER_PLANS.map((plan) => {
              const catalogItem = paystackCatalog.find((i) => i.id === plan.catalogItemId);
              const priceLabel = formatPaystackAmount(
                catalogItem?.amountMinor ?? plan.priceMinor,
                catalogItem?.currency ?? 'NGN'
              );
              return (
                <article
                  key={plan.id}
                  className={`bg-light-surface-container-lowest dark:bg-dark-surface-container rounded-md p-6 flex flex-col justify-between gap-5 h-full ${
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
                        / month (NGN)
                      </span>
                    </p>
                    <p className="font-mono text-body-sm text-light-primary dark:text-dark-primary">
                      {plan.usageLimitSummary}
                    </p>
                    <p className="text-body-sm text-light-on-surface-variant">{plan.audience}</p>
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
                      onClick={() => void handlePaystackOwnerCheckout(plan.catalogItemId!)}
                      className="w-full py-2.5 px-4 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-body text-label-lg cursor-pointer disabled:opacity-60"
                    >
                      {checkoutItemId === plan.catalogItemId
                        ? 'Redirecting to Paystack...'
                        : `Pay ${priceLabel} with Paystack (NGN)`}
                    </button>
                    <p className="text-label-sm text-light-on-surface-variant text-center">
                      30-day platform access · No auto-debit
                    </p>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Owner Payment History */}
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
                No Paystack transactions recorded yet. Completed Owner subscription payments appear here with their verified reference numbers.
              </div>
            ) : (
              <div className="divide-y divide-light-outline-variant">
                {billingHistory.map((rec) => (
                  <div key={rec.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                        {rec.itemLabel ?? 'Opportunity Owner Subscription'}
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
          title={activeNav === 'profile' ? 'My Owner Profile' : 'Workspace Settings'}
          user={user}
          fallbackAvatar={IMAGES.ownerPortrait}
          subtitleExtra={`Plan: ${entitlements?.planLabel ?? user.plan}`}
          darkMode={darkMode}
          onToggleDarkMode={onToggleDarkMode}
          onUpdateProfile={onUpdateProfile}
          onUploadAvatar={onUploadAvatar}
        />
      )}
    </DashboardSidebar>
  );
};
