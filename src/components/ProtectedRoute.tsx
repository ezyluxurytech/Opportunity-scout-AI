import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AccountRole } from '../types';
import { ROUTES } from '../lib/constants';

interface ProtectedRouteProps {
  currentRole: AccountRole | null;
  allowedRoles?: AccountRole[];
  isLoading?: boolean;
  children: React.ReactNode;
}

/**
 * Route guard protecting private workspace routes (/owner, /investor, /admin, /scout, /messages).
 * Waits for initial Supabase authentication hydration before redirecting so browser refreshes
 * and deep links preserve signed-in sessions cleanly.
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
    return (
      <Navigate
        to={ROUTES.login}
        state={{ from: location.pathname, authRequired: true }}
        replace
      />
    );
  }

  if (allowedRoles && !allowedRoles.includes(currentRole)) {
    const fallbackRoute =
      currentRole === 'admin'
        ? ROUTES.admin
        : currentRole === 'investor'
        ? ROUTES.investor
        : currentRole === 'scout'
        ? ROUTES.scout
        : ROUTES.owner;

    return <Navigate to={fallbackRoute} replace />;
  }

  return <>{children}</>;
};
