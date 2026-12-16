import { e1rm, projectedReps, roundToStep } from './brzycki';
import type { Exercise, PastSession, PastSet, SetPlan } from './types';

export interface RecommendInput {
  exercise: Exercise;
  /** Past sessions of this exercise, newest LAST. Same day type only for the "last session" lookup. */
  history: PastSession[];
  dayType: string;
  sets: number;
  /** Today's bodyweight, for bodyweight_plus_load lifts. */
  bodyweight: number | null;
  /** Fallback first weight when there is no history (template start weight). */
  startWeight: number | null;
  maxRepsForProjection: number;
  windowStart: string; // yyyy-mm-dd: only sets on/after this date count for the base e1RM
}

export interface Recommendation {
  sets: SetPlan[];
  baseE1rm: number | null;
  reason: string;
  /** The plan is at the exercise's max weight (or no help left on an assisted machine): time to swap. */
  maxed?: boolean;
}

/** +1 when more weight is harder, -1 on an assisted machine (more help is easier). */
export const heavier = (ex: Exercise) => (ex.loading === 'assisted' ? -1 : 1);

/** True when the next step would pass the machine's max (or below zero help on an assisted machine). */
export function atLimit(ex: Exercise, w: number): boolean {
  if (heavier(ex) < 0) return w - ex.weight_step < 0;
  return ex.max_weight != null && ex.max_weight > 0 && w + ex.weight_step > ex.max_weight + 1e-9;
}

/** Load used in the e1RM formula: adds bodyweight for weighted bodyweight lifts. */
export function effectiveLoad(ex: Exercise, s: Pick<PastSet, 'weight' | 'bodyweight'>, bwToday: number | null): number {
  if (ex.loading === 'bodyweight_plus_load' || ex.loading === 'bodyweight' || ex.loading === 'assisted') {
    const bw = s.bodyweight ?? bwToday ?? 0;
    // Assisted machine: the logged weight is the help, so the load is bodyweight minus it.
    if (ex.loading === 'assisted') return Math.max(0, bw - s.weight);
    return bw + (ex.loading === 'bodyweight' ? 0 : s.weight);
  }
  return s.weight;
}

/**
 * Base e1RM: best e1RM from sets of <= maxReps reps (all sets for high-rep lifts) inside the window.
 * If only longer sets exist, the best of them is counted as if it were a maxReps-rep set.
 */
export function baseE1rm(ex: Exercise, history: PastSession[], bw: number | null, maxReps: number, windowStart: string): number | null {
  const highRep = ex.rep_max > maxReps;
  let best = 0;
  let bestLong = 0;
  for (const s of history) {
    if (s.date < windowStart) continue;
    for (const set of s.sets) {
      const w = effectiveLoad(ex, set, bw);
      if (highRep || set.reps <= maxReps) best = Math.max(best, e1rm(w, set.reps));
      else bestLong = Math.max(bestLong, e1rm(w, maxReps));
    }
  }
  if (best > 0) return best;
  return bestLong > 0 ? bestLong : null;
}

export function recommend(inp: RecommendInput): Recommendation {
  const { exercise: ex, sets: n } = inp;
  const E = baseE1rm(ex, inp.history, inp.bodyweight, inp.maxRepsForProjection, inp.windowStart);
  const last = [...inp.history].reverse().find((s) => s.day_type === inp.dayType && s.sets.length)
    ?? [...inp.history].reverse().find((s) => s.sets.length);

  const loadOf = (added: number) => effectiveLoad(ex, { weight: added, bodyweight: null }, inp.bodyweight);
  const repeat = (p: SetPlan) => Array.from({ length: n }, () => ({ ...p }));

  if (!last) {
    const w = inp.startWeight ?? 0;
    const reps = E ? Math.min(projectedReps(loadOf(w), E), ex.rep_max) : ex.rep_min;
    return { sets: repeat({ weight: w, reps: Math.max(reps, 1), min: !!E }), baseE1rm: E, reason: 'No history: template start weight.' };
  }

  const lastW = last.sets[0].weight;
  const atMax = atLimit(ex, lastW);
  if (last.sets[0].reps > ex.rep_max && !atMax) {
    // Heavier = one step more weight, or one step less help on an assisted machine.
    const w = roundToStep(Math.max(0, lastW + heavier(ex) * ex.weight_step), ex.weight_step);
    const reps = E ? projectedReps(loadOf(w), E) : ex.rep_min;
    return {
      sets: repeat({ weight: w, reps: Math.max(reps, 1), min: true }),
      baseE1rm: E,
      reason: `Set 1 last time was ${last.sets[0].reps} reps, above ${ex.rep_max}: ${heavier(ex) > 0 ? '+' : '-'}${ex.weight_step} kg${heavier(ex) > 0 ? '' : ' help'}.`,
    };
  }
  const sets: SetPlan[] = [];
  for (let i = 0; i < n; i++) {
    const prev = last.sets[Math.min(i, last.sets.length - 1)];
    // Each set starts from the weight it was actually done at last time (a set dropped lighter stays lighter).
    sets.push({ weight: prev.weight, reps: prev.reps + 1, min: false });
  }
  if (atMax) return { sets, baseE1rm: E, maxed: true, reason: `At the ${heavier(ex) > 0 ? "machine's max" : 'least help'} (${lastW} kg): reps + 1. Consider a swap.` };
  const dropped = last.sets.some((x) => x.weight !== lastW);
  return { sets, baseE1rm: E, reason: dropped
    ? `Each set at last session's weight, reps + 1 (${last.date}).`
    : `Same weight, last session's reps + 1 (${last.date}).` };
}

/** During the session: after a set under `below` reps, the next set is one step lighter. */
export function adjustAfterSet(ex: Exercise, logged: { weight: number; reps: number }, next: SetPlan, E: number | null,
  bw: number | null, below: number): SetPlan {
  if (logged.reps >= below) return next;
  const w = roundToStep(Math.max(0, logged.weight - heavier(ex) * ex.weight_step), ex.weight_step);
  const reps = E ? projectedReps(effectiveLoad(ex, { weight: w, bodyweight: null }, bw), E) : next.reps;
  return { weight: w, reps: Math.max(reps, 1), min: true };
}
