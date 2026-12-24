// Daily effort target (idea 27): a 0-10 load target from this morning's recovery,
// and today's load from working sets and cardio minutes on the same scale.
import { isHardKind } from './cardio';
import type { Verdict } from './recovery';

/** 3 working sets or 10 cardio minutes = 1 point; hard cardio (4x4, sprints) counts double. */
export function dayLoad(sets: number, cardio: { kind: string; minutes: number | null }[]): number {
  const cardioPts = cardio.reduce((n, c) => n + ((c.minutes ?? (c.kind === 'sprint' ? 5 : isHardKind(c.kind) ? 28 : 0)) / 10) * (isHardKind(c.kind) || c.kind === 'sprint' ? 2 : 1), 0);
  return Math.min(10, Math.round((sets / 3 + cardioPts) * 10) / 10);
}

/**
 * Watch exercise minutes you did not log (walks, sport, a bike ride): Apple's exercise minutes for the day less the
 * minutes of logged sessions and cardio. Counted as easy cardio (10 min = 1 point) so the effort bar sees them.
 */
export function unloggedMinutes(watchMin: number | null, sessions: { started_at?: string | null; ended_at?: string | null }[], cardioMin: number): number {
  if (!watchMin) return 0;
  const lifted = sessions.reduce((a, x) => {
    const m = x.started_at && x.ended_at ? (Date.parse(x.ended_at) - Date.parse(x.started_at)) / 60000 : 0;
    return a + (m > 0 && m < 240 ? m : 0);
  }, 0);
  return Math.max(0, Math.round(watchMin - lifted - cardioMin));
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
