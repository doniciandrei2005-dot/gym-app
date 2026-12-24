// Work around a sore lift (idea 102): swap it or leave it out while it hurts, then come back in lighter steps.
// Pure functions: no database, no clock.
import type { Exercise, SetPlan } from './types';
import { roundToStep } from './brzycki';

export interface SoreLift {
  exerciseId: string; /** First day it was sore. */ since: string;
  /** What to do instead: another exercise, or null to leave it out. */ swapTo: string | null;
  /** The day you started trying it again; null while it still hurts. */ backFrom: string | null;
}
/** Share of your usual weight for each session back. After the last one the lift counts as normal again. */
export const BACK_STEPS = [0.6, 0.8];
/** Still sore after this many days: time to have it looked at. */
export const SORE_LONG_DAYS = 21;

export type SoreState = { kind: 'out'; days: number; long: boolean } | { kind: 'back'; step: number; frac: number } | { kind: 'over' };

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** Where a sore lift stands on `today`, from the dates it was trained since coming back. */
export function soreState(e: SoreLift, trained: string[], today: string): SoreState {
  if (!e.backFrom) { const n = days(e.since, today); return { kind: 'out', days: n, long: n >= SORE_LONG_DAYS }; }
  const step = new Set(trained.filter((d) => d >= e.backFrom! && d < today)).size;
  return step >= BACK_STEPS.length ? { kind: 'over' } : { kind: 'back', step, frac: BACK_STEPS[step] };
}

/** Days whose sessions of this lift are not a fair read of its strength: sore, or a lighter step back. */
export function soreDay(e: SoreLift, trained: string[], date: string): boolean {
  if (date < e.since) return false;
  if (!e.backFrom || date < e.backFrom) return true;
  const back = [...new Set(trained.filter((d) => d >= e.backFrom!))].sort();
  const i = back.indexOf(date);
  return i >= 0 ? i < BACK_STEPS.length : back.length < BACK_STEPS.length;
}

/** The plan at a share of the usual weight, reps the same. Body-weight-only lifts drop reps instead; an assisted machine gets more help. */
export function lighter(ex: Exercise, plan: SetPlan[], frac: number, bw: number | null): SetPlan[] {
  return plan.map((p) => {
    if (ex.loading === 'bodyweight') return { ...p, reps: Math.max(1, Math.round(p.reps * frac)), min: false };
    if (ex.loading === 'assisted') return bw ? { ...p, weight: roundToStep(bw - (bw - p.weight) * frac, ex.weight_step), min: false } : { ...p, min: false };
    if (ex.loading === 'bodyweight_plus_load' && p.weight <= 0) return { ...p, reps: Math.max(1, Math.round(p.reps * frac)), min: false };
    const floor = ex.loading === 'barbell' || ex.loading === 'smith' ? ex.bar_weight ?? 0 : 0;
    return { ...p, weight: Math.max(floor, roundToStep(p.weight * frac, ex.weight_step)), min: false };
  });
}
