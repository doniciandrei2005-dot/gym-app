// Days without any food in the last few days, and a quick estimate for them (idea 178). Pure functions: no database, no clock.
import type { Settings } from '../config/defaults';
import { addDays } from '../lib/dates';
import { median } from './checkin';
import { dayTotals, type Entry, type NutritionDay } from './nutrition';

export interface UsualDay { kcal: number; protein: number; carbs: number | null; fat: number }
/** "More than usual": this much on top. */
export const MORE_THAN_USUAL = 1.2;
const to50 = (x: number) => Math.round(x / 50) * 50;

/** The middle of your fully logged days of the last 28 (never of estimates); null with fewer than 5. */
export function usualDay(today: string, entries: Entry[], days: NutritionDay[], s: Settings['nutrition']): UsualDay | null {
  const by = new Map(days.map((d) => [d.date, d])), full = [];
  for (let i = 1; i <= 28; i++) {
    const d = addDays(today, -i), t = dayTotals(d, today, entries, by.get(d) ?? null, s);
    if (t.status === 'logged' && t.kcal > 0) full.push(t);
  }
  if (full.length < 5) return null;
  const net = full.filter((t) => !t.carbsAreTotal);
  return { kcal: to50(median(full.map((t) => t.kcal))!), protein: Math.round(median(full.map((t) => t.protein))!),
    carbs: net.length ? Math.round(median(net.map((t) => t.carbs))!) : null, fat: Math.round(median(full.map((t) => t.fat))!) };
}

/** Empty days of the last `back`, newest first. Nothing when you haven't logged in the week before them either. */
export function foodGaps(today: string, entries: Entry[], days: NutritionDay[], s: Settings['nutrition'], skip: (date: string) => boolean = () => false, back = 3): string[] {
  const by = new Map(days.map((d) => [d.date, d]));
  const empty = (d: string) => dayTotals(d, today, entries, by.get(d) ?? null, s).status === 'empty';
  if ([...Array(7).keys()].every((i) => empty(addDays(today, -back - 1 - i)))) return [];
  return [...Array(back).keys()].map((i) => addDays(today, -1 - i)).filter((d) => empty(d) && !by.get(d)?.status && !skip(d));
}

/** The day row for an estimate: your usual day, or a fifth more. Protein stays as usual. */
export function gapEstimate(u: UsualDay, more: boolean): Partial<NutritionDay> {
  const f = more ? MORE_THAN_USUAL : 1;
  return { status: 'estimated', kcal: to50(u.kcal * f), protein: u.protein, carbs: u.carbs === null ? null : Math.round(u.carbs * f), fat: Math.round(u.fat * f), carbs_are_total: false, vague: false, source: 'app' };
}
