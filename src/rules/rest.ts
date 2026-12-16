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
