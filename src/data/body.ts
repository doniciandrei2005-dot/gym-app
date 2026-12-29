// Loads what Body and Today need (weigh-ins, trips, party days, recovery mornings) and keeps a copy on the phone.
import { useKept } from '../lib/keep';
import { supabase } from '../lib/supabase';
import { addDays, localDate } from '../lib/dates';
import type { WeighInRow, Trip } from '../rules/weight';
import type { RecoveryDay } from '../rules/recovery';
import { withPending } from './outbox';
import { all } from './training';
import { refreshAnswers } from '../lib/netcache';

export interface RecoveryRow extends RecoveryDay { id: string; sleep_start?: string | null; sleep_end?: string | null }
export interface BodyData {
  loadedAt: number;
  userId: string;
  weighIns: WeighInRow[];
  trips: (Trip & { id: string; place: string | null })[];
  partyDates: string[];
  recovery: RecoveryRow[];
  /** One number per day per extra Health metric (health_daily, 0028): active_kcal, resp_rate, vo2max... */
  daily?: DailyRow[];
}
export interface DailyRow { date: string; metric: string; value: number }

const KEY = 'gym:body-cache';
const DAYS = 180;

export function cachedBody(): BodyData | null {
  try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); return d ? sameMornings(d) : null; } catch { return null; }
}
/** Gives back the lists of mornings, trips and party days already in use while they are equal, so the verdicts worked
 *  out for them (rules/recovery.ts keeps them per list) serve every screen (0.79.0). These lists are never edited in place. */
let mornings: { raw: string; d: Pick<BodyData, 'recovery' | 'trips' | 'partyDates'> } | null = null;
function sameMornings(d: BodyData): BodyData {
  const part = { recovery: d.recovery, trips: d.trips, partyDates: d.partyDates }, raw = JSON.stringify(part);
  if (mornings?.raw !== raw) mornings = { raw, d: part };
  return { ...d, ...mornings.d };
}
export function storeBody(d: BodyData) { localStorage.setItem(KEY, JSON.stringify(d)); }

const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));

/** All daily Health numbers; empty before migration 0028. */
async function loadDaily(since: string): Promise<DailyRow[]> {
  try {
    const rows = await all<{ date: string; metric: string; value: unknown }>((from, to) => supabase!.from('health_daily').select('date,metric,value').gte('date', since).order('date').order('metric').range(from, to));
    return rows.map((x) => ({ date: x.date, metric: x.metric, value: Number(x.value) }));
  } catch { return []; }
}

export async function loadBody(): Promise<BodyData> {
  const sb = supabase!;
  const since = addDays(localDate(), -DAYS);
  const { data: u } = await sb.auth.getSession(); // on the phone, no request
  const [w, t, p, r, hd] = await Promise.all([
    sb.from('weigh_ins').select('id,date,measured_at,weight_kg,not_fasted,source').is('deleted_at', null).gte('date', since).order('measured_at').limit(2000),
    sb.from('trips').select('id,start_date,end_date,place').is('deleted_at', null).order('start_date').limit(1000),
    sb.from('party_days').select('id,date').is('deleted_at', null).gte('date', since).limit(1000),
    sb.from('recovery_days').select('id,date,sleep_h,sleep_start,sleep_end,hrv_ms,hrv_samples,resting_hr,rhr_samples,alcohol,away,illness,soreness,tags,feel').is('deleted_at', null).gte('date', since).order('date').limit(1000),
    loadDaily(since),
  ]);
  for (const x of [w, t, p, r]) if (x.error) throw new Error(x.error.message);
  const daily = hd;
  const d: BodyData = {
    loadedAt: Date.now(),
    userId: u.session?.user.id ?? '',
    // Unsent changes from this phone stay visible until the outbox has sent them.
    weighIns: withPending('weigh_ins', (w.data ?? []).map((x) => ({ ...x, weight_kg: Number(x.weight_kg) })))
      .sort((a, b) => a.measured_at.localeCompare(b.measured_at)),
    trips: withPending('trips', t.data ?? []).sort((a, b) => a.start_date.localeCompare(b.start_date)),
    partyDates: [...new Set(withPending('party_days', (p.data ?? []) as { id: string; date: string }[]).map((x) => x.date))],
    recovery: withPending('recovery_days', (r.data ?? []).map((x) => ({ ...x, sleep_h: num(x.sleep_h), hrv_ms: num(x.hrv_ms), resting_hr: num(x.resting_hr), soreness: num(x.soreness), feel: num(x.feel) })) as RecoveryRow[],
      (x) => ({ sleep_h: null, hrv_ms: null, resting_hr: null, alcohol: null, away: null, illness: null, soreness: null, ...x }) as RecoveryRow)
      .sort((a, b) => a.date.localeCompare(b.date)),
    daily,
  };
  d.recovery = withNightSigns(d.recovery, daily);
  storeBody(d);
  return sameMornings(d);
}

/** Breathing rate, wrist temperature and blood oxygen of the night onto its morning (that day's number,
 *  else the day before: Health dates a night's reading by its evening or its morning depending on the metric). */
export function withNightSigns<T extends RecoveryDay>(rows: T[], daily: DailyRow[]): T[] {
  const n = (x: unknown) => (x == null ? null : Number(x));
  if (!daily.length) return rows.map((r) => ({ ...r, rhr_samples: n(r.rhr_samples), hrv_samples: n(r.hrv_samples) }));
  const by = new Map(daily.map((x) => [`${x.date}|${x.metric}`, x.value]));
  const get = (date: string, m: string) => by.get(`${date}|${m}`) ?? by.get(`${addDays(date, -1)}|${m}`) ?? null;
  return rows.map((r) => ({ ...r, rhr_samples: n(r.rhr_samples), hrv_samples: n(r.hrv_samples),
    resp_rate: get(r.date, 'resp_rate'), wrist_temp: get(r.date, 'wrist_temp_c'), spo2: get(r.date, 'spo2') }));
}

/** Same id the database gives a morning's row (see migration 0004), so check-in and Health sync merge. */
export async function dayId(userId: string, date: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${userId}:${date}`));
  const hex = Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
  return hex.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
}

import { useEffect, useState } from 'preact/hooks';
const SYNC_KEY = 'gym:sync-started';
/** Opens what sends Health data (the Health Auto Export app, which syncs when opened, or the Shortcut);
 *  the app refreshes when you come back to it. */
export function runHealthSync(h: { shortcutName: string; via?: 'shortcut' | 'autoexport' }) {
  localStorage.setItem(SYNC_KEY, String(Date.now()));
  location.href = h.via === 'autoexport' ? HAE_OPEN : 'shortcuts://run-shortcut?name=' + encodeURIComponent(h.shortcutName);
}
/** Health Auto Export's URL scheme (opens the app). */
export const HAE_OPEN = 'com.HealthExport://';
/** One-tap setup: Health Auto Export's link that fills in a REST API automation (url, headers, JSON,
 *  every 15 min, on). Metrics are still picked in the app. Two automations keep uploads small (0.47.2):
 *  'summary' = minute summaries (HRV, resting HR, heart rate, steps, VO2max, weight); 'sleep' = raw sleep stages. */
export function haeSetupLink(endpoint: string, apikey: string, token: string, kind: 'summary' | 'sleep' | 'extras' | 'workouts' = 'summary'): string {
  // 'workouts' (0.51.0): Watch workouts with their heart rate, for session strain and cardio.
  if (kind === 'workouts') {
    const w = new URLSearchParams({ url: endpoint, name: 'Gym workouts', headers: `apikey,${apikey},x-health-token,${token}`,
      format: 'json', datatype: 'workouts', syncinterval: 'minutes', syncquantity: '30', enabled: 'true' });
    return 'com.HealthExport://automation?' + w.toString().replace(/\+/g, '%20');
  }
  const q = new URLSearchParams({
    url: endpoint, name: kind === 'sleep' ? 'Gym sleep' : kind === 'extras' ? 'Gym extras' : 'Gym app',
    headers: `apikey,${apikey},x-health-token,${token}`,
    format: 'json', datatype: 'healthmetrics',
    // 'extras' (0.48.0): one number per day of each extra metric, synced hourly.
    ...(kind === 'sleep' ? { aggregatedata: 'false' } : { aggregatedata: 'true', interval: kind === 'extras' ? 'days' : 'minutes' }),
    syncinterval: kind === 'extras' ? 'hours' : 'minutes', syncquantity: kind === 'extras' ? '1' : '15', enabled: 'true',
  });
  return 'com.HealthExport://automation?' + q.toString().replace(/\+/g, '%20');
}
/** Body data from the phone's copy first, then fresh from the database. */
export function useBody(): [BodyData | null, string, (d: BodyData) => void, () => void] {
  const [d, setFresh, setD] = useKept<BodyData>(cachedBody);
  const [err, setErr] = useState('');
  const reload = () => { loadBody().then((x) => { setFresh(x); setErr(''); }).catch((e) => setErr(navigator.onLine ? e.message : 'Offline: using the copy on this phone.')); };
  useEffect(reload, []);
  // Back in the app (e.g. after the Health sync Shortcut ran): fetch again, twice if a sync was just started.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState !== 'visible') return;
      reload();
      const started = Number(localStorage.getItem(SYNC_KEY) || 0);
      if (Date.now() - started < 10 * 60_000) { const again = () => { refreshAnswers(); reload(); }; setTimeout(again, 4000); setTimeout(again, 12000); localStorage.removeItem(SYNC_KEY); }
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);
  const update = (x: BodyData) => { storeBody(x); setD(x); };
  return [d, err, update, reload];
}
