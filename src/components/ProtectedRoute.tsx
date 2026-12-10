import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AccountRole } from '../types';
import { ROUTES } from '../lib/constants';
import { getDashboardPathForRole } from '../services/supabaseData';

export interface AccessDeniedNavigationState {
  accessDenied?: {
    attemptedPath: string;
    currentRole: AccountRole;
  };
}

interface ProtectedRouteProps {
  currentRole: AccountRole | null;
  allowedRoles?: AccountRole[];
  isLoading?: boolean;
  children: React.ReactNode;
}

/**
 * Route guard protecting private workspace routes (/owner, /investor, /admin, /messages).
 * Waits for initial Supabase authentication hydration before redirecting so browser refreshes
 * and deep links preserve signed-in sessions cleanly.
 * Unauthorized roles are redirected to their own dashboard with an explicit access-restricted
 * notice (never silently dumped to /).
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  currentRole,
  allowedRoles,
  isLoading = false,
  children,
}) => {
  const location = useLocation();

  if (isLoading && !currentRole) {
    return (
      <main className="min-h-screen bg-cream dark:bg-dark-surface flex items-center justify-center px-6">
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 text-center"
        >
          <div className="w-8 h-8 rounded-full border-2 border-gold-accent border-t-transparent animate-spin" />
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Restoring your workspace session...
          </p>
        </div>
      </main>
    );
  }

  if (!currentRole) {
    const fullPath = `${location.pathname}${location.search}`;
    return (
      <Navigate
        to={`${ROUTES.login}?redirect=${encodeURIComponent(fullPath)}`}
        state={{ from: fullPath, authRequired: true }}
        replace
      />
    );
  }

  if (allowedRoles && !allowedRoles.includes(currentRole)) {
    const fallbackRoute = getDashboardPathForRole(currentRole);
    const deniedState: AccessDeniedNavigationState = {
      accessDenied: {
        attemptedPath: location.pathname,
        currentRole,
      },
    };
    return <Navigate to={fallbackRoute} state={deniedState} replace />;
  }

  return <>{children}</>;
};
