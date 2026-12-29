import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { fast } from './guard';
import { keepingFetch } from './netcache';

// Both values come from the hosting settings (Cloudflare Pages env vars) at build time.
// They are public by design; access to data is enforced by row-level security in the database.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

/** Address the iPhone Shortcut posts Health data to. */
export const healthEndpoint = url ? `${url}/rest/v1/rpc/health_ingest` : '';
/** Address the Health Auto Export app posts to (migration 0023). */
export const haeEndpoint = url ? `${url}/rest/v1/rpc/health_ingest_hae` : '';
/** Address the weekly backup Shortcut downloads everything from. */
export const backupEndpoint = url ? `${url}/rest/v1/rpc/backup_export` : '';
export const publishableKey = key ?? '';

export const supabaseConfigured = Boolean(url && key);

/** When the login could not be renewed (weak signal), the client would ask as a stranger and get empty lists back,
 *  or have a change refused. That counts as no signal instead: the phone's copies and waiting changes stay (0.79.0). */
const signedInFetch: typeof fetch = (input, init) => {
  const at = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (fast() && at.includes('/rest/v1/') && new Headers(init?.headers).get('authorization') === `Bearer ${key}` && storedSession()) return Promise.reject(new TypeError('Failed to fetch'));
  return fetch(input, init);
};

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      global: { fetch: keepingFetch(signedInFetch) },
    })
  : null;

/** The login kept on this phone, if there is one: known at once, while the client may first renew it over the network. */
export function storedSession(): Session | null {
  if (!url) return null;
  try {
    const x = JSON.parse(localStorage.getItem(`sb-${new URL(url).hostname.split('.')[0]}-auth-token`) || 'null');
    return x?.user?.id && x.refresh_token ? x as Session : null;
  } catch { return null; }
}
