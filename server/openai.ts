import OpenAI from 'openai';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '../src/lib/supabase/database.types.js';
import { isConfiguredEnvValue } from './env.js';

/**
 * Server-Only OpenAI Integration Module (Decision-Support Evaluation Service for OpportunityScout)
 *
 * Security & AI Safety Invariants:
 * - OPENAI_API_KEY is read strictly from server-side process.env and never exposed to browsers.
 * - All prompts enforce strict decision-support guardrails:
 *   1. Decision support only — never investment advice or return guarantees.
 *   2. Never claim business facts, financials, or documents are independently verified.
 *   3. Explicitly distinguish missing information from information not disclosed.
 *   4. Never fabricate financial metrics, business records, or investor commitments.
 *   5. Bind every persisted analysis to its verified opportunity_id and requesting user_id.
 */

const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export const AI_DECISION_SUPPORT_DISCLAIMER =
  'AI-generated decision support only. Information has not been independently verified and does not constitute investment advice or a guarantee of returns.';

export interface OpportunityAnalysisInput {
  title: string;
  category?: string;
  sector: string;
  location?: string;
  stage?: string;
  shortDescription?: string;
  fullDescription?: string;
  ownerName?: string;
  ownerPrivacyMode?: string;
  fundingTarget?: string;
  metrics?: unknown;
}

export interface OpportunityAnalysisOutput {
  summary: string;
  suggestedCategory: string;
  missingInformation: string[];
  reviewQuestions: string[];
  investmentThesis: string;
  riskConsiderations: string[];
  analysisDate: string;
  disclaimer: string;
  modelName: string;
  promptTokens: number | null;
  completionTokens: number | null;
}

export interface InvestorRecommendationInput {
  focusSectors: string[];
  preferredLocations: string[];
  opportunities: Array<{
    id: string;
    title: string;
    sector: string;
    location: string;
  }>;
}

export interface InvestorRecommendationOutput {
  rationale: string;
  recommendedIds: string[];
  disclaimer: string;
}

export function resolveOpenAIModel(): string {
  const configured = process.env.OPENAI_MODEL?.trim();
  if (configured && /^[a-zA-Z0-9._-]{2,64}$/.test(configured)) {
    return configured;
  }
  return DEFAULT_OPENAI_MODEL;
}

export function getOpenAIClient(): OpenAI | null {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!isConfiguredEnvValue(apiKey)) {
    return null;
  }
  return new OpenAI({
    apiKey: apiKey!.trim(),
  });
}

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLen);
}

function normalizeStringArray(value: unknown, maxItems: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().slice(0, 300))
    .slice(0, maxItems);
}

const OPPORTUNITY_ANALYSIS_SYSTEM_PROMPT = [
  'You are an institutional emerging-market due diligence assistant for OpportunityScout.',
  'STRICT SAFETY & ACCURACY RULES:',
  '1. Provide structured decision support ONLY. Never offer investment guarantees, return promises, or buy/invest directives.',
  '2. NEVER state or imply that any submitted claim, financial figure, license, or document has been independently verified.',
  '3. Explicitly distinguish between "Missing Information" (details absent from the submission) and "Not Disclosed" (items intentionally protected or withheld pending owner approval).',
  '4. NEVER invent, extrapolate, or fabricate financial figures, revenue numbers, business records, customer contracts, or investor commitments.',
  '5. Base your response strictly on the provided opportunity payload.',
  'Return ONLY a valid JSON object matching this exact structure:',
  '{',
  '  "summary": "1-2 concise factual sentences summarizing the submitted opportunity without hype or verification claims.",',
  '  "suggestedCategory": "Primary sector label (e.g., Clean Energy, Agriculture, Healthcare, FinTech).",',
  '  "missingInformation": ["1-4 concrete items distinguishing missing data vs. items not disclosed"],',
  '  "reviewQuestions": ["2-4 sharp investor diligence questions based on the submitted details"],',
  '  "investmentThesis": "Concise thesis framing potential value creation strictly as stated by the opportunity.",',
  '  "riskConsiderations": ["2-4 primary operational, market, regulatory, or disclosure risks"]',
  '}',
].join('\n');

const INVESTOR_RECOMMENDATIONS_SYSTEM_PROMPT = [
  'You are a mandate-alignment assistant for OpportunityScout.',
  'STRICT SAFETY & ACCURACY RULES:',
  '1. Provide decision support only — never guarantee investment outcomes or claim opportunities are independently verified.',
  '2. Only rank opportunity IDs that exist verbatim in the provided opportunities list.',
  '3. Never invent financial performance or commitments not present in the input.',
  'Return ONLY a valid JSON object matching this exact structure:',
  '{',
  '  "rationale": "One concise factual sentence explaining mandate alignment based on stated sector and geography.",',
  '  "recommendedIds": ["up to 3 exact opportunity IDs from the provided list"]',
  '}',
].join('\n');

/**
 * Generates structured opportunity due-diligence decision support via OpenAI.
 */
export async function runOpenAIOpportunityAnalysis(
  client: OpenAI,
  input: OpportunityAnalysisInput
): Promise<OpportunityAnalysisOutput> {
  const modelName = resolveOpenAIModel();
  const safeMetrics = Array.isArray(input.metrics) ? input.metrics.slice(0, 20) : [];

  const userPayload = [
    `Title: ${clampString(input.title, 200)}`,
    `Category: ${clampString(input.category, 60, 'Business')}`,
    `Sector: ${clampString(input.sector, 120)}`,
    `Location: ${clampString(input.location, 120, 'Not specified')}`,
    `Stage: ${clampString(input.stage, 80, 'Not specified')}`,
    `Owner Privacy Mode: ${clampString(input.ownerPrivacyMode, 40, 'Not disclosed')}`,
    `Owner Label: ${clampString(input.ownerName, 120, 'Not disclosed')}`,
    `Funding Target / Mandate: ${clampString(input.fundingTarget, 120, 'Not disclosed')}`,
    `Short Description: ${clampString(input.shortDescription, 1000, 'Not provided')}`,
    `Full Description: ${clampString(input.fullDescription, 5000, 'Not provided')}`,
    `Submitted Key Metrics: ${JSON.stringify(safeMetrics)}`,
  ].join('\n');

  const completion = await client.chat.completions.create({
    model: modelName,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: OPPORTUNITY_ANALYSIS_SYSTEM_PROMPT },
      { role: 'user', content: userPayload },
    ],
  });

  const rawContent = completion.choices[0]?.message?.content?.trim();
  if (!rawContent) {
    throw new Error('OpenAI returned an empty analysis response.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawContent) as Record<string, unknown>;
  } catch {
    throw new Error('OpenAI returned malformed JSON output.');
  }

  const formattedDate = new Date().toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return {
    summary: clampString(
      parsed.summary,
      1000,
      'Structured decision-support summary generated from submitted opportunity information.'
    ),
    suggestedCategory: clampString(parsed.suggestedCategory, 120, clampString(input.sector, 120)),
    missingInformation: normalizeStringArray(parsed.missingInformation, 6),
    reviewQuestions: normalizeStringArray(parsed.reviewQuestions, 6),
    investmentThesis: clampString(
      parsed.investmentThesis,
      1200,
      'Based on submitted details; requires independent due diligence before any commitment.'
    ),
    riskConsiderations: normalizeStringArray(parsed.riskConsiderations, 6),
    analysisDate: formattedDate,
    disclaimer: AI_DECISION_SUPPORT_DISCLAIMER,
    modelName: completion.model || modelName,
    promptTokens: completion.usage?.prompt_tokens ?? null,
    completionTokens: completion.usage?.completion_tokens ?? null,
  };
}

/**
 * Generates investor mandate alignment rationale & top matching opportunity IDs via OpenAI.
 */
export async function runOpenAIInvestorRecommendations(
  client: OpenAI,
  input: InvestorRecommendationInput
): Promise<InvestorRecommendationOutput> {
  const modelName = resolveOpenAIModel();
  const safeSectors = normalizeStringArray(input.focusSectors, 15);
  const safeLocations = normalizeStringArray(input.preferredLocations, 15);
  const safeOpportunities = (input.opportunities ?? []).slice(0, 40).map((o) => ({
    id: clampString(o.id, 120),
    title: clampString(o.title, 200),
    sector: clampString(o.sector, 120),
    location: clampString(o.location, 120),
  }));
  const validIds = new Set(safeOpportunities.map((o) => o.id));

  const userPrompt = [
    `Investor Focus Sectors: ${safeSectors.join(', ') || 'Not specified'}`,
    `Preferred Locations: ${safeLocations.join(', ') || 'Not specified'}`,
    `Available Opportunities: ${JSON.stringify(safeOpportunities)}`,
  ].join('\n');

  const completion = await client.chat.completions.create({
    model: modelName,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: INVESTOR_RECOMMENDATIONS_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
  });

  const rawContent = completion.choices[0]?.message?.content?.trim();
  if (!rawContent) {
    throw new Error('OpenAI returned an empty recommendation response.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawContent) as Record<string, unknown>;
  } catch {
    throw new Error('OpenAI returned malformed JSON recommendation output.');
  }

  // Strictly allowlist returned IDs against the input opportunities to prevent fabricated IDs
  const recommendedIds = normalizeStringArray(parsed.recommendedIds, 3).filter((id) =>
    validIds.has(id)
  );

  return {
    rationale: clampString(
      parsed.rationale,
      600,
      'Ranked by stated sector and regional alignment; independent diligence is required.'
    ),
    recommendedIds,
    disclaimer: AI_DECISION_SUPPORT_DISCLAIMER,
  };
}

/**
 * Persists a versioned AI analysis record into public.opportunity_ai_analyses
 * using the server-side adminSupabase client ONLY AFTER caller auth & ownership verification.
 */
export async function persistOpportunityAnalysis(params: {
  adminSupabase: SupabaseClient<Database> | null;
  opportunityId: string;
  requestedByUserId: string;
  analysis: OpportunityAnalysisOutput;
}): Promise<{ persisted: boolean; versionNumber: number | null; analysisId: string | null }> {
  const { adminSupabase, opportunityId, requestedByUserId, analysis } = params;
  if (!adminSupabase) {
    return { persisted: false, versionNumber: null, analysisId: null };
  }

  const { data: latestRows } = await adminSupabase
    .from('opportunity_ai_analyses')
    .select('version_number')
    .eq('opportunity_id', opportunityId)
    .order('version_number', { ascending: false })
    .limit(1);

  const nextVersion = (latestRows?.[0]?.version_number ?? 0) + 1;

  await adminSupabase
    .from('opportunity_ai_analyses')
    .update({ is_latest: false })
    .eq('opportunity_id', opportunityId)
    .eq('is_latest', true);

  const { data: inserted, error } = await adminSupabase
    .from('opportunity_ai_analyses')
    .insert({
      opportunity_id: opportunityId,
      requested_by: requestedByUserId,
      version_number: nextVersion,
      is_latest: true,
      provider: 'openai',
      model_name: analysis.modelName,
      summary: analysis.summary,
      suggested_category: analysis.suggestedCategory,
      missing_information: analysis.missingInformation as unknown as Json,
      review_questions: analysis.reviewQuestions as unknown as Json,
      investment_thesis: analysis.investmentThesis,
      risk_considerations: analysis.riskConsiderations as unknown as Json,
      prompt_tokens: analysis.promptTokens,
      completion_tokens: analysis.completionTokens,
    })
    .select('id')
    .single();

  if (error) {
    throw new Error(`Unable to store AI analysis version: ${error.message}`);
  }

  return {
    persisted: true,
    versionNumber: nextVersion,
    analysisId: inserted?.id ?? null,
  };
}
