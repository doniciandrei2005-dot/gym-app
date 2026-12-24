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
    const on = (e: Event) => setS((x) => (x ? deepMerge(x, (e as CustomEvent).detail) : x));
    addEventListener('gym:settings', on);
    return () => removeEventListener('gym:settings', on);
  }, []);
  return s;
}

/** Saves a change to this user's settings (merged into what is stored). Needs a connection. */
// Saves run one after another: each reads, merges and writes the whole row, so two at once
// (e.g. the game's weekly save while you edit a number) would otherwise lose one change.
let queue: Promise<unknown> = Promise.resolve();
export function saveSettings(change: Record<string, unknown>): Promise<void> {
  const run = queue.then(() => writeSettings(change));
  queue = run.catch(() => {});
  return run;
}

/** Like saveSettings, and every open screen uses the change at once. Not for values a screen saves by itself in the background. */
export function saveSettingsLive(change: Record<string, unknown>): Promise<void> {
  dispatchEvent(new CustomEvent('gym:settings', { detail: change }));
  return saveSettings(change);
}

async function writeSettings(change: Record<string, unknown>): Promise<void> {
  const sb = supabase!;
  const { data, error } = await sb.from('user_settings').select('id,settings').is('deleted_at', null).maybeSingle();
  if (error) throw error;
  const settings = deepMerge((data?.settings ?? {}) as Record<string, unknown>, change);
  const res = data ? await sb.from('user_settings').update({ settings }).eq('id', data.id) : await sb.from('user_settings').insert({ settings });
  if (res.error) throw res.error;
}
