// Tonight's bedtime: your usual wake time minus the sleep goal, moved earlier to pay back about a quarter of the
// 7-night sleep debt (at most 1 h). Shared by the Today sleep card and the evening notification.
import { bedtimeTarget, clockMinutes } from './sleep';
import { sleepDebt } from './model';
import { addDays } from '../lib/dates';

export interface NightRow { date: string; sleep_h: number | null; sleep_end?: string | null }

export function tonight(rec: NightRow[], today: string, goalH: number) {
  const debt = sleepDebt(rec, today, goalH);
  const payback = debt ? Math.min(60, Math.round((debt * 60) / 4 / 5) * 5) : 0;
  const wakes = rec.filter((r) => r.date >= addDays(today, -14) && r.sleep_end).map((r) => clockMinutes(Date.parse(r.sleep_end!)));
  const bed = bedtimeTarget(wakes, goalH + payback / 60);
  return { debt, payback, bed };
}

export const hhmm = (min: number) => `${String(Math.floor((((min % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(Math.round(((min % 60) + 60) % 60)).padStart(2, '0')}`;
