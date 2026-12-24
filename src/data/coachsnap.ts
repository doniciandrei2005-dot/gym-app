// The app's own numbers for the Claude coach (idea 1, 3, 4 of the coach list). The app works these out when Today
// opens and saves them in coach_snapshots (migration 0034), so the coach reads the same score, verdict, e1RM, stalls,
// next session and tips you see instead of guessing the maths. Saved only while a coach address is on.
import type { Settings } from '../config/defaults';
import { APP_VERSION } from '../config/app';
import { bodyweightToday, type TrainingData } from './training';
import type { BodyData } from './body';
import type { FoodData } from './food';
import type { BodyLog } from './bodylog';
import { verdictFor, sessionAdjust, deloadAdjust } from '../rules/recovery';
import { stallStatus, series, change, exerciseRecords } from '../rules/stats';
import { byExercise } from './stats';
import { buildSession, suggestedDay } from './plan';
import { buildModel } from './model';
import { tipsFrom } from './tips';
import { weekText } from './week';
import { monthReport } from './report';
import { balanceAt, tapesOf } from './strengthbalance';
import { flagWeighIns, cleanAverage, trend } from '../rules/weight';
import { LIBRARY, movementOf, MOVEMENTS } from './library';
import { addDays } from '../lib/dates';
import { supabase } from '../lib/supabase';

const r1 = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const DAY: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs', abs: 'Abs' };

/** Runs one part; a part that fails is left out instead of losing the whole snapshot. */
function part<T>(f: () => T): T | null { try { return f(); } catch { return null; } }

export interface CoachSnapshot {
  madeAt: string; today: string; appVersion: string;
  mornings: { date: string; score: number | null; verdict: string; reasons: string[]; sleepH: number | null; hrv: number | null; rhr: number | null }[] | null;
  normal: { hrv: number | null; restingHr: number | null } | null;
  weight: { avg7: number | null; trendKgPerWeek: number | null; lowConfidence: boolean } | null;
  lifts: { name: string; day: string | null; muscle: string | null; e1rm: number | null; change4wPct: number | null; best: { date: string; weight: number; reps: number; e1rm: number } | null; stall: { count: number; stalled: boolean; deload: boolean; fix: string | null } }[] | null;
  nextSession: { day: string; inARow: number; adjust: string | null; exercises: { name: string; sets: string[]; why: string | null }[] } | null;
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
}

export function coachSnapshot(s: Settings, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null, today: string, now = Date.now()): CoachSnapshot {
  const ctx = { trips: b?.trips ?? [], partyDates: b?.partyDates ?? [] };
  const per = byExercise(t, s.training.sore);
  const bw = bodyweightToday(t);
  const maxReps = s.training.maxRepsForProjection;
  const todayV = b ? part(() => verdictFor(b.recovery, today, ctx, s.recovery)) : null;
  const next = t.slots.length ? suggestedDay(t, s) : null;
  const model = part(() => buildModel(t, b, log?.cardio ?? [], s, today, now, []));
  const { pushBrief: _pb, today: _layout, ...rules } = s as Settings & { pushBrief?: unknown; today?: unknown };
  return {
    madeAt: new Date(now).toISOString(), today, appVersion: APP_VERSION,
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
    lifts: part(() => t.exercises.filter((e) => e.active).map((ex) => {
      const sessions = per.get(ex.id) ?? [];
      const pts = series(ex, sessions, maxReps, bw);
      const ch = change(pts, addDays(today, -28), today);
      const st = stallStatus(ex, sessions, maxReps, { windowDays: s.training.e1rmWindowDays, since: s.body.startDate, bw });
      const rec = exerciseRecords(ex, sessions, maxReps, bw);
      return { name: ex.name, day: ex.day_type, muscle: ex.muscle, e1rm: r1(pts.at(-1)?.value ?? null), change4wPct: ch ? r1(ch.pct) : null,
        best: rec.best ? { ...rec.best, e1rm: r1(rec.best.e1rm)! } : null, stall: st };
    }).filter((x) => x.e1rm !== null)),
    nextSession: next ? part(() => {
      const adj = deloadAdjust(today, s.training.deloadUntil) ?? (todayV ? sessionAdjust(todayV, b?.recovery.find((x) => x.date === today)?.sleep_h ?? null, s.recovery) : null);
      const plan = buildSession(t, s, next.dayType, undefined, adj ? { mode: adj.mode, exclude: adj.exclude } : undefined);
      const name = (id: string) => t.exercises.find((e) => e.id === id)?.name ?? '?';
      return {
        day: DAY[next.dayType] ?? next.dayType, inARow: next.inARow, adjust: adj && adj.mode !== 'normal' ? adj.reason ?? adj.mode : null,
        exercises: plan.items.map((it) => ({ name: name(it.exerciseId), sets: it.plan.map((p) => `${p.weight}×${p.reps}`), why: it.reason ?? null })),
      };
    }) : null,
    muscleRecoveryPct: model ? Object.fromEntries(Object.entries(model.fresh).map(([m, v]) => [m, Math.round(v)])) : null,
    sleepDebtH: r1(model?.debt ?? null),
    tips: part(() => tipsFrom(s, t, b, f, log).slice(0, 15).map((x) => ({ title: x.title, body: x.body, numbers: x.numbers }))),
    week: part(() => weekText(t, b, s, today, f, log)),
    month: part(() => monthReport(today.slice(0, 7), today, t, b, f, log, s)),
    balance: part(() => {
      const bal = balanceAt(t, s, today, bw, tapesOf(log));
      return bal && { score: bal.score, strength: bal.strength, size: bal.sizeScore, lagging: bal.lagging.map((m) => ({ muscle: m.muscle, why: m.why })), ahead: bal.ahead.map((m) => m.muscle) };
    }),
    rules: rules as Partial<Settings>,
    muscles: s.muscles,
    movements: MOVEMENTS,
    mine: t.exercises.map((e) => ({ name: e.name, muscle: e.muscle, movement: movementOf(e), loading: e.loading, rep_min: e.rep_min, rep_max: e.rep_max, rest_seconds: e.rest_seconds ?? null, active: e.active })),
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

/** Saves the snapshot when a coach address is on and something changed (at most every 5 minutes). */
export async function saveCoachSnapshot(make: () => CoachSnapshot, now = Date.now()) {
  if (!supabase || now - lastAt < 5 * 60_000 || !(await coachLinked())) return;
  const snap = make();
  const { madeAt: _m, ...rest } = snap;
  const key = JSON.stringify(rest);
  if (key === lastKey) return;
  const { error } = await supabase.from('coach_snapshots').upsert({ made_at: snap.madeAt, app_version: snap.appVersion, data: snap }, { onConflict: 'user_id' });
  if (!error) { lastKey = key; lastAt = now; }
}
