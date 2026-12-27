// The 14-day target check, adherence and maintenance. Pure functions: no database, no clock.
import { addDays } from '../lib/dates';
import type { Settings } from '../config/defaults';
import { clean, trend, type FlaggedWeighIn } from './weight';
import { onTarget, type DayTotals, type Target } from './nutrition';

type Check = Settings['nutrition']['targetCheck'];
export interface DayRow { date: string; t: DayTotals }

/** Days inside the calorie band and over the protein floor ÷ days with a status; estimated days count as off target. */
export function adherence(days: DayRow[], targets: (date: string) => Target | null): { on: number; n: number; pct: number | null } {
  let on = 0, n = 0;
  for (const d of days) {
    const r = onTarget(d.t, targets(d.date));
    if (r === null) continue;
    n++;
    if (r) on++;
  }
  return { on, n, pct: n ? on / n : null };
}

/** Check dates run every `everyDays` from `startDate`. The open check is the latest one due that no target answered yet. */
export function checkSchedule(today: string, c: Check, targets: Target[]): { open: string | null; next: string } | null {
  if (!c.startDate) return null;
  let d = c.startDate;
  let lastDue: string | null = null;
  while (d <= today) { lastDue = d; d = addDays(d, c.everyDays); }
  const answered = lastDue !== null && targets.some((t) => t.start_date >= lastDue!);
  return { open: lastDue && !answered ? lastDue : null, next: d };
}

/** Written into the target's reason when a check had too few weigh-ins; openCheck looks for it. */
export const TOO_FEW = 'too few to judge';

/**
 * The check to answer now (idea 159): the scheduled one, or a second try of a check that had too few weigh-ins, as soon
 * as both weeks before today have enough. No second try in the last 3 days before the next scheduled check.
 */
export function openCheck(today: string, c: Check, targets: Target[], weighIns: FlaggedWeighIn[]): { open: string | null; next: string; retry: boolean } | null {
  const x = checkSchedule(today, c, targets);
  if (!x || x.open) return x && { ...x, retry: false };
  const last = [...targets].filter((t) => t.start_date <= today).sort((a, b) => a.start_date.localeCompare(b.start_date)).at(-1);
  if (!last?.reason?.includes(TOO_FEW) || addDays(today, 3) >= x.next) return { ...x, retry: false };
  const end = addDays(today, -1), from = addDays(end, -(c.windowDays - 1)), mid = addDays(from, 7);
  const cl = weighIns.filter((w) => clean(w) && w.date >= from && w.date <= end);
  const ready = cl.filter((w) => w.date < mid).length >= c.minCleanPerWeek && cl.filter((w) => w.date >= mid).length >= c.minCleanPerWeek;
  return { ...x, open: ready ? today : null, retry: ready };
}

/** First check date on or after `today`, counting every `everyDays` from `anchor` (the current target's start). */
export function nextCheckFrom(anchor: string, today: string, everyDays: number): string {
  let d = anchor;
  while (d < today) d = addDays(d, everyDays);
  return d;
}

export interface CheckResult {
  /** 'skip': not enough clean weigh-ins; otherwise the proposal. */
  action: 'skip' | 'keep' | 'raise' | 'lower';
  reasons: string[];
  trend: { perWeek: number; low: number; high: number; n: number } | null;
  cleanPerWeek: [number, number];
  intake: { kcal: number; days: number } | null;
  maintenance: number | null;
  proposed: Omit<Target, 'id' | 'start_date' | 'reason'> | null;
}

const r0 = (x: number) => Math.round(x);

/**
 * Could this be a real maintenance? Resting needs alone are about 20 to 25 kcal per kg, and even very active people
 * rarely pass 60. Without a weight: 1,200 to 6,000. A few weigh-ins in a week of fast change can give nonsense
 * (24 Dec: 335 kcal was saved from 3 of them).
 */
export function believable(kcal: number | null | undefined, kg: number | null = null): kcal is number {
  if (kcal === null || kcal === undefined || !Number.isFinite(kcal)) return false;
  return kg ? kcal >= 20 * kg && kcal <= 60 * kg : kcal >= 1200 && kcal <= 6000;
}

/** Most a maintenance may be off either way (kcal a day) before it is a guess, not an estimate (idea 172). */
export const MAINT_MAX_OFF = 600;
/** Is the weight trend steady enough to work a maintenance out of it? 27 Dec: "333 to 3,518 kcal" from 8 weigh-ins. */
export const steadyTrend = (tr: { low: number; high: number }, kcalPerKg: number): boolean => ((tr.high - tr.low) / 2) * (kcalPerKg / 7) <= MAINT_MAX_OFF;

/** Targets oldest first, with an unbelievable maintenance replaced by the last good one (null when there is none). */
export function withGoodMaintenance<T extends { maintenance?: number | null }>(targets: T[]): T[] {
  let last: number | null = null;
  return targets.map((t) => {
    if (t.maintenance === null || t.maintenance === undefined) return t;
    if (believable(t.maintenance)) { last = t.maintenance; return t; }
    return { ...t, maintenance: last };
  });
}
const f2 = (x: number) => (x > 0 ? '+' : '') + x.toFixed(2);

/**
 * The check on `date`: clean weigh-ins of the last windowDays (at least minCleanPerWeek in each week, else skipped),
 * their trend with a 95% interval, maintenance from fully logged days only, then +stepKcal if losing faster than
 * raiseIfTrendBelow or a lift has been stalled for raiseIfStallWeeks, −stepKcal only if gaining with the interval
 * above 0. The kcal change goes into carbs (4 kcal per g), as `absorbInto` says.
 */
/** creatineSince: creatine started within its first weeks: its water is in the trend, so no maintenance is worked out.
 *  waist: the last tape on or before the check vs the one before it (cm, median of the readings), if any. */
export function targetCheck(date: string, weighIns: FlaggedWeighIn[], days: DayRow[], current: Target, stalledLifts: string[], c: Check,
  waist: { now: number; prev: number; date: string } | null = null, creatineSince: string | null = null): CheckResult {
  const end = addDays(date, -1);
  const from = addDays(end, -(c.windowDays - 1));
  const mid = addDays(from, 7);
  const cl = weighIns.filter((w) => clean(w) && w.date >= from && w.date <= end);
  const perWeek: [number, number] = [cl.filter((w) => w.date < mid).length, cl.filter((w) => w.date >= mid).length];
  const tr = trend(weighIns, end, c.windowDays);
  const logged = days.filter((d) => d.date >= from && d.date <= end && d.t.status === 'logged' && d.t.basis !== 'estimate');
  const intake = logged.length ? { kcal: r0(logged.reduce((s, d) => s + d.t.kcal, 0) / logged.length), days: logged.length } : null;
  const enough = perWeek[0] >= c.minCleanPerWeek && perWeek[1] >= c.minCleanPerWeek && !!tr;
  // Only from enough weigh-ins, and only when it could be real; otherwise the last good estimate stays.
  const kg = cl.length ? cl.reduce((s, w) => s + w.weight_kg, 0) / cl.length : null;
  const guess = intake && tr && enough && !creatineSince && steadyTrend(tr, c.kcalPerKg) ? r0(intake.kcal - (tr.perWeek * c.kcalPerKg) / 7) : null;
  const maintenance = believable(guess, kg) ? guess : null;
  const base = { trend: tr, cleanPerWeek: perWeek, intake, maintenance };

  if (!enough || !tr) {
    return { ...base, action: 'skip', proposed: null,
      reasons: [`Only ${perWeek[0]} and ${perWeek[1]} clean weigh-ins in the two weeks (need ${c.minCleanPerWeek} each): ${TOO_FEW}, target kept.`] };
  }
  const raise: string[] = [];
  if (tr.perWeek < c.raiseIfTrendBelow) raise.push(`losing ${f2(tr.perWeek)} kg/week, faster than ${c.raiseIfTrendBelow}`);
  if (stalledLifts.length) raise.push(`stalled for ${c.raiseIfStallWeeks} weeks: ${stalledLifts.join(', ')}`);
  const lower = tr.low > 0 ? [`gaining ${f2(tr.perWeek)} kg/week (likely ${f2(tr.low)} to ${f2(tr.high)}, above 0)`] : [];
  if (waist && c.lowerIfWaistUpCm !== null && waist.now - waist.prev >= c.lowerIfWaistUpCm - 1e-9) {
    lower.push(`waist up ${f2(waist.now - waist.prev).replace(/0$/, '')} cm (${waist.prev} to ${waist.now}, tape ${waist.date})`);
  }

  let action: CheckResult['action'] = 'keep';
  let reasons: string[];
  if (raise.length && lower.length) reasons = [`Mixed signals, target kept: ${[...raise, ...lower].join('; ')}.`];
  else if (raise.length) { action = 'raise'; reasons = [`+${c.stepKcal} kcal: ${raise.join('; ')}.`]; }
  else if (lower.length) { action = 'lower'; reasons = [`−${c.stepKcal} kcal: ${lower.join('; ')}.`]; }
  else reasons = [`Target kept: trend ${f2(tr.perWeek)} kg/week (likely ${f2(tr.low)} to ${f2(tr.high)}), no lift stalled for ${c.raiseIfStallWeeks} weeks.`];

  if (creatineSince && tr.perWeek > 0) reasons.push(`Creatine since ${creatineSince.slice(8)}/${creatineSince.slice(5, 7)}: up to about 1 kg of the gain can be water.`);

  const step = action === 'raise' ? c.stepKcal : action === 'lower' ? -c.stepKcal : 0;
  const { id: _i, start_date: _s, reason: _r, ...keep } = current;
  const proposed = {
    ...keep,
    kcal: current.kcal + step, kcal_low: current.kcal_low + step, kcal_high: current.kcal_high + step,
    net_carbs: current.net_carbs !== null ? r0(current.net_carbs + step / 4) : current.net_carbs,
    maintenance: maintenance ?? current.maintenance ?? null,
  };
  return { ...base, action, reasons, proposed };
}

/** After a party day: weight on the next 3 mornings vs the clean 7-day average before, and sleep vs the 30 nights before. */
export function partyEffect(date: string, weighIns: FlaggedWeighIn[], sleep: { date: string; sleep_h: number | null }[], partyDates: string[], days = 3) {
  const after = (d: string) => d > date && d <= addDays(date, days);
  const before = weighIns.filter((w) => clean(w) && w.date <= date && w.date > addDays(date, -7)).map((w) => w.weight_kg);
  const next = weighIns.filter((w) => after(w.date)).map((w) => w.weight_kg);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  // A morning is affected by a party on any of the `days` nights before it.
  const affected = (d: string) => partyDates.some((p) => d > p && d <= addDays(p, days));
  const normal = sleep.filter((r) => r.sleep_h !== null && r.date <= date && r.date > addDays(date, -30) && !affected(r.date)).map((r) => r.sleep_h!);
  const nights = sleep.filter((r) => r.sleep_h !== null && after(r.date)).map((r) => r.sleep_h!);
  const wb = mean(before), wn = mean(next), sn = mean(normal), sa = mean(nights);
  return {
    weightChange: wb !== null && wn !== null ? Math.round((wn - wb) * 10) / 10 : null,
    sleepChange: sn !== null && sa !== null ? Math.round((sa - sn) * 10) / 10 : null,
  };
}
