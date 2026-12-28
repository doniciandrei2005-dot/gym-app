// Loads phase 3 data (check-ins, tape, photo rows, cardio, VO2max, weekly actions) and keeps a copy on the phone.
import { useKept } from '../lib/keep';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { save, withPending } from './outbox';
import { all } from './training';
import type { HardKind } from '../rules/cardio';
import type { Details } from '../rules/cardiotypes';
import { median, type CheckinRow } from '../rules/checkin';

export interface Checkin extends CheckinRow {
  tape: 'full' | 'partial' | 'none' | null; photos_taken: boolean | null; fasted: boolean | null;
  height_cm: number | null; navy_bf: number | null; weight_kg: number | null; note: string | null;
}
export interface Measurement { id: string; checkin_id: string; date: string; site: string; side: string | null; reading: number; value_cm: number }
export interface PhotoRow { id: string; checkin_id: string | null; date: string; pose: string; path: string; note: string | null }
export interface Interval { n: number; watts: number | null; peak_hr: number | null; arm_help: boolean;
  /** Clock times (ms) from the interval timer. */ from?: number; to?: number;
  /** Fall in the first easy minute, bpm, from the Watch; null when it could not be read. */ drop?: number | null }
export interface Cardio {
  id: string; date: string; /** 4x4, one, ten, eight and short are the hard formats (rules/cardio.ts); check = the monthly 6-minute bike check (0035). */
  kind: HardKind | 'sprint' | 'easy' | 'other' | 'check'; minutes: number | null;
  hard_watts: number | null; easy_watts: number | null; intervals: Interval[]; hr_avg: number | null; hr_peak: number | null;
  started_at: string | null; session_id: string | null; source: string; note: string | null;
  /** bike, run, walk, row... (Watch workouts and newer entries). */ modality?: string | null;
  ended_at?: string | null;
  /** The Watch workout behind it: 'hae:' + health_workouts.ext_id. */ health_ref?: string | null;
  /** Active calories from the Watch. */ kcal_active?: number | null;
  /** Distance, incline, level... of the machine (0043). */ details?: Details | null;
  /** Distance from the linked Watch workout; not a column. */ km?: number | null;
}
export interface Vo2 { id: string; date: string; value: number; exact: boolean; source: string }
export interface WeekAction { id: string; week_start: string; position: number; text: string; origin: 'typed' | 'rule'; done: boolean | null }

export interface BodyLog {
  loadedAt: number;
  /** False until migration 0008 has been run. */
  ready: boolean;
  checkins: Checkin[];
  measurements: Measurement[];
  photos: PhotoRow[];
  cardio: Cardio[];
  vo2: Vo2[];
  actions: WeekAction[];
  /** Daily steps from Health (table from migration 0003). */
  steps?: { date: string; steps: number }[];
}

const KEY = 'gym:bodylog-cache';
const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
const EMPTY: BodyLog = { loadedAt: 0, ready: false, checkins: [], measurements: [], photos: [], cardio: [], vo2: [], actions: [] };

export function cachedBodyLog(): BodyLog | null {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}
function store(d: BodyLog) { localStorage.setItem(KEY, JSON.stringify(d)); }

export async function loadBodyLog(): Promise<BodyLog> {
  const sb = supabase!;
  const [c, m, p, ca, v, a, w] = await Promise.all([
    sb.from('checkins').select('id,date,tape,photos_taken,skipped,fasted,height_cm,navy_bf,weight_kg,note').is('deleted_at', null).order('date').limit(1000),
    sb.from('measurements').select('id,checkin_id,date,site,side,reading,value_cm').is('deleted_at', null).order('date').limit(5000),
    sb.from('photos').select('id,checkin_id,date,pose,path,note').is('deleted_at', null).order('date').limit(5000),
    sb.from('cardio_sessions').select('id,date,kind,modality,minutes,hard_watts,easy_watts,intervals,hr_avg,hr_peak,started_at,ended_at,session_id,source,health_ref,note,kcal_active,details').is('deleted_at', null).order('date').limit(2000),
    sb.from('vo2max').select('id,date,value,exact,source').is('deleted_at', null).order('date').limit(2000),
    sb.from('week_actions').select('id,week_start,position,text,origin,done').is('deleted_at', null).order('week_start').limit(2000),
    sb.from('health_workouts').select('ext_id,distance_km').is('deleted_at', null).gt('distance_km', 0).order('start_at', { ascending: false }).limit(1000),
  ]);
  const km = new Map((w.data ?? []).map((x) => ['hae:' + x.ext_id, Number(x.distance_km)]));
  // Before migration 0008 the tables don't exist: show the screens empty instead of failing.
  if (c.error && /checkins|relation|schema cache/i.test(c.error.message)) { store(EMPTY); return EMPTY; }
  for (const x of [c, m, p, ca, v, a]) if (x.error) throw new Error(x.error.message);
  const d: BodyLog = {
    loadedAt: Date.now(), ready: true,
    // Unsent changes from this phone stay visible until the outbox has sent them.
    checkins: withPending('checkins', (c.data ?? []).map((x) => ({ ...x, height_cm: num(x.height_cm), navy_bf: num(x.navy_bf), weight_kg: num(x.weight_kg) })) as Checkin[])
      .sort((x, y) => x.date.localeCompare(y.date)),
    measurements: withPending('measurements', (m.data ?? []).map((x) => ({ ...x, value_cm: Number(x.value_cm) })) as Measurement[]),
    photos: withPending('photos', (p.data ?? []) as PhotoRow[]),
    cardio: withPending('cardio_sessions', (ca.data ?? []).map((x) => ({ ...x, minutes: num(x.minutes), hard_watts: num(x.hard_watts), easy_watts: num(x.easy_watts), intervals: x.intervals ?? [], km: km.get(x.health_ref) ?? null })) as Cardio[])
      .sort((x, y) => x.date.localeCompare(y.date)),
    vo2: withPending('vo2max', (v.data ?? []).map((x) => ({ ...x, value: Number(x.value) })) as Vo2[]).sort((x, y) => x.date.localeCompare(y.date)),
    actions: withPending('week_actions', (a.data ?? []) as WeekAction[]),
    steps: await loadSteps(),
  };
  store(d);
  return d;
}

export function useBodyLog(): [BodyLog | null, string, (d: BodyLog) => void] {
  const [d, setFresh, setD] = useKept<BodyLog>(cachedBodyLog);
  const [err, setErr] = useState('');
  useEffect(() => {
    loadBodyLog().then((x) => { setFresh(x); setErr(''); })
      .catch((e) => { setErr(navigator.onLine ? e.message : 'Offline: using the copy on this phone.'); setD((y) => y ?? EMPTY); });
  }, []);
  const update = (x: BodyLog) => { store(x); setD(x); };
  return [d, err, update];
}

export function saveAction(d: BodyLog, a: WeekAction): BodyLog {
  save('week_actions', { ...a });
  return { ...d, actions: [...d.actions.filter((x) => x.id !== a.id), a] };
}

/** One value per site for a check-in: the median when a site was read more than once. */
export function siteValues(ms: Measurement[], checkinId: string): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const m of ms.filter((x) => x.checkin_id === checkinId)) by.set(m.site, [...(by.get(m.site) ?? []), m.value_cm]);
  return new Map([...by].map(([k, v]) => [k, median(v)!]));
}

/** For the waist rule: the last waist on or before `date` and the one before it. */
export function waistPair(d: BodyLog | null, date: string): { now: number; prev: number; date: string } | null {
  if (!d) return null;
  const xs = d.checkins.filter((c) => !c.skipped && c.date <= date).sort((a, b) => b.date.localeCompare(a.date))
    .map((c) => ({ date: c.date, w: siteValues(d.measurements, c.id).get('waist') })).filter((x) => x.w !== undefined);
  return xs.length >= 2 ? { now: xs[0].w!, prev: xs[1].w!, date: xs[0].date } : null;
}

/** Health heart rate readings (100 bpm and up, from migration 0009) since a date. Empty if not there yet. */
export async function loadHr(since: string): Promise<{ t: string; v: number }[]> {
  try {
    const rows = await all<{ start_at: string; value: unknown }>((from, to) => supabase!.from('health_samples').select('start_at,value').eq('kind', 'hr').is('deleted_at', null)
      .gte('start_at', since + 'T00:00:00Z').order('start_at').order('id').range(from, to));
    return rows.map((x) => ({ t: x.start_at, v: Number(x.value) }));
  } catch { return []; }
}

async function loadSteps(): Promise<{ date: string; steps: number }[]> {
  const since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  const { data, error } = await supabase!.from('steps').select('date,steps').is('deleted_at', null).gte('date', since).order('date').limit(500);
  return error ? [] : (data ?? []).map((x) => ({ date: x.date as string, steps: Number(x.steps) }));
}
