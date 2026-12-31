import React, { useEffect } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import SessionLoading from './auth/SessionLoading';
import { failedClubLinkTarget } from '../utils/clubSignIn';
import { isClubSite } from '../utils/site';
import { isStaffAccount } from '../utils/staffAccount';

/** Staff accounts are not used on the Club address: they are signed out there (not on the app address) */
const StaffOffClub = () => {
  const { user, signOut } = useAuth();
  const userId = user?.id;
  useEffect(() => {
    void isStaffAccount(userId).then(staff => { if (staff) void signOut(); });
  }, [userId]);
  return <SessionLoading />;
};

interface ProtectedRouteProps {
  allowedRoles?: string[];
}

export const ProtectedRoute = ({ allowedRoles }: ProtectedRouteProps) => {
  const { session, role, secondaryRoles, loading, sessionReady, setActiveRole } = useAuth();

  // CRITICAL: Wait until the initial session check is fully complete.
  // Without this, on page refresh session is null while getSession() is still
  // resolving, causing a premature redirect to /login.
  if (!sessionReady || (loading && !role)) {
    return <SessionLoading />;
  }

  // Not logged in (only after session is confirmed resolved)
  if (!session) {
    // An emailed club link that could not sign in: members have no password, so not to /login
    return <Navigate to={failedClubLinkTarget() || (isClubSite ? '/' : '/login')} replace />;
  }

  // Check if current role OR any secondary role satisfies allowedRoles (or user is manager)
  const isManager = role === 'manager' || (secondaryRoles && secondaryRoles.includes('manager'));
  const userRoles = [role, ...(secondaryRoles || [])].filter(Boolean) as string[];
  if (isClubSite && userRoles.some(r => r !== 'client')) return <StaffOffClub />;
  const matchingRole = allowedRoles?.find(r => userRoles.includes(r));
  const isAuthorized = !allowedRoles || isManager || !!matchingRole;

  // Logged in but role not allowed
  if (!isAuthorized) {
    // Redirect to a dashboard based on their actual role
    if (role === 'manager') return <Navigate to="/manager" replace />;
    if (role === 'hr') return <Navigate to="/hr/dashboard" replace />;
    if (role === 'crm') return <Navigate to="/crm/dashboard" replace />;
    if (role === 'accountant') return <Navigate to="/accountant" replace />;
    if (role === 'employee') return <Navigate to="/employee" replace />;
    if (role === 'client') return <Navigate to="/client" replace />;
    if (role === 'department_head') return <Navigate to="/hod/dashboard" replace />;
    if (role === 'sales') return <Navigate to="/sales" replace />;
    
    return <div className="p-8 text-center text-red-600 font-bold">Unauthorized Access</div>;
  }

  // If currently active role is not in allowedRoles but matching secondary role is, auto-sync active role
  if (allowedRoles && role && !allowedRoles.includes(role) && matchingRole && matchingRole !== role) {
    setActiveRole(matchingRole);
  }

  // Logged in and authorized
  return <Outlet />;
};
