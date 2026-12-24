// The checks behind "Did it help?": what a tip changes, which lifts to watch, and putting it back (rules/trials.ts).
import type { Settings } from '../config/defaults';
import type { Tip } from '../rules/tips';
import type { TrainingData } from './training';
import { bodyweightToday, storeCache } from './training';
import type { FoodData } from './food';
import { saveTarget } from './food';
import { save } from './outbox';
import { byExercise } from './stats';
import { targetFor } from '../rules/nutrition';
import { growth, TRIAL_DAYS, type Growth, type Trial, type Undo } from '../rules/trials';
import { addDays, localDate, uuid } from '../lib/dates';

const program = (t: TrainingData) => t.slots.filter((x) => !x.backup_for && !x.abs_rotation);

export function growthOf(t: TrainingData, s: Settings, lifts: string[], from: string, to: string): Growth | null {
  return growth(byExercise(t, s.training.sore), t.exercises, lifts, from, to, s.training.maxRepsForProjection, bodyweightToday(t));
}

/**
 * The check for a tip you are about to apply; call it before the change is made. Null for the tips that only correct
 * a formula (your own score weights, kcal per kg): they change no training or food.
 */
export function trialFor(tip: Tip, t: TrainingData, f: FoodData | null, s: Settings): Trial | null {
  const a = tip.apply, today = localDate();
  if (!a || a.kind === 'scoreWeights' || a.kind === 'kcalPerKg') return null;
  const slot = (id: string) => t.slots.find((x) => x.id === id);
  const muscle = (id: string | undefined) => t.exercises.find((e) => e.id === id)?.muscle;
  const sameMuscle = (exId: string | undefined) => program(t).map((x) => x.exercise_id).filter((id) => muscle(id) && muscle(id) === muscle(exId));
  let lifts = program(t).map((x) => x.exercise_id), watch: string[] | null = null, undo: Undo | null = null;
  if (a.kind === 'sets') { const x = slot(a.slotId); if (!x) return null; lifts = sameMuscle(x.exercise_id); undo = { slots: [{ id: x.id, sets: x.sets }] }; }
  if (a.kind === 'moveSet') {
    const x = slot(a.fromSlotId), y = slot(a.toSlotId); if (!x || !y) return null;
    lifts = sameMuscle(y.exercise_id); undo = { slots: [{ id: x.id, sets: x.sets }, { id: y.id, sets: y.sets }] };
  }
  if (a.kind === 'first') {
    const x = slot(a.slotId); if (!x) return null;
    lifts = [x.exercise_id]; undo = { slots: t.slots.filter((z) => z.day_type === x.day_type).map((z) => ({ id: z.id, position: z.position })) };
  }
  if (a.kind === 'swap') {
    lifts = [a.from]; watch = []; // the new exercise's id is filled in once it exists
    undo = { slots: t.slots.filter((x) => x.exercise_id === a.from).map((x) => ({ id: x.id, exercise_id: a.from })), bringBack: a.from };
  }
  const cur = f ? targetFor(today, f.targets) : null;
  if (a.kind === 'kcalUp') { if (!cur) return null; undo = { kcal: a.kcal, carbs: Math.round(a.kcal / 4) }; }
  if (a.kind === 'proteinFloor') { if (!cur) return null; undo = { proteinFloor: cur.protein_floor, protein: cur.protein }; }
  return { id: uuid(), tip: tip.id, title: tip.title, at: today, lifts: [...new Set(watch ?? lifts)], before: growthOf(t, s, lifts, addDays(today, -TRIAL_DAYS), today), undo };
}

/** Strength growth since the change. */
export const afterOf = (x: Trial, t: TrainingData, s: Settings) => growthOf(t, s, x.lifts, x.at, localDate());

/** Puts the change back. What you changed yourself since then stays. */
export function undoTrial(x: Trial, t: TrainingData, f: FoodData | null, updateFood: (d: FoodData) => void) {
  const u = x.undo;
  if (!u) return;
  for (const c of u.slots ?? []) {
    const slot = t.slots.find((z) => z.id === c.id);
    if (!slot) continue;
    if (c.exercise_id && u.retire && slot.exercise_id !== u.retire) continue; // you picked another exercise there meanwhile
    Object.assign(slot, c);
    save('template_slots', { ...slot, program_version_id: t.programVersionId });
  }
  const active = (id: string | undefined, on: boolean) => {
    const e = t.exercises.find((z) => z.id === id);
    if (e && e.active !== on && (on || !t.slots.some((z) => z.exercise_id === id))) { e.active = on; save('exercises', { ...e }); }
  };
  active(u.bringBack, true); active(u.retire, false);
  storeCache(t);
  const today = localDate(), cur = f ? targetFor(today, f.targets) : null;
  if (!f || !cur || (u.kcal === undefined && u.proteinFloor === undefined)) return;
  const { id: _i, start_date: _s, reason: _r, ...vals } = cur;
  const k = u.kcal ?? 0;
  updateFood(saveTarget(f, { ...vals, kcal: cur.kcal - k, kcal_low: cur.kcal_low - k, kcal_high: cur.kcal_high - k,
    net_carbs: cur.net_carbs == null ? null : cur.net_carbs - (u.carbs ?? 0),
    protein_floor: u.proteinFloor ?? cur.protein_floor, protein: u.protein ?? cur.protein,
    id: uuid(), start_date: today, reason: `Tips: put back "${x.title}"` }));
}
