// Travel gym (idea 21): on a trip, swap each planned exercise for one the hotel gym has,
// same movement first, then same main muscle. Your own exercises come before library ones.
import type { Exercise, Loading } from './types';
import { swapOptions, type LibraryExercise } from '../data/library';

export type Kit = 'gym' | 'dumbbells' | 'bodyweight';
export const KIT_LABEL: Record<Kit, string> = { gym: 'Full gym', dumbbells: 'Dumbbells and a bench', bodyweight: 'Body weight only' };
const ALLOWED: Record<Exclude<Kit, 'gym'>, Loading[]> = {
  dumbbells: ['dumbbell', 'kettlebell', 'bodyweight', 'bodyweight_plus_load'],
  bodyweight: ['bodyweight'],
};

export const fitsKit = (loading: Loading, kit: Kit) => kit === 'gym' || ALLOWED[kit].includes(loading);

/** The replacement for `cur` with this kit: null when it already fits or nothing fits (then it is left out). */
export function travelPick(cur: Exercise, mine: Exercise[], lib: LibraryExercise[], kit: Kit):
  { keep: true } | { mine: Exercise } | { lib: LibraryExercise } | { none: true } {
  if (fitsKit(cur.loading, kit)) return { keep: true };
  const ok = <T extends { loading: Loading }>(x: T) => fitsKit(x.loading, kit);
  const o = swapOptions(cur, mine, lib);
  const m = o.sameMine.find(ok);
  if (m) return { mine: m };
  const l = o.sameLib.find(ok);
  if (l) return { lib: l };
  const mm = o.muscleMine.find(ok);
  if (mm) return { mine: mm };
  const lm = cur.muscle ? lib.filter((x) => x.muscle === cur.muscle).find(ok) : undefined;
  return lm ? { lib: lm } : { none: true };
}

/** Whether `date` falls in one of the trips. */
export const onTrip = (date: string, trips: { start_date: string; end_date: string }[]) =>
  trips.some((t) => t.start_date <= date && date <= t.end_date);
