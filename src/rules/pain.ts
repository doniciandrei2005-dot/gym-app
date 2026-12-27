// Pain leads to a plan (idea 148): after "Stop this exercise" the app asks where and how bad, then can leave out the
// lifts that load that spot until it is pain-free (the injury mode of 0039). Pure functions; no database, no clock.
// The map says which movements usually load a spot. It is a starting list to edit, not a diagnosis.
import type { Exercise } from './types';
import { movementOf } from '../data/library';
import { addDays } from '../lib/dates';
import type { Injury, LadderStep } from '../data/coachday';

export interface Area { key: string; label: string; movements: string[]; /** Exercises that load it though their movement usually doesn't. */ names?: RegExp }
export const AREAS: Area[] = [
  { key: 'front_shoulder', label: 'Front shoulder', movements: ['horizontal_press', 'incline_press', 'dip', 'chest_fly', 'vertical_press', 'front_raise'], names: /bayesian|incline .*curl/i },
  { key: 'side_shoulder', label: 'Side or back of shoulder', movements: ['vertical_press', 'incline_press', 'lateral_raise', 'rear_delt', 'dip'] },
  { key: 'chest', label: 'Chest', movements: ['horizontal_press', 'incline_press', 'dip', 'chest_fly'] },
  { key: 'elbow', label: 'Elbow', movements: ['triceps_extension', 'triceps_overhead', 'triceps_pushdown', 'curl', 'hammer_curl', 'dip'] },
  { key: 'wrist', label: 'Wrist or forearm', movements: ['wrist_curl', 'curl', 'hammer_curl', 'horizontal_press', 'carry'] },
  { key: 'upper_back', label: 'Neck or upper back', movements: ['shrug', 'horizontal_row', 'vertical_pull', 'rear_delt', 'carry'] },
  { key: 'lower_back', label: 'Lower back', movements: ['hinge', 'squat', 'back_extension', 'carry'] },
  { key: 'hip', label: 'Hip or groin', movements: ['squat', 'lunge', 'hinge', 'hip_thrust', 'hip_adduction', 'hip_abduction', 'leg_raise'] },
  { key: 'knee', label: 'Knee', movements: ['squat', 'lunge', 'leg_extension'] },
  { key: 'hamstring', label: 'Back of thigh', movements: ['leg_curl', 'hinge', 'back_extension'] },
  { key: 'ankle', label: 'Calf or ankle', movements: ['calf_raise', 'lunge', 'squat'] },
];
/** Pain at rest this bad, or this many days without clear progress: time for a doctor or physio. */
export const PAIN_SEVERE = 7;
export const DOCTOR_DAYS = 21;

type Ex = Pick<Exercise, 'id' | 'name' | 'movement'>;
export const loads = (area: Area, ex: Ex): boolean => {
  const mv = movementOf(ex);
  return (!!mv && area.movements.includes(mv)) || !!area.names?.test(ex.name);
};
/** Every spot, the ones this lift loads first. */
export const areasFor = (ex: Ex): Area[] => [...AREAS].sort((a, b) => Number(loads(b, ex)) - Number(loads(a, ex)));

/** Lifts of the program that load the spot, the painful one always first. */
export function affected(area: Area, painful: Ex, program: Ex[]): Ex[] {
  const seen = new Set([painful.id]);
  return [painful, ...program.filter((e) => !seen.has(e.id) && loads(area, e) && !!seen.add(e.id))];
}

const LADDER: LadderStep[] = [
  { step: 1, text: 'Pain at 2 or less for three days in a row.', done_on: null },
  { step: 2, text: 'One left-out lift with a very light weight, 2 slow sets of 12, without pain during or the day after.', done_on: null },
  { step: 3, text: 'Tap "It\'s healed": the lifts come back at 60%, then 80%, then your usual weight.', done_on: null },
];

/**
 * The injury to save. A movement is left out as a whole when every affected lift of it is left out (so swaps with
 * the same movement stay out too); other lifts one by one. An active injury of the same spot is added to.
 */
export function painInjury(x: { id: string; area: Area; side: Injury['side']; pain: number; date: string; leaveOut: Ex[]; offered: Ex[]; old?: Injury | null }): Injury {
  const outIds = new Set(x.leaveOut.map((e) => e.id));
  const whole = new Set<string>();
  for (const e of x.leaveOut) {
    const mv = movementOf(e);
    if (mv && x.area.movements.includes(mv) && x.offered.every((o) => movementOf(o) !== mv || outIds.has(o.id))) whole.add(mv);
  }
  const single = x.leaveOut.filter((e) => !whole.has(movementOf(e) ?? '')).map((e) => e.id);
  const check = { date: x.date, pain: Math.max(0, Math.min(10, Math.round(x.pain))), note: null };
  if (x.old) return { ...x.old, avoid_movements: [...new Set([...x.old.avoid_movements, ...whole])], avoid_exercises: [...new Set([...x.old.avoid_exercises, ...single])],
    checks: [...x.old.checks.filter((c) => c.date !== x.date), check] };
  return { id: x.id, area: x.area.label.toLowerCase(), side: x.side, started_on: x.date, status: 'active', healed_on: null, avoid_movements: [...whole], avoid_exercises: single,
    ladder: LADDER.map((l) => ({ ...l })), checks: [check], note: null, see_doctor_by: x.pain >= PAIN_SEVERE ? x.date : addDays(x.date, DOCTOR_DAYS) };
}

/** The newest pain mark per exercise, until you train that lift again without one (idea 174: it used to lapse after 14
 *  days, also when the lift hadn't come up since). Marks older than `days` are left alone. */
export function recentPain(sets: { id?: string; session_id: string; exercise_id: string; pain?: boolean }[], dateOf: Map<string, string>, today: string, days = 90): { exerciseId: string; date: string }[] {
  const out = new Map<string, string>(), trained = new Map<string, string>();
  for (const x of sets) {
    const d = dateOf.get(x.session_id);
    if (!d) continue;
    if (d > (trained.get(x.exercise_id) ?? '')) trained.set(x.exercise_id, d);
    if (x.pain && d >= addDays(today, -days) && d < today && d > (out.get(x.exercise_id) ?? '')) out.set(x.exercise_id, d);
  }
  // Trained since without a new mark: it is over.
  return [...out].filter(([id, d]) => trained.get(id) === d).map(([exerciseId, date]) => ({ exerciseId, date }));
}
