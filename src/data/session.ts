// The session in progress. Kept on the phone (survives closing the app) and mirrored to the database via the outbox.
import { useEffect, useState } from 'preact/hooks';
import type { SetPlan } from '../rules/types';
import type { Readiness } from '../rules/gate';
import { save } from './outbox';
import { feedbackOf, type Pump, type Joints } from '../rules/feedback';

export interface LoggedSet {
  id: string; set_number: number; weight: number; reps: number;
  recommended_weight: number | null; recommended_reps: number | null;
  pain: boolean; logged_at: string; newBest?: boolean;
}
export interface SessionItem {
  key: string; exerciseId: string; slotId: string | null; position: number;
  plan: SetPlan[]; E: number | null; reason: string; logged: LoggedSet[];
  stoppedForPain?: boolean; isAbs?: boolean;
  /** At the machine's max (plan adds reps only). */ maxed?: boolean;
  /** Why today's bodyweight moved the rep targets. */ bwNote?: string;
  /** Paired with the next exercise: no rest after this one's set. */ superset?: boolean;
  /** Warm-up sets done. Kept apart from `logged`, so no target, record or count ever sees them. */ warm?: LoggedSet[];
  /** Warm-ups to do when changed by hand: skipped or added. */ warmTarget?: number;
  /** Pump and joints after the exercise (idea 71). */ pump?: Pump; joints?: Joints;
}
export interface ActiveSession {
  id: string; date: string; dayType: string; startedAt: string; programVersionId: string | null;
  bodyweight: number | null; readiness: Readiness | null; goHome: boolean; stopped: boolean; stopReason: string | null;
  excludedReason: string | null; recoveryMode?: 'normal' | 'stop_short' | 'reduced'; restEndsAt: number | null; restTotal?: number; /** Why this rest is longer or shorter than usual (adaptive rest). */ restNote?: string | null; items: SessionItem[]; finishedAt?: string;
}

const KEY = 'gym:active-session';
const listeners = new Set<(s: ActiveSession | null) => void>();

export function getActive(): ActiveSession | null {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}
export function setActive(s: ActiveSession | null) {
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
  listeners.forEach((l) => l(s));
}
export function useActive(): ActiveSession | null {
  const [s, setS] = useState(getActive());
  useEffect(() => { listeners.add(setS); return () => { listeners.delete(setS); }; }, []);
  return s;
}

/** Writes the session row (insert or update) through the outbox. */
export function saveSessionRow(s: ActiveSession, extra: Record<string, unknown> = {}) {
  save('sessions', {
    id: s.id, date: s.date, day_type: s.dayType, program_version_id: s.programVersionId,
    started_at: s.startedAt, ended_at: s.finishedAt ?? null, readiness: s.readiness,
    stopped: s.stopped, stop_reason: s.stopReason,
    excluded_from_stall: s.stopped || !!s.excludedReason, exclude_reason: s.stopped ? 'Stop rule' : s.excludedReason,
    feedback: feedbackOf(s.items), source: 'app', ...extra,
  });
}

export function saveSetRow(s: ActiveSession, item: Pick<SessionItem, 'exerciseId'>, set: LoggedSet, extra: Record<string, unknown> = {}) {
  save('sets', {
    id: set.id, session_id: s.id, exercise_id: item.exerciseId, set_number: set.set_number, kind: 'working',
    reps: set.reps, weight: set.weight, bodyweight: s.bodyweight,
    recommended_weight: set.recommended_weight, recommended_reps: set.recommended_reps,
    pain: set.pain, logged_at: set.logged_at, source: 'app', ...extra,
  });
}

/**
 * The exercise to do now: the one you last did a set of (warm-ups count) while it isn't finished, else the first
 * one not finished. Inside a superset the partner (the next exercise) comes up until it has as many sets as the first.
 */
export function currentItemKey(items: SessionItem[]): string | undefined {
  const open = (i: SessionItem | undefined) => !!i && i.logged.length < i.plan.length && !i.stoppedForPain;
  const lastAt = (i: SessionItem) => [...(i.warm ?? []), ...i.logged].reduce((t, x) => (x.logged_at > t ? x.logged_at : t), '');
  let k = items.findIndex(open);
  items.forEach((i, j) => { if (open(i) && lastAt(i) > lastAt(items[k])) k = j; });
  if (k > 0 && items[k - 1].superset && open(items[k - 1])) k -= 1;
  if (k < 0) return undefined;
  const it = items[k], partner = items[k + 1];
  if (it.superset && open(partner) && it.logged.length > partner!.logged.length) return partner!.key;
  return it.key;
}
