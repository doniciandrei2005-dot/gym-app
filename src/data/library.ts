// Built-in library of common gym exercises. Picking one copies it into your own exercises,
// where you can change anything. Rows: name, main muscle, other muscles, equipment, min reps, max reps, kg step, day.
import type { Exercise, Loading } from '../rules/types';
import { uuid } from '../lib/dates';

type Row = [string, string, string[], Loading, number, number, number, string, string];

/** Movement patterns: exercises with the same one can replace each other. */
export const MOVEMENTS: Record<string, string> = {
  horizontal_press: 'Flat press', incline_press: 'Incline press', dip: 'Dip', chest_fly: 'Chest fly',
  vertical_press: 'Overhead press', front_raise: 'Front raise', lateral_raise: 'Lateral raise', rear_delt: 'Rear delt fly / face pull',
  triceps_pushdown: 'Triceps pushdown', triceps_overhead: 'Overhead triceps extension', triceps_extension: 'Lying triceps extension / close-grip press',
  vertical_pull: 'Pulldown / pull-up', lat_isolation: 'Straight-arm pulldown', horizontal_row: 'Row', shrug: 'Shrug',
  curl: 'Biceps curl', hammer_curl: 'Hammer curl', wrist_curl: 'Wrist curl', carry: 'Carry',
  squat: 'Squat / leg press', lunge: 'Lunge / split squat', leg_extension: 'Leg extension', hinge: 'Hip hinge (deadlift, RDL)',
  back_extension: 'Back extension', leg_curl: 'Leg curl', hip_thrust: 'Hip thrust / bridge', hip_abduction: 'Hip abduction',
  hip_adduction: 'Hip adduction', calf_raise: 'Calf raise', abs_flexion: 'Crunch', leg_raise: 'Leg raise', rotation: 'Rotation / anti-rotation',
};

const R: Row[] = [
  // Chest
  ['Barbell Bench Press', 'chest', ['front_delts', 'triceps'], 'barbell', 5, 8, 2.5, 'push', 'horizontal_press'],
  ['Incline Barbell Bench Press', 'chest', ['front_delts', 'triceps'], 'barbell', 6, 10, 2.5, 'push', 'incline_press'],
  ['Decline Barbell Bench Press', 'chest', ['triceps'], 'barbell', 6, 10, 2.5, 'push', 'horizontal_press'],
  ['Smith Machine Bench Press', 'chest', ['front_delts', 'triceps'], 'smith', 6, 10, 2.5, 'push', 'horizontal_press'],
  ['Smith Machine Incline Press', 'chest', ['front_delts', 'triceps'], 'smith', 6, 10, 2.5, 'push', 'incline_press'],
  ['Dumbbell Bench Press', 'chest', ['front_delts', 'triceps'], 'dumbbell', 6, 10, 2, 'push', 'horizontal_press'],
  ['Incline Dumbbell Press', 'chest', ['front_delts', 'triceps'], 'dumbbell', 6, 10, 2, 'push', 'incline_press'],
  ['Dumbbell Fly', 'chest', [], 'dumbbell', 10, 15, 2, 'push', 'chest_fly'],
  ['Machine Chest Press', 'chest', ['front_delts', 'triceps'], 'stack', 6, 10, 2.5, 'push', 'horizontal_press'],
  ['Incline Machine Chest Press', 'chest', ['front_delts', 'triceps'], 'stack', 6, 10, 2.5, 'push', 'incline_press'],
  ['Plate-Loaded Chest Press', 'chest', ['front_delts', 'triceps'], 'plates_per_side', 6, 10, 2.5, 'push', 'horizontal_press'],
  ['Plate-Loaded Incline Press', 'chest', ['front_delts', 'triceps'], 'plates_per_side', 6, 10, 2.5, 'push', 'incline_press'],
  ['Pec Deck', 'chest', [], 'stack', 10, 15, 2.5, 'push', 'chest_fly'],
  ['Cable Fly (high to low)', 'chest', [], 'stack', 10, 15, 2.5, 'push', 'chest_fly'],
  ['Cable Fly (low to high)', 'chest', ['front_delts'], 'stack', 10, 15, 2.5, 'push', 'chest_fly'],
  ['Push-Up', 'chest', ['front_delts', 'triceps'], 'bodyweight', 8, 20, 1, 'push', 'horizontal_press'],
  ['Weighted Dip', 'chest', ['triceps', 'front_delts'], 'bodyweight_plus_load', 6, 10, 2.5, 'push', 'dip'],
  ['Assisted Dip', 'chest', ['triceps', 'front_delts'], 'assisted', 6, 12, 5, 'push', 'dip'],
  ['Machine Dip', 'chest', ['triceps'], 'stack', 8, 12, 2.5, 'push', 'dip'],
  // Shoulders
  ['Barbell Overhead Press', 'front_delts', ['side_delts', 'triceps'], 'barbell', 5, 8, 2.5, 'push', 'vertical_press'],
  ['Seated Dumbbell Shoulder Press', 'front_delts', ['side_delts', 'triceps'], 'dumbbell', 6, 10, 2, 'push', 'vertical_press'],
  ['Smith Machine Shoulder Press', 'front_delts', ['side_delts', 'triceps'], 'smith', 6, 10, 2.5, 'push', 'vertical_press'],
  ['Machine Shoulder Press', 'front_delts', ['side_delts', 'triceps'], 'stack', 6, 10, 2.5, 'push', 'vertical_press'],
  ['Plate-Loaded Shoulder Press', 'front_delts', ['side_delts', 'triceps'], 'plates_per_side', 6, 10, 2.5, 'push', 'vertical_press'],
  ['Arnold Press', 'front_delts', ['side_delts', 'triceps'], 'dumbbell', 8, 12, 2, 'push', 'vertical_press'],
  ['Dumbbell Front Raise', 'front_delts', [], 'dumbbell', 10, 15, 1, 'push', 'front_raise'],
  ['Dumbbell Lateral Raise', 'side_delts', [], 'dumbbell', 10, 15, 1, 'push', 'lateral_raise'],
  ['Cable Lateral Raise', 'side_delts', [], 'stack', 10, 15, 1.25, 'push', 'lateral_raise'],
  ['Machine Lateral Raise', 'side_delts', [], 'stack', 10, 15, 2.5, 'push', 'lateral_raise'],
  ['Upright Row (cable)', 'side_delts', ['upper_back'], 'stack', 10, 15, 2.5, 'push', 'lateral_raise'],
  ['Reverse Pec Deck', 'rear_delts', ['upper_back'], 'stack', 10, 15, 2.5, 'pull', 'rear_delt'],
  ['Cable Rear Delt Fly', 'rear_delts', ['upper_back'], 'stack', 12, 20, 1.25, 'pull', 'rear_delt'],
  ['Dumbbell Rear Delt Fly', 'rear_delts', ['upper_back'], 'dumbbell', 12, 20, 1, 'pull', 'rear_delt'],
  ['Face Pull', 'rear_delts', ['upper_back'], 'stack', 12, 20, 2.5, 'pull', 'rear_delt'],
  // Triceps
  ['Cable Triceps Pushdown (rope)', 'triceps', [], 'stack', 10, 15, 2.5, 'push', 'triceps_pushdown'],
  ['Cable Triceps Pushdown (bar)', 'triceps', [], 'stack', 8, 12, 2.5, 'push', 'triceps_pushdown'],
  ['Overhead Cable Triceps Extension', 'triceps', [], 'stack', 10, 15, 2.5, 'push', 'triceps_overhead'],
  ['Single-Arm Cable Pushdown', 'triceps', [], 'stack', 10, 15, 1.25, 'push', 'triceps_pushdown'],
  ['EZ-Bar Skull Crusher', 'triceps', [], 'barbell', 8, 12, 2.5, 'push', 'triceps_extension'],
  ['Dumbbell Overhead Triceps Extension', 'triceps', [], 'dumbbell', 10, 15, 2, 'push', 'triceps_overhead'],
  ['Close-Grip Bench Press', 'triceps', ['chest', 'front_delts'], 'barbell', 6, 10, 2.5, 'push', 'triceps_extension'],
  ['Machine Triceps Extension', 'triceps', [], 'stack', 10, 15, 2.5, 'push', 'triceps_extension'],
  ['Triceps Dip Machine', 'triceps', ['chest'], 'stack', 8, 12, 2.5, 'push', 'dip'],
  // Back
  ['Pull-Up', 'lats', ['biceps', 'upper_back'], 'bodyweight_plus_load', 5, 10, 2.5, 'pull', 'vertical_pull'],
  ['Chin-Up', 'lats', ['biceps'], 'bodyweight_plus_load', 5, 10, 2.5, 'pull', 'vertical_pull'],
  ['Assisted Pull-Up', 'lats', ['biceps', 'upper_back'], 'assisted', 6, 12, 5, 'pull', 'vertical_pull'],
  ['Lat Pulldown (wide)', 'lats', ['biceps', 'upper_back'], 'stack', 8, 12, 2.5, 'pull', 'vertical_pull'],
  ['Lat Pulldown (close grip)', 'lats', ['biceps'], 'stack', 8, 12, 2.5, 'pull', 'vertical_pull'],
  ['Single-Arm Lat Pulldown', 'lats', ['biceps'], 'stack', 10, 15, 1.25, 'pull', 'vertical_pull'],
  ['Straight-Arm Cable Pulldown', 'lats', [], 'stack', 10, 15, 2.5, 'pull', 'lat_isolation'],
  ['Plate-Loaded Pulldown', 'lats', ['biceps', 'upper_back'], 'plates_per_side', 8, 12, 2.5, 'pull', 'vertical_pull'],
  ['Seated Cable Row', 'upper_back', ['lats', 'biceps', 'rear_delts'], 'stack', 8, 12, 2.5, 'pull', 'horizontal_row'],
  ['Single-Arm Cable Row', 'upper_back', ['lats', 'biceps'], 'stack', 10, 15, 1.25, 'pull', 'horizontal_row'],
  ['Chest-Supported Machine Row', 'upper_back', ['lats', 'biceps', 'rear_delts'], 'stack', 8, 12, 2.5, 'pull', 'horizontal_row'],
  ['Plate-Loaded Row', 'upper_back', ['lats', 'biceps', 'rear_delts'], 'plates_per_side', 8, 12, 2.5, 'pull', 'horizontal_row'],
  ['T-Bar Row', 'upper_back', ['lats', 'biceps', 'lower_back'], 'plates_total', 6, 10, 2.5, 'pull', 'horizontal_row'],
  ['Barbell Row', 'upper_back', ['lats', 'biceps', 'lower_back'], 'barbell', 6, 10, 2.5, 'pull', 'horizontal_row'],
  ['Pendlay Row', 'upper_back', ['lats', 'lower_back'], 'barbell', 5, 8, 2.5, 'pull', 'horizontal_row'],
  ['One-Arm Dumbbell Row', 'lats', ['upper_back', 'biceps'], 'dumbbell', 8, 12, 2, 'pull', 'horizontal_row'],
  ['Chest-Supported Dumbbell Row', 'upper_back', ['lats', 'rear_delts'], 'dumbbell', 8, 12, 2, 'pull', 'horizontal_row'],
  ['Inverted Row', 'upper_back', ['lats', 'biceps'], 'bodyweight', 8, 15, 1, 'pull', 'horizontal_row'],
  ['Deadlift', 'lower_back', ['glutes', 'hamstrings', 'upper_back'], 'barbell', 3, 6, 5, 'legs', 'hinge'],
  ['Rack Pull', 'lower_back', ['upper_back', 'glutes'], 'barbell', 3, 6, 5, 'pull', 'hinge'],
  ['Back Extension', 'lower_back', ['glutes', 'hamstrings'], 'bodyweight_plus_load', 10, 15, 2.5, 'legs', 'back_extension'],
  ['Barbell Shrug', 'upper_back', [], 'barbell', 8, 12, 5, 'pull', 'shrug'],
  ['Dumbbell Shrug', 'upper_back', [], 'dumbbell', 10, 15, 2, 'pull', 'shrug'],
  // Biceps and forearms
  ['Barbell Curl', 'biceps', ['forearms'], 'barbell', 8, 12, 2.5, 'pull', 'curl'],
  ['EZ-Bar Curl', 'biceps', ['forearms'], 'barbell', 8, 12, 2.5, 'pull', 'curl'],
  ['Dumbbell Curl', 'biceps', ['forearms'], 'dumbbell', 8, 12, 1, 'pull', 'curl'],
  ['Incline Dumbbell Curl', 'biceps', [], 'dumbbell', 8, 12, 1, 'pull', 'curl'],
  ['Dumbbell Hammer Curl', 'biceps', ['forearms'], 'dumbbell', 8, 12, 1, 'pull', 'hammer_curl'],
  ['Preacher Curl Machine', 'biceps', [], 'stack', 8, 12, 2.5, 'pull', 'curl'],
  ['EZ-Bar Preacher Curl', 'biceps', [], 'barbell', 8, 12, 2.5, 'pull', 'curl'],
  ['Cable Curl', 'biceps', ['forearms'], 'stack', 10, 15, 2.5, 'pull', 'curl'],
  ['Cable Bayesian Curl', 'biceps', [], 'stack', 10, 15, 1.25, 'pull', 'curl'],
  ['Cable Rope Hammer Curl', 'biceps', ['forearms'], 'stack', 10, 15, 2.5, 'pull', 'hammer_curl'],
  ['Wrist Curl', 'forearms', [], 'dumbbell', 12, 20, 1, 'pull', 'wrist_curl'],
  ['Reverse Wrist Curl', 'forearms', [], 'dumbbell', 12, 20, 1, 'pull', 'wrist_curl'],
  ['Reverse Curl', 'forearms', ['biceps'], 'barbell', 10, 15, 2.5, 'pull', 'hammer_curl'],
  ["Farmer's Walk (kg per hand)", 'forearms', ['upper_back'], 'dumbbell', 1, 3, 2, 'legs', 'carry'],
  // Legs
  ['Barbell Back Squat', 'quads', ['glutes', 'adductors', 'lower_back'], 'barbell', 5, 8, 2.5, 'legs', 'squat'],
  ['Barbell Front Squat', 'quads', ['glutes', 'upper_back'], 'barbell', 5, 8, 2.5, 'legs', 'squat'],
  ['Smith Machine Squat', 'quads', ['glutes', 'adductors'], 'smith', 6, 10, 2.5, 'legs', 'squat'],
  ['Hack Squat', 'quads', ['glutes'], 'plates_per_side', 6, 10, 2.5, 'legs', 'squat'],
  ['V-Squat', 'quads', ['glutes'], 'plates_per_side', 6, 10, 2.5, 'legs', 'squat'],
  ['Pendulum Squat', 'quads', ['glutes'], 'plates_per_side', 6, 10, 2.5, 'legs', 'squat'],
  ['Belt Squat', 'quads', ['glutes', 'adductors'], 'plates_total', 8, 12, 5, 'legs', 'squat'],
  ['Leg Press', 'quads', ['glutes', 'adductors'], 'plates_per_side', 8, 12, 5, 'legs', 'squat'],
  ['Machine Leg Press (stack)', 'quads', ['glutes'], 'stack', 8, 12, 5, 'legs', 'squat'],
  ['Single-Leg Press', 'quads', ['glutes'], 'plates_per_side', 8, 12, 2.5, 'legs', 'squat'],
  ['Goblet Squat', 'quads', ['glutes', 'adductors'], 'dumbbell', 8, 15, 2, 'legs', 'squat'],
  ['Bulgarian Split Squat', 'quads', ['glutes', 'adductors'], 'dumbbell', 8, 12, 2, 'legs', 'lunge'],
  ['Smith Machine Split Squat', 'quads', ['glutes'], 'smith', 8, 12, 2.5, 'legs', 'lunge'],
  ['Walking Lunge', 'quads', ['glutes', 'adductors'], 'dumbbell', 8, 12, 2, 'legs', 'lunge'],
  ['Step-Up', 'quads', ['glutes'], 'dumbbell', 8, 12, 2, 'legs', 'lunge'],
  ['Leg Extension', 'quads', [], 'stack', 10, 15, 2.5, 'legs', 'leg_extension'],
  ['Sissy Squat', 'quads', [], 'bodyweight', 10, 20, 1, 'legs', 'leg_extension'],
  ['Romanian Deadlift', 'hamstrings', ['glutes', 'lower_back'], 'barbell', 6, 10, 2.5, 'legs', 'hinge'],
  ['Dumbbell Romanian Deadlift', 'hamstrings', ['glutes', 'lower_back'], 'dumbbell', 8, 12, 2, 'legs', 'hinge'],
  ['Smith Machine Romanian Deadlift', 'hamstrings', ['glutes', 'lower_back'], 'smith', 6, 10, 2.5, 'legs', 'hinge'],
  ['Stiff-Leg Deadlift', 'hamstrings', ['glutes', 'lower_back'], 'barbell', 6, 10, 2.5, 'legs', 'hinge'],
  ['Seated Leg Curl', 'hamstrings', [], 'stack', 8, 12, 2.5, 'legs', 'leg_curl'],
  ['Lying Leg Curl', 'hamstrings', [], 'stack', 8, 12, 2.5, 'legs', 'leg_curl'],
  ['Single-Leg Curl', 'hamstrings', [], 'stack', 10, 15, 1.25, 'legs', 'leg_curl'],
  ['Nordic Curl', 'hamstrings', [], 'bodyweight', 4, 10, 1, 'legs', 'leg_curl'],
  ['Good Morning', 'hamstrings', ['lower_back', 'glutes'], 'barbell', 8, 12, 2.5, 'legs', 'hinge'],
  ['Barbell Hip Thrust', 'glutes', ['hamstrings'], 'barbell', 8, 12, 5, 'legs', 'hip_thrust'],
  ['Machine Hip Thrust', 'glutes', ['hamstrings'], 'plates_total', 8, 12, 5, 'legs', 'hip_thrust'],
  ['Glute Bridge', 'glutes', ['hamstrings'], 'barbell', 10, 15, 5, 'legs', 'hip_thrust'],
  ['Cable Kickback', 'glutes', [], 'stack', 10, 15, 1.25, 'legs', 'hip_abduction'],
  ['Hip Abduction Machine', 'glutes', [], 'stack', 12, 20, 2.5, 'legs', 'hip_abduction'],
  ['Hip Adduction Machine', 'adductors', [], 'stack', 12, 20, 2.5, 'legs', 'hip_adduction'],
  ['Copenhagen Plank (seconds/5)', 'adductors', ['abs'], 'bodyweight', 4, 8, 1, 'legs', 'hip_adduction'],
  ['Standing Calf Raise Machine', 'calves', [], 'stack', 8, 15, 2.5, 'legs', 'calf_raise'],
  ['Seated Calf Raise', 'calves', [], 'plates_total', 10, 20, 2.5, 'legs', 'calf_raise'],
  ['Leg Press Calf Raise', 'calves', [], 'plates_per_side', 10, 15, 5, 'legs', 'calf_raise'],
  ['Smith Machine Calf Raise', 'calves', [], 'smith', 10, 15, 2.5, 'legs', 'calf_raise'],
  ['Single-Leg Dumbbell Calf Raise', 'calves', [], 'dumbbell', 10, 15, 2, 'legs', 'calf_raise'],
  // Abs
  ['Cable Crunch', 'abs', [], 'stack', 10, 15, 2.5, 'abs', 'abs_flexion'],
  ['Machine Crunch', 'abs', [], 'stack', 10, 15, 2.5, 'abs', 'abs_flexion'],
  ['Hanging Leg Raise', 'abs', [], 'bodyweight', 8, 15, 1, 'abs', 'leg_raise'],
  ['Hanging Knee Raise', 'abs', [], 'bodyweight', 10, 20, 1, 'abs', 'leg_raise'],
  ["Captain's Chair Leg Raise", 'abs', [], 'bodyweight', 10, 20, 1, 'abs', 'leg_raise'],
  ['Decline Sit-Up', 'abs', [], 'bodyweight_plus_load', 10, 15, 2.5, 'abs', 'abs_flexion'],
  ['Ab Wheel Rollout', 'abs', ['lats'], 'bodyweight', 6, 15, 1, 'abs', 'abs_flexion'],
  ['Cable Woodchop', 'abs', [], 'stack', 10, 15, 2.5, 'abs', 'rotation'],
  ['Pallof Press', 'abs', [], 'stack', 10, 15, 1.25, 'abs', 'rotation'],
  ['Russian Twist', 'abs', [], 'dumbbell', 10, 20, 2, 'abs', 'rotation'],
  ['Kettlebell Swing', 'glutes', ['hamstrings', 'lower_back'], 'kettlebell', 10, 20, 4, 'legs', 'hinge'],
  ['Kettlebell Goblet Squat', 'quads', ['glutes'], 'kettlebell', 8, 15, 4, 'legs', 'squat'],
  ['Turkish Get-Up', 'abs', ['front_delts', 'glutes'], 'kettlebell', 3, 6, 4, 'abs', 'abs_flexion'],
];

export interface LibraryExercise extends Omit<Exercise, 'id' | 'active'> { key: string }

export const LIBRARY: LibraryExercise[] = R.map(([name, muscle, secondary, loading, rep_min, rep_max, weight_step, day, movement]) => ({
  key: name.toLowerCase(), name, muscle, secondary_muscles: secondary, loading, rep_min, rep_max, weight_step, day_type: day, movement,
  bar_weight: loading === 'barbell' ? 20 : loading === 'smith' ? 15 : null,
}));

/** Same name, ignoring case, spaces and punctuation: used to hide library rows you already have. */
export const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Library rows not already among your exercises (by name). */
export function libraryFor(mine: { name: string }[]): LibraryExercise[] {
  const have = new Set(mine.map((e) => nameKey(e.name)));
  return LIBRARY.filter((l) => !have.has(nameKey(l.name)));
}

/** Library rows matching a search (name or muscle), this day's exercises first. */
export function searchLibrary(rows: LibraryExercise[], q: string, muscles: Record<string, string>, day: string | null): LibraryExercise[] {
  const t = q.trim().toLowerCase();
  return rows.filter((l) => !t || l.name.toLowerCase().includes(t) || (muscles[l.muscle ?? ''] ?? '').toLowerCase().includes(t)
    || (l.secondary_muscles ?? []).some((m) => (muscles[m] ?? '').toLowerCase().includes(t)))
    .sort((x, y) => Number(y.day_type === day) - Number(x.day_type === day) || x.name.localeCompare(y.name));
}

/** A new exercise of your own, copied from a library row. */
export function fromLibrary(l: LibraryExercise, active: boolean): Exercise {
  const { key: _k, ...rest } = l;
  return { ...rest, id: uuid(), active, secondary_muscles: [...(l.secondary_muscles ?? [])] };
}

/** Keyword rules for exercises without a movement set (yours from before 0.29). First match wins. */
const GUESS: [RegExp, string][] = [
  [/calf/i, 'calf_raise'], [/crunch|sit.?up|rollout/i, 'abs_flexion'], [/skull|close.?grip (bench|press)/i, 'triceps_extension'], [/sissy/i, 'leg_extension'],
  [/rear delt|reverse (pec|fly)|face pull/i, 'rear_delt'], [/straight.{0,8}arm/i, 'lat_isolation'],
  [/pull.?up|chin.?up|pulldown|pull down/i, 'vertical_pull'], [/upright row|lateral|side raise/i, 'lateral_raise'],
  [/\brow\b/i, 'horizontal_row'], [/shrug/i, 'shrug'], [/front raise/i, 'front_raise'],
  [/\bfly\b|flye|pec deck|crossover/i, 'chest_fly'], [/\bdips?\b/i, 'dip'],
  [/incline.*(press|bench)/i, 'incline_press'], [/shoulder press|overhead press|military|arnold/i, 'vertical_press'],
  [/bench|chest press|push.?up|decline/i, 'horizontal_press'],
  [/pushdown|push.?down/i, 'triceps_pushdown'], [/overhead.*(tricep|extension)|french press|bent.?over tricep|kneeling.*tricep/i, 'triceps_overhead'],
  [/skull|close.?grip|tricep/i, 'triceps_extension'], [/leg curl|hamstring curl|nordic/i, 'leg_curl'],
  [/hammer|reverse curl/i, 'hammer_curl'], [/wrist/i, 'wrist_curl'], [/curl/i, 'curl'],
  [/lunge|split squat|step.?up/i, 'lunge'], [/squat|leg press|belt/i, 'squat'], [/leg extension|sissy/i, 'leg_extension'],
  [/deadlift|rdl|good morning|swing|rack pull/i, 'hinge'], [/back extension|hyperextension/i, 'back_extension'],
  [/hip thrust|glute bridge/i, 'hip_thrust'], [/abduct|kickback/i, 'hip_abduction'], [/adduct/i, 'hip_adduction'],
  [/leg raise|knee raise/i, 'leg_raise'], [/woodchop|pallof|twist|rotation/i, 'rotation'],
  [/farmer|carry/i, 'carry'],
];

/** The exercise's movement: its own, else the library row with the same name, else a guess from the name. */
export function movementOf(e: { name: string; movement?: string | null }): string | null {
  if (e.movement) return e.movement;
  let m = byName.get(e.name);
  if (m === undefined) {
    const key = nameKey(e.name), lib = LIBRARY.find((l) => nameKey(l.name) === key);
    m = lib ? lib.movement ?? null : GUESS.find(([re]) => re.test(e.name))?.[1] ?? null;
    byName.set(e.name, m);
  }
  return m;
}
/** Answers by name: muscle recovery asks for every set of every session, thousands of times (0.78.1). */
const byName = new Map<string, string | null>();

/**
 * Swap choices for an exercise: yours and library ones with the same movement (same main muscle first),
 * then yours that train the same main muscle another way.
 */
export function swapOptions(cur: Exercise, mine: Exercise[], lib: LibraryExercise[]) {
  const mv = movementOf(cur);
  const others = mine.filter((e) => e.id !== cur.id);
  const order = <T extends { name: string; muscle: string | null }>(xs: T[], first?: (x: T) => number) =>
    [...xs].sort((x, y) => Number(y.muscle === cur.muscle) - Number(x.muscle === cur.muscle) || (first ? first(y) - first(x) : 0) || x.name.localeCompare(y.name));
  const sameMine = mv ? order(others.filter((e) => movementOf(e) === mv), (e) => Number(e.active)) : [];
  const sameLib = mv ? order(lib.filter((l) => l.movement === mv)) : [];
  const taken = new Set(sameMine.map((e) => e.id));
  const muscleMine = cur.muscle ? order(others.filter((e) => !taken.has(e.id) && e.muscle === cur.muscle), (e) => Number(e.active)) : [];
  return { movement: mv, sameMine, sameLib, muscleMine };
}
