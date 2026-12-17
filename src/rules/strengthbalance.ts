// Muscle balance (0.53.2): how well developed each muscle is NOW compared with the others, from strength (each lift
// against published standards) and size (each tape site against classic proportions). Pure: no database, no clock.
//
// Strength: every lift's estimated 1-rep max is placed on Strength Level's standards for men (community data; levels
// are the 5th, 20th, 50th, 80th and 95th percentile of lifters), scaled to your bodyweight, and turned into a z-score
// (how many SDs above or below the typical lifter). A muscle's level is the average of its lifts. Machines differ, so
// one lift can be off; averaging lifts per muscle and comparing muscles with each other (not with other people) keeps
// that in check. Size: each tape site against McCallum's proportions (arm 36% of chest, thigh 53%, calf 34%, neck 37%,
// forearm 29%; shoulders 1.618 × an ideal waist of 70% of chest), relative to your own typical site.
import { addDays } from '../lib/dates';
import type { Exercise } from './types';

/** Strength Level male standards (kg, 1RM, whole community, about 76 kg bodyweight): Beginner..Elite. */
export const STANDARDS: Record<string, { label: string; levels: [number, number, number, number, number]; added?: boolean }> = {
  chestPress: { label: 'Chest Press', levels: [34, 56, 86, 121, 161] },
  cableFly: { label: 'Cable Fly', levels: [7, 18, 35, 57, 84] },
  machineShoulderPress: { label: 'Machine Shoulder Press', levels: [25, 45, 73, 108, 148] },
  dumbbellShoulderPress: { label: 'Dumbbell Shoulder Press', levels: [13, 21, 30, 42, 55] },
  lateralRaise: { label: 'Dumbbell Lateral Raise', levels: [4, 9, 16, 24, 34] },
  tricepPushdown: { label: 'Tricep Pushdown', levels: [19, 34, 54, 79, 107] },
  overheadTricep: { label: 'Cable Overhead Tricep Extension', levels: [12, 24, 41, 62, 86] },
  machineTricep: { label: 'Machine Tricep Extension', levels: [29, 47, 71, 101, 134] },
  pullUps: { label: 'Pull Ups (added kg)', levels: [-3, 13, 31, 52, 73], added: true },
  latPulldown: { label: 'Lat Pulldown', levels: [42, 60, 82, 107, 134] },
  straightArmPulldown: { label: 'Straight Arm Pulldown', levels: [18, 32, 52, 77, 105] },
  machineRow: { label: 'Machine Row', levels: [41, 67, 100, 141, 186] },
  seatedCableRow: { label: 'Seated Cable Row', levels: [41, 60, 84, 112, 142] },
  cableCurl: { label: 'Cable Bicep Curl', levels: [17, 31, 49, 71, 97] },
  hammerCurl: { label: 'Hammer Curl', levels: [9, 15, 23, 32, 43] },
  reverseFly: { label: 'Cable Reverse Fly', levels: [2, 9, 21, 38, 59] },
  facePull: { label: 'Face Pull', levels: [14, 27, 45, 68, 95] },
  legCurl: { label: 'Lying Leg Curl', levels: [26, 43, 63, 89, 116] },
  legExtension: { label: 'Leg Extension', levels: [43, 68, 99, 137, 179] },
  hackSquat: { label: 'Hack Squat', levels: [58, 99, 152, 217, 289] },
  smithSquat: { label: 'Smith Machine Squat', levels: [48, 76, 112, 154, 202] },
  hipAdduction: { label: 'Hip Adduction', levels: [38, 64, 99, 142, 190] },
  hipAbduction: { label: 'Hip Abduction', levels: [34, 59, 92, 132, 178] },
  backExtension: { label: 'Back Extension (added kg)', levels: [6, 36, 74, 118, 166], added: true },
};
/** Percentile of each level, and its z-score. */
export const LEVEL_PCT = [5, 20, 50, 80, 95];
const LEVEL_Z = [-1.645, -0.842, 0, 0.842, 1.645];
export const LEVEL_NAMES = ['Beginner', 'Novice', 'Intermediate', 'Advanced', 'Elite'];
/** Community average bodyweight behind the "all lifters" tables (from the Smith squat page's bodyweight rows). */
const STD_BW = 76;

/** Which standard a lift is compared with, and the factor its logged weight needs (one arm/leg ×2, per side ×2). */
export function standardFor(ex: Pick<Exercise, 'name' | 'loading'>): { key: string; factor: number; plus: number; weight: number } | null {
  const n = ex.name.toLowerCase();
  const rules: [RegExp, string][] = [
    [/pull-?up|chin-?up/, 'pullUps'], [/straight.*pull ?down|pullover/, 'straightArmPulldown'], [/pull ?down/, 'latPulldown'],
    [/seated row|cable.*row/, 'seatedCableRow'], [/row/, 'machineRow'],
    [/face pull/, 'facePull'], [/reverse fly|rear delt|archer/, 'reverseFly'],
    [/lateral raise/, 'lateralRaise'], [/dumbbell.*shoulder press/, 'dumbbellShoulderPress'], [/shoulder press/, 'machineShoulderPress'],
    [/fly|crossover|pec deck/, 'cableFly'], [/chest press|bench press/, 'chestPress'],
    [/pushdown/, 'tricepPushdown'], [/machine.*tricep/, 'machineTricep'], [/tricep.*extension|overhead.*extension/, 'overheadTricep'],
    [/hammer curl/, 'hammerCurl'], [/curl/, 'cableCurl'],
    [/leg curl/, 'legCurl'], [/leg extension/, 'legExtension'], [/smith.*squat/, 'smithSquat'], [/hack squat|v-?squat/, 'hackSquat'],
    [/(machine|seated).*adduct/, 'hipAdduction'], [/(machine|seated).*abduct/, 'hipAbduction'], [/hyperextension|back extension/, 'backExtension'],
  ];
  // Leg curl must win over the generic curl rule.
  const order = rules.filter(([re]) => re.source === 'leg curl').concat(rules.filter(([re]) => re.source !== 'leg curl'));
  const hit = order.find(([re]) => re.test(n));
  if (!hit) return null;
  // Back extension standards are added weight on a bodyweight hyperextension; a machine stack is not comparable.
  if (hit[1] === 'backExtension' && ex.loading !== 'bodyweight_plus_load' && ex.loading !== 'bodyweight') return null;
  // Standards for dumbbell lifts are per hand already.
  const perHand = ['lateralRaise', 'hammerCurl', 'dumbbellShoulderPress'].includes(hit[1]);
  const one = !perHand && /single|one (arm|hand|leg)|bayesian/.test(n);
  // One arm or leg: × 1.7, not 2 (one limb alone lifts about 15% more than its half of both together, the bilateral
  // deficit). Such lifts count half in their muscle's average: the match is rougher.
  const factor = (one ? 1.7 : 1) * (ex.loading === 'plates_per_side' ? 2 : 1);
  // Smith squat logged as plates only: add the bar (the standards include it).
  const plus = hit[1] === 'smithSquat' && ex.loading === 'plates_total' ? 20 : 0;
  return { key: hit[1], factor, plus, weight: one ? 0.5 : 1 };
}

/** z-score of a 1RM on a standard (log-interpolated between levels; added-weight lifts linearly), scaled to bodyweight. */
export function liftZ(key: string, oneRm: number, bw: number | null): number | null {
  const st = STANDARDS[key];
  if (!st || !(oneRm > (st.added ? -Infinity : 0))) return null;
  const scale = bw ? Math.pow(bw / STD_BW, 0.75) : 1;
  const lv = st.levels.map((v) => (st.added ? v + (bw ? (bw - STD_BW) * 0.3 : 0) : v * scale));
  const f = st.added ? (x: number) => x : (x: number) => Math.log(Math.max(1e-6, x));
  const x = f(oneRm), L = lv.map(f);
  let i = 0;
  while (i < 3 && x > L[i + 1]) i++;
  const z = LEVEL_Z[i] + ((x - L[i]) / (L[i + 1] - L[i])) * (LEVEL_Z[i + 1] - LEVEL_Z[i]);
  return Math.max(-2.5, Math.min(2.5, z));
}

/** Percentile of a z-score (normal), rounded. */
export function pctOf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return Math.round((z > 0 ? 1 - p : p) * 100);
}

export interface LiftLevel { id: string; name: string; standard: string; oneRm: number; z: number; pct: number; weight: number }
export interface MuscleLevel { muscle: string; z: number; pct: number; lifts: LiftLevel[]; /** Noise variance of z: machines differ (about 0.35 SD per lift), less with more lifts. */ noise: number }
/** How far one machine or cable can sit from the standard's typical machine, in SD of lifters. */
export const MACHINE_NOISE = 0.35;

/**
 * Per main muscle: the average z of its lifts that have a standard (abs left out). `best` gives each exercise's
 * best e1RM in the window (load as logged, bodyweight included for bodyweight lifts).
 */
export function muscleLevels(exercises: Exercise[], best: (ex: Exercise) => number | null, bw: number | null): MuscleLevel[] {
  const by = new Map<string, LiftLevel[]>();
  for (const ex of exercises) {
    if (!ex.muscle || ex.muscle === 'abs') continue;
    const st = standardFor(ex);
    const e = best(ex);
    if (!st || !e) continue;
    const isBw = ex.loading === 'bodyweight_plus_load' || ex.loading === 'bodyweight' || ex.loading === 'assisted';
    const oneRm = STANDARDS[st.key].added ? (isBw ? e - (bw ?? 0) : e) : e * st.factor + st.plus;
    const z = liftZ(st.key, oneRm, bw);
    if (z === null) continue;
    by.set(ex.muscle, [...(by.get(ex.muscle) ?? []), { id: ex.id, name: ex.name, standard: STANDARDS[st.key].label, oneRm: Math.round(oneRm), z: r2(z), pct: pctOf(z), weight: st.weight }]);
  }
  return [...by].map(([muscle, lifts]) => {
    const w = lifts.reduce((a, l) => a + l.weight, 0);
    const z = lifts.reduce((a, l) => a + l.z * l.weight, 0) / w;
    const noise = (MACHINE_NOISE ** 2 * lifts.reduce((a, l) => a + l.weight ** 2, 0)) / (w * w);
    return { muscle, z: r2(z), pct: pctOf(z), lifts: lifts.sort((a, b) => b.z - a.z), noise };
  }).sort((a, b) => b.z - a.z);
}

// ------------------------------------------------ size from the tape

/**
 * Tape sites, the muscles under them, and McCallum's proportion to the chest. Arm = flexed biceps (biceps and
 * triceps), thigh = quads, hamstrings and adductors, the chest tape goes round the lats too. Waist and hips are left
 * out (mostly fat). Neck counts for the score but maps to no trained muscle.
 */
export const SITE_MUSCLES: Record<string, string[]> = {
  shoulders: ['front_delts', 'side_delts', 'rear_delts'],
  chest: ['chest', 'lats'],
  biceps_flexed: ['biceps', 'triceps'],
  forearm: ['forearms'],
  quad: ['quads', 'hamstrings', 'adductors'],
  calf: ['calves'],
  neck: [],
};
export const SITE_RATIO: Record<string, number> = { chest: 1, shoulders: 1.618 * 0.7, biceps_flexed: 0.36, forearm: 0.29, quad: 0.53, calf: 0.34, neck: 0.37 };

export interface SiteSize { site: string; cm: number; ideal: number; dev: number; date: string }

/**
 * Each site's latest tape (mean of the last 2 within 6 weeks, to halve tape error) against its proportion to your
 * typical site: every site implies a chest (site ÷ its ratio), the median of those is the reference, and dev is how
 * far the site is above (+) or below (−) its share of it, in %. Biceps relaxed × 1.06 stands in for flexed.
 */
export function siteSizes(tapes: { date: string; site: string; value: number }[], to: string): SiteSize[] {
  const by = new Map<string, { date: string; value: number }[]>();
  for (const t of tapes) if (t.date <= to && t.date > addDays(to, -120) && t.value > 0) by.set(t.site, [...(by.get(t.site) ?? []), t]);
  if (!by.has('biceps_flexed') && by.has('biceps_relaxed')) by.set('biceps_flexed', by.get('biceps_relaxed')!.map((t) => ({ ...t, value: t.value * 1.06 })));
  const now: { site: string; cm: number; date: string }[] = [];
  for (const [site, pts] of by) {
    if (!SITE_RATIO[site]) continue;
    pts.sort((a, b) => a.date.localeCompare(b.date));
    const last = pts[pts.length - 1];
    const near = pts.filter((p) => p.date >= addDays(last.date, -42)).slice(-2);
    now.push({ site, cm: near.reduce((a, p) => a + p.value, 0) / near.length, date: last.date });
  }
  if (now.length < 3) return [];
  const ref = median(now.map((x) => x.cm / SITE_RATIO[x.site]));
  return now.map((x) => ({ site: x.site, cm: r1(x.cm), ideal: r1(ref * SITE_RATIO[x.site]), dev: r1((x.cm / (ref * SITE_RATIO[x.site]) - 1) * 100), date: x.date }))
    .sort((a, b) => b.dev - a.dev);
}

/** Opposing groups whose strength should match. */
export const PAIRS: { key: string; label: string; a: string[]; b: string[]; aLabel: string; bLabel: string }[] = [
  { key: 'pushpull', label: 'Push vs pull', aLabel: 'push', bLabel: 'pull', a: ['chest', 'front_delts', 'triceps'], b: ['lats', 'upper_back', 'rear_delts', 'biceps'] },
  { key: 'quadham', label: 'Quads vs hamstrings', aLabel: 'quads', bLabel: 'hamstrings', a: ['quads'], b: ['hamstrings'] },
  { key: 'upperlower', label: 'Upper vs lower body', aLabel: 'upper', bLabel: 'lower',
    a: ['chest', 'front_delts', 'side_delts', 'rear_delts', 'triceps', 'biceps', 'lats', 'upper_back'], b: ['quads', 'hamstrings', 'glutes', 'adductors', 'calves'] },
  { key: 'delts', label: 'Front vs rear delts', aLabel: 'front', bLabel: 'rear', a: ['front_delts'], b: ['rear_delts'] },
];

export interface PairGap { key: string; label: string; a: number; b: number; gap: number; ahead: string }
export interface Balance {
  score: number;
  /** Strength part and size part (0-100). */
  strength: number; sizeScore: number | null;
  /** SD of the muscles' z-scores, and the part beyond machine differences; the typical muscle's z and percentile. */
  spread: number; real: number; median: number; medianPct: number;
  muscles: MuscleLevel[];
  pairGaps: PairGap[];
  lagging: (MuscleLevel & { behind: number; why: 'strength' | 'size' | 'both'; sizeDev: number | null })[];
  /** Muscles ahead on both strength and size: the first place to take a set from. */
  ahead: (MuscleLevel & { sizeDev: number })[];
  size: SiteSize[] | null;
  to: string;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;
/** Part score: 100 × e^(−1.4 × (x ÷ scale)²); x = scale/2 scores 70, x = scale scores 25. */
export const partScore = (x: number, scale: number) => 100 * Math.exp(-1.4 * (x / scale) ** 2);
/** Spread that scores 70: half a level (0.4 SD) between muscles; 6% off proportion between tape sites. */
const Z_SCALE = 0.8, SIZE_SCALE = 12;
/** Clearly behind or ahead: a third of a level (0.3 SD, about 10 percentile points at the middle); 5% off proportion. */
const Z_CLEAR = 0.3, SIZE_CLEAR = 5;

/**
 * Balance now (needs 4+ muscles with a level). Strength part from the SD of the muscles' z-scores, size part from
 * the RMS of the tape sites' deviation from proportion; score = 60% strength + 40% size (strength alone without tape).
 * Lagging = behind on one without being ahead on the other; ahead = ahead on both.
 */
export function strengthBalance(muscles: MuscleLevel[], to: string, sizes: SiteSize[] = []): Balance | null {
  if (muscles.length < 4) return null;
  const zs = muscles.map((m) => m.z);
  const med = median(zs);
  const mean = zs.reduce((a, b) => a + b, 0) / zs.length;
  const spread = Math.sqrt(zs.reduce((a, x) => a + (x - mean) ** 2, 0) / zs.length);
  // Real spread: what is left after the part machine differences alone would give.
  const real = Math.sqrt(Math.max(0, spread ** 2 - muscles.reduce((a, m) => a + m.noise, 0) / muscles.length));
  const strength = partScore(real, Z_SCALE);
  const byM = new Map(muscles.map((m) => [m.muscle, m.z]));
  const group = (ms: string[]) => { const v = ms.map((m) => byM.get(m)).filter((x): x is number => x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const pairGaps: PairGap[] = [];
  for (const p of PAIRS) {
    const a = group(p.a), b = group(p.b);
    if (a === null || b === null) continue;
    pairGaps.push({ key: p.key, label: p.label, a: r2(a), b: r2(b), gap: r2(Math.abs(a - b)), ahead: a >= b ? p.aLabel : p.bLabel });
  }
  const size = sizes.length >= 3 ? sizes : null;
  const sizeScore = size ? partScore(Math.sqrt(size.reduce((a, x) => a + x.dev ** 2, 0) / size.length), SIZE_SCALE) : null;
  const devOf = new Map<string, number[]>();
  for (const x of size ?? []) for (const m of SITE_MUSCLES[x.site] ?? []) devOf.set(m, [...(devOf.get(m) ?? []), x.dev]);
  const lagging: Balance['lagging'] = [], ahead: Balance['ahead'] = [];
  for (const m of muscles) {
    const g = med - m.z, d = devOf.get(m.muscle);
    const dev = d ? r1(d.reduce((a, b) => a + b, 0) / d.length) : null;
    const sB = g >= Z_CLEAR, sA = -g >= Z_CLEAR, zB = dev !== null && dev <= -SIZE_CLEAR, zA = dev !== null && dev >= SIZE_CLEAR;
    if ((sB && !zA) || (zB && !sA)) lagging.push({ ...m, behind: r2(g), sizeDev: dev, why: sB && zB ? 'both' : sB ? 'strength' : 'size' });
    else if (sA && zA) ahead.push({ ...m, sizeDev: dev! });
  }
  const how = (l: { behind: number; sizeDev: number | null }) => Math.max(0, l.behind / Z_CLEAR) + Math.max(0, -(l.sizeDev ?? 0) / SIZE_CLEAR);
  lagging.sort((a, b) => how(b) - how(a));
  ahead.sort((a, b) => (b.z - med) / Z_CLEAR + b.sizeDev / SIZE_CLEAR - ((a.z - med) / Z_CLEAR + a.sizeDev / SIZE_CLEAR));
  const score = sizeScore === null ? strength : 0.6 * strength + 0.4 * sizeScore;
  return { score: Math.round(score), strength: Math.round(strength), sizeScore: sizeScore === null ? null : Math.round(sizeScore),
    spread: r2(spread), real: r2(real), median: r2(med), medianPct: pctOf(med), muscles, pairGaps, lagging, ahead, size, to };
}

export function balanceWord(score: number): string {
  return score >= 80 ? 'even' : score >= 60 ? 'mostly even' : score >= 40 ? 'uneven' : 'very uneven';
}
export function levelWord(z: number): string {
  let i = 0;
  while (i < 4 && z >= (LEVEL_Z[i] + LEVEL_Z[i + 1]) / 2) i++;
  return LEVEL_NAMES[i];
}

/** Last day of the month that holds `date`. */
export function monthEnd(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * The month whose end-of-month review is due: the last 3 days of a month review it (up to today), the first 10
 * days of the next month review the month just ended. Otherwise null.
 */
export function reviewWindow(today: string): { month: string; to: string } | null {
  const end = monthEnd(today);
  if (today >= addDays(end, -2)) return { month: today.slice(0, 7), to: today };
  if (Number(today.slice(8, 10)) <= 10) { const prev = addDays(`${today.slice(0, 8)}01`, -1); return { month: prev.slice(0, 7), to: prev }; }
  return null;
}

export type PlanChange =
  | { kind: 'sets'; muscle: string; slotId: string; exercise: string; from: number; to: number; perWeek: number; setsPerWeek: number }
  | { kind: 'first'; muscle: string; slotId: string; exercise: string; day: string; setsPerWeek: number; noSpare?: boolean }
  | { kind: 'swap'; muscle: string; from: string; exercise: string; to: string; toName: string; lib: boolean; setsPerWeek: number; noSpare?: boolean }
  | { kind: 'none'; muscle: string; setsPerWeek: number; why: string }
  | { kind: 'less'; muscle: string; slotId: string; exercise: string; from: number; to: number; perWeek: number; setsPerWeek: number }
  | { kind: 'move'; muscle: string; slotId: string; exercise: string; from: number; to: number; perWeek: number; setsPerWeek: number;
      donor: { muscle: string; slotId: string; exercise: string; from: number; to: number; setsPerWeek: number; keep: number; day: string }; day: string; sameDay: boolean };

export interface SlotLite { id: string; day_type: string; position: number; exercise_id: string; sets: number; backup_for: string | null; abs_rotation: boolean }

/**
 * The program change for one lagging muscle, cheapest lever first:
 * 1. Under `maxSets` hard sets a week: one more set on its main exercise with the fewest sets (cap 5 per exercise);
 *    weekly sets are the best-supported driver of gains (Schoenfeld 2017, Pelland 2024).
 * 2. Already at `maxSets`+: put its main exercise first on its day, where it gets the most effort (Nunes 2021:
 *    exercises done first gained more strength).
 * 3. Already first: a different exercise for the same muscle (`swap`, worked out by the caller) or nothing.
 */
export function planChange(muscle: string, setsPerWeek: number, timesPerWeek: number, slots: SlotLite[], exOf: (id: string) => Exercise | undefined,
  maxSets: number, swap?: (exerciseId: string) => { to: string; name: string; lib: boolean } | null): PlanChange {
  const mine = slots.filter((s) => !s.backup_for && !s.abs_rotation && exOf(s.exercise_id)?.muscle === muscle);
  if (!mine.length) return { kind: 'none', muscle, setsPerWeek, why: 'No exercise in the program has it as the main muscle.' };
  if (setsPerWeek < maxSets) {
    const slot = mine.filter((s) => s.sets < 5).sort((a, b) => a.sets - b.sets || a.position - b.position)[0];
    if (slot) {
      // Each set added to a slot adds about as many weekly sets as that day comes round per week.
      const days = Math.max(0.5, timesPerWeek || 1);
      return { kind: 'sets', muscle, slotId: slot.id, exercise: exOf(slot.exercise_id)?.name ?? '?', from: slot.sets, to: slot.sets + 1, perWeek: r1(days), setsPerWeek };
    }
  }
  const main = [...mine].sort((a, b) => b.sets - a.sets || a.position - b.position)[0];
  const day = slots.filter((s) => s.day_type === main.day_type && !s.backup_for && !s.abs_rotation).sort((a, b) => a.position - b.position);
  if (day[0] && day[0].id !== main.id) return { kind: 'first', muscle, slotId: main.id, exercise: exOf(main.exercise_id)?.name ?? '?', day: main.day_type, setsPerWeek };
  const sw = swap?.(main.exercise_id);
  if (sw) return { kind: 'swap', muscle, from: main.exercise_id, exercise: exOf(main.exercise_id)?.name ?? '?', to: sw.to, toName: sw.name, lib: sw.lib, setsPerWeek };
  return { kind: 'none', muscle, setsPerWeek, why: 'It already has plenty of sets and goes first; give it another month.' };
}

/** New slot order for "put it first": the slot moves to position 1 on its day, the others keep their order. */
export function moveFirst<T extends { id: string; day_type: string; position: number }>(slots: T[], slotId: string): T[] {
  const s = slots.find((x) => x.id === slotId);
  if (!s) return [];
  const day = slots.filter((x) => x.day_type === s.day_type).sort((a, b) => a.position - b.position);
  const was = new Map(day.map((x) => [x.id, x.position]));
  return [s, ...day.filter((x) => x.id !== slotId)].map((x, i) => ({ ...x, position: i + 1 })).filter((x) => x.position !== was.get(x.id));
}

/**
 * A set less for a muscle that is ahead on both strength and size, when it keeps at least `minSets` hard sets a
 * week afterwards: it frees time and recovery for the lagging ones. Taken from its main exercise with the most sets.
 */
export function planTrim(muscle: string, setsPerWeek: number, timesPerWeek: number, slots: SlotLite[], exOf: (id: string) => Exercise | undefined, minSets: number): PlanChange | null {
  const days = Math.max(0.5, timesPerWeek || 1);
  if (setsPerWeek - days < minSets) return null;
  const slot = slots.filter((s) => !s.backup_for && !s.abs_rotation && exOf(s.exercise_id)?.muscle === muscle && s.sets > 2).sort((a, b) => b.sets - a.sets || b.position - a.position)[0];
  if (!slot) return null;
  return { kind: 'less', muscle, slotId: slot.id, exercise: exOf(slot.exercise_id)?.name ?? '?', from: slot.sets, to: slot.sets - 1, perWeek: r1(days), setsPerWeek };
}

/**
 * Where the set for a lagging muscle comes from, so sessions keep their length: a muscle at or above the typical
 * level, not behind, from an exercise with 3+ sets, that still keeps `minSets` hard sets a week after giving one
 * (muscle and strength hold on far less volume than it takes to build them: Spiering 2021, Bickel 2011). The same
 * day as the set it pays for comes first (that session keeps its length), then the strongest muscle.
 */
export function pickDonor(day: string, muscles: { muscle: string; z: number }[], median: number, exclude: Set<string>,
  loads: Map<string, { setsPerWeek: number; timesPerWeek: number }>, slots: SlotLite[], exOf: (id: string) => Exercise | undefined, minSets: number) {
  const zOf = new Map(muscles.map((m) => [m.muscle, m.z]));
  const main = slots.filter((x) => !x.backup_for && !x.abs_rotation);
  // Hard sets a week that one programmed set stands for (how often its day is really done).
  const planned = new Map<string, number>();
  for (const x of main) { const m = exOf(x.exercise_id)?.muscle; if (m) planned.set(m, (planned.get(m) ?? 0) + x.sets); }
  const cands = main.filter((x) => x.sets > 2).map((x) => {
    const m = exOf(x.exercise_id)?.muscle ?? null;
    const z = m ? zOf.get(m) : undefined;
    const l = m ? loads.get(m) : undefined;
    const per = m && l ? l.setsPerWeek / (planned.get(m) || 1) : 1;
    return { x, m, z, l, keep: l ? Math.round((l.setsPerWeek - per) * 10) / 10 : 0 };
  }).filter((c) => c.m && c.z !== undefined && c.l && !exclude.has(c.m) && c.z >= median && c.keep >= minSets);
  cands.sort((a, b) => Number(b.x.day_type === day) - Number(a.x.day_type === day) || b.z! - a.z! || b.x.sets - a.x.sets);
  const c = cands[0];
  return c ? { muscle: c.m!, slotId: c.x.id, exercise: exOf(c.x.exercise_id)?.name ?? '?', from: c.x.sets, to: c.x.sets - 1, setsPerWeek: c.l!.setsPerWeek, keep: c.keep, day: c.x.day_type } : null;
}
