// Puts the loaded data together for the Tips rules (src/rules/tips.ts), and keeps "Not now" on the phone.
import { useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import type { TrainingData } from './training';
import { bodyweightToday } from './training';
import type { BodyData } from './body';
import type { FoodData } from './food';
import type { BodyLog } from './bodylog';
import { byExercise } from './stats';
import { suggestedDay } from './plan';
import { cardioPlanFor } from './cardioplan';
import { addDays, localDate } from '../lib/dates';
import { dayTotals } from '../rules/nutrition';
import { believable, steadyTrend } from '../rules/target';
import { flagWeighIns, cleanAverage } from '../rules/weight';
import { verdictFor } from '../rules/recovery';
import { actionDone } from '../rules/scorecard';
import { median } from '../rules/checkin';
import { weekStart } from '../rules/stats';
import { buildTips, type Tip } from '../rules/tips';
import type { TapePoint } from '../rules/links';
import { buildModel, cardioCost, freshSessions, freshAt, ownScales } from './model';
import { muscleWeights, series, sessionE1rm, change } from '../rules/stats';
import { trend } from '../rules/weight';
import { watchEnergy, watchCalibration, burnOnDay, watchMinutesWeek, daylightWeek } from '../rules/fitness';
import { srpeWeek } from '../rules/strain';
import { pumpByMuscle, feelVsScore } from '../rules/feedback';
import { fibreSaltDay } from '../rules/fibresalt';
import { targetFor, mealTimes, eatenMinutes } from '../rules/nutrition';
import { trainingBurn, cutTooFast, foodPatterns, learnedKcalPerKg, maintenanceRange, setsByResponse, type FoodDay, type MuscleResponse } from '../rules/links3';
import { creatineStart, scores } from '../rules/links';
import { openPain } from './pain';
import { balanceAt, balanceReview, tapesOf } from './strengthbalance';
import { injuredBy } from './coachday';
import { phoneInjuries } from './coach';
import { reviewWindow } from '../rules/strengthbalance';

/** Muscles of the program lifts that an active injury or a sore lift keeps out (idea 160). */
export function restingMuscles(s: Settings, t: TrainingData, injuries = phoneInjuries()): string[] {
  const asked = new Set(openPain(t, s, injuries).map((x) => x.exerciseId)); // painful last time and not answered yet (idea 174)
  const sore = new Set((s.training.sore ?? []).filter((x) => !x.backFrom).map((x) => x.exerciseId));
  const exs = t.slots.filter((x) => !x.backup_for).map((x) => t.exercises.find((e) => e.id === x.exercise_id));
  return [...new Set(exs.filter((e) => e && (sore.has(e.id) || asked.has(e.id) || injuredBy(e, injuries) !== null)).map((e) => e!.muscle).filter((m): m is string => !!m))];
}

export function tipsFrom(s: Settings, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null): Tip[] {
  const today = localDate();
  const ctx = { trips: b?.trips ?? [], partyDates: b?.partyDates ?? [] };
  const weighIns = b ? flagWeighIns(b.weighIns, b.trips, s.body) : [];
  const avg = cleanAverage(weighIns, today, s.body).avg;
  const bw = avg !== null ? Math.round(avg * 10) / 10 : bodyweightToday(t);
  let food = null;
  if (f) {
    const byDate = new Map(f.days.map((x) => [x.date, x]));
    const days = [];
    const byDay = new Map<string, typeof f.entries>();
    for (const e of f.entries) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
    for (let d = addDays(today, -30); d <= today; d = addDays(d, 1)) days.push({ date: d, t: dayTotals(d, today, f.entries, byDate.get(d) ?? null, s.nutrition), fs: fibreSaltDay(byDay.get(d) ?? []) });
    food = { entries: f.entries.map((e) => ({ date: e.date, meal: e.meal, protein: e.protein })), days, targets: f.targets, creatine: f.days.filter((x) => x.creatine).map((x) => x.date) };
  }
  const ready = !!log?.ready;
  const cp = cardioPlanFor(s, t, b, log);
  const checkins: TapePoint[] = ready ? log!.checkins.filter((c) => !c.skipped).map((c) => {
    const waist = median(log!.measurements.filter((m) => m.checkin_id === c.id && m.site === 'waist').map((m) => m.value_cm));
    return { date: c.date, weight: c.weight_kg, waist, bf: c.navy_bf };
  }) : [];
  const monday = weekStart(today);
  const r3 = round3(s, t, b, f, log, today, bw, checkins);
  const rw = reviewWindow(today);
  const tapes = tapesOf(log);
  const balance = { now: balanceAt(t, s, today, bw, tapes), review: rw ? balanceReview(t, s, rw.month, rw.to, bw, ctx.trips, tapes) : null };
  return buildTips({
    r3, balance, resting: restingMuscles(s, t),
    today, s,
    verdict: b ? verdictFor(b.recovery, today, ctx, s.recovery) : null,
    recovery: b?.recovery ?? [], ctx, weighIns, bw,
    sessions: t.sessions, sets: t.sets, slots: t.slots, exercises: t.exercises, perExercise: byExercise(t, s.training.sore),
    food,
    steps: log?.steps ?? [],
    cardio: ready ? log!.cardio : [],
    checkins,
    vo2: ready ? log!.vo2 : [],
    cardioToday: cp?.today === 'hard' ? cp.text : null,
    nextDay: t.slots.length ? suggestedDay(t, s).dayType : null,
    weekActions: ready ? log!.actions.filter((a) => a.week_start === monday && a.origin === 'rule' && a.done === null
      && actionDone(a.text, { monday, today, cardio: log!.cardio, checkins: log!.checkins, targets: f?.targets ?? [], s }) !== true).sort((a, c) => a.position - c.position).map((a) => a.text) : [],
  });
}

const KEY = 'gym:tips-snoozed';
function readSnoozed(): Record<string, string> { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }

/** "Not now": tip id -> hidden until this date. Old entries are dropped on write. */
export function useSnoozed(days: number): [Record<string, string>, (id: string) => void, (id: string) => void] {
  const [m, setM] = useState(readSnoozed());
  const write = (x: Record<string, string>) => {
    const today = localDate();
    const keep = Object.fromEntries(Object.entries(x).filter(([, until]) => until > today));
    localStorage.setItem(KEY, JSON.stringify(keep)); setM(keep);
  };
  return [m, (id) => write({ ...m, [id]: addDays(localDate(), days) }), (id) => { const n = { ...m }; delete n[id]; write(n); }];
}

/** How each main muscle of the program did over the last 4 weeks: sets, strength, recovery before sessions, pump. */
export function responses(t: TrainingData, s: Settings, cardio: BodyLog['cardio'], today: string, bw: number | null): MuscleResponse[] {
  const per = byExercise(t, s.training.sore);
  const progEx = [...new Set(t.slots.filter((x) => !x.backup_for && !x.abs_rotation).map((x) => x.exercise_id))];
  const all = freshSessions(t, cardio, undefined, cardioCost(t, cardio, s).ctx);
  const scales = Object.fromEntries(Object.entries(ownScales(t, s.training.maxRepsForProjection, undefined, all.filter((x) => x.loads))).map(([m, v]) => [m, v.scale]));
  const from = addDays(today, -28);
  const exById = new Map(t.exercises.map((e) => [e.id, e]));
  const muscles = [...new Set(progEx.map((id) => exById.get(id)?.muscle).filter((m): m is string => !!m && m !== 'abs'))];
  const pumps = pumpByMuscle(t.sessions, (id) => exById.get(id)?.muscle ?? null, from);
  return muscles.map((m) => {
    const recent = t.sessions.filter((x) => x.date >= from && x.date < today);
    let sets = 0; const fr: number[] = [];
    for (const x of recent) {
      const ss = t.sets.filter((z) => z.session_id === x.id);
      const load = ss.reduce((a, z) => a + (muscleWeights(exById.get(z.exercise_id)).find(([k]) => k === m)?.[1] ?? 0), 0);
      sets += load;
      if (ss.some((z) => exById.get(z.exercise_id)?.muscle === m)) fr.push(freshAt(all, Date.parse(x.started_at ?? `${x.date}T17:00:00`), scales)[m] ?? 100);
    }
    const pcts = progEx.filter((id) => exById.get(id)?.muscle === m).map((id) => change(series(exById.get(id)!, per.get(id) ?? [], s.training.maxRepsForProjection, bw), from)?.pct).filter((x): x is number => x !== undefined);
    return { muscle: m, pump: pumps.get(m)?.avg ?? null, setsPerWeek: Math.round((sets / 4) * 10) / 10, progressPct: pcts.length ? Math.round((pcts.reduce((a, x) => a + x, 0) / pcts.length) * 1000) / 10 : null, freshBefore: fr.length ? fr.reduce((a, x) => a + x, 0) / fr.length : null };
  });
}

export type Round3 = ReturnType<typeof round3>;

/** Inputs for the round 3 tips (0.43.0): your own score weights, cut speed vs strength, food patterns, sets by response, burn, kcal per kg. */
function round3(s: Settings, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null, today: string, bw: number | null, checkins: TapePoint[]) {
  const cardio = log?.ready ? log.cardio : [];
  const model = buildModel(t, b, cardio, s, today, Date.now(), []);
  const kg = bw ?? 80;
  const age = s.profile.birthYear ? Number(today.slice(0, 4)) - s.profile.birthYear : null;
  const burn = trainingBurn(t.sessions, cardio, kg, age, s.profile.sex, addDays(today, -7), addDays(today, -1));

  // Cut speed vs strength: program lifts, best e1RM 2-4 weeks ago vs the last 2 weeks.
  const per = byExercise(t, s.training.sore);
  const progEx = [...new Set(t.slots.filter((x) => !x.backup_for && !x.abs_rotation).map((x) => x.exercise_id))];
  const lifts = progEx.map((id) => {
    const ex = t.exercises.find((e) => e.id === id);
    const ss = per.get(id) ?? [];
    if (!ex) return null;
    const best = (from: string, to: string) => Math.max(0, ...ss.filter((x) => x.counted && x.date >= from && x.date < to).map((x) => sessionE1rm(ex, x.sets, s.training.maxRepsForProjection, bw)));
    return { before: best(addDays(today, -28), addDays(today, -14)), now: best(addDays(today, -14), addDays(today, 1)) };
  }).filter((x): x is { before: number; now: number } => !!x && x.before > 0 && x.now > 0);
  const ws = b ? flagWeighIns(b.weighIns, b.trips, s.body) : [];
  const tr = trend(ws, today);
  const cut = cutTooFast(tr?.perWeek ?? null, bw, lifts);

  // Food patterns and maintenance range (complete days of the last 60).
  let foodPat = null, range = null, unclear: { low: number; high: number; days: number; why: 'creatine' | 'spread' } | null = null;
  let fullDates: string[] = [];
  if (f && b) {
    const byDate = new Map(f.days.map((x) => [x.date, x]));
    const days: FoodDay[] = [];
    const usualTimes = mealTimes(f.entries, s.nutrition.meals, today);
    for (let d = addDays(today, -60); d < today; d = addDays(d, 1)) {
      const tt = dayTotals(d, today, f.entries, byDate.get(d) ?? null, s.nutrition);
      const late = f.entries.filter((e) => e.date === d && (eatenMinutes(e, usualTimes) ?? 0) >= 21 * 60).reduce((a, e) => a + (e.kcal ?? 0), 0);
      days.push({ date: d, kcal: tt.kcal, carbs: tt.carbs, lateKcal: late, complete: tt.status === 'logged' && tt.basis === 'entries' });
    }
    const target = targetFor(today, f.targets);
    const ctx = { trips: b.trips, partyDates: b.partyDates };
    foodPat = foodPatterns(days, scores(b.recovery, ctx, s.recovery, addDays(today, -60), today), target?.maintenance ?? null);
    const full = days.filter((d) => d.complete && d.date >= addDays(today, -14));
    fullDates = full.map((d) => d.date);
    if (tr && full.length >= 7) {
      const r = maintenanceRange(full.reduce((a, d) => a + d.kcal, 0) / full.length, tr, s.nutrition.targetCheck.kcalPerKg);
      const water = creatineStart(f.days.filter((x) => x.creatine).map((x) => x.date), today, s.tips.creatineWaterDays);
      // Creatine water or a jumpy trend: say so instead of a number (idea 172).
      if (water || !steadyTrend(tr, s.nutrition.targetCheck.kcalPerKg)) unclear = { low: r.low, high: r.high, days: full.length, why: water ? 'creatine' : 'spread' };
      else if (believable(r.mid, bw)) range = r;
    }
  }

  // Learned kcal per kg from the last two tape check-ins with body fat.
  const tapes = checkins.filter((c) => c.bf !== null && c.weight !== null);
  const kpk = tapes.length >= 2 ? learnedKcalPerKg(tapes[tapes.length - 2], tapes[tapes.length - 1], 7700) : null;

  // Sets tuned by response: per main muscle of the program, the last 4 weeks.
  const exById = new Map(t.exercises.map((e) => [e.id, e]));
  const resp = responses(t, s, cardio, today, bw);
  const setsAdvice = setsByResponse(resp).map((a) => {
    const mine = t.slots.filter((x) => !x.backup_for && !x.abs_rotation && exById.get(x.exercise_id)?.muscle === a.muscle);
    const slot = a.change > 0 ? mine.filter((x) => x.sets < 5).sort((p, q) => p.sets - q.sets)[0] : mine.filter((x) => x.sets > 2).sort((p, q) => q.sets - p.sets)[0];
    return slot ? { ...a, slotId: slot.id, exercise: exById.get(slot.exercise_id)?.name ?? '?', from: slot.sets, to: slot.sets + a.change } : null;
  }).filter((x): x is NonNullable<typeof x> => !!x);

  const daily = b?.daily ?? [];
  const watchWeek = watchEnergy(daily, addDays(today, -7), addDays(today, -1));
  const watch14 = watchEnergy(daily, addDays(today, -14), addDays(today, -1));
  // 17 Dec: the Watch's calorie error from your own maintenance, Watch exercise minutes, daylight, session RPE load.
  const calib = range ? watchCalibration(daily, fullDates, range.mid) : null;
  const burnYesterday = calib ? burnOnDay(daily, addDays(today, -1), calib.factor) : null;
  const watchMin = watchMinutesWeek(daily, today);
  const daylight = daylightWeek(daily, today);
  const srpe = srpeWeek(t.sessions.filter((x) => x.rpe != null && x.started_at && x.ended_at).map((x) => ({
    date: x.date, load: Number(x.rpe) * Math.min(240, Math.max(0, (Date.parse(x.ended_at!) - Date.parse(x.started_at!)) / 60000)) })), addDays(today, -1), addDays);
  // Idea 76: your feeling against the score, on sessions where you answered.
  const recBy = new Map((b?.recovery ?? []).map((r) => [r.date, r]));
  const feel = feelVsScore(model.rows.map((r) => ({ feel: recBy.get(r.date)?.feel ?? null, score: r.x.score ?? null, formPct: r.formPct })));
  return { feel, weights: model.weights, debt: model.debt, burn: { total: burn.total, days: burn.days.size }, watchWeek, watch14, cut, foodPat, range, unclear, kpk, setsAdvice,
    calib, burnYesterday, watchMin, daylight, srpe };
}
