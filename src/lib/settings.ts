import { useEffect, useState } from 'preact/hooks';
import { DEFAULTS, type Settings } from '../config/defaults';
import { deepMerge } from './merge';
import { supabase } from './supabase';

/** The user's settings merged over the defaults. Falls back to defaults if none are stored. */
export async function loadSettings(): Promise<Settings> {
  const { data, error } = await supabase!.from('user_settings').select('settings').is('deleted_at', null).maybeSingle();
  if (error) throw error;
  return deepMerge(DEFAULTS, data?.settings ?? {});
}

export function useSettings(): Settings | null {
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    loadSettings().then(setS).catch(() => setS(DEFAULTS));
  }, []);
  return s;
}
