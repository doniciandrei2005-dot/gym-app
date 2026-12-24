import { halfOf } from '../lib/days';

/**
 * Next day type: the one after the last session's day type in the rotation. When your last session was of another
 * program (push, then upper/lower), the next day is the first one for the other half of the body.
 */
export function nextDayType(rotation: string[], lastDayTypes: string[]): string {
  const lift = [...lastDayTypes].reverse().find((d) => rotation.includes(d) || halfOf(d));
  if (lift && !rotation.includes(lift)) return rotation.find((d) => halfOf(d) && halfOf(d) !== halfOf(lift)) ?? rotation[0];
  const last = [...lastDayTypes].reverse().find((d) => rotation.includes(d));
  if (!last) return rotation[0];
  return rotation[(rotation.indexOf(last) + 1) % rotation.length];
}

/** Consecutive training days ending yesterday (dates yyyy-mm-dd). Today's date is passed in. */
export function daysInARow(sessionDates: string[], today: string): number {
  const set = new Set(sessionDates);
  let n = 0;
  const d = new Date(today + 'T12:00:00Z');
  for (;;) {
    d.setUTCDate(d.getUTCDate() - 1);
    if (!set.has(d.toISOString().slice(0, 10))) return n;
    n++;
  }
}

/**
 * Abs every other session (push, pull and legs alike), alternating exercises.
 * history: rotation sessions, oldest first, each with the abs exercise done (or null).
 */
export function absToday(history: (string | null)[], absExercises: string[]): string | null {
  if (!absExercises.length) return null;
  const last = history[history.length - 1];
  if (last !== undefined && last !== null) return null; // abs last session: off today
  const lastDone = [...history].reverse().find((x) => x !== null) ?? null;
  if (lastDone === null) return absExercises[0];
  const i = absExercises.indexOf(lastDone);
  return absExercises[(i + 1) % absExercises.length];
}
