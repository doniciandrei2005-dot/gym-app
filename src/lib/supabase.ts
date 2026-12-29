import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  : null;
