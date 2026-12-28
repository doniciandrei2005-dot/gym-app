// How much each movement works the muscles around its main one. A share is the part of a direct, hard set that
// one set of the movement counts as for that muscle: 1 = a full set, 0.5 = half a set, 0 = studied and no growth.
//
// Where a training study measured the helper muscle's growth, the share is that growth against the growth from
// training it directly (MRI or ultrasound). Where only muscle activity was measured, it is the helper's EMG in
// this movement against its EMG in its own exercise. With neither, it is 0.5: Pelland et al. 2024 (SportRxiv,
// 67 studies) found counting a helper's sets as half a set ("fractional") predicted growth better than counting
// them fully or not at all. Muscles that only hold a position (grip, trunk) are left out.
//
// Sources:
//  [O13] Ogasawara 2013, Int J Clin Med 4:114. Bench press 6 wk, MRI: triceps +11.9% vs chest +17.6% (0.68);
//        low load +9.8% vs +21.1% (0.46). Mean 0.57.
//  [C20] Campos 2020, J Hum Kinet 75:5. EMG %MVIC, trained men. Front delt: shoulder press 33.3, bench 21.4,
//        lateral raise 21.2, fly 18.8. Side delt: lateral raise 30.3, shoulder press 27.9, bench 5.
//  [R20] Rodríguez-Ridao 2020, IJERPH 17:7339. Front delt EMG ~26% MVIC flat, ~33% at 30° incline (×1.27).
//  [G15] Gentil 2015, Asian J Sports Med 6:e24057. Lat pulldown only vs curl only, 10 wk: elbow flexors
//        +6.10% vs +5.83% (1.05). Beginners.
//  [M19] Mannarino 2019, J Strength Cond Res. One-arm row vs curl, 8 wk: elbow flexors +5.16% vs +11.06% (0.47).
//  [L04] Lehman 2004, Dyn Med 3:4. Lats work harder in a seated row than in wide or reverse-grip pulldowns.
//  [P23] Plotkin 2023, Front Physiol 14:1279170. Squat vs hip thrust 9 wk, MRI cm²: glute max SQ 6.5/9.2/13.8 vs
//        HT 7.1/9.6/15.3 (0.92); quads SQ 7.9 vs HT 4.3 (0.54); adductors SQ 4.2 vs HT 1.7; hamstrings ~no change.
//  [K19] Kubo 2019, Eur J Appl Physiol 119:1933. Full squat 10 wk, MRI: quads +4.9%, adductors +6.2%,
//        glute max +6.7%, hamstrings no change.
//  [P24] Pelland 2024, SportRxiv 460: fractional (0.5) counting fits best when nothing more specific is known.
import type { Exercise } from './types';
import { movementOf } from '../data/library';

/** Per movement: every muscle it works, the usual main muscle at 1. Comment = source. */
export const SYNERGISTS: Record<string, Record<string, number>> = {
  horizontal_press: { chest: 1, front_delts: 0.64 /* C20 21.4/33.3 */, triceps: 0.57 /* O13 */, side_delts: 0.17 /* C20 5/30.3 */ },
  incline_press: { chest: 1, front_delts: 0.81 /* C20 × R20 1.27 */, triceps: 0.57 /* O13, triceps EMG same at all angles R20 */ },
  dip: { chest: 1, triceps: 0.5, front_delts: 0.5 /* P24 */ },
  chest_fly: { chest: 1, front_delts: 0.56 /* C20 18.8/33.3 */ },
  vertical_press: { front_delts: 1, side_delts: 0.92 /* C20 27.9/30.3 */, triceps: 0.5 /* P24 */ },
  front_raise: { front_delts: 1, side_delts: 0.5 /* P24 */ },
  lateral_raise: { side_delts: 1, front_delts: 0.64 /* C20 21.2/33.3 */, upper_back: 0.5 /* P24, upper traps */ },
  rear_delt: { rear_delts: 1, upper_back: 0.5 /* P24 */ },
  triceps_pushdown: { triceps: 1 },
  triceps_overhead: { triceps: 1 },
  triceps_extension: { triceps: 1 },
  vertical_pull: { lats: 1, biceps: 1 /* G15 1.05 */, upper_back: 0.5, rear_delts: 0.5 /* P24 */ },
  lat_isolation: { lats: 1 },
  horizontal_row: { upper_back: 1, lats: 1 /* L04 */, biceps: 0.47 /* M19 */, rear_delts: 0.5 /* P24 */ },
  shrug: { upper_back: 1 },
  curl: { biceps: 1, forearms: 0.5 /* P24, brachioradialis */ },
  hammer_curl: { biceps: 1, forearms: 0.5 /* P24 */ },
  wrist_curl: { forearms: 1 },
  carry: { forearms: 1, upper_back: 0.5 /* P24 */ },
  squat: { quads: 1, glutes: 0.92 /* P23 */, adductors: 0.53 /* P23 4.2/7.9 vs quads */, hamstrings: 0 /* K19, P23 */ },
  lunge: { quads: 1, glutes: 0.92, adductors: 0.53 /* as squat, P23 */, hamstrings: 0 },
  leg_extension: { quads: 1 },
  hinge: { hamstrings: 1, glutes: 0.5, lower_back: 0.5, adductors: 0.5 /* P24 */ },
  back_extension: { lower_back: 1, glutes: 0.5, hamstrings: 0.5 /* P24 */ },
  leg_curl: { hamstrings: 1 },
  hip_thrust: { glutes: 1, quads: 0.54 /* P23 4.3/7.9 */, adductors: 0.21 /* P23 1.7/4.2 × 0.53 */, hamstrings: 0 /* P23 */ },
  hip_abduction: { glutes: 1 },
  hip_adduction: { adductors: 1 },
  calf_raise: { calves: 1 },
  abs_flexion: { abs: 1 },
  leg_raise: { abs: 1 },
  rotation: { abs: 1 },
};

/** A helper you picked that the movement's table doesn't list: half a set (P24). */
export const DEFAULT_SHARE = 0.5;

type Ex = Pick<Exercise, 'muscle' | 'secondary_muscles'> & { name?: string; movement?: string | null };

/** The movement's own helpers (not the main muscle), strongest first. */
export function defaultSecondary(ex: Ex): string[] {
  const t = tableOf(ex);
  let list = ordered.get(t);
  if (!list) { list = Object.entries(t).filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).map(([m]) => m); ordered.set(t, list); }
  return list.filter((m) => m !== ex.muscle);
}
const ordered = new WeakMap<Record<string, number>, string[]>();

const NONE: Record<string, number> = {};
function tableOf(ex: Ex): Record<string, number> {
  const mv = ex.movement ?? (ex.name ? movementOf({ name: ex.name }) : null);
  return (mv && SYNERGISTS[mv]) || NONE;
}

/** Share of a set that counts for one helper muscle of this exercise. */
export function shareOf(ex: Ex, muscle: string): number {
  const v = tableOf(ex)[muscle];
  return Math.min(1, v ?? DEFAULT_SHARE);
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
  for (const m of list) if (m && m !== ex.muscle && !out.some(([k]) => k === m)) { const w = shareOf(ex, m); if (w > 0) out.push([m, w]); }
  return out;
}

/** "45%" */
export const pct = (w: number) => `${Math.round(w * 100)}%`;

/** One muscle after a session: hard sets aimed at it, and what other exercises added through it. */
export interface SessionMuscle { muscle: string; direct: number; extra: number; from: string[] }

/** Direct and secondary sets per muscle for a list of exercises done (each with its working sets). */
export function sessionMuscles(done: { ex: Ex & { name: string }; sets: number }[]): SessionMuscle[] {
  const by = new Map<string, SessionMuscle>();
  for (const { ex, sets } of done) {
    if (!sets) continue;
    for (const [m, w] of muscleShares(ex)) {
      const r = by.get(m) ?? { muscle: m, direct: 0, extra: 0, from: [] };
      if (w >= 1 && m === ex.muscle) r.direct += sets;
      else { r.extra += sets * w; if (!r.from.includes(ex.name)) r.from.push(ex.name); }
      by.set(m, r);
    }
  }
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return [...by.values()].map((r) => ({ ...r, extra: r1(r.extra) })).sort((a, b) => b.direct + b.extra - (a.direct + a.extra));
}
