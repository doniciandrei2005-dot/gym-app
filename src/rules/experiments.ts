// Experiments on yourself (idea 127): the app draws which evenings get which version, then compares the mornings after.
// Everything that decides the verdict is fixed when the test starts. Pure: no database, no clock.
// Not the same as "Did it help?" (rules/trials.ts), which looks back at a change you already made.
import { addDays } from '../lib/dates';
import { FULL_NIGHT_READINGS, hadAlcohol, isAway, type RecoveryContext, type RecoveryDay } from './recovery';

export type Arm = 'a' | 'b';
export type TestKind = 'dinner';

export interface TestRow {
  id: string; kind: TestKind;
  /** First evening of the test. */
  start_date: string;
  /** Last evening that gets a notification (for the server; moved up when there are enough nights). */
  last_date: string;
  /** What each version asks, locked at the start: finish dinner by this time (HH:MM). */
  config: { a: string; b: string; bed: string };
  /** The draw: one letter per evening from start_date on. */
  draw: string;
  /** Nights that have to count. */
  nights: number;
  /** Per evening: did you follow it. */
  marks: Record<string, boolean>;
  /** Evening notification at this time, or null for none. */
  remind_at: string | null;
  ended_on: string | null;
  /** 'done' has a result; 'stopped' never gets one. */
  end_reason: 'done' | 'stopped' | null;
  result: Result | null;
  /** The result has been read. */
  seen: boolean;
}

/** Evenings are drawn in groups of this many, half of each version, so a slow change over the weeks hits both alike. */
export const BLOCK = 4;
/** Drawn ahead: enough to replace nights that don't count. */
export const MAX_NIGHTS = 60;
export const NIGHTS = 20;
/** Fewest nights of each version before anything is compared. */
const MIN_PER_ARM = 5;
/** A smaller difference in sleeping heart rate than this (bpm) is not worth changing your evenings for. */
export const MATTERS_BPM = 2;
/** Below this share of followed evenings the result says little about dinner itself. */
export const MIN_FOLLOWED = 0.7;

export const DINNER = {
  title: 'Late or early dinner',
  question: 'Does a late dinner raise your heart rate while you sleep?',
  a: 'early', b: 'late',
} as const;

/** Balanced random draw: `n` evenings in shuffled groups of BLOCK. */
export function drawOrder(n: number, rnd: () => number): string {
  let out = '';
  while (out.length < n) {
    const g = [...'ab'.repeat(BLOCK / 2)];
    for (let i = g.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [g[i], g[j]] = [g[j], g[i]]; }
    out += g.join('');
  }
  return out.slice(0, n);
}

/** Random numbers that can't be guessed or repeated, for the real draw. */
export const cryptoRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const toTime = (m: number) => { const x = ((Math.round(m / 15) * 15) % 1440 + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
/** Minutes after noon, so a time past midnight comes after one before it. */
const evening = (t: string) => (toMin(t) + 720) % 1440;

/** Your usual time of falling asleep (minutes, local) turned into the two dinner times: 3 h before bed, and 1 h before. */
export function dinnerTimes(asleep: number[]): { a: string; b: string; bed: string } {
  const xs = asleep.map((m) => (m + 720) % 1440).sort((x, y) => x - y); // from noon on
  const mid = xs.length ? xs[Math.floor(xs.length / 2)] - 720 : 23 * 60;
  return { a: toTime(mid - 180), b: toTime(mid - 60), bed: toTime(mid) };
}

/** What is wrong with the chosen times, or null. The two versions must be far enough apart to show anything. */
export function timesProblem(c: { a: string; b: string }): string | null {
  if (!/^\d\d:\d\d$/.test(c.a) || !/^\d\d:\d\d$/.test(c.b)) return 'Fill in both times.';
  if (evening(c.b) - evening(c.a) < 90) return 'Late has to be at least an hour and a half after early, or there is nothing to compare.';
  return null;
}

/** A start date that skips the holidays, when dinners are not normal evenings. */
export function defaultStart(today: string): string {
  const next = addDays(today, 1), md = next.slice(5);
  if (md >= '12-23') return `${Number(next.slice(0, 4)) + 1}-01-02`;
  return md === '01-01' ? next.slice(0, 5) + '01-02' : next;
}

const dayNo = (d: string) => Math.round(Date.parse(d + 'T00:00:00Z') / 864e5);
/** The version drawn for an evening; null outside the test. */
export function armOn(x: TestRow, date: string): Arm | null {
  const i = dayNo(date) - dayNo(x.start_date);
  return i >= 0 && i < x.draw.length ? (x.draw[i] as Arm) : null;
}

export type Skip = 'drinks' | 'ill' | 'away' | 'no sleep data';
export interface Night { /** The evening. */ date: string; arm: Arm; /** Group in the draw. */ block: number; hr: number | null; sleep_h: number | null; hrv: number | null; skip: Skip | null; followed: boolean | null }

/** Every drawn evening whose morning is before or on `upTo`, and why it doesn't count if so. */
export function nightsOf(x: TestRow, days: RecoveryDay[], ctx: RecoveryContext, upTo: string): Night[] {
  const by = new Map(days.map((d) => [d.date, d]));
  const out: Night[] = [];
  for (let i = 0; i < x.draw.length; i++) {
    const date = addDays(x.start_date, i), m = addDays(date, 1);
    if (m > upTo) break;
    const d = by.get(m) ?? null;
    const skip: Skip | null = hadAlcohol(m, ctx, d) ? 'drinks'
      : isAway(m, ctx, d) || ctx.trips.some((t) => date >= t.start_date && date <= t.end_date) ? 'away'
      : d?.illness && d.illness !== 'none' ? 'ill'
      : !d || d.sleep_h === null || d.resting_hr === null || (d.rhr_samples ?? 0) < FULL_NIGHT_READINGS ? 'no sleep data' : null;
    out.push({ date, arm: x.draw[i] as Arm, block: Math.floor(i / BLOCK), hr: d?.resting_hr ?? null, sleep_h: d?.sleep_h ?? null, hrv: d?.hrv_ms ?? null, skip, followed: x.marks[date] ?? null });
  }
  return out;
}

const counted = (ns: Night[]) => ns.filter((n) => !n.skip);
/** Enough nights: the planned number, and enough of each version. Never looks at the numbers themselves. */
export function enough(x: TestRow, ns: Night[]): boolean {
  const c = counted(ns), a = c.filter((n) => n.arm === 'a').length;
  return c.length >= x.nights && Math.min(a, c.length - a) >= Math.floor(x.nights * 0.4);
}

/** The nights up to the one that made it enough: opening the app a week late adds nothing. */
function upToEnough(x: TestRow, ns: Night[]): Night[] | null {
  for (let i = 1; i <= ns.length; i++) if (enough(x, ns.slice(0, i))) return ns.slice(0, i);
  return null;
}

export interface Diff { /** Late minus early. */ diff: number; lo: number; hi: number; meanA: number; meanB: number; p: number }
export type Outcome = 'higher' | 'lower' | 'maybe_higher' | 'maybe_lower' | 'same' | 'unclear' | 'not_followed';
export interface Result { outcome: Outcome; hr: Diff | null; sleepMin: Diff | null; hrvPct: Diff | null; n: number; nA: number; nB: number; followed: number; marked: number }

/** Two-sided 90% t value (Cornish-Fisher; within 1% from 4 degrees of freedom on). */
const t90 = (df: number) => { const z = 1.6449; return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df); };
/** Repeatable random numbers for the reshuffling, so the same nights always give the same verdict. */
function seeded(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }

/**
 * Late minus early, compared inside each group of the draw so a slow drift over the weeks drops out. `lo`..`hi` is the
 * 90% range. `p` reshuffles the versions inside the groups, the way they were drawn, and counts how often chance alone
 * gives a difference this big.
 */
export function compare(ys: { y: number; arm: Arm; block: number }[]): Diff | null {
  const groups = [...new Set(ys.map((v) => v.block))].map((b) => ys.filter((v) => v.block === b)).filter((g) => g.some((v) => v.arm === 'a') && g.some((v) => v.arm === 'b'));
  const all = groups.flat(), mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
  const nA = all.filter((v) => v.arm === 'a').length;
  const df = all.length - groups.length - 1;
  if (Math.min(nA, all.length - nA) < MIN_PER_ARM || df < 4) return null;
  // Take each group's own average out of the numbers, then compare.
  const cells = groups.map((g) => { const m = mean(g.map((v) => v.y)); return g.map((v) => ({ y: v.y - m, b: v.arm === 'b' ? 1 : 0 })); });
  const sxx = cells.reduce((s, g) => { const k = g.filter((v) => v.b).length; return s + (k * (g.length - k)) / g.length; }, 0);
  const slope = (labels: number[][]) => cells.reduce((s, g, i) => s + g.reduce((q, v, j) => q + v.y * labels[i][j], 0), 0) / sxx;
  const own = cells.map((g) => g.map((v) => v.b));
  const diff = slope(own);
  const syy = cells.flat().reduce((s, v) => s + v.y ** 2, 0);
  const se = Math.sqrt(Math.max(0, syy - diff * diff * sxx) / df / sxx);
  const rnd = seeded(all.length * 7919 + 17), N = 5000;
  let hits = 0;
  for (let k = 0; k < N; k++) {
    const l = own.map((g) => { const c = [...g]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return c; });
    if (Math.abs(slope(l)) >= Math.abs(diff) - 1e-9) hits++;
  }
  const w = t90(df) * se;
  return { diff, lo: diff - w, hi: diff + w, meanA: mean(all.filter((v) => v.arm === 'a').map((v) => v.y)), meanB: mean(all.filter((v) => v.arm === 'b').map((v) => v.y)), p: (hits + 1) / (N + 1) };
}

/**
 * The verdict, on sleeping heart rate alone. Every night that counts stays in the version it was drawn for, followed or
 * not: leaving out the evenings that went wrong would bring back the very coincidences the draw removes.
 */
export function judgeTest(ns: Night[]): Result {
  const c = counted(ns);
  const of = (f: (n: Night) => number | null) => compare(c.flatMap((n) => { const y = f(n); return y === null ? [] : [{ y, arm: n.arm, block: n.block }]; }));
  const hr = of((n) => n.hr), sleepMin = of((n) => (n.sleep_h === null ? null : n.sleep_h * 60));
  const ln = of((n) => (n.hrv ? Math.log(n.hrv) : null));
  const pct = (v: number) => (Math.exp(v) - 1) * 100;
  const hrvPct = ln && { ...ln, diff: pct(ln.diff), lo: pct(ln.lo), hi: pct(ln.hi), meanA: Math.exp(ln.meanA), meanB: Math.exp(ln.meanB) };
  const marked = c.filter((n) => n.followed !== null).length, followed = c.filter((n) => n.followed).length;
  const outcome: Outcome = c.length && followed / c.length < MIN_FOLLOWED ? 'not_followed'
    : !hr ? 'unclear'
    : hr.p < 0.05 ? (hr.diff > 0 ? 'higher' : 'lower')
    : hr.lo > -MATTERS_BPM && hr.hi < MATTERS_BPM ? 'same'
    : hr.p < 0.2 ? (hr.diff > 0 ? 'maybe_higher' : 'maybe_lower') : 'unclear';
  return { outcome, hr, sleepMin, hrvPct, n: c.length, nA: c.filter((n) => n.arm === 'a').length, nB: c.filter((n) => n.arm === 'b').length, followed, marked };
}

export type State = { state: 'waiting' } | { state: 'running'; nights: Night[]; counted: number; tonight: Arm | null; /** Last evening without an answer. */ ask: string | null }
  | { state: 'finished'; nights: Night[]; result: Result } | { state: 'ended' };

/** Where a test stands today. It ends on the number of nights only, once the last morning is a day old (late syncs). */
export function stateOf(x: TestRow, days: RecoveryDay[], ctx: RecoveryContext, today: string): State {
  if (x.ended_on) return { state: 'ended' };
  if (today < x.start_date) return { state: 'waiting' };
  const past = nightsOf(x, days, ctx, addDays(today, -1));
  const settled = upToEnough(x, past) ?? (today > addDays(x.start_date, x.draw.length) ? past : null);
  if (settled) return { state: 'finished', nights: settled, result: judgeTest(settled) };
  const nights = nightsOf(x, days, ctx, today);
  const last = nights.at(-1);
  return { state: 'running', nights, counted: counted(nights).length, tonight: enough(x, nights) ? null : armOn(x, today),
    ask: last && last.date === addDays(today, -1) && last.followed === null ? last.date : null };
}

/** The last evening the server should still send a notification for. */
export function lastEvening(x: TestRow, st: State, today: string): string {
  return st.state === 'running' && !st.tonight ? addDays(today, -1) : addDays(x.start_date, x.draw.length - 1);
}

/** "Early dinner, finished by 19:45". */
export const armText = (x: TestRow, arm: Arm) => (arm === 'a' ? `Early dinner, finished by ${x.config.a}` : `Late dinner, finished around ${x.config.b}`);

const TITLE: Record<Outcome, string> = {
  higher: 'Late dinner raises your sleeping heart rate',
  lower: 'Late dinner lowers your sleeping heart rate',
  maybe_higher: 'Maybe: late dinner may raise your sleeping heart rate',
  maybe_lower: 'Maybe: late dinner may lower your sleeping heart rate',
  same: 'No difference big enough to matter',
  unclear: "Can't tell",
  not_followed: 'Too few evenings went to plan',
};
export const verdictTitle = (r: Result) => TITLE[r.outcome];
const sg = (v: number, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
export function verdictText(r: Result): string {
  const d = r.hr;
  const range = d ? `${sg(d.diff)} bpm after late dinners, likely between ${sg(d.lo)} and ${sg(d.hi)}.` : '';
  switch (r.outcome) {
    case 'higher': case 'lower': return `${range} ${d!.p < 0.01 ? 'Very sure' : 'Fairly sure'}.${Math.abs(d!.diff) < MATTERS_BPM ? ` But it is small: under ${MATTERS_BPM} bpm.` : ''}`;
    case 'maybe_higher': case 'maybe_lower': return `${range} It points one way, but chance could still do this. A second round would settle it.`;
    case 'same': return `${range} Eat when it suits you.`;
    case 'not_followed': return `${r.followed} of ${r.n} nights are marked as followed, so the numbers say little about dinner itself.`;
    default: return d ? `${range} That still leaves room for an effect or for none.` : 'Too few nights counted to compare the two.';
  }
}
