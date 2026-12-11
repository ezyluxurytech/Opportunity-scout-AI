import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AccountRole, AIAnalysisData, Opportunity } from '../types';
import { ROUTES } from '../lib/constants';
import { requestOpportunityAnalysis } from '../services/ai';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import { BrandLogo } from '../components/BrandLogo';

interface AIAnalysisWorkspacePageProps {
  opportunities: Opportunity[];
  currentRole?: AccountRole | null;
  currentUserId?: string | null;
  onUpdateAnalysis: (opportunityId: string, analysis: AIAnalysisData) => void;
  onUpdateOpportunity: (opportunityId: string, updates: Partial<Opportunity>) => void;
}

export const AIAnalysisWorkspacePage: React.FC<AIAnalysisWorkspacePageProps> = ({
  opportunities,
  currentRole = null,
  currentUserId = null,
  onUpdateAnalysis,
  onUpdateOpportunity,
}) => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramOppId = searchParams.get('opportunity') || searchParams.get('id');

  const opportunity: Opportunity | undefined =
    opportunities.find((o) => o.id === paramOppId) ?? opportunities[0];

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState(opportunity?.title ?? '');
  const [editSummary, setEditSummary] = useState(opportunity?.shortDescription ?? '');
  const [editDetails, setEditDetails] = useState(opportunity?.fullDescription ?? '');
  const [editFunding, setEditFunding] = useState(opportunity?.fundingTarget ?? '');

  if (!opportunity) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 md:p-8 bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
        <main className="max-w-lg w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg p-8 shadow-sm flex flex-col items-center text-center gap-5">
          <Link to={ROUTES.home}>
            <BrandLogo variant="light" size="sm" />
          </Link>
          <div className="flex flex-col gap-2">
            <h1 className="font-headline text-headline-sm">No Opportunity Selected</h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Submit or browse an opportunity first to review its due-diligence evaluation.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="px-4 py-2.5 rounded border border-light-outline-variant text-label-lg cursor-pointer"
            >
              Go Back
            </button>
            <button
              type="button"
              onClick={() => navigate(ROUTES.discover)}
              className="px-4 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
            >
              Explore Opportunities
            </button>
          </div>
        </main>
      </div>
    );
  }

  const canManageOpportunity =
    !isLiveSupabaseEnabled() ||
    currentRole === 'admin' ||
    (currentRole === 'owner' && Boolean(currentUserId) && opportunity.ownerId === currentUserId);

  const openEditor = () => {
    setEditTitle(opportunity.title);
    setEditSummary(opportunity.shortDescription);
    setEditDetails(opportunity.fullDescription);
    setEditFunding(opportunity.fundingTarget);
    setShowEditModal(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateOpportunity(opportunity.id, {
      title: editTitle.trim() || opportunity.title,
      shortDescription: editSummary.trim() || opportunity.shortDescription,
      fullDescription: editDetails.trim() || opportunity.fullDescription,
      fundingTarget: editFunding.trim() || opportunity.fundingTarget,
    });
    setShowEditModal(false);
  };

  const handleRefreshAnalysis = async () => {
    setIsRefreshing(true);
    setErrorBanner(null);
    try {
      const analysis = await requestOpportunityAnalysis(opportunity);
      onUpdateAnalysis(opportunity.id, analysis);
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Analysis request failed.');
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 md:p-8 bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      <main className="max-w-4xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg overflow-hidden shadow-sm">
        {/* Top Bar */}
        <header className="px-6 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-4">
          <Link to={ROUTES.home}>
            <BrandLogo variant="light" size="sm" />
          </Link>

          <div className="flex items-center gap-3">
            <select
              aria-label="Select opportunity to analyze"
              value={opportunity.id}
              onChange={(e) => {
                setSearchParams({ opportunity: e.target.value });
                setErrorBanner(null);
              }}
              className="px-3 py-1.5 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant text-body-sm"
            >
              {opportunities.map((opp) => (
                <option key={opp.id} value={opp.id}>
                  {opp.title} ({opp.location})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => navigate(ROUTES.opportunityDetails(opportunity.id))}
              aria-label="Close workspace"
              className="w-9 h-9 rounded-full hover:bg-light-surface-container-low flex items-center justify-center text-light-on-surface-variant cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
            </button>
          </div>
        </header>

        {/* Dark Espresso Evaluation Hero Banner */}
        <div className="relative h-44 bg-sidebar overflow-hidden flex items-center px-8">
          <svg
            aria-hidden="true"
            viewBox="0 0 800 200"
            className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
            preserveAspectRatio="xMidYMid slice"
          >
            <g stroke="#C29346" strokeWidth="1" fill="none">
              <path d="M0 40 H180 L210 70 H410 L440 40 H800" />
              <path d="M0 100 H120 L150 130 H350 L380 100 H600 L630 130 H800" />
              <path d="M0 160 H260 L290 130 H520 L550 160 H800" />
              <circle cx="210" cy="70" r="4" fill="#C29346" />
              <circle cx="440" cy="40" r="4" fill="#C29346" />
              <circle cx="350" cy="130" r="4" fill="#C29346" />
              <circle cx="600" cy="100" r="4" fill="#C29346" />
              <circle cx="520" cy="130" r="4" fill="#C29346" />
            </g>
          </svg>
          <div className="relative z-10 flex flex-col gap-1">
            <span className="font-body text-label-md text-light-on-primary-container tracking-wide">
              Structured Due Diligence · {opportunity.title}
            </span>
            <h1 className="font-headline text-headline-lg text-on-sidebar">
              Opportunity Evaluation
            </h1>
          </div>
        </div>

        {errorBanner && (
          <div role="alert" className="mx-8 mt-6 bg-light-error-container text-light-on-error-container px-4 py-3 rounded text-body-sm flex items-center justify-between gap-3">
            <span>{errorBanner}</span>
            <button type="button" onClick={() => setErrorBanner(null)} className="underline font-semibold cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* 2-Column Analysis Body */}
        <div className="p-8 grid grid-cols-1 md:grid-cols-2 gap-8">
          <section className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <h2 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                Summary
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                {opportunity.aiAnalysis.summary}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <h2 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                Suggested Category
              </h2>
              <div className="flex items-center gap-2 text-label-lg text-light-primary dark:text-dark-primary">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">bolt</span>
                <span>{opportunity.aiAnalysis.suggestedCategory}</span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <h2 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                Missing Information
              </h2>
              <ul className="list-disc list-inside font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant space-y-1">
                {opportunity.aiAnalysis.missingInformation.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            {opportunity.aiAnalysis.investmentThesis && (
              <div className="flex flex-col gap-1.5 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
                <h2 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                  Investment Thesis
                </h2>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {opportunity.aiAnalysis.investmentThesis}
                </p>
              </div>
            )}
          </section>

          <section className="flex flex-col justify-between gap-6 bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant rounded-md p-6">
            <div className="flex flex-col gap-3">
              <h2 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                Review Questions
              </h2>
              <ul className="flex flex-col gap-2.5 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {opportunity.aiAnalysis.reviewQuestions.map((q) => (
                  <li key={q} className="flex items-start gap-2">
                    <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary mt-0.5" aria-hidden="true">
                      help
                    </span>
                    <span>{q}</span>
                  </li>
                ))}
              </ul>

              {opportunity.aiAnalysis.riskConsiderations && opportunity.aiAnalysis.riskConsiderations.length > 0 && (
                <div className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant">
                  <p className="font-body text-label-md text-light-on-surface dark:text-dark-on-surface mb-1.5">
                    Key Risk Considerations
                  </p>
                  <ul className="list-disc list-inside text-body-sm text-light-on-surface-variant space-y-1">
                    {opportunity.aiAnalysis.riskConsiderations.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="font-mono text-mono-md text-light-on-surface-variant dark:text-dark-on-surface-variant pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant tabular-nums">
                Analysis Date: {opportunity.aiAnalysis.analysisDate}
              </p>
            </div>

            {canManageOpportunity ? (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={handleRefreshAnalysis}
                  className="flex-1 py-2.5 px-4 rounded border border-light-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container font-body text-label-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {isRefreshing ? 'Analyzing...' : 'Refresh Analysis'}
                </button>
                <button
                  type="button"
                  onClick={openEditor}
                  className="flex-1 py-2.5 px-4 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-body text-label-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Edit Opportunity
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 pt-2">
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Evaluations are managed by the opportunity owner and platform administrators.
                </span>
                <Link
                  to={ROUTES.opportunityDetails(opportunity.id)}
                  className="py-2 px-4 rounded border border-light-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container font-body text-label-md whitespace-nowrap shrink-0"
                >
                  Back to Opportunity
                </Link>
              </div>
            )}
          </section>
        </div>
      </main>

      {showEditModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-6 shadow-lg flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm">Edit Opportunity Details</h2>
              <button type="button" onClick={() => setShowEditModal(false)} className="w-8 h-8 rounded-full hover:bg-light-surface-container-low flex items-center justify-center cursor-pointer">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1">
                <span className="text-label-md">Opportunity Title</span>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="px-3.5 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-label-md">Target Capital / Mandate</span>
                <input
                  type="text"
                  value={editFunding}
                  onChange={(e) => setEditFunding(e.target.value)}
                  className="px-3.5 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-label-md">Short Summary</span>
                <input
                  type="text"
                  value={editSummary}
                  onChange={(e) => setEditSummary(e.target.value)}
                  className="px-3.5 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-label-md">Full Overview</span>
                <textarea
                  rows={4}
                  value={editDetails}
                  onChange={(e) => setEditDetails(e.target.value)}
                  className="px-3.5 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                />
              </label>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setShowEditModal(false)} className="px-4 py-2 rounded border border-light-outline-variant text-label-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
