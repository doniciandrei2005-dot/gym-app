// Stats: e1RM per session, strength change, stall rule and deload watch, weekly sets per muscle.
// Pure functions; see the spec's "Stats and dashboard" and "Stall rule and deload watch".
import { e1rm } from './brzycki';
import { effectiveLoad } from './recommend';
import type { Exercise } from './types';
import { addDays } from '../lib/dates';

export interface StatSet { weight: number; reps: number; bodyweight: number | null; set_number: number }
/** One session of one exercise. counted = not excluded from the stall rule. */
export interface StatSession { id: string; date: string; counted: boolean; sets: StatSet[] }
export interface Point { date: string; value: number; counted: boolean }

/** Best e1RM of a session: sets of <= maxReps (all sets for high-rep lifts); if only longer sets, the best counted as maxReps reps. */
export function sessionE1rm(ex: Exercise, sets: StatSet[], maxReps: number, bw: number | null = null): number {
  const highRep = ex.rep_max > maxReps;
  let best = 0, bestLong = 0;
  for (const s of sets) {
    const w = effectiveLoad(ex, s, bw);
    if (highRep || s.reps <= maxReps) best = Math.max(best, e1rm(w, s.reps));
    else bestLong = Math.max(bestLong, e1rm(w, maxReps));
  }
  return best || bestLong;
}

/** bw: bodyweight for sets logged without one (weighted pull-ups etc.). */
export function series(ex: Exercise, sessions: StatSession[], maxReps: number, bw: number | null = null): Point[] {
  return sessions.map((s) => ({ date: s.date, value: sessionE1rm(ex, s.sets, maxReps, bw), counted: s.counted })).filter((p) => p.value > 0);
}

/** Strength change: first session on/after `from` vs the best of the last 2 sessions up to `asOf`. */
export function change(points: Point[], from: string | null, asOf?: string): { start: number; now: number; pct: number } | null {
  const pts = points.filter((p) => (!from || p.date >= from) && (!asOf || p.date <= asOf));
  if (pts.length < 2) return null;
  const start = pts[0].value;
  const now = Math.max(...pts.slice(-2).map((p) => p.value));
  return { start, now, pct: now / start - 1 };
}

export interface StallStatus { count: number; stalled: boolean; deload: boolean; fix: string | null }

/**
 * Stall count (0-3) over counted sessions, and the deload watch. Sessions oldest first.
 * "Best" means the best e1RM of the previous `windowDays` (same window as the recommendations), so an old peak
 * from before a break does not make every session look like a stall. `since` (the program start date) is a floor
 * for that window: lifts from before the current program are a different baseline.
 */
export function stallStatus(ex: Exercise, sessions: StatSession[], maxReps: number,
  opts: { windowDays?: number; since?: string | null; bw?: number | null; stallAfter?: number; deloadPct?: number } = {}): StallStatus {
  const { windowDays = 90, since = null, bw = null, stallAfter = 3, deloadPct = 0.05 } = opts;
  let count = 0;
  let prev: StatSession | null = null;
  const seen: { date: string; e: number }[] = [];
  const bestBefore = (date: string) => Math.max(0, ...seen.filter((x) => x.date >= addDays(date, -windowDays) && (!since || x.date >= since)).map((x) => x.e));
  const counted: { e: number; best: number }[] = [];
  const load = (x: StatSet) => effectiveLoad(ex, x, bw);
  for (const s of sessions) {
    if (!s.sets.length) continue;
    const e = sessionE1rm(ex, s.sets, maxReps, bw);
    const best = bestBefore(s.date);
    const top = Math.max(...s.sets.map(load));
    let progress = prev === null || best === 0;
    if (!progress) {
      const prevTop = Math.max(...prev!.sets.map(load));
      const reps = (ss: StatSet[], w: number) => ss.filter((x) => Math.abs(load(x) - w) < 1e-6).reduce((n, x) => n + x.reps, 0);
      progress = e > best * 1.0001
        || s.sets.some((x) => x.reps > ex.rep_max)
        || (Math.abs(top - prevTop) < 1e-6 && reps(s.sets, top) > reps(prev!.sets, top))
        || (top > prevTop + 1e-6 && e >= best * 0.98);
    }
    if (s.counted) {
      counted.push({ e, best });
      count = progress ? 0 : Math.min(stallAfter, count + 1);
    }
    seen.push({ date: s.date, e });
    prev = s;
  }
  const last2 = counted.slice(-2);
  const ref = last2.length === 2 ? last2[0].best : 0;
  const deload = last2.length === 2 && ref > 0 && last2.every((x) => x.e <= ref * (1 - deloadPct));
  const stalled = count >= stallAfter;
  const fix = deload ? 'Check sleep and illness first, then one lighter session with half the sets.'
    : stalled ? 'Hold the weight and add reps (or rest-pause), then move the lift earlier, then swap the variation.' : null;
  return { count, stalled, deload, fix };
}

/** Monday of the week that holds `date`. */
export function weekStart(date: string): string {
  const d = new Date(date + 'T12:00:00Z');
  return addDays(date, -((d.getUTCDay() + 6) % 7));
}

/** Muscles an exercise works, with weights: main muscle 1, each other muscle 0.5. */
export function muscleWeights(ex: Pick<Exercise, 'muscle' | 'secondary_muscles'> | undefined): [string, number][] {
  if (!ex) return [];
  const out: [string, number][] = ex.muscle ? [[ex.muscle, 1]] : [];
  for (const m of ex.secondary_muscles ?? []) if (m && m !== ex.muscle && !out.some(([k]) => k === m)) out.push([m, 0.5]);
  return out;
}

export interface MuscleWeek { muscle: string; done: number; planned: number | null }

/**
 * Working sets per muscle in one week, against the plan for the sessions done that week
 * (the template's sets for each day type trained). Abs follow their own rotation, so they have no plan number.
 */
export function weeklySets(
  monday: string,
  sessions: { id: string; date: string; day_type: string }[],
  sets: { session_id: string; exercise_id: string }[],
  exercises: Exercise[],
  slots: { day_type: string; exercise_id: string; sets: number; backup_for: string | null; abs_rotation: boolean }[],
): MuscleWeek[] {
  const end = addDays(monday, 6);
  const inWeek = sessions.filter((s) => s.date >= monday && s.date <= end);
  const ids = new Set(inWeek.map((s) => s.id));
  const exOf = new Map(exercises.map((e) => [e.id, e]));
  const add = (to: Map<string, number>, id: string, n: number) => {
    for (const [m, w] of muscleWeights(exOf.get(id))) to.set(m, (to.get(m) ?? 0) + n * w);
  };
  const done = new Map<string, number>();
  for (const x of sets) if (ids.has(x.session_id)) add(done, x.exercise_id, 1);
  const planned = new Map<string, number>();
  for (const s of inWeek) for (const sl of slots) {
    if (sl.day_type !== s.day_type || sl.backup_for || sl.abs_rotation) continue;
    add(planned, sl.exercise_id, sl.sets);
  }
  const muscles = new Set([...done.keys(), ...planned.keys()]);
  return [...muscles].map((m) => ({ muscle: m, done: done.get(m) ?? 0, planned: m === 'abs' ? null : planned.get(m) ?? 0 }))
    .sort((a, b) => (b.planned ?? b.done) - (a.planned ?? a.done) || a.muscle.localeCompare(b.muscle));
}

/** Muscle figure scale: 1% stronger = 2% bigger, capped at +-25%. */
export function figureScale(pct: number): number {
  return 1 + Math.max(-0.25, Math.min(0.25, pct * 2));
}

export interface ExerciseRecords {
  best: { date: string; weight: number; reps: number; e1rm: number } | null;
  heaviest: { date: string; weight: number; reps: number } | null;
  mostReps: { date: string; weight: number; reps: number } | null;
  sessions: number; sets: number; first: string | null;
}

/** Records of one exercise over all its sessions: best e1RM set (sets of <= maxReps, as in the stats), heaviest set, most reps in a set. */
export function exerciseRecords(ex: Exercise, sessions: StatSession[], maxReps: number, bw: number | null = null): ExerciseRecords {
  const out: ExerciseRecords = { best: null, heaviest: null, mostReps: null, sessions: 0, sets: 0, first: null };
  for (const s of sessions) {
    if (!s.sets.length) continue;
    out.sessions++;
    if (!out.first || s.date < out.first) out.first = s.date;
    for (const x of s.sets) {
      out.sets++;
      const v = sessionE1rm(ex, [x], maxReps, bw);
      if (v > 0 && (!out.best || v > out.best.e1rm)) out.best = { date: s.date, weight: x.weight, reps: x.reps, e1rm: v };
      if (!out.heaviest || x.weight > out.heaviest.weight || (x.weight === out.heaviest.weight && x.reps > out.heaviest.reps)) out.heaviest = { date: s.date, weight: x.weight, reps: x.reps };
      if (!out.mostReps || x.reps > out.mostReps.reps || (x.reps === out.mostReps.reps && x.weight > out.mostReps.weight)) out.mostReps = { date: s.date, weight: x.weight, reps: x.reps };
    }
  }
  return out;
}

/**
 * How recovered each muscle is, 0-100, from the sets of the last few days (main muscle 1 set, other muscles 0.5).
 * A muscle needs about 48 h after a few hard sets and longer after more (+6 h per set above 4, up to 96 h),
 * in line with muscle protein synthesis staying raised for 24-48 h and strength coming back over 48-72 h.
 * Muscles not trained in the window are fully recovered (100). The worst recent session counts.
 */
export function muscleFreshness(
  sessions: { endedAt: number; sets: { exercise: Pick<Exercise, 'muscle' | 'secondary_muscles'> | undefined }[] }[],
  now: number, base = 48, perSet = 6, maxH = 96,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sessions) {
    const h = (now - s.endedAt) / 3600000;
    if (h < 0 || h > maxH) continue;
    const load: Record<string, number> = {};
    for (const x of s.sets) for (const [m, w] of muscleWeights(x.exercise)) load[m] = (load[m] ?? 0) + w;
    for (const [m, l] of Object.entries(load)) {
      const need = Math.min(maxH, base + perSet * Math.max(0, l - 4));
      const pct = Math.max(0, Math.min(100, Math.round((h / need) * 100)));
      out[m] = Math.min(out[m] ?? 100, pct);
    }
  }
  return out;
}
