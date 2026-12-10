export const BRAND = {
  name: 'OpportunityScout',
  tagline: 'Where Great Ideas Meet the Right Investors.',
  category: 'Investment Opportunity Marketplace',
  description:
    'OpportunityScout is a digital investment marketplace that connects investors with promising business opportunities, enabling opportunity owners to showcase their ventures and connect with potential investors.',
} as const;

export const BRAND_TOKENS = {
  colors: {
    cream: '#F7F4EE',
    gold: '#A58A58',
    charcoal: '#252525',
    white: '#FFFFFF',
    softBeige: '#E9E2D6',
  },
  fonts: {
    heading: 'Playfair Display',
    body: 'DM Sans',
    mono: 'Red Hat Mono',
  },
} as const;

export const ROUTES = {
  home: '/',
  discover: '/discover',
  opportunityDetails: (id: string) => `/opportunities/${id}`,
  howItWorks: '/how-it-works',
  about: '/about',
  pricing: '/pricing',
  login: '/login',
  register: '/register',
  authCallback: '/auth/callback',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  verifyEmail: '/verify-email',
  aiAnalysis: '/ai-analysis',
  messages: '/messages',
  shared: '/help-and-legal',
  // Protected routes (never exposed publicly)
  owner: '/owner',
  investor: '/investor',
  admin: '/admin',
  scout: '/scout',
} as const;

export const OPPORTUNITY_CATEGORIES = ['Business', 'Ideas', 'Talent'] as const;

export const SAMPLE_DATA_DISCLAIMER =
  'Sample demonstration listings shown for Phase 1 preview. These entries are illustrative and do not represent live or verified investment offerings.';
