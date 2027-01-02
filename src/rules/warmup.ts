import { roundToStep } from './brzycki';
import { BAR_LOADINGS, BODYWEIGHT_LOADINGS, type Exercise } from './types';

type Scheme = { first: { count: number; sets: [number, number][] }; other: [number, number][] };
export interface WarmupSet { reps: number; weight: number }

/** Warm-up sets shown above set 1. Position is 0-based among the day's exercises. */
export function warmups(position: number, workingWeight: number, step: number,
  first: Scheme['first'], other: Scheme['other']): WarmupSet[] {
  const scheme = position < first.count ? first.sets : other;
  return scheme.map(([reps, frac]) => ({ reps, weight: roundToStep(workingWeight * frac, step) }));
}

/** What the warm-up rules need to know of an exercise in today's session. */
export interface WarmItem {
  key: string; plan: { weight: number; reps: number }[];
  logged: { logged_at: string }[]; warm?: { logged_at: string }[];
  /** How many warm-ups to do, when changed by hand (skipped or added). */ warmTarget?: number;
}

/** When the exercise was started (first warm-up or working set), null when it wasn't. */
const startedAt = (i: WarmItem): string | null => i.warm?.[0]?.logged_at ?? i.logged[0]?.logged_at ?? null;

/**
 * The exercise's place in the order you really train in, 0-based: how many others were started before it.
 * Exercises you pass over don't count, so whichever two you do first get the full warm-up.
 */
export function startPosition(items: WarmItem[], key: string): number {
  const own = items.find((i) => i.key === key);
  const at = own ? startedAt(own) : null;
  return items.filter((i) => { const t = i.key === key ? null : startedAt(i); return t !== null && (at === null || t < at); }).length;
}

/** Every warm-up set of an exercise today, done ones included. */
export function warmupPlan(items: WarmItem[], key: string, ex: Pick<Exercise, 'loading' | 'weight_step' | 'bar_weight'>,
  first: Scheme['first'], other: Scheme['other']): WarmupSet[] {
  const item = items.find((i) => i.key === key);
  const work = item?.plan[0];
  if (!item || !work) return [];
  const body = BODYWEIGHT_LOADINGS.includes(ex.loading);
  // A part of the added weight says nothing for bodyweight lifts, and a new lift has no weight yet: none by itself.
  let sets: WarmupSet[] = body || !(work.weight > 0) ? [] : warmups(startPosition(items, key), work.weight, ex.weight_step, first, other);
  // A bar can't weigh less than itself.
  if (BAR_LOADINGS.includes(ex.loading)) sets = sets.map((x) => ({ ...x, weight: Math.max(x.weight, Math.min(ex.bar_weight ?? 20, work.weight)) }));
  const target = item.warmTarget ?? sets.length;
  const extra = sets[sets.length - 1] ?? { reps: Math.min(5, work.reps), weight: ex.loading === 'assisted' ? work.weight : 0 };
  return Array.from({ length: target }, (_, i) => sets[i] ?? extra);
}
