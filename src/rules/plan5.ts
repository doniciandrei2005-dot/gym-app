// Round 5 training rules: short on time (57), ramp after illness or a break (61), a missed day (62).
import { addDays } from '../lib/dates';

interface Item { key: string; plan: unknown[]; isAbs?: boolean }

/**
 * Fits a session into `minutes` at your pace (`perSet` minutes per working set). Accessories lose a set first
 * (the one with most sets, latest first), then the last accessory drops out; the first `mains` exercises stay whole
 * unless nothing else is left, then they go down to 2 sets. Returns the items and what was cut.
 *
 * Focus (18 Dec): with `focus`, the session's weakest muscles keep their work longest. `focus.rank` is how far an item's
 * muscle is ahead of your typical muscle (higher = cut first, 0 when unknown); `focus.keep` marks muscles clearly behind.
 * Other accessories go first (sets off the most-ahead one, then the most-ahead one drops out), then the lagging
 * accessories the same way, and the main lifts last.
 */
export function trimToTime<T extends Item>(items: T[], minutes: number, perSet: number, mains = 2,
  focus?: { rank: (it: T) => number; keep: (it: T) => boolean }): { items: T[]; cut: string[]; sets: number; kept: string[] } {
  let out = items.map((it) => ({ ...it, plan: [...it.plan] }));
  const total = () => out.reduce((n, it) => n + it.plan.length, 0);
  const budget = Math.max(1, Math.floor(minutes / Math.max(0.5, perSet)));
  const cut: string[] = [];
  const rank = new Map(items.map((it) => [it.key, focus ? focus.rank(it) : 0]));
  const r = (it: T) => rank.get(it.key) ?? 0;
  const lag = new Set(focus ? items.filter((it) => !it.isAbs && focus.keep(it)).map((it) => it.key) : []);
  const isMain = (it: T) => !it.isAbs && items.filter((x) => !x.isAbs).slice(0, mains).some((x) => x.key === it.key);
  // Latest first among equals: reverse, then a stable pick of the best.
  const pick = (xs: T[], better: (a: T, b: T) => number) => [...xs].reverse().reduce((a, b) => (better(b, a) > 0 ? b : a));
  const trimFrom = (acc: T[]) => {
    const many = acc.filter((it) => it.plan.length > 1);
    if (many.length) {
      // Most ahead first; then most sets.
      const it = pick(many, (a, b) => (r(a) - r(b)) || (a.plan.length - b.plan.length));
      it.plan.pop(); cut.push(`set:${it.key}`);
      return true;
    }
    if (acc.length) {
      const last = pick(acc, (a, b) => r(a) - r(b));
      out = out.filter((x) => x.key !== last.key); cut.push(`drop:${last.key}`);
      return true;
    }
    return false;
  };
  while (total() > budget) {
    if (trimFrom(out.filter((it) => !isMain(it) && !lag.has(it.key)))) continue;
    if (trimFrom(out.filter((it) => !isMain(it) && lag.has(it.key)))) continue;
    const big = out.filter((it) => it.plan.length > 2);
    if (!big.length) break;
    // Mains go down to 2 sets: most ahead first, then most sets (the first one among equals).
    const it = big.reduce((a, b) => ((r(b) - r(a)) || (b.plan.length - a.plan.length)) > 0 ? b : a);
    it.plan.pop(); cut.push(`set:${it.key}`);
  }
  const kept = cut.length ? out.filter((it) => lag.has(it.key) && !isMain(it)).map((it) => it.key) : [];
  return { items: out, cut, sets: total(), kept };
}

/**
 * Coming back (idea 61): after 2+ sick mornings in the last 10 days, or after a break of `breakDays`+, the first session
 * back plans about 70% of the sets and the second about 85%, at the same weights. The very first session after a long
 * break is already "fewer sets" in the recovery rules, so only the second step applies there.
 */
export function rampBack(sessionDates: string[], illDates: string[], today: string, breakDays: number): { frac: number; reason: string } | null {
  const dates = [...new Set(sessionDates)].filter((d) => d < today).sort();
  const ill = illDates.filter((d) => d >= addDays(today, -10) && d <= today).sort();
  if (ill.includes(today)) return null; // still ill: the recovery rules decide
  if (ill.length >= 2) {
    const last = ill[ill.length - 1];
    const since = dates.filter((d) => d > last).length;
    if (since === 0) return { frac: 0.7, reason: `First session after being ill (${ill.length} sick mornings): about 70% of the sets.` };
    if (since === 1) return { frac: 0.85, reason: 'Second session after being ill: about 85% of the sets.' };
    return null;
  }
  // Second session after a break: the gap before the last session was a break, and only that one session since.
  if (dates.length >= 2) {
    const a = dates[dates.length - 2], b = dates[dates.length - 1];
    const gap = Math.round((Date.parse(b) - Date.parse(a)) / 864e5) - 1;
    // A new break since then: this is a first session back again, which the recovery rules already shorten.
    const now = Math.round((Date.parse(today) - Date.parse(b)) / 864e5) - 1;
    if (gap >= breakDays && now < breakDays) return { frac: 0.85, reason: `Second session after ${gap} days off: about 85% of the sets.` };
  }
  return null;
}

/** Each exercise keeps round(sets × frac) sets, at least 1 (2 for exercises with 3+). */
export function scaleSets<T extends { plan: unknown[] }>(items: T[], frac: number): T[] {
  return items.map((it) => ({ ...it, plan: it.plan.slice(0, Math.max(it.plan.length >= 3 ? 2 : 1, Math.round(it.plan.length * frac))) }));
}

/**
 * A missed day (idea 62): the last session was 2+ days ago, those days were not a planned rest (more than one rest day
 * in a row, unless sessions in a row before it reached the limit), and not away or ill. Returns the days missed.
 */
export function missedDays(sessionDates: string[], today: string, excused: string[], maxInARow: number): number {
  const dates = [...new Set(sessionDates)].filter((d) => d < today).sort();
  if (!dates.length) return 0;
  const last = dates[dates.length - 1];
  const off = Math.round((Date.parse(today) - Date.parse(last)) / 864e5) - 1;
  if (off < 1) return 0;
  // How many in a row ended on `last`: if that hit the limit, the first day off was the planned rest.
  let run = 1;
  for (let i = dates.length - 2; i >= 0 && Math.round((Date.parse(dates[i + 1]) - Date.parse(dates[i])) / 864e5) === 1; i--) run++;
  const planned = run >= maxInARow ? 1 : 0;
  let missed = 0;
  for (let k = 1 + planned; k <= off; k++) if (!excused.includes(addDays(last, k))) missed++;
  return missed;
}

/**
 * Days the app told you to rest (a rest verdict: fever, very short sleep, high resting HR with a low score,
 * days of low HRV), from `from` to `to` (inclusive). Resting as told is not a missed session (17 Dec).
 */
export function restAdvisedDates(from: string, to: string, isRest: (date: string) => boolean): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isRest(d)) out.push(d);
  return out;
}

/** Every date inside a trip, between from and to (inclusive). */
export function tripDates(trips: { start_date: string; end_date: string | null }[], from: string, to: string): string[] {
  const out: string[] = [];
  for (const t of trips) {
    const end = t.end_date ?? to;
    for (let d = t.start_date < from ? from : t.start_date; d <= end && d <= to; d = addDays(d, 1)) out.push(d);
  }
  return out;
}
