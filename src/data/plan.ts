import type { Settings } from '../config/defaults';
import { addDays, localDate, uuid } from '../lib/dates';
import { recommend } from '../rules/recommend';
import { deloadAdjust, isStopShort, sessionAdjust, verdictFor, type SessionAdjust } from '../rules/recovery';
import { daysOff } from '../rules/links';
import type { BodyData } from './body';
import { absToday, daysInARow, nextDayType } from '../rules/rotation';
import { lighter, soreDay, soreState } from '../rules/sore';
import { bodyweightToday, historyFor, type TrainingData } from './training';
import type { ActiveSession, SessionItem } from './session';
import { isLiftDay } from '../lib/days';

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
  const past = historyFor({ ...d, sessions: d.sessions.filter((x) => !isStopShort(x.exclude_reason)) }, exerciseId);
  // A sore lift (idea 102) is planned from before it hurt; coming back, at a share of that weight.
  const trained = historyFor(d, exerciseId).map((x) => x.date); // every session counts as a step back, also one stopped 2 short
  const sore = (s.training.sore ?? []).filter((x) => x.exerciseId === exerciseId);
  const now = sore.map((x) => soreState(x, trained, localDate())).find((x) => x.kind === 'back');
  const r = recommend({
    exercise: ex,
    // A session that stopped 2 short on purpose (recovery) is skipped as the base for reps.
    history: past.filter((x) => !sore.some((e) => soreDay(e, trained, x.date))), dayType, sets: slot?.sets ?? 3, bodyweight: bw,
    startWeight: slot?.start_weight ?? null, maxRepsForProjection: s.training.maxRepsForProjection, usualDrop: !!s.training.usualDrop,
    windowStart: addDays(localDate(), -s.training.e1rmWindowDays),
  });
  if (now?.kind === 'back') return { key: uuid(), exerciseId, slotId: slot?.id ?? null, position, plan: lighter(ex, r.sets, now.frac, bw), E: r.baseE1rm === null ? null : r.baseE1rm * now.frac,
    reason: r.reason, logged: [], isAbs, maxed: false, bwNote: `Coming back from sore: ${Math.round(now.frac * 100)}% of your usual weight. Stop if it hurts.` };
  return { key: uuid(), exerciseId, slotId: slot?.id ?? null, position, plan: r.sets, E: r.baseE1rm, reason: r.reason, logged: [], isAbs, maxed: r.maxed, bwNote: r.bwNote };
}

/** Abs rule: every other session (leg days included), alternating the abs exercises. Returns today's abs exercise or null. */
export function absPlan(d: TrainingData, s: Settings): { suggested: string | null; next: string | null } {
  const absSlots = d.slots.filter((x) => x.abs_rotation).sort((a, b) => a.position - b.position);
  const absIds = absSlots.map((x) => x.exercise_id);
  const hist = d.sessions.filter((x) => isLiftDay(x.day_type, s.training.rotation));
  const absHist = hist.map((x) => d.sets.find((st) => st.session_id === x.id && absIds.includes(st.exercise_id))?.exercise_id ?? null);
  const suggested = absToday(absHist, absIds);
  // The exercise to use if abs are switched on by hand.
  const next = suggested ?? absToday([...absHist, null], absIds);
  return { suggested, next };
}

/** What to do for a lift today: itself, its swap while it is sore, or null to leave it out (no swap, the swap hurts too, or it is already in the session). */
export function soreSwap(d: TrainingData, s: Settings, exerciseId: string, inSession: string[]): string | null {
  const out = (s.training.sore ?? []).filter((x) => !x.backFrom), e = out.find((x) => x.exerciseId === exerciseId);
  if (!e) return exerciseId;
  return e.swapTo && !out.some((x) => x.exerciseId === e.swapTo) && d.exercises.some((x) => x.id === e.swapTo) && !inSession.includes(e.swapTo) ? e.swapTo : null;
}

/** How today changes a session: a deload week, recovery, or the first session after a break. One place for Train and
 *  the coach, so both see the same plan (idea 176). Null while the morning data is loading. */
export function todayAdjust(d: TrainingData, body: BodyData | null, s: Settings, today: string): SessionAdjust | null {
  const deload = deloadAdjust(today, s.training.deloadUntil);
  if (deload) return deload;
  if (!body) return null;
  const v = verdictFor(body.recovery, today, { trips: body.trips, partyDates: body.partyDates }, s.recovery);
  return sessionAdjust(v, body.recovery.find((r) => r.date === today)?.sleep_h ?? null, s.recovery, daysOff(d.sessions.map((x) => x.date), today), s.tips.breakDays);
}

/** adjust: how recovery changes the session (fewer sets or stop 2 short; weights never change). */
export function buildSession(d: TrainingData, s: Settings, dayType: string, absOn?: boolean,
  adjust?: { mode: 'normal' | 'stop_short' | 'reduced'; exclude: string | null }): ActiveSession {
  const bw = bodyweightToday(d);
  const main = d.slots.filter((x) => x.day_type === dayType && !x.backup_for).sort((a, b) => a.position - b.position);
  const items = main.map((slot, i) => { const id = soreSwap(d, s, slot.exercise_id, main.map((x) => x.exercise_id)); return id && planItem(d, s, dayType, id, id === slot.exercise_id ? slot : { ...slot, start_weight: null }, bw, i); })
    .filter((x, i, all): x is SessionItem => !!x && all.findIndex((y) => y && y.exerciseId === x.exerciseId) === i).map((x, i) => ({ ...x, position: i }));
  const ab = absPlan(d, s);
  const absId = absOn === undefined ? ab.suggested : absOn ? ab.next : null;
  const absSlots = d.slots.filter((x) => x.abs_rotation);
  const absDo = absId && soreSwap(d, s, absId, items.map((x) => x.exerciseId));
  if (absId && absDo) {
    const slot = absSlots.find((x) => x.exercise_id === absId)!;
    items.push(planItem(d, s, dayType, absDo, slot, bw, items.length, true));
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
