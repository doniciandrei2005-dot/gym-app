import { useEffect, useState } from 'preact/hooks';
import { DEFAULTS, type Settings } from '../config/defaults';
import { deepMerge } from './merge';
import { supabase } from './supabase';

/** The user's settings merged over the defaults. Falls back to defaults if none are stored. */
export async function loadSettings(): Promise<Settings> {
  const { data, error } = await supabase!.from('user_settings').select('settings').is('deleted_at', null).maybeSingle();
  if (error) throw error;
  keep(data?.settings ?? {});
  return remember(data?.settings ?? {});
}

/** The settings in use while the app is open, so changing tabs doesn't wait for the database each time (0.78.1).
 *  The same object is given back while nothing changed: screens then don't work everything out again. */
let now: Settings | null = null;
let nowRaw = '';
function remember(raw: unknown): Settings {
  const s = JSON.stringify(raw);
  if (!now || s !== nowRaw) { now = deepMerge(DEFAULTS, raw); nowRaw = s; }
  return now;
}
/** Forgets them (signed out). */
export function forgetSettings() { now = null; nowRaw = ''; }

/** The last settings seen, for when there is no signal. Without them the app would fall back to the defaults. */
const COPY = 'gym:settings-copy';
const keep = (x: unknown) => { try { localStorage.setItem(COPY, JSON.stringify(x)); } catch { /* storage full: next time */ } };
export function savedSettings(): Settings | null {
  try { const x = JSON.parse(localStorage.getItem(COPY) || 'null'); return x ? deepMerge(DEFAULTS, x) : null; } catch { return null; }
}
/** Weak signal: show the phone's copy after this long; the real ones replace it when they arrive. */
const SLOW_MS = 2000;

export function useSettings(): Settings | null {
  const [s, setS] = useState<Settings | null>(() => now);
  useEffect(() => {
    const copy = () => setS((x) => x ?? savedSettings());
    if (!navigator.onLine) copy();
    const slow = setTimeout(copy, SLOW_MS);
    loadSettings().then(setS).catch(() => setS((x) => x ?? savedSettings() ?? DEFAULTS)).finally(() => clearTimeout(slow));
    const on = (e: Event) => setS((x) => (x ? deepMerge(x, (e as CustomEvent).detail) : x));
    addEventListener('gym:settings', on);
    return () => { clearTimeout(slow); removeEventListener('gym:settings', on); };
  }, []);
  return s;
}

/** Saves a change to this user's settings (merged into what is stored). Needs a connection. */
// Saves run one after another: each reads, merges and writes the whole row, so two at once
// (e.g. the game's weekly save while you edit a number) would otherwise lose one change.
let queue: Promise<unknown> = Promise.resolve();
export function saveSettings(change: Record<string, unknown>): Promise<void> {
  if (now) { now = deepMerge(now, change); nowRaw = ''; } // the next screen opened has it already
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
  keep(settings);
  remember(settings);
}
