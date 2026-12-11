import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  HelpCircle,
  Info,
  Loader2,
  Lock,
  MapPin,
  X,
} from 'lucide-react';
import { AccountRole, Opportunity, OpportunityDocument } from '../types';
import { ROUTES } from '../lib/constants';
import { PAYMENT_VS_INVESTMENT_DISCLAIMER, PREMIUM_REPORT_DEFINITION } from '../lib/plans';
import { expressInterestSchema } from '../lib/validation';
import { BrandLogo } from '../components/BrandLogo';
import { Button } from '../components/ui/button';
import { Textarea } from '../components/ui/input';
import { SafeImage } from '../components/SafeImage';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import { getAuthorizedDocumentDownloadUrl, isUuid } from '../services/supabaseData';
import {
  fetchUnlockedPremiumReport,
  initializePaystackCheckout,
  type UnlockedPremiumReport,
  type UserEntitlements,
} from '../services/payments';

interface OpportunityDetailsPageProps {
  opportunities: Opportunity[];
  savedIds: string[];
  isAuthenticated?: boolean;
  currentRole?: AccountRole | null;
  entitlements?: UserEntitlements | null;
  onToggleSave: (id: string) => void;
  onExpressInterest: (oppId: string, ticketSize: string, message: string) => Promise<void> | void;
}

export const OpportunityDetailsPage: React.FC<OpportunityDetailsPageProps> = ({
  opportunities,
  savedIds,
  isAuthenticated = false,
  currentRole = null,
  entitlements = null,
  onToggleSave,
  onExpressInterest,
}) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const opportunity = opportunities.find((o) => o.id === id);

  const requestedTab = searchParams.get('tab');
  const initialTab: 'Overview' | 'Documents' | 'Evaluation' =
    requestedTab === 'Documents' || requestedTab === 'Evaluation' ? requestedTab : 'Overview';

  const [activeTab, setActiveTab] = useState<'Overview' | 'Documents' | 'Evaluation'>(initialTab);
  const [showInterestModal, setShowInterestModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<OpportunityDocument | null>(null);
  const [docDownloadLoading, setDocDownloadLoading] = useState(false);
  const [docDownloadError, setDocDownloadError] = useState<string | null>(null);
  const [reportPayLoading, setReportPayLoading] = useState(false);
  const [reportPayError, setReportPayError] = useState<string | null>(null);
  const [ticketSize, setTicketSize] = useState('$100,000 – $250,000');
  const [interestMessage, setInterestMessage] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [interestSubmitted, setInterestSubmitted] = useState(false);
  const [interestSubmitting, setInterestSubmitting] = useState(false);
  const [unlockedReportData, setUnlockedReportData] = useState<UnlockedPremiumReport | null>(null);
  const liveSupabase = isLiveSupabaseEnabled();

  useEffect(() => {
    if (requestedTab === 'Documents' || requestedTab === 'Evaluation' || requestedTab === 'Overview') {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);

  const isReportUnlockedByEntitlement = Boolean(
    opportunity && entitlements?.unlockedReportOpportunityIds.includes(opportunity.id)
  );

  useEffect(() => {
    if (
      !opportunity ||
      !liveSupabase ||
      !isAuthenticated ||
      !isUuid(opportunity.id) ||
      (!isReportUnlockedByEntitlement && currentRole !== 'admin')
    ) {
      setUnlockedReportData(null);
      return;
    }

    let active = true;
    void fetchUnlockedPremiumReport(opportunity.id)
      .then((report) => {
        if (active) setUnlockedReportData(report);
      })
      .catch(() => {
        if (active) setUnlockedReportData(null);
      });

    return () => {
      active = false;
    };
  }, [opportunity?.id, liveSupabase, isAuthenticated, isReportUnlockedByEntitlement, currentRole]);

  const handleUnlockPremiumReport = async () => {
    if (!opportunity || reportPayLoading) return;
    setReportPayError(null);

    if (!liveSupabase) {
      navigate(ROUTES.pricing);
      return;
    }
    if (!isAuthenticated) {
      navigate(`${ROUTES.login}?redirect=${encodeURIComponent(ROUTES.opportunityDetails(opportunity.id))}`);
      return;
    }
    if (!isUuid(opportunity.id)) {
      setReportPayError('Premium due-diligence reports are available for live published opportunities.');
      return;
    }

    setReportPayLoading(true);
    try {
      const checkout = await initializePaystackCheckout({
        itemId: 'premium_report',
        opportunityId: opportunity.id,
      });
      window.location.assign(checkout.authorizationUrl);
    } catch (err: unknown) {
      setReportPayError(
        err instanceof Error ? err.message : 'Unable to start Paystack checkout for this report.'
      );
      setReportPayLoading(false);
    }
  };

  const handleAuthorizedDocumentDownload = async (doc: OpportunityDocument) => {
    if (!isUuid(doc.id) || docDownloadLoading) return;
    setDocDownloadLoading(true);
    setDocDownloadError(null);
    try {
      const { signedUrl, fileName } = await getAuthorizedDocumentDownloadUrl(doc.id);
      const anchor = document.createElement('a');
      anchor.href = signedUrl;
      anchor.download = fileName || doc.title;
      anchor.rel = 'noopener noreferrer';
      anchor.target = '_blank';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch (err: unknown) {
      setDocDownloadError(
        err instanceof Error
          ? err.message
          : 'You need an approved interest connection or owner access to download this document.'
      );
    } finally {
      setDocDownloadLoading(false);
    }
  };

  if (!opportunity) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-light-surface p-8 text-center gap-4">
        <BrandLogo variant="light" size="md" />
        <h1 className="font-headline text-headline-md text-charcoal">Opportunity Not Found</h1>
        <p className="font-body text-body-md text-light-on-surface-variant max-w-md">
          The opportunity profile you requested is unavailable or has been moved.
        </p>
        <Link to={ROUTES.discover}>
          <Button variant="primary">Return to Discover Opportunities</Button>
        </Link>
      </div>
    );
  }

  const isSaved = savedIds.includes(opportunity.id);
  const isReportUnlocked = isReportUnlockedByEntitlement || Boolean(unlockedReportData?.unlocked);
  const effectiveInvestmentThesis =
    unlockedReportData?.investmentThesis ??
    (!liveSupabase && isReportUnlocked ? opportunity.aiAnalysis.investmentThesis : undefined);
  const effectiveRiskConsiderations =
    unlockedReportData?.riskConsiderations ??
    (!liveSupabase && isReportUnlocked ? opportunity.aiAnalysis.riskConsiderations : undefined);
  const canPurchaseReport =
    !liveSupabase ||
    currentRole === 'admin' ||
    Boolean(entitlements?.limits.canPurchasePremiumReports);

  const handleSubmitInterest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (interestSubmitting) return;
    setFormError(null);
    const parsed = expressInterestSchema.safeParse({
      ticketSize,
      message: interestMessage,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Please check your input.');
      return;
    }
    setInterestSubmitting(true);
    try {
      await onExpressInterest(opportunity.id, parsed.data.ticketSize, parsed.data.message);
      setInterestSubmitted(true);
      setTimeout(() => {
        setShowInterestModal(false);
        setInterestSubmitted(false);
        setInterestMessage('');
      }, 1500);
    } catch (err: unknown) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Unable to submit your interest request right now.'
      );
    } finally {
      setInterestSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      {/* Contextual Top Header */}
      <header className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 md:px-8 py-4 flex items-center justify-between gap-6">
          <Link to={ROUTES.home}>
            <BrandLogo variant="light" size="md" />
          </Link>

          <div className="flex items-center gap-3 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => onToggleSave(opportunity.id)}
            >
              {isSaved ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
              <span>{isSaved ? 'Saved' : 'Save'}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => navigate(ROUTES.discover)}
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back to Discover</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 md:px-8 py-8 flex flex-col gap-8">
        {opportunity.isSampleData && (
          <div
            role="note"
            className="bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant rounded-md px-4 py-3 flex items-start gap-3"
          >
            <Info className="w-4 h-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Sample listing preview. Details below illustrate the OpportunityScout evaluation format and are not a live investment solicitation.
            </p>
          </div>
        )}

        {/* Cover Hero Banner */}
        <div className="rounded-lg overflow-hidden border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container shadow-xs">
          <SafeImage
            src={opportunity.image}
            alt={opportunity.imageAlt}
            fallbackTitle={opportunity.title}
            className="w-full h-64 md:h-80 object-cover"
          />
          <div className="p-6 flex flex-wrap items-center justify-between gap-6">
            <div className="flex flex-col gap-2">
              <h1 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface">
                {opportunity.title}
              </h1>
              <div className="flex flex-wrap items-center gap-2.5 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span className="font-semibold text-charcoal dark:text-dark-on-surface">
                  {opportunity.category}
                </span>
                <span aria-hidden="true">·</span>
                <span>{opportunity.sector}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-4 h-4 text-light-primary dark:text-dark-primary" aria-hidden="true" />
                  {opportunity.location}
                </span>
              </div>
            </div>
            <Button
              type="button"
              variant="primary"
              size="lg"
              onClick={() => setShowInterestModal(true)}
            >
              Express Interest
            </Button>
          </div>
        </div>

        {/* 2-Column Content & Owner Sidebar */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-6 flex flex-col gap-6">
            <div
              role="tablist"
              aria-label="Opportunity details sections"
              className="flex items-center gap-8 border-b border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto"
            >
              {(['Overview', 'Documents', 'Evaluation'] as const).map((tab) => {
                const isActive = activeTab === tab;
                return (
                  <button
                    key={tab}
                    role="tab"
                    type="button"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab)}
                    className={`pb-3 border-b-2 font-body text-label-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? 'border-light-primary dark:border-dark-primary text-charcoal dark:text-dark-on-surface'
                        : 'border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-charcoal'
                    }`}
                  >
                    {tab}
                  </button>
                );
              })}
            </div>

            {activeTab === 'Overview' && (
              <div className="flex flex-col gap-6">
                <section className="flex flex-col gap-2.5">
                  <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                    Opportunity Description
                  </h2>
                  <p className="font-body text-body-lg text-charcoal dark:text-dark-on-surface max-w-prose">
                    {opportunity.shortDescription}
                  </p>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
                    {opportunity.fullDescription}
                  </p>
                </section>

                <section className="pt-5 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                  <h3 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                    Business or Idea Background
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
                    {opportunity.background}
                  </p>
                </section>

                <section className="pt-5 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                  <h3 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                    Goals &amp; Investment Requirements
                  </h3>
                  <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
                    {opportunity.goalsAndRequirements}
                  </p>
                </section>

                <section className="pt-5 border-t border-light-outline-variant dark:border-dark-outline-variant">
                  <h3 className="font-body text-title-md text-charcoal dark:text-dark-on-surface mb-4">
                    Profile Summary
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {opportunity.metrics.map((metric) => (
                      <div
                        key={metric.label}
                        className="p-4 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant"
                      >
                        <p className="font-body text-title-md text-charcoal dark:text-dark-on-surface tabular-nums">
                          {metric.value}
                        </p>
                        <p className="font-body text-body-sm text-light-on-surface-variant mt-0.5">
                          {metric.label}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'Documents' && (
              <section className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                    Available Supporting Documents
                  </h2>
                  <span className="font-mono text-body-sm text-light-on-surface-variant tabular-nums">
                    {opportunity.documents.length} files
                  </span>
                </div>
                {opportunity.documents.length === 0 ? (
                  <div className="p-8 text-center rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low flex flex-col items-center gap-2">
                    <FileText className="w-6 h-6 text-light-on-surface-variant" aria-hidden="true" />
                    <p className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                      No Supporting Documents Uploaded Yet
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md">
                      Express interest to connect with the opportunity owner and request due-diligence files privately.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant border border-light-outline-variant dark:border-dark-outline-variant rounded-md">
                    {opportunity.documents.map((doc) => (
                      <div key={doc.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <FileText className="w-5 h-5 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
                          <div>
                            <p className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                              {doc.title}
                            </p>
                            <p className="font-body text-body-sm text-light-on-surface-variant">
                              {doc.type} · <span className="font-mono tabular-nums">{doc.size}</span> · {doc.accessLevel}
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setDocDownloadError(null);
                            setPreviewDoc(doc);
                          }}
                        >
                          {doc.accessLevel === 'Public Preview' ? 'Preview Summary' : 'Request Access'}
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {activeTab === 'Evaluation' && (
              <section className="flex flex-col gap-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                      Opportunity Evaluation Preview
                    </h2>
                    <p className="font-mono text-body-sm text-light-on-surface-variant tabular-nums">
                      Status: {opportunity.aiAnalysis.analysisDate}
                    </p>
                  </div>
                  <Link to={`${ROUTES.aiAnalysis}?opportunity=${opportunity.id}`}>
                    <Button type="button" variant="primary" size="sm">
                      Open Full Evaluation Workspace
                    </Button>
                  </Link>
                </div>

                <div className="p-5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant flex flex-col gap-4">
                  {isReportUnlocked && (
                    <div
                      role="status"
                      className="rounded-md bg-success-container border border-success text-on-success-container px-4 py-3 flex items-start gap-2.5 text-body-sm"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">
                          Premium Opportunity Report Unlocked (Permanent Access)
                        </p>
                        <p>
                          You have permanent access to this structured due-diligence packet—even if your monthly Investor subscription expires in the future.
                        </p>
                      </div>
                    </div>
                  )}

                  <div>
                    <h3 className="font-body text-label-lg text-charcoal dark:text-dark-on-surface mb-1">
                      Executive Summary
                    </h3>
                    <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {opportunity.aiAnalysis.summary}
                    </p>
                  </div>

                  {isReportUnlocked && effectiveInvestmentThesis && (
                    <div>
                      <h3 className="font-body text-label-lg text-charcoal dark:text-dark-on-surface mb-1">
                        Investment Thesis &amp; Alignment
                      </h3>
                      <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {effectiveInvestmentThesis}
                      </p>
                    </div>
                  )}

                  {isReportUnlocked &&
                    effectiveRiskConsiderations &&
                    effectiveRiskConsiderations.length > 0 && (
                      <div>
                        <h3 className="font-body text-label-lg text-charcoal dark:text-dark-on-surface mb-1">
                          Key Risk Considerations
                        </h3>
                        <ul className="list-disc list-inside text-body-md text-light-on-surface-variant space-y-1">
                          {effectiveRiskConsiderations.map((risk) => (
                            <li key={risk}>{risk}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  <div>
                    <h3 className="font-body text-label-lg text-charcoal dark:text-dark-on-surface mb-1">
                      Missing Information Flagged
                    </h3>
                    <ul className="list-disc list-inside text-body-md text-light-on-surface-variant space-y-1">
                      {opportunity.aiAnalysis.missingInformation.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="font-body text-label-lg text-charcoal dark:text-dark-on-surface mb-1">
                      Suggested Review Questions
                    </h3>
                    <ul className="flex flex-col gap-2 text-body-md text-light-on-surface-variant">
                      {opportunity.aiAnalysis.reviewQuestions.map((q) => (
                        <li key={q} className="flex items-start gap-2">
                          <HelpCircle className="w-4 h-4 text-light-primary shrink-0 mt-1" aria-hidden="true" />
                          <span>{q}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>
            )}
          </div>

          <aside className="lg:col-span-4 flex flex-col gap-6">
            {/* Opportunity Owner Card (Respecting Privacy Settings) */}
            <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-6 flex flex-col gap-4">
              <h2 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                Opportunity Owner
              </h2>
              <div className="flex items-center gap-3">
                <SafeImage
                  src={opportunity.ownerAvatar}
                  alt={opportunity.ownerName}
                  fallbackTitle={opportunity.ownerName}
                  className="w-12 h-12 rounded-full object-cover border border-light-outline-variant shrink-0"
                />
                <div className="min-w-0">
                  <p className="font-body text-title-md text-charcoal dark:text-dark-on-surface truncate">
                    {opportunity.ownerName}
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    {opportunity.ownerLocation}
                  </p>
                </div>
              </div>
              {opportunity.ownerPrivacyMode === 'protected' && (
                <p className="font-body text-body-sm text-light-on-surface-variant bg-light-surface-container-low border border-light-outline-variant rounded p-3 flex items-start gap-2">
                  <Lock className="w-4 h-4 text-light-primary shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Direct founder contact details are protected until an interest request is approved.</span>
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setShowProfileModal(true)}
              >
                View Owner Summary
              </Button>
            </section>

            {/* Key Information Card */}
            <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-6 flex flex-col gap-4">
              <h2 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                Key Information
              </h2>
              <dl className="flex flex-col gap-3 text-body-md">
                <div className="flex items-center justify-between border-b border-light-outline-variant pb-2">
                  <dt className="text-light-on-surface-variant">Stage</dt>
                  <dd className="font-semibold text-charcoal dark:text-dark-on-surface">{opportunity.stage}</dd>
                </div>
                <div className="flex items-center justify-between border-b border-light-outline-variant pb-2">
                  <dt className="text-light-on-surface-variant">Category</dt>
                  <dd className="font-semibold text-charcoal dark:text-dark-on-surface">
                    {opportunity.category} · {opportunity.sector}
                  </dd>
                </div>
                <div className="flex items-center justify-between border-b border-light-outline-variant pb-2">
                  <dt className="text-light-on-surface-variant">Requirement</dt>
                  <dd className="font-semibold text-charcoal dark:text-dark-on-surface">
                    {opportunity.fundingTarget}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-light-on-surface-variant">Listing Status</dt>
                  <dd className="font-semibold text-light-primary dark:text-dark-primary">
                    {opportunity.isSampleData ? 'Sample Preview' : opportunity.verification}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Premium Opportunity Report (Paystack NGN — Separate One-Time Add-On) */}
            {!opportunity.isSampleData && (
              <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-6 flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-body text-title-md text-charcoal dark:text-dark-on-surface">
                      {PREMIUM_REPORT_DEFINITION.name}
                    </h2>
                    <p className="font-body text-label-sm text-light-on-surface-variant">
                      One-time per opportunity · Separate from monthly plans
                    </p>
                  </div>
                  <span className="font-mono text-title-md font-semibold text-light-primary dark:text-dark-primary tabular-nums shrink-0">
                    {PREMIUM_REPORT_DEFINITION.priceDisplay}
                  </span>
                </div>

                {isReportUnlocked ? (
                  <div className="flex flex-col gap-3">
                    <div className="rounded bg-success-container border border-success text-on-success-container p-3 text-body-sm flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <strong>Report Unlocked:</strong> You retain permanent access to this opportunity report even after a monthly subscription expires.
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="primary"
                      className="w-full"
                      onClick={() => setActiveTab('Evaluation')}
                    >
                      View Unlocked Report
                    </Button>
                  </div>
                ) : (
                  <>
                    <p className="font-body text-body-sm text-light-on-surface-variant">
                      {PREMIUM_REPORT_DEFINITION.summary}
                    </p>

                    <div className="flex flex-col gap-1.5">
                      <p className="font-body text-label-sm font-semibold text-charcoal dark:text-dark-on-surface uppercase tracking-wide">
                        What This Report Contains
                      </p>
                      <ul className="flex flex-col gap-1.5 text-body-sm text-light-on-surface-variant">
                        {PREMIUM_REPORT_DEFINITION.includedContents.map((item) => (
                          <li key={item} className="flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0 mt-1" aria-hidden="true" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-3 text-body-sm text-light-on-surface-variant space-y-1">
                      <p>
                        <strong>Eligibility:</strong> {PREMIUM_REPORT_DEFINITION.eligibilityRequirement}
                      </p>
                      <p>
                        <strong>Permanent Access:</strong> {PREMIUM_REPORT_DEFINITION.retentionGuarantee}
                      </p>
                    </div>

                    {reportPayError && (
                      <p role="alert" className="text-body-sm text-light-error">
                        {reportPayError}
                      </p>
                    )}

                    {liveSupabase && isAuthenticated && !canPurchaseReport ? (
                      <Link to={`${ROUTES.pricing}?tab=investor`}>
                        <Button type="button" variant="outline" className="w-full">
                          Upgrade to Investor Premium to Unlock Reports
                        </Button>
                      </Link>
                    ) : (
                      <Button
                        type="button"
                        variant="primary"
                        className="w-full"
                        disabled={reportPayLoading}
                        onClick={() => void handleUnlockPremiumReport()}
                      >
                        {reportPayLoading ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Redirecting to Paystack...</span>
                          </>
                        ) : (
                          <>
                            <CreditCard className="w-4 h-4" />
                            <span>Unlock Report — ₦15,000 (Paystack NGN)</span>
                          </>
                        )}
                      </Button>
                    )}

                    <p className="font-body text-label-sm text-light-on-surface-variant">
                      {PAYMENT_VS_INVESTMENT_DISCLAIMER.points[1]}{' '}
                      {PAYMENT_VS_INVESTMENT_DISCLAIMER.points[2]}
                    </p>
                  </>
                )}
              </section>
            )}
          </aside>
        </div>
      </main>

      {/* Express Interest Modal */}
      {showInterestModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="express-interest-title"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="max-w-lg w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-6 shadow-lg flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <h2 id="express-interest-title" className="font-headline text-headline-sm">
                Express Interest — {opportunity.title}
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowInterestModal(false)}
                className="w-8 h-8 rounded-full hover:bg-light-surface-container-low flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {liveSupabase && !isAuthenticated ? (
              <div className="flex flex-col gap-4">
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Sign in with an Investor account to send an interest request and request confidential due-diligence access from the opportunity owner.
                </p>
                <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowInterestModal(false)}>
                    Close
                  </Button>
                  <Link
                    to={`${ROUTES.login}?redirect=${encodeURIComponent(ROUTES.opportunityDetails(opportunity.id))}`}
                    onClick={() => setShowInterestModal(false)}
                  >
                    <Button type="button" variant="primary">
                      Sign In as Investor
                    </Button>
                  </Link>
                </div>
              </div>
            ) : liveSupabase && currentRole === 'owner' ? (
              <div className="flex flex-col gap-4">
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Express Interest requests are available to Investor accounts. You are currently signed in as an Opportunity Owner.
                </p>
                <div className="flex items-center justify-end pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowInterestModal(false)}>
                    Close
                  </Button>
                </div>
              </div>
            ) : interestSubmitted ? (
              <div role="status" className="bg-success-container border border-success rounded-md p-5 flex items-center gap-3 text-on-success-container">
                <CheckCircle2 className="w-6 h-6 shrink-0" />
                <div>
                  <p className="font-semibold">
                    {liveSupabase ? 'Interest Request Submitted' : 'Interest Request Recorded (Preview)'}
                  </p>
                  <p className="text-body-sm">
                    The opportunity owner will review your request before opening a direct connection and sharing confidential documents.
                  </p>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitInterest} noValidate className="flex flex-col gap-4">
                {formError && (
                  <div role="alert" className="bg-light-error-container text-light-on-error-container px-4 py-2.5 rounded text-body-sm flex flex-col gap-1.5">
                    <span>{formError}</span>
                    {formError.toLowerCase().includes('subscription') && (
                      <Link
                        to={`${ROUTES.pricing}?tab=investor`}
                        className="font-semibold underline"
                      >
                        View Investor Subscription Plans →
                      </Link>
                    )}
                  </div>
                )}
                <label className="flex flex-col gap-1.5">
                  <span className="text-label-md">Indicative Commitment / Mandate</span>
                  <select
                    value={ticketSize}
                    onChange={(e) => setTicketSize(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant text-body-md"
                  >
                    <option value="$50,000 – $100,000">$50,000 – $100,000</option>
                    <option value="$100,000 – $250,000">$100,000 – $250,000</option>
                    <option value="$250,000 – $500,000">$250,000 – $500,000</option>
                    <option value="$500,000+">$500,000+</option>
                    <option value="Advisory / Strategic Partnership">Advisory / Strategic Partnership</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-label-md">Introduction Note</span>
                  <Textarea
                    rows={4}
                    value={interestMessage}
                    onChange={(e) => setInterestMessage(e.target.value)}
                    placeholder="Introduce your organization, mandate alignment, and questions for the owner..."
                  />
                </label>
                <div className="flex items-center justify-end gap-3 pt-2">
                  <Button type="button" variant="outline" onClick={() => setShowInterestModal(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" disabled={interestSubmitting}>
                    {interestSubmitting ? 'Submitting...' : 'Send Interest Request'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Owner Summary Modal */}
      {showProfileModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-6 shadow-lg flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm">Owner Summary</h2>
              <button
                type="button"
                aria-label="Close owner summary"
                onClick={() => setShowProfileModal(false)}
                className="w-8 h-8 rounded-full hover:bg-light-surface-container-low flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex items-center gap-3">
              <SafeImage src={opportunity.ownerAvatar} alt={opportunity.ownerName} className="w-14 h-14 rounded-full object-cover border border-light-outline-variant" />
              <div>
                <p className="text-title-md">{opportunity.ownerName}</p>
                <p className="text-body-sm text-light-on-surface-variant">{opportunity.ownerLocation}</p>
              </div>
            </div>
            <p className="text-body-md text-light-on-surface-variant">{opportunity.ownerBio}</p>
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowProfileModal(false)}>
                Close
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  setShowProfileModal(false);
                  setShowInterestModal(true);
                }}
              >
                Express Interest
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Document Preview Modal */}
      {previewDoc && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-6 shadow-lg flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm">{previewDoc.title}</h2>
              <button
                type="button"
                aria-label="Close document preview"
                onClick={() => setPreviewDoc(null)}
                className="w-8 h-8 rounded-full hover:bg-light-surface-container-low flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="font-mono text-body-sm text-light-on-surface-variant tabular-nums">
              {previewDoc.type} · {previewDoc.size} · {previewDoc.accessLevel}
            </p>
            <div className="p-4 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md text-light-on-surface-variant">
              {previewDoc.summary}
            </div>
            {docDownloadError && (
              <div role="alert" className="rounded bg-light-error-container border border-light-error/40 px-4 py-2.5 text-body-sm text-light-on-error-container">
                {docDownloadError}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-3">
              {liveSupabase && isUuid(previewDoc.id) && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={docDownloadLoading}
                  onClick={() => void handleAuthorizedDocumentDownload(previewDoc)}
                >
                  <Download className="w-4 h-4" />
                  <span>{docDownloadLoading ? 'Authorizing...' : 'Download File'}</span>
                </Button>
              )}
              {previewDoc.accessLevel === 'Available Upon Request' && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setPreviewDoc(null);
                    setShowInterestModal(true);
                  }}
                >
                  Express Interest to Request
                </Button>
              )}
              <Button type="button" variant="primary" onClick={() => setPreviewDoc(null)}>
                Done
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
