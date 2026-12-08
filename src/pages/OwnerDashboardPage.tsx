import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IMAGES } from '../data/seed';
import { AccountRole, InterestRequest, Opportunity, OpportunityCategory, UserProfile } from '../types';
import { ROUTES } from '../lib/constants';
import { DashboardSidebar, SidebarNavItem } from '../components/DashboardSidebar';
import { SafeImage } from '../components/SafeImage';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import { OPPORTUNITY_DOCUMENT_ACCEPT_ATTRIBUTE } from '../services/supabaseData';

interface OwnerDashboardPageProps {
  user: UserProfile;
  currentUserId?: string | null;
  opportunities: Opportunity[];
  interestRequests: InterestRequest[];
  connectionsCount: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAddOpportunity: (
    opp: Opportunity,
    files?: { coverFile?: File | null; documentFile?: File | null }
  ) => Promise<void> | void;
  onUpdateInterestStatus: (id: string, status: 'Accepted' | 'Declined') => void;
  onSwitchRole: (role: AccountRole) => void;
  onLogout: () => void;
}

export const OwnerDashboardPage: React.FC<OwnerDashboardPageProps> = ({
  user,
  currentUserId,
  opportunities,
  interestRequests,
  connectionsCount,
  darkMode,
  onToggleDarkMode,
  onAddOpportunity,
  onUpdateInterestStatus,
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

  const navItems: SidebarNavItem[] = [
    { id: 'overview', label: 'Overview', icon: 'dashboard' },
    { id: 'profile', label: 'My Profile', icon: 'person' },
    { id: 'opportunities', label: 'My Opportunities', icon: 'business_center' },
    { id: 'submit', label: 'Submit Opportunity', icon: 'add_circle' },
    { id: 'ai-analysis', label: 'AI Analysis', icon: 'psychology' },
    { id: 'interest', label: 'Investor Interest', icon: 'star', badge: pendingInterestCount },
    { id: 'connections', label: 'Connections', icon: 'handshake' },
    { id: 'messages', label: 'Messages', icon: 'chat' },
    { id: 'progress', label: 'Progress Tracking', icon: 'trending_up' },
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
      ownerAvatar: IMAGES.ownerPortrait,
      ownerBio: 'Opportunity Owner profile on OpportunityScout AI.',
      ownerPrivacyMode: 'protected',
      fundingTarget: formTarget.trim() || 'Undisclosed',
      metrics: [
        { label: 'Target Raise', value: formTarget.trim().split(' ')[0] || 'TBD' },
        { label: 'Stage', value: formStage.trim() || 'Early Stage' },
      ],
      milestones: [
        { title: 'Initial Submission & AI Review Queued', status: 'In Progress', date: 'Today' },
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
        summary: `Newly submitted ${formSector} venture in ${formLocation} queued for AI due diligence evaluation.`,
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
                    Submit your first opportunity to start receiving AI evaluations and verified investor interest.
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
                  <div className="px-5 pb-5 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate(ROUTES.opportunityDetails(opp.id))}
                      className="flex-1 py-2 px-4 rounded border border-light-outline-variant bg-light-surface-container-low text-label-lg cursor-pointer"
                    >
                      View Listing
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`${ROUTES.aiAnalysis}?opportunity=${opp.id}`)}
                      className="flex-1 py-2 px-4 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
                    >
                      AI Analysis
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {activeNav === 'submit' && (
        <section className="max-w-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-8 flex flex-col gap-6">
          <div>
            <h1 className="font-headline text-headline-md">Submit New Opportunity</h1>
            <p className="text-body-md text-light-on-surface-variant">
              Present your business, concept, or executive mandate to verified emerging-market investors.
            </p>
          </div>
          {submitBanner && (
            <div role="status" className="bg-success-container border border-success text-on-success-container p-4 rounded-md">
              Opportunity submitted for verification and added to your portfolio.
            </div>
          )}
          {submitError && (
            <div role="alert" className="bg-light-error-container border border-light-error/40 text-light-on-error-container p-4 rounded-md text-body-sm">
              {submitError}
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

      {(activeNav === 'profile' || activeNav === 'settings') && (
        <section className="max-w-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 flex flex-col gap-5">
          <h1 className="font-headline text-headline-md">
            {activeNav === 'profile' ? 'My Owner Profile' : 'Workspace Settings'}
          </h1>
          <div className="flex items-center gap-4">
            <SafeImage src={IMAGES.ownerPortrait} alt={user.name} className="w-16 h-16 rounded-full object-cover border border-light-outline-variant" />
            <div>
              <p className="text-title-lg">{user.name}</p>
              <p className="text-body-sm text-light-on-surface-variant">{user.organization} · {user.location}</p>
              <p className="text-body-sm text-light-on-surface-variant">{user.email}</p>
            </div>
          </div>
          <div className="pt-4 border-t border-light-outline-variant flex items-center justify-between">
            <span className="text-body-md">Appearance Theme</span>
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-low text-label-lg cursor-pointer"
            >
              {darkMode ? 'Light Ivory Mode' : 'Dark Espresso Mode'}
            </button>
          </div>
        </section>
      )}
    </DashboardSidebar>
  );
};
