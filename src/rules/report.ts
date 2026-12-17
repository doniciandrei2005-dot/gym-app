// Monthly report (idea 54): the small pure parts. Assembly from loaded data is in src/data/report.ts.
import { addDays } from '../lib/dates';
import { weekStart } from './stats';
import { predict, STRENGTH_LABEL, type Fit, type StrengthKey } from './model';

export interface MonthRange { month: string; from: string; to: string; label: string; partial: boolean; kind?: 'month' | 'year' }

/** "2026-12" → first and last day (today when the month is not over yet). */
export function monthRange(month: string, today: string): MonthRange {
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`;
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const partial = today >= from && today < last;
  const label = new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { month, from, to: partial ? today : last, label, partial };
}

/** "2026" → 1 Jan to 31 Dec (today when the year is not over yet), for the year in review (idea 83). */
export function yearRange(year: string, today: string): MonthRange {
  const from = `${year}-01-01`, last = `${year}-12-31`;
  const partial = today >= from && today < last;
  return { month: year, from, to: partial ? today : last, label: year, partial, kind: 'year' };
}

export interface MonthStat { month: string; label: string; sessions: number; formPct: number | null }

/**
 * Sessions per month and the best month (idea 83): the highest mean session form against your usual,
 * from months with 3+ sessions with form; without form data, the month with the most sessions.
 */
export function monthsOf(sessions: { date: string; formPct: number | null }[], from: string, to: string): { months: MonthStat[]; best: MonthStat | null } {
  const by = new Map<string, { n: number; forms: number[] }>();
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = shiftMonth(m, 1)) by.set(m, { n: 0, forms: [] });
  for (const x of sessions) {
    if (x.date < from || x.date > to) continue;
    const e = by.get(x.date.slice(0, 7));
    if (!e) continue;
    e.n++;
    if (x.formPct !== null) e.forms.push(x.formPct);
  }
  const months: MonthStat[] = [...by].map(([m, e]) => ({
    month: m, label: new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
    sessions: e.n, formPct: e.forms.length >= 3 ? Math.round((e.forms.reduce((a, b) => a + b, 0) / e.forms.length) * 10) / 10 : null,
  }));
  const withForm = months.filter((m) => m.formPct !== null);
  const pool = withForm.length >= 2 ? withForm : months.filter((m) => m.sessions > 0);
  const rank = (m: MonthStat) => [m.formPct ?? -Infinity, m.sessions];
  const best = pool.reduce<MonthStat | null>((a, b) => {
    if (!a) return b;
    const [a1, a2] = rank(a), [b1, b2] = rank(b);
    return b1 > a1 || (b1 === a1 && b2 > a2) ? b : a;
  }, null);
  return { months, best };
}

/** The month before / after "yyyy-mm". */
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export interface LiftChange { name: string; start: number; end: number; pct: number; sessions: number; since: string }

/**
 * Strength per lift over the month: e1RM at the start (the last session before the month, if within 6 weeks,
 * else the month's first) against the best of the month's last 2 sessions. Needs 2 sessions to compare.
 */
export function liftChange(name: string, pts: { date: string; value: number }[], from: string, to: string): LiftChange | null {
  const inMonth = pts.filter((p) => p.date >= from && p.date <= to && p.value > 0);
  if (!inMonth.length) return null;
  const before = pts.filter((p) => p.date < from && p.date >= addDays(from, -42) && p.value > 0).at(-1);
  const base = before ?? inMonth[0];
  const tail = before ? inMonth.slice(-2) : inMonth.slice(1).slice(-2);
  if (!tail.length) return null;
  const end = Math.max(...tail.map((p) => p.value));
  return { name, start: base.value, end, pct: end / base.value - 1, sessions: inMonth.length, since: base.date };
}

export interface BestWeek { start: string; end: string; sessions: number; formPct: number | null }

/**
 * Best week of the month (Mon–Sun, at least 4 of its days in the month): highest mean session form
 * (strength against your usual); without form data, the week with the most sessions.
 */
export function bestWeek(sessions: { date: string; formPct: number | null }[], from: string, to: string): BestWeek | null {
  const weeks = new Map<string, { n: number; forms: number[] }>();
  for (const x of sessions) {
    if (x.date < from || x.date > to) continue;
    const w = weekStart(x.date);
    const inside = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(w, i)).filter((d) => d >= from && d <= to).length;
    if (inside < 4) continue;
    const e = weeks.get(w) ?? { n: 0, forms: [] };
    e.n++;
    if (x.formPct !== null) e.forms.push(x.formPct);
    weeks.set(w, e);
  }
  let best: BestWeek | null = null;
  const rank = (b: BestWeek) => [b.formPct ?? -Infinity, b.sessions];
  for (const [w, e] of weeks) {
    const c: BestWeek = { start: w, end: addDays(w, 6), sessions: e.n, formPct: e.forms.length >= 2 ? e.forms.reduce((a, b) => a + b, 0) / e.forms.length : null };
    if (!best) { best = c; continue; }
    const [a1, a2] = rank(c), [b1, b2] = rank(best);
    if (a1 > b1 || (a1 === b1 && a2 > b2)) best = c;
  }
  return best;
}

export interface Driver { key: StrengthKey; label: string; pct: number }

/**
 * What moved this month's sessions, from your own strength model: each factor's average effect (in % of
 * strength) over the month's sessions, against your usual. Effects under 0.3% are left out as noise.
 */
export function drivers(fit: Fit | null, rows: { date: string; x: Record<string, number | null> }[], from: string, to: string): { helped: Driver[]; held: Driver[]; n: number } {
  const month = rows.filter((r) => r.date >= from && r.date <= to);
  if (!fit || !month.length) return { helped: [], held: [], n: month.length };
  const sum: Record<string, number> = {};
  for (const r of month) for (const p of predict(fit, r.x).parts) sum[p.key] = (sum[p.key] ?? 0) + p.value;
  const all = Object.entries(sum).map(([key, v]) => ({ key: key as StrengthKey, label: STRENGTH_LABEL[key as StrengthKey] ?? key, pct: Math.round((v / month.length) * 10) / 10 }));
  return {
    helped: all.filter((d) => d.pct >= 0.3).sort((a, b) => b.pct - a.pct),
    held: all.filter((d) => d.pct <= -0.3).sort((a, b) => a.pct - b.pct),
    n: month.length,
  };
}

/** Mean of the numbers, or null. */
export const avg = (xs: (number | null | undefined)[]) => {
  const v = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
