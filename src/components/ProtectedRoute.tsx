import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AccountRole } from '../types';
import { ROUTES } from '../lib/constants';

interface ProtectedRouteProps {
  currentRole: AccountRole | null;
  allowedRoles?: AccountRole[];
  children: React.ReactNode;
}

/**
 * Route guard protecting private workspace routes (/owner, /investor, /admin, /scout, /messages).
 * Unauthenticated visitors are redirected to /login so protected workspaces are never publicly exposed.
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  currentRole,
  allowedRoles,
  children,
}) => {
  const location = useLocation();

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
