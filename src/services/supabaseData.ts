import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  Database,
  DbAccountRole,
  DbAccountStatus,
  DbInterestStatus,
  DbOpportunityStatus,
  DbSubscriptionPlan,
  DbVerificationState,
  Json,
} from '../lib/supabase/database.types';
import { getBearerAuthHeaders, getSupabaseBrowserClient } from '../lib/supabase/client';
import { STORAGE_BUCKETS } from '../lib/rbac';
import { IMAGES } from '../data/seed';
import type {
  AIAnalysisData,
  AccountRole,
  ChatMessage,
  Conversation,
  InterestRequest,
  Opportunity,
  OpportunityDocument,
  PlatformUser,
  UserProfile,
  VerificationStatus,
} from '../types';

export interface LiveAuthProfile {
  id: string;
  role: AccountRole;
  accountStatus: DbAccountStatus;
  profile: UserProfile;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

function formatPlanLabel(plan: DbSubscriptionPlan | undefined): UserProfile['plan'] {
  if (plan === 'investor_enterprise') return 'Investor Enterprise';
  if (plan === 'investor_premium') return 'Investor Premium';
  return 'Free';
}

function mapVerificationFromDb(
  verificationState: DbVerificationState,
  isSampleData: boolean
): VerificationStatus {
  if (isSampleData) return 'Sample Listing';
  if (verificationState === 'verified') return 'Verified';
  if (verificationState === 'needs_info') return 'Needs Info';
  return 'Pending Review';
}

function mapVerificationToDb(status: VerificationStatus): {
  verification_state: DbVerificationState;
  oppStatus?: DbOpportunityStatus;
} {
  if (status === 'Verified') {
    return { verification_state: 'verified', oppStatus: 'published' };
  }
  if (status === 'Needs Info') {
    return { verification_state: 'needs_info', oppStatus: 'needs_info' };
  }
  return { verification_state: 'pending', oppStatus: 'pending_review' };
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return 'Recently';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${bytes} B`;
}

function mapAccountStatusLabel(status: DbAccountStatus): PlatformUser['status'] {
  if (status === 'suspended') return 'Suspended';
  if (status === 'pending_verification') return 'Pending Verification';
  return 'Active';
}

function parseJsonStringArray(value: Json | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function parseMetrics(value: Json | null | undefined): { label: string; value: string }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is { label: string; value: string } =>
        Boolean(item) &&
        typeof item === 'object' &&
        !Array.isArray(item) &&
        typeof (item as Record<string, unknown>).label === 'string' &&
        typeof (item as Record<string, unknown>).value === 'string'
    );
}

function parseMilestones(
  value: Json | null | undefined
): { title: string; status: 'Completed' | 'In Progress' | 'Upcoming'; date: string }[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is { title: string; status: 'Completed' | 'In Progress' | 'Upcoming'; date: string } =>
        Boolean(item) &&
        typeof item === 'object' &&
        !Array.isArray(item) &&
        typeof (item as Record<string, unknown>).title === 'string'
    );
}

function resolveCoverUrl(client: SupabaseClient<Database>, coverPath: string | null): string {
  if (!coverPath) return IMAGES.solarEnergy;
  if (coverPath.startsWith('http://') || coverPath.startsWith('https://') || coverPath.startsWith('/')) {
    return coverPath;
  }
  const { data } = client.storage.from(STORAGE_BUCKETS.opportunityCovers).getPublicUrl(coverPath);
  return data.publicUrl || IMAGES.solarEnergy;
}

/* ============================================================================
   1. AUTHENTICATION & AUTHORITATIVE PROFILE LOADING
   ============================================================================ */

export async function loadCurrentLiveAuthProfile(
  client: SupabaseClient<Database>
): Promise<LiveAuthProfile | null> {
  const { data: sessionData } = await client.auth.getSession();
  const user = sessionData.session?.user;
  if (!user) return null;

  const { data: profileRow, error } = await client
    .from('profiles')
    .select('id, email, full_name, role, account_status, organization, location')
    .eq('id', user.id)
    .single();

  if (error || !profileRow) {
    return null;
  }

  // Suspended accounts are immediately signed out and denied workspace entry
  if (profileRow.account_status === 'suspended') {
    await client.auth.signOut();
    throw new Error('Your account has been suspended. Please contact platform administration.');
  }

  const [{ data: investorProfile }, { data: subRows }] = await Promise.all([
    client
      .from('investor_profiles')
      .select('focus_sectors, preferred_locations, ticket_min_usd, ticket_max_usd')
      .eq('user_id', user.id)
      .maybeSingle(),
    client
      .from('subscriptions')
      .select('plan_code, status')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1),
  ]);

  const activeSub = subRows?.[0];
  const ticketRange =
    investorProfile?.ticket_min_usd && investorProfile?.ticket_max_usd
      ? `$${investorProfile.ticket_min_usd.toLocaleString()} – $${investorProfile.ticket_max_usd.toLocaleString()}`
      : '$100,000 – $500,000';

  return {
    id: profileRow.id,
    role: profileRow.role,
    accountStatus: profileRow.account_status,
    profile: {
      name: profileRow.full_name,
      email: profileRow.email,
      role: profileRow.role,
      organization: profileRow.organization || 'OpportunityScout Member',
      location: profileRow.location || 'Global',
      focusSectors: investorProfile?.focus_sectors ?? ['Clean Energy', 'Agriculture'],
      preferredLocations: investorProfile?.preferred_locations ?? ['East Africa', 'West Africa'],
      ticketRange,
      plan: formatPlanLabel(activeSub?.plan_code),
    },
  };
}

export async function signInLiveUser(email: string, password: string): Promise<LiveAuthProfile> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    throw new Error('Supabase is not configured yet.');
  }

  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error(error.message);
  }

  const authProfile = await loadCurrentLiveAuthProfile(client);
  if (!authProfile) {
    await client.auth.signOut();
    throw new Error('Your user profile could not be loaded. Please verify your email or contact support.');
  }
  return authProfile;
}

export async function signUpLiveUser(params: {
  email: string;
  password: string;
  fullName: string;
  accountType: 'investor' | 'owner';
}): Promise<{ needsEmailConfirmation: boolean }> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    throw new Error('Supabase is not configured yet.');
  }

  const { data, error } = await client.auth.signUp({
    email: params.email,
    password: params.password,
    options: {
      emailRedirectTo: `${window.location.origin}/login`,
      data: {
        full_name: params.fullName,
        account_type: params.accountType,
      },
    },
  });

  if (error) {
    throw new Error(error.message);
  }

  return { needsEmailConfirmation: !data.session };
}

export async function signInWithGoogleLive(): Promise<void> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    throw new Error('Supabase is not configured yet.');
  }

  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/login`,
    },
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function requestPasswordResetLive(email: string): Promise<void> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    throw new Error('Supabase is not configured yet.');
  }

  const { error } = await client.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/reset-password`,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updatePasswordLive(newPassword: string): Promise<void> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    throw new Error('Supabase is not configured yet.');
  }

  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) {
    throw new Error(error.message);
  }
}

export async function resendVerificationEmailLive(email: string): Promise<void> {
  const client = getSupabaseBrowserClient();
  if (!client) {
    throw new Error('Supabase is not configured yet.');
  }

  const { error } = await client.auth.resend({
    type: 'signup',
    email,
    options: {
      emailRedirectTo: `${window.location.origin}/login`,
    },
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function signOutLiveUser(): Promise<void> {
  const client = getSupabaseBrowserClient();
  if (client) {
    await client.auth.signOut();
  }
}

/* ============================================================================
   2. OPPORTUNITIES, DOCUMENTS & SAVED LISTINGS (RLS-SCOPED)
   ============================================================================ */

export async function fetchLiveOpportunities(
  client: SupabaseClient<Database>
): Promise<Opportunity[]> {
  const { data: oppRows, error } = await client
    .from('opportunities')
    .select('*')
    .order('created_at', { ascending: false });

  if (error || !oppRows || oppRows.length === 0) {
    return [];
  }

  const oppIds = oppRows.map((o) => o.id);

  const [{ data: ownerSummaries }, { data: docRows }, { data: aiRows }] = await Promise.all([
    client
      .from('opportunity_public_owner_summary')
      .select('opportunity_id, display_name, location, public_summary')
      .in('opportunity_id', oppIds),
    client
      .from('opportunity_documents')
      .select('*')
      .in('opportunity_id', oppIds)
      .order('created_at', { ascending: false }),
    client
      .from('opportunity_ai_analyses')
      .select('*')
      .in('opportunity_id', oppIds)
      .eq('is_latest', true),
  ]);

  const ownerMap = new Map(
    (ownerSummaries ?? []).map((row) => [row.opportunity_id, row])
  );

  const docsByOpp = new Map<string, OpportunityDocument[]>();
  for (const d of docRows ?? []) {
    const list = docsByOpp.get(d.opportunity_id) ?? [];
    list.push({
      id: d.id,
      title: d.title,
      type: d.mime_type.includes('pdf') ? 'PDF' : d.document_category.toUpperCase(),
      size: formatFileSize(d.file_size_bytes),
      updatedAt: formatShortDate(d.updated_at),
      summary: d.description || 'Verified supporting documentation.',
      accessLevel:
        d.access_level === 'public_preview' ? 'Public Preview' : 'Available Upon Request',
    });
    docsByOpp.set(d.opportunity_id, list);
  }

  const aiByOpp = new Map<string, AIAnalysisData>();
  for (const a of aiRows ?? []) {
    aiByOpp.set(a.opportunity_id, {
      summary: a.summary,
      suggestedCategory: a.suggested_category,
      missingInformation: parseJsonStringArray(a.missing_information),
      reviewQuestions: parseJsonStringArray(a.review_questions),
      analysisDate: formatShortDate(a.created_at),
      investmentThesis: a.investment_thesis ?? undefined,
      riskConsiderations: parseJsonStringArray(a.risk_considerations),
    });
  }

  return oppRows.map((o) => {
    const ownerInfo = ownerMap.get(o.id);
    return {
      id: o.id,
      title: o.title,
      category: o.category,
      sector: o.sector,
      location: o.location,
      stage: o.stage,
      verification: mapVerificationFromDb(o.verification_state, o.is_sample_data),
      isSampleData: o.is_sample_data,
      shortDescription: o.short_description,
      fullDescription: o.full_description,
      background: o.background || o.short_description,
      goalsAndRequirements:
        o.goals_and_requirements || 'Structured growth capital and strategic investor partnership.',
      image: resolveCoverUrl(client, o.cover_image_path),
      imageAlt: o.cover_image_alt || o.title,
      ownerName:
        ownerInfo?.display_name ||
        (o.owner_privacy_mode === 'protected'
          ? 'Protected Opportunity Owner'
          : 'Verified Opportunity Owner'),
      ownerLocation: ownerInfo?.location || o.location,
      ownerAvatar: IMAGES.ownerPortrait,
      ownerBio:
        ownerInfo?.public_summary ||
        'Opportunity owner profile managed under OpportunityScout AI privacy controls.',
      ownerPrivacyMode: o.owner_privacy_mode,
      fundingTarget: o.funding_target_label || 'Undisclosed',
      metrics: parseMetrics(o.key_metrics),
      milestones: parseMilestones(o.milestones),
      documents: docsByOpp.get(o.id) ?? [],
      aiAnalysis: aiByOpp.get(o.id) ?? {
        summary: 'AI due diligence analysis has not been run yet for this opportunity.',
        suggestedCategory: o.sector,
        missingInformation: ['Audited financial statements', 'Capital deployment milestones'],
        reviewQuestions: ['What are the key traction milestones for the next 12 months?'],
        analysisDate: formatShortDate(o.created_at),
      },
      createdAt: formatShortDate(o.created_at),
    };
  });
}

export async function fetchLiveSavedOpportunityIds(
  client: SupabaseClient<Database>,
  userId: string
): Promise<string[]> {
  const { data } = await client
    .from('saved_opportunities')
    .select('opportunity_id')
    .eq('user_id', userId);
  return (data ?? []).map((row) => row.opportunity_id);
}

export async function toggleLiveSavedOpportunity(
  client: SupabaseClient<Database>,
  userId: string,
  opportunityId: string,
  currentlySaved: boolean
): Promise<void> {
  if (!isUuid(opportunityId)) return;
  if (currentlySaved) {
    await client
      .from('saved_opportunities')
      .delete()
      .eq('user_id', userId)
      .eq('opportunity_id', opportunityId);
  } else {
    await client.from('saved_opportunities').insert({
      user_id: userId,
      opportunity_id: opportunityId,
    });
  }
}

export async function createLiveOpportunity(
  client: SupabaseClient<Database>,
  ownerId: string,
  opp: Opportunity
): Promise<Opportunity> {
  const { data, error } = await client
    .from('opportunities')
    .insert({
      owner_id: ownerId,
      title: opp.title,
      category: opp.category,
      sector: opp.sector,
      location: opp.location,
      stage: opp.stage,
      status: 'pending_review',
      verification_state: 'pending',
      owner_privacy_mode: opp.ownerPrivacyMode,
      is_sample_data: false,
      short_description: opp.shortDescription,
      full_description: opp.fullDescription,
      background: opp.background,
      goals_and_requirements: opp.goalsAndRequirements,
      funding_target_label: opp.fundingTarget,
      cover_image_alt: opp.imageAlt,
      key_metrics: opp.metrics as unknown as Json,
      milestones: opp.milestones as unknown as Json,
    })
    .select('id, created_at')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to save opportunity.');
  }

  return {
    ...opp,
    id: data.id,
    isSampleData: false,
    verification: 'Pending Review',
    createdAt: formatShortDate(data.created_at),
  };
}

export async function updateLiveOpportunityVerification(
  client: SupabaseClient<Database>,
  adminId: string,
  opportunityId: string,
  status: VerificationStatus
): Promise<void> {
  if (!isUuid(opportunityId)) return;
  const mapped = mapVerificationToDb(status);
  const nowIso = new Date().toISOString();

  const { error } = await client
    .from('opportunities')
    .update({
      verification_state: mapped.verification_state,
      status: mapped.oppStatus,
      reviewed_by: adminId,
      reviewed_at: nowIso,
      published_at: mapped.oppStatus === 'published' ? nowIso : null,
    })
    .eq('id', opportunityId);

  if (error) {
    throw new Error(error.message);
  }

  await client.from('admin_audit_logs').insert({
    actor_id: adminId,
    actor_role: 'admin',
    action: `opportunity_verification_${mapped.verification_state}`,
    target_table: 'opportunities',
    target_id: opportunityId,
    metadata: { status } as unknown as Json,
  });
}

/**
 * Downloads a private opportunity document strictly through the RLS-verified Express signed URL route.
 */
export async function getAuthorizedDocumentDownloadUrl(
  documentId: string
): Promise<{ signedUrl: string; fileName: string }> {
  const headers = await getBearerAuthHeaders();
  const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/signed-url`, {
    headers,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Document authorization required.');
  }
  return data;
}

/**
 * Downloads a private message attachment strictly through the RLS-verified Express signed URL route.
 */
export async function getAuthorizedAttachmentDownloadUrl(
  attachmentId: string
): Promise<{ signedUrl: string; fileName: string }> {
  const headers = await getBearerAuthHeaders();
  const res = await fetch(`/api/attachments/${encodeURIComponent(attachmentId)}/signed-url`, {
    headers,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Attachment authorization required.');
  }
  return data;
}

/* ============================================================================
   3. INTEREST REQUESTS, CONNECTIONS & PRIVATE MESSAGING (RLS-SCOPED)
   ============================================================================ */

export async function fetchLiveInterestRequests(
  client: SupabaseClient<Database>,
  opportunities: Opportunity[]
): Promise<InterestRequest[]> {
  const { data, error } = await client
    .from('interest_requests')
    .select('*')
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  const oppMap = new Map(opportunities.map((o) => [o.id, o]));

  return data.map((req) => {
    const opp = oppMap.get(req.opportunity_id);
    const statusLabel: InterestRequest['status'] =
      req.status === 'accepted'
        ? 'Accepted'
        : req.status === 'declined' || req.status === 'withdrawn'
        ? 'Declined'
        : 'Pending';

    return {
      id: req.id,
      opportunityId: req.opportunity_id,
      opportunityTitle: opp?.title || 'Opportunity Listing',
      investorName: 'Verified Investor',
      investorOrg: 'Registered Investor Account',
      ownerName: opp?.ownerName || 'Opportunity Owner',
      message: req.intro_message,
      ticketSize: req.indicative_ticket_range,
      status: statusLabel,
      createdAt: formatShortDate(req.created_at),
    };
  });
}

export async function createLiveInterestRequest(
  client: SupabaseClient<Database>,
  investorId: string,
  opportunityId: string,
  ticketSize: string,
  introMessage: string
): Promise<void> {
  if (!isUuid(opportunityId)) return;

  const { data: opp, error: oppErr } = await client
    .from('opportunities')
    .select('id, owner_id')
    .eq('id', opportunityId)
    .single();

  if (oppErr || !opp) {
    throw new Error('Opportunity could not be found or is not published.');
  }

  const { error } = await client.from('interest_requests').insert({
    opportunity_id: opp.id,
    investor_id: investorId,
    owner_id: opp.owner_id,
    indicative_ticket_range: ticketSize,
    intro_message: introMessage,
    status: 'pending',
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function decideLiveInterestRequest(
  client: SupabaseClient<Database>,
  requestId: string,
  decision: 'Accepted' | 'Declined'
): Promise<void> {
  if (!isUuid(requestId)) return;
  const dbStatus: DbInterestStatus = decision === 'Accepted' ? 'accepted' : 'declined';

  const { data: updatedReq, error } = await client
    .from('interest_requests')
    .update({
      status: dbStatus,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', requestId)
    .select('id, opportunity_id, investor_id, owner_id')
    .single();

  if (error || !updatedReq) {
    throw new Error(error?.message || 'Unable to update interest request.');
  }

  // Accepting opens a private investor-owner connection thread
  if (decision === 'Accepted') {
    await client.from('connections').insert({
      opportunity_id: updatedReq.opportunity_id,
      interest_request_id: updatedReq.id,
      investor_id: updatedReq.investor_id,
      owner_id: updatedReq.owner_id,
      status: 'active',
    });
  }
}

export async function fetchLiveConversations(
  client: SupabaseClient<Database>,
  currentUserId: string,
  opportunities: Opportunity[]
): Promise<Conversation[]> {
  const { data: conns, error } = await client
    .from('connections')
    .select('*')
    .order('last_message_at', { ascending: false, nullsFirst: false });

  if (error || !conns || conns.length === 0) return [];

  const connIds = conns.map((c) => c.id);
  const partnerIds = conns.map((c) => (c.investor_id === currentUserId ? c.owner_id : c.investor_id));

  const [{ data: msgRows }, { data: partnerSummaries }] = await Promise.all([
    client
      .from('messages')
      .select('*')
      .in('connection_id', connIds)
      .order('created_at', { ascending: true }),
    client
      .from('connected_profile_summaries')
      .select('id, full_name, organization, avatar_url')
      .in('id', partnerIds),
  ]);

  const oppMap = new Map(opportunities.map((o) => [o.id, o]));
  const partnerMap = new Map((partnerSummaries ?? []).map((p) => [p.id, p]));
  const msgsByConn = new Map<string, ChatMessage[]>();

  for (const m of msgRows ?? []) {
    const isMe = m.sender_id === currentUserId;
    const partner = partnerMap.get(m.sender_id);
    const list = msgsByConn.get(m.connection_id) ?? [];
    list.push({
      id: m.id,
      sender: isMe ? 'me' : 'them',
      senderName: isMe ? 'You' : partner?.full_name || 'Connected Partner',
      text: m.body,
      timestamp: new Date(m.created_at).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    });
    msgsByConn.set(m.connection_id, list);
  }

  return conns.map((c) => {
    const opp = oppMap.get(c.opportunity_id);
    const partnerId = c.investor_id === currentUserId ? c.owner_id : c.investor_id;
    const partner = partnerMap.get(partnerId);
    const partnerName = partner?.full_name || opp?.ownerName || 'Connected Member';

    return {
      id: c.id,
      partnerName,
      partnerAvatar: partner?.avatar_url || opp?.ownerAvatar || IMAGES.ownerPortrait,
      online: c.status === 'active',
      lastSeen: c.status === 'active' ? 'Active Connection' : 'Archived',
      opportunityId: c.opportunity_id,
      opportunityTitle: opp?.title || 'Connected Opportunity',
      opportunityImage: opp?.image || IMAGES.solarEnergy,
      messages: msgsByConn.get(c.id) ?? [],
    };
  });
}

export async function sendLiveMessage(
  client: SupabaseClient<Database>,
  connectionId: string,
  senderId: string,
  body: string
): Promise<void> {
  if (!isUuid(connectionId)) return;

  const { error } = await client.from('messages').insert({
    connection_id: connectionId,
    sender_id: senderId,
    body,
  });

  if (error) {
    throw new Error(error.message);
  }
}

/* ============================================================================
   4. INVESTOR PREFERENCES & ADMIN USER GOVERNANCE
   ============================================================================ */

export async function updateLiveInvestorFocusSectors(
  client: SupabaseClient<Database>,
  userId: string,
  sectors: string[]
): Promise<void> {
  const { error } = await client
    .from('investor_profiles')
    .upsert({ user_id: userId, focus_sectors: sectors }, { onConflict: 'user_id' });

  if (error) {
    throw new Error(error.message);
  }
}

export async function fetchLivePlatformUsers(
  client: SupabaseClient<Database>
): Promise<PlatformUser[]> {
  const { data, error } = await client
    .from('profiles')
    .select('id, full_name, email, role, location, account_status, created_at')
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  return data.map((u) => ({
    id: u.id,
    name: u.full_name,
    email: u.email,
    role: u.role as DbAccountRole,
    location: u.location || 'Global',
    status: mapAccountStatusLabel(u.account_status),
    joinedAt: formatShortDate(u.created_at),
  }));
}

export async function toggleLivePlatformUserStatus(
  client: SupabaseClient<Database>,
  adminId: string,
  targetUserId: string,
  currentStatus: PlatformUser['status']
): Promise<void> {
  if (!isUuid(targetUserId)) return;
  const nextStatus: DbAccountStatus = currentStatus === 'Active' ? 'suspended' : 'active';

  const { error } = await client
    .from('profiles')
    .update({ account_status: nextStatus })
    .eq('id', targetUserId);

  if (error) {
    throw new Error(error.message);
  }

  await client.from('admin_audit_logs').insert({
    actor_id: adminId,
    actor_role: 'admin',
    action: nextStatus === 'suspended' ? 'suspend_user' : 'reactivate_user',
    target_table: 'profiles',
    target_id: targetUserId,
    metadata: { nextStatus } as unknown as Json,
  });
}
