// Weigh-in noise flags, 7-day clean average and trend. Pure functions: no database, no dates from the clock.
import { addDays } from '../lib/dates';

export interface WeighInRow { id: string; date: string; measured_at: string; weight_kg: number; not_fasted: boolean; source: string }
export interface Trip { start_date: string; end_date: string }
export type Flag = 'before_start' | 'post_trip' | 'not_fasted' | 'repeat' | 'off_trend';
/** expected: what your other weigh-ins around that day point to (null with fewer than 2 of them). */
export interface FlaggedWeighIn extends WeighInRow { flags: Flag[]; expected: number | null }

export interface BodyRules {
  /** A weigh-in further than this from your own trend around that day is left out. */
  noiseTrendDeltaKg: number;
  /** Days before and after a weigh-in that its trend is read from. */
  noiseTrendWindowDays: number;
  postTripNoisyWeighIns: number;
  avgWindowDays: number;
  minCleanForConfidence: number;
  startDate: string | null;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Monday of the week that holds `date` (yyyy-mm-dd). */
export function mondayOf(date: string): string {
  const dow = new Date(date + 'T12:00:00Z').getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

const dayNo = (d: string) => Date.parse(d + 'T12:00:00Z') / 86400000;

/** What the other weigh-ins say you weighed on `date`: a line through them that single odd readings can't pull
 *  (median of all pairwise slopes, Theil-Sen), or their median with fewer than 4. */
function expectedOn(date: string, others: WeighInRow[]): number | null {
  if (others.length < 2) return null;
  const x0 = dayNo(date);
  const pts = others.map((w) => ({ x: dayNo(w.date) - x0, y: w.weight_kg }));
  if (pts.length < 4) return median(pts.map((p) => p.y));
  const slopes: number[] = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (pts[i].x !== pts[j].x) slopes.push((pts[j].y - pts[i].y) / (pts[j].x - pts[i].x));
  const m = median(slopes) ?? 0;
  return median(pts.map((p) => p.y - m * p.x));
}

/**
 * Flags every weigh-in. Flagged ones are kept and shown, but left out of the average and trend.
 * One reading per morning counts (the first fasted one). Odd readings are judged against your own trend, not the
 * week's median (24 Dec): in a week when weight really moves, the median threw out the readings that showed it.
 */
export function flagWeighIns(rows: WeighInRow[], trips: Trip[], r: BodyRules): FlaggedWeighIn[] {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.measured_at.localeCompare(b.measured_at));
  const first = new Map<string, WeighInRow>();
  for (const w of sorted) { const f = first.get(w.date); if (!f || (f.not_fasted && !w.not_fasted)) first.set(w.date, w); }
  // The first N mornings with a weigh-in after each trip's last day.
  const postTrip = new Set<string>();
  const days = [...first.keys()].sort();
  for (const t of trips) days.filter((d) => d > t.end_date).slice(0, r.postTripNoisyWeighIns).forEach((d) => postTrip.add(d));
  const usable = [...first.values()].filter((w) => !postTrip.has(w.date) && !w.not_fasted && !(r.startDate && w.date < r.startDate));
  return sorted.map((w) => {
    const near = usable.filter((x) => x.date !== w.date && Math.abs(dayNo(x.date) - dayNo(w.date)) <= r.noiseTrendWindowDays);
    const expected = expectedOn(w.date, near);
    const flags: Flag[] = [];
    if (r.startDate && w.date < r.startDate) flags.push('before_start');
    if (postTrip.has(w.date)) flags.push('post_trip');
    if (w.not_fasted) flags.push('not_fasted');
    if (first.get(w.date) !== w) flags.push('repeat');
    if (expected !== null && Math.abs(w.weight_kg - expected) > r.noiseTrendDeltaKg) flags.push('off_trend');
    return { ...w, flags, expected };
  });
}

export const clean = (w: FlaggedWeighIn) => w.flags.length === 0;

/** Mean of the clean weigh-ins in the window ending on `today`. */
export function cleanAverage(ws: FlaggedWeighIn[], today: string, r: BodyRules) {
  const from = addDays(today, -(r.avgWindowDays - 1));
  const xs = ws.filter((w) => clean(w) && w.date >= from && w.date <= today).map((w) => w.weight_kg);
  return {
    avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null,
    n: xs.length,
    lowConfidence: xs.length < r.minCleanForConfidence,
  };
}

// Two-sided 97.5% t quantiles for small samples (df 1-30); 1.96 beyond.
const T975 = [12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.20, 2.18, 2.16, 2.14, 2.13,
  2.12, 2.11, 2.10, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05, 2.05, 2.04];

/** Slope of a straight line through the clean weigh-ins of the last `days` days, in kg per week, with a 95% interval. */
export function trend(ws: FlaggedWeighIn[], today: string, days = 14) {
  const from = addDays(today, -(days - 1));
  const pts = ws.filter((w) => clean(w) && w.date >= from && w.date <= today)
    .map((w) => ({ x: (Date.parse(w.date + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86400000, y: w.weight_kg }));
  const n = pts.length;
  if (n < 3) return null;
  const mx = pts.reduce((a, p) => a + p.x, 0) / n;
  const my = pts.reduce((a, p) => a + p.y, 0) / n;
  const sxx = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const b = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / sxx;
  const resid = pts.reduce((a, p) => a + (p.y - (my + b * (p.x - mx))) ** 2, 0);
  const se = Math.sqrt(resid / (n - 2) / sxx);
  const t = T975[n - 3] ?? 1.96;
  return { perWeek: b * 7, low: (b - t * se) * 7, high: (b + t * se) * 7, n };
}
