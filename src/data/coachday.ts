// The coach's day-to-day side in the app (coach round 2): injuries that keep movements out of the plan (idea 18),
// a session edited in the Claude chat (idea 12), goals with a date (idea 20), notes from the coach (ideas 19, 23)
// and "Ask the coach" links (idea 24). Pure functions; the loading and saving is in coach.ts.
import type { Exercise, SetPlan } from '../rules/types';
import type { SoreLift } from '../rules/sore';
import { movementOf } from './library';
import { addDays } from '../lib/dates';

export interface LadderStep { step: number; text: string; done_on: string | null }
export interface PainCheck { date: string; pain: number; note?: string | null }
export interface Injury {
  id: string; area: string; side: 'left' | 'right' | 'both' | null; started_on: string; status: 'active' | 'healed'; healed_on: string | null;
  avoid_movements: string[]; avoid_exercises: string[]; ladder: LadderStep[]; checks: PainCheck[]; note: string | null; see_doctor_by: string | null;
}
export interface Goal {
  id: string; kind: 'weight' | 'lift' | 'waist' | 'habit'; title: string; exercise_id: string | null;
  habit: 'sessions_per_week' | 'protein_days' | 'sleep_7h' | 'steps_days' | null;
  start_value: number | null; target_value: number; start_date: string; by_date: string; status: 'active' | 'done' | 'dropped'; note: string | null;
}
export interface CoachMessage { id: string; kind: 'message' | 'debrief'; text: string; session_id: string | null; show_until: string | null; read_at: string | null; created_at: string }

// ------------------------------------------------------------------ injuries
/** Is this exercise kept out by an active injury? Returns the injury's area, or null. */
export function injuredBy(ex: Pick<Exercise, 'id' | 'name' | 'movement'> | undefined, injuries: Injury[]): string | null {
  if (!ex) return null;
  const mv = movementOf(ex);
  const hit = injuries.find((i) => i.status === 'active' && (i.avoid_exercises.includes(ex.id) || (!!mv && i.avoid_movements.includes(mv))));
  return hit ? hit.area : null;
}

/** Leaves out the exercises an active injury avoids. skipped: their exercise ids. */
export function avoidInjured<T extends { exerciseId: string }>(items: T[], exercises: Exercise[], injuries: Injury[]): { items: T[]; skipped: string[] } {
  if (!injuries.some((i) => i.status === 'active')) return { items, skipped: [] };
  const skipped: string[] = [];
  const kept = items.filter((it) => {
    const out = injuredBy(exercises.find((e) => e.id === it.exerciseId), injuries) !== null;
    if (out) skipped.push(it.exerciseId);
    return !out;
  });
  return { items: kept.map((it, i) => ({ ...it, position: i })), skipped };
}

/** The program's lifts an injury kept out come back lighter (60%, 80%, usual: rules/sore) once it has healed. */
export function comeBack(i: Injury, others: Injury[], program: Exercise[], sore: SoreLift[], today: string): SoreLift[] {
  const back = program.filter((e) => injuredBy(e, [i]) !== null && injuredBy(e, others.filter((o) => o.id !== i.id)) === null);
  const ids = new Set(back.map((e) => e.id));
  return [...sore.filter((x) => !(ids.has(x.exerciseId) && (!x.backFrom || x.since === i.started_on))), ...back.map((e) => ({ exerciseId: e.id, since: i.started_on, swapTo: null, backFrom: today }))];
}

/** The next ladder step not done yet. */
export const nextStep = (i: Injury) => i.ladder.filter((s) => !s.done_on).sort((a, b) => a.step - b.step)[0] ?? null;

/** Pain trend from the checks: last value and the change over the last 7 days. */
export function painTrend(i: Injury, today: string): { last: number | null; lastDate: string | null; change7: number | null; checkedToday: boolean } {
  const c = [...i.checks].sort((a, b) => a.date.localeCompare(b.date));
  const last = c.at(-1) ?? null;
  const week = c.filter((x) => x.date <= addDays(today, -7)).at(-1) ?? null;
  return { last: last?.pain ?? null, lastDate: last?.date ?? null, change7: last && week ? last.pain - week.pain : null, checkedToday: last?.date === today };
}

/** Adds (or replaces) today's pain check. */
export function withCheck(i: Injury, date: string, pain: number, note?: string): PainCheck[] {
  return [...i.checks.filter((c) => c.date !== date), { date, pain: Math.max(0, Math.min(10, Math.round(pain))), note: note ?? null }]
    .sort((a, b) => a.date.localeCompare(b.date)).slice(-120);
}

// ------------------------------------------------------------------ a session edited in chat
export interface SessionPlan { date: string; day: string; exercises: { id: string; sets: { w: number; r: number }[] }[]; note?: string | null }

/**
 * Today's session as the coach and you edited it in the chat: the exercises in its order, each with its sets.
 * make(id, position) builds an item for an exercise the base plan doesn't have (a swap). Unknown ids are left out.
 */
export function applySessionPlan<T extends { exerciseId: string; plan: SetPlan[]; position: number }>(
  items: T[], plan: SessionPlan, make: (id: string, position: number) => T | null,
): { items: T[]; missing: string[] } {
  const missing: string[] = [];
  const out: T[] = [];
  for (const [i, x] of plan.exercises.entries()) {
    const base = items.find((it) => it.exerciseId === x.id) ?? make(x.id, i);
    if (!base) { missing.push(x.id); continue; }
    const sets = x.sets.filter((s) => Number.isFinite(s.w) && s.w >= 0 && Number.isInteger(s.r) && s.r >= 1 && s.r <= 50).slice(0, 10);
    if (!sets.length) continue;
    out.push({ ...base, position: out.length, plan: sets.map((s) => ({ weight: s.w, reps: s.r, min: false })) });
  }
  return { items: out, missing };
}

// ------------------------------------------------------------------ goals
export interface GoalProgress { current: number | null; pct: number | null; expectedPct: number; onTrack: boolean | null; daysLeft: number }

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/**
 * How far a goal has come. For weight, lift and waist: from start_value to target_value, against the time gone.
 * For a habit: this week's count against the weekly target (current is the count).
 */
export function goalProgress(g: Goal, current: number | null, today: string): GoalProgress {
  const total = Math.max(1, days(g.start_date, g.by_date));
  const expectedPct = Math.max(0, Math.min(1, days(g.start_date, today) / total));
  const daysLeft = Math.max(0, days(today, g.by_date));
  if (current === null) return { current, pct: null, expectedPct, onTrack: null, daysLeft };
  if (g.kind === 'habit') {
    const pct = g.target_value > 0 ? Math.min(1, current / g.target_value) : 1;
    return { current, pct, expectedPct, onTrack: pct >= 1 ? true : null, daysLeft };
  }
  const start = g.start_value ?? current;
  const span = g.target_value - start;
  const pct = span === 0 ? 1 : Math.max(0, Math.min(1, (current - start) / span));
  return { current, pct, expectedPct, onTrack: pct + 0.1 >= expectedPct, daysLeft };
}

/** This week's (Mon-Sun) count for a habit goal. */
export function habitCount(habit: NonNullable<Goal['habit']>, monday: string, today: string, d: {
  sessions: { date: string }[]; proteinDays: { date: string; protein: number; target: number }[];
  sleep: { date: string; h: number | null }[]; steps: { date: string; steps: number }[]; stepsGoal: number;
}): number {
  const inWeek = (x: string) => x >= monday && x <= today;
  switch (habit) {
    case 'sessions_per_week': return new Set(d.sessions.filter((s) => inWeek(s.date)).map((s) => s.date)).size;
    case 'protein_days': return d.proteinDays.filter((x) => inWeek(x.date) && x.protein >= x.target).length;
    case 'sleep_7h': return d.sleep.filter((x) => inWeek(x.date) && (x.h ?? 0) >= 7).length;
    case 'steps_days': return d.steps.filter((x) => inWeek(x.date) && x.steps >= d.stepsGoal).length;
  }
}

// ------------------------------------------------------------------ messages
/** Messages to show on Today: unread, not past show_until, newest first (debriefs show on their session instead). */
export const showMessages = (m: CoachMessage[], today: string) => m
  .filter((x) => x.kind === 'message' && !x.read_at && (!x.show_until || x.show_until >= today))
  .sort((a, b) => b.created_at.localeCompare(a.created_at));

// ------------------------------------------------------------------ ask the coach (idea 24)
/** A link that opens a new Claude chat with the question typed in. */
export const askLink = (q: string) => `https://claude.ai/new?q=${encodeURIComponent(`${q} (Use my gym coach connector.)`)}`;
