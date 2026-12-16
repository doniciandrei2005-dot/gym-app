// Daily effort target (idea 27): a 0-10 load target from this morning's recovery,
// and today's load from working sets and cardio minutes on the same scale.
import type { Verdict } from './recovery';

/** 3 working sets or 10 cardio minutes = 1 point; hard cardio (4x4, sprints) counts double. */
export function dayLoad(sets: number, cardio: { kind: string; minutes: number | null }[]): number {
  const cardioPts = cardio.reduce((n, c) => n + ((c.minutes ?? (c.kind === 'sprint' ? 5 : c.kind === '4x4' ? 28 : 0)) / 10) * (c.kind === '4x4' || c.kind === 'sprint' ? 2 : 1), 0);
  return Math.min(10, Math.round((sets / 3 + cardioPts) * 10) / 10);
}

/** Target for the day: rest 2, reduce 4, not-counted day 6, normal day 5-9 by score. Null without a verdict. */
export function effortTarget(verdict: Verdict, score: number | null, centre = 50): number | null {
  if (verdict === 'unknown') return null;
  if (verdict === 'rest') return 2;
  if (verdict === 'reduce') return 4;
  if (verdict === 'train_excluded') return 6;
  if (score === null) return 7;
  return Math.max(5, Math.min(9, Math.round(7 + (score - centre) / 12)));
}

export function effortText(load: number, target: number): string {
  const l = Math.round(load);
  if (l >= target + 2) return 'Above today\'s target: an easy evening helps tomorrow.';
  if (l >= target) return 'Target reached for today.';
  if (l === 0) return 'Nothing logged yet today.';
  return `${target - l} more to reach today's target.`;
}
