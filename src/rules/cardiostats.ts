// Cardio numbers over time (0.64.0): minutes near your max, the recovery drop, records, totals, and lifting after hard rides.
import { addDays } from '../lib/dates';
import { isClean, type CardioLite } from './cardio';
import type { Hr } from './cardiofit';
import { TYPES } from './cardiotypes';
import type { Settings } from '../config/defaults';

const r1 = (x: number) => Math.round(x * 10) / 10;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Minutes at or above a heart rate. Each reading stands for the time to the next one, at most 2 min. */
export function minutesAbove(hr: Hr[], bpm: number): number | null {
  if (hr.length < 5) return null;
  const xs = [...hr].sort((a, b) => a.t - b.t);
  return r1(xs.reduce((n, x, i) => n + (x.v >= bpm ? Math.min(2, i + 1 < xs.length ? (xs[i + 1].t - x.t) / 60000 : 1) : 0), 0));
}

/** The recovery drop of a ride: the average fall in the first easy minute, from at least 2 intervals. */
export function dropOf(c: CardioLite): number | null {
  const xs = c.intervals.map((i) => i.drop).filter((x): x is number => typeof x === 'number');
  return xs.length >= 2 ? Math.round(mean(xs)) : null;
}

/** Average of each point and up to 3 before it. A single drop varies by about 25% (Buchheit 2014). */
export function last4<T extends { date: string; y: number }>(xs: T[]): { date: string; y: number }[] {
  return xs.map((x, i) => ({ date: x.date, y: r1(mean(xs.slice(Math.max(0, i - 3), i + 1).map((p) => p.y))) }));
}

export interface Row extends CardioLite { minutes: number | null; modality?: string | null; kcal_active?: number | null }
export interface CardioRecord { label: string; value: string; date: string }

/** Best clean 4x4 watts, best watts for your weight, and the longest session of each type. */
export function cardioRecords(cardio: Row[], fb: Settings['cardio']['fourByFour'], kgOn: (date: string) => number | null): CardioRecord[] {
  const out: CardioRecord[] = [];
  const clean = cardio.filter((c) => c.kind === '4x4' && c.hard_watts && isClean(c, fb));
  const top = <T>(xs: T[], v: (x: T) => number | null): T | null => xs.reduce<T | null>((m, x) => (v(x) !== null && (m === null || v(x)! > v(m)!) ? x : m), null);
  const w = top(clean, (c) => c.hard_watts);
  if (w) out.push({ label: 'Best clean 4x4', value: `${w.hard_watts} W`, date: w.date });
  const perKg = (c: Row) => { const kg = kgOn(c.date); return kg ? c.hard_watts! / kg : null; };
  const k = top(clean, perKg);
  if (k && perKg(k) !== null) out.push({ label: 'Best for your weight', value: `${perKg(k)!.toFixed(2)} W/kg`, date: k.date });
  for (const t of TYPES) {
    const label = `Longest ${t.title.toLowerCase()}`, x = top(cardio.filter((c) => c.kind !== 'check' && c.modality === t.key), (c) => c.minutes);
    if (x?.minutes) out.push({ label, value: `${Math.round(x.minutes)} min`, date: x.date });
  }
  return out;
}

/** Sessions, hours and Watch calories since a date. */
export function cardioTotals(cardio: Row[], from: string): { sessions: number; hours: number; kcal: number } {
  const xs = cardio.filter((c) => c.kind !== 'check' && c.date >= from);
  return { sessions: xs.length, hours: r1(xs.reduce((n, c) => n + (c.minutes ?? 0), 0) / 60), kcal: Math.round(xs.reduce((n, c) => n + (c.kcal_active ?? 0), 0)) };
}

/** Hard rides needed before the lifting comparison says anything. */
export const AFTER_RIDES = 8;
/** Lifting sessions needed on each side. */
export const AFTER_SESSIONS = 5;
export type AfterHard = { need: number; rides: number; /** Sessions of the smaller group, of the 5 needed. */ sessions: number } | { after: number; other: number; diff: number; /** Bigger than chance would give (2 standard errors). */ clear: boolean; n: number; rides: number };

/**
 * Lifting in the 2 days after a hard ride against your other sessions (idea 122). `form` is each session's strength
 * against your own level around that date, in % (rules/model.ts). Sessions on the day of a ride are left out.
 */
export function afterHardRides(form: { date: string; pct: number }[], hard: string[]): AfterHard {
  const days = [...new Set(hard)];
  const after = form.filter((f) => !days.includes(f.date) && days.some((h) => f.date > h && f.date <= addDays(h, 2)));
  const from = days.length ? addDays([...days].sort()[0], -56) : '9999';
  const other = form.filter((f) => f.date >= from && !days.includes(f.date) && !after.includes(f));
  const rides = days.length;
  if (rides < AFTER_RIDES || after.length < AFTER_SESSIONS || other.length < AFTER_SESSIONS) {
    const sessions = Math.min(after.length, other.length);
    return { need: rides < AFTER_RIDES ? AFTER_RIDES - rides : AFTER_SESSIONS - sessions, rides, sessions };
  }
  const va = (xs: { pct: number }[]) => { const m = mean(xs.map((x) => x.pct)); return xs.reduce((n, x) => n + (x.pct - m) ** 2, 0) / (xs.length - 1) / xs.length; };
  const a = mean(after.map((x) => x.pct)), o = mean(other.map((x) => x.pct));
  return { after: r1(a), other: r1(o), diff: r1(a - o), clear: Math.abs(a - o) > 2 * Math.sqrt(va(after) + va(other)), n: after.length, rides };
}
