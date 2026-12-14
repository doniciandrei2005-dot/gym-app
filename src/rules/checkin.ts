// Check-in schedule and body-fat maths. Pure functions: no database, no clock.
import { addDays } from '../lib/dates';
import type { Settings } from '../config/defaults';

type C = Settings['body'];
export interface CheckinRow { id: string; date: string; skipped: boolean; tape?: string | null; navy_bf?: number | null }

export type DueState = 'upcoming' | 'soon' | 'today' | 'late' | 'done' | 'skipped';
export interface Due { date: string; state: DueState; checkin: CheckinRow | null }

/** Due dates every checkinEveryDays from body.startDate, up to and including the first one after `until`. */
export function dueDates(b: C, until: string): string[] {
  if (!b.startDate) return [];
  const out: string[] = [];
  for (let d = b.startDate; ; d = addDays(d, b.checkinEveryDays)) { out.push(d); if (d > until) break; }
  return out;
}

/**
 * State of the check-in due on `date`, seen on `today`. A check-in counts for a due date when it falls
 * from remindDaysBefore days before to skipAfterDaysLate days after. Past that window with none: skipped.
 */
export function dueState(date: string, today: string, checkins: CheckinRow[], b: C): Due {
  const k = b.checkin;
  const from = addDays(date, -k.remindDaysBefore), to = addDays(date, k.skipAfterDaysLate);
  const hit = checkins.filter((c) => c.date >= from && c.date <= to).sort((a, c) => a.date.localeCompare(c.date));
  const done = hit.find((c) => !c.skipped) ?? null;
  if (done) return { date, state: 'done', checkin: done };
  if (hit.length || today > to) return { date, state: 'skipped', checkin: hit[0] ?? null };
  if (today > date) return { date, state: 'late', checkin: null };
  if (today === date) return { date, state: 'today', checkin: null };
  if (today >= from) return { date, state: 'soon', checkin: null };
  return { date, state: 'upcoming', checkin: null };
}

/** The check-in Today should talk about: an open one (soon, today or late), else the next one. */
export function currentDue(today: string, checkins: CheckinRow[], b: C): Due | null {
  const dates = dueDates(b, today);
  for (const d of dates) {
    const st = dueState(d, today, checkins, b);
    if (st.state === 'soon' || st.state === 'today' || st.state === 'late') return st;
  }
  const next = dates.find((d) => d > today);
  return next ? dueState(next, today, checkins, b) : null;
}

/** Median of the readings (the waist is read 3 times). */
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, c) => a - c), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** US Navy body fat % for men, from centimetres (formula in inches). Null when waist <= neck. */
export function navyBodyFat(waistCm: number, neckCm: number, heightCm: number): number | null {
  const inch = 2.54;
  if (!(waistCm > neckCm) || !(heightCm > 0)) return null;
  const bf = 86.010 * Math.log10((waistCm - neckCm) / inch) - 70.041 * Math.log10(heightCm / inch) + 36.76;
  return Math.round(bf * 10) / 10;
}

/** Lean mass, kg. */
export const leanMass = (weightKg: number, bfPct: number) => Math.round(weightKg * (1 - bfPct / 100) * 10) / 10;
