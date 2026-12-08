import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AccountRole, Opportunity, UserProfile } from '../types';
import { ROUTES } from '../lib/constants';
import { DashboardSidebar, SidebarNavItem } from '../components/DashboardSidebar';

interface ScoutDashboardPageProps {
  user: UserProfile;
  opportunities: Opportunity[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSwitchRole: (role: AccountRole) => void;
  onLogout: () => void;
}

export const ScoutDashboardPage: React.FC<ScoutDashboardPageProps> = ({
  user,
  opportunities,
  darkMode,
  onToggleDarkMode,
  onSwitchRole,
  onLogout,
}) => {
  const navigate = useNavigate();
  const [activeNav, setActiveNav] = useState('overview');

  const navItems: SidebarNavItem[] = [
    { id: 'overview', label: 'Scout Overview', icon: 'dashboard' },
    { id: 'pipeline', label: 'Regional Pipeline', icon: 'travel_explore', badge: opportunities.length },
    { id: 'ai-review', label: 'AI Analysis', icon: 'psychology' },
    { id: 'profile', label: 'Scout Profile', icon: 'person' },
  ];

  const handleSelectNav = (id: string) => {
    if (id === 'ai-review') {
      navigate(`${ROUTES.aiAnalysis}?opportunity=${opportunities[0]?.id ?? ''}`);
      return;
    }
    setActiveNav(id);
  };

  return (
    <DashboardSidebar
      roleLabel="Scout Navigation"
      role="scout"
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
              <h1 className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface">
                Opportunity Scout Workspace
              </h1>
              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Protected sourcing and field verification workspace for {user.name}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(ROUTES.discover)}
              className="px-4 py-2.5 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container text-label-lg cursor-pointer"
            >
              Browse Directory
            </button>
          </header>

          <section className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <article className="bg-white dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-5 flex flex-col gap-1">
              <p className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface tabular-nums">
                {opportunities.length}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">Tracked Sample Listings</p>
            </article>
            <article className="bg-white dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-5 flex flex-col gap-1">
              <p className="font-headline text-headline-lg text-gold-accent tabular-nums">
                {opportunities.filter((o) => o.verification === 'Pending Review').length}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">Awaiting Field Review</p>
            </article>
            <article className="bg-white dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-5 flex flex-col gap-1">
              <p className="font-headline text-headline-lg text-charcoal dark:text-dark-on-surface">
                {user.preferredLocations.join(', ')}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant">Assigned Coverage</p>
            </article>
          </section>

          <section className="bg-white dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-6 flex flex-col gap-4">
            <h2 className="font-body text-title-lg text-charcoal dark:text-dark-on-surface">
              Phase 1 Protected Architecture Note
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant leading-relaxed">
              This route (<code>/scout</code>) is protected behind authentication guards. Live scout assignment queues, document uploads, and Supabase RLS verification workflows will be activated in Phase 2.
            </p>
          </section>
        </>
      )}

      {activeNav === 'pipeline' && (
        <section className="flex flex-col gap-5">
          <h1 className="font-headline text-headline-lg">Regional Pipeline</h1>
          <div className="bg-white dark:bg-dark-surface-container border border-light-outline-variant rounded-md divide-y divide-light-outline-variant">
            {opportunities.map((opp) => (
              <div key={opp.id} className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-body text-title-md text-charcoal dark:text-dark-on-surface">{opp.title}</p>
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    {opp.category} · {opp.sector} · {opp.location} · {opp.verification}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(ROUTES.opportunityDetails(opp.id))}
                  className="px-4 py-2 rounded border border-light-outline-variant text-label-md hover:bg-light-surface-container-low cursor-pointer"
                >
                  Inspect Listing
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeNav === 'profile' && (
        <section className="max-w-xl bg-white dark:bg-dark-surface-container border border-light-outline-variant rounded-md p-8 flex flex-col gap-5">
          <h1 className="font-headline text-headline-md">Scout Profile</h1>
          <p className="text-body-md text-light-on-surface-variant">
            {user.name} · {user.organization} · {user.location}
          </p>
          <div className="pt-4 border-t border-light-outline-variant flex items-center justify-between">
            <span className="text-body-md">Appearance Theme</span>
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="px-4 py-2 rounded border border-light-outline-variant bg-light-surface-container-low text-label-lg cursor-pointer"
            >
              {darkMode ? 'Light Cream Mode' : 'Dark Charcoal Mode'}
            </button>
          </div>
        </section>
      )}
    </DashboardSidebar>
  );
};
