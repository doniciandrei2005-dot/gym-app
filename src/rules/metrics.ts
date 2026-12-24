// Numbers for Progress: how a metric reads over a range, weekly sums, and how two metrics move together.
// Pure functions: no database, no clock.
import { linFit, trendText, type Fit } from './trendline';
import { sessionE1rm, weekStart, type StatSession } from './stats';
import type { Exercise } from './types';
import { addDays } from '../lib/dates';

export interface P { date: string; y: number }
export type Topic = 'Training' | 'Body' | 'Food' | 'Recovery' | 'Cardio';
export interface Metric {
  key: string; topic: Topic; /** Heading inside the topic. */ section: string; label: string; unit: string; pts: P[]; fmt: (v: number) => string;
  /** Weekly sums (the week in progress is left out of the change and trend). */ bars?: boolean;
  /** Which way is better: 1 up, -1 down, 0 neither. */ good: 1 | -1 | 0; hint: string;
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Rolling mean over the `n` days up to each date that has a value (needs `min` values in the window). */
export function rolling(daily: P[], n = 7, min = 3): P[] {
  const s = [...daily].sort((a, b) => a.date.localeCompare(b.date));
  const out: P[] = [];
  let i = 0;
  for (let j = 0; j < s.length; j++) {
    const from = addDays(s[j].date, -n);
    while (s[i].date <= from) i++;
    if (j - i + 1 >= min) out.push({ date: s[j].date, y: avg(s.slice(i, j + 1).map((q) => q.y)) });
  }
  return out;
}

/** The Mondays of the last `n` weeks up to today, starting at the first week with data. */
export function weeksBack(today: string, n: number, first: string | null): string[] {
  const now = weekStart(today);
  const all = [...Array(n).keys()].map((i) => addDays(now, -7 * (n - 1 - i)));
  return first ? all.filter((w) => addDays(w, 6) >= first) : [];
}

/** Kilograms moved in one set: both hands or both sides counted, body weight added where it is lifted. */
export function setKg(ex: Pick<Exercise, 'loading'>, s: { weight: number; reps: number; bodyweight?: number | null }): number {
  const bw = s.bodyweight ?? 0;
  const kg = ex.loading === 'plates_per_side' || ex.loading === 'dumbbell' ? s.weight * 2
    : ex.loading === 'bodyweight_plus_load' ? bw + s.weight : ex.loading === 'bodyweight' ? bw : ex.loading === 'assisted' ? Math.max(0, bw - s.weight) : s.weight;
  return kg * s.reps;
}

/** Dates on which a lift's estimated 1-rep max beat every session before it (the first session is not a best). */
export function bestDates(ex: Exercise, sessions: StatSession[], maxReps: number, bw: number | null): string[] {
  let top: number | null = null;
  const out: string[] = [];
  for (const q of [...sessions].sort((a, b) => a.date.localeCompare(b.date))) {
    const e = sessionE1rm(ex, q.sets, maxReps, bw);
    if (e <= 0) continue;
    if (top !== null && e > top + 1e-9) out.push(q.date);
    if (top === null || e > top) top = e;
  }
  return out;
}

export interface Reading {
  now: P; /** Change over `days`, null without a value that old. */ change: number | null; since: string | null;
  fit: Fit | null; trend: string | null; tone: 'good' | 'bad' | '';
  recent: P[]; high: P; low: P; mean: number;
  /** Change ÷ the metric's own spread over the range: how big it is for this number. */ size: number;
}

/** How a metric reads over the last `days`: where it is, what changed, its trend and its range. */
export function readMetric(m: Metric, today: string, days: number): Reading {
  const full = m.bars ? m.pts.filter((p) => p.date <= addDays(today, -7)) : m.pts;
  const base = full.length ? full : m.pts;
  const now = base[base.length - 1];
  const from = addDays(today, -days);
  const inRange = base.filter((p) => p.date >= from);
  const recent = inRange.length >= 2 ? inRange : base.slice(-8);
  const old = [...base].reverse().find((p) => p.date <= addDays(now.date, -days) && p.date >= addDays(now.date, -days - Math.max(21, days / 2)))
    ?? (inRange.length >= 3 && Date.parse(now.date) - Date.parse(inRange[0].date) >= days * 0.6 * 864e5 ? inRange[0] : null);
  const change = old ? now.y - old.y : null;
  const fit = linFit(recent);
  const ys = recent.map((p) => p.y), mean = avg(ys), sd = Math.sqrt(avg(ys.map((y) => (y - mean) ** 2)));
  const med = [...ys].sort((a, b) => a - b)[ys.length >> 1];
  const trend = trendText(fit, m.unit === 'steps' || m.unit === 'kcal' || m.unit.startsWith('of ') ? '' : m.unit, m.fmt, (Math.abs(med) || 1) * 0.02);
  const dir = fit && trend && trend !== 'flat' && trend !== 'no clear trend' ? Math.sign(fit.perWeek) : 0;
  return {
    now, change, since: old?.date ?? null, fit, trend, tone: !dir || !m.good ? '' : dir === m.good ? 'good' : 'bad', recent,
    high: recent.reduce((a, p) => (p.y > a.y ? p : a)), low: recent.reduce((a, p) => (p.y < a.y ? p : a)), mean,
    size: change !== null && sd > 0 ? Math.abs(change) / sd : 0,
  };
}

/** The biggest moves of the range: change against the number's own spread, only where the trend is clear. */
export function movers(ms: Metric[], today: string, days = 28, max = 5): { m: Metric; r: Reading }[] {
  return ms.map((m) => ({ m, r: readMetric(m, today, days) }))
    .filter(({ m, r }) => r.change !== null && r.fit && r.trend !== 'flat' && r.trend !== 'no clear trend' && Math.sign(r.change) === Math.sign(r.fit.perWeek)
      && m.fmt(Math.abs(r.change)) !== m.fmt(0) && r.now.date >= addDays(today, -21))
    .sort((a, b) => b.r.size * Math.sqrt(b.r.fit!.r2) - a.r.size * Math.sqrt(a.r.fit!.r2)).slice(0, max);
}

/** Mean of each Monday-to-Sunday week. */
export function weekly(pts: P[]): Map<string, number> {
  const by = new Map<string, number[]>();
  for (const p of pts) { const w = weekStart(p.date); (by.get(w) ?? by.set(w, []).get(w)!).push(p.y); }
  return new Map([...by].map(([w, v]) => [w, avg(v)]));
}

export interface Pair { week: string; a: number; b: number }
export const PAIR_MIN = 6;
/**
 * Two metrics week by week (full weeks both have) and how closely they move together: Pearson's r, called a link
 * only when it is larger than chance usually gives with this many weeks (about 2 ÷ √n).
 */
export function compare(a: P[], b: P[], today: string, weeks = 26): { rows: Pair[]; r: number | null; text: 'together' | 'opposite' | 'none' | 'few' } {
  const x = weekly(a), y = weekly(b), now = weekStart(today), from = addDays(now, -7 * weeks);
  const rows = [...x.keys()].filter((w) => w < now && w >= from && y.has(w)).sort().map((week) => ({ week, a: x.get(week)!, b: y.get(week)! }));
  if (rows.length < PAIR_MIN) return { rows, r: null, text: 'few' };
  const ma = avg(rows.map((q) => q.a)), mb = avg(rows.map((q) => q.b));
  const saa = rows.reduce((n, q) => n + (q.a - ma) ** 2, 0), sbb = rows.reduce((n, q) => n + (q.b - mb) ** 2, 0);
  if (!saa || !sbb) return { rows, r: null, text: 'none' };
  const r = rows.reduce((n, q) => n + (q.a - ma) * (q.b - mb), 0) / Math.sqrt(saa * sbb);
  const clear = Math.abs(r) >= 2 / Math.sqrt(rows.length) && Math.abs(r) >= 0.4;
  return { rows, r: Math.round(r * 100) / 100, text: !clear ? 'none' : r > 0 ? 'together' : 'opposite' };
}
