import type { Settings } from '../config/defaults';
import { addDays, localDate, uuid } from '../lib/dates';
import { recommend } from '../rules/recommend';
import { STOP_SHORT_PREFIX } from '../rules/recovery';
import { absToday, daysInARow, nextDayType } from '../rules/rotation';
import { bodyweightToday, historyFor, type TrainingData } from './training';
import type { ActiveSession, SessionItem } from './session';

export function suggestedDay(d: TrainingData, s: Settings) {
  const today = localDate();
  const past = d.sessions.filter((x) => x.date < today || x.date === today);
  return {
    dayType: nextDayType(s.training.rotation, past.map((x) => x.day_type)),
    inARow: daysInARow(d.sessions.map((x) => x.date), today),
  };
}

export function planItem(d: TrainingData, s: Settings, dayType: string, exerciseId: string, slot: { id: string; sets: number; start_weight: number | null; position: number } | null,
  bw: number | null, position: number, isAbs = false): SessionItem {
  const ex = d.exercises.find((e) => e.id === exerciseId)!;
  const r = recommend({
    exercise: ex,
    // A session that stopped 2 short on purpose (recovery) is skipped as the base for reps.
    history: historyFor({ ...d, sessions: d.sessions.filter((x) => !x.exclude_reason?.startsWith(STOP_SHORT_PREFIX)) }, exerciseId), dayType, sets: slot?.sets ?? 3, bodyweight: bw,
    startWeight: slot?.start_weight ?? null, maxRepsForProjection: s.training.maxRepsForProjection,
    windowStart: addDays(localDate(), -s.training.e1rmWindowDays),
  });
  return { key: uuid(), exerciseId, slotId: slot?.id ?? null, position, plan: r.sets, E: r.baseE1rm, reason: r.reason, logged: [], isAbs };
}

/** Abs rule: every other push/pull session, alternating the abs exercises. Returns today's abs exercise or null. */
export function absPlan(d: TrainingData, s: Settings, dayType: string): { suggested: string | null; next: string | null } {
  const absSlots = d.slots.filter((x) => x.abs_rotation).sort((a, b) => a.position - b.position);
  const absIds = absSlots.map((x) => x.exercise_id);
  const nonLeg = d.sessions.filter((x) => x.day_type !== 'legs' && s.training.rotation.includes(x.day_type));
  const absHist = nonLeg.map((x) => d.sets.find((st) => st.session_id === x.id && absIds.includes(st.exercise_id))?.exercise_id ?? null);
  const suggested = absToday(dayType, absHist, absIds);
  // The exercise to use if abs are switched on by hand.
  const next = suggested ?? absToday('push', [...absHist, null], absIds);
  return { suggested, next };
}

/** adjust: how recovery changes the session (fewer sets or stop 2 short; weights never change). */
export function buildSession(d: TrainingData, s: Settings, dayType: string, absOn?: boolean,
  adjust?: { mode: 'normal' | 'stop_short' | 'reduced'; exclude: string | null }): ActiveSession {
  const bw = bodyweightToday(d);
  const main = d.slots.filter((x) => x.day_type === dayType && !x.backup_for).sort((a, b) => a.position - b.position);
  const items = main.map((slot, i) => planItem(d, s, dayType, slot.exercise_id, slot, bw, i));
  const ab = absPlan(d, s, dayType);
  const absId = absOn === undefined ? ab.suggested : absOn ? ab.next : null;
  const absSlots = d.slots.filter((x) => x.abs_rotation);
  if (absId) {
    const slot = absSlots.find((x) => x.exercise_id === absId)!;
    items.push(planItem(d, s, dayType, absId, slot, bw, items.length, true));
  }
  return {
    id: uuid(), date: localDate(), dayType, startedAt: new Date().toISOString(), programVersionId: d.programVersionId,
    bodyweight: bw, readiness: null, goHome: false, stopped: false, stopReason: null,
    excludedReason: adjust?.exclude ?? null,
    recoveryMode: adjust?.mode ?? 'normal', restEndsAt: null,
    items: adjust?.mode === 'reduced' ? items.map((it) => ({ ...it, plan: it.plan.slice(0, s.training.reducedSessionSets) }))
      : adjust?.mode === 'stop_short' ? items.map((it) => ({ ...it, plan: it.plan.map((p) => ({ ...p, reps: Math.max(1, p.reps - 2), min: false })) }))
      : items,
  };
}
