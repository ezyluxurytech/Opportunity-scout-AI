import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, ShieldAlert, X } from 'lucide-react';
import { AccountRole } from '../types';
import { ROUTES } from '../lib/constants';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import { BrandLogo } from './BrandLogo';
import type { AccessDeniedNavigationState } from './ProtectedRoute';

function formatRoleDisplayName(role: AccountRole): string {
  if (role === 'admin') return 'Administrator';
  if (role === 'investor') return 'Investor';
  return 'Opportunity Owner';
}

export interface SidebarNavItem {
  id: string;
  label: string;
  icon: string;
  badge?: number;
}

interface DashboardSidebarProps {
  roleLabel: string;
  role: AccountRole;
  navItems: SidebarNavItem[];
  activeItem: string;
  onSelectItem: (id: string) => void;
  onSwitchRole: (role: AccountRole) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export const DashboardSidebar: React.FC<DashboardSidebarProps> = ({
  roleLabel,
  role,
  navItems,
  activeItem,
  onSelectItem,
  onSwitchRole,
  onLogout,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const navState = (location.state as AccessDeniedNavigationState | null) ?? null;
  const [deniedNotice, setDeniedNotice] = useState<AccessDeniedNavigationState['accessDenied'] | null>(
    navState?.accessDenied ?? null
  );

  useEffect(() => {
    if (navState?.accessDenied) {
      setDeniedNotice(navState.accessDenied);
    }
  }, [navState?.accessDenied]);

  const handleRoleSwitch = (nextRole: AccountRole) => {
    onSwitchRole(nextRole);
    const target =
      nextRole === 'admin'
        ? ROUTES.admin
        : nextRole === 'investor'
        ? ROUTES.investor
        : ROUTES.owner;
    navigate(target);
    setMobileOpen(false);
  };

  const handleSignOut = () => {
    onLogout();
    navigate(ROUTES.login);
  };

  const sidebarContent = (
    <div className="w-64 min-h-full bg-charcoal text-cream flex flex-col justify-between shrink-0 p-5 border-r border-gold-accent/15">
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between px-1">
          <Link to={ROUTES.home} className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-accent rounded">
            <BrandLogo variant="dark" size="sm" />
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close sidebar"
            className="lg:hidden p-1.5 rounded text-sidebar-muted hover:text-cream cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav aria-label={roleLabel} className="flex flex-col gap-1">
          {navItems.map((item) => {
            const isActive = activeItem === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectItem(item.id);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-gold-accent text-white font-semibold'
                    : 'text-sidebar-muted hover:text-cream hover:bg-white/5'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="material-symbols-outlined text-[18px] shrink-0" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className="font-body text-body-md truncate">{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="font-mono text-label-sm px-1.5 py-0.5 rounded bg-gold-accent/25 text-cream tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-col gap-3 pt-4 border-t border-white/10">
        {(!isLiveSupabaseEnabled() || role === 'admin') && (
          <label className="flex flex-col gap-1 px-1">
            <span className="text-label-sm text-sidebar-muted">
              {isLiveSupabaseEnabled() ? 'Admin Workspace View' : 'Workspace Role (Preview)'}
            </span>
            <select
              aria-label="Switch workspace role"
              value={role}
              onChange={(e) => handleRoleSwitch(e.target.value as AccountRole)}
              className="w-full px-2.5 py-2 rounded bg-sidebar border border-white/15 text-cream text-body-sm focus:border-gold-accent outline-none"
            >
              <option value="owner">Opportunity Owner</option>
              <option value="investor">Investor</option>
              <option value="admin">Administrator</option>
            </select>
          </label>
        )}
        <Link
          to={ROUTES.discover}
          className="flex items-center gap-3 px-3 py-2 rounded text-sidebar-muted hover:text-cream hover:bg-white/5 text-body-md transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">travel_explore</span>
          <span>Public Directory</span>
        </Link>
        <button
          type="button"
          onClick={handleSignOut}
          className="flex items-center gap-3 px-3 py-2 rounded text-sidebar-muted hover:text-cream hover:bg-white/5 cursor-pointer transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span className="font-body text-body-md">Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex shrink-0">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="relative z-10 flex">{sidebarContent}</div>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
            className="flex-1 bg-black/50"
          />
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Bar */}
        <div className="lg:hidden flex items-center justify-between px-5 py-3 bg-charcoal text-cream border-b border-gold-accent/20">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className="w-10 h-10 rounded hover:bg-white/10 flex items-center justify-center cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Link to={ROUTES.home}>
            <BrandLogo variant="dark" size="sm" />
          </Link>
          <Link
            to={ROUTES.discover}
            className="text-body-sm text-gold-accent font-medium"
          >
            Discover
          </Link>
        </div>

        <main className="flex-1 p-6 md:p-8 flex flex-col gap-8">
          {deniedNotice && (
            <div
              role="alert"
              className="rounded-md bg-light-error-container border border-light-error/40 px-4 py-3.5 text-body-sm text-light-on-error-container flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Access restricted: Your{' '}
                  <strong className="font-semibold">
                    {formatRoleDisplayName(deniedNotice.currentRole)}
                  </strong>{' '}
                  account does not have permission to open{' '}
                  <strong className="font-mono">{deniedNotice.attemptedPath}</strong>. You have been
                  redirected to your assigned workspace.
                </span>
              </div>
              <button
                type="button"
                aria-label="Dismiss access notice"
                onClick={() => {
                  setDeniedNotice(null);
                  navigate(location.pathname, { replace: true, state: null });
                }}
                className="p-1 rounded hover:bg-black/5 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
};
