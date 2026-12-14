import { roundToStep } from './brzycki';

/** Warm-up sets shown above set 1. Position is 0-based among the day's exercises. */
export function warmups(position: number, workingWeight: number, step: number,
  first: { count: number; sets: [number, number][] }, other: [number, number][]): { reps: number; weight: number }[] {
  const scheme = position < first.count ? first.sets : other;
  return scheme.map(([reps, frac]) => ({ reps, weight: roundToStep(workingWeight * frac, step) }));
}
