import type { Session } from '@supabase/supabase-js';

/**
 * How the last person signed in on this device: with a password (clients and staff) or with an
 * emailed code (Business Club members). It decides which page opens first when nobody is signed in.
 * Only this word is kept, never an email or a password.
 */
export type SignInWay = 'password' | 'code';

const KEY = 'maisarah_sign_in_way';

export function rememberSignInWay(way: SignInWay) {
  try { localStorage.setItem(KEY, way); } catch { /* private mode: the Club page opens first */ }
}

export function lastSignInWay(): SignInWay | null {
  try {
    const way = localStorage.getItem(KEY);
    return way === 'password' || way === 'code' ? way : null;
  } catch {
    return null;
  }
}

/** Removes what this browser remembers about the account: its role, portals and kind of client */
export function forgetAccountDetails() {
  try {
    ['app_user_role', 'app_user_primary_role', 'app_user_secondary_roles', 'app_user_dept', 'app_user_extra_depts',
      'maisarah_client_kind', // set by useClientAccount
    ].forEach(key => localStorage.removeItem(key));
  } catch { /* private mode: nothing was kept */ }
}

/** For people who were already signed in before this was kept: the session itself says how they signed in */
export function rememberWayOfSession(session: Session | null) {
  if (!session || lastSignInWay()) return;
  try {
    const part = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const methods: { method?: string }[] = JSON.parse(atob(part)).amr || [];
    rememberSignInWay(methods.some(m => m.method === 'password') ? 'password' : 'code');
  } catch { /* unreadable: nothing is remembered */ }
}
