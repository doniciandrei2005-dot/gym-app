// The week's cardio around lifting (24 Dec), and the steps of the interval timer.
import type { Settings } from '../config/defaults';
import { addDays } from '../lib/dates';
import { FORMATS, hardN, isHardKind, isMaxTest, type HardKind } from './cardio';
import type { OutlookDay } from './habits5';
import { effortOf } from './cardiofit';

type FourByFour = Settings['cardio']['fourByFour'];

export type Goal = 'hold' | 'build';
/**
 * Hold: 2 sessions a week, 1 hard. Two a week kept endurance for up to 15 weeks when the intensity stayed
 * (Spiering 2021). Build: 3 a week, 2 hard, for 8 weeks (Helgerud 2007 used 3 hard ones, so expect less).
 */
export const GOALS: Record<Goal, { hard: number; total: number }> = { hold: { hard: 1, total: 2 }, build: { hard: 2, total: 3 } };
export const BUILD_WEEKS = 8;

export interface PlanRow { date: string; kind: string; minutes: number | null; hr_avg: number | null; modality?: string | null; note?: string | null }

/** What a session counts as in the weekly plan. Walks count only when they get you to a moderate heart rate. */
export function countsAs(c: PlanRow, max: number | null, rest: number): 'hard' | 'easy' | null {
  if (isHardKind(c.kind) || isMaxTest(c)) return 'hard';
  if (c.kind === 'sprint') return 'easy';
  if (c.kind === 'check' || (c.minutes ?? 0) < 20) return null;
  const e = c.hr_avg && max ? effortOf(c.hr_avg, max, rest) : null;
  if (e === 'hard') return 'hard';
  return c.modality === 'walk' && e !== 'moderate' ? null : 'easy';
}

export interface CardioPlan {
  goal: { hard: number; total: number };
  done: { hard: number; total: number };
  /** Planned rides from today to Sunday. */
  days: { date: string; ride: 'hard' | 'easy' }[];
  today: 'hard' | 'easy' | null;
  text: string;
}

const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayName = (d: string, today: string) => (d === addDays(today, 1) ? 'tomorrow' : `on ${WD[new Date(d + 'T12:00:00Z').getUTCDay()]}`);

/**
 * Picks days for this week's rides. The hard ride goes on a rest day when there is one, else after an upper-body
 * session: cardio cost no measurable muscle or maximal strength across 43 studies, and only explosive strength was
 * lower, more so in the same session (Schumann 2022). Never on or the day before `notOnOrBeforeDay` (legs), on a
 * trip, on a go-lighter or rest morning, or within a day of another hard ride.
 * `days` is the outlook from today and must reach the Monday after, so Sunday knows what comes next.
 */
export function weekPlan(x: {
  today: string; monday: string; verdict: string; days: OutlookDay[]; liftedToday: string | null;
  cardio: PlanRow[]; goal: Goal; fb: FourByFour; hrMax: number | null; hrRest: number; partyDates?: string[];
}): CardioPlan {
  const goal = GOALS[x.goal];
  const sunday = addDays(x.monday, 6);
  const rows = x.cardio.map((c) => ({ date: c.date, as: countsAs(c, x.hrMax, x.hrRest) })).filter((c) => c.as && c.date <= x.today);
  const wk = rows.filter((c) => c.date >= x.monday);
  const done = { hard: wk.filter((c) => c.as === 'hard').length, total: wk.length };
  const hardDates = rows.filter((c) => c.as === 'hard').map((c) => c.date);
  const rodeToday = wk.some((c) => c.date === x.today);
  const avoid = x.fb.notOnOrBeforeDay;
  const typeOf = (d: OutlookDay | undefined) => (d?.day === 'done' ? x.liftedToday : d?.day ?? null);
  const party = x.partyDates ?? [];
  const gap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

  const open = x.days.map((d, i) => ({ d, i, next: x.days[i + 1] })).filter(({ d }) => d.date <= sunday && d.kind !== 'away' && !(d.date === x.today && (rodeToday || x.verdict === 'rest')));
  const plan: CardioPlan['days'] = [];
  const take = (ride: 'hard' | 'easy', cost: (o: (typeof open)[number]) => number | null) => {
    const best = open.filter((o) => !plan.some((p) => p.date === o.d.date))
      .map((o) => ({ date: o.d.date, c: cost(o) })).filter((o): o is { date: string; c: number } => o.c !== null).sort((a, b) => a.c - b.c)[0];
    if (best) plan.push({ date: best.date, ride });
    return !!best;
  };
  let noDay = false;
  for (let k = done.hard; k < goal.hard; k++) {
    const ok = take('hard', ({ d, i, next }) => {
      if (d.date === x.today && x.verdict === 'reduce') return null;
      if (typeOf(d) === avoid || typeOf(next) === avoid) return null;
      if ([...hardDates, ...plan.filter((p) => p.ride === 'hard').map((p) => p.date)].some((h) => gap(h, d.date) < 2)) return null;
      return (d.kind === 'rest' ? 0 : 1.5) + (party.includes(d.date) ? 1 : 0) + (party.includes(addDays(d.date, -1)) ? 2 : 0) + i * 0.15;
    });
    if (!ok) { noDay = true; break; }
  }
  // The other sessions stay easy; a missing hard ride is not swapped for an extra easy one.
  for (let k = done.total + Math.max(0, goal.hard - done.hard); k < goal.total; k++) {
    take('easy', ({ d, i }) => (typeOf(d) === avoid ? 1 : d.kind === 'rest' ? 0.5 : 0) + (plan.some((p) => gap(p.date, d.date) < 2) ? 0.5 : 0) + i * 0.1);
  }
  plan.sort((a, b) => a.date.localeCompare(b.date));

  const today = plan.find((p) => p.date === x.today)?.ride ?? null;
  const next = plan.find((p) => p.date > x.today);
  const nextText = next ? ` Next: ${next.ride === 'hard' ? 'the hard session' : 'an easy one'} ${dayName(next.date, x.today)}.` : '';
  const now = x.days.find((d) => d.date === x.today);
  let text: string;
  if (today === 'hard') {
    text = now?.kind === 'rest' ? 'Best day this week for the hard session: no lifting today and no legs tomorrow.'
      : `Today is the best day left for the hard session. Do it after your ${typeOf(now) ?? 'lifting'} workout, 3 hours later if you can.`;
  } else if (x.verdict === 'rest' && !rodeToday) text = 'Rest verdict today: no cardio.' + nextText;
  else if (today === 'easy') text = 'Easy cardio today: 20 to 45 min on any machine, at a pace where you can still talk.' + nextText;
  else if (done.hard >= goal.hard && done.total >= goal.total) text = 'This week\'s cardio is done.';
  else if (rodeToday) text = 'Today\'s cardio is done.' + nextText;
  else if (noDay && !next) text = 'No good day is left for the hard session this week. It starts fresh on Monday.';
  else text = 'No cardio planned today.' + nextText;
  return { goal, done, days: plan, today, text };
}

// ---------------------------------------------------------------- interval timer
export interface Step { kind: 'warm' | 'check' | 'hard' | 'float' | 'easy' | 'cool'; label: string; sec: number; watts: number | null; /** Interval or set number. */ n?: number; /** Shown in place of watts. */ show?: string }

/** 30/15: 3 sets of 13 × 30 s hard, 15 s easy, 3 min between sets (Rønnestad 2020). */
export const SHORT = { sets: 3, reps: 13, hardSec: 30, easySec: 15, restMin: 3 };

/** What the timer shows on machines without watts: the number for the hard part and a word for the easy part. */
export interface Show { target: string | null; light: string }

/** Every step of an interval session. `check` puts the 6 steady minutes of the bike check at the end of the warm-up. */
export function timerSteps(kind: HardKind, fb: FourByFour, watts: number | null, check: number | null, show?: Show): Step[] {
  const out: Step[] = [];
  const warm = fb.warmupMin * 60, chk = check !== null ? 6 * 60 : 0;
  const on = show ? { show: show.target ?? 'Hard' } : {}, off = show ? { show: show.light } : {};
  out.push({ kind: 'warm', label: 'Warm up', sec: Math.max(chk ? 180 : 0, warm - chk), watts: null, ...off });
  if (check !== null) {
    out.push({ kind: 'check', label: 'Bike check, steady', sec: chk, watts: check });
    out.push({ kind: 'easy', label: 'Easy', sec: 120, watts: null });
  }
  if (kind !== 'short') {
    const N = hardN(kind, fb), f = kind === '4x4' ? fb : FORMATS[kind];
    for (let n = 1; n <= N; n++) {
      out.push({ kind: 'hard', label: `Hard ${n} of ${N}`, sec: f.hardMin * 60, watts, n, ...on });
      if (n < N) out.push({ kind: 'easy', label: 'Easy', sec: f.easyMin * 60, watts: null, ...off });
    }
  } else {
    for (let n = 1; n <= SHORT.sets; n++) {
      for (let r = 1; r <= SHORT.reps; r++) {
        out.push({ kind: 'hard', label: `Set ${n} of ${SHORT.sets}, ${r} of ${SHORT.reps}`, sec: SHORT.hardSec, watts, n, ...on });
        // The last 15 s run into the easy minutes, so a set ends on its last hard block.
        if (r < SHORT.reps) out.push({ kind: 'float', label: `Easy, then ${r + 1} of ${SHORT.reps}`, sec: SHORT.easySec, watts: null, n, ...off });
      }
      if (n < SHORT.sets) out.push({ kind: 'easy', label: 'Easy between sets', sec: SHORT.restMin * 60, watts: null, ...off });
    }
  }
  out.push({ kind: 'cool', label: 'Cool down', sec: fb.cooldownMin * 60, watts: null, ...off });
  return out;
}

/** An easy workout: a gentle start and end around one steady block, with your talking-pace heart rate on screen. */
export function easySteps(min: number, zone: { moderate: number; hard: number } | null): Step[] {
  const edge = min >= 30 ? 5 : 3, show = zone ? `${zone.moderate}-${zone.hard - 1} bpm` : 'Talking pace';
  return [
    { kind: 'warm', label: 'Start gently', sec: edge * 60, watts: null, show: 'Light' },
    { kind: 'easy', label: 'Steady, you can still talk', sec: (min - 2 * edge) * 60, watts: null, show },
    { kind: 'cool', label: 'Slow down', sec: edge * 60, watts: null, show: 'Light' },
  ];
}

/**
 * The max heart rate test (idea 113), as NTNU's exercise group describes it: a good warm-up, two hard 4-minute
 * intervals with 3 easy minutes, then a third where you speed up after 2 minutes and go on until you can't.
 */
export function maxTestSteps(fb: FourByFour, watts: number | null): Step[] {
  const hard = (n: number, sec: number, label: string, w = watts): Step => ({ kind: 'hard', label, sec, watts: w, n });
  const easy: Step = { kind: 'easy', label: 'Easy', sec: 180, watts: null };
  return [
    { kind: 'warm', label: 'Warm up until you sweat', sec: Math.max(10, fb.warmupMin) * 60, watts: null },
    hard(1, 240, 'Hard 1 of 2'), easy, hard(2, 240, 'Hard 2 of 2'), easy,
    hard(3, 120, 'Hard, then all out'), hard(4, 240, 'All out: keep adding watts', null),
    { kind: 'cool', label: 'Cool down', sec: 600, watts: null },
  ];
}

export const totalSec = (steps: Step[]) => steps.reduce((n, s) => n + s.sec, 0);

/**
 * Lock-screen alerts of a ride still to come (idea 99): each change of effort. In the 30/15 only the start and end of a
 * set, not every 30 s. `startedAt` is the ride's start as if it had run without pauses or skips.
 */
export function rideAlerts(steps: Step[], startedAt: number, now: number): { at: string; title: string; body: string }[] {
  const out: { at: string; title: string; body: string }[] = [];
  const min = (sec: number) => `${Math.round((sec / 60) * 10) / 10} min`;
  let t = startedAt;
  steps.forEach((s, i) => {
    const prev = steps[i - 1];
    if (i > 0 && t > now && !(s.n && prev.n === s.n)) {
      const set = steps.filter((x) => x.n === s.n && x.kind === 'hard').length > 1;
      out.push({ at: new Date(t).toISOString(), title: s.kind === 'hard' && set ? s.label.split(',')[0] : s.label,
        body: `${set && s.kind === 'hard' ? `${SHORT.reps} × ${s.sec} s` : min(s.sec)}${s.watts ? ` at ${s.watts} W` : s.show ? `, ${s.show.replace(/^[A-Z]/, (x) => x.toLowerCase())}` : s.kind === 'hard' ? ', hard' : ', light'}` });
    }
    t += s.sec * 1000;
  });
  if (t > now) out.push({ at: new Date(t).toISOString(), title: 'Cardio done', body: 'Open the app to save it.' });
  return out;
}

/** Where the ride is after `elapsed` seconds. */
export function timerAt(steps: Step[], elapsed: number): { i: number; left: number; done: boolean } {
  let t = Math.max(0, elapsed);
  for (let i = 0; i < steps.length; i++) {
    if (t < steps[i].sec) return { i, left: Math.ceil(steps[i].sec - t), done: false };
    t -= steps[i].sec;
  }
  return { i: steps.length - 1, left: 0, done: true };
}

/** When a ride ended: at its last step when it ran to the end, however late you save it; at the pause when you stopped in one. */
export function rideEnd(r: { steps: Step[]; startedAt: number; offset: number; pausedAt: number | null }, now: number): number {
  return Math.min(r.pausedAt ?? now, r.startedAt - r.offset + totalSec(r.steps) * 1000);
}

/** Fills in when each step up to `i` began, for the ones that passed while the screen was off. `start` is the ride's start as if it had run without pauses or skips. */
export function fillBegan(steps: Step[], began: Record<number, number>, start: number, i: number): Record<number, number> {
  const out = { ...began };
  for (let k = i; k >= 0 && out[k] === undefined; k--) out[k] = start + totalSec(steps.slice(0, k)) * 1000;
  return out;
}

/** Real clock times of each interval (4x4) or set (30/15), from when each step began. Only the ones you finished. */
export function intervalWindows(steps: Step[], began: Record<number, number>, endedAt: number, reached: number): { n: number; from: number; to: number }[] {
  const out = new Map<number, { n: number; from: number; to: number; whole: boolean }>();
  steps.forEach((s, i) => {
    if (s.kind !== 'hard' || !s.n || began[i] === undefined) return;
    const to = i < reached ? began[i + 1] ?? began[i] + s.sec * 1000 : endedAt;
    const full = i < reached && to - began[i] >= s.sec * 900;
    const w = out.get(s.n);
    if (w) { w.to = to; w.whole = w.whole && full; } else out.set(s.n, { n: s.n, from: began[i], to, whole: full });
  });
  const lastOf = (n: number) => steps.reduce((k, s, i) => (s.kind === 'hard' && s.n === n ? i : k), -1);
  return [...out.values()].filter((w) => w.whole && lastOf(w.n) < reached).map(({ n, from, to }) => ({ n, from, to }));
}
