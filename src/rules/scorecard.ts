// The weekly scorecard (Monday-Sunday) and the app's own actions for the next week. Pure: no database, no clock.
import { addDays, fmtDay } from '../lib/dates';
import type { Settings } from '../config/defaults';
import type { Exercise } from './types';
import { isHardKind } from './cardio';
import { stallStatus, type StatSession } from './stats';
import { cleanAverage, trend, type FlaggedWeighIn } from './weight';
import { adherence, type DayRow } from './target';
import type { Target } from './nutrition';
import { dueDates, dueState, type CheckinRow, type Due } from './checkin';

export interface ScoreInput {
  weekStart: string;
  today: string;
  s: Settings;
  sessions: { id: string; date: string; day_type: string; exclude_reason?: string | null }[];
  exercises: Exercise[];
  perExercise: Map<string, StatSession[]>;
  bodyweight: number | null;
  weighIns: FlaggedWeighIn[];
  recovery: { date: string; sleep_h: number | null }[];
  partyDates: string[];
  /** Food totals for each day of the week (from dayTotals). */
  food: DayRow[] | null;
  targets: Target[];
  checkins: CheckinRow[];
  cardio: { date: string; kind: string }[];
}

export interface Scorecard {
  from: string; to: string;
  sessions: { done: number; planned: number | null; byType: Record<string, number>; notCounted: number };
  stalled: string[]; deload: string[];
  weight: { avg: number | null; n: number; low: boolean; vsPrev: number | null; trend: { perWeek: number; low: number; high: number } | null };
  food: { on: number; n: number; pct: number | null; proteinMisses: number; estimated: number; missing: number } | null;
  party: { week: number; month: number; allowance: number };
  shortSleep: number; sleepNights: number;
  checkin: Due | null;
  cardio: { fourByFour: number; sprint: number; other: number };
  targetCheckDue: string | null;
}

export function scorecard(x: ScoreInput): Scorecard {
  const { s } = x, from = x.weekStart, to = addDays(from, 6);
  const inWeek = (d: string) => d >= from && d <= to;

  const ws = x.sessions.filter((q) => inWeek(q.date));
  const byType: Record<string, number> = {};
  for (const q of ws) byType[q.day_type] = (byType[q.day_type] ?? 0) + 1;

  const stalled: string[] = [], deload: string[] = [];
  for (const ex of x.exercises.filter((e) => e.active)) {
    const sess = (x.perExercise.get(ex.id) ?? []).filter((q) => q.date <= to);
    if (!sess.some((q) => inWeek(q.date))) continue; // judged only for lifts done that week
    const st = stallStatus(ex, sess, s.training.maxRepsForProjection,
      { windowDays: s.training.e1rmWindowDays, since: s.body.startDate, bw: x.bodyweight, stallAfter: s.training.stall.sessionsWithoutProgress, deloadPct: s.training.stall.deloadDropPct / 100 });
    if (st.deload) deload.push(ex.name); else if (st.stalled) stalled.push(ex.name);
  }

  const avg = cleanAverage(x.weighIns, to, s.body), prev = cleanAverage(x.weighIns, addDays(to, -7), s.body);
  const tr = trend(x.weighIns, to);

  let food: Scorecard['food'] = null;
  if (x.food) {
    const tf = (d: string) => { let b: Target | null = null; for (const t of x.targets) if (t.start_date <= d && (!b || t.start_date > b.start_date)) b = t; return b; };
    const a = adherence(x.food, tf);
    const proteinMisses = x.food.filter((r) => { const t = tf(r.date); return t && r.t.status === 'logged' && r.t.protein < t.protein_floor; }).length;
    food = { ...a, proteinMisses, estimated: x.food.filter((r) => r.t.status === 'estimated').length, missing: x.food.filter((r) => r.t.status === 'empty' || r.t.status === 'partly').length };
  }

  const month = to.slice(0, 7);
  const nights = x.recovery.filter((r) => inWeek(r.date) && r.sleep_h !== null);

  // The check-in due in this week (if any), judged as of the end of the week, or today if earlier.
  const asOf = x.today < to ? x.today : to;
  const due = dueDates(s.body, to).find(inWeek);
  const checkin = due ? dueState(due, asOf, x.checkins, s.body) : null;

  const cw = x.cardio.filter((c) => inWeek(c.date));
  let targetCheckDue: string | null = null;
  if (s.nutrition.targetCheck.startDate) {
    for (let d = s.nutrition.targetCheck.startDate; d <= to; d = addDays(d, s.nutrition.targetCheck.everyDays)) if (inWeek(d)) targetCheckDue = d;
  }

  // Planned = a fixed number if set, else the average of the 4 weeks before, rounded (4.6 -> 5).
  const before = x.sessions.filter((q) => q.date >= addDays(from, -28) && q.date < from).length;
  const planned = s.scorecard.plannedSessionsPerWeek ?? (before ? Math.round(before / 4) : null);

  return {
    from, to,
    sessions: { done: ws.length, planned, byType, notCounted: ws.filter((q) => q.exclude_reason).length },
    stalled, deload,
    weight: { avg: avg.avg, n: avg.n, low: avg.lowConfidence, vsPrev: avg.avg !== null && prev.avg !== null ? avg.avg - prev.avg : null, trend: tr ? { perWeek: tr.perWeek, low: tr.low, high: tr.high } : null },
    food,
    party: { week: x.partyDates.filter(inWeek).length, month: x.partyDates.filter((d) => d.startsWith(month)).length, allowance: s.lifestyle.partyDaysPerMonth },
    shortSleep: nights.filter((r) => r.sleep_h! < s.recovery.shortSleepH).length, sleepNights: nights.length,
    checkin,
    cardio: { fourByFour: cw.filter((c) => isHardKind(c.kind)).length, sprint: cw.filter((c) => c.kind === 'sprint').length, other: cw.filter((c) => c.kind === 'easy' || c.kind === 'other').length },
    targetCheckDue,
  };
}

/**
 * The app's own actions for the week after `card` (rule-based, no AI): stall and deload fixes, protein,
 * the weekly 4x4, and the check-in and target check due that week.
 */
export function ruleActions(card: Scorecard, s: Settings, protein: number | null): string[] {
  const out: string[] = [];
  for (const n of card.deload) out.push(`${n}: deload watch. Check sleep and illness, then one lighter session with half the sets`);
  for (const n of card.stalled) out.push(`${n}: stalled. Hold the weight and add reps (or rest-pause); next, move it earlier; then swap the variation`);
  if (card.food && card.food.proteinMisses >= 2 && protein) out.push(`Protein at or over ${protein} g every day (missed on ${card.food.proteinMisses} days)`);
  if (card.cardio.fourByFour === 0) out.push('One hard cardio session, not on legs day or the day before');
  const next = addDays(card.to, 1), end = addDays(next, 6);
  const due = dueDates(s.body, end).find((d) => d >= next && d <= end);
  if (due) out.push(`Check-in on ${fmtDay(due, false)}: tape and photos, fasted, after the toilet`);
  if (s.nutrition.targetCheck.startDate) {
    for (let d = s.nutrition.targetCheck.startDate; d <= end; d = addDays(d, s.nutrition.targetCheck.everyDays)) {
      if (d >= next) { out.push(`Target check on ${fmtDay(d, false)}`); break; }
    }
  }
  return out;
}

/** Has this week's own action been done already (24 Dec)? The ride, the check-in and the target check can be read
 *  from what you logged; other actions (protein, a lift) return null, because only the week's end can tell. */
export function actionDone(text: string, x: { monday: string; today: string; cardio: { date: string; kind: string }[]; checkins: CheckinRow[]; targets: Target[]; s: Settings }): boolean | null {
  const sunday = addDays(x.monday, 6);
  if (/^One (4x4|hard cardio)/.test(text)) return x.cardio.some((c) => c.date >= x.monday && c.date <= sunday && isHardKind(c.kind));
  if (text.startsWith('Check-in on ')) {
    const due = dueDates(x.s.body, sunday).find((d) => d >= x.monday && d <= sunday);
    if (!due) return null;
    const st = dueState(due, x.today, x.checkins, x.s.body).state;
    return st === 'done' || st === 'skipped';
  }
  if (text.startsWith('Target check on ')) return x.targets.some((t) => t.start_date >= x.monday && t.start_date <= x.today && (t.reason ?? '').startsWith('Check '));
  return null;
}
