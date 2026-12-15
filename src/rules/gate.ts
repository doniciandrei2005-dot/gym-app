import type { GateRule } from '../config/defaults';

export type Readiness = 'full' | 'all_sets_2_short' | 'reduced';

/** Readiness gate from set 1 of the gate exercise. target = that set's recommended reps (relative mode). */
export function gateVerdict(rule: GateRule, reps: number, target: number): Readiness {
  if (rule.mode === 'relative') {
    const short = target - reps;
    if (short <= rule.full) return 'full';
    return rule.allSetsTwoShort !== undefined && short <= rule.allSetsTwoShort ? 'all_sets_2_short' : 'reduced';
  }
  if (reps >= rule.full) return 'full';
  if (rule.allSetsTwoShort !== undefined && reps >= rule.allSetsTwoShort) return 'all_sets_2_short';
  return 'reduced';
}

/** Go-home check from set 1 of the go-home exercise. */
export function goHome(rule: NonNullable<GateRule['goHome']>, reps: number, target: number): boolean {
  return rule.mode === 'relative' ? target - reps >= rule.threshold : reps < rule.threshold;
}
