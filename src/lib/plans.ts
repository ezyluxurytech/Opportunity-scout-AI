/**
 * Single Source of Truth for OpportunityScout Subscription Plans, Usage Limits,
 * Paystack NGN Pricing, and Billing Transparency Policies.
 *
 * Shared cleanly between frontend UI (Pricing, Investor Dashboard, Owner Dashboard,
 * Opportunity Details) and backend Express enforcement (server/paystack.ts, server/app.ts).
 * Keep this module pure TypeScript with zero browser-only or Node-only imports.
 */

export type SubscriptionPlanId =
  | 'free'
  | 'investor_premium'
  | 'investor_enterprise'
  | 'owner_starter'
  | 'owner_growth'
  | 'owner_enterprise';

export type PaidCatalogItemId =
  | 'investor_premium'
  | 'investor_enterprise'
  | 'owner_starter'
  | 'owner_growth'
  | 'owner_enterprise'
  | 'premium_report';

export type PlanRoleCategory = 'investor' | 'owner';

export type PlanDisplayLabel =
  | 'Free'
  | 'Free Investor'
  | 'Investor Premium'
  | 'Investor Enterprise'
  | 'Owner Free'
  | 'Owner Starter'
  | 'Owner Growth'
  | 'Owner Enterprise';

export interface PlanLimits {
  maxSavedOpportunities: number;
  maxPublishedOpportunities: number;
  canExpressInterest: boolean;
  canPurchasePremiumReports: boolean;
  canAccessDetailedOpportunities: boolean;
  canUploadDocuments: boolean;
}

export interface SubscriptionPlanDefinition {
  id: SubscriptionPlanId;
  catalogItemId: Exclude<PaidCatalogItemId, 'premium_report'> | null;
  roleCategory: PlanRoleCategory;
  name: string;
  shortLabel: PlanDisplayLabel;
  priceMinor: number; // Nigerian Naira in kobo (100 kobo = ₦1)
  priceDisplay: string;
  currency: 'NGN';
  billingPeriodDays: number;
  billingCycleLabel: string;
  recommended: boolean;
  recommendedReason?: string;
  audience: string;
  summary: string;
  usageLimitSummary: string;
  limits: PlanLimits;
  includedFeatures: string[];
  notIncluded: string[];
  plannedFeatures: string[];
  dbPlanCode: 'free' | 'investor_premium' | 'investor_enterprise';
}

export interface PremiumReportDefinition {
  id: 'premium_report';
  name: string;
  priceMinor: number;
  priceDisplay: string;
  currency: 'NGN';
  billingCycleLabel: string;
  summary: string;
  eligibilityRequirement: string;
  retentionGuarantee: string;
  includedContents: string[];
  exclusions: string[];
}

export const SUBSCRIPTION_PERIOD_DAYS = 30;

export const INVESTOR_PLANS: readonly SubscriptionPlanDefinition[] = [
  {
    id: 'free',
    catalogItemId: null,
    roleCategory: 'investor',
    name: 'Free Investor',
    shortLabel: 'Free Investor',
    priceMinor: 0,
    priceDisplay: '₦0',
    currency: 'NGN',
    billingPeriodDays: 30,
    billingCycleLabel: 'Free forever · No card required',
    recommended: false,
    audience: 'New investors exploring OpportunityScout before committing to a paid plan.',
    summary:
      'Create your investor account, browse publicly available opportunity summaries, and evaluate the marketplace before subscribing.',
    usageLimitSummary: 'Up to 5 saved opportunities · Public summaries only',
    limits: {
      maxSavedOpportunities: 5,
      maxPublishedOpportunities: 0,
      canExpressInterest: false,
      canPurchasePremiumReports: false,
      canAccessDetailedOpportunities: false,
      canUploadDocuments: false,
    },
    includedFeatures: [
      'Create and manage an Investor account, profile, and investment sector preferences',
      'Browse publicly available opportunity summaries across Business, Ideas, and Talent',
      'Filter opportunities by category, sector, stage, and location',
      'View basic opportunity information including summary, stage, and funding requirement',
      'Save up to 5 opportunities to your personal watchlist',
      'Explore OpportunityScout before deciding to subscribe',
    ],
    notIncluded: [
      'Submitting Express Interest requests to Opportunity Owners',
      'Approved investor–owner connections, private messaging, and private document downloads',
      'Purchasing individual ₦15,000 Premium Opportunity Reports',
      'Expanded watchlist capacity (50–200 saved opportunities)',
    ],
    plannedFeatures: [],
    dbPlanCode: 'free',
  },
  {
    id: 'investor_premium',
    catalogItemId: 'investor_premium',
    roleCategory: 'investor',
    name: 'Investor Premium',
    shortLabel: 'Investor Premium',
    priceMinor: 2_500_000,
    priceDisplay: '₦25,000',
    currency: 'NGN',
    billingPeriodDays: 30,
    billingCycleLabel: 'per month (30-day access period)',
    recommended: true,
    recommendedReason: 'Best fit for active individual and angel investors evaluating live deals.',
    audience: 'Individual investors, angels, and operators actively reviewing opportunities and connecting with owners.',
    summary:
      'Full access to detailed published opportunity profiles, Express Interest requests, approved owner connections, and eligibility to buy Premium Opportunity Reports.',
    usageLimitSummary: 'Up to 50 saved opportunities · Full connection & report eligibility',
    limits: {
      maxSavedOpportunities: 50,
      maxPublishedOpportunities: 0,
      canExpressInterest: true,
      canPurchasePremiumReports: true,
      canAccessDetailedOpportunities: true,
      canUploadDocuments: false,
    },
    includedFeatures: [
      'Everything included in Free Investor',
      'Access detailed published opportunity profiles, background, metrics, and milestone progress',
      'Save and manage up to 50 investment opportunities in your Investor Dashboard',
      'Submit Express Interest requests with indicative commitment size and introduction note',
      'Access approved investor–owner connections, private messaging, and authorized pitch-deck downloads',
      'Track outgoing interest requests and mandate-aligned recommendations from your dashboard',
      'Eligible to purchase individual ₦15,000 Premium Opportunity Reports (one-time per opportunity)',
    ],
    notIncluded: [
      'Enterprise watchlist capacity (up to 200 saved opportunities)',
      'Individual ₦15,000 Premium Opportunity Reports (purchased separately per listing)',
      'Guaranteed owner approval, deal allocation, or investment returns',
    ],
    plannedFeatures: [],
    dbPlanCode: 'investor_premium',
  },
  {
    id: 'investor_enterprise',
    catalogItemId: 'investor_enterprise',
    roleCategory: 'investor',
    name: 'Investor Enterprise',
    shortLabel: 'Investor Enterprise',
    priceMinor: 10_000_000,
    priceDisplay: '₦100,000',
    currency: 'NGN',
    billingPeriodDays: 30,
    billingCycleLabel: 'per month (30-day access period)',
    recommended: false,
    audience: 'Investment firms, syndicates, family offices, and high-volume institutional investors.',
    summary:
      'Designed for organizations managing larger opportunity watchlists and active deal pipelines across multiple sectors.',
    usageLimitSummary: 'Up to 200 saved opportunities · Full evaluation & tracking workspace',
    limits: {
      maxSavedOpportunities: 200,
      maxPublishedOpportunities: 0,
      canExpressInterest: true,
      canPurchasePremiumReports: true,
      canAccessDetailedOpportunities: true,
      canUploadDocuments: false,
    },
    includedFeatures: [
      'Everything included in Investor Premium',
      'Higher usage limit: save and manage up to 200 investment opportunities',
      'Full discovery filtering and mandate-matching workspace across all live sectors',
      'Centralized tracking of all submitted interest requests and approved owner connections',
      'Full access to the interactive Opportunity Evaluation Workspace for published opportunities',
      'Full eligibility to purchase individual ₦15,000 Premium Opportunity Reports',
    ],
    notIncluded: [
      'Individual ₦15,000 Premium Opportunity Reports (purchased separately per listing)',
      'Guaranteed deal flow, owner approval, or investment returns',
    ],
    plannedFeatures: [
      'Multi-seat team collaboration & shared firm permissions (Planned / In Development)',
      'Exportable portfolio analytics & custom CSV/PDF reporting suite (Planned / In Development)',
      'Dedicated enterprise account onboarding support (Planned / In Development)',
    ],
    dbPlanCode: 'investor_enterprise',
  },
] as const;

export const OWNER_PLANS: readonly SubscriptionPlanDefinition[] = [
  {
    id: 'owner_starter',
    catalogItemId: 'owner_starter',
    roleCategory: 'owner',
    name: 'Owner Starter',
    shortLabel: 'Owner Starter',
    priceMinor: 1_500_000,
    priceDisplay: '₦15,000',
    currency: 'NGN',
    billingPeriodDays: 30,
    billingCycleLabel: 'per month (30-day access period)',
    recommended: false,
    audience: 'Founders, business owners, and talent showcasing a single venture or opportunity.',
    summary:
      'Publish 1 active opportunity listing, upload protected pitch materials, and review incoming investor interest requests.',
    usageLimitSummary: '1 active published opportunity at a time',
    limits: {
      maxSavedOpportunities: 10,
      maxPublishedOpportunities: 1,
      canExpressInterest: false,
      canPurchasePremiumReports: false,
      canAccessDetailedOpportunities: true,
      canUploadDocuments: true,
    },
    includedFeatures: [
      'Create and manage your Opportunity Owner profile and organization details',
      'Publish and maintain 1 active opportunity listing visible to investors in Discover',
      'Upload a cover image and private supporting pitch deck (protected until you approve an investor)',
      'Receive, review, and accept or decline investor interest requests',
      'Private messaging with investors whose interest requests you approve',
      'Basic activity overview and milestone progress tracking in your Owner Dashboard',
    ],
    notIncluded: [
      'Publishing more than 1 active opportunity simultaneously (requires Growth or Enterprise)',
      'Guaranteed investor interest, introductions, or capital funding',
    ],
    plannedFeatures: [],
    dbPlanCode: 'investor_premium',
  },
  {
    id: 'owner_growth',
    catalogItemId: 'owner_growth',
    roleCategory: 'owner',
    name: 'Owner Growth',
    shortLabel: 'Owner Growth',
    priceMinor: 3_500_000,
    priceDisplay: '₦35,000',
    currency: 'NGN',
    billingPeriodDays: 30,
    billingCycleLabel: 'per month (30-day access period)',
    recommended: true,
    recommendedReason: 'Best fit for multi-project founders, studios, and growing businesses.',
    audience: 'Founders, venture studios, and operators presenting multiple projects or funding mandates.',
    summary:
      'Publish up to 5 active opportunities simultaneously and manage investor interest, connections, and milestones from one dashboard.',
    usageLimitSummary: 'Up to 5 active published opportunities at a time',
    limits: {
      maxSavedOpportunities: 25,
      maxPublishedOpportunities: 5,
      canExpressInterest: false,
      canPurchasePremiumReports: false,
      canAccessDetailedOpportunities: true,
      canUploadDocuments: true,
    },
    includedFeatures: [
      'Everything included in Owner Starter',
      'Publish and manage up to 5 active opportunity listings simultaneously',
      'Track and respond to investor interest requests across all 5 listings in one queue',
      'Manage approved investor connections, private messaging, and authorized pitch-deck access',
      'Access structured Opportunity Evaluation checks and milestone tracking per listing',
    ],
    notIncluded: [
      'Publishing more than 5 active listings at once (requires Owner Enterprise)',
      'Guaranteed investor interest or funding outcomes',
    ],
    plannedFeatures: [],
    dbPlanCode: 'investor_premium',
  },
  {
    id: 'owner_enterprise',
    catalogItemId: 'owner_enterprise',
    roleCategory: 'owner',
    name: 'Owner Enterprise',
    shortLabel: 'Owner Enterprise',
    priceMinor: 7_500_000,
    priceDisplay: '₦75,000',
    currency: 'NGN',
    billingPeriodDays: 30,
    billingCycleLabel: 'per month (30-day access period)',
    recommended: false,
    audience: 'Accelerators, incubators, advisory firms, and multi-venture organizations.',
    summary:
      'Higher publishing capacity for organizations showcasing a portfolio of ventures and tracking investor engagements at scale.',
    usageLimitSummary: 'Up to 20 active published opportunities at a time',
    limits: {
      maxSavedOpportunities: 50,
      maxPublishedOpportunities: 20,
      canExpressInterest: false,
      canPurchasePremiumReports: false,
      canAccessDetailedOpportunities: true,
      canUploadDocuments: true,
    },
    includedFeatures: [
      'Everything included in Owner Growth',
      'High-volume publishing: up to 20 active opportunity listings simultaneously',
      'Centralized dashboard oversight across investor interest requests, connections, and milestones',
      'Protected private document hosting and approval-gated downloads across all active listings',
      'Structured evaluation workspace access for every published listing',
    ],
    notIncluded: [
      'Unlimited listings (capped at 20 active opportunities per account)',
      'Guaranteed funding, investor commitments, or brokerage services',
    ],
    plannedFeatures: [
      'Advanced investor engagement analytics & downloadable pipeline reports (Planned / In Development)',
      'Multi-member organization team seats & delegated listing roles (Planned / In Development)',
      'Priority verification queue SLA & dedicated onboarding support (Planned / In Development)',
    ],
    dbPlanCode: 'investor_enterprise',
  },
] as const;

export const ALL_SUBSCRIPTION_PLANS: readonly SubscriptionPlanDefinition[] = [
  ...INVESTOR_PLANS,
  ...OWNER_PLANS,
];

export const PLAN_BY_ID: Readonly<Record<SubscriptionPlanId, SubscriptionPlanDefinition>> = {
  free: INVESTOR_PLANS[0],
  investor_premium: INVESTOR_PLANS[1],
  investor_enterprise: INVESTOR_PLANS[2],
  owner_starter: OWNER_PLANS[0],
  owner_growth: OWNER_PLANS[1],
  owner_enterprise: OWNER_PLANS[2],
};

export const PREMIUM_REPORT_DEFINITION: PremiumReportDefinition = {
  id: 'premium_report',
  name: 'Premium Opportunity Report',
  priceMinor: 1_500_000,
  priceDisplay: '₦15,000',
  currency: 'NGN',
  billingCycleLabel: 'One-time payment per selected opportunity',
  summary:
    'An expanded, structured due-diligence briefing unlocked for one specific opportunity. Purchased separately from monthly subscriptions via Paystack (NGN).',
  eligibilityRequirement:
    'Requires an active Investor Premium (₦25,000/month) or Investor Enterprise (₦100,000/month) subscription to purchase.',
  retentionGuarantee:
    'Once unlocked by verified payment, the report remains permanently accessible to your account even if your monthly Investor subscription expires later.',
  includedContents: [
    'Full Executive Opportunity Summary and readiness context',
    'Structured Investment Thesis & Category Alignment assessment',
    'Key Risk Considerations & Operational Watchlist items',
    'Missing-Information Checklist identifying disclosures to request from the owner',
    'Tailored Due-Diligence Review Questions prepared for investor–owner calls',
    'Complete Key Metrics & Milestone Progress brief for the opportunity',
  ],
  exclusions: [
    'Does not include a monthly subscription (purchased individually per opportunity)',
    'Does not constitute legal, financial, or tax advice or guarantee investment performance',
    'Does not automatically grant access to owner-protected confidential files without owner approval',
  ],
};

export interface BillingFaqItem {
  question: string;
  answer: string;
}

export const BILLING_TRANSPARENCY_FAQ: readonly BillingFaqItem[] = [
  {
    question: '1. What am I paying for?',
    answer:
      'Monthly subscriptions pay for OpportunityScout marketplace software access and your role-specific workspace limits. The optional ₦15,000 Premium Opportunity Report pays for an expanded structured due-diligence brief for one specific opportunity.',
  },
  {
    question: '2. What features will I receive?',
    answer:
      'Every feature listed under "Included" on your selected plan is live today. Proposed future Enterprise capabilities (such as multi-seat team roles or downloadable CSV/PDF analytics) are clearly labeled "Planned / In Development" and are not billed as live features.',
  },
  {
    question: '3. What are my usage limits?',
    answer:
      'Usage limits are enforced automatically on our server: Free Investor (up to 5 saved listings), Investor Premium (up to 50 saved listings + Express Interest + Report eligibility), Investor Enterprise (up to 200 saved listings), Owner Starter (1 active listing), Owner Growth (up to 5 active listings), and Owner Enterprise (up to 20 active listings).',
  },
  {
    question: '4. How long will my subscription last?',
    answer:
      'Every paid subscription lasts for 30 calendar days from the moment Paystack payment is verified by our server. All prices are billed in Nigerian Naira (NGN).',
  },
  {
    question: '5. Will my subscription renew automatically?',
    answer:
      'No. Automatic recurring card debits are not enabled in the current Paystack integration. You will never be charged automatically—when your 30-day period ends, you can renew manually via Paystack whenever you choose.',
  },
  {
    question: '6. How do I cancel?',
    answer:
      'Open your Dashboard, go to "Billing & Plan", and click "Cancel at Period End". You will keep full access until the end of your current 30-day period, and no renewal payment will be requested.',
  },
  {
    question: '7. What happens when my subscription expires?',
    answer:
      'Expired Investor accounts revert to Free Investor (public browsing and up to 5 saved listings; new Express Interest requests and new report purchases pause until renewal, while all previously purchased Premium Opportunity Reports remain permanently accessible). Expired Opportunity Owner accounts keep their existing records intact, while publishing new listings pauses until an Owner plan is renewed.',
  },
  {
    question: '8. What additional payments might I need to make?',
    answer:
      'There are no hidden fees. The only optional add-on is the ₦15,000 one-time Premium Opportunity Report per selected listing (available exclusively to active Investor Premium and Investor Enterprise subscribers). Failed or cancelled Paystack attempts never activate a subscription, and every completed payment appears in your Dashboard Billing History with its verified Paystack reference.',
  },
];

export const PAYMENT_VS_INVESTMENT_DISCLAIMER = {
  heading: 'Important Distinction: Platform Fees vs. Investment Capital',
  points: [
    'Subscription fees pay strictly for access to OpportunityScout platform services and workspace tools.',
    'Premium Opportunity Report fees (₦15,000) pay strictly for additional structured opportunity evaluation information.',
    'Neither subscription fees nor report payments represent investment capital, equity, debt, or escrow deposits.',
    'OpportunityScout does not hold investor funds, execute investment transfers, or guarantee funding, owner connections, or investment returns. Actual investments are negotiated and completed independently between parties.',
  ],
} as const;

export function isSubscriptionPlanId(value: string | null | undefined): value is SubscriptionPlanId {
  return Boolean(value && value in PLAN_BY_ID);
}

export function isOwnerPlanId(planId: string | null | undefined): boolean {
  return planId === 'owner_starter' || planId === 'owner_growth' || planId === 'owner_enterprise';
}

export function isPaidInvestorPlanId(planId: string | null | undefined): boolean {
  return planId === 'investor_premium' || planId === 'investor_enterprise';
}

/**
 * Extracts an encoded plan ID from subscriptions.provider_subscription_code
 * (format: "plan:<planId>:<reference>") so all 6 Investor & Owner tiers persist cleanly
 * without requiring schema migrations beyond 0001–0004.
 */
export function extractPlanIdFromSubscriptionCode(
  providerSubscriptionCode: string | null | undefined
): SubscriptionPlanId | null {
  if (!providerSubscriptionCode || typeof providerSubscriptionCode !== 'string') {
    return null;
  }
  const match = providerSubscriptionCode.match(/^plan:([a-z_]+):/);
  if (match && isSubscriptionPlanId(match[1])) {
    return match[1];
  }
  return null;
}

export function getPlanDisplayLabel(
  planId: SubscriptionPlanId | null | undefined,
  role: 'investor' | 'owner' | 'admin' | 'scout' = 'investor'
): PlanDisplayLabel {
  if (planId && planId in PLAN_BY_ID) {
    return PLAN_BY_ID[planId].shortLabel;
  }
  return role === 'owner' ? 'Owner Free' : 'Free';
}

export function getEffectiveLimitsForRole(
  planId: SubscriptionPlanId | null,
  role: 'investor' | 'owner' | 'admin' | 'scout',
  isActiveSubscription: boolean
): PlanLimits {
  if (role === 'admin') {
    return {
      maxSavedOpportunities: 500,
      maxPublishedOpportunities: 100,
      canExpressInterest: true,
      canPurchasePremiumReports: true,
      canAccessDetailedOpportunities: true,
      canUploadDocuments: true,
    };
  }

  if (role === 'owner') {
    if (isActiveSubscription && planId && isOwnerPlanId(planId)) {
      return PLAN_BY_ID[planId].limits;
    }
    return {
      maxSavedOpportunities: 5,
      maxPublishedOpportunities: 0,
      canExpressInterest: false,
      canPurchasePremiumReports: false,
      canAccessDetailedOpportunities: true,
      canUploadDocuments: false,
    };
  }

  // Investor (and legacy scout fallback)
  if (isActiveSubscription && planId && isPaidInvestorPlanId(planId)) {
    return PLAN_BY_ID[planId].limits;
  }
  return PLAN_BY_ID.free.limits;
}
