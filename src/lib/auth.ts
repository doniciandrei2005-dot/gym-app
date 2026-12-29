import { useEffect, useState } from 'preact/hooks';
import type { Session } from '@supabase/supabase-js';
import { storedSession, supabase } from './supabase';
import { dropAnswers } from './netcache';
import { fast } from './guard';
import { forgetSettings } from './settings';

/** Current login session; undefined while loading, null when signed out. */
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(() => (fast() && storedSession()) || undefined);
  useEffect(() => {
    if (!supabase) {
      setSession(null);
      return;
    }
    // The app opens with the login kept on the phone. No session while it is still kept means it could not be renewed
    // (no signal): stay in, on the phone's copies. A refused or ended login is removed from the phone, and then you sign in.
    const set = (x: Session | null) => {
      const y = x ?? (fast() ? storedSession() : null);
      if (!y) { forgetSettings(); dropAnswers(); }
      setSession((old) => (y && old?.user.id === y.user.id ? old : y));
    };
    supabase.auth.getSession().then(({ data }) => set(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, x) => set(x));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}
