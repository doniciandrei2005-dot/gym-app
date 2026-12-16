// Water and caffeine (ideas 52 and 53).
import { addDays } from '../lib/dates';

export interface IntakeRow { id: string; kind: 'water' | 'caffeine'; taken_at: string; date: string; amount: number }

/**
 * Today's water target in ml: body weight × ml per kg (about 35, the usual guideline range is 30 to 40) plus about
 * 500 ml per hour of training or cardio (sweat losses run 0.5 to 1 l an hour). Rounded to 50 ml.
 */
export function waterTarget(weightKg: number | null, trainingMin: number, perKg: number, perHour: number): number | null {
  if (!weightKg) return null;
  return Math.round((weightKg * perKg + (trainingMin / 60) * perHour) / 50) * 50;
}

/** Bedtime on today's clock: a bedtime after midnight (before noon) belongs to tonight, so it is 24 h later. */
export const bedOfDay = (bedMin: number) => (bedMin < 720 ? bedMin + 1440 : bedMin);

/** The time caffeine should stop today: `hours` before bedtime (minutes after midnight). */
export function caffeineCutoff(bedMin: number, hours: number): number {
  return bedOfDay(bedMin) - hours * 60;
}

/** Was caffeine taken after the cutoff on that day (bed is minutes after midnight on that day, e.g. 23:00 = 1380)? */
export function lateCaffeine(rows: IntakeRow[], date: string, bedMin: number, hours: number): boolean {
  const cut = caffeineCutoff(bedMin, hours);
  return rows.some((r) => r.kind === 'caffeine' && r.date === date && minutesOf(r.taken_at) >= cut);
}

export function minutesOf(iso: string): number {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
}

/**
 * The morning whose row should carry the "Late caffeine" tag: tags describe the day before, so caffeine late on
 * `date` goes on the next morning.
 */
export const tagMorning = (date: string) => addDays(date, 1);

export const sumOf = (rows: IntakeRow[], kind: IntakeRow['kind'], date: string) => rows.filter((r) => r.kind === kind && r.date === date).reduce((s, r) => s + r.amount, 0);
