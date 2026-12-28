// Puts sessions, mornings, cardio and food together for the round 3 models (src/rules/model.ts, freshness.ts).
import type { Settings } from '../config/defaults';
import type { TrainingData } from './training';
import type { BodyData } from './body';
import type { Cardio } from './bodylog';
import { byExercise } from './stats';
import type { SoreLift } from '../rules/sore';
import { verdictFor, hadAlcohol } from '../rules/recovery';
import { muscleWeights, sessionE1rm } from '../rules/stats';
import { muscleFreshness, personalScale, WINDOW_HOURS, type FreshSession, type Outing } from '../rules/freshness';
import { cardioFresh, cardioLeft, learnCardio, PLAIN, type AfterCardio, type CardioFactor, type LoadCtx } from '../rules/cardioload';
import { ownHrMax } from '../rules/cardiofit';
import { restHr } from './cardioplan';
import { dropOff, effortFactor } from '../rules/rest';
import { accuracy, type Accuracy, formBySession, ridge, expectedStrength, ownScoreWeights, sleepDebt, STRENGTH_KEYS, type Fit } from '../rules/model';

const endOf = (x: { ended_at?: string | null; started_at?: string | null; date: string }) => Date.parse(x.ended_at ?? x.started_at ?? `${x.date}T18:00:00`);
/** Lighter days: "2 short", reduced, deload or break sessions (their exclude reason says so). */
const easyReason = (r: string | null | undefined) => !!r && /short|reduc|deload|fewer|break/i.test(r);

/** Every lifting session and cardio row as muscle load. */
export function freshSessions(d: TrainingData, cardio: Cardio[], strain?: Map<string, { factor: number }>, ctx: LoadCtx = PLAIN): FreshSession[] {
  const exById = new Map(d.exercises.map((e) => [e.id, e]));
  const bySession = new Map<string, TrainingData['sets']>();
  for (const z of d.sets) (bySession.get(z.session_id) ?? bySession.set(z.session_id, []).get(z.session_id)!).push(z);
  const lift = d.sessions.map((x) => {
    const sets = bySession.get(x.id) ?? [];
    // Effort from rep drop-off per exercise (idea 47).
    const perEx = new Map<string, typeof sets>();
    for (const z of sets) (perEx.get(z.exercise_id) ?? perEx.set(z.exercise_id, []).get(z.exercise_id)!).push(z);
    const drops = [...perEx.values()].map((xs) => dropOff([...xs].sort((a, b) => a.set_number - b.set_number))).filter((v): v is number => v !== null);
    return { endedAt: endOf(x), easy: easyReason(x.exclude_reason), effort: Math.round(effortFactor(drops) * (strain?.get(x.id)?.factor ?? 1) * 100) / 100, sets: sets.map((z) => ({ exercise: exById.get(z.exercise_id) })) };
  });
  const car = cardio.map((c) => cardioFresh(c, ctx)).filter((c): c is FreshSession => c !== null);
  return [...lift, ...car];
}

/** Your heart-rate range and sex, for what cardio costs. */
export const loadCtx = (s: Settings, cardio: Cardio[], factors?: Record<string, number>): LoadCtx => ({
  max: ownHrMax(cardio.map((c) => c.hr_peak), s.profile.birthYear ? new Date().getFullYear() - s.profile.birthYear : null, s.profile.hrMax),
  rest: restHr(), sex: s.profile.sex, intervals: s.cardio.fourByFour.intervals, factors,
});

/**
 * Every lifting session per main muscle: strength against your usual (each exercise's e1RM ÷ its median within 28 days),
 * with the tiredness cardio had left in the muscle when it started. Adjusted and painful days don't count, nor days
 * where the muscle was still tired from lifting.
 */
export function afterCardio(d: TrainingData, cardio: Cardio[], s: Settings): AfterCardio[] {
  const ctx = loadCtx(s, cardio), car = freshSessions({ ...d, sessions: [], sets: [] }, cardio, undefined, ctx), lift = freshSessions(d, [], undefined, ctx);
  const maxReps = s.training.maxRepsForProjection, exById = new Map(d.exercises.map((e) => [e.id, e])), sess = new Map(d.sessions.map((x) => [x.id, x]));
  const acc = new Map<string, { id: string; muscle: string; v: number[] }>();
  for (const [exId, list] of byExercise(d, s.training.sore)) {
    const ex = exById.get(exId);
    if (!ex?.muscle) continue;
    const pts = list.filter((g) => g.counted).map((g) => ({ id: g.id, t: Date.parse(g.date), e: sessionE1rm(ex, g.sets, maxReps, null) })).filter((p) => p.e > 0);
    for (const p of pts) {
      const near = pts.filter((q) => Math.abs(q.t - p.t) <= 28 * 864e5).map((q) => q.e).sort((a, b) => a - b);
      if (near.length < 3) continue;
      const k = `${p.id} ${ex.muscle}`, a = acc.get(k) ?? { id: p.id, muscle: ex.muscle, v: [] };
      const mid = near.length >> 1, med = near.length % 2 ? near[mid] : (near[mid - 1] + near[mid]) / 2;
      a.v.push((p.e / med - 1) * 100); acc.set(k, a);
    }
  }
  return [...acc.values()].flatMap(({ id, muscle, v }) => {
    const x = sess.get(id)!, at = Date.parse(x.started_at ?? `${x.date}T17:00:00`);
    if ((freshAt(lift, at, {})[muscle] ?? 100) < 70) return [];
    return [{ date: x.date, muscle, left: cardioLeft(car, muscle, at), strength: v.reduce((a, b) => a + b, 0) / v.length }];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/** Your own cost of cardio per muscle, and what the recovery model needs for it. */
export function cardioCost(d: TrainingData, cardio: Cardio[], s: Settings): { rows: AfterCardio[]; learned: CardioFactor[]; ctx: LoadCtx } {
  const rows = afterCardio(d, cardio, s), learned = learnCardio(rows);
  return { rows, learned, ctx: loadCtx(s, cardio, Object.fromEntries(learned.map((l) => [l.muscle, l.factor]))) };
}

/** Your own recovery speed per muscle (see personalScale). `car`: cardio, so lifts done with cardio in the muscle are left out. */
export function ownScales(d: TrainingData, maxReps: number, sore?: SoreLift[], car: FreshSession[] = []) {
  const exById = new Map(d.exercises.map((e) => [e.id, e]));
  const sessById = new Map(d.sessions.map((x) => [x.id, x]));
  const outings: Outing[] = [];
  const load = new Map<string, number>(); // sets per session and main muscle
  for (const z of d.sets) { const k = `${z.session_id} ${exById.get(z.exercise_id)?.muscle}`; load.set(k, (load.get(k) ?? 0) + 1); }
  for (const [exId, list] of byExercise(d, sore)) {
    const ex = exById.get(exId);
    if (!ex?.muscle) continue;
    for (const g of list) {
      const row = sessById.get(g.id);
      if (!row) continue;
      outings.push({ exerciseId: exId, muscle: ex.muscle, at: endOf(row), cardio: cardioLeft(car, ex.muscle, Date.parse(row.started_at ?? `${row.date}T17:00:00`)) >= 0.1, e1rm: sessionE1rm(ex, g.sets, maxReps, null), counted: g.counted,
        load: load.get(`${row.id} ${ex.muscle}`) ?? 0 });
    }
  }
  return personalScale(outings);
}

/** Muscle recovery at `at` from everything before it. */
export function freshAt(all: FreshSession[], at: number, scales: Record<string, number>) {
  const since = at - WINDOW_HOURS * 3600000;
  return muscleFreshness(all.filter((x) => x.endedAt < at && x.endedAt >= since), at, scales);
}

/** Mean recovery (%) of the main muscles of these exercises; 100 for muscles not in the map. */
export function freshOf(fresh: Record<string, number>, exercises: (Parameters<typeof muscleWeights>[0])[]): number | null {
  const ms = [...new Set(exercises.flatMap((e) => muscleWeights(e).filter(([, w]) => w === 1).map(([m]) => m)))];
  return ms.length ? ms.reduce((a, m) => a + (fresh[m] ?? 100), 0) / ms.length : null;
}

export interface Model {
  scales: Record<string, number>;
  learned: [string, { scale: number; pairs: number }][];
  /** What cardio costs you per muscle, learned from your lifts after it. */
  cardio: CardioFactor[];
  fresh: Record<string, number>;
  /** Null too when the last predictions were no better than guessing (see accuracy). */
  expected: ReturnType<typeof expectedStrength>;
  accuracy: Accuracy | null;
  weights: ReturnType<typeof ownScoreWeights>;
  debt: number | null;
  /** The strength model and its inputs for any day, time and exercises (for the morning notification). */
  fit: Fit | null;
  features: (date: string, at: number, exIds: string[]) => Record<string, number | null>;
  /** The sessions the strength model learned from (for the monthly report). */
  rows: { id: string; date: string; x: Record<string, number | null>; formPct: number }[];
}

/**
 * The strength model split for the server: the part from everything except the recovery score and sleep (known
 * now), and those two effects, which notify_tick fills in with the morning's own score and sleep.
 */
export function briefModel(fit: Fit | null, x: Record<string, number | null>, goal: number) {
  if (!fit || !fit.coef.score) return null;
  let rest = 0;
  for (const [k, c] of Object.entries(fit.coef)) if (k !== 'score' && k !== 'sleep' && x[k] !== null && x[k] !== undefined) rest += c.b * (x[k]! - c.mean);
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return { rest: r(rest), bScore: r(fit.coef.score.b), mScore: r(fit.coef.score.mean), bSleep: r(fit.coef.sleep?.b ?? 0), mSleep: r(fit.coef.sleep?.mean ?? 0), goal };
}

/**
 * The round 3 models from everything loaded: muscle recovery now (with cardio and your own speeds), expected
 * strength for a session now on `plannedExercises`, your own score weights, and tonight's sleep debt.
 */
export function buildModel(d: TrainingData, b: BodyData | null, cardio: Cardio[], s: Settings, today: string, now: number, planned: string[], strain?: Map<string, { factor: number }>): Model {
  const cost = cardioCost(d, cardio, s);
  const all = freshSessions(d, cardio, strain, cost.ctx);
  const own = ownScales(d, s.training.maxRepsForProjection, s.training.sore, all.filter((x) => x.loads));
  const scales = Object.fromEntries(Object.entries(own).map(([m, v]) => [m, v.scale]));
  const fresh = freshAt(all, now, scales);
  const exById = new Map(d.exercises.map((e) => [e.id, e]));
  const goal = s.recovery.sleepTargetH;
  const ctx = { trips: b?.trips ?? [], partyDates: b?.partyDates ?? [] };
  const rec = b?.recovery ?? [];
  const recBy = new Map(rec.map((r) => [r.date, r]));
  const verdicts = new Map<string, ReturnType<typeof verdictFor>>();
  const v = (date: string) => { let x = verdicts.get(date); if (!x) { x = verdictFor(rec, date, ctx, s.recovery); verdicts.set(date, x); } return x; };

  const dates = [...new Set(d.sessions.map((x) => x.date))].sort();
  const lastBefore = (date: string) => { let p: string | null = null; for (const x of dates) { if (x >= date) break; p = x; } return p; };
  const features = (date: string, at: number, exIds: string[]) => {
    const vd = b ? v(date) : null;
    const row = recBy.get(date);
    const prev = lastBefore(date);
    return {
      score: vd?.score ?? null,
      sleep: row?.sleep_h ? row.sleep_h - goal : null,
      debt: b ? sleepDebt(rec, date, goal) : null,
      fresh: freshOf(freshAt(all, at, scales), exIds.map((id) => exById.get(id))),
      alcohol: b ? Number(hadAlcohol(date, ctx, row ?? null)) : null,
      off: prev ? Math.min(4, (Date.parse(date) - Date.parse(prev)) / 864e5) : null,
    };
  };

  const form = formBySession(byExercise(d, s.training.sore), d.exercises, s.training.maxRepsForProjection, null);
  const rows: { id: string; date: string; x: Record<string, number | null>; y: number }[] = [];
  const scoreRows: { hrv?: number; restingHr?: number; sleep?: number; form: number }[] = [];
  for (const x of d.sessions) {
    const f = form.get(x.id);
    if (f === undefined || x.exclude_reason) continue; // adjusted days are planned lighter: not a fair read
    const at = Date.parse(x.started_at ?? `${x.date}T17:00:00`);
    const exIds = [...new Set(d.sets.filter((z) => z.session_id === x.id).map((z) => z.exercise_id))];
    rows.push({ id: x.id, date: x.date, x: features(x.date, at, exIds), y: (f - 1) * 100 });
    if (b) { const p = v(x.date).parts; scoreRows.push({ ...p, form: f }); }
  }
  const fit = ridge(rows, [...STRENGTH_KEYS]);
  const acc = accuracy(rows);
  return {
    scales, learned: Object.entries(own).filter(([, x]) => Math.abs(x.scale - 1) >= 0.05), cardio: cost.learned,
    fresh, accuracy: acc,
    expected: planned.length && acc?.better !== false ? expectedStrength(fit, features(today, now, planned)) : null,
    weights: ownScoreWeights(scoreRows),
    debt: b ? sleepDebt(rec, today, goal) : null,
    fit, features, rows: rows.map((r) => ({ id: r.id, date: r.date, x: r.x, formPct: r.y })),
  };
}

