// Monthly report (idea 54): one month of training, body, food, sleep and what moved your sessions,
// put together from the loaded data. Pure: no database, no clock (today is passed in).
import type { Settings } from '../config/defaults';
import { bodyweightToday, type TrainingData } from './training';
import type { BodyData } from './body';
import type { FoodData } from './food';
import type { BodyLog } from './bodylog';
import { siteValues } from './bodylog';
import { byExercise } from './stats';
import { buildModel } from './model';
import { addDays } from '../lib/dates';
import { series } from '../rules/stats';
import { flagWeighIns, cleanAverage, trend } from '../rules/weight';
import { verdictFor } from '../rules/recovery';
import { dayTotals, targetFor } from '../rules/nutrition';
import { cycledTargetOn } from '../rules/food5';
import { adherence } from '../rules/target';
import { monthRange, yearRange, monthsOf, liftChange, bestWeek, drivers, avg, type MonthRange, type MonthStat, type LiftChange, type BestWeek, type Driver } from '../rules/report';
import { supabase } from '../lib/supabase';
import { NUTRIENTS } from '../rules/nutrition';
import { balanceReview, tapesOf, type BalanceReview } from './strengthbalance';

export interface MonthReport {
  range: MonthRange;
  training: { sessions: number; byType: [string, number][]; sets: number; volume: number; minutes: number | null; bests: number; formPct: number | null };
  lifts: LiftChange[];
  weight: { start: number | null; end: number | null; change: number | null; perWeek: number | null; weighIns: number } | null;
  waist: { start: number; end: number; change: number; since: string; bf: number | null } | null;
  food: { days: number; kcal: number; protein: number; carbs: number | null; fat: number | null; on: number; rated: number; target: { kcal: number; protein: number } | null } | null;
  sleep: { nights: number; hours: number | null; short: number; hrv: number | null; rhr: number | null; score: number | null } | null;
  cardio: { sessions: number; minutes: number };
  steps: number | null;
  best: BestWeek | null;
  helped: Driver[];
  held: Driver[];
  /** Strength balance at the end of the month, its last 6 months and the suggested program change (months only). */
  balance?: BalanceReview | null;
  /** Year in review only: sessions and strength per month, and the best month. */
  months?: MonthStat[];
  bestMonth?: MonthStat | null;
  /** First day with any weigh-in, sleep or food data in the period (they may start later than the period). */
  dataFrom?: { weight: string | null; sleep: string | null; food: string | null };
}

const DAY: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };

export function monthReport(month: string, today: string, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null, s: Settings): MonthReport {
  return periodReport(monthRange(month, today), today, t, b, f, log, s);
}

/** Year in review (idea 83): the same report over a whole year, plus each month and the best one. */
export function yearReport(year: string, today: string, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null, s: Settings): MonthReport {
  return periodReport(yearRange(year, today), today, t, b, f, log, s);
}

function periodReport(range: MonthRange, today: string, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null, s: Settings): MonthReport {
  const { from, to } = range;
  const inMonth = (d: string) => d >= from && d <= to;
  const maxReps = s.training.maxRepsForProjection;
  const bw = bodyweightToday(t);

  // Training.
  const sessions = t.sessions.filter((x) => inMonth(x.date));
  const ids = new Set(sessions.map((x) => x.id));
  const sets = t.sets.filter((x) => ids.has(x.session_id));
  const types = new Map<string, number>();
  for (const x of sessions) types.set(DAY[x.day_type] ?? x.day_type, (types.get(DAY[x.day_type] ?? x.day_type) ?? 0) + 1);
  const mins = sessions.map((x) => (x.started_at && x.ended_at ? (Date.parse(x.ended_at) - Date.parse(x.started_at)) / 60000 : null)).filter((m) => m !== null && m > 0 && m < 400);

  const per = byExercise(t, s.training.sore);
  const lifts: LiftChange[] = [];
  let bests = 0;
  const active = new Set(t.slots.filter((x) => !x.backup_for).map((x) => x.exercise_id));
  for (const ex of t.exercises) {
    const pts = series(ex, (per.get(ex.id) ?? []).filter((x) => x.counted), maxReps, bw);
    let top = 0;
    for (const p of pts) {
      if (inMonth(p.date) && top > 0 && p.value > top * 1.001) bests++;
      if (p.date <= to) top = Math.max(top, p.value);
    }
    if (!active.has(ex.id) && !pts.some((p) => inMonth(p.date))) continue;
    const c = liftChange(ex.name, pts, from, to);
    if (c) lifts.push(c);
  }
  lifts.sort((a, c) => c.pct - a.pct);
  // A year has many lifts: keep the 15 you did most (6+ sessions), best change first.
  if (range.kind === 'year') {
    const top = new Set([...lifts].filter((l) => l.sessions >= 6).sort((a, c) => c.sessions - a.sessions).slice(0, 15).map((l) => l.name));
    lifts.splice(0, lifts.length, ...lifts.filter((l) => top.has(l.name)));
  }

  const cardioRows = log?.ready ? log.cardio : [];
  const model = buildModel(t, b, cardioRows, s, to, Date.parse(`${to}T23:00:00`), []);
  const formRows = model.rows.filter((r) => inMonth(r.date));
  const form = new Map(formRows.map((r) => [r.id, r.formPct]));
  const formed = sessions.map((x) => ({ date: x.date, formPct: form.get(x.id) ?? null }));
  const best = bestWeek(formed, from, to);
  const year = range.kind === 'year' ? monthsOf(formed, from, to) : null;
  const dr = drivers(model.fit, model.rows, from, to);

  // Weight: clean 7-day average before the month against the one at its end.
  let weight: MonthReport['weight'] = null;
  if (b) {
    const fl = flagWeighIns(b.weighIns, b.trips, s.body);
    const n = fl.filter((w) => inMonth(w.date)).length;
    if (n) {
      const start = cleanAverage(fl, addDays(from, -1), s.body).avg ?? cleanAverage(fl, addDays(from, 6), s.body).avg;
      const end = cleanAverage(fl, to, s.body).avg;
      const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
      const tr = trend(fl, to, Math.max(days, 14));
      weight = { start, end, change: start !== null && end !== null ? end - start : null, perWeek: tr?.perWeek ?? null, weighIns: n };
    }
  }

  // Waist: the last tape before the month (within 5 weeks) or the month's first, against the month's last.
  let waist: MonthReport['waist'] = null;
  if (log?.ready) {
    const tapes = log.checkins.filter((c) => !c.skipped && c.date <= to && c.date >= addDays(from, -35)).sort((a, c) => a.date.localeCompare(c.date))
      .map((c) => ({ date: c.date, w: siteValues(log.measurements, c.id).get('waist'), bf: c.navy_bf })).filter((x) => x.w !== undefined);
    const last = tapes.filter((x) => inMonth(x.date)).at(-1);
    const first = tapes.filter((x) => x.date < from).at(-1) ?? tapes.find((x) => inMonth(x.date));
    if (last && first && first.date !== last.date) waist = { start: first.w!, end: last.w!, change: Math.round((last.w! - first.w!) * 10) / 10, since: first.date, bf: last.bf ?? null };
    else if (last) waist = { start: last.w!, end: last.w!, change: 0, since: last.date, bf: last.bf ?? null };
  }

  // Food: complete days only.
  let food: MonthReport['food'] = null;
  if (f) {
    const byDate = new Map(f.days.map((x) => [x.date, x]));
    const rows = [];
    for (let d = from; d <= to; d = addDays(d, 1)) rows.push({ date: d, t: dayTotals(d, today, f.entries, byDate.get(d) ?? null, s.nutrition) });
    const done = rows.filter((r) => r.t.status === 'logged' || r.t.status === 'estimated');
    const full = done.filter((r) => r.t.status === 'logged' && r.t.basis !== 'estimate');
    if (done.length) {
      const dates = t.sessions.map((q) => q.date);
      const a = adherence(rows, (d) => cycledTargetOn(d, f.targets, s.nutrition.cycling, dates));
      const tg = targetFor(to, f.targets);
      food = {
        days: done.length, kcal: Math.round(avg(done.map((r) => r.t.kcal))!), protein: Math.round(avg(done.map((r) => r.t.protein))!),
        carbs: full.length ? Math.round(avg(full.map((r) => r.t.carbs))!) : null, fat: full.length ? Math.round(avg(full.map((r) => r.t.fat))!) : null,
        on: a.on, rated: a.n, target: tg ? { kcal: tg.kcal, protein: tg.protein_floor } : null,
      };
    }
  }

  // Sleep and recovery.
  let sleep: MonthReport['sleep'] = null;
  if (b) {
    const mornings = b.recovery.filter((r) => inMonth(r.date));
    if (mornings.length) {
      const ctx = { trips: b.trips, partyDates: b.partyDates };
      const hrs = mornings.map((r) => r.sleep_h).filter((h): h is number => h !== null && h > 0);
      const sc = avg(mornings.map((r) => verdictFor(b.recovery, r.date, ctx, s.recovery).score));
      const hrv = avg(mornings.map((r) => (r.hrv_ms !== null && r.hrv_ms >= 5 && r.hrv_ms <= 250 ? r.hrv_ms : null)));
      const rhr = avg(mornings.map((r) => r.resting_hr));
      sleep = { nights: hrs.length, hours: avg(hrs), short: hrs.filter((h) => h < s.recovery.shortSleepH).length,
        hrv: hrv !== null ? Math.round(hrv) : null, rhr: rhr !== null ? Math.round(rhr) : null, score: sc !== null ? Math.round(sc) : null };
    }
  }

  const cardio = cardioRows.filter((c) => inMonth(c.date));
  const steps = avg((log?.steps ?? []).filter((x) => inMonth(x.date) && x.steps > 0).map((x) => x.steps));

  return {
    range,
    training: {
      sessions: sessions.length, byType: [...types], sets: sets.length,
      volume: Math.round(sets.reduce((a, x) => a + Math.max(0, x.weight) * x.reps, 0)),
      minutes: mins.length ? Math.round(avg(mins)!) : null, bests,
      formPct: formRows.length ? Math.round(avg(formRows.map((r) => r.formPct))! * 10) / 10 : null,
    },
    lifts, weight, waist, food, sleep,
    cardio: { sessions: cardio.length, minutes: Math.round(cardio.reduce((a, c) => a + (c.minutes ?? 0), 0)) },
    steps: steps !== null ? Math.round(steps) : null,
    best, helped: dr.helped, held: dr.held,
    ...(range.kind !== 'year' ? { balance: balanceReview(t, s, range.month, to, bw, b?.trips ?? [], tapesOf(log)) } : {}),
    ...(year ? {
      months: year.months, bestMonth: year.best,
      dataFrom: {
        weight: b?.weighIns.find((w) => inMonth(w.date))?.date ?? null,
        sleep: b?.recovery.find((r) => inMonth(r.date) && r.sleep_h)?.date ?? null,
        food: [...(f?.days ?? []).map((x) => x.date), ...(f?.entries ?? []).map((x) => x.date)].filter(inMonth).sort()[0] ?? null,
      },
    } : {}),
  };
}

/** Years with any training, weigh-in or food data, newest first (always includes this year). */
export function reportYears(today: string, t: TrainingData, b: BodyData | null, f: FoodData | null): string[] {
  return [...new Set(reportMonths(today, t, b, f).map((m) => m.slice(0, 4)))];
}

/**
 * The app keeps 180 days of weigh-ins and sleep and 60 of food on the phone. For a year in review, the rest of
 * the year is fetched once and laid under the loaded data (loaded rows win). Without a connection, the report
 * uses what is loaded and says from when each part starts.
 */
export async function withYearHistory(from: string, b: BodyData | null, f: FoodData | null): Promise<{ b: BodyData | null; f: FoodData | null }> {
  const sb = supabase;
  if (!sb) return { b, f };
  const firstB = b?.recovery[0]?.date ?? b?.weighIns[0]?.date ?? null;
  const firstF = [f?.days[0]?.date, f?.entries.map((e) => e.date).sort()[0]].filter(Boolean).sort()[0] ?? null;
  const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  try {
    let nb = b, nf = f;
    if (b && firstB && firstB > from) {
      const [w, r] = await Promise.all([
        sb.from('weigh_ins').select('id,date,measured_at,weight_kg,not_fasted,source').is('deleted_at', null).gte('date', from).lt('date', firstB).order('measured_at').limit(2000),
        sb.from('recovery_days').select('id,date,sleep_h,hrv_ms,resting_hr,alcohol,away,illness,soreness').is('deleted_at', null).gte('date', from).lt('date', firstB).order('date').limit(1000),
      ]);
      if (!w.error && !r.error) {
        const seenW = new Set(b.weighIns.map((x) => x.id));
        const seenR = new Set(b.recovery.map((x) => x.date));
        nb = {
          ...b,
          weighIns: [...(w.data ?? []).filter((x) => !seenW.has(x.id)).map((x) => ({ ...x, weight_kg: Number(x.weight_kg) })), ...b.weighIns]
            .sort((p, q) => p.measured_at.localeCompare(q.measured_at)),
          recovery: [...(r.data ?? []).filter((x) => !seenR.has(x.date)).map((x) => ({ ...x, sleep_h: num(x.sleep_h), hrv_ms: num(x.hrv_ms), resting_hr: num(x.resting_hr), soreness: num(x.soreness) })) as BodyData['recovery'], ...b.recovery]
            .sort((p, q) => p.date.localeCompare(q.date)),
        };
      }
    }
    if (f && firstF && firstF > from) {
      const cols = 'id,date,meal,eaten_at,food_id,batch_id,name,grams,serving_name,serving_qty,' + NUTRIENTS.join(',');
      const [d, e] = await Promise.all([
        sb.from('nutrition_days').select('id,date,status,kcal,protein,carbs,fat,carbs_are_total,vague,creatine,source').is('deleted_at', null).gte('date', from).lt('date', firstF).order('date').limit(1000),
        sb.from('food_entries').select(cols).is('deleted_at', null).gte('date', from).lt('date', firstF).order('date').limit(10000),
      ]);
      if (!d.error && !e.error) {
        const seenD = new Set(f.days.map((x) => x.date));
        const seenE = new Set(f.entries.map((x) => x.id));
        const nut = (x: Record<string, unknown>) => Object.fromEntries(NUTRIENTS.map((k) => [k, num(x[k])]));
        nf = {
          ...f,
          days: [...(d.data ?? []).filter((x) => !seenD.has(x.date)).map((x) => ({ ...x, kcal: num(x.kcal), protein: num(x.protein), carbs: num(x.carbs), fat: num(x.fat) })) as FoodData['days'], ...f.days]
            .sort((p, q) => p.date.localeCompare(q.date)),
          entries: [...((e.data ?? []) as unknown as Record<string, unknown>[]).filter((x) => !seenE.has(x.id as string))
            .map((x) => ({ ...x, ...nut(x), grams: num(x.grams), serving_qty: num(x.serving_qty) })) as FoodData['entries'], ...f.entries],
        };
      }
    }
    return { b: nb, f: nf };
  } catch { return { b, f }; }
}

/** Months that have any training, weigh-in or food data, newest first (always includes this month). */
export function reportMonths(today: string, t: TrainingData, b: BodyData | null, f: FoodData | null): string[] {
  const ms = new Set<string>([today.slice(0, 7)]);
  for (const x of t.sessions) ms.add(x.date.slice(0, 7));
  for (const x of b?.weighIns ?? []) ms.add(x.date.slice(0, 7));
  for (const x of f?.days ?? []) ms.add(x.date.slice(0, 7));
  return [...ms].filter((m) => m <= today.slice(0, 7)).sort().reverse();
}
