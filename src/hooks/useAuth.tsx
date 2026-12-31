import React, { createContext, useContext, useEffect, useMemo, useState, useRef } from 'react';
import { forgetStoredSession, hasStoredSession, supabase } from '../lib/supabaseClient';
import { isAuthRetryableFetchError, type Session, type User } from '@supabase/supabase-js';
import { keepEventToBook } from '../utils/clubSignIn';
import { rememberWayOfSession } from '../utils/signInWay';

type AuthContextType = {
  session: Session | null;
  user: User | null;
  role: string | null;
  departmentId: string | null;
  secondaryRoles: string[];
  /** Departments the person "also works in" */
  extraDepartments: string[];
  loading: boolean;
  sessionReady: boolean;
  signOut: () => Promise<void>;
  switchPortal: (targetRole: string) => void;
  setActiveRole: (targetRole: string) => void;
};

/** Resolves when the internet comes back, or after a few seconds to try anyway */
const connectionOrPause = () => new Promise<void>(resolve => {
  const done = () => { clearTimeout(timer); window.removeEventListener('online', done); resolve(); };
  const timer = setTimeout(done, 3000);
  window.addEventListener('online', done);
});

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  role: null,
  departmentId: null,
  secondaryRoles: [],
  extraDepartments: [],
  loading: true,
  sessionReady: false,
  signOut: async () => {},
  switchPortal: () => {},
  setActiveRole: () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [authUser, setUser] = useState<User | null>(null);
  // The name saved on the profile. HR can change it while the person is signed in, and the
  // name inside the login data would stay old until the next sign-in.
  const [profileName, setProfileName] = useState<string | null>(null);
  const user = useMemo<User | null>(
    () => (authUser && profileName ? { ...authUser, user_metadata: { ...authUser.user_metadata, full_name: profileName } } : authUser),
    [authUser, profileName],
  );
  
  // Initialize role and department from localStorage if available to prevent UI flashes
  const [role, setRole] = useState<string | null>(() => localStorage.getItem('app_user_role'));
  const [departmentId, setDepartmentId] = useState<string | null>(() => localStorage.getItem('app_user_dept'));
  const [secondaryRoles, setSecondaryRoles] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('app_user_secondary_roles') || '[]');
    } catch {
      return [];
    }
  });
  
  const [extraDepartments, setExtraDepartments] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('app_user_extra_depts') || '[]');
    } catch {
      return [];
    }
  });

  // If we already have a cached role, start loading as false for instant 0ms render
  const [loading, setLoading] = useState<boolean>(() => !localStorage.getItem('app_user_role'));
  
  // Track whether the initial getSession() call has completed.
  const [sessionReady, setSessionReady] = useState(false);
  
  // Track if we are already fetching the role to avoid race conditions
  const isFetchingRole = useRef(false);

  useEffect(() => {
    let mounted = true;

    async function initializeAuth() {
      // 1. Initial session check (Supabase reads this instantly from its own localStorage)
      let { data: { session: initialSession }, error } = await supabase.auth.getSession();

      // The saved sign-in could not be renewed because of the connection: the person is still
      // signed in, so keep trying instead of showing a sign-in page
      while (mounted && error && isAuthRetryableFetchError(error) && hasStoredSession()) {
        await connectionOrPause();
        if (!mounted) return;
        ({ data: { session: initialSession }, error } = await supabase.auth.getSession());
      }

      if (!mounted) return;

      // The sign-in has ended (for example, the account was signed out): continue as signed out
      if (error) console.warn("Supabase session error:", error.message);

      if (initialSession) {
        setSession(initialSession);
        rememberWayOfSession(initialSession);
        setUser(initialSession.user);
        
        // Optimistically use cached role or metadata to speed up UI loading
        const cachedRole = localStorage.getItem('app_user_role');
        const metaRole = initialSession.user.user_metadata?.role;
        const immediateRole = cachedRole || metaRole;

        const cachedSec: string[] = (() => {
          try { return JSON.parse(localStorage.getItem('app_user_secondary_roles') || '[]'); } catch { return []; }
        })();
        const metaSecondary = Array.isArray(initialSession.user.user_metadata?.secondary_roles)
          ? initialSession.user.user_metadata.secondary_roles
          : [];
        // Only until the profile is read: it replaces this list
        const combinedInitialSec: string[] = cachedSec.length ? cachedSec : metaSecondary;
        if (combinedInitialSec.length > 0) {
          setSecondaryRoles(combinedInitialSec);
          localStorage.setItem('app_user_secondary_roles', JSON.stringify(combinedInitialSec));
        }

        if (immediateRole) {
          setRole(immediateRole);
          setSessionReady(true);
          setLoading(false); 
        }
        
        // Fetch fresh role in the background to verify without blocking UI
        fetchRole(initialSession.user, !immediateRole);
      } else {
        localStorage.removeItem('app_user_role');
        localStorage.removeItem('app_user_secondary_roles');
        setRole(null);
        setSecondaryRoles([]);
        setSessionReady(true);
        setLoading(false);
      }

      // 2. Listen for auth changes
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
        if (!mounted) return;

        setSession(session);
        setUser(session?.user || null);

        if (session?.user) {
          if (event === 'SIGNED_IN' || !role) {
            // Deferred on purpose: calling Supabase inside this listener can deadlock the client
            const signedInUser = session.user;
            setTimeout(() => {
              if (mounted) fetchRole(signedInUser, true);
            }, 0);
          }
        } else {
          localStorage.removeItem('app_user_role');
          localStorage.removeItem('app_user_secondary_roles');
          setRole(null);
          setSecondaryRoles([]);
          setLoading(false);
        }
      });

      return subscription;
    }

    const authSubscriptionPromise = initializeAuth();

    return () => {
      mounted = false;
      authSubscriptionPromise.then(sub => sub?.unsubscribe());
    };
  }, []);

  const fetchRole = async (currentUser: User, shouldSetLoading: boolean) => {
    if (isFetchingRole.current) return;
    isFetchingRole.current = true;

    if (shouldSetLoading && !role) {
      setLoading(true);
    }

    try {
      // Refresh live user metadata directly from server
      const { data: freshUserRes } = await supabase.auth.getUser();
      const liveUser = freshUserRes?.user || currentUser;

      // 4-second timeout safety for profiles query so UI never hangs indefinitely
      const fetchProfilePromise = supabase
        .from('profiles')
        .select('*')
        .eq('id', liveUser.id)
        .maybeSingle();

      const timeoutPromise = new Promise<{ data: null; error: any }>((_, reject) =>
        setTimeout(() => reject(new Error('Profile fetch timeout')), 4000)
      );

      const { data: profileData, error: profileErr } = await Promise.race([
        fetchProfilePromise,
        timeoutPromise
      ]) as any;

      if (profileErr) {
        console.warn('Profiles query notice:', profileErr.message);
      }
      
      // People deactivated by the manager may not use the portal. A client is never in the staff list
      const onlyClient = profileData?.role === 'client' && !profileData.secondary_roles?.length;
      if (profileData?.role !== 'manager' && !onlyClient) {
        const { data: blocked } = await supabase
          .from('hr_employees')
          .select('id')
          .eq('status', 'inactive')
          .or(`id.eq.${liveUser.id},email.eq."${(liveUser.email || '').toLowerCase()}"`)
          .limit(1);
        if (blocked?.length) {
          await supabase.auth.signOut(); // a deactivated person is signed out on every device
          await signOut();
          return;
        }
      }

      const cachedSec: string[] = (() => {
        try { return JSON.parse(localStorage.getItem('app_user_secondary_roles') || '[]'); } catch { return []; }
      })();
      const metaSec = Array.isArray(liveUser.user_metadata?.secondary_roles) ? liveUser.user_metadata.secondary_roles : [];
      const profileSec = Array.isArray(profileData?.secondary_roles) ? profileData.secondary_roles : null;
      // The profile is the current record. The login metadata and the browser copy can still
      // list a portal that the manager has since removed, so they are used only without a profile.
      const combinedSec: string[] = profileData
        ? profileSec ?? metaSec
        : Array.from(new Set([...metaSec, ...cachedSec]));

      setProfileName(profileData?.full_name?.trim() || null);

      if (profileData) {
        const extra: string[] = Array.isArray(profileData.extra_departments) ? profileData.extra_departments : [];
        setExtraDepartments(extra);
        localStorage.setItem('app_user_extra_depts', JSON.stringify(extra));
      }

      setSecondaryRoles(combinedSec);
      localStorage.setItem('app_user_secondary_roles', JSON.stringify(combinedSec));
        
      const primaryRole = profileData?.role || liveUser.user_metadata?.role || localStorage.getItem('app_user_primary_role') || 'client';
      localStorage.setItem('app_user_primary_role', primaryRole);

      // Validate cached role against authorized roles for this user
      const cachedRole = localStorage.getItem('app_user_role');
      const isAuthorized = cachedRole && (
        cachedRole === primaryRole || 
        combinedSec.includes(cachedRole) || 
        primaryRole === 'manager'
      );

      const activeRole = isAuthorized ? cachedRole : primaryRole;
      setRole(activeRole);
      localStorage.setItem('app_user_role', activeRole);

      // Extract and cache department
      const dept = profileData?.department_id || profileData?.dept || liveUser.user_metadata?.department_id || liveUser.user_metadata?.dept
        || (profileData ? null : localStorage.getItem('app_user_dept'));
      setDepartmentId(dept);
      if (dept) localStorage.setItem('app_user_dept', dept);
      else localStorage.removeItem('app_user_dept');
    } catch (err) {
      console.warn("Notice during user role fetch:", err);
      const fallbackRole = currentUser.user_metadata?.role || localStorage.getItem('app_user_role') || null;
      if (fallbackRole) {
        setRole(fallbackRole);
      }
    } finally {
      isFetchingRole.current = false;
      setSessionReady(true);
      setLoading(false);
    }
  };

  const setActiveRole = (targetRole: string) => {
    localStorage.setItem('app_user_role', targetRole);
    setRole(targetRole);
  };

  const switchPortal = (targetRole: string) => {
    localStorage.setItem('app_user_role', targetRole);
    setRole(targetRole);
    const portalRoutes: Record<string, string> = {
      accountant: '/accountant',
      employee: '/employee',
      department_head: '/hod/dashboard',
      hr: '/hr/dashboard',
      crm: '/crm/dashboard',
      sales: '/sales',
      manager: '/manager',
      client: '/client'
    };
    const targetPath = portalRoutes[targetRole] || '/';
    window.location.href = targetPath;
  };

  // Follow the person's own profile row, so a name changed by HR shows straight away
  const authUserId = authUser?.id;
  useEffect(() => {
    if (!authUserId) return;
    const channel = supabase
      .channel(`my-profile-${authUserId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${authUserId}` }, payload => {
        const next = (payload.new as { full_name?: string | null })?.full_name;
        setProfileName(next?.trim() || null);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [authUserId]);

  /** Signs out this device only; the person's other phones and computers stay signed in */
  const signOut = async () => {
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) forgetStoredSession(); // no connection: still signed out here
    } catch (error) {
      console.error("Error signing out from Supabase:", error);
    } finally {
      localStorage.removeItem('app_user_role');
      localStorage.removeItem('app_user_primary_role');
      localStorage.removeItem('app_user_secondary_roles');
      localStorage.removeItem('app_user_dept');
      localStorage.removeItem('app_user_extra_depts');
      localStorage.removeItem('maisarah_client_kind'); // set by useClientAccount
      keepEventToBook(); // an event chosen by this person is not booked for the next one
      setExtraDepartments([]);
      setProfileName(null);
      setSession(null);
      setUser(null);
      setRole(null);
      setDepartmentId(null);
      setSecondaryRoles([]);
      window.location.replace('/'); // the start page: password page, or the Business Club for members
    }
  };

  return (
    <AuthContext.Provider value={{ session, user, role, departmentId, secondaryRoles, extraDepartments, loading, sessionReady, signOut, switchPortal, setActiveRole }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  return useContext(AuthContext);
};
