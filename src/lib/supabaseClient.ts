import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables');
}

const REQUEST_TIMEOUT_MS = 20000;

/** fetch with a time limit, so a save can fail with a message instead of spinning forever. */
export const timedFetch: typeof fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  // File uploads and server functions can legitimately take longer
  if (url.includes('/storage/v1/') || url.includes('/functions/v1/')) return fetch(input, init);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  init?.signal?.addEventListener('abort', () => controller.abort());
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
};

// Configuration to mitigate NavigatorLockAcquireTimeoutError and handle session stability
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  global: { fetch: timedFetch },
  auth: {
    storageKey: 'maisarah-app-auth-token',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
    // Non-blocking lock handler to prevent orphaned browser locks (e.g. React StrictMode / unmounts)
    lock: async (_name, _acquireTimeout, fn) => {
      return await fn();
    },
  },
});
