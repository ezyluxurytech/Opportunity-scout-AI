import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { AccountRole } from '../types';
import { ROUTES } from '../lib/constants';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import { BrandLogo } from './BrandLogo';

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

  const handleRoleSwitch = (nextRole: AccountRole) => {
    onSwitchRole(nextRole);
    const target =
      nextRole === 'admin'
        ? ROUTES.admin
        : nextRole === 'investor'
        ? ROUTES.investor
        : nextRole === 'scout'
        ? ROUTES.scout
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
              <option value="scout">Opportunity Scout</option>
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

        <main className="flex-1 p-6 md:p-8 flex flex-col gap-8">{children}</main>
      </div>
    </div>
  );
};
