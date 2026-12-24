// "Did it help?" (idea 98): four weeks after you tap a tip, the strength of the lifts it touched is compared with the
// four weeks before, and you keep the change or put it back. Pure: no database, no clock.
import { linFit } from './trendline';
import { sessionE1rm, type StatSession } from './stats';
import { addDays } from '../lib/dates';
import type { Exercise } from './types';

/** Judged after this many days; with too few sessions by then it waits until the second number. */
export const TRIAL_DAYS = 28;
export const TRIAL_MAX_DAYS = 42;
/** A smaller difference than this (% strength per 4 weeks) is never called a result. */
export const TRIAL_MIN_PCT = 1;

/** Strength growth in % per 4 weeks, its standard error, and how many lifts it rests on. */
export interface Growth { pct: number; se: number; lifts: number }

export interface Undo {
  slots?: { id: string; sets?: number; position?: number; exercise_id?: string }[];
  /** A swap: the exercise to bring back and the one to retire. */
  bringBack?: string; retire?: string;
  /** Taken off today's target again. */
  kcal?: number; carbs?: number;
  /** The protein numbers from before. */
  proteinFloor?: number; protein?: number;
}

export interface Trial {
  id: string;
  /** The tip's id and the change in words. */
  tip: string; title: string;
  at: string;
  /** Exercises whose strength is read after the change. */
  lifts: string[];
  before: Growth | null;
  /** Null when there is nothing to put back (a deload week). */
  undo: Undo | null;
  /** Your answer, with the numbers it was based on. */
  done?: { on: string; as: 'kept' | 'undone' | 'closed'; after: Growth | null } | null;
}

/** Average strength growth of these lifts from `from` to `to`, from counted sessions only (needs 4 over a week or more). */
export function growth(per: Map<string, StatSession[]>, exercises: Exercise[], lifts: string[], from: string, to: string, maxReps: number, bw: number | null): Growth | null {
  const rates: { pct: number; v: number }[] = [];
  for (const id of new Set(lifts)) {
    const ex = exercises.find((e) => e.id === id);
    if (!ex) continue;
    const pts = (per.get(id) ?? []).filter((x) => x.counted && x.date >= from && x.date <= to).map((x) => ({ date: x.date, y: sessionE1rm(ex, x.sets, maxReps, bw) })).filter((p) => p.y > 0);
    const f = linFit(pts);
    if (!f) continue;
    const mean = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    const t = pts.map((p) => Date.parse(p.date) / 864e5), mt = t.reduce((a, b) => a + b, 0) / t.length;
    const sxx = t.reduce((a, v) => a + (v - mt) ** 2, 0);
    const res = pts.reduce((a, p) => a + (p.y - f.at(p.date)) ** 2, 0) / (pts.length - 2);
    const k = (28 / mean) * 100;
    rates.push({ pct: f.perDay * k, v: (res / sxx) * k * k });
  }
  if (!rates.length) return null;
  const n = rates.length, r1 = (x: number) => Math.round(x * 10) / 10;
  return { pct: r1(rates.reduce((a, r) => a + r.pct, 0) / n), se: r1(Math.sqrt(rates.reduce((a, r) => a + r.v, 0)) / n), lifts: n };
}

export type Verdict = { state: 'running'; until: string } | { state: 'due'; result: 'better' | 'worse' | 'same' | 'unclear'; after: Growth | null };

/** Where a check stands today: still running, or ready to answer with what the numbers say. */
export function judge(t: Trial, after: Growth | null, today: string): Verdict {
  const until = addDays(t.at, TRIAL_DAYS);
  if (today < until) return { state: 'running', until };
  if (!after && today < addDays(t.at, TRIAL_MAX_DAYS)) return { state: 'running', until: addDays(t.at, TRIAL_MAX_DAYS) };
  if (!after || !t.before) return { state: 'due', result: 'unclear', after };
  const diff = after.pct - t.before.pct;
  const need = Math.max(TRIAL_MIN_PCT, Math.hypot(after.se, t.before.se));
  return { state: 'due', result: diff > need ? 'better' : diff < -need ? 'worse' : 'same', after };
}

/** One check per tip and target at a time: a new one replaces an open one for the same tip. Keeps the last 20 answers. */
export function addTrial(list: Trial[], t: Trial): Trial[] {
  const open = list.filter((x) => !x.done && x.tip !== t.tip), done = list.filter((x) => x.done);
  return [...done.slice(-20), ...open, t];
}
