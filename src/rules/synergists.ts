// How much each movement works the muscles around its main one. A share is the part of a direct, hard set that
// one set of the movement counts as for that muscle: 1 = the main muscle, 0.5 = half a set.
//
// Basis: Pelland et al. 2024 (Sports Med, meta-regression of 67 studies) found indirect sets fit growth best at
// about half a direct set on average; how much each helper muscle gets is set by how hard it works in the movement,
// from EMG and growth studies (e.g. front delts and triceps in pressing: Brandão 2020, Barbalho 2020; glutes and
// adductors in squats: Kubo 2019; biceps in pulldowns and rows; forearms in hammer curls). Helpers that only
// stabilise get 0.1 to 0.2; helpers that move the weight through a full range get 0.4 to 0.6.
// These are estimates, so no helper counts more than 0.6: the main muscle always gets the most.
import type { Exercise } from './types';
import { movementOf } from '../data/library';

/** Per movement: every muscle it works, the usual main muscle at 1. */
export const SYNERGISTS: Record<string, Record<string, number>> = {
  horizontal_press: { chest: 1, front_delts: 0.5, triceps: 0.4 },
  incline_press: { chest: 1, front_delts: 0.6, triceps: 0.4 },
  dip: { chest: 1, triceps: 0.6, front_delts: 0.4 },
  chest_fly: { chest: 1, front_delts: 0.2 },
  vertical_press: { front_delts: 1, side_delts: 0.4, triceps: 0.4, upper_back: 0.15 },
  front_raise: { front_delts: 1, side_delts: 0.2, chest: 0.15 },
  lateral_raise: { side_delts: 1, upper_back: 0.2, front_delts: 0.15 },
  rear_delt: { rear_delts: 1, upper_back: 0.4 },
  triceps_pushdown: { triceps: 1 },
  triceps_overhead: { triceps: 1 },
  triceps_extension: { triceps: 1 },
  vertical_pull: { lats: 1, biceps: 0.4, upper_back: 0.35, rear_delts: 0.25 },
  lat_isolation: { lats: 1, triceps: 0.15 },
  horizontal_row: { upper_back: 1, lats: 0.6, rear_delts: 0.4, biceps: 0.35 },
  shrug: { upper_back: 1, forearms: 0.2 },
  curl: { biceps: 1, forearms: 0.2 },
  hammer_curl: { biceps: 1, forearms: 0.45 },
  wrist_curl: { forearms: 1 },
  carry: { forearms: 1, upper_back: 0.35, abs: 0.2 },
  squat: { quads: 1, glutes: 0.5, adductors: 0.45 },
  lunge: { quads: 1, glutes: 0.6, adductors: 0.4 },
  leg_extension: { quads: 1 },
  hinge: { hamstrings: 1, glutes: 0.6, lower_back: 0.45, adductors: 0.3, upper_back: 0.15 },
  back_extension: { lower_back: 1, glutes: 0.5, hamstrings: 0.5 },
  leg_curl: { hamstrings: 1, calves: 0.1 },
  hip_thrust: { glutes: 1, hamstrings: 0.25, quads: 0.2 },
  hip_abduction: { glutes: 1 },
  hip_adduction: { adductors: 1 },
  calf_raise: { calves: 1 },
  abs_flexion: { abs: 1 },
  leg_raise: { abs: 1 },
  rotation: { abs: 1 },
};

/** Most a helper muscle can count for. */
export const MAX_SHARE = 0.6;
/** A helper you picked that the movement's table doesn't list. */
export const DEFAULT_SHARE = 0.3;

type Ex = Pick<Exercise, 'muscle' | 'secondary_muscles'> & { name?: string; movement?: string | null };

/** The movement's own helpers (not the main muscle), strongest first. */
export function defaultSecondary(ex: Ex): string[] {
  const t = tableOf(ex);
  return Object.entries(t).filter(([m]) => m !== ex.muscle).sort((a, b) => b[1] - a[1]).map(([m]) => m);
}

function tableOf(ex: Ex): Record<string, number> {
  const mv = ex.movement ?? (ex.name ? movementOf({ name: ex.name }) : null);
  return (mv && SYNERGISTS[mv]) || {};
}

/** Share of a set that counts for one helper muscle of this exercise. */
export function shareOf(ex: Ex, muscle: string): number {
  const v = tableOf(ex)[muscle];
  return Math.min(MAX_SHARE, v ?? DEFAULT_SHARE);
}

/**
 * Muscles an exercise works, with weights: main muscle 1, each helper its share for this movement.
 * Your own list of helpers wins; with none set, the movement's usual helpers count.
 */
export function muscleShares(ex: Ex | undefined): [string, number][] {
  if (!ex) return [];
  const out: [string, number][] = ex.muscle ? [[ex.muscle, 1]] : [];
  const mine = ex.secondary_muscles ?? [];
  const list = mine.length ? mine : defaultSecondary(ex);
  for (const m of list) if (m && m !== ex.muscle && !out.some(([k]) => k === m)) out.push([m, shareOf(ex, m)]);
  return out;
}

/** "45%" */
export const pct = (w: number) => `${Math.round(w * 100)}%`;
