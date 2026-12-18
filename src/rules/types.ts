export type Loading = 'stack' | 'plates_total' | 'plates_per_side' | 'barbell' | 'smith' | 'dumbbell' | 'kettlebell'
  | 'bodyweight_plus_load' | 'bodyweight' | 'assisted';

/** Loading types whose logged weight is the bar plus plates (bar weight in Exercise.bar_weight). */
export const BAR_LOADINGS: Loading[] = ['barbell', 'smith'];
/** Loading types where bodyweight is part of the load. */
export const BODYWEIGHT_LOADINGS: Loading[] = ['bodyweight_plus_load', 'bodyweight', 'assisted'];

export interface Exercise {
  id: string;
  name: string;
  muscle: string | null;
  /** Other muscles it works; each counts for its share of a set (rules/synergists) in weekly sets, recovery and the muscle chart. Empty = the movement's usual helpers. */
  secondary_muscles?: string[];
  day_type: string | null;
  rep_min: number;
  rep_max: number;
  weight_step: number;
  loading: Loading;
  /** Heaviest the machine goes (same units as the logged weight); at it the plan adds reps and suggests a swap. */
  max_weight?: number | null;
  /** Rest between sets for this exercise in seconds; null = the general rest time. */
  rest_seconds?: number | null;
  /** Your note: seat height, grip, pin, cues. Shown on the card in the session. */
  note?: string | null;
  /** Movement pattern (keys in data/library MOVEMENTS); null = guessed from the name. */
  movement?: string | null;
  /** Barbell or Smith machine: the bar's own weight in kg (counted in the logged weight). */
  bar_weight?: number | null;
  active: boolean;
}

/** A logged set as the rules need it. weight = as loaded (added load for bodyweight_plus_load). */
export interface PastSet {
  set_number: number;
  weight: number;
  reps: number;
  bodyweight?: number | null;
}

export interface PastSession {
  date: string;      // yyyy-mm-dd
  day_type: string;
  sets: PastSet[];   // working sets of one exercise, in order
}

export interface SetPlan {
  weight: number;
  reps: number;
  /** true when the target is a projection after a weight increase ("at least"). */
  min: boolean;
}
