// Morning recovery score (0-100) and the day's verdict: train, train (excluded), reduce or rest.
// Pure functions over recovery_days rows; see the spec's "Daily recovery verdict".
import { addDays } from '../lib/dates';
import { sri } from './regularity';

export interface RecoveryDay {
  date: string; sleep_h: number | null; hrv_ms: number | null; resting_hr: number | null;
  alcohol: boolean | null; away: boolean | null; illness: string | null; soreness: number | null;
  /** How you feel, 1 (off) to 5 (great), asked when the numbers look off (0033, idea 76). */
  feel?: number | null;
  /** Your own tags for the day or night before (late caffeine, sauna...). */
  tags?: string[] | null;
  /** Sleeping heart-rate readings the resting HR came from (0028). The Shortcut sent only those before
   *  midnight (about 16), Health Auto Export the whole night (100+), so the two are not compared. */
  rhr_samples?: number | null;
  /** HRV readings the night's average came from: the Watch takes a few a night, more when you lie still. */
  hrv_samples?: number | null;
  /** From Health Auto Export's daily numbers (health_daily): breaths/min, sleeping wrist °C, blood oxygen %. */
  resp_rate?: number | null; wrist_temp?: number | null; spo2?: number | null;
  /** The night's main sleep window, for sleep regularity. */
  sleep_start?: string | null; sleep_end?: string | null;
}
export interface RecoveryRules {
  baselineDays: number;
  weights: { hrv: number; restingHr: number; sleep: number; respRate?: number; wristTemp?: number; regularity?: number };
  sleepTargetH: number;
  scoreCentre?: number;
  scoreScale: number;
  shortSleepH: number;
  restScoreBelow: number;
  restRestingHrAbove: number | null;
  reduceHrvBelow: number | null;
  reduceRestingHrAboveMean: number;
  reduceClearRestingHrWithin: number;
  restAfterReduceMornings: number;
  restSleepBelowH?: number | null;
}
/** Extra context: trip dates (away) and party days (alcohol the night before). */
export interface RecoveryContext { trips: { start_date: string; end_date: string }[]; partyDates: string[] }

export type Verdict = 'train' | 'train_excluded' | 'reduce' | 'rest' | 'unknown';

const MIN_BASELINE = 7;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1)); };
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function isAway(date: string, ctx: RecoveryContext, day?: RecoveryDay | null): boolean {
  if (day?.away) return true;
  return ctx.trips.some((t) => date > t.start_date && date <= t.end_date);
}
export function hadAlcohol(date: string, ctx: RecoveryContext, day?: RecoveryDay | null): boolean {
  if (day?.alcohol) return true;
  return ctx.partyDates.includes(addDays(date, -1));
}
/** Alcohol-free home morning: the only kind used for the baseline and the flags. */
export function eligible(date: string, ctx: RecoveryContext, day?: RecoveryDay | null): boolean {
  return !isAway(date, ctx, day) && !hadAlcohol(date, ctx, day);
}

interface Stat { m: number; s: number }
interface Baseline {
  n: number; lnHrv: Stat | null; rhr: Stat | null; sleepSd: number;
  resp: Stat | null; temp: Stat | null; spo2: Stat | null;
  /** Sleep regularity (SRI) of the baseline mornings. */
  sri?: Stat | null;
}

/** A night with at least this many sleeping heart-rate readings counts as a whole night. */
export const FULL_NIGHT_READINGS = 40;
/** Resting HR of a whole night is about 10 bpm lower than one from readings before midnight only or from the
 *  Watch's own Resting Heart Rate (rows before 0028 have no count), so a whole-night morning is compared only
 *  with whole-night mornings, and the others only with each other. */
export function sameRhrKind(a: RecoveryDay | null | undefined, b: RecoveryDay): boolean {
  const whole = (x: RecoveryDay | null | undefined) => (x?.rhr_samples ?? 0) >= FULL_NIGHT_READINGS;
  return whole(a) === whole(b);
}
const stat = (xs: number[], floor: number): Stat | null => (xs.length >= MIN_BASELINE ? { m: mean(xs), s: Math.max(sd(xs), floor) } : null);

const sriCache = new WeakMap<Map<string, RecoveryDay>, Map<string, number | null>>();
/** Sleep regularity for a morning, from the 7 day pairs before it (cached per set of mornings). */
export function sriOf(byDate: Map<string, RecoveryDay>, date: string): number | null {
  let c = sriCache.get(byDate);
  if (!c) { c = new Map(); sriCache.set(byDate, c); }
  if (!c.has(date)) c.set(date, sri([...byDate.values()], date));
  return c.get(date)!;
}

/** The last N alcohol-free home mornings before `date` (up to 120 days back). */
export function baseline(byDate: Map<string, RecoveryDay>, date: string, ctx: RecoveryContext, r: RecoveryRules): Baseline {
  const today = byDate.get(date);
  const days: RecoveryDay[] = [];
  for (let i = 1; i <= 120 && days.length < r.baselineDays; i++) {
    const d = addDays(date, -i);
    const row = byDate.get(d);
    if (row && (row.hrv_ms || row.resting_hr) && eligible(d, ctx, row)) days.push(row);
  }
  const h = days.filter((x) => x.hrv_ms).map((x) => Math.log(x.hrv_ms!));
  // No night in yet: your normal is the one of whole nights, not of the daytime readings (idea 175).
  const nights = !today || noNightData(today) ? days.filter((x) => x.resting_hr && (x.rhr_samples ?? 0) >= FULL_NIGHT_READINGS) : [];
  const rh = (nights.length >= MIN_BASELINE ? nights : days.filter((x) => x.resting_hr && sameRhrKind(today, x))).map((x) => x.resting_hr!);
  const sl = days.filter((x) => x.sleep_h).map((x) => x.sleep_h!);
  return {
    n: days.length,
    lnHrv: h.length >= MIN_BASELINE ? { m: mean(h), s: Math.max(sd(h), 0.05) } : null,
    rhr: rh.length >= MIN_BASELINE ? { m: mean(rh), s: Math.max(sd(rh), 1) } : null,
    sleepSd: sl.length >= MIN_BASELINE ? Math.max(sd(sl), 0.5) : 0.75,
    resp: stat(days.filter((x) => x.resp_rate).map((x) => x.resp_rate!), 0.5),
    temp: stat(days.filter((x) => x.wrist_temp).map((x) => x.wrist_temp!), 0.2),
    spo2: stat(days.filter((x) => x.spo2).map((x) => x.spo2!), 0.7),
    sri: stat(days.map((x) => sriOf(byDate, x.date)).filter((x): x is number => x !== null), 5),
  };
}

/** HRV is ignored when it jumps far from normal but resting HR does not move with it (a sensor artifact). */
export function hrvArtifact(day: RecoveryDay, b: Baseline): boolean {
  if (!day.hrv_ms || !b.lnHrv || !day.resting_hr || !b.rhr) return false;
  const zh = (Math.log(day.hrv_ms) - b.lnHrv.m) / b.lnHrv.s;
  return Math.abs(zh) > 2.5 && Math.abs(day.resting_hr - b.rhr.m) < 2;
}

type Parts = { hrv?: number; restingHr?: number; sleep?: number; respRate?: number; wristTemp?: number; regularity?: number };
/** Weight of breathing rate and of wrist temperature when the settings name none (HRV 0.55, RHR 0.45). */
export const EXTRA_WEIGHT = 0.1;
/** HRV readings for a night to count fully; with fewer, one odd reading moves the average a lot, so HRV counts less. */
export const FULL_HRV_READINGS = 3;
/** Share of its effect HRV keeps with a night's readings (1 when the count is unknown, as with old rows). */
export const hrvConfidence = (n: number | null | undefined) => (n ? Math.min(1, n / FULL_HRV_READINGS) : 1);

export function score(day: RecoveryDay, b: Baseline, r: RecoveryRules, sriToday: number | null = null) {
  const parts: Parts = {};
  if (day.hrv_ms && b.lnHrv && !hrvArtifact(day, b)) parts.hrv = clamp((Math.log(day.hrv_ms) - b.lnHrv.m) / b.lnHrv.s, -3, 3);
  if (day.resting_hr && b.rhr) parts.restingHr = clamp(-(day.resting_hr - b.rhr.m) / b.rhr.s, -3, 3);
  // A resting HR with nothing comparable yet (first whole nights, 0028) counts as normal, so HRV alone
  // does not swing the score to an extreme.
  else if (day.resting_hr && b.n >= MIN_BASELINE) parts.restingHr = 0;
  if (day.sleep_h) parts.sleep = clamp((day.sleep_h - r.sleepTargetH) / b.sleepSd, -3, 3);
  // Breathing faster or a warmer wrist than usual while asleep: higher is worse (early illness, strain).
  if (day.resp_rate && b.resp) parts.respRate = clamp(-(day.resp_rate - b.resp.m) / b.resp.s, -3, 3);
  if (day.wrist_temp && b.temp) parts.wristTemp = clamp(-(day.wrist_temp - b.temp.m) / b.temp.s, -3, 3);
  // Sleep regularity this week against your usual (17 Dec): steadier times score higher.
  if (sriToday !== null && b.sri) parts.regularity = clamp((sriToday - b.sri.m) / b.sri.s, -3, 3);
  const w = r.weights;
  const weight: Required<Parts> = {
    hrv: w.hrv, restingHr: w.restingHr, sleep: w.sleep,
    respRate: w.respRate ?? EXTRA_WEIGHT, wristTemp: w.wristTemp ?? EXTRA_WEIGHT, regularity: w.regularity ?? EXTRA_WEIGHT,
  };
  const used = (Object.keys(parts) as (keyof Parts)[]).filter((k) => weight[k] > 0);
  const den = used.reduce((a, k) => a + weight[k], 0);
  // Points each part moved the score from its centre. HRV from few readings moves it less, but keeps its full weight in
  // the total, so the other parts don't count for more because of it (26 Dec: 2 readings took 8 extra points off).
  const conf = hrvConfidence(day.hrv_samples);
  const points: Parts = {};
  for (const k of used) points[k] = (r.scoreScale * weight[k] * parts[k]! * (k === 'hrv' ? conf : 1)) / den;
  // Needs HRV or resting HR: sleep alone is not a score.
  if (parts.hrv === undefined && parts.restingHr === undefined) return { value: null, parts, points: {} as Parts };
  const total = used.reduce((a, k) => a + points[k]!, 0);
  return { value: Math.round(clamp((r.scoreCentre ?? 50) + total, 0, 100)), parts, points };
}

/** What pulled a low score down, in words: the part that cost the most points, and a second one that cost at least
 *  half as many (26 Dec: the card named HRV whenever it was under normal, also when resting HR did the damage). */
function lowScoreWhy(row: RecoveryDay, b: Baseline, parts: Parts, points: Parts): string {
  const well = (k: keyof Parts) => ((parts[k] ?? 0) <= -1.5 ? 'well ' : '');
  const say: Record<keyof Parts, () => string> = {
    hrv: () => `HRV ${Math.round(row.hrv_ms!)} ms is ${well('hrv')}under your normal ${Math.round(Math.exp(b.lnHrv!.m))}`,
    restingHr: () => `resting HR ${Math.round(row.resting_hr!)} is ${well('restingHr')}above your normal ${Math.round(b.rhr!.m)}`,
    sleep: () => `sleep was ${well('sleep')}under your goal`,
    respRate: () => `breathing ${row.resp_rate!.toFixed(1)}/min is ${well('respRate')}above your normal ${b.resp!.m.toFixed(1)}`,
    wristTemp: () => `wrist temperature is ${well('wristTemp')}above your normal`,
    regularity: () => `your sleep times were ${well('regularity')}less regular than usual`,
  };
  const down = (Object.keys(points) as (keyof Parts)[]).filter((k) => points[k]! < 0).sort((x, y) => points[x]! - points[y]!);
  const named = down.slice(0, 2).filter((k) => points[k]! <= points[down[0]]! / 2).map((k) => say[k]());
  const txt = named.length ? named.join(' and ') : 'recovery is well under your normal';
  return txt[0].toUpperCase() + txt.slice(1);
}

/** Mean resting HR of the previous 7 home mornings that have one. */
function prevRhrMean(byDate: Map<string, RecoveryDay>, date: string, ctx: RecoveryContext): number | null {
  const me = byDate.get(date);
  const xs: number[] = [];
  for (let i = 1; i <= 30 && xs.length < 7; i++) {
    const d = addDays(date, -i);
    const row = byDate.get(d);
    if (row?.resting_hr && !isAway(d, ctx, row) && sameRhrKind(me, row)) xs.push(row.resting_hr);
  }
  return xs.length ? mean(xs) : null;
}

/** Your HRV this week against your normal range (17 Dec): the 7-day average of ln HRV against the mean ± half an SD
 *  of the alcohol-free home mornings of the 60 days before. The HRV-guided training method: lighter training while
 *  the weekly average sits under the range (Plews 2012, Vesterinen 2016, Javaloyes 2019). */
export interface HrvBand { avg7: number; lo: number; hi: number; n7: number; nBase: number; status: 'low' | 'normal' | 'high' }
export const BAND_DAYS = 60;
export const BAND_MIN_BASE = 14;
export const BAND_MIN_WEEK = 3;
export const BAND_SD = 0.5;
const bands = new WeakMap<Map<string, RecoveryDay>, { trips: unknown; party: unknown; by: Map<string, HrvBand | null> }>();
export function hrvBand(byDate: Map<string, RecoveryDay>, date: string, ctx: RecoveryContext): HrvBand | null {
  let c = bands.get(byDate);
  if (!c || c.trips !== ctx.trips || c.party !== ctx.partyDates) { c = { trips: ctx.trips, party: ctx.partyDates, by: new Map() }; bands.set(byDate, c); }
  if (!c.by.has(date)) c.by.set(date, workOutBand(byDate, date, ctx));
  return c.by.get(date)!;
}
function workOutBand(byDate: Map<string, RecoveryDay>, date: string, ctx: RecoveryContext): HrvBand | null {
  const ln = (d: string) => {
    const row = byDate.get(d);
    return row?.hrv_ms && row.hrv_ms >= HRV_MS_RANGE[0] && row.hrv_ms <= HRV_MS_RANGE[1] && eligible(d, ctx, row) ? Math.log(row.hrv_ms) : null;
  };
  const week = [...Array(7).keys()].map((i) => ln(addDays(date, -i))).filter((x): x is number => x !== null);
  const base = [...Array(BAND_DAYS).keys()].map((i) => ln(addDays(date, -1 - i))).filter((x): x is number => x !== null);
  if (week.length < BAND_MIN_WEEK || base.length < BAND_MIN_BASE) return null;
  const m = mean(base), s = Math.max(sd(base), 0.03), a = mean(week);
  const lo = m - BAND_SD * s, hi = m + BAND_SD * s;
  return { avg7: Math.exp(a), lo: Math.exp(lo), hi: Math.exp(hi), n7: week.length, nBase: base.length,
    status: a < lo ? 'low' : a > hi ? 'high' : 'normal' };
}

/** Walks the last 30 days to find whether the reduce flag is on for `date`, and for how many mornings in a row.
 *  With 14+ mornings of history the flag follows your HRV range (hrvBand); before that, the fixed HRV limit if one is set. */
export function reduceFlag(byDate: Map<string, RecoveryDay>, date: string, ctx: RecoveryContext, r: RecoveryRules) {
  if (hrvBand(byDate, date, ctx)) {
    let run = 0;
    for (let i = 30; i >= 0; i--) {
      const d = addDays(date, -i);
      const b = hrvBand(byDate, d, ctx);
      const row = byDate.get(d);
      // Mornings away or after alcohol keep the flag as it was; any other morning sets it.
      if (!row || !eligible(d, ctx, row) || !b) continue;
      run = b.status === 'low' ? run + 1 : 0;
    }
    return { on: run > 0, run, band: true };
  }
  const T = r.reduceHrvBelow;
  if (T === null) return { on: false, run: 0, band: false };
  let on = false, run = 0;
  for (let i = 30; i >= 0; i--) {
    const d = addDays(date, -i);
    const row = byDate.get(d);
    if (row?.hrv_ms && row.resting_hr && eligible(d, ctx, row)) {
      const b = baseline(byDate, d, ctx, r);
      const hrvOk = !hrvArtifact(row, b);
      const m = prevRhrMean(byDate, d, ctx);
      if (hrvOk && m !== null) {
        if (!on) {
          const p = addDays(d, -1), prev = byDate.get(p);
          const prevLow = !!prev?.hrv_ms && eligible(p, ctx, prev) && prev.hrv_ms < T;
          if (prevLow && row.hrv_ms < T && row.resting_hr > m + r.reduceRestingHrAboveMean) on = true;
        } else if (row.hrv_ms >= T && Math.abs(row.resting_hr - m) <= r.reduceClearRestingHrWithin) {
          on = false;
        }
      }
    }
    run = on ? run + 1 : 0;
  }
  return { on, run, band: false };
}

export interface DayVerdict {
  verdict: Verdict; reasons: string[]; score: number | null;
  parts: Parts;
  /** Points each part moved the score up or down from its centre. */
  points: Parts;
  /** Signs that often come a day or two before a cold: each one in words (empty when none). */
  illness: string[];
  hrvIgnored: boolean; baselineN: number; eligible: boolean; hrv7: number | null;
  /** Your own call (idea 76): 'up' when feeling good lifted a reduce day to normal, 'down' when feeling low made it lighter. */
  feelOverride?: 'up' | 'down';
  /** Your normal: typical HRV (geometric mean) and resting HR of the baseline mornings. */
  normal: { hrv: number | null; restingHr: number | null };
  /** No sleep, HRV or sleeping heart rate for the night (Watch off or not synced): no score, go by feel. */
  noNight?: boolean;
  /** This week's HRV against your normal range (null until 14 mornings). */
  band: HrvBand | null;
}

/** HRV outside this range is another app's unit, not a real reading (15 Dec: values in the thousands). */
export const HRV_MS_RANGE = [5, 250] as const;
const cleanHrv = (d: RecoveryDay): RecoveryDay =>
  d.hrv_ms !== null && (d.hrv_ms < HRV_MS_RANGE[0] || d.hrv_ms > HRV_MS_RANGE[1]) ? { ...d, hrv_ms: null } : d;

/** Early signs of illness against your own normal (Mishra 2020, Radin 2020: resting HR, breathing rate and
 *  skin temperature rise a day or more before symptoms; blood oxygen drops with chest infections).
 *  Two or more together are worth a warning; three make the day a reduce day. */
export function illnessSigns(day: RecoveryDay, b: Baseline): string[] {
  const out: string[] = [];
  if (day.resting_hr && b.rhr && day.resting_hr >= b.rhr.m + Math.max(5, 2 * b.rhr.s)) out.push(`resting HR ${Math.round(day.resting_hr)} (normal ${Math.round(b.rhr.m)})`);
  if (day.hrv_ms && b.lnHrv && (Math.log(day.hrv_ms) - b.lnHrv.m) / b.lnHrv.s <= -1.5) out.push(`HRV ${Math.round(day.hrv_ms)} ms (normal ${Math.round(Math.exp(b.lnHrv.m))})`);
  if (day.resp_rate && b.resp && day.resp_rate >= b.resp.m + Math.max(1, 2 * b.resp.s)) out.push(`breathing ${day.resp_rate.toFixed(1)}/min (normal ${b.resp.m.toFixed(1)})`);
  if (day.wrist_temp && b.temp && day.wrist_temp >= b.temp.m + Math.max(0.5, 2 * b.temp.s)) out.push(`wrist temperature +${(day.wrist_temp - b.temp.m).toFixed(1)} °C`);
  if (day.spo2 && ((b.spo2 && day.spo2 <= b.spo2.m - Math.max(2, 2 * b.spo2.s)) || day.spo2 < 93)) out.push(`blood oxygen ${Math.round(day.spo2)}%`);
  return out;
}

/** A morning with only the Watch's daytime resting HR (no sleep, no HRV, no night of heart rate). That number runs
 *  about 10 bpm above a sleeping one, so it can't be scored or held against the resting HR limit (24 Dec). */
export const noNightData = (d: RecoveryDay): boolean => !d.sleep_h && !d.hrv_ms && !!d.resting_hr && (d.rhr_samples ?? 0) < FULL_NIGHT_READINGS;

/**
 * What was worked out for a list of mornings: the same days are asked for again and again (each of 30 mornings looks at the
 * 30 before it, each score at 60 more), so it is kept as long as the list, trips, party days and rules are the same ones.
 */
interface Kept { n: number; byDate: Map<string, RecoveryDay>; trips: unknown; party: unknown; rules: unknown; verdicts: Map<string, DayVerdict> }
const keptFor = new WeakMap<RecoveryDay[], Kept>();
function keptOf(days: RecoveryDay[], ctx: RecoveryContext, r: RecoveryRules): Kept {
  const c = keptFor.get(days);
  const sameDays = !!c && c.n === days.length;
  if (sameDays && c.trips === ctx.trips && c.party === ctx.partyDates && c.rules === r) return c;
  const next: Kept = { n: days.length, byDate: sameDays ? c.byDate : new Map(days.map((d) => [d.date, cleanHrv(d)])), trips: ctx.trips, party: ctx.partyDates, rules: r, verdicts: new Map() };
  keptFor.set(days, next);
  return next;
}

export function verdictFor(days: RecoveryDay[], date: string, ctx: RecoveryContext, r: RecoveryRules): DayVerdict {
  const k = keptOf(days, ctx, r);
  let v = k.verdicts.get(date);
  if (!v) { v = workOutVerdict(k.byDate, date, ctx, r); k.verdicts.set(date, v); }
  return { ...v, reasons: [...v.reasons] };
}

function workOutVerdict(byDate: Map<string, RecoveryDay>, date: string, ctx: RecoveryContext, r: RecoveryRules): DayVerdict {
  const row = byDate.get(date) ?? null;
  const b = baseline(byDate, date, ctx, r);
  const el = eligible(date, ctx, row);
  const h7 = [...Array(7).keys()].map((i) => byDate.get(addDays(date, -i))?.hrv_ms).filter((x): x is number => !!x);
  const band = hrvBand(byDate, date, ctx);
  const base = { baselineN: b.n, eligible: el, hrv7: h7.length ? mean(h7) : null, band,
    normal: { hrv: b.lnHrv ? Math.exp(b.lnHrv.m) : null, restingHr: b.rhr ? b.rhr.m : null } };
  if (!row || (!row.hrv_ms && !row.resting_hr && !row.sleep_h && !row.illness)) {
    return { verdict: 'unknown', reasons: ['No sleep or heart data for this morning yet. Sync Health or wait for the 9:00 run.'], score: null, parts: {}, points: {}, illness: [], hrvIgnored: false, ...base };
  }
  const noNight = noNightData(row);
  const sc = noNight ? { value: null, parts: {} as Parts, points: {} as Parts } : score(row, b, r, sriOf(byDate, date));
  const ignored = hrvArtifact(row, b);
  const flag = reduceFlag(byDate, date, ctx, r);
  const reasons: string[] = [];
  if (!el) reasons.push(hadAlcohol(date, ctx, row) ? 'Alcohol last night: kept, but not used for the flags.' : 'Away from home: kept, but not used for the flags.');
  if (ignored) reasons.push('HRV ignored: it jumped while resting HR did not (sensor artifact).');
  if (b.n < MIN_BASELINE) reasons.push(`Baseline still building (${b.n} of ${MIN_BASELINE}+ clean mornings).`);
  else if (row.resting_hr && !b.rhr) reasons.push('Resting HR is not in the score yet: it now comes from the whole night, and needs 7 such mornings to compare with.');
  const ill = el && !row.illness && !noNight ? illnessSigns(row, b) : [];

  let v: Verdict = 'train';
  if (row.illness === 'fever_aches_chest') { v = 'rest'; reasons.unshift('Fever, aches or chest symptoms.'); }
  else if (r.restSleepBelowH != null && row.sleep_h !== null && row.sleep_h < r.restSleepBelowH) {
    v = 'rest'; reasons.unshift(`Slept ${row.sleep_h.toFixed(1)} h (under ${r.restSleepBelowH}): rest today.`);
  }
  else if (el && r.restRestingHrAbove !== null && row.resting_hr && row.resting_hr > r.restRestingHrAbove && sc.value !== null && sc.value < r.restScoreBelow) {
    v = 'rest'; reasons.unshift(`Resting HR ${row.resting_hr} (above ${r.restRestingHrAbove}) and score ${sc.value} (under ${r.restScoreBelow}).`);
  } else if (noNight) {
    if (row.illness === 'cold_above_neck') { v = 'train_excluded'; reasons.unshift('Cold above the neck: train if you feel fine; today does not count against your progress.'); }
    reasons.unshift('No sleep or HRV from last night, so there is no score. Go by how you feel.');
  } else if (flag.band && flag.on) {
    // Range rule: lighter while the weekly HRV is under your range; rest once it has been for a few mornings and
    // resting HR is up too (both pointing the same way).
    const m = prevRhrMean(byDate, date, ctx);
    const rhrUp = !!row.resting_hr && m !== null && row.resting_hr > m + r.reduceRestingHrAboveMean;
    const txt = `7-day HRV ${Math.round(band!.avg7)} ms is under your normal range (${Math.round(band!.lo)}-${Math.round(band!.hi)})`;
    if (flag.run >= r.restAfterReduceMornings && rhrUp) { v = 'rest'; reasons.unshift(`${txt} for ${flag.run} mornings and resting HR is up: rest today.`); }
    else { v = 'reduce'; reasons.unshift(`${txt}: fewer sets until it is back in range.`); }
  } else if (flag.on && flag.run >= r.restAfterReduceMornings) {
    v = 'rest'; reasons.unshift(`Reduce flag on for ${flag.run} mornings in a row.`);
  } else if (flag.on) {
    v = 'reduce'; reasons.unshift(`HRV under ${r.reduceHrvBelow} two mornings in a row with resting HR up: reduce or rest until HRV is back and resting HR settles.`);
  } else if (ill.length >= 3) {
    v = 'reduce'; reasons.unshift(`Possible illness starting: ${ill.join(', ')}. Go easy today and sleep early.`);
  } else if ((row.sleep_h !== null && row.sleep_h < r.shortSleepH) || row.illness === 'cold_above_neck') {
    v = 'train_excluded';
    reasons.unshift(row.illness === 'cold_above_neck' ? 'Cold above the neck: train if you feel fine; today does not count against your progress.'
      : `Slept ${row.sleep_h!.toFixed(1)} h (under ${r.shortSleepH}): train; today won't count against your progress.`);
  }
  // How you feel (idea 76, Gentler Streak's self-assessment): your answer wins over the numbers for the day,
  // except for rest rules and illness signs. The strength model later shows which predicted your lifts better.
  let feelOverride: DayVerdict['feelOverride'];
  const feel = row.feel ?? null;
  if (feel !== null && feel >= 4 && v === 'reduce' && ill.length < 3) {
    v = 'train'; feelOverride = 'up';
    reasons.unshift(`You feel ${FEEL_WORD[feel].toLowerCase()}, so train normally: your call. The numbers said: ${reasons[0] ?? 'go lighter'}`);
    reasons.splice(1, 1);
  } else if (feel !== null && feel <= 2 && (v === 'train' || v === 'train_excluded')) {
    v = 'reduce'; feelOverride = 'down';
    reasons.unshift(`You feel ${FEEL_WORD[feel].toLowerCase()}: fewer sets today.`);
  }
  // A low score with no rule against training (16 Dec): say so, so the headline and the number agree.
  if (v === 'train' && !feelOverride && sc.value !== null && sc.value < r.restScoreBelow) {
    reasons.unshift(`${lowScoreWhy(row, b, sc.parts, sc.points)}: train, but go easy.`);
  }
  if (ill.length === 2 && v !== 'rest') reasons.unshift(`Watch for illness: ${ill.join(' and ')}.`);
  return { verdict: v, reasons, score: sc.value, parts: sc.parts, points: sc.points, illness: ill, hrvIgnored: ignored, ...(feelOverride ? { feelOverride } : {}), ...(noNight ? { noNight } : {}), ...base };
}

/** How you feel, 1-5 (idea 76). */
export const FEEL_WORD: Record<number, string> = { 1: 'Off', 2: 'Low', 3: 'Okay', 4: 'Good', 5: 'Great' };

/**
 * When to ask how you feel (idea 76): only when the numbers look off: a lighter or rest day, a low score,
 * a short night or two illness signs. Gentler Streak 6.0 asks the same way ("only when vitals or sleep are off").
 */
export function askFeel(v: DayVerdict, sleepH: number | null, r: RecoveryRules): boolean {
  if (v.verdict === 'unknown') return false;
  if (v.noNight) return true;
  return v.verdict === 'reduce' || v.verdict === 'rest' || !!v.feelOverride || (v.score !== null && v.score < r.restScoreBelow)
    || (sleepH !== null && sleepH < r.shortSleepH) || v.illness.length >= 2;
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  train: 'Train', train_excluded: 'Train (won\'t count against progress)', reduce: 'Reduce', rest: 'Rest', unknown: 'No data yet',
};

/** How the morning changes today's session: fewer sets on a reduce or rest day, weights unchanged.
 *  Stopping 2 reps short is decided by the first set (the readiness gate), not by recovery (15 Dec). */
export type SessionMode = 'normal' | 'stop_short' | 'reduced';
export interface SessionAdjust { mode: SessionMode; rest: boolean; reason: string | null; exclude: string | null }

export function sessionAdjust(v: DayVerdict, sleepH: number | null, r: RecoveryRules, daysOff: number | null = null, breakDays: number | null = null): SessionAdjust {
  if (v.verdict === 'rest') return { mode: 'reduced', rest: true, reason: 'Recovery says rest today. If you train anyway, keep it short.', exclude: 'Recovery: rest day' };
  if (v.verdict === 'reduce') return { mode: 'reduced', rest: false, reason: 'Recovery is down (HRV under your normal), so fewer sets today.', exclude: 'Recovery: reduce' };
  // Back after a break (Bosquet 2013: strength holds for about 3 weeks): same weights, fewer sets for the first session.
  if (breakDays !== null && daysOff !== null && daysOff >= breakDays) {
    return { mode: 'reduced', rest: false, reason: `First session after ${daysOff} days off: same weights, fewer sets to limit soreness.`, exclude: 'Break: reduced sets' };
  }
  if (sleepH !== null && sleepH < r.shortSleepH) return { mode: 'normal', rest: false, reason: null, exclude: 'Recovery: short sleep' };
  if (v.verdict === 'train_excluded') return { mode: 'normal', rest: false, reason: null, exclude: 'Recovery: cold' };
  return { mode: 'normal', rest: false, reason: null, exclude: null };
}

/** Deload week (started from the tip): fewer sets at the same weights until `until`, left out of progress. */
export const DELOAD_REASON = 'Deload week';
export function deloadAdjust(today: string, until: string | null | undefined): SessionAdjust | null {
  if (!until || today > until) return null;
  return { mode: 'reduced', rest: false, reason: `Deload week until ${until.slice(8)}/${until.slice(5, 7)}: same weights, fewer sets. These sessions don't count against your progress.`, exclude: DELOAD_REASON };
}

/** Sessions that stopped 2 short on purpose are not a base for next time's reps. */
export const STOP_SHORT_PREFIX = 'Recovery: 2 short';
export const GATE_SHORT_REASON = '2 short (first set)';
export const isStopShort = (reason: string | null | undefined) => !!reason && (reason.startsWith(STOP_SHORT_PREFIX) || reason.startsWith('2 short'));

/** A night that looks off: sleeping heart rate or HRV 1.5 SD or more on the wrong side of your normal. Only then is
 *  "did you drink?" asked outright (idea 151); on other mornings "Nothing special" answers it. */
export const nightOff = (v: DayVerdict): boolean => !v.noNight && ((v.parts.restingHr ?? 0) <= -1.5 || (v.parts.hrv ?? 0) <= -1.5);
