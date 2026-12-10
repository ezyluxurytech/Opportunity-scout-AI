import { AIAnalysisData, Opportunity } from '../types';
import { getBearerAuthHeaders, isLiveSupabaseEnabled } from '../lib/supabase/client';
import { isUuid } from './supabaseData';

/**
 * Server-side AI Analysis Client Service (OpenAI via Express Backend)
 *
 * Security boundary:
 * - Always attaches the signed-in user's Supabase Bearer JWT to Express /api/* AI routes.
 * - Never holds or references OPENAI_API_KEY in browser code.
 * - Persisted analyses for Supabase opportunities route through /api/opportunities/:id/analyze
 *   where Express verifies ownership/admin authorization and writes to opportunity_ai_analyses.
 */
export async function requestOpportunityAnalysis(opportunity: Opportunity): Promise<AIAnalysisData> {
  const authHeaders = await getBearerAuthHeaders();
  const useOpportunityRoute = isLiveSupabaseEnabled() && isUuid(opportunity.id);

  const endpoint = useOpportunityRoute
    ? `/api/opportunities/${encodeURIComponent(opportunity.id)}/analyze`
    : '/api/analyze-opportunity';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({
      opportunityId: isUuid(opportunity.id) ? opportunity.id : undefined,
      title: opportunity.title,
      category: opportunity.category,
      sector: opportunity.sector,
      location: opportunity.location,
      stage: opportunity.stage,
      shortDescription: opportunity.shortDescription,
      fullDescription: opportunity.fullDescription,
      ownerName: opportunity.ownerName,
      ownerPrivacyMode: opportunity.ownerPrivacyMode,
      fundingTarget: opportunity.fundingTarget,
      metrics: opportunity.metrics,
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Unable to generate opportunity evaluation.');
  }

  return {
    summary: data.summary,
    suggestedCategory: data.suggestedCategory,
    missingInformation: Array.isArray(data.missingInformation) ? data.missingInformation : [],
    reviewQuestions: Array.isArray(data.reviewQuestions) ? data.reviewQuestions : [],
    analysisDate: data.analysisDate,
    investmentThesis: data.investmentThesis,
    riskConsiderations: Array.isArray(data.riskConsiderations) ? data.riskConsiderations : [],
  };
}

export async function requestInvestorMatchRationale(params: {
  focusSectors: string[];
  preferredLocations: string[];
  opportunities: Opportunity[];
}): Promise<{ rationale: string; recommendedIds: string[] }> {
  const authHeaders = await getBearerAuthHeaders();
  const response = await fetch('/api/ai-recommendations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(params),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Unable to refresh matched recommendations.');
  }

  return {
    rationale: data.rationale,
    recommendedIds: Array.isArray(data.recommendedIds) ? data.recommendedIds : [],
  };
}
