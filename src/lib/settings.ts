import { useEffect, useState } from 'preact/hooks';
import { DEFAULTS, type Settings } from '../config/defaults';
import { deepMerge } from './merge';
import { fast } from './guard';
import { supabase } from './supabase';

/** The user's settings merged over the defaults. Falls back to defaults if none are stored. */
export async function loadSettings(): Promise<Settings> {
  const before = saves;
  const { data, error } = await supabase!.from('user_settings').select('settings').is('deleted_at', null).maybeSingle();
  if (error) throw error;
  if (now && (before !== saves || saving)) return now; // you changed something meanwhile: this answer is older
  const raw = data?.settings ?? {};
  const other = now && nowRaw && stable(raw) !== nowRaw;
  keep(raw);
  const s = remember(raw);
  // Changed elsewhere (the coach, another device): screens that opened with the phone's copy start again with these,
  // so they can't save an older layout over them.
  if (other) dispatchEvent(new Event('gym:settings-new'));
  return s;
}

/** The settings in use while the app is open, so changing tabs doesn't wait for the database each time (0.78.1).
 *  The same object is given back while nothing changed: screens then don't work everything out again. */
/** The same text for the same settings: the database gives the keys back in its own order. */
export const stable = (x: unknown): string => JSON.stringify(x, (_k, v) =>
  (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
let saves = 0, saving = 0;
let now: Settings | null = null;
let nowRaw = '';
function remember(raw: unknown): Settings {
  const s = stable(raw);
  if (!now || s !== nowRaw) { now = deepMerge(DEFAULTS, raw); nowRaw = s; }
  return now;
}
/** Forgets them (signed out). */
export function forgetSettings() { now = null; nowRaw = ''; try { localStorage.removeItem(COPY); } catch { /* private mode */ } }

/** The last settings seen, for when there is no signal. Without them the app would fall back to the defaults. */
const COPY = 'gym:settings-copy';
const keep = (x: unknown) => { try { localStorage.setItem(COPY, JSON.stringify(x)); } catch { /* storage full: next time */ } };
export function savedSettings(): Settings | null {
  try { const x = JSON.parse(localStorage.getItem(COPY) || 'null'); return x ? now ?? remember(x) : null; } catch { return null; }
}
export function useSettings(): Settings | null {
  // The phone's copy shows at once (0.79.0); the database's settings replace it when they arrive.
  const [s, setS] = useState<Settings | null>(() => now ?? (fast() ? savedSettings() : null));
  useEffect(() => {
    // With the speed-ups off (lib/guard.ts) it waits for the database, up to 2 s on a weak signal.
    const copy = () => setS((x) => x ?? savedSettings());
    if (!navigator.onLine) copy();
    const slow = setTimeout(copy, 2000);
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
  saves++; saving++;
  const run = queue.then(() => writeSettings(change)).finally(() => { saving--; });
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
