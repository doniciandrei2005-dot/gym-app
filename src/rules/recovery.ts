// Morning recovery score (0-100) and the day's verdict: train, train (excluded), reduce or rest.
// Pure functions over recovery_days rows; see the spec's "Daily recovery verdict".
import { addDays } from '../lib/dates';

export interface RecoveryDay {
  date: string; sleep_h: number | null; hrv_ms: number | null; resting_hr: number | null;
  alcohol: boolean | null; away: boolean | null; illness: string | null; soreness: number | null;
  /** Your own tags for the day or night before (late caffeine, sauna...). */
  tags?: string[] | null;
}
export interface RecoveryRules {
  baselineDays: number;
  weights: { hrv: number; restingHr: number; sleep: number };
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

interface Baseline { n: number; lnHrv: { m: number; s: number } | null; rhr: { m: number; s: number } | null; sleepSd: number }

/** The last N alcohol-free home mornings before `date` (up to 120 days back). */
export function baseline(byDate: Map<string, RecoveryDay>, date: string, ctx: RecoveryContext, r: RecoveryRules): Baseline {
  const days: RecoveryDay[] = [];
  for (let i = 1; i <= 120 && days.length < r.baselineDays; i++) {
    const d = addDays(date, -i);
    const row = byDate.get(d);
    if (row && (row.hrv_ms || row.resting_hr) && eligible(d, ctx, row)) days.push(row);
  }
  const h = days.filter((x) => x.hrv_ms).map((x) => Math.log(x.hrv_ms!));
  const rh = days.filter((x) => x.resting_hr).map((x) => x.resting_hr!);
  const sl = days.filter((x) => x.sleep_h).map((x) => x.sleep_h!);
  return {
    n: days.length,
    lnHrv: h.length >= MIN_BASELINE ? { m: mean(h), s: Math.max(sd(h), 0.05) } : null,
    rhr: rh.length >= MIN_BASELINE ? { m: mean(rh), s: Math.max(sd(rh), 1) } : null,
    sleepSd: sl.length >= MIN_BASELINE ? Math.max(sd(sl), 0.5) : 0.75,
  };
}

/** HRV is ignored when it jumps far from normal but resting HR does not move with it (a sensor artifact). */
export function hrvArtifact(day: RecoveryDay, b: Baseline): boolean {
  if (!day.hrv_ms || !b.lnHrv || !day.resting_hr || !b.rhr) return false;
  const zh = (Math.log(day.hrv_ms) - b.lnHrv.m) / b.lnHrv.s;
  return Math.abs(zh) > 2.5 && Math.abs(day.resting_hr - b.rhr.m) < 2;
}

export function score(day: RecoveryDay, b: Baseline, r: RecoveryRules) {
  const parts: { hrv?: number; restingHr?: number; sleep?: number } = {};
  if (day.hrv_ms && b.lnHrv && !hrvArtifact(day, b)) parts.hrv = clamp((Math.log(day.hrv_ms) - b.lnHrv.m) / b.lnHrv.s, -3, 3);
  if (day.resting_hr && b.rhr) parts.restingHr = clamp(-(day.resting_hr - b.rhr.m) / b.rhr.s, -3, 3);
  if (day.sleep_h) parts.sleep = clamp((day.sleep_h - r.sleepTargetH) / b.sleepSd, -3, 3);
  const w = r.weights;
  let num = 0, den = 0;
  if (parts.hrv !== undefined) { num += w.hrv * parts.hrv; den += w.hrv; }
  if (parts.restingHr !== undefined) { num += w.restingHr * parts.restingHr; den += w.restingHr; }
  if (parts.sleep !== undefined && w.sleep > 0) { num += w.sleep * parts.sleep; den += w.sleep; }
  // Needs HRV or resting HR: sleep alone is not a score.
  if (parts.hrv === undefined && parts.restingHr === undefined) return { value: null, parts };
  return { value: Math.round(clamp((r.scoreCentre ?? 50) + r.scoreScale * (num / den), 0, 100)), parts };
}

/** Mean resting HR of the previous 7 home mornings that have one. */
function prevRhrMean(byDate: Map<string, RecoveryDay>, date: string, ctx: RecoveryContext): number | null {
  const xs: number[] = [];
  for (let i = 1; i <= 30 && xs.length < 7; i++) {
    const d = addDays(date, -i);
    const row = byDate.get(d);
    if (row?.resting_hr && !isAway(d, ctx, row)) xs.push(row.resting_hr);
  }
  return xs.length ? mean(xs) : null;
}

/** Walks the last 30 days to find whether the reduce flag is on for `date`, and for how many mornings in a row. */
export function reduceFlag(byDate: Map<string, RecoveryDay>, date: string, ctx: RecoveryContext, r: RecoveryRules) {
  const T = r.reduceHrvBelow;
  if (T === null) return { on: false, run: 0 };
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
  return { on, run };
}

export interface DayVerdict {
  verdict: Verdict; reasons: string[]; score: number | null;
  parts: { hrv?: number; restingHr?: number; sleep?: number };
  hrvIgnored: boolean; baselineN: number; eligible: boolean; hrv7: number | null;
  /** Your normal: typical HRV (geometric mean) and resting HR of the baseline mornings. */
  normal: { hrv: number | null; restingHr: number | null };
}

/** HRV outside this range is another app's unit, not a real reading (15 Dec: values in the thousands). */
export const HRV_MS_RANGE = [5, 250] as const;
const cleanHrv = (d: RecoveryDay): RecoveryDay =>
  d.hrv_ms !== null && (d.hrv_ms < HRV_MS_RANGE[0] || d.hrv_ms > HRV_MS_RANGE[1]) ? { ...d, hrv_ms: null } : d;

export function verdictFor(days: RecoveryDay[], date: string, ctx: RecoveryContext, r: RecoveryRules): DayVerdict {
  const byDate = new Map(days.map((d) => [d.date, cleanHrv(d)]));
  const row = byDate.get(date) ?? null;
  const b = baseline(byDate, date, ctx, r);
  const el = eligible(date, ctx, row);
  const h7 = [...Array(7).keys()].map((i) => byDate.get(addDays(date, -i))?.hrv_ms).filter((x): x is number => !!x);
  const base = { baselineN: b.n, eligible: el, hrv7: h7.length ? mean(h7) : null,
    normal: { hrv: b.lnHrv ? Math.exp(b.lnHrv.m) : null, restingHr: b.rhr ? b.rhr.m : null } };
  if (!row || (!row.hrv_ms && !row.resting_hr && !row.sleep_h && !row.illness)) {
    return { verdict: 'unknown', reasons: ['No sleep or heart data for this morning yet. Sync Health or wait for the 9:00 run.'], score: null, parts: {}, hrvIgnored: false, ...base };
  }
  const sc = score(row, b, r);
  const ignored = hrvArtifact(row, b);
  const flag = reduceFlag(byDate, date, ctx, r);
  const reasons: string[] = [];
  if (!el) reasons.push(hadAlcohol(date, ctx, row) ? 'Alcohol last night: kept, but not used for the flags.' : 'Away from home: kept, but not used for the flags.');
  if (ignored) reasons.push('HRV ignored: it jumped while resting HR did not (sensor artifact).');
  if (b.n < MIN_BASELINE) reasons.push(`Baseline still building (${b.n} of ${MIN_BASELINE}+ clean mornings).`);

  let v: Verdict = 'train';
  if (row.illness === 'fever_aches_chest') { v = 'rest'; reasons.unshift('Fever, aches or chest symptoms.'); }
  else if (r.restSleepBelowH != null && row.sleep_h !== null && row.sleep_h < r.restSleepBelowH) {
    v = 'rest'; reasons.unshift(`Slept ${row.sleep_h.toFixed(1)} h (under ${r.restSleepBelowH}): rest today.`);
  }
  else if (el && r.restRestingHrAbove !== null && row.resting_hr && row.resting_hr > r.restRestingHrAbove && sc.value !== null && sc.value < r.restScoreBelow) {
    v = 'rest'; reasons.unshift(`Resting HR ${row.resting_hr} (above ${r.restRestingHrAbove}) and score ${sc.value} (under ${r.restScoreBelow}).`);
  } else if (flag.on && flag.run >= r.restAfterReduceMornings) {
    v = 'rest'; reasons.unshift(`Reduce flag on for ${flag.run} mornings in a row.`);
  } else if (flag.on) {
    v = 'reduce'; reasons.unshift(`HRV under ${r.reduceHrvBelow} two mornings in a row with resting HR up: reduce or rest until HRV is back and resting HR settles.`);
  } else if ((row.sleep_h !== null && row.sleep_h < r.shortSleepH) || row.illness === 'cold_above_neck') {
    v = 'train_excluded';
    reasons.unshift(row.illness === 'cold_above_neck' ? 'Cold above the neck: train if you feel fine; today does not count against your progress.'
      : `Slept ${row.sleep_h!.toFixed(1)} h (under ${r.shortSleepH}): train; today won't count against your progress.`);
  }
  return { verdict: v, reasons, score: sc.value, parts: sc.parts, hrvIgnored: ignored, ...base };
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
  if (v.verdict === 'reduce') return { mode: 'reduced', rest: false, reason: 'HRV is down and resting HR is up, so fewer sets today.', exclude: 'Recovery: reduce' };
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
