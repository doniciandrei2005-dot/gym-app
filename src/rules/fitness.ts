// Daily movement and the fitness trend, from Health Auto Export's daily numbers (health_daily, 0028).
// Pure functions: rows in, numbers and words out.
import { addDays } from '../lib/dates';

export interface Daily { date: string; metric: string; value: number }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function series(rows: Daily[], metric: string): Map<string, number> {
  return new Map(rows.filter((r) => r.metric === metric).map((r) => [r.date, r.value]));
}
function avgBetween(s: Map<string, number>, from: string, to: string): { m: number | null; n: number } {
  const xs = [...s].filter(([d]) => d >= from && d <= to).map(([, v]) => v);
  return { m: mean(xs), n: xs.length };
}

export interface MoveItem { key: string; label: string; unit: string; today: number | null; avg30: number | null }
const MOVE: { key: string; label: string; unit: string }[] = [
  { key: 'active_kcal', label: 'Active energy', unit: 'kcal' },
  { key: 'exercise_min', label: 'Exercise', unit: 'min' },
  { key: 'distance_km', label: 'Walk + run', unit: 'km' },
  { key: 'flights', label: 'Flights', unit: '' },
  { key: 'stand_hours', label: 'Stand hours', unit: '' },
  { key: 'daylight_min', label: 'Daylight', unit: 'min' },
];

/** Today's movement against your average of the 30 days before (days with a number only). */
export function movement(rows: Daily[], today: string): MoveItem[] {
  return MOVE.map((m) => {
    const s = series(rows, m.key);
    return { ...m, today: s.get(today) ?? null, avg30: avgBetween(s, addDays(today, -30), addDays(today, -1)).m };
  }).filter((x) => x.today !== null || x.avg30 !== null);
}

export type Direction = 'better' | 'steady' | 'worse';
export interface TrendItem { key: string; label: string; unit: string; now: number; before: number; change: number; dir: Direction }
const FIT: { key: string; label: string; unit: string; higherIsBetter: boolean; steady: number }[] = [
  // Steady bands: about the day-to-day noise of each (VO2 max estimate ±1, walking HR ±2 bpm, 1-min recovery ±3 bpm).
  { key: 'vo2max', label: 'VO2 max', unit: 'ml/kg/min', higherIsBetter: true, steady: 1 },
  { key: 'cardio_recovery', label: 'Heart rate recovery', unit: 'bpm', higherIsBetter: true, steady: 3 },
  { key: 'walking_hr', label: 'Walking heart rate', unit: 'bpm', higherIsBetter: false, steady: 2 },
];

/** Last 28 days against the 28 before, for each fitness marker with at least 3 days in both. */
export function fitnessTrend(rows: Daily[], today: string): { items: TrendItem[]; overall: Direction | null } {
  const items: TrendItem[] = [];
  for (const f of FIT) {
    const s = series(rows, f.key);
    const a = avgBetween(s, addDays(today, -27), today);
    const b = avgBetween(s, addDays(today, -55), addDays(today, -28));
    if (a.m === null || b.m === null || a.n < 3 || b.n < 3) continue;
    const change = a.m - b.m;
    const good = f.higherIsBetter ? change : -change;
    items.push({ key: f.key, label: f.label, unit: f.unit, now: a.m, before: b.m, change,
      dir: Math.abs(change) < f.steady ? 'steady' : good > 0 ? 'better' : 'worse' });
  }
  if (!items.length) return { items, overall: null };
  const score = items.reduce((n, x) => n + (x.dir === 'better' ? 1 : x.dir === 'worse' ? -1 : 0), 0);
  return { items, overall: score > 0 ? 'better' : score < 0 ? 'worse' : 'steady' };
}

/** Latest body composition from Health (smart scale): body fat % and lean mass, with their dates. */
export function bodyComposition(rows: Daily[]): { fat: Daily | null; lean: Daily | null } {
  const last = (m: string) => rows.filter((r) => r.metric === m).sort((a, b) => a.date.localeCompare(b.date)).pop() ?? null;
  return { fat: last('body_fat_pct'), lean: last('lean_kg') };
}

/**
 * What the Watch says you burn: average active and total (active + resting) energy a day, over the days from `from`
 * to `to` that have both. Apple's numbers run high for many people (Fuller 2020: energy is the least accurate
 * wearable measure), so this is shown next to the maintenance from your food and weight, never used in its place.
 */
export function watchEnergy(rows: Daily[], from: string, to: string): { active: number; total: number; days: number } | null {
  const a = series(rows, 'active_kcal'), r = series(rows, 'resting_kcal');
  const days = [...a.keys()].filter((d) => d >= from && d <= to && r.has(d) && a.get(d)! > 0 && r.get(d)! > 0);
  if (days.length < 3) return null;
  const act = mean(days.map((d) => a.get(d)!))!, tot = mean(days.map((d) => a.get(d)! + r.get(d)!))!;
  return { active: Math.round(act), total: Math.round(tot), days: days.length };
}

/** Your own Watch calorie error (17 Dec): maintenance from your food and weight trend ÷ what the Watch said you burned
 *  (active + resting) on the same days. Watches misjudge energy the most of anything they measure, but the error
 *  is fairly steady per person, so a factor from your own data turns day-to-day changes into usable numbers. */
export function watchCalibration(rows: Daily[], days: string[], maintenance: number): { factor: number; watch: number; days: number } | null {
  const a = series(rows, 'active_kcal'), r = series(rows, 'resting_kcal');
  const ok = days.filter((d) => (a.get(d) ?? 0) > 0 && (r.get(d) ?? 0) > 0);
  if (ok.length < 7 || maintenance <= 0) return null;
  const watch = mean(ok.map((d) => a.get(d)! + r.get(d)!))!;
  return { factor: Math.round((maintenance / watch) * 100) / 100, watch: Math.round(watch), days: ok.length };
}
/** A whole day's burn on your scale (Watch × your factor), against your usual over the 28 days before. */
export function burnOnDay(rows: Daily[], date: string, factor: number): { kcal: number; usual: number | null } | null {
  const a = series(rows, 'active_kcal'), r = series(rows, 'resting_kcal');
  const t = (d: string) => (a.has(d) && r.has(d) ? (a.get(d)! + r.get(d)!) * factor : null);
  const k = t(date);
  if (k === null) return null;
  const prev = [...Array(28).keys()].map((i) => t(addDays(date, -1 - i))).filter((x): x is number => x !== null);
  return { kcal: Math.round(k), usual: prev.length >= 7 ? Math.round(mean(prev)!) : null };
}

/** Heart rate recovery in the first minute after a workout (Apple's Cardio Recovery). 12 bpm or less was the risk
 *  line in Cole 1999 (NEJM, 2,428 adults); well above it is good, and a rising number means fitter. */
export function hrrRating(bpm: number): { label: string; good: boolean } {
  if (bpm <= 12) return { label: 'low (12 or less is the risk line)', good: false };
  if (bpm < 25) return { label: 'normal', good: true };
  if (bpm < 40) return { label: 'good', good: true };
  return { label: 'excellent', good: true };
}

/** Watch exercise minutes over 7 days, for the WHO weekly target (Apple counts brisk walking and harder). */
export function watchMinutesWeek(rows: Daily[], today: string): { minutes: number; days: number } | null {
  const s = series(rows, 'exercise_min');
  const xs = [...Array(7).keys()].map((i) => s.get(addDays(today, -i))).filter((x): x is number => x !== undefined);
  return xs.length >= 4 ? { minutes: Math.round(xs.reduce((n, x) => n + x, 0)), days: xs.length } : null;
}

/** Average daylight minutes a day over the 7 days before today (Time in Daylight, Watch). */
export function daylightWeek(rows: Daily[], today: string): number | null {
  const s = series(rows, 'daylight_min');
  const xs = [...Array(7).keys()].map((i) => s.get(addDays(today, -1 - i))).filter((x): x is number => x !== undefined);
  return xs.length >= 4 ? Math.round(mean(xs)!) : null;
}
