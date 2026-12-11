import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IMAGES } from '../data/seed';
import { AccountRole, Opportunity, PlatformUser, UserProfile, VerificationStatus } from '../types';
import { ROUTES } from '../lib/constants';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import { DashboardSidebar, SidebarNavItem } from '../components/DashboardSidebar';
import { ProfileSettingsPanel, ProfileUpdatePayload } from '../components/ProfileSettingsPanel';

interface AdminDashboardPageProps {
  user: UserProfile;
  currentUserId?: string | null;
  opportunities: Opportunity[];
  platformUsers: PlatformUser[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onUpdateVerification: (oppId: string, status: VerificationStatus) => void;
  onToggleUserStatus: (userId: string) => void;
  onUpdateProfile: (updates: ProfileUpdatePayload) => Promise<void>;
  onUploadAvatar: (file: File) => Promise<string>;
  onSwitchRole: (role: AccountRole) => void;
  onLogout: () => void;
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  user,
  currentUserId = null,
  opportunities,
  platformUsers,
  darkMode,
  onToggleDarkMode,
  onUpdateVerification,
  onToggleUserStatus,
  onUpdateProfile,
  onUploadAvatar,
  onSwitchRole,
  onLogout,
}) => {
  const navigate = useNavigate();
  const liveSupabase = isLiveSupabaseEnabled();
  const [activeNav, setActiveNav] = useState('overview');
  const [userSearch, setUserSearch] = useState('');

  const pendingQueue = opportunities.filter((o) => o.verification !== 'Verified');
  const verifiedCount = opportunities.filter((o) => o.verification === 'Verified').length;

  const navItems: SidebarNavItem[] = [
    { id: 'overview', label: 'Overview', icon: 'dashboard' },
    { id: 'users', label: 'User Management', icon: 'group' },
    { id: 'opportunities', label: 'Opportunity Management', icon: 'business_center' },
    { id: 'review-queue', label: 'Review Queue', icon: 'rate_review', badge: pendingQueue.length },
    { id: 'moderation', label: 'Moderation', icon: 'shield' },
    { id: 'analytics', label: 'Reports & Analytics', icon: 'bar_chart' },
    { id: 'settings', label: 'Platform Settings', icon: 'settings' },
    { id: 'profile', label: 'Admin Profile', icon: 'admin_panel_settings' },
  ];

  const filteredUsers = platformUsers.filter(
    (u) =>
      !userSearch.trim() ||
      u.name.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.email.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.location.toLowerCase().includes(userSearch.toLowerCase())
  );

  return (
    <DashboardSidebar
      roleLabel="Admin Navigation"
      role="admin"
      navItems={navItems}
      activeItem={activeNav}
      onSelectItem={setActiveNav}
      onSwitchRole={onSwitchRole}
      onLogout={onLogout}
    >
      {activeNav === 'overview' && (
        <>
          <header>
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              Platform Overview
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant mt-1">
              {liveSupabase
                ? 'Protected administrator governance workspace connected to live platform records.'
                : 'Protected governance workspace (preview mode using local sample records).'}
            </p>
          </header>

          {/* 4 KPI Cards */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-5 flex flex-col gap-1 h-full">
              <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {platformUsers.length}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {liveSupabase ? 'Registered Users' : 'Sample Users'}
              </p>
            </article>
            <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-5 flex flex-col gap-1 h-full">
              <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {opportunities.length}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {liveSupabase ? 'Total Opportunities' : 'Sample Listings'}
              </p>
            </article>
            <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-5 flex flex-col gap-1 h-full">
              <p className="font-headline text-headline-lg text-light-primary dark:text-dark-primary tabular-nums">
                {pendingQueue.length}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">In Review Queue</p>
            </article>
            <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-5 flex flex-col gap-1 h-full">
              <p className="font-headline text-headline-lg text-success tabular-nums">
                {liveSupabase ? verifiedCount : 'Preview'}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {liveSupabase ? 'Verified Listings' : 'Local Mode'}
              </p>
            </article>
          </section>

          {/* Chart + Recent Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <section className="lg:col-span-7 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
              <h2 className="font-body text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Platform Activity
              </h2>
              <div className="w-full h-52 flex flex-col justify-between">
                <svg
                  viewBox="0 0 500 160"
                  className="w-full h-40 overflow-visible"
                  role="img"
                  aria-label="Platform activity from January to June"
                >
                  <defs>
                    <linearGradient id="goldArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#C29346" stopOpacity="0.35" />
                      <stop offset="100%" stopColor="#C29346" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M 0 130 C 45 125, 65 95, 100 95 C 135 95, 165 115, 200 105 C 235 95, 265 65, 300 75 C 335 85, 365 110, 400 70 C 435 30, 470 25, 500 20 L 500 150 L 0 150 Z"
                    fill="url(#goldArea)"
                  />
                  <path
                    d="M 0 130 C 45 125, 65 95, 100 95 C 135 95, 165 115, 200 105 C 235 95, 265 65, 300 75 C 335 85, 365 110, 400 70 C 435 30, 470 25, 500 20"
                    fill="none"
                    stroke="#8A6320"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="flex justify-between text-body-sm text-light-on-surface-variant px-1">
                  <span>Jan</span>
                  <span>Feb</span>
                  <span>Mar</span>
                  <span>Apr</span>
                  <span>May</span>
                  <span>Jun</span>
                </div>
              </div>
            </section>

            <section className="lg:col-span-5 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
              <h2 className="font-body text-title-lg text-light-on-surface dark:text-dark-on-surface">
                Recent Activity
              </h2>
              <div className="flex flex-col divide-y divide-light-outline-variant">
                <button
                  type="button"
                  onClick={() => setActiveNav('users')}
                  className="py-3 flex items-center gap-3 text-left hover:bg-light-surface-container-low px-2 rounded cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">person_add</span>
                  <span className="font-body text-body-md">New user registration</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNav('review-queue')}
                  className="py-3 flex items-center gap-3 text-left hover:bg-light-surface-container-low px-2 rounded cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">edit_document</span>
                  <span className="font-body text-body-md">Opportunity update</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate(ROUTES.messages)}
                  className="py-3 flex items-center gap-3 text-left hover:bg-light-surface-container-low px-2 rounded cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[20px] text-light-primary" aria-hidden="true">handshake</span>
                  <span className="font-body text-body-md">Connection request</span>
                </button>
              </div>
            </section>
          </div>
        </>
      )}

      {activeNav === 'review-queue' && (
        <section className="flex flex-col gap-5">
          <h1 className="font-headline text-headline-lg">Verification Review Queue</h1>
          {pendingQueue.length === 0 ? (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 text-center">
              <p className="text-title-md">All submitted opportunities have been verified.</p>
            </div>
          ) : (
            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md divide-y divide-light-outline-variant">
              {pendingQueue.map((opp) => (
                <div key={opp.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="max-w-xl">
                    <h2 className="text-title-md">{opp.title}</h2>
                    <p className="text-body-sm text-light-on-surface-variant">
                      {opp.ownerName} · {opp.sector} · {opp.location} · Status: {opp.verification}
                    </p>
                    <p className="text-body-md mt-1">{opp.shortDescription}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateVerification(opp.id, 'Verified')}
                      className="px-4 py-2 rounded bg-success text-on-success text-label-lg cursor-pointer"
                    >
                      Approve &amp; Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateVerification(opp.id, 'Needs Info')}
                      className="px-4 py-2 rounded border border-light-outline-variant text-label-lg cursor-pointer"
                    >
                      Request Info
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeNav === 'users' && (
        <section className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="font-headline text-headline-lg">User Management</h1>
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Filter users..."
              className="px-3.5 py-2 rounded bg-light-surface-container-lowest border border-light-outline-variant text-body-md"
            />
          </div>
          <div className="overflow-x-auto bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant text-body-md">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-light-surface-container-low">
                    <td className="py-3 px-4">
                      <p className="font-semibold">{u.name}</p>
                      <p className="text-body-sm text-light-on-surface-variant">{u.email}</p>
                    </td>
                    <td className="py-3 px-4 capitalize">{u.role}</td>
                    <td className="py-3 px-4">{u.location}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-semibold ${
                          u.status === 'Active'
                            ? 'text-success'
                            : u.status === 'Pending Verification'
                            ? 'text-warning'
                            : 'text-light-error'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {currentUserId && u.id === currentUserId ? (
                        <span className="px-3 py-1.5 rounded border border-light-outline-variant text-label-md text-light-on-surface-variant inline-block">
                          Current Admin
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onToggleUserStatus(u.id)}
                          className="px-3 py-1.5 rounded border border-light-outline-variant text-label-md cursor-pointer"
                        >
                          {u.status === 'Active' ? 'Suspend' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {(activeNav === 'opportunities' || activeNav === 'moderation' || activeNav === 'analytics') && (
        <section className="flex flex-col gap-5">
          <h1 className="font-headline text-headline-lg">
            {activeNav === 'opportunities'
              ? 'Opportunity Management'
              : activeNav === 'moderation'
              ? 'Moderation & Compliance'
              : 'Reports & Analytics'}
          </h1>
          <div className="overflow-x-auto bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-md">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                  <th className="py-3 px-4">Opportunity</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Verification</th>
                  <th className="py-3 px-4 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant text-body-md">
                {opportunities.map((opp) => (
                  <tr key={opp.id} className="hover:bg-light-surface-container-low">
                    <td className="py-3 px-4 font-semibold">{opp.title}</td>
                    <td className="py-3 px-4">{opp.category} · {opp.sector}</td>
                    <td className="py-3 px-4">{opp.location}</td>
                    <td className="py-3 px-4">
                      <span className={opp.verification === 'Verified' ? 'text-success font-semibold' : 'text-warning font-semibold'}>
                        {opp.verification}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => navigate(ROUTES.opportunityDetails(opp.id))}
                        className="px-3 py-1.5 rounded border border-light-outline-variant text-label-md cursor-pointer"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {(activeNav === 'settings' || activeNav === 'profile') && (
        <ProfileSettingsPanel
          title={activeNav === 'profile' ? 'Administrator Profile' : 'Platform Settings'}
          user={user}
          fallbackAvatar={IMAGES.ownerPortrait}
          darkMode={darkMode}
          onToggleDarkMode={onToggleDarkMode}
          onUpdateProfile={onUpdateProfile}
          onUploadAvatar={onUploadAvatar}
        />
      )}
    </DashboardSidebar>
  );
};
