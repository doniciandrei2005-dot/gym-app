// The app's own numbers for the Claude coach (idea 1, 3, 4 of the coach list). The app works these out when Today
// opens and saves them in coach_snapshots (migration 0034), so the coach reads the same score, verdict, e1RM, stalls,
// next session and tips you see instead of guessing the maths. Saved only while a coach address is on.
import type { Settings } from '../config/defaults';
import { APP_VERSION } from '../config/app';
import { bodyweightToday, type TrainingData } from './training';
import type { BodyData } from './body';
import type { FoodData } from './food';
import type { BodyLog } from './bodylog';
import { verdictFor } from '../rules/recovery';
import { stallStatus, series, change, exerciseRecords, weeklySets, weekStart } from '../rules/stats';
import { byExercise } from './stats';
import { buildSession, suggestedDay, todayAdjust } from './plan';
import { rampBack, scaleSets } from '../rules/plan5';
import { buildModel } from './model';
import { tipsFrom } from './tips';
import { weekText } from './week';
import { monthReport } from './report';
import { balanceAt, tapesOf } from './strengthbalance';
import { flagWeighIns, cleanAverage, trend } from '../rules/weight';
import { LIBRARY, movementOf, MOVEMENTS } from './library';
import { dayTotals, targetFor } from '../rules/nutrition';
import { addDays } from '../lib/dates';
import { supabase } from '../lib/supabase';
import { avoidInjured, habitCount, type Injury, type Goal } from './coachday';
import { DAY_NAME as DAY } from '../lib/days';
import { breathe } from '../lib/breathe';
import { mark } from '../lib/guard';

const r1 = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);

/** Runs one part; a part that fails is left out instead of losing the whole snapshot. */
function part<T>(f: () => T): T | null { try { return f(); } catch { return null; } }

/** The same as one step of the slow way: the phone gets a break before it. */
function* step<T>(f: () => T): Generator<void, T | null, void> { yield; return part(f); }

export interface CoachSnapshot {
  madeAt: string; today: string; appVersion: string;
  mornings: { date: string; score: number | null; verdict: string; reasons: string[]; sleepH: number | null; hrv: number | null; rhr: number | null }[] | null;
  normal: { hrv: number | null; restingHr: number | null } | null;
  weight: { avg7: number | null; trendKgPerWeek: number | null; lowConfidence: boolean } | null;
  lifts: { name: string; day: string | null; muscle: string | null; e1rm: number | null; change4wPct: number | null; best: { date: string; weight: number; reps: number; e1rm: number } | null; stall: { count: number; stalled: boolean; deload: boolean; fix: string | null } }[] | null;
  nextSession: { day: string; dayType?: string; inARow: number; adjust: string | null; skippedForInjury?: string[];
    exercises: { name: string; id?: string; sets: string[]; plan?: { w: number; r: number }[]; why: string | null }[] } | null;
  muscleRecoveryPct: Record<string, number> | null;
  sleepDebtH: number | null;
  tips: { title: string; body: string; numbers: string[] }[] | null;
  week: string | null;
  month: unknown;
  balance: unknown;
  rules: Partial<Settings>;
  muscles: Record<string, string>;
  movements: Record<string, string>;
  /** Your exercises with their movement, and the built-in library (for swaps). */
  mine: { name: string; muscle: string | null; movement: string | null; loading: string; rep_min: number; rep_max: number; rest_seconds: number | null; active: boolean }[];
  library: { key: string; name: string; muscle: string | null; movement: string | null; loading: string; rep_min: number; rep_max: number; day: string | null }[];
  /** Chart data for the coach's in-chat charts (round 2, idea 11): last 120 days. */
  series?: {
    lifts: Record<string, { d: string; v: number }[]>;
    score: { d: string; v: number | null }[];
    weight: { d: string; v: number }[];
    food: { d: string; kcal: number; protein: number }[];
  } | null;
  /** Weekly sets per muscle this week (done) and the muscles' main/secondary names (idea 14). */
  weekSets?: Record<string, number> | null;
  /** The app's strength model and energy numbers for what-if questions (idea 17). */
  model?: { coef: Record<string, { b: number; mean: number }>; n: number; sd: number } | null;
  energy?: { kcalPerKg: number; maintenance: number | null; targetKcal: number | null } | null;
  /** Exercise name -> id, so a session edited in chat maps back to your exercises (idea 12). */
  ids?: Record<string, string>;
  /** Each active goal's value now (idea 20). */
  goals?: Record<string, number | null> | null;
  /** What the other screens work out (coachviews.ts). */
  views?: import('./coachviews').CoachViews;
}

type SnapArgs = Parameters<typeof snapshotSteps>;
/** The whole snapshot in one go. */
export function coachSnapshot(...a: SnapArgs): CoachSnapshot {
  const g = snapshotSteps(...a);
  for (;;) { const r = g.next(); if (r.done) return r.value; }
}
/** The same in small steps with a pause between them, so taps and scrolling go first (0.78.1). */
export async function coachSnapshotSlowly(...a: SnapArgs): Promise<CoachSnapshot> {
  const g = snapshotSteps(...a);
  for (let i = 1; ; i++) { await breathe(); mark(`coach numbers: part ${i}`); const r = g.next(); if (r.done) return r.value; }
}
function* snapshotSteps(s: Settings, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null, today: string, now = Date.now(),
  injuries: Injury[] = [], goals: Goal[] = [], views?: import('./coachviews').CoachViews): Generator<void, CoachSnapshot, void> {
  const ctx = { trips: b?.trips ?? [], partyDates: b?.partyDates ?? [] };
  const per = byExercise(t, s.training.sore);
  const bw = bodyweightToday(t);
  const maxReps = s.training.maxRepsForProjection;
  const todayV = b ? part(() => verdictFor(b.recovery, today, ctx, s.recovery)) : null;
  const next = t.slots.length ? suggestedDay(t, s) : null;
  const model = part(() => buildModel(t, b, log?.cardio ?? [], s, today, now, []));
  const { pushBrief: _pb, today: _layout, ...rules } = s as Settings & { pushBrief?: unknown; today?: unknown };
  return {
    madeAt: new Date(now).toISOString(), today, appVersion: APP_VERSION, views,
    mornings: b ? part(() => {
      const out = [];
      for (let d = addDays(today, -13); d <= today; d = addDays(d, 1)) {
        const row = b.recovery.find((x) => x.date === d);
        if (!row) continue;
        const v = verdictFor(b.recovery, d, ctx, s.recovery);
        out.push({ date: d, score: v.score, verdict: v.verdict, reasons: v.reasons, sleepH: r1(row.sleep_h), hrv: r1(row.hrv_ms), rhr: r1(row.resting_hr) });
      }
      return out;
    }) : null,
    normal: todayV?.normal ?? null,
    weight: b ? part(() => {
      const fl = flagWeighIns(b.weighIns, b.trips, s.body);
      const avg = cleanAverage(fl, today, s.body);
      return { avg7: r1(avg.avg), trendKgPerWeek: r1(trend(fl, today)?.perWeek ?? null), lowConfidence: avg.lowConfidence };
    }) : null,
    lifts: yield* step(() => t.exercises.filter((e) => e.active).map((ex) => {
      const sessions = per.get(ex.id) ?? [];
      const pts = series(ex, sessions, maxReps, bw);
      const ch = change(pts, addDays(today, -28), today);
      const st = stallStatus(ex, sessions, maxReps, { windowDays: s.training.e1rmWindowDays, since: s.body.startDate, bw });
      const rec = exerciseRecords(ex, sessions, maxReps, bw);
      return { name: ex.name, day: ex.day_type, muscle: ex.muscle, e1rm: r1(pts.at(-1)?.value ?? null), change4wPct: ch ? r1(ch.pct * 100) : null, // percent (was a rounded fraction before 0.66)
        best: rec.best ? { ...rec.best, e1rm: r1(rec.best.e1rm)! } : null, stall: st };
    }).filter((x) => x.e1rm !== null)),
    nextSession: next ? part(() => {
      const adj = todayAdjust(t, b, s, today);
      const plan = buildSession(t, s, next.dayType, undefined, adj ? { mode: adj.mode, exclude: adj.exclude } : undefined);
      const ill = (b?.recovery ?? []).filter((x) => x.illness && x.illness !== 'none').map((x) => x.date);
      const ramp = adj && adj.mode !== 'normal' ? null : rampBack(t.sessions.map((x) => x.date), ill, today, s.tips.breakDays);
      const hurt = avoidInjured(ramp ? scaleSets(plan.items, ramp.frac) : plan.items, t.exercises, injuries);
      const name = (id: string) => t.exercises.find((e) => e.id === id)?.name ?? '?';
      return {
        day: DAY[next.dayType] ?? next.dayType, dayType: next.dayType, inARow: next.inARow, adjust: adj && adj.mode !== 'normal' ? adj.reason ?? adj.mode : ramp?.reason ?? null,
        skippedForInjury: hurt.skipped.map(name),
        exercises: hurt.items.map((it) => ({ name: name(it.exerciseId), id: it.exerciseId, sets: it.plan.map((p) => `${p.weight}×${p.reps}`),
          plan: it.plan.map((p) => ({ w: p.weight, r: p.reps })), why: it.reason ?? null })),
      };
    }) : null,
    muscleRecoveryPct: model ? Object.fromEntries(Object.entries(model.fresh).map(([m, v]) => [m, Math.round(v)])) : null,
    sleepDebtH: r1(model?.debt ?? null),
    tips: yield* step(() => tipsFrom(s, t, b, f, log).slice(0, 15).map((x) => ({ title: x.title, body: x.body, numbers: x.numbers }))),
    week: yield* step(() => weekText(t, b, s, today, f, log)),
    month: yield* step(() => monthReport(today.slice(0, 7), today, t, b, f, log, s)),
    balance: yield* step(() => {
      const bal = balanceAt(t, s, today, bw, tapesOf(log));
      return bal && { score: bal.score, strength: bal.strength, size: bal.sizeScore, lagging: bal.lagging.map((m) => ({ muscle: m.muscle, why: m.why })), ahead: bal.ahead.map((m) => m.muscle) };
    }),
    rules: rules as Partial<Settings>,
    muscles: s.muscles,
    movements: MOVEMENTS,
    mine: t.exercises.map((e) => ({ name: e.name, muscle: e.muscle, movement: movementOf(e), loading: e.loading, rep_min: e.rep_min, rep_max: e.rep_max, rest_seconds: e.rest_seconds ?? null, active: e.active })),
    series: yield* step(() => {
      const from = addDays(today, -120);
      const lifts: Record<string, { d: string; v: number }[]> = {};
      for (const ex of t.exercises.filter((e) => e.active)) {
        const pts = series(ex, per.get(ex.id) ?? [], maxReps, bw).filter((p) => p.date >= from);
        if (pts.length) lifts[ex.name] = pts.map((p) => ({ d: p.date, v: r1(p.value)! }));
      }
      const score: { d: string; v: number | null }[] = [];
      if (b) for (let d = addDays(today, -59); d <= today; d = addDays(d, 1)) {
        if (!b.recovery.some((x) => x.date === d)) continue;
        score.push({ d, v: verdictFor(b.recovery, d, ctx, s.recovery).score });
      }
      const weight: { d: string; v: number }[] = [];
      if (b) {
        const fl = flagWeighIns(b.weighIns, b.trips, s.body);
        for (let d = addDays(today, -119); d <= today; d = addDays(d, 1)) {
          if (!b.weighIns.some((w) => w.date === d)) continue;
          const a = cleanAverage(fl, d, s.body).avg;
          if (a !== null) weight.push({ d, v: Math.round(a * 10) / 10 });
        }
      }
      const food: { d: string; kcal: number; protein: number }[] = [];
      if (f) {
        const byDate = new Map(f.days.map((x) => [x.date, x]));
        for (let d = addDays(today, -59); d < today; d = addDays(d, 1)) {
          const tt = dayTotals(d, today, f.entries, byDate.get(d) ?? null, s.nutrition);
          if (tt && tt.kcal > 0) food.push({ d, kcal: Math.round(tt.kcal), protein: Math.round(tt.protein) });
        }
      }
      return { lifts, score, weight, food };
    }),
    weekSets: part(() => Object.fromEntries(weeklySets(weekStart(today), t.sessions, t.sets, t.exercises, t.slots).map((m) => [m.muscle, Math.round(m.done * 10) / 10]))),
    model: model?.fit ? { coef: model.fit.coef, n: model.fit.n, sd: model.fit.sd } : null,
    energy: part(() => {
      const tg = f ? targetFor(today, f.targets) : null;
      return { kcalPerKg: s.nutrition.targetCheck.kcalPerKg, maintenance: tg?.maintenance ?? null, targetKcal: tg?.kcal ?? null };
    }),
    ids: Object.fromEntries(t.exercises.map((e) => [e.name, e.id])),
    goals: goals.length ? part(() => goalCurrents(goals, s, t, b, f, log, today)) : undefined,
    library: LIBRARY.map((l) => ({ key: l.key, name: l.name, muscle: l.muscle, movement: l.movement ?? null, loading: l.loading, rep_min: l.rep_min, rep_max: l.rep_max, day: l.day_type })),
  };
}

let linked: Promise<boolean> | null = null;
let lastKey = '';
let lastAt = 0;
/** Is a coach address on? Asked once per app start (and again after a change in Settings). */
export function coachLinked(fresh = false): Promise<boolean> {
  if (!supabase) return Promise.resolve(false);
  if (!linked || fresh) {
    linked = Promise.resolve(supabase.from('coach_tokens').select('token_hash').is('revoked_at', null).limit(1))
      .then(({ data, error }) => !error && !!data?.length, () => false);
  }
  return linked;
}

/** Whether a save could happen now (at most every 5 minutes): skip the slow parts otherwise. */
export const snapshotDue = (now = Date.now()) => now - lastAt >= 5 * 60_000;

/** Saves the snapshot when a coach address is on and something changed (at most every 5 minutes). */
export async function saveCoachSnapshot(make: () => CoachSnapshot | Promise<CoachSnapshot>, now = Date.now()) {
  if (!supabase || now - lastAt < 5 * 60_000 || !(await coachLinked())) return;
  const snap = await make();
  const { madeAt: _m, views, ...rest } = snap;
  const key = JSON.stringify({ ...rest, views: views ? { ...views, madeAt: undefined } : undefined });
  if (key === lastKey) { lastAt = now; return; } // nothing new: no need to work it all out again on the next visit
  const { error } = await supabase.from('coach_snapshots').upsert({ made_at: snap.madeAt, app_version: snap.appVersion, data: snap }, { onConflict: 'user_id' });
  if (!error) { lastKey = key; lastAt = now; }
}

/** Each goal's value today: 7-day average weight, the lift's e1RM, the last waist reading, or this week's habit count. */
export function goalCurrents(goals: Goal[], s: Settings, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null, today: string): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  const per = byExercise(t, s.training.sore);
  const bw = bodyweightToday(t);
  for (const g of goals) {
    out[g.id] = part(() => {
      switch (g.kind) {
        case 'weight': return b ? r1(cleanAverage(flagWeighIns(b.weighIns, b.trips, s.body), today, s.body).avg) : null;
        case 'lift': {
          const ex = t.exercises.find((e) => e.id === g.exercise_id);
          return ex ? r1(series(ex, per.get(ex.id) ?? [], s.training.maxRepsForProjection, bw).at(-1)?.value ?? null) : null;
        }
        case 'waist': {
          if (!log?.ready) return null;
          const c = log.checkins.filter((x) => !x.skipped).sort((x, y) => y.date.localeCompare(x.date));
          for (const x of c) { const w = log.measurements.filter((m) => m.checkin_id === x.id && m.site === 'waist').map((m) => Number(m.value_cm)); if (w.length) return r1(w.sort((p, q) => p - q)[Math.floor(w.length / 2)]); }
          return null;
        }
        case 'habit': {
          if (!g.habit) return null;
          const monday = weekStart(today);
          const tg = f ? targetFor(today, f.targets) : null;
          const byDate = f ? new Map(f.days.map((x) => [x.date, x])) : new Map();
          const proteinDays = [];
          if (f && tg) for (let d = monday; d <= today; d = addDays(d, 1)) {
            const tt = dayTotals(d, today, f.entries, byDate.get(d) ?? null, s.nutrition);
            proteinDays.push({ date: d, protein: tt?.protein ?? 0, target: tg.protein_floor });
          }
          return habitCount(g.habit, monday, today, {
            sessions: t.sessions, proteinDays, sleep: (b?.recovery ?? []).map((r) => ({ date: r.date, h: r.sleep_h })),
            steps: log?.steps ?? [], stepsGoal: s.cardio.steps.dailyGoal ?? s.tips.steps.healthMin,
          });
        }
      }
    });
  }
  return out;
}
