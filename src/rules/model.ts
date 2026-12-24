// Round 3 links (0.43.0): one model of "how strong will I be today", learned from your own sessions.
// Pure functions: no database, no clock.
import type { Exercise } from './types';
import { sessionE1rm, type StatSession } from './stats';

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * Sleep debt: hours under the goal over the last `nights` nights with data, up to and including `date`'s night
 * (Van Dongen 2003: losses add up over days). Nights over the goal pay back at most 1 h each.
 */
export function sleepDebt(rec: { date: string; sleep_h: number | null }[], date: string, goal: number, nights = 7): number | null {
  const rows = rec.filter((r) => r.date <= date && r.sleep_h !== null && r.sleep_h > 0).sort((a, b) => b.date.localeCompare(a.date)).slice(0, nights);
  if (rows.length < Math.min(4, nights)) return null;
  const debt = rows.reduce((d, r) => d + (goal - r.sleep_h! > 0 ? goal - r.sleep_h! : -Math.min(1, r.sleep_h! - goal)), 0);
  return Math.max(0, Math.round(debt * 10) / 10);
}

/**
 * Form of each session: each exercise's e1RM ÷ its median over sessions within 28 days either side (so slow
 * progress does not count), averaged over the session's exercises. 1.03 = 3% stronger than usual.
 */
export function formBySession(perExercise: Map<string, StatSession[]>, exercises: Exercise[], maxReps: number, bw: number | null): Map<string, number> {
  const exOf = new Map(exercises.map((e) => [e.id, e]));
  const acc = new Map<string, number[]>();
  for (const [id, ss] of perExercise) {
    const ex = exOf.get(id);
    if (!ex) continue;
    const pts = ss.map((s) => ({ id: s.id, t: Date.parse(s.date), e: sessionE1rm(ex, s.sets, maxReps, bw) })).filter((p) => p.e > 0);
    for (const p of pts) {
      const near = pts.filter((q) => Math.abs(q.t - p.t) <= 28 * 864e5).map((q) => q.e).sort((a, b) => a - b);
      if (near.length < 3) continue;
      const a = acc.get(p.id) ?? [];
      a.push(p.e / near[near.length >> 1]);
      acc.set(p.id, a);
    }
  }
  return new Map([...acc].map(([k, v]) => [k, mean(v)]));
}

/** Solves A x = b (small, symmetric positive definite) by Gaussian elimination. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => (Math.abs(r[i]) < 1e-12 ? 0 : r[n] / r[i]));
}

export interface Fit {
  /** Per feature: effect per unit (in the model's y unit), the feature's mean, how many rows had it. */
  coef: Record<string, { b: number; mean: number }>;
  n: number;
  /** Typical error of a prediction (residual SD). */
  sd: number;
}

/**
 * Ridge regression of y on features (missing values filled with the mean). Features are standardised and
 * shrunk with `lambda` × n, so a weak or noisy link stays near zero until the data really show it.
 */
export function ridge(rows: { x: Record<string, number | null>; y: number }[], keys: string[], lambda = 0.3): Fit | null {
  const n = rows.length;
  if (n < keys.length * 3 + 5) return null;
  const mu: Record<string, number> = {}, sd: Record<string, number> = {};
  for (const k of keys) {
    const v = rows.map((r) => r.x[k]).filter((x): x is number => x !== null && Number.isFinite(x));
    mu[k] = mean(v);
    sd[k] = Math.sqrt(mean(v.map((x) => (x - mu[k]) ** 2))) || 1;
  }
  const z = rows.map((r) => keys.map((k) => { const x = r.x[k]; return x === null || !Number.isFinite(x) ? 0 : (x - mu[k]) / sd[k]; }));
  const ym = mean(rows.map((r) => r.y));
  const y = rows.map((r) => r.y - ym);
  const p = keys.length;
  const A = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => z.reduce((s, r) => s + r[i] * r[j], 0) + (i === j ? lambda * n : 0)));
  const bz = solve(A, Array.from({ length: p }, (_, i) => z.reduce((s, r, k) => s + r[i] * y[k], 0)));
  const res = z.map((r, k) => y[k] - r.reduce((s, v, i) => s + v * bz[i], 0));
  const coef: Fit['coef'] = {};
  keys.forEach((k, i) => { coef[k] = { b: bz[i] / sd[k], mean: mu[k] }; });
  return { coef, n, sd: Math.sqrt(mean(res.map((e) => e * e))) };
}

/** Prediction for one row: the sum of each feature's effect against its usual value, with each part. */
export function predict(fit: Fit, x: Record<string, number | null>): { total: number; parts: { key: string; value: number }[] } {
  const parts = Object.entries(fit.coef).map(([key, c]) => ({ key, value: x[key] === null || x[key] === undefined ? 0 : c.b * (x[key]! - c.mean) }));
  return { total: parts.reduce((s, p) => s + p.value, 0), parts: parts.sort((a, b) => Math.abs(b.value) - Math.abs(a.value)) };
}

/** What the strength model looks at, and how each is said. */
export const STRENGTH_KEYS = ['score', 'sleep', 'debt', 'fresh', 'alcohol', 'off'] as const;
export type StrengthKey = typeof STRENGTH_KEYS[number];
export const STRENGTH_LABEL: Record<StrengthKey, string> = {
  score: 'recovery score', sleep: 'last night\'s sleep', debt: 'sleep debt', fresh: 'muscle recovery', alcohol: 'alcohol last night', off: 'days since the last session',
};

/** Expected strength today in % (e.g. −3), with the two biggest reasons; null without enough history. */
export function expectedStrength(fit: Fit | null, today: Record<string, number | null>) {
  if (!fit) return null;
  const p = predict(fit, today);
  const pct = Math.round(p.total * 10) / 10;
  return { pct, sd: Math.round(fit.sd * 10) / 10, n: fit.n, reasons: p.parts.filter((x) => Math.abs(x.value) >= 0.5).slice(0, 2) };
}

export interface Accuracy { rows: { date: string; expected: number; actual: number }[]; error: number; guess: number; better: boolean }

/**
 * How good the predictions are (idea 100): each of the last `last` sessions is predicted from the sessions before it
 * only, and compared with guessing "same as usual" every time. It asks whether the good and bad days are told apart. Null with fewer than 5 to judge.
 */
export function accuracy(rows: { date: string; x: Record<string, number | null>; y: number }[], keys: string[] = [...STRENGTH_KEYS], last = 10): Accuracy | null {
  const all = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const out: Accuracy['rows'] = [];
  for (let i = Math.max(0, all.length - last); i < all.length; i++) {
    const past = all.slice(0, i).filter((r) => r.date < all[i].date);
    const fit = ridge(past, keys);
    if (fit) out.push({ date: all[i].date, expected: predict(fit, all[i].x).total, actual: all[i].y - mean(past.map((r) => r.y)) });
  }
  if (out.length < 5) return null;
  // Slow progress lifts every recent session above its own past, so both sides are read against these sessions' average.
  const ma = mean(out.map((r) => r.actual)), me = mean(out.map((r) => r.expected));
  for (const r of out) { r.actual -= ma; r.expected -= me; }
  const error = mean(out.map((r) => Math.abs(r.actual - r.expected))), guess = mean(out.map((r) => Math.abs(r.actual)));
  return { rows: out, error, guess, better: error < guess };
}

/**
 * Recovery score weights from your own lifting: how well HRV, resting HR and sleep (each as the score's
 * z part) predict that day's strength. Negative links are set to 0; the rest are scaled to add up to 1.
 * Null without 25 sessions with all three, or when none of them predicts anything.
 */
export function ownScoreWeights(rows: { hrv?: number; restingHr?: number; sleep?: number; form: number }[]) {
  const full = rows.filter((r) => r.hrv !== undefined && r.restingHr !== undefined && r.sleep !== undefined);
  if (full.length < 25) return null;
  const fit = ridge(full.map((r) => ({ x: { hrv: r.hrv!, restingHr: r.restingHr!, sleep: r.sleep! }, y: (r.form - 1) * 100 })), ['hrv', 'restingHr', 'sleep'], 0.2);
  if (!fit) return null;
  const raw = { hrv: Math.max(0, fit.coef.hrv.b), restingHr: Math.max(0, fit.coef.restingHr.b), sleep: Math.max(0, fit.coef.sleep.b) };
  const sum = raw.hrv + raw.restingHr + raw.sleep;
  if (sum < 0.2) return null; // under 0.2% strength per SD in total: no real signal
  const r2 = (x: number) => Math.round((x / sum) * 20) / 20;
  return { weights: { hrv: r2(raw.hrv), restingHr: r2(raw.restingHr), sleep: r2(raw.sleep) }, n: full.length, perSd: Math.round(sum * 10) / 10 };
}

/**
 * Plan follows recovery (idea 32): a rep fewer on every set of an exercise whose main muscle is under `minFresh`%
 * recovered, and a rep fewer everywhere when expected strength is `lowPct`% or more under usual. At most 2 fewer.
 */
export function planForToday<T extends { exerciseId: string; plan: { reps: number; min?: boolean }[] }>(
  items: T[], muscleOf: (exerciseId: string) => string | null, fresh: Record<string, number>, expectedPct: number | null, minFresh = 70, lowPct = -4,
): { items: T[]; tired: string[]; low: boolean } {
  const low = expectedPct !== null && expectedPct <= lowPct;
  const tired = new Set<string>();
  const out = items.map((it) => {
    const m = muscleOf(it.exerciseId);
    const t = !!m && (fresh[m] ?? 100) < minFresh;
    if (t) tired.add(m!);
    const drop = Number(t) + Number(low);
    return drop ? { ...it, plan: it.plan.map((p) => ({ ...p, reps: Math.max(1, p.reps - drop), min: false })) } : it;
  });
  return { items: out, tired: [...tired], low };
}
