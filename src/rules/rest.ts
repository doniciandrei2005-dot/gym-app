// Your own best rest per exercise (idea 46) and effort from rep drop-off (idea 47), from your logged sets.

/** Seconds a set takes before it is logged; the time between two logs minus this is the rest. */
export const SET_SECONDS = 40;

export interface TimedSet { session_id: string; exercise_id: string; set_number: number; weight: number; reps: number; at?: number }

/** Pairs of back-to-back sets at the same weight: rest before the second, and the share of reps it kept. */
export function restPairs(sets: TimedSet[], exerciseId: string): { rest: number; kept: number }[] {
  const bySession = new Map<string, TimedSet[]>();
  for (const s of sets) if (s.exercise_id === exerciseId && s.at) (bySession.get(s.session_id) ?? bySession.set(s.session_id, []).get(s.session_id)!).push(s);
  const out: { rest: number; kept: number }[] = [];
  for (const list of bySession.values()) {
    list.sort((a, b) => a.at! - b.at!);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (a.weight !== b.weight || a.reps <= 0) continue;
      const rest = (b.at! - a.at!) / 1000 - SET_SECONDS;
      if (rest < 30 || rest > 480) continue; // logged late, a superset partner, or a break
      out.push({ rest, kept: b.reps / a.reps });
    }
  }
  return out;
}

export interface BestRest {
  /** The shortest rest (s) that keeps almost as many reps as resting longer. */
  seconds: number;
  /** Reps kept on the next set per rest band. */
  bands: { from: number; to: number; kept: number; n: number }[];
  pairs: number;
}

const BANDS = [[30, 90], [90, 135], [135, 180], [180, 240], [240, 480]] as const;

/**
 * Best rest from your own sets: bands of rest with at least 4 pairs each, and the shortest band whose reps kept is
 * within 3 points of the best band. Needs 16 pairs and two bands.
 */
export function bestRest(pairs: { rest: number; kept: number }[]): BestRest | null {
  if (pairs.length < 16) return null;
  const bands = BANDS.map(([from, to]) => {
    const xs = pairs.filter((p) => p.rest >= from && p.rest < to);
    return { from, to, n: xs.length, kept: xs.length ? xs.reduce((s, p) => s + p.kept, 0) / xs.length : 0 };
  }).filter((b) => b.n >= 4);
  if (bands.length < 2) return null;
  const top = Math.max(...bands.map((b) => b.kept));
  const pick = bands.find((b) => b.kept >= top - 0.03)!;
  // The middle of the band, rounded to 15 s; the open last band counts from its start.
  const sec = pick.to === 480 ? pick.from : (pick.from + pick.to) / 2;
  return { seconds: Math.round(sec / 15) * 15, bands: bands.map((b) => ({ ...b, kept: Math.round(b.kept * 100) / 100 })), pairs: pairs.length };
}

/** Rep drop-off from the first to the last set at the first set's weight (0.2 = lost 20% of the reps); null under 2 sets. */
export function dropOff(sets: { weight: number; reps: number }[]): number | null {
  if (sets.length < 2 || sets[0].reps <= 0) return null;
  const same = sets.filter((s) => s.weight === sets[0].weight);
  if (same.length < 2) return null;
  return Math.max(0, (same[0].reps - same[same.length - 1].reps) / same[0].reps);
}

export function effortLabel(drop: number): string {
  return drop < 0.08 ? 'easy: reps to spare' : drop < 0.22 ? 'solid' : 'hard: close to failure';
}

/** A session's effort as a recovery multiplier: 1 at a 15% mean drop-off, up to 1.15 when much harder, down to 0.9 when easy. */
export function effortFactor(drops: number[]): number {
  if (!drops.length) return 1;
  const m = drops.reduce((a, b) => a + b, 0) / drops.length;
  return Math.round(Math.min(1.15, Math.max(0.9, 1 + (m - 0.15))) * 100) / 100;
}

/** Your usual share of reps kept from one set to the next at the same weight, with a rest of at least `minRest` s. */
export function usualKept(pairs: { rest: number; kept: number }[], minRest: number): number | null {
  const xs = pairs.filter((p) => p.rest >= minRest - 15).map((p) => p.kept).sort((a, b) => a - b);
  if (xs.length < 6) return null;
  const m = xs.length >> 1;
  return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
}

/** Reps kept when no history: about 88% (a 10-15% drop from set to set near failure with 2-3 min rest, de Salles 2009). */
export const DEFAULT_KEPT = 0.88;

export interface AdaptiveRest { seconds: number; change: number; note: string | null }

/**
 * Rest after a set, from how tired the muscle got (reps lost is the standard field sign of fatigue; Sánchez-Medina
 * 2011 showed loss within sets tracks it). Longer rest keeps more reps on the next set (de Salles 2009, Grgic 2017).
 * - After set 1: reps short of the plan. 1 short +30 s, 2+ short +60 s; 2+ over the plan −15 s.
 * - After set 2 on: reps kept against the set before at the same weight (other weight: 3 × the e1RM drop), compared
 *   with your usual. 4 points worse +15 s, 8 points +30 s, 15 points +60 s; 6 points better −15 s.
 * Always within min..max, rounded to 15 s.
 */
export function adaptiveRest(base: number, setNumber: number, cur: { weight: number; reps: number; planned: number | null; e1rm: number },
  prev: { weight: number; reps: number; e1rm: number } | null, usual: number | null, bounds: { minSeconds: number; maxSeconds: number }): AdaptiveRest {
  let change = 0, note: string | null = null;
  if (setNumber === 1 || !prev) {
    if (cur.planned !== null) {
      const short = cur.planned - cur.reps;
      if (short >= 2) { change = 60; note = `${short} reps under plan`; }
      else if (short === 1) { change = 30; note = '1 rep under plan'; }
      else if (short <= -2) { change = -15; note = `${-short} reps over plan`; }
    }
  } else if (prev.reps > 0) {
    const kept = Math.abs(cur.weight - prev.weight) < 1e-6 ? cur.reps / prev.reps : 1 - 3 * (1 - cur.e1rm / Math.max(1e-6, prev.e1rm));
    const exp = usual ?? DEFAULT_KEPT;
    const worse = exp - kept;
    const lost = Math.abs(cur.weight - prev.weight) < 1e-6 ? prev.reps - cur.reps : null;
    const what = lost !== null ? (lost > 0 ? `lost ${lost} rep${lost > 1 ? 's' : ''} from set ${setNumber - 1}` : `kept all reps from set ${setNumber - 1}`) : `${Math.round((1 - kept) * 100)}% down from set ${setNumber - 1}`;
    if (worse >= 0.15) change = 60;
    else if (worse >= 0.08) change = 30;
    else if (worse >= 0.04) change = 15;
    else if (worse <= -0.06) change = -15;
    if (change) note = `${what}, ${change > 0 ? 'more' : 'less'} than your usual`;
  }
  const lo = Math.min(bounds.minSeconds, bounds.maxSeconds), hi = Math.max(bounds.minSeconds, bounds.maxSeconds);
  const seconds = Math.max(lo, Math.min(hi, Math.round((base + change) / 15) * 15));
  return { seconds, change: seconds - base, note: seconds !== base ? note : null };
}
