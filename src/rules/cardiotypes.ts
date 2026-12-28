// Cardio types (0.75.0): bike, run, walk, stairs, elliptical, rower, ski machine, swim and jump rope. For each one what
// you log, the number the hard part goes by, what it costs in oxygen, and the metrics that suit it. Pure functions.
import type { Settings } from '../config/defaults';
import { addDays } from '../lib/dates';
import { FORMATS, hardN, isHardKind, LAYOFF_DAYS, nextShortWatts, nextWatts, type HardKind, type IntervalLite } from './cardio';
import { bikeVo2, share } from './cardiofit';

type FourByFour = Settings['cardio']['fourByFour'];
type Sex = 'male' | 'female';
const r1 = (x: number) => Math.round(x * 10) / 10;

/** What you type for a session besides minutes and heart rate (cardio_sessions.details, migration 0043). */
export interface Details {
  km?: number; /** % */ incline?: number; /** machine level */ level?: number; floors?: number; /** average watts of an easy session */ watts?: number;
  /** The hard part's number, in the type's own unit (km/h, % incline, level, watts). Bike watts stay in hard_watts. */ target?: number;
}
export type Field = 'km' | 'm' | 'incline' | 'level' | 'floors' | 'watts';
export const FIELD: Record<Field, string> = { km: 'Distance, km', m: 'Distance, m', incline: 'Incline, %', level: 'Level', floors: 'Floors', watts: 'Average watts' };

export type TypeKey = 'bike' | 'run' | 'walk' | 'stairs' | 'elliptical' | 'row' | 'ski' | 'swim' | 'rope' | 'other';
export interface CardioType {
  key: TypeKey; /** On the picker. */ label: string; /** In the history. */ title: string; plural: string;
  fields: Field[];
  /** The number of the hard intervals. Null: go by heart rate. `split`: watts typed and shown as time per 500 m. */
  target: { label: string; unit: string; step: number; max?: number; split?: boolean } | null;
  /** Hard formats that work on it. */ formats: HardKind[];
  how: string; easy: string; /** What the easy minutes between intervals look like. */ light: string;
  /** What makes an interval not count as clean. */ help: string;
}
const ALL: HardKind[] = ['4x4', 'one', 'ten', 'eight'];

/** Walking speed the incline targets are worked out for, km/h. */
export const WALK_KMH = 5.5;
export const TYPES: CardioType[] = [
  { key: 'bike', label: 'Bike', title: 'Ride', plural: 'Rides', fields: ['km', 'watts'], target: { label: 'Hard watts', unit: 'W', step: 5 }, formats: ['4x4', 'one', 'ten', 'eight', 'short'],
    how: 'Stay seated, hands light on the bars.', easy: 'Light gear, 80 to 90 turns a minute.', light: 'Light', help: 'Arm help' },
  { key: 'run', label: 'Run', title: 'Run', plural: 'Runs', fields: ['km', 'incline'], target: { label: 'Hard speed, km/h', unit: 'km/h', step: 0.5 }, formats: ['4x4', 'one', 'ten', 'eight'],
    how: 'Treadmill at 1% incline. Outdoors, run uphill if you can and go by heart rate.', easy: 'Slow enough to talk. Walk a minute when you can\'t.', light: 'Walk or jog', help: 'Eased off' },
  { key: 'walk', label: 'Walk', title: 'Walk', plural: 'Walks', fields: ['km', 'incline'], target: { label: 'Hard incline, %', unit: '%', step: 1, max: 15 }, formats: ALL,
    how: `Treadmill at about ${WALK_KMH} km/h: the incline makes it hard, not the speed. Hands off the rails.`, easy: 'Brisk, or a few % incline. An everyday stroll is logged but doesn\'t count for the week.', light: 'Flat', help: 'Held the rails' },
  { key: 'stairs', label: 'Stairmaster', title: 'Stairs', plural: 'Stairs', fields: ['floors', 'level'], target: { label: 'Hard level', unit: 'level', step: 1, max: 20 }, formats: ALL,
    how: 'Whole foot on the step, hands off the rails: leaning on them takes work away.', easy: 'A low level you could keep for an hour.', light: 'Low level', help: 'Held the rails' },
  { key: 'elliptical', label: 'Elliptical', title: 'Elliptical', plural: 'Elliptical', fields: ['km', 'level'], target: { label: 'Hard level', unit: 'level', step: 1 }, formats: ALL,
    how: 'Raise the level and keep the pace. Push and pull the handles too.', easy: 'Low level, smooth pace.', light: 'Low level', help: 'Eased off' },
  { key: 'row', label: 'Rower', title: 'Row', plural: 'Rows', fields: ['m'], target: { label: 'Hard split, per 500 m', unit: 'W', step: 5, split: true }, formats: [...ALL, 'short'],
    how: 'Push with the legs first, then swing back and pull.', easy: 'Long, slow strokes, about 18 to 22 a minute.', light: 'Slow strokes', help: 'Eased off' },
  { key: 'ski', label: 'Ski machine', title: 'Ski machine', plural: 'Ski', fields: ['m'], target: { label: 'Hard split, per 500 m', unit: 'W', step: 5, split: true }, formats: [...ALL, 'short'],
    how: 'Bend at the hips and pull down with your body weight, not only the arms.', easy: 'Slow, full pulls.', light: 'Slow pulls', help: 'Eased off' },
  { key: 'swim', label: 'Swim', title: 'Swim', plural: 'Swims', fields: ['m'], target: null, formats: [],
    how: '', easy: 'Easy lengths, with a short rest at the wall when you need it.', light: 'Slow', help: 'Eased off' },
  { key: 'rope', label: 'Jump rope', title: 'Jump rope', plural: 'Jump rope', fields: [], target: null, formats: ['one', 'ten', '4x4'],
    how: 'Go by heart rate. Step from foot to foot to keep going.', easy: 'Short bouts with a break when you trip.', light: 'March on the spot', help: 'Stopped' },
];
export const OTHER: CardioType = { key: 'other', label: 'Other', title: 'Cardio', plural: 'Other', fields: ['km'], target: null, formats: ['4x4', 'one', 'ten', 'eight'], how: 'Go by heart rate.', easy: 'A pace where you can still talk.', light: 'Easy', help: 'Eased off' };
/** The type of an entry. Rides saved before types existed have no modality. */
export const typeOf = (m: string | null | undefined): CardioType => (m == null ? TYPES[0] : TYPES.find((t) => t.key === m) ?? OTHER);

export const EASY_MIN = [20, 30, 45, 60];

// ---------------------------------------------------------------- distance, pace, split
export interface TypeRow {
  date: string; kind: string; minutes: number | null; modality?: string | null; hr_avg?: number | null; hard_watts?: number | null;
  intervals: IntervalLite[]; details?: Details | null; /** From the linked Watch workout. */ km?: number | null; kcal_active?: number | null;
}
/** Distance: what you typed, else the Watch's. */
export const kmOf = (c: TypeRow): number | null => c.details?.km || c.km || null;
export const clock = (sec: number) => { const s = Math.round(sec); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** "2:05" or "2.05" or "125" to seconds. */
export function parseSplit(v: string): number | null {
  const m = v.trim().match(/^(\d{1,2})[:.,](\d{2})$/);
  const s = m ? Number(m[1]) * 60 + Number(m[2]) : Number(v.trim());
  return v.trim() && s >= 60 && s <= 360 ? s : null;
}
/** Concept2: watts = 2.80 ÷ pace³, pace in seconds a metre. */
export const splitWatts = (secPer500: number) => 2.8 / (secPer500 / 500) ** 3;
export const wattsSplit = (watts: number) => 500 * Math.cbrt(2.8 / watts);
/** One floor on a stair machine, metres (a StepMill counts 3.3 m a floor). */
export const FLOOR_M = 3.3;

/** Average speed of a session, metres a minute. */
export const speedOf = (c: TypeRow): number | null => { const km = kmOf(c); return km && c.minutes ? (km * 1000) / c.minutes : null; };
/** Average speed the way each type shows it: min per km, per 500 m, per 100 m, else km/h. */
export function paceText(type: TypeKey, mPerMin: number): string {
  if (type === 'run' || type === 'walk') return `${clock((1000 / mPerMin) * 60)} /km`;
  if (type === 'row' || type === 'ski') return `${clock((500 / mPerMin) * 60)} /500 m`;
  if (type === 'swim') return `${clock((100 / mPerMin) * 60)} /100 m`;
  return `${r1(mPerMin * 0.06)} km/h`;
}
export const kmText = (type: TypeKey, km: number) => (['row', 'ski', 'swim'].includes(type) ? `${Math.round(km * 1000).toLocaleString('en-GB')} m` : `${km.toFixed(km < 10 ? 2 : 1)} km`);
/** The hard number as you read it on the machine. */
export function targetText(type: CardioType, v: number): string {
  const t = type.target;
  if (!t) return String(v);
  return t.split ? `${clock(wattsSplit(v))} /500 m` : t.unit === 'level' ? `level ${v}` : t.unit === '%' ? `${v}% incline` : `${v} ${t.unit}`;
}
export const hardOf = (c: TypeRow): number | null => c.hard_watts ?? c.details?.target ?? null;
/** Metres climbed: floors on a stair machine, or incline × distance. */
export function climbOf(c: TypeRow): number | null {
  if (c.details?.floors) return Math.round(c.details.floors * FLOOR_M);
  const km = kmOf(c);
  return km && c.details?.incline ? Math.round(km * 10 * c.details.incline) : null;
}

// ---------------------------------------------------------------- oxygen cost
/**
 * Oxygen cost in ml/kg/min. Walking, running: ACSM equations (speed in m/min, grade as a fraction), good at 50-100 and
 * over 134 m/min. Stairs: 2.15 ml/kg for each metre climbed, from 103 people measured on real stairs (Teh & Aziz 2002).
 * Rower and ski machine: the bike's cost at the same watts, a guess of mine.
 */
export const walkVo2 = (v: number, grade = 0) => 3.5 + 0.1 * v + 1.8 * v * grade;
export const runVo2 = (v: number, grade = 0) => 3.5 + 0.2 * v + 0.9 * v * grade;
export const climbVo2 = (mPerMin: number) => 3.5 + 2.15 * mPerMin;

/** Average cost of an easy, steady session. Null when what it needs was not logged or falls outside the formula. */
export function steadyVo2(c: TypeRow, kg: number | null, sex: Sex): number | null {
  if (c.kind !== 'easy' || !c.minutes) return null;
  const m = typeOf(c.modality).key, v = speedOf(c), g = (c.details?.incline ?? 0) / 100;
  if (m === 'walk') return v && v >= 50 && v <= 110 ? walkVo2(v, g) : null;
  if (m === 'run') return v && v >= 110 ? runVo2(v, g) : null;
  if (m === 'stairs') return c.details?.floors ? climbVo2((c.details.floors * FLOOR_M) / c.minutes) : null;
  if (!kg) return null;
  if (m === 'bike') return c.details?.watts ? bikeVo2(c.details.watts, kg, sex) : null;
  if (m === 'row' || m === 'ski') return v ? bikeVo2(splitWatts((500 / v) * 60), kg, sex) : null;
  return null;
}
/**
 * VO2max from a steady session: its cost above rest ÷ the share of your heart-rate range it took, like the bike check
 * (Swain 2004). Needs 10 minutes and a share of 50 to 85%. Hills, wind and stops make it rough.
 */
export function steadyVo2max(c: TypeRow, kg: number | null, max: number | null, rest: number, sex: Sex): number | null {
  const cost = steadyVo2(c, kg, sex);
  if (cost === null || !c.hr_avg || !max || (c.minutes ?? 0) < 10) return null;
  const s = share(c.hr_avg, max, rest);
  return s < 0.5 || s > 0.85 ? null : r1((cost - 3.5) / s + 3.5);
}
/** Metres for each heartbeat above resting. Up over months at the same kind of session means fitter. */
export function metresPerBeat(c: TypeRow, rest: number): number | null {
  const v = speedOf(c);
  return v && c.hr_avg && c.hr_avg > rest + 15 ? Math.round((v / (c.hr_avg - rest)) * 100) / 100 : null;
}

// ---------------------------------------------------------------- the next hard target
/** Cost of a hard interval at this number, for turning one machine's target into another's. */
function hardVo2(type: TypeKey, v: number, kg: number | null, sex: Sex): number | null {
  if (type === 'run') return runVo2(v / 0.06, 0.01);
  if (type === 'walk') return walkVo2(WALK_KMH / 0.06, v / 100);
  return kg && (type === 'bike' || type === 'row' || type === 'ski') ? bikeVo2(v, kg, sex) : null;
}
function fromVo2(type: TypeKey, vo2: number, kg: number | null, sex: Sex): number | null {
  if (type === 'run') return (vo2 - 3.5) / (0.2 + 0.9 * 0.01) * 0.06;
  if (type === 'walk') { const v = WALK_KMH / 0.06; return ((vo2 - 3.5 - 0.1 * v) / (1.8 * v)) * 100; }
  return kg && (type === 'bike' || type === 'row' || type === 'ski') ? ((vo2 - 7) * kg) / (sex === 'female' ? 9.82 : 10.791) : null;
}
const round = (v: number, t: NonNullable<CardioType['target']>) => { const x = Math.floor(v / t.step + 1e-6) * t.step; return Math.max(t.step, Math.min(t.max ?? Infinity, r1(x))); };

export interface Next { value: number | null; reason: string }
/**
 * The number for your next hard session on a machine. Bike 4x4 and 30/15 keep their own rules (cardio.ts). The rest: one
 * step up after a clean one unless heart rate went over the band, the same when it was not clean, a step back after 3
 * weeks. The first time it is worked out from your latest 4x4 elsewhere through the oxygen cost, or left to feel.
 */
export function nextTarget(cardio: TypeRow[], key: TypeKey, kind: HardKind, x: { fb: FourByFour; today: string; kg: number | null; sex: Sex }): Next {
  const type = typeOf(key), t = type.target, { fb } = x;
  if (key === 'bike' && (kind === '4x4' || kind === 'short')) {
    const lite = cardio.filter((c) => typeOf(c.modality).key === 'bike').map((c) => ({ ...c, hard_watts: c.hard_watts ?? null }));
    const n = kind === '4x4' ? nextWatts(lite, fb, x.today) : nextShortWatts(lite, fb);
    return { value: n.watts, reason: n.reason };
  }
  if (!t) return { value: null, reason: 'No number to set: go by heart rate' };
  const name = FORMATS[kind].name, step = key === 'bike' ? fb.wattsStep : t.step;
  const mine = cardio.filter((c) => typeOf(c.modality).key === key && isHardKind(c.kind) && hardOf(c) !== null).sort((a, b) => a.date.localeCompare(b.date));
  const last = mine.filter((c) => c.kind === kind).pop();
  if (last) {
    const v = hardOf(last)!, txt = targetText(type, v);
    const off = Math.round((Date.parse(x.today) - Date.parse(last.date)) / 864e5);
    if (off >= LAYOFF_DAYS) return { value: round(v - step, t), reason: `${off} days since your last ${name} at ${txt}: a small step back` };
    if (last.intervals.length < hardN(kind, fb) || last.intervals.some((i) => i.arm_help)) return { value: v, reason: `Last ${name} at ${txt} was not clean: the same again` };
    const peak = [...last.intervals].reverse().find((i) => i.peak_hr !== null)?.peak_hr ?? null;
    if (peak !== null && fb.hrBand && peak > fb.hrBand.max) return { value: v, reason: `Last ${name} at ${txt} was clean, but heart rate went over ${fb.hrBand.max}: the same again` };
    if (t.max && v >= t.max) return { value: t.max, reason: key === 'walk' ? 'Top incline reached: walk a little faster now' : 'Top level reached' };
    return { value: round(v + step, t), reason: `Last ${name} at ${txt} was clean: one step up` };
  }
  const f = FORMATS[kind].factor;
  const same = mine.pop();
  if (same) return { value: round((hardOf(same)! / FORMATS[same.kind as HardKind].factor) * f, t), reason: `A first guess from your ${FORMATS[same.kind as HardKind].name} at ${targetText(type, hardOf(same)!)}` };
  const any = [...cardio].sort((a, b) => a.date.localeCompare(b.date)).filter((c) => isHardKind(c.kind) && hardOf(c) !== null && hardVo2(typeOf(c.modality).key, hardOf(c)!, x.kg, x.sex) !== null).pop();
  const from = any ? { type: typeOf(any.modality), v: hardOf(any)!, f: FORMATS[any.kind as HardKind].factor, name: FORMATS[any.kind as HardKind].name } : fb.startWatts ? { type: TYPES[0], v: fb.startWatts, f: 1, name: 'start watts' } : null;
  const cost = from && hardVo2(from.type.key, from.v / from.f, x.kg, x.sex), guess = cost ? fromVo2(key, cost, x.kg, x.sex) : null;
  // Intervals should beat the pace you already hold when it is easy.
  const paces = cardio.filter((c) => c.kind === 'easy' && typeOf(c.modality).key === key && (c.minutes ?? 0) >= 15 && c.date >= addDays(x.today, -120)).map(speedOf).filter((v): v is number => v !== null);
  const best = paces.length && ['run', 'row', 'ski'].includes(key) ? Math.max(...paces) * 1.05 : null;
  const own = best && round(key === 'run' ? best * 0.06 : splitWatts((500 / best) * 60), t);
  if (own && own > (guess ?? 0) * f * 0.95) return { value: own, reason: 'A first guess: a little faster than your quickest easy session here. Change it when you save' };
  // A little under the sum, because a new movement always feels harder at first.
  if (guess !== null && guess > 0) return { value: round(guess * f * 0.95, t), reason: `A careful first guess with the same effort as your ${from!.type.label.toLowerCase()} ${from!.name}${any ? ` at ${targetText(from!.type, from!.v)}` : ''}. Change it when you save` };
  return { value: null, reason: `First time: find a ${t.unit === 'level' ? 'level' : 'pace'} you can just hold for every interval, then type it when you save` };
}

// ---------------------------------------------------------------- muscles
/** Working sets a session counts as for muscle freshness: hard intervals, and an easy one of 30+ min. My own estimates. */
export const LOAD: Record<TypeKey, { hard: [string, number][]; easy: [string, number][] }> = {
  bike: { hard: [['quads', 3], ['glutes', 2], ['calves', 1]], easy: [['quads', 1], ['calves', 1]] },
  run: { hard: [['quads', 3], ['hamstrings', 2], ['calves', 3], ['glutes', 1]], easy: [['quads', 1], ['calves', 2]] },
  walk: { hard: [['glutes', 3], ['quads', 2], ['calves', 2]], easy: [] },
  stairs: { hard: [['quads', 3], ['glutes', 3], ['calves', 2]], easy: [['quads', 1], ['glutes', 1], ['calves', 1]] },
  elliptical: { hard: [['quads', 2], ['glutes', 2], ['calves', 1]], easy: [['quads', 1]] },
  row: { hard: [['quads', 2], ['glutes', 1], ['upper_back', 2], ['lats', 1]], easy: [['quads', 1], ['upper_back', 1]] },
  ski: { hard: [['lats', 3], ['abs', 1], ['triceps', 1]], easy: [['lats', 1]] },
  swim: { hard: [['lats', 2]], easy: [['lats', 1]] },
  rope: { hard: [['calves', 4], ['quads', 1]], easy: [['calves', 2]] },
  other: { hard: [['quads', 3], ['glutes', 2], ['calves', 1]], easy: [['quads', 1], ['calves', 1]] },
};

// ---------------------------------------------------------------- numbers per type
export type Metric = 'minutes' | 'km' | 'speed' | 'beat' | 'vo2' | 'climb' | 'hard' | 'hr' | 'kcalh';
export interface Series { key: Metric; label: string; unit: string; help: string; fmt: (v: number) => string; pts: { date: string; y: number; hollow?: boolean }[] }
/** Every chart a type has numbers for, the most telling ones first. */
export function typeSeries(cardio: TypeRow[], key: TypeKey, x: { rest: number; max: number | null; sex: Sex; kgOn: (d: string) => number | null; fb: FourByFour }): Series[] {
  const rows = cardio.filter((c) => c.kind !== 'check' && typeOf(c.modality).key === key).sort((a, b) => a.date.localeCompare(b.date));
  const steady = rows.filter((c) => !isHardKind(c.kind) && c.kind !== 'sprint');
  const of = (xs: TypeRow[], f: (c: TypeRow) => number | null) => xs.flatMap((c) => { const y = f(c); return y === null || !Number.isFinite(y) ? [] : [{ date: c.date, y }]; });
  const t = typeOf(key), s0 = (v: number) => String(Math.round(v)), s1 = (v: number) => v.toFixed(1);
  // A pace of 0 metres can't be drawn, so speed is charted and pace is written next to it.
  const out: Series[] = [
    { key: 'speed', label: 'Speed', unit: 'km/h', fmt: s1, help: 'Average speed of each steady session. Read it together with heart rate.', pts: of(steady, (c) => { const v = speedOf(c); return v === null ? null : r1(v * 0.06); }) },
    { key: 'beat', label: 'Per beat', unit: 'm/beat', fmt: (v) => v.toFixed(2), help: 'Metres for each heartbeat above your resting rate. Up over months means the same effort takes you further. Hills and heat push it down.', pts: of(steady, (c) => metresPerBeat(c, x.rest)) },
    { key: 'vo2', label: 'VO2max', unit: 'ml/kg/min', fmt: s1, help: 'Estimated from what a steady session costs in oxygen and the heart rate it took (10 min or more, at 50 to 85% of your heart-rate range). Rough, so compare it with itself.', pts: of(steady, (c) => steadyVo2max(c, x.kgOn(c.date), x.max, x.rest, x.sex)) },
    { key: 'hard', label: 'Hard', unit: t.target?.unit ?? '', fmt: (v) => String(r1(v)), help: `Your number in the hard intervals${t.target?.split ? ', in watts (from the split)' : ''}, all formats. Hollow dots were not clean.`,
      pts: rows.filter((c) => isHardKind(c.kind) && hardOf(c) !== null).map((c) => ({ date: c.date, y: hardOf(c)!, hollow: c.intervals.length < hardN(c.kind as HardKind, x.fb) || c.intervals.some((i) => i.arm_help) })) },
    { key: 'km', label: 'Distance', unit: 'km', fmt: s1, help: 'Distance of each session: what you typed, else your Watch\'s.', pts: of(rows, kmOf) },
    { key: 'climb', label: 'Climb', unit: 'm', fmt: s0, help: `Metres climbed: floors at ${FLOOR_M} m each, or incline times distance.`, pts: of(rows, climbOf) },
    { key: 'minutes', label: 'Minutes', unit: 'min', fmt: s0, help: 'Length of each session.', pts: of(rows, (c) => c.minutes) },
    { key: 'hr', label: 'Heart rate', unit: 'bpm', fmt: s0, help: 'Average heart rate of each session.', pts: of(rows, (c) => c.hr_avg ?? null) },
    { key: 'kcalh', label: 'kcal/hour', unit: 'kcal/h', fmt: s0, help: 'The Watch\'s active calories for each hour. Watches misjudge calories, so compare types with each other.', pts: of(rows, (c) => (c.kcal_active && c.minutes ? (c.kcal_active / c.minutes) * 60 : null)) },
  ];
  return out.filter((s) => s.pts.length > 0);
}

export interface TypeTotal { type: CardioType; sessions: number; hours: number; km: number; climb: number; kcalH: number | null }
/** Totals per type since a date, most hours first. */
export function typeTotals(cardio: TypeRow[], from: string): TypeTotal[] {
  const by = new Map<TypeKey, TypeRow[]>();
  for (const c of cardio) if (c.kind !== 'check' && c.date >= from) { const k = typeOf(c.modality).key; by.set(k, [...(by.get(k) ?? []), c]); }
  const sum = (xs: TypeRow[], f: (c: TypeRow) => number | null | undefined) => xs.reduce((n, c) => n + (f(c) ?? 0), 0);
  return [...by].map(([k, xs]) => {
    const w = xs.filter((c) => c.kcal_active && c.minutes);
    return { type: typeOf(k), sessions: xs.length, hours: r1(sum(xs, (c) => c.minutes) / 60), km: r1(sum(xs, kmOf)), climb: sum(xs, climbOf), kcalH: w.length ? Math.round((sum(w, (c) => c.kcal_active) / sum(w, (c) => c.minutes)) * 60) : null };
  }).sort((a, b) => b.hours - a.hours);
}
/** Farthest and fastest per type. Speed records need 15 min or more, so a sprint to the bus doesn't count. */
export function typeRecords(cardio: TypeRow[]): { label: string; value: string; date: string }[] {
  const out: { label: string; value: string; date: string }[] = [];
  const top = (xs: TypeRow[], f: (c: TypeRow) => number | null) => xs.reduce<TypeRow | null>((m, c) => (f(c) !== null && (!m || f(c)! > f(m)!) ? c : m), null);
  for (const t of TYPES) {
    const xs = cardio.filter((c) => c.kind !== 'check' && typeOf(c.modality).key === t.key), low = t.title.toLowerCase();
    const far = top(xs, kmOf);
    if (far) out.push({ label: `Farthest ${low}`, value: kmText(t.key, kmOf(far)!), date: far.date });
    const fast = t.key === 'walk' || t.key === 'elliptical' ? null : top(xs.filter((c) => c.kind === 'easy' && (c.minutes ?? 0) >= 15), speedOf);
    if (fast) out.push({ label: `Fastest ${low}, 15 min+`, value: paceText(t.key, speedOf(fast)!), date: fast.date });
    const high = top(xs, (c) => c.details?.floors ?? null);
    if (high) out.push({ label: 'Most floors', value: String(high.details!.floors), date: high.date });
    const hard = t.key === 'bike' ? null : top(xs.filter((c) => isHardKind(c.kind) && c.intervals.length > 0 && c.intervals.every((i) => !i.arm_help)), hardOf);
    if (hard) out.push({ label: `Best hard ${low}`, value: `${targetText(t, hardOf(hard)!)}, ${FORMATS[hard.kind as HardKind].name}`, date: hard.date });
  }
  return out;
}
