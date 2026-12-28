// Cardio rules: 4x4 and 30/15 watts, the clash flag, the sprint finisher and VO2max trend. The week's plan is in cardioplan.ts.
import type { Settings } from '../config/defaults';
import { addDays } from '../lib/dates';
import { halfOf } from '../lib/days';

export interface IntervalLite { n: number; watts: number | null; peak_hr: number | null; arm_help: boolean; drop?: number | null }
/**
 * Hard interval sessions. `factor`: the watts or speed against a 4x4's, my own guess for the first time only.
 * 4x8: 11.4% more VO2max in 7 weeks against 5.5% for the 4x4, in 35 trained cyclists (Seiler 2013).
 * 1x4: three times a week it gave 10% more VO2max in 10 weeks, the 4x4 13% (Tjønna 2013, inactive men).
 */
export type HardKind = '4x4' | 'one' | 'ten' | 'eight' | 'short';
export const FORMATS: Record<HardKind, { name: string; n: number; hardMin: number; easyMin: number; factor: number; about: string }> = {
  '4x4': { name: '4x4', n: 4, hardMin: 4, easyMin: 3, factor: 1, about: 'The best-tested one. Out of breath by the end of each interval.' },
  one: { name: '1x4', n: 1, hardMin: 4, easyMin: 0, factor: 1, about: 'One hard interval, for days with little time.' },
  ten: { name: '10x1', n: 10, hardMin: 1, easyMin: 1, factor: 1.05, about: 'Short bursts with as much rest. The easiest start on a new machine.' },
  eight: { name: '4x8', n: 4, hardMin: 8, easyMin: 2, factor: 0.92, about: 'Longer and a little less hard. The most tiring, so keep it away from legs.' },
  short: { name: '30/15', n: 3, hardMin: 9.5, easyMin: 3, factor: 1.07, about: '30 seconds hard, 15 easy, in 3 sets.' },
};
export const isHardKind = (kind: string): kind is HardKind => kind in FORMATS;
/** Intervals (or sets) of a full session. */
export const hardN = (kind: HardKind, fb: { intervals: number }) => (kind === '4x4' ? fb.intervals : FORMATS[kind].n);
export interface CardioLite { date: string; kind: string; hard_watts: number | null; intervals: IntervalLite[] }
type FourByFour = Settings['cardio']['fourByFour'];
type Sprint = Settings['cardio']['sprint'];

/** Clean = every planned interval done and no arm help on any of them. */
export function isClean(c: CardioLite, fb: FourByFour): boolean {
  return c.intervals.length >= (isHardKind(c.kind) ? hardN(c.kind, fb) : fb.intervals) && c.intervals.every((i) => !i.arm_help);
}

/** A max heart rate test is saved as kind 'other' with this note: an all-out effort, but not a 4x4. */
export const MAX_NOTE = 'Max heart rate test';
export const isMaxTest = (c: { kind: string; note?: string | null }) => c.kind === 'other' && !!c.note?.startsWith(MAX_NOTE);

/** The note of a max test after editing: it keeps its first words, because they are what makes it a max test. */
export const keepMaxNote = (note: string) => (note.startsWith(MAX_NOTE) ? note : [MAX_NOTE, note].filter(Boolean).join('. '));

/** The highest heart rate to save with an interval ride: what you typed when it is only yours, else the Watch's when that is higher. */
export function ridePeak(typed: number, was: { hr_peak: number | null; source: string; health_ref?: string | null } | null, hard: boolean): number | null {
  const own = !!was && hard && typed > 0 && was.source !== 'health' && !was.health_ref;
  return Math.max(typed, own ? 0 : was?.hr_peak ?? 0) || null;
}

/**
 * The peak band of a 4x4 from your own max. The Norwegian 4x4 asks for 90-95% of max in the last two minutes of each
 * interval (NTNU CERG). With a max that is only estimated, the band starts at 85%: my own margin, because a formula
 * can be 10 beats off and a band that is too high would push the watts up too fast.
 */
export function bandOf(max: number, measured: boolean): { min: number; max: number } {
  return { min: Math.round(max * (measured ? 0.9 : 0.85)), max: Math.round(max * 0.95) };
}
/** The 4x4 settings with the band that applies: from your max, or the numbers you typed. */
export function withBand(fb: FourByFour, max: number | null, measured: boolean): FourByFour {
  return fb.hrBandAuto && max ? { ...fb, hrBand: bandOf(max, measured) } : fb;
}

const byDate = <T extends { date: string }>(xs: T[]) => [...xs].sort((a, b) => a.date.localeCompare(b.date));

export function last4x4<T extends CardioLite>(cardio: T[], before?: string): T | null {
  return byDate(cardio).filter((c) => c.kind === '4x4' && c.hard_watts !== null && (!before || c.date < before)).pop() ?? null;
}

/** Days without a 4x4 after which the watts step back once. */
export const LAYOFF_DAYS = 21;
const to5 = (w: number) => Math.round(w / 5) * 5;

/**
 * Hard-interval watts for the next 4x4 (24 Dec). After a clean one: a double step when the last peak stayed under your
 * heart-rate band, one step inside it, the same watts over it. Heart rate is the average last peak of the last two clean
 * rides, because it varies by about 3% from day to day at the same work (Buchheit 2014). Not clean: the same watts. After 3 weeks without one:
 * about 5% less. These steps are the app's own rule, not from a study.
 */
export function nextWatts(cardio: CardioLite[], fb: FourByFour, today?: string): { watts: number | null; reason: string } {
  const last = last4x4(cardio);
  if (!last) return { watts: fb.startWatts, reason: fb.startWatts ? 'Your start watts' : 'Set your start watts' };
  const w = last.hard_watts!;
  const off = today ? Math.round((Date.parse(today) - Date.parse(last.date)) / 864e5) : 0;
  if (off >= LAYOFF_DAYS) return { watts: Math.min(w - 5, to5(w * 0.95)), reason: `${off} days since your last 4x4 at ${w} W: a small step back` };
  if (isClean(last, fb)) {
    const { check: hr, rides } = cleanHr(cardio, fb);
    const of2 = rides > 1 ? ' on average over your last 2 clean rides' : '';
    if (hr === 'high') return { watts: w, reason: `Last 4x4 at ${w} W was clean, but heart rate went over ${fb.hrBand!.max}${of2}: same watts` };
    if (hr === 'low') return { watts: w + 2 * fb.wattsStep, reason: `Last 4x4 at ${w} W was clean and heart rate stayed under ${fb.hrBand!.min}${of2}: +${2 * fb.wattsStep} W` };
    return { watts: w + fb.wattsStep, reason: `Last 4x4 at ${w} W was clean: +${fb.wattsStep} W` };
  }
  const help = last.intervals.filter((i) => i.arm_help).map((i) => i.n);
  const why = last.intervals.length < fb.intervals
    ? `only ${last.intervals.length} of ${fb.intervals} intervals done`
    : `arm help on interval${help.length > 1 ? 's' : ''} ${help.join(' and ')}`;
  return { watts: w, reason: `Last 4x4 at ${w} W: ${why}. Same watts until it is clean` };
}

/** Watts for the 30/15 ride: +step after all 3 sets without arm help; the first time about 7% over your 4x4 (a guess to start from). */
export function nextShortWatts(cardio: CardioLite[], fb: FourByFour, sets = 3): { watts: number | null; reason: string } {
  const last = byDate(cardio).filter((c) => c.kind === 'short' && c.hard_watts !== null).pop();
  if (!last) {
    const base = last4x4(cardio)?.hard_watts ?? fb.startWatts;
    return { watts: base ? to5(base * 1.07) : null, reason: base ? `A first guess, about 7% over your 4x4 at ${base} W` : 'Set your start watts' };
  }
  const w = last.hard_watts!;
  const clean = last.intervals.length >= sets && last.intervals.every((i) => !i.arm_help);
  return clean ? { watts: w + fb.wattsStep, reason: `Last 30/15 at ${w} W was clean: +${fb.wattsStep} W` } : { watts: w, reason: `Last 30/15 at ${w} W was not clean: same watts` };
}

const lastPeak = (c: CardioLite) => [...c.intervals].reverse().find((i) => i.peak_hr !== null)?.peak_hr ?? null;

/** The last peak of the last two clean 4x4s (at most 6 weeks apart), averaged and held against the band. Nothing while the latest one has no heart rate. */
export function cleanHr(cardio: CardioLite[], fb: FourByFour): { hr: number | null; rides: number; check: 'low' | 'in' | 'high' | null } {
  const clean = byDate(cardio).filter((c) => c.kind === '4x4' && c.hard_watts !== null && isClean(c, fb));
  const xs = clean.filter((c) => lastPeak(c) !== null), last = xs[xs.length - 1];
  if (!last || last !== clean[clean.length - 1]) return { hr: null, rides: 0, check: null };
  const two = xs.slice(-2).filter((c) => c.date >= addDays(last.date, -42));
  const hr = Math.round(two.reduce((n, c) => n + lastPeak(c)!, 0) / two.length);
  return { hr, rides: two.length, check: !fb.hrBand ? null : hr < fb.hrBand.min ? 'low' : hr > fb.hrBand.max ? 'high' : 'in' };
}

/** Peak HR of the last interval of one ride against the target band. */
export function hrCheck(c: CardioLite, fb: FourByFour): 'low' | 'in' | 'high' | null {
  const p = lastPeak(c);
  if (p === null || !fb.hrBand) return null;
  return p < fb.hrBand.min ? 'low' : p > fb.hrBand.max ? 'high' : 'in';
}

/** "legs" reads better than "lower" in a sentence about rides. */
export const legWord = (d: string) => (d === 'lower' ? 'legs' : d);

/** A hard ride on legs day or the day before legs. */
export function clash(c: { date: string; kind: string; note?: string | null }, sessions: { date: string; day_type: string }[], fb: FourByFour): string | null {
  if (!isHardKind(c.kind) && !isMaxTest(c)) return null;
  const legs = sessions.filter((x) => x.day_type === fb.notOnOrBeforeDay || (halfOf(x.day_type) === 'lower' && halfOf(fb.notOnOrBeforeDay) === 'lower'));
  if (legs.some((x) => x.date === c.date)) return `Same day as ${legWord(fb.notOnOrBeforeDay)}`;
  if (legs.some((x) => x.date === addDays(c.date, 1))) return `Day before ${legWord(fb.notOnOrBeforeDay)}`;
  return null;
}

/** Sprints in the finisher: always the start number. More sprints did not help VO2max across 38 trials (Vollaard 2017). */
export const sprintReps = (sp: Sprint): number => sp.startReps;

/** Show the sprint finisher after this session? */
export function sprintDue(x: { dayType: string; verdict: string; today: string; cardio: { date: string; kind: string }[]; sp: Sprint }): boolean {
  return x.sp.enabled && x.sp.afterDays.includes(x.dayType) && x.verdict !== 'rest' && x.verdict !== 'reduce'
    && !x.cardio.some((c) => c.kind === 'sprint' && c.date === x.today);
}

/** VO2max: latest reading and the change against the reading closest to 90 days before. */
export function vo2Trend(vo2: { date: string; value: number }[]): { latest: { date: string; value: number } | null; change: number | null; since: string | null } {
  const xs = byDate(vo2);
  const latest = xs[xs.length - 1] ?? null;
  if (!latest) return { latest, change: null, since: null };
  const back = addDays(latest.date, -90);
  const base = [...xs].filter((v) => v.date <= back).pop() ?? (xs[0] !== latest ? xs[0] : null);
  return { latest, change: base ? Math.round((latest.value - base.value) * 10) / 10 : null, since: base?.date ?? null };
}

export interface StepsSummary { today: number | null; avg7: number | null; prev7: number | null; avg28: number | null; goal: number | null; daysAtGoal7: number }

/** Steps: today, average of the last 7 full days, the 7 before, and 28 days. The goal is the
 *  setting, or else the 28-day average. Days with no number count as missing, not as zero. */
export function stepsSummary(rows: { date: string; steps: number }[], today: string, goal: number | null): StepsSummary {
  const by = new Map(rows.map((r) => [r.date, r.steps]));
  const avg = (from: number, n: number) => {
    const xs = [...Array(n).keys()].map((i) => by.get(addDays(today, -(from + i)))).filter((x): x is number => x !== undefined && x > 0);
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  };
  const avg28 = avg(1, 28);
  const g = goal ?? avg28;
  const daysAtGoal7 = g === null ? 0 : [...Array(7).keys()].filter((i) => (by.get(addDays(today, -(1 + i))) ?? 0) >= g).length;
  return { today: by.get(today) ?? null, avg7: avg(1, 7), prev7: avg(8, 7), avg28, goal: g, daysAtGoal7 };
}
