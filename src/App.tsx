/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import {
  DEFAULT_USER_PROFILES,
  INITIAL_CONVERSATIONS,
  INITIAL_INTEREST_REQUESTS,
  INITIAL_OPPORTUNITIES,
  INITIAL_USERS,
} from './data/seed';
import {
  AIAnalysisData,
  AccountRole,
  Conversation,
  InterestRequest,
  Opportunity,
  PlatformUser,
  UserProfile,
  VerificationStatus,
} from './types';
import { ROUTES } from './lib/constants';
import { PublicLayout } from './components/PublicLayout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Button } from './components/ui/button';
import { LandingPage } from './pages/LandingPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { OpportunityDetailsPage } from './pages/OpportunityDetailsPage';
import { AboutPage, HowItWorksPage, PricingPage } from './pages/MarketingPages';
import {
  AuthCallbackPage,
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from './pages/AuthPages';
import { OwnerDashboardPage } from './pages/OwnerDashboardPage';
import { InvestorDashboardPage } from './pages/InvestorDashboardPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { ScoutDashboardPage } from './pages/ScoutDashboardPage';
import { AIAnalysisWorkspacePage } from './pages/AIAnalysisWorkspacePage';
import { MessagesPage } from './pages/MessagesPage';
import { SharedScreensPage } from './pages/SharedScreensPage';

import {
  getSupabaseBrowserClient,
  initSupabaseBrowserClient,
  isLiveSupabaseEnabled,
} from './lib/supabase/client';
import {
  createLiveInterestRequest,
  createLiveOpportunity,
  decideLiveInterestRequest,
  fetchLiveConversations,
  fetchLiveInterestRequests,
  fetchLiveOpportunities,
  fetchLivePlatformUsers,
  fetchLiveSavedOpportunityIds,
  loadCurrentLiveAuthProfile,
  sendLiveMessage,
  signOutLiveUser,
  toggleLivePlatformUserStatus,
  toggleLiveSavedOpportunity,
  updateLiveInvestorFocusSectors,
  updateLiveOpportunity,
  updateLiveOpportunityVerification,
  updateLiveUserProfile,
  uploadOpportunityCover,
  uploadOpportunityDocument,
  uploadUserAvatar,
} from './services/supabaseData';

const ScrollToTop: React.FC = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
};

export default function App() {
  const initialLiveMode = isLiveSupabaseEnabled();
  const [darkMode, setDarkMode] = useState(false);

  // Authenticated session state (hydrated from Supabase Auth + public.profiles when live)
  const [authHydrating, setAuthHydrating] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentRole, setCurrentRole] = useState<AccountRole | null>(null);
  const [userProfiles, setUserProfiles] = useState<Record<AccountRole, UserProfile>>(DEFAULT_USER_PROFILES);
  const refreshWorkspaceRef = useRef<(() => Promise<void>) | null>(null);

  // Application data state (hydrates from Supabase PostgreSQL under RLS when configured;
  // never falls back to hardcoded demo data when live Supabase mode is active)
  const [opportunities, setOpportunities] = useState<Opportunity[]>(
    initialLiveMode ? [] : INITIAL_OPPORTUNITIES
  );
  const [savedIds, setSavedIds] = useState<string[]>(
    initialLiveMode ? [] : ['solar-energy-solutions']
  );
  const [interestRequests, setInterestRequests] = useState<InterestRequest[]>(
    initialLiveMode ? [] : INITIAL_INTEREST_REQUESTS
  );
  const [conversations, setConversations] = useState<Conversation[]>(
    initialLiveMode ? [] : INITIAL_CONVERSATIONS
  );
  const [activeConversationId, setActiveConversationId] = useState<string>(
    initialLiveMode ? '' : INITIAL_CONVERSATIONS[0].id
  );
  const [platformUsers, setPlatformUsers] = useState<PlatformUser[]>(
    initialLiveMode ? [] : INITIAL_USERS
  );

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // Hydrate Supabase Auth session & RLS-scoped PostgreSQL data when configured
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const syncLiveWorkspace = async () => {
      try {
        const client = await initSupabaseBrowserClient();
        if (!client || !active) return;

        const refreshAllData = async () => {
          let liveProfile: Awaited<ReturnType<typeof loadCurrentLiveAuthProfile>> = null;
          try {
            liveProfile = await loadCurrentLiveAuthProfile(client);
            if (!active) return;

            if (liveProfile) {
              setCurrentUserId(liveProfile.id);
              setCurrentRole(liveProfile.role);
              setUserProfiles((prev) => ({
                ...prev,
                [liveProfile!.role]: liveProfile!.profile,
              }));
            } else {
              setCurrentUserId(null);
              setCurrentRole(null);
            }
          } catch (err) {
            console.error('Supabase auth profile sync error:', err instanceof Error ? err.message : 'Unknown error');
            if (active) {
              setCurrentUserId(null);
              setCurrentRole(null);
            }
            return;
          }

          // Isolate secondary workspace queries so a transient data fetch error
          // never logs out a valid authenticated Investor, Owner, Scout, or Admin session.
          try {
            const liveOpps = await fetchLiveOpportunities(client);
            if (!active) return;
            setOpportunities(liveOpps);

            if (liveProfile) {
              const [liveSaved, liveInterests, liveConvs] = await Promise.all([
                fetchLiveSavedOpportunityIds(client, liveProfile.id),
                fetchLiveInterestRequests(client, liveOpps),
                fetchLiveConversations(client, liveProfile.id, liveOpps),
              ]);

              if (!active) return;
              setSavedIds(liveSaved);
              setInterestRequests(liveInterests);
              setConversations(liveConvs);
              setActiveConversationId((prev) =>
                liveConvs.some((c) => c.id === prev) ? prev : liveConvs[0]?.id ?? ''
              );

              if (liveProfile.role === 'admin') {
                const liveUsers = await fetchLivePlatformUsers(client);
                if (active) {
                  setPlatformUsers(liveUsers);
                }
              } else {
                setPlatformUsers([]);
              }
            } else {
              setSavedIds([]);
              setInterestRequests([]);
              setConversations([]);
              setActiveConversationId('');
              setPlatformUsers([]);
            }
          } catch (err) {
            console.error('Supabase workspace data sync error:', err instanceof Error ? err.message : 'Unknown error');
          }
        };

        refreshWorkspaceRef.current = refreshAllData;

        // Defer initial hydration while /auth/callback is actively finalizing OAuth role onboarding
        if (window.location.pathname !== ROUTES.authCallback) {
          await refreshAllData();
        }

        const { data: authSub } = client.auth.onAuthStateChange((event) => {
          // INITIAL_SESSION was already handled above
          if (event === 'INITIAL_SESSION') return;
          // While AuthCallbackPage is exchanging the OAuth code and applying single-use role onboarding,
          // defer refreshing until onboarding finishes so a new Owner/Scout does not briefly hydrate as Investor.
          if (window.location.pathname === ROUTES.authCallback && event !== 'SIGNED_OUT') {
            return;
          }
          void refreshAllData();
        });
        unsubscribe = () => authSub.subscription.unsubscribe();
      } finally {
        if (active) {
          setAuthHydrating(false);
        }
      }
    };

    void syncLiveWorkspace();

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const activeUser: UserProfile = currentRole ? userProfiles[currentRole] : userProfiles.investor;

  const handleToggleSave = (oppId: string) => {
    const currentlySaved = savedIds.includes(oppId);
    setSavedIds((prev) =>
      currentlySaved ? prev.filter((id) => id !== oppId) : [...prev, oppId]
    );
    const client = getSupabaseBrowserClient();
    if (client && currentUserId) {
      void toggleLiveSavedOpportunity(client, currentUserId, oppId, currentlySaved);
    }
  };

  const handleAuthSuccess = (
    role: AccountRole,
    details?: { id?: string; name?: string; email?: string }
  ) => {
    if (details?.id) {
      setCurrentUserId(details.id);
    }
    setCurrentRole(role);
    if (details?.name || details?.email) {
      setUserProfiles((prev) => ({
        ...prev,
        [role]: {
          ...prev[role],
          name: details.name || prev[role].name,
          email: details.email || prev[role].email,
        },
      }));
    }
    if (isLiveSupabaseEnabled() && refreshWorkspaceRef.current) {
      void refreshWorkspaceRef.current();
    }
  };

  const handleSwitchRole = (nextRole: AccountRole) => {
    // In live Supabase mode, non-admin users cannot escalate or spoof workspace roles client-side
    if (isLiveSupabaseEnabled() && currentRole !== 'admin') {
      return;
    }
    setCurrentRole(nextRole);
  };

  const handleLogout = () => {
    setCurrentUserId(null);
    setCurrentRole(null);
    setUserProfiles(DEFAULT_USER_PROFILES);
    if (isLiveSupabaseEnabled()) {
      setSavedIds([]);
      setInterestRequests([]);
      setConversations([]);
      setActiveConversationId('');
      setPlatformUsers([]);
      void signOutLiveUser();
    }
  };

  const handleExpressInterest = (oppId: string, ticketSize: string, message: string) => {
    const opp = opportunities.find((o) => o.id === oppId);
    if (!opp) return;

    const client = getSupabaseBrowserClient();
    if (client && currentUserId) {
      void createLiveInterestRequest(client, currentUserId, oppId, ticketSize, message).catch(
        (err) => console.error('Interest request error:', err instanceof Error ? err.message : err)
      );
    }

    const newReq: InterestRequest = {
      id: `int-${Date.now()}`,
      opportunityId: opp.id,
      opportunityTitle: opp.title,
      investorName: userProfiles.investor.name,
      investorOrg: userProfiles.investor.organization,
      ownerName: opp.ownerName,
      message,
      ticketSize,
      status: 'Pending',
      createdAt: 'Just now',
    };
    setInterestRequests((prev) => [newReq, ...prev]);

    if (!isLiveSupabaseEnabled()) {
      const existingConv = conversations.find((c) => c.opportunityId === opp.id);
      if (!existingConv) {
        const newConv: Conversation = {
          id: `conv-${Date.now()}`,
          partnerName: opp.ownerName,
          partnerAvatar: opp.ownerAvatar,
          online: true,
          lastSeen: 'Online',
          opportunityId: opp.id,
          opportunityTitle: opp.title,
          opportunityImage: opp.image,
          messages: [
            {
              id: `msg-${Date.now()}`,
              sender: 'me',
              senderName: userProfiles.investor.name,
              text: `Expressed interest (${ticketSize}): ${message}`,
              timestamp: 'Just now',
            },
          ],
        };
        setConversations((prev) => [newConv, ...prev]);
        setActiveConversationId(newConv.id);
      }
    }
  };

  const handleUpdateInterestStatus = (reqId: string, status: 'Accepted' | 'Declined') => {
    setInterestRequests((prev) =>
      prev.map((r) => (r.id === reqId ? { ...r, status } : r))
    );
    const client = getSupabaseBrowserClient();
    if (client && currentUserId) {
      void decideLiveInterestRequest(client, reqId, status).catch((err) =>
        console.error('Decision error:', err instanceof Error ? err.message : err)
      );
    }
  };

  const handleAddOpportunity = async (
    newOpp: Opportunity,
    files?: { coverFile?: File | null; documentFile?: File | null }
  ): Promise<void> => {
    const client = getSupabaseBrowserClient();
    if (client && currentUserId) {
      let savedOpp = await createLiveOpportunity(client, currentUserId, newOpp);

      if (files?.coverFile) {
        const { storagePath, publicUrl } = await uploadOpportunityCover(
          client,
          currentUserId,
          savedOpp.id,
          files.coverFile
        );
        savedOpp = {
          ...savedOpp,
          coverImagePath: storagePath,
          image: publicUrl,
        };
      }

      if (files?.documentFile) {
        const uploadedDoc = await uploadOpportunityDocument(
          client,
          savedOpp.id,
          currentUserId,
          files.documentFile,
          {
            title: `${savedOpp.title} — Supporting Document`,
            description: savedOpp.shortDescription,
            accessLevel: 'approved_only',
          }
        );
        savedOpp = {
          ...savedOpp,
          documents: [uploadedDoc, ...savedOpp.documents],
        };
      }

      setOpportunities((prev) => [savedOpp, ...prev]);
      return;
    }

    setOpportunities((prev) => [newOpp, ...prev]);
  };

  const handleUpdateAnalysis = (oppId: string, analysis: AIAnalysisData) => {
    setOpportunities((prev) =>
      prev.map((o) => (o.id === oppId ? { ...o, aiAnalysis: analysis } : o))
    );
  };

  const handleUpdateOpportunity = (oppId: string, updates: Partial<Opportunity>) => {
    setOpportunities((prev) =>
      prev.map((o) => (o.id === oppId ? { ...o, ...updates } : o))
    );
    const client = getSupabaseBrowserClient();
    if (client && currentUserId) {
      void updateLiveOpportunity(client, oppId, updates).catch((err) =>
        console.error('Update opportunity error:', err instanceof Error ? err.message : err)
      );
    }
  };

  const handleUpdateVerification = (oppId: string, status: VerificationStatus) => {
    setOpportunities((prev) =>
      prev.map((o) => (o.id === oppId ? { ...o, verification: status } : o))
    );
    const client = getSupabaseBrowserClient();
    if (client && currentUserId && currentRole === 'admin') {
      void updateLiveOpportunityVerification(client, currentUserId, oppId, status).catch((err) =>
        console.error('Verification error:', err instanceof Error ? err.message : err)
      );
    }
  };

  const handleToggleUserStatus = (userId: string) => {
    const target = platformUsers.find((u) => u.id === userId);
    setPlatformUsers((prev) =>
      prev.map((u) =>
        u.id === userId
          ? { ...u, status: u.status === 'Active' ? 'Suspended' : 'Active' }
          : u
      )
    );
    const client = getSupabaseBrowserClient();
    if (client && currentUserId && currentRole === 'admin' && target) {
      void toggleLivePlatformUserStatus(client, currentUserId, userId, target.status).catch((err) =>
        console.error('User status update error:', err instanceof Error ? err.message : err)
      );
    }
  };

  const handleUpdateProfile = async (
    role: AccountRole,
    updates: { name?: string; organization?: string; location?: string }
  ): Promise<void> => {
    const client = getSupabaseBrowserClient();
    if (client && currentUserId) {
      await updateLiveUserProfile(client, currentUserId, {
        fullName: updates.name,
        organization: updates.organization,
        location: updates.location,
      });
    }

    setUserProfiles((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        name: updates.name?.trim() || prev[role].name,
        organization:
          typeof updates.organization === 'string'
            ? updates.organization.trim() || prev[role].organization
            : prev[role].organization,
        location:
          typeof updates.location === 'string'
            ? updates.location.trim() || prev[role].location
            : prev[role].location,
      },
    }));
  };

  const handleUploadAvatar = async (role: AccountRole, file: File): Promise<string> => {
    const client = getSupabaseBrowserClient();
    let avatarUrl: string;

    if (client && currentUserId) {
      avatarUrl = await uploadUserAvatar(client, currentUserId, file);
    } else {
      avatarUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Unable to read the selected image file.'));
        reader.readAsDataURL(file);
      });
    }

    setUserProfiles((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        avatarUrl,
      },
    }));

    return avatarUrl;
  };

  const handleSendMessage = (conversationId: string, text: string, attachment?: string) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: [
                ...c.messages,
                {
                  id: `msg-${Date.now()}`,
                  sender: 'me',
                  senderName: activeUser.name,
                  text,
                  timestamp: time,
                  attachment,
                },
              ],
            }
          : c
      )
    );
    const client = getSupabaseBrowserClient();
    if (client && currentUserId) {
      void sendLiveMessage(client, conversationId, currentUserId, text).catch((err) =>
        console.error('Send message error:', err instanceof Error ? err.message : err)
      );
    }
  };

  const handleCreateConversation = (opp: Opportunity) => {
    const existing = conversations.find((c) => c.opportunityId === opp.id);
    if (existing) {
      setActiveConversationId(existing.id);
      return;
    }
    if (isLiveSupabaseEnabled()) {
      return;
    }
    const newConv: Conversation = {
      id: `conv-${Date.now()}`,
      partnerName: opp.ownerName,
      partnerAvatar: opp.ownerAvatar,
      online: true,
      lastSeen: 'Online',
      opportunityId: opp.id,
      opportunityTitle: opp.title,
      opportunityImage: opp.image,
      messages: [
        {
          id: `msg-${Date.now()}`,
          sender: 'them',
          senderName: opp.ownerName,
          text: `Welcome! Feel free to ask any questions regarding ${opp.title}.`,
          timestamp: 'Just now',
        },
      ],
    };
    setConversations((prev) => [newConv, ...prev]);
    setActiveConversationId(newConv.id);
  };

  const handleUpdatePreferences = (sectors: string[]) => {
    setUserProfiles((prev) => ({
      ...prev,
      investor: { ...prev.investor, focusSectors: sectors },
    }));
    const client = getSupabaseBrowserClient();
    if (client && currentUserId) {
      void updateLiveInvestorFocusSectors(client, currentUserId, sectors).catch((err) =>
        console.error('Preferences update error:', err instanceof Error ? err.message : err)
      );
    }
  };

  const handleSelectPlan = (plan: UserProfile['plan']) => {
    // Live subscription tiers are updated only via server-side Paystack verification
    if (isLiveSupabaseEnabled()) {
      return;
    }
    const roleKey = currentRole ?? 'investor';
    setUserProfiles((prev) => ({
      ...prev,
      [roleKey]: { ...prev[roleKey], plan },
    }));
  };

  const handlePlanVerified = (plan: UserProfile['plan']) => {
    const roleKey = currentRole ?? 'investor';
    setUserProfiles((prev) => ({
      ...prev,
      [roleKey]: { ...prev[roleKey], plan },
    }));
  };

  const isAuthenticated = Boolean(currentUserId || (!isLiveSupabaseEnabled() && currentRole));

  return (
    <>
      <ScrollToTop />
      <Routes>
        {/* PUBLIC ROUTES */}
        <Route
          path={ROUTES.home}
          element={
            <PublicLayout currentRole={currentRole}>
              <LandingPage />
            </PublicLayout>
          }
        />

        <Route
          path={ROUTES.discover}
          element={
            <PublicLayout currentRole={currentRole}>
              <DiscoverPage
                opportunities={opportunities}
                savedIds={savedIds}
                onToggleSave={handleToggleSave}
              />
            </PublicLayout>
          }
        />

        <Route
          path="/opportunities/:id"
          element={
            <OpportunityDetailsPage
              opportunities={opportunities}
              savedIds={savedIds}
              isAuthenticated={isAuthenticated}
              onToggleSave={handleToggleSave}
              onExpressInterest={handleExpressInterest}
            />
          }
        />

        <Route
          path={ROUTES.howItWorks}
          element={
            <PublicLayout currentRole={currentRole}>
              <HowItWorksPage />
            </PublicLayout>
          }
        />

        <Route
          path={ROUTES.about}
          element={
            <PublicLayout currentRole={currentRole}>
              <AboutPage />
            </PublicLayout>
          }
        />

        <Route
          path={ROUTES.pricing}
          element={
            <PublicLayout currentRole={currentRole}>
              <PricingPage
                currentPlan={activeUser.plan}
                currentRole={currentRole}
                isAuthenticated={isAuthenticated}
                authHydrating={authHydrating}
                onSelectPlan={handleSelectPlan}
                onPlanVerified={handlePlanVerified}
              />
            </PublicLayout>
          }
        />

        {/* AUTHENTICATION SUITE */}
        <Route
          path={ROUTES.login}
          element={
            <LoginPage currentRole={currentRole} onAuthSuccess={handleAuthSuccess} />
          }
        />
        <Route
          path={ROUTES.register}
          element={
            <RegisterPage currentRole={currentRole} onAuthSuccess={handleAuthSuccess} />
          }
        />
        <Route
          path={ROUTES.forgotPassword}
          element={<ForgotPasswordPage currentRole={currentRole} />}
        />
        <Route
          path={ROUTES.resetPassword}
          element={<ResetPasswordPage currentRole={currentRole} />}
        />
        <Route
          path={ROUTES.verifyEmail}
          element={<VerifyEmailPage currentRole={currentRole} />}
        />
        <Route
          path={ROUTES.authCallback}
          element={
            <AuthCallbackPage currentRole={currentRole} onAuthSuccess={handleAuthSuccess} />
          }
        />

        {/* PUBLIC UTILITY & EVALUATION WORKSPACE */}
        <Route
          path={ROUTES.aiAnalysis}
          element={
            <AIAnalysisWorkspacePage
              opportunities={opportunities}
              onUpdateAnalysis={handleUpdateAnalysis}
              onUpdateOpportunity={handleUpdateOpportunity}
            />
          }
        />

        <Route
          path={ROUTES.shared}
          element={
            <SharedScreensPage
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((prev) => !prev)}
            />
          }
        />

        {/* PROTECTED WORKSPACE ROUTES (Never publicly exposed) */}
        <Route
          path={ROUTES.owner}
          element={
            <ProtectedRoute currentRole={currentRole} allowedRoles={['owner', 'admin']} isLoading={authHydrating}>
              <OwnerDashboardPage
                user={userProfiles.owner}
                currentUserId={currentUserId}
                opportunities={opportunities}
                interestRequests={interestRequests}
                connectionsCount={conversations.length}
                darkMode={darkMode}
                onToggleDarkMode={() => setDarkMode((prev) => !prev)}
                onAddOpportunity={handleAddOpportunity}
                onUpdateInterestStatus={handleUpdateInterestStatus}
                onUpdateProfile={(updates) => handleUpdateProfile('owner', updates)}
                onUploadAvatar={(file) => handleUploadAvatar('owner', file)}
                onSwitchRole={handleSwitchRole}
                onLogout={handleLogout}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path={ROUTES.investor}
          element={
            <ProtectedRoute currentRole={currentRole} allowedRoles={['investor', 'admin']} isLoading={authHydrating}>
              <InvestorDashboardPage
                user={userProfiles.investor}
                opportunities={opportunities}
                savedIds={savedIds}
                interestRequests={interestRequests}
                darkMode={darkMode}
                onToggleDarkMode={() => setDarkMode((prev) => !prev)}
                onUpdatePreferences={handleUpdatePreferences}
                onToggleSave={handleToggleSave}
                onUpdateProfile={(updates) => handleUpdateProfile('investor', updates)}
                onUploadAvatar={(file) => handleUploadAvatar('investor', file)}
                onSwitchRole={handleSwitchRole}
                onLogout={handleLogout}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path={ROUTES.scout}
          element={
            <ProtectedRoute currentRole={currentRole} allowedRoles={['scout', 'admin']} isLoading={authHydrating}>
              <ScoutDashboardPage
                user={userProfiles.scout}
                opportunities={opportunities}
                darkMode={darkMode}
                onToggleDarkMode={() => setDarkMode((prev) => !prev)}
                onUpdateProfile={(updates) => handleUpdateProfile('scout', updates)}
                onUploadAvatar={(file) => handleUploadAvatar('scout', file)}
                onSwitchRole={handleSwitchRole}
                onLogout={handleLogout}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path={ROUTES.admin}
          element={
            <ProtectedRoute currentRole={currentRole} allowedRoles={['admin']} isLoading={authHydrating}>
              <AdminDashboardPage
                user={userProfiles.admin}
                opportunities={opportunities}
                platformUsers={platformUsers}
                darkMode={darkMode}
                onToggleDarkMode={() => setDarkMode((prev) => !prev)}
                onUpdateVerification={handleUpdateVerification}
                onToggleUserStatus={handleToggleUserStatus}
                onUpdateProfile={(updates) => handleUpdateProfile('admin', updates)}
                onUploadAvatar={(file) => handleUploadAvatar('admin', file)}
                onSwitchRole={handleSwitchRole}
                onLogout={handleLogout}
              />
            </ProtectedRoute>
          }
        />

        <Route
          path={ROUTES.messages}
          element={
            <ProtectedRoute currentRole={currentRole} isLoading={authHydrating}>
              <MessagesPage
                currentRole={currentRole}
                conversations={conversations}
                activeConversationId={activeConversationId}
                onSelectConversation={setActiveConversationId}
                onSendMessage={handleSendMessage}
                opportunities={opportunities}
                onCreateConversation={handleCreateConversation}
              />
            </ProtectedRoute>
          }
        />

        {/* FALLBACK 404 ROUTE */}
        <Route
          path="*"
          element={
            <PublicLayout currentRole={currentRole}>
              <main className="flex-1 flex items-center justify-center px-6 py-20">
                <section className="max-w-lg w-full bg-white dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-10 text-center flex flex-col items-center gap-4 shadow-sm">
                  <p className="font-headline text-display-lg text-gold-accent tabular-nums">404</p>
                  <h1 className="font-headline text-headline-sm text-charcoal dark:text-dark-on-surface">
                    Page Not Found
                  </h1>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    The page you requested could not be found on OpportunityScout.
                  </p>
                  <div className="flex flex-wrap justify-center gap-3 pt-2">
                    <Link to={ROUTES.home}>
                      <Button variant="primary" size="md">
                        Return Home
                      </Button>
                    </Link>
                    <Link to={ROUTES.discover}>
                      <Button variant="outline" size="md">
                        Explore Opportunities
                      </Button>
                    </Link>
                  </div>
                </section>
              </main>
            </PublicLayout>
          }
        />
      </Routes>
    </>
  );
}
