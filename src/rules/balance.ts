// Energy balance, the week's food budget and the goal date. Pure functions: no database, no clock.
import { addDays } from '../lib/dates';
import type { DayRow } from './target';
import type { Target } from './nutrition';

/**
 * Average intake over fully logged days against the estimated maintenance, and the weight change that predicts
 * (kcalPerKg per kg of body weight), next to what the scale trend actually did.
 */
export function energyBalance(rows: DayRow[], maintenance: number | null, trendPerWeek: number | null, kcalPerKg: number) {
  const logged = rows.filter((r) => r.t.status === 'logged' && r.t.basis !== 'estimate');
  if (logged.length < 7 || !maintenance) return null;
  const intake = Math.round(logged.reduce((s, r) => s + r.t.kcal, 0) / logged.length);
  const balance = intake - maintenance;
  return { intake, days: logged.length, maintenance, balance, expectedPerWeek: Math.round(((balance * 7) / kcalPerKg) * 100) / 100, actualPerWeek: trendPerWeek };
}

/** Monday of the week that holds `date`. */
export function monday(date: string): string {
  const dow = (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}

/**
 * This week's budget (Monday to Sunday): the target times 7, minus what the days so far took, spread over the days
 * still to come (today included). Days before today with nothing logged count at the target, so a gap is not "saved".
 */
export function weekBudget(today: string, target: Target, eaten: (date: string) => { kcal: number; protein: number } | null) {
  const start = monday(today);
  let kcal = 0, protein = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(start, i);
    if (d >= today) break;
    const e = eaten(d);
    kcal += e ? e.kcal : target.kcal;
    protein += e ? e.protein : target.protein;
  }
  const todayE = eaten(today);
  const daysLeft = 7 - Math.round((Date.parse(today) - Date.parse(start)) / 86400000);
  const kcalLeft = target.kcal * 7 - kcal - (todayE?.kcal ?? 0);
  const proteinLeft = target.protein * 7 - protein - (todayE?.protein ?? 0);
  // Per day from today on, with today's food already counted in: what each remaining day may still use.
  const perDay = Math.round((target.kcal * 7 - kcal) / daysLeft);
  return { start, kcalLeft: Math.round(kcalLeft), proteinLeft: Math.round(proteinLeft), daysLeft, perDay, weekKcal: target.kcal * 7 };
}

/**
 * When a goal weight is reached at the current trend (kg/week, with its likely range). null when the trend points
 * away from the goal or is too flat to give a date within 2 years.
 */
export function goalDate(today: string, now: number, goal: number, tr: { perWeek: number; low: number; high: number } | null) {
  if (!tr) return null;
  const need = goal - now;
  if (Math.abs(need) < 0.1) return { date: today, earliest: today, latest: today, weeks: 0, reached: true };
  const weeksAt = (rate: number) => (rate !== 0 && Math.sign(rate) === Math.sign(need) ? need / rate : null);
  const w = weeksAt(tr.perWeek);
  if (w === null || w > 104) return null;
  const fast = weeksAt(need > 0 ? tr.high : tr.low), slow = weeksAt(need > 0 ? tr.low : tr.high);
  const at = (weeks: number | null) => (weeks === null || weeks > 104 ? null : addDays(today, Math.round(weeks * 7)));
  return { date: at(w)!, earliest: at(fast), latest: at(slow), weeks: Math.round(w * 10) / 10, reached: false };
}
