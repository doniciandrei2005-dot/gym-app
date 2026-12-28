// Session strain from the Watch's heart rate (idea 60), per lifting session, and how it feeds muscle recovery.
// 17 Dec: Banister's TRIMP with your heart-rate reserve; a Watch workout over the session gives its minute-by-minute heart rate.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { loadHr } from './bodylog';
import { banister, hrMaxOf, strainFactor, restOf } from '../rules/strain';
import { addDays, localDate } from '../lib/dates';
import { supabase } from '../lib/supabase';
import type { TrainingData } from './training';

export interface Strain { strain: number; factor: number; perSet: number }
export interface Workout {
  ext_id: string; name: string; start_at: string; end_at: string; minutes: number | null; active_kcal: number | null;
  hr_avg: number | null; hr_max: number | null; effort: number | null; hr: [number, number][] | null; hr_recovery: [number, number][] | null;
}

/** Watch workouts since `since` (health_workouts, 0031). Empty before that migration. */
export async function loadWorkouts(since: string): Promise<Workout[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('health_workouts').select('ext_id,name,start_at,end_at,minutes,active_kcal,hr_avg,hr_max,effort,hr,hr_recovery')
    .is('deleted_at', null).gte('start_at', since + 'T00:00:00Z').order('start_at').limit(500);
  if (error) return [];
  const n = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  return (data ?? []).map((x) => ({ ...x, minutes: n(x.minutes), active_kcal: n(x.active_kcal), hr_avg: n(x.hr_avg), hr_max: n(x.hr_max), effort: n(x.effort) })) as Workout[];
}

/** The Watch's own resting HR readings of the last 30 days (awake resting HR, for the heart-rate reserve). */
export async function loadRestHr(since: string): Promise<number[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('health_samples').select('value').eq('kind', 'rhr').is('deleted_at', null)
    .gte('start_at', since + 'T00:00:00Z').limit(200);
  return error ? [] : (data ?? []).map((x) => Number(x.value));
}

/** Heart rate inside a session: the workout covering most of it with the most readings inside the session gives its
 *  series; else the synced readings. Another app (Caliber) can save the same session as a second workout, sometimes
 *  left open for a day, so only readings inside the session count and the fuller copy wins. */
export function sessionHr(from: number, to: number, hr: { t: number; v: number }[], workouts: Workout[]): { t: number; v: number }[] {
  let best: { t: number; v: number }[] = [];
  for (const w of workouts) {
    const a = Date.parse(w.start_at), b = Date.parse(w.end_at);
    const overlap = Math.min(b, to) - Math.max(a, from);
    if (!w.hr || overlap <= 0.5 * (to - from)) continue;
    const pts = w.hr.map(([t, v]) => ({ t: t * 1000, v })).filter((x) => x.t >= from && x.t <= to);
    if (pts.length >= 5 && pts.length > best.length) best = pts;
  }
  return best.length ? best : hr.filter((x) => x.t >= from && x.t <= to);
}

/** Strain of each session with a start and an end time and 5+ readings inside; factor against your usual per set. */
export function sessionStrains(d: TrainingData, hr: { t: string; v: number }[], birthYear: number | null,
  opts: { workouts?: Workout[]; restHr?: number[]; sex?: 'male' | 'female' } = {}): Map<string, Strain> {
  const out = new Map<string, Strain>();
  const workouts = opts.workouts ?? [];
  if (!hr.length && !workouts.some((w) => w.hr?.length)) return out;
  const pts = hr.map((x) => ({ t: Date.parse(x.t), v: x.v }));
  for (const w of workouts) for (const [t, v] of w.hr ?? []) pts.push({ t: t * 1000, v });
  const max = hrMaxOf(pts, birthYear ? new Date().getFullYear() - birthYear : null);
  if (!max) return out;
  const rest = restOf(opts.restHr ?? []);
  const raw: { id: string; strain: number; sets: number }[] = [];
  for (const x of d.sessions) {
    if (!x.started_at) continue;
    const from = Date.parse(x.started_at), to = x.ended_at ? Date.parse(x.ended_at) : from + 90 * 60000;
    const st = banister(sessionHr(from, to, pts, workouts), from, to, max, rest, opts.sex);
    const sets = d.sets.filter((z) => z.session_id === x.id).length;
    if (st !== null && sets) raw.push({ id: x.id, strain: st, sets });
  }
  const per = raw.map((r) => r.strain / r.sets).sort((a, b) => a - b);
  const usual = per.length >= 3 ? per[Math.floor(per.length / 2)] : null;
  for (const r of raw) out.set(r.id, { strain: r.strain, perSet: Math.round((r.strain / r.sets) * 10) / 10, factor: strainFactor(r.strain, r.sets, usual) });
  return out;
}

type Load = { hr: { t: string; v: number }[]; w: Workout[]; rest: number[] };
const NO_LOAD: Load = { hr: [], w: [], rest: [] };
/** What the last screen loaded, so the next one starts with it; replaced only when a load brings something new. */
let lastLoad: { since: string; x: Load; raw: string } | null = null;
let lastWorkouts: { since: string; x: Workout[]; raw: string } | null = null;

/** Loads 30 days of heart rate and workouts once and works out each session's strain. Empty until loaded or without a Watch. */
export function useStrains(d: TrainingData | null, birthYear: number | null, sex: 'male' | 'female' = 'male'): Map<string, Strain> {
  const since = addDays(localDate(), -30);
  const [x, setX] = useState<Load>(() => (lastLoad?.since === since ? lastLoad.x : NO_LOAD));
  useEffect(() => {
    // All three together: each one arriving alone would work the whole screen out again.
    Promise.all([loadHr(since), loadWorkouts(since), loadRestHr(since)]).then(([hr, w, rest]) => {
      const raw = JSON.stringify([hr, w, rest]);
      if (lastLoad?.since !== since || lastLoad.raw !== raw) {
        // Nothing at all after having had something is a failed load (no signal), not news.
        if (lastLoad?.since === since && !hr.length && !w.length && !rest.length) return;
        lastLoad = { since, x: { hr, w, rest }, raw };
      }
      setX(lastLoad.x);
    }).catch(() => {});
  }, []);
  return useMemo(() => (d ? sessionStrains(d, x.hr, birthYear, { workouts: x.w, restHr: x.rest, sex }) : new Map()), [d, x, birthYear, sex]);
}

/** Watch workouts since a date, starting with what the last screen loaded. */
export function useWorkouts(since: string): Workout[] {
  const [w, setW] = useState<Workout[]>(() => (lastWorkouts?.since === since ? lastWorkouts.x : []));
  useEffect(() => {
    loadWorkouts(since).then((x) => {
      const raw = JSON.stringify(x);
      if (lastWorkouts?.since !== since || lastWorkouts.raw !== raw) {
        if (lastWorkouts?.since === since && !x.length) return;
        lastWorkouts = { since, x, raw };
      }
      setW(lastWorkouts.x);
    }).catch(() => {});
  }, []);
  return w;
}
