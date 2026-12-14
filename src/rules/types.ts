export type Loading = 'stack' | 'plates_total' | 'plates_per_side' | 'dumbbell' | 'bodyweight_plus_load' | 'bodyweight';

export interface Exercise {
  id: string;
  name: string;
  muscle: string | null;
  day_type: string | null;
  rep_min: number;
  rep_max: number;
  weight_step: number;
  loading: Loading;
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
