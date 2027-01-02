import { e1rm, projectedReps, roundToStep } from './brzycki';
import { BODYWEIGHT_LOADINGS, type Exercise, type PastSession, type PastSet, type SetPlan } from './types';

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
  /** Sets 2 and on follow your usual drop from set 1, instead of one more rep on every set (idea 164). */
  usualDrop?: boolean;
  windowStart: string; // yyyy-mm-dd: only sets on/after this date count for the base e1RM
}

export interface Recommendation {
  sets: SetPlan[];
  baseE1rm: number | null;
  reason: string;
  /** The plan is at the exercise's max weight (or no help left on an assisted machine): time to swap. */
  maxed?: boolean;
  /** Set when today's bodyweight moved the rep targets (pull-ups and other bodyweight lifts). */
  bwNote?: string;
}

/**
 * How many reps today's bodyweight adds or costs against a past set at the same added weight: the past set's
 * e1RM (bodyweight included) worked back to reps at today's total load. Rounded, so small daily swings change nothing.
 */
export function bodyweightRepShift(ex: Exercise, past: PastSet, bwToday: number | null): number {
  if (!BODYWEIGHT_LOADINGS.includes(ex.loading) || past.bodyweight == null || bwToday == null || past.reps <= 0) return 0;
  const then = effectiveLoad(ex, past, null);
  const now = effectiveLoad(ex, { weight: past.weight, bodyweight: bwToday }, null);
  if (then <= 0 || now <= 0) return 0;
  const reps = Math.min(past.reps, 36);
  return Math.round((37 - reps) * (1 - now / then)) || 0;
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
 * If only longer sets exist, the best of them is counted as if it were a maxReps-rep set. The charts and stalls count
 * longer sets too (stats.ts sessionE1rm); the plan stays on the careful side, as in the spec.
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

/** Reps you usually lose from set 1 to each later set at the same weight: the median of your last 5 sessions on this day
 *  type that had that set; null with fewer than 3. */
export function usualDrops(history: PastSession[], dayType: string, n: number): (number | null)[] {
  const past = history.filter((s) => s.day_type === dayType && s.sets.length);
  return Array.from({ length: n }, (_, i) => {
    if (i === 0) return 0;
    const xs = past.filter((s) => s.sets[i] && s.sets[i].weight === s.sets[0].weight).slice(-5).map((s) => s.sets[0].reps - s.sets[i].reps).sort((a, b) => a - b);
    return xs.length < 3 ? null : Math.max(0, xs[Math.floor(xs.length / 2)]);
  });
}

/** Days back a session of the same lift on another day still says something about today. */
const CROSS_DAYS = 21;
/** Your other day must be this much stronger before it moves the plan (a rep or so is noise). */
const CROSS_MIN = 1.03;

/**
 * The plan for today. A lift that is on two days (lateral raises on push and pull) used to look only at its own day, so
 * one day could stay behind for good (idea 158). When the other day did clearly better lately, today meets it halfway:
 * the average of both days' sets, at most one step heavier than this day's last weight.
 */
export function recommend(inp: RecommendInput): Recommendation {
  const own = withDrops(inp, ownDayPlan(inp));
  const { exercise: ex } = inp;
  if (BODYWEIGHT_LOADINGS.includes(ex.loading) || own.maxed) return own;
  const done = inp.history.filter((s) => s.sets.length);
  const mine = done.filter((s) => s.day_type === inp.dayType).at(-1), other = done.filter((s) => s.day_type !== inp.dayType).at(-1);
  if (!mine || !other || Date.parse(done.at(-1)!.date) - Date.parse(other.date) > CROSS_DAYS * 864e5) return own;
  const at = (s: PastSession, i: number) => { const x = s.sets[Math.min(i, s.sets.length - 1)]; return e1rm(x.weight, x.reps); };
  if (at(other, 0) < at(mine, 0) * CROSS_MIN) return own;
  const base = mine.sets[0].weight;
  const step = atLimit(ex, base) ? base : roundToStep(base + ex.weight_step, ex.weight_step);
  const mid = Array.from({ length: inp.sets }, (_, i) => (at(mine, i) + at(other, i)) / 2);
  const w = other.sets[0].weight >= step - 1e-9 && projectedReps(step, mid[0]) >= ex.rep_min ? step : base;
  const sets = mid.map((e) => ({ weight: w, reps: Math.max(1, projectedReps(w, e)), min: false }));
  if (e1rm(w, sets[0].reps) <= e1rm(own.sets[0].weight, own.sets[0].reps) * 1.0001) return own;
  const o = other.sets[0];
  return { ...own, sets, reason: `Between this day's last sets and your better ones on ${other.day_type} day (${o.weight} kg x ${o.reps}, ${other.date}).` };
}

/** Later sets by your usual drop; never more than the plan asked anyway. */
function withDrops(inp: RecommendInput, r: Recommendation): Recommendation {
  if (!inp.usualDrop || !r.sets.length) return r;
  const drops = usualDrops(inp.history, inp.dayType, r.sets.length), first = r.sets[0];
  const sets = r.sets.map((x, i) => { const d = drops[i]; return i === 0 || d === null || x.weight !== first.weight ? x : { ...x, reps: Math.max(1, Math.min(x.reps, first.reps - d)) }; });
  if (sets.every((x, i) => x.reps === r.sets[i].reps)) return r;
  return { ...r, sets, reason: `${r.reason} Later sets follow your usual drop.` };
}

function ownDayPlan(inp: RecommendInput): Recommendation {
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
  const shifts: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = last.sets[Math.min(i, last.sets.length - 1)];
    // Each set starts from the weight it was actually done at last time (a set dropped lighter stays lighter).
    // Bodyweight lifts: the target follows today's bodyweight, so a heavier day asks for the same effort, not more.
    const shift = bodyweightRepShift(ex, prev, inp.bodyweight);
    shifts.push(shift);
    sets.push({ weight: prev.weight, reps: Math.max(1, prev.reps + 1 + shift), min: false });
  }
  const bwNote = shiftNote(shifts, last.sets[0].bodyweight, inp.bodyweight);
  const extra = bwNote ? ` ${bwNote}` : '';
  if (atMax) return { sets, baseE1rm: E, maxed: true, bwNote, reason: `At the ${heavier(ex) > 0 ? "machine's max" : 'least help'} (${lastW} kg): reps + 1. Consider a swap.${extra}` };
  const dropped = last.sets.some((x) => x.weight !== lastW);
  return { sets, baseE1rm: E, bwNote, reason: (dropped
    ? `Each set at last session's weight, reps + 1 (${last.date}).`
    : `Same weight, last session's reps + 1 (${last.date}).`) + extra };
}

function shiftNote(shifts: number[], then: number | null | undefined, now: number | null): string | undefined {
  if (then == null || now == null || !shifts.some((x) => x !== 0)) return undefined;
  const kg = Math.round(Math.abs(now - then) * 10) / 10;
  const abs = shifts.map(Math.abs), lo = Math.min(...abs), hi = Math.max(...abs);
  return `You are ${kg} kg ${now > then ? 'heavier' : 'lighter'} than last time, so targets are ${lo === hi ? hi : `${lo} to ${hi}`} rep${hi === 1 ? '' : 's'} ${now > then ? 'lower' : 'higher'} than usual.`;
}

/** During the session: after a set under `below` reps, the next set is one step lighter. */
export function adjustAfterSet(ex: Exercise, logged: { weight: number; reps: number }, next: SetPlan, E: number | null,
  bw: number | null, below: number): SetPlan {
  if (logged.reps >= below) return next;
  const w = roundToStep(Math.max(0, logged.weight - heavier(ex) * ex.weight_step), ex.weight_step);
  const reps = E ? projectedReps(effectiveLoad(ex, { weight: w, bodyweight: null }, bw), E) : next.reps;
  return { weight: w, reps: Math.max(reps, 1), min: true };
}

/**
 * During the session: a set done at another weight than planned moves the sets after it along (idea 180). They shift by
 * the same kg, and their reps come from what the set showed, less the drop the plan already had between the two sets.
 */
export function followWeight(ex: Exercise, planned: { weight: number; reps: number } | undefined, logged: { weight: number; reps: number },
  later: SetPlan[], bw: number | null): SetPlan[] {
  const diff = planned ? logged.weight - planned.weight : 0;
  if (!planned || Math.abs(diff) < 1e-9 || logged.reps < 1) return later;
  const loadOf = (w: number) => effectiveLoad(ex, { weight: w, bodyweight: null }, bw);
  const top = Math.max(ex.rep_max, logged.reps);
  return later.map((p) => {
    const weight = Math.max(0, Math.round((p.weight + diff) * 100) / 100);
    // The same weight again: the reps just done. Another one (a plan with uneven weights): worked out from this set.
    const now = Math.abs(weight - logged.weight) < 1e-9 ? logged.reps : projectedReps(loadOf(weight), e1rm(loadOf(logged.weight), logged.reps));
    return { weight, reps: Math.min(top, Math.max(1, now + p.reps - planned.reps)), min: false };
  });
}
