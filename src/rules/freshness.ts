// Muscle recovery (0.42.0): how recovered each muscle is, 0-100.
// - Per-muscle base time: big, stretch-loaded leg muscles take longer than arms, delts, calves and abs.
// - More sets take longer: +8% per set above 4 (main muscle 1 set, helper muscles ½). Fewer than 4 take less
//   (0.52.1): a light load (one easy set's worth, e.g. a walk) no longer needs the full 60 h of a hard leg day.
// - Effort: sets on "2 short" or reduced days count 0.7 (sets short of failure recover about a day sooner, Morán-Navarro 2017).
// - Curve: recovery is fast at first and slow at the end (1 - e^(-3t/need): 95% at `need`).
// - Sessions stack: two recent sessions multiply (half and half recovered is a quarter).
// - Cardio (0.77.0) brings its sets per muscle ready made (cardioload.ts): a little cardio tires a muscle only partly.
// - Your own times: each muscle's base is scaled by what your sets show (personalScale).
import type { Exercise } from './types';
import { muscleWeights } from './stats';

/** Hours a muscle needs after about 4 hard sets, before your own data adjusts it. */
export const BASE_HOURS: Record<string, number> = {
  quads: 60, hamstrings: 72, glutes: 60, adductors: 60, lower_back: 60,
  chest: 48, lats: 48, upper_back: 48,
  front_delts: 40, triceps: 40, biceps: 40,
  side_delts: 36, rear_delts: 36, forearms: 36, calves: 36, abs: 36,
};
const DEFAULT_BASE = 48;
export const MAX_HOURS = 120;
/** Sessions further back than this no longer matter. */
export const WINDOW_HOURS = 5 * 24;

export interface FreshSession {
  endedAt: number;
  /** Lighter effort: "2 short" days, reduced sessions, deload. */
  easy?: boolean;
  /** How hard it was from rep drop-off (idea 47): 0.9 easy to 1.15 hard, 1 when unknown. */
  effort?: number;
  /** Cardio: sets per muscle, and how long they take to clear against lifted ones. */
  loads?: Record<string, number>;
  clock?: number;
  sets: { exercise: (Pick<Exercise, 'muscle' | 'secondary_muscles'> & { name?: string; movement?: string | null }) | undefined }[];
}

/** Hours needed for this muscle after `load` sets (weighted), scaled by your own factor. */
export function hoursNeeded(muscle: string, load: number, scale = 1): number {
  const base = (BASE_HOURS[muscle] ?? DEFAULT_BASE) * scale;
  // Under 4 sets: from 35% of the base for a token load up to the full base at 4 sets.
  const light = load < 4 ? 0.35 + 0.65 * (Math.max(0, load) / 4) : 1;
  return Math.min(MAX_HOURS, base * light * (1 + 0.08 * Math.max(0, load - 4)));
}

/** Share recovered (0-1) `h` hours after, when `need` hours bring it to 95%. */
export const recovered = (h: number, need: number) => (h <= 0 ? 0 : Math.min(1, 1 - Math.exp((-3 * h) / need)));

/** Sets per muscle of a session. Kept per session object: the model asks for each one many times (0.79.0). */
const loadsKept = new WeakMap<FreshSession, [string, number][]>();
function loadOf(s: FreshSession): [string, number][] {
  let out = loadsKept.get(s);
  if (!out) {
    const load: Record<string, number> = {};
    for (const x of s.sets) for (const [m, w] of muscleWeights(x.exercise)) load[m] = (load[m] ?? 0) + w * (s.easy ? 0.7 : 1) * (s.effort ?? 1);
    loadsKept.set(s, out = Object.entries(load));
  }
  return out;
}

/** Cardio sets that tire a muscle completely right after: about what a full 4x4 on the bike takes from the quads. Fewer do it in part. */
export const cardioDepth = (sets: number) => Math.min(1, sets / 2.5);

export function muscleFreshness(sessions: FreshSession[], now: number, scales: Record<string, number> = {}): Record<string, number> {
  const share: Record<string, number> = {};
  for (const s of sessions) {
    const h = (now - s.endedAt) / 3600000;
    if (h < 0 || h > WINDOW_HOURS) continue;
    const load = loadOf(s);
    for (const [m, l] of Object.entries(s.loads ?? {})) share[m] = (share[m] ?? 1) * (1 - cardioDepth(l) * (1 - recovered(h, hoursNeeded(m, l, scales[m] ?? 1) * (s.clock ?? 1))));
    for (const [m, l] of load) {
      const r = recovered(h, hoursNeeded(m, l, scales[m] ?? 1));
      share[m] = (share[m] ?? 1) * r;
    }
  }
  return Object.fromEntries(Object.entries(share).map(([m, v]) => [m, Math.round(v * 100)]));
}

/** One time an exercise was done: when, how strong (best e1RM), and whether the day counts. */
export interface Outing { exerciseId: string; muscle: string; at: number; e1rm: number; counted: boolean; load: number; /** Cardio still in the muscle: this comparison would blame your lifting for it. */ cardio?: boolean }

/**
 * Your own recovery speed per muscle, from your sets: each time an exercise comes back, did its best set hold
 * (e1RM at least 97% of last time) after that many hours? A scale under 1 means you recover faster than the
 * default, over 1 slower. Needs 6 or more comparisons per muscle, and is pulled towards 1 while there are few.
 */
export function personalScale(outings: Outing[], minPairs = 6): Record<string, { scale: number; pairs: number }> {
  const byEx = new Map<string, Outing[]>();
  for (const o of outings) { const a = byEx.get(o.exerciseId) ?? []; a.push(o); byEx.set(o.exerciseId, a); }
  const pairs = new Map<string, { h: number; ok: boolean; load: number }[]>();
  for (const list of byEx.values()) {
    list.sort((a, b) => a.at - b.at);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (!a.counted || !b.counted || a.cardio || b.cardio || a.e1rm <= 0) continue;
      const h = (b.at - a.at) / 3600000;
      if (h < 12 || h > 10 * 24) continue;
      const p = pairs.get(a.muscle) ?? [];
      p.push({ h, ok: b.e1rm >= a.e1rm * 0.97, load: a.load });
      pairs.set(a.muscle, p);
    }
  }
  const out: Record<string, { scale: number; pairs: number }> = {};
  for (const [m, ps] of pairs) {
    if (ps.length < minPairs) continue;
    // Pick the scale whose prediction (90%+ recovered = holds) agrees with most comparisons; ties go to 1.
    let best = 1, bestScore = -1;
    for (let k = 0.6; k <= 1.61; k += 0.05) {
      const sc = Math.round(k * 100) / 100;
      const score = ps.reduce((n, p) => n + Number((recovered(p.h, hoursNeeded(m, p.load, sc)) >= 0.9) === p.ok), 0);
      if (score > bestScore || (score === bestScore && Math.abs(sc - 1) < Math.abs(best - 1))) { best = sc; bestScore = score; }
    }
    const n = ps.length;
    out[m] = { scale: Math.round((1 + (best - 1) * (n / (n + 10))) * 100) / 100, pairs: n };
  }
  return out;
}
