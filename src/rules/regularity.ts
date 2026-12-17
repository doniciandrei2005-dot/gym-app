// Sleep Regularity Index (17 Dec): how alike your sleep-wake pattern is from one day to the next.
// SRI = 200 × P(same state at t and t + 24 h) − 100: 100 = the same times every day, 0 = random
// (Phillips 2017). In 60,000 UK Biobank adults regularity predicted mortality better than sleep length (Windred 2024).
// Here from each morning's main sleep window (sleep_start to sleep_end), on 5-minute steps, over the last 7 day pairs.
import { addDays } from '../lib/dates';

export interface Window { date: string; sleep_start?: string | null; sleep_end?: string | null }
const STEP = 5 * 60000, DAY = 864e5;
export const SRI_PAIRS = 7;
export const SRI_MIN_PAIRS = 4;

/** Noon of the day before the morning, in local time: each morning's 24-hour window starts here. */
const noonBefore = (date: string) => Date.parse(`${addDays(date, -1)}T12:00:00`);

export function sri(rows: Window[], date: string, pairs = SRI_PAIRS): number | null {
  const by = new Map(rows.filter((r) => r.sleep_start && r.sleep_end).map((r) => [r.date, [Date.parse(r.sleep_start!), Date.parse(r.sleep_end!)] as const]));
  let same = 0, total = 0, n = 0;
  for (let i = 0; i < pairs; i++) {
    const d2 = addDays(date, -i), d1 = addDays(d2, -1);
    const a = by.get(d1), b = by.get(d2);
    if (!a || !b) continue;
    n++;
    const o1 = noonBefore(d1), o2 = noonBefore(d2);
    for (let t = 0; t < DAY; t += STEP) {
      const s1 = o1 + t >= a[0] && o1 + t < a[1], s2 = o2 + t >= b[0] && o2 + t < b[1];
      if (s1 === s2) same++;
      total++;
    }
  }
  return n >= SRI_MIN_PAIRS ? Math.round(200 * (same / total) - 100) : null;
}
