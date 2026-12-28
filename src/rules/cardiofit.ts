// Cardio from heart rate (24 Dec): your max and zones, intervals read from the Watch, watts per heartbeat,
// the monthly bike check and the weekly cardio score. Pure functions; times are ms, watts are W.
import { addDays } from '../lib/dates';
import { banister } from './strain';
import type { CardioLite } from './cardio';

export interface Hr { t: number; v: number }
const r1 = (x: number) => Math.round(x * 10) / 10;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Average max heart rate for an age: 211 − 0.64 × age (Nes 2013, HUNT Fitness Study, 3,320 adults). People differ a lot. */
export const hrMaxForAge = (age: number) => Math.round(211 - 0.64 * age);

/** Your max: the number you set, else the higher of the age formula and the 2nd highest peak seen (the top one may be a glitch). */
export function ownHrMax(peaks: (number | null | undefined)[], age: number | null, set: number | null | undefined): number | null {
  if (set) return set;
  const seen = peaks.filter((v): v is number => !!v && v < 230).sort((a, b) => b - a)[1] ?? 0;
  const byAge = age !== null ? hrMaxForAge(age) : 0;
  return Math.max(seen, byAge) || null;
}

/** Share of the range between resting and max heart rate (heart-rate reserve), 0-1. */
export const share = (hr: number, max: number, rest: number) => Math.min(1, Math.max(0, (hr - rest) / (max - rest)));

export type Effort3 = 'easy' | 'moderate' | 'hard';
/** ACSM ranges of heart-rate reserve: under 40% easy, 40-59% moderate, 60% and up hard. */
export const effortOf = (hr: number, max: number, rest: number): Effort3 => {
  const s = share(hr, max, rest);
  return s >= 0.6 ? 'hard' : s >= 0.4 ? 'moderate' : 'easy';
};
/** The heart rates where moderate and hard start. */
export const zoneEdges = (max: number, rest: number) => ({ moderate: Math.round(rest + 0.4 * (max - rest)), hard: Math.round(rest + 0.6 * (max - rest)) });

/** Minutes in each zone. Each reading stands for the time to the next one (at most 2 min, they come about once a minute). */
export function zoneMinutes(hr: Hr[], max: number, rest: number): Record<Effort3, number> | null {
  if (hr.length < 5) return null;
  const xs = [...hr].sort((a, b) => a.t - b.t);
  const out = { easy: 0, moderate: 0, hard: 0 };
  xs.forEach((x, i) => { out[effortOf(x.v, max, rest)] += Math.min(2, i + 1 < xs.length ? (xs[i + 1].t - x.t) / 60000 : 1); });
  return { easy: r1(out.easy), moderate: r1(out.moderate), hard: r1(out.hard) };
}

export interface Window { from: number; to: number }
export interface IntervalHr extends Window { peak: number; /** Fall in the first easy minute, bpm. */ drop: number | null }

/** Heart rate at a moment, straight line between the readings around it; null in a gap over 2 min. */
function hrAt(xs: Hr[], t: number): number | null {
  const b = xs.findIndex((x) => x.t >= t);
  if (b < 0) return null;
  if (xs[b].t === t || b === 0) return xs[b].t - t <= 30000 ? xs[b].v : null;
  const p = xs[b - 1], q = xs[b];
  return q.t - p.t > 120000 ? null : p.v + ((q.v - p.v) * (t - p.t)) / (q.t - p.t);
}

/** Peak and first-minute drop for known interval times. Heart rate lags, so the peak may come up to 30 s after the end. */
export function readIntervals(hr: Hr[], windows: Window[]): IntervalHr[] {
  const xs = [...hr].sort((a, b) => a.t - b.t);
  return windows.flatMap((w) => {
    const vs = xs.filter((x) => x.t >= w.from && x.t <= w.to + 30000).map((x) => x.v);
    if (!vs.length) return [];
    const a = hrAt(xs, w.to), b = hrAt(xs, w.to + 60000);
    return [{ ...w, peak: Math.round(Math.max(...vs)), drop: a !== null && b !== null ? Math.round(a - b) : null }];
  });
}

/**
 * Finds the intervals in a ride without a timer: slides the known pattern (n × hard with easy between) along the
 * readings in 15 s steps and keeps the place where hard minutes are highest above the easy ones. The first minute of
 * every block is skipped because heart rate lags. Null when no place stands out (under 12 bpm, or any interval
 * not above the easy block next to it).
 */
export function findIntervals(hr: Hr[], n: number, hardMin: number, easyMin: number): Window[] | null {
  const xs = [...hr].sort((a, b) => a.t - b.t);
  if (xs.length < 10 || n < 2) return null;
  const H = hardMin * 60000, E = easyMin * 60000, len = n * H + (n - 1) * E;
  const avg = (a: number, b: number) => mean(xs.filter((x) => x.t > a && x.t <= b).map((x) => x.v));
  let best: { gain: number; at: number } | null = null;
  for (let at = xs[0].t; at + len <= xs[xs.length - 1].t + 30000; at += 15000) {
    const hard: number[] = [], easy: number[] = [];
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      const s = at + i * (H + E);
      const h = avg(s + 60000, s + H);
      const e = i < n - 1 ? avg(s + H + 60000, s + H + E) : null;
      if (h === null || (i < n - 1 && e === null)) { ok = false; break; }
      if (e !== null && h <= e) ok = false;
      hard.push(h); if (e !== null) easy.push(e);
    }
    if (!ok) continue;
    const gain = mean(hard)! - mean(easy)!;
    if (gain >= 12 && (!best || gain > best.gain)) best = { gain, at };
  }
  return best && [...Array(n).keys()].map((i) => ({ from: best!.at + i * (H + E), to: best!.at + i * (H + E) + H }));
}

export interface Efficiency { date: string; wpb: number; /** Last peak minus the first, bpm. */ climb: number }
/**
 * Hard watts for each beat above resting, per 4x4 with a peak on every interval. Up over months = fitter. Dividing by
 * the whole heart rate (before 0.64) rose with harder riding alone, because the resting part does not grow with work.
 */
export function wattsPerBeat(cardio: CardioLite[], rest: number): Efficiency[] {
  return cardio.filter((c) => c.kind === '4x4' && c.hard_watts && c.intervals.length >= 3 && c.intervals.every((i) => i.peak_hr))
    .map((c) => {
      const p = c.intervals.map((i) => i.peak_hr!);
      return { date: c.date, wpb: Math.round((c.hard_watts! / Math.max(20, mean(p)! - rest)) * 1000) / 1000, climb: p[p.length - 1] - p[0] };
    }).sort((a, b) => a.date.localeCompare(b.date));
}

/** What the trend says: from 4 sessions, the last two against the first two of the latest 8. Heart rate at the same
 *  work varies by about 3% from day to day (Buchheit 2014), which is about 5% of the beats above resting, so smaller
 *  changes read as no clear change. */
export function efficiencyTrend(xs: Efficiency[]): { pct: number; dir: 'up' | 'down' | 'flat' } | { need: number } {
  if (xs.length < 4) return { need: 4 - xs.length };
  const y = xs.slice(-8).map((x) => x.wpb);
  const a = mean(y.slice(0, 2))!, b = mean(y.slice(-2))!;
  const pct = r1((b / a - 1) * 100);
  return { pct, dir: pct >= 5 ? 'up' : pct <= -5 ? 'down' : 'flat' };
}

// ---------------------------------------------------------------- monthly bike check
export const CHECK_MIN = 6;
export const CHECK_EVERY_DAYS = 28;

/** Oxygen cost of cycling, ml/kg/min (de Souza e Silva & Araújo 2015: men, women). */
export const bikeVo2 = (watts: number, kg: number, sex: 'male' | 'female') => (sex === 'female' ? 9.82 : 10.791) * (watts / kg) + 7;

/**
 * VO2max from 6 steady minutes: oxygen cost above rest ÷ share of the heart-rate range used (VO2-reserve method,
 * Swain 2004, off by about 3.4-4.0 ml/kg/min). Null when the share is under 50% or over 85%, where it says little.
 */
export function checkVo2max(watts: number, hr: number, kg: number, max: number, rest: number, sex: 'male' | 'female'): number | null {
  const s = share(hr, max, rest);
  if (s < 0.5 || s > 0.85 || kg <= 0) return null;
  return r1((bikeVo2(watts, kg, sex) - 3.5) / s + 3.5);
}

/**
 * VO2max from a 4x4 (idea 111): the same method with the highest peak of the ride. It leans on your max heart rate and
 * on 4 minutes being nearly steady, so the level is rough and only the trend over rides says something.
 */
export function rideVo2max(c: CardioLite, kg: number | null, max: number | null, rest: number, sex: 'male' | 'female'): number | null {
  const ps = c.intervals.map((i) => i.peak_hr).filter((x): x is number => !!x);
  if (c.kind !== '4x4' || !c.hard_watts || ps.length < 3 || !kg || !max) return null;
  const s = share(Math.max(...ps), max, rest);
  return s < 0.6 ? null : r1((bikeVo2(c.hard_watts, kg, sex) - 3.5) / s + 3.5);
}

/** Watts for the check: the same as last time (so checks compare), else the watts expected at 70% of your range from the last 4x4. */
export function checkWatts(cardio: CardioLite[], kg: number | null, max: number | null, rest: number, sex: 'male' | 'female'): number {
  const xs = [...cardio].sort((a, b) => a.date.localeCompare(b.date));
  const prev = xs.filter((c) => c.kind === 'check' && c.hard_watts).pop();
  if (prev) return prev.hard_watts!;
  const e = xs.filter((c) => c.kind === '4x4' && c.hard_watts && c.intervals.some((i) => i.peak_hr)).pop();
  const peak = e?.intervals.map((i) => i.peak_hr).filter((x): x is number => !!x).pop();
  if (!e || !peak || !kg || !max) return 120;
  const top = (bikeVo2(e.hard_watts!, kg, sex) - 3.5) / Math.max(0.5, share(peak, max, rest));
  const w = ((0.7 * top + 3.5 - 7) / (sex === 'female' ? 9.82 : 10.791)) * kg;
  return Math.max(50, Math.round(w / 5) * 5);
}

/** Is a check due? Yes when there is none in the last 28 days. */
export const checkDue = (cardio: { date: string; kind: string }[], today: string) =>
  !cardio.some((c) => c.kind === 'check' && c.date > addDays(today, -CHECK_EVERY_DAYS) && c.date <= today);

// ---------------------------------------------------------------- weekly score
export interface ScoreRow { date: string; kind: string; minutes: number | null; hr_avg: number | null }

/** Heart-rate share assumed when a session has no heart rate at all. */
const GUESS: Record<string, number> = { '4x4': 0.6, short: 0.6, one: 0.5, ten: 0.6, eight: 0.65, sprint: 0.6, easy: 0.3, other: 0.4 };

/** Points of one session: Banister's training impulse from its readings, else from its average heart rate. */
export function sessionPoints(c: ScoreRow, hr: Hr[], max: number, rest: number, sex: 'male' | 'female'): number {
  if (c.kind === 'check') return 0; // part of the ride around it
  const b = hr.length ? banister(hr, hr[0].t, hr[hr.length - 1].t, max, rest, sex) : null;
  if (b !== null) return b;
  const s = c.hr_avg ? share(c.hr_avg, max, rest) : GUESS[c.kind] ?? 0.4;
  const [a, k] = sex === 'female' ? [0.86, 1.67] : [0.64, 1.92];
  return Math.round((c.minutes ?? 0) * s * a * Math.exp(k * s));
}

export interface WeekScore { now: number; /** The usual week up to the same weekday. */ sameDays: number | null; /** A whole usual week. */ usual: number | null; /** Lowest and highest of those weeks. */ range: { lo: number; hi: number } | null }
/** This week's points against the 4 weeks before: up to the same weekday, and whole (null with under 2 weeks of history). */
export function weekScore(rows: { date: string; points: number }[], monday: string, today: string): WeekScore {
  const sum = (from: string, days = 6) => rows.filter((r) => r.date >= from && r.date <= addDays(from, days)).reduce((n, r) => n + r.points, 0);
  const first = rows.reduce<string | null>((m, r) => (!m || r.date < m ? r.date : m), null);
  const weeks = [1, 2, 3, 4].map((i) => addDays(monday, -7 * i)).filter((w) => first !== null && addDays(w, 6) >= first);
  const now = sum(monday);
  if (weeks.length < 2) return { now, sameDays: null, usual: null, range: null };
  const day = Math.min(6, Math.max(0, Math.round((Date.parse(today) - Date.parse(monday)) / 864e5)));
  const full = weeks.map((w) => sum(w));
  return { now, sameDays: Math.round(mean(weeks.map((w) => sum(w, day)))!), usual: Math.round(mean(full)!), range: { lo: Math.min(...full), hi: Math.max(...full) } };
}
