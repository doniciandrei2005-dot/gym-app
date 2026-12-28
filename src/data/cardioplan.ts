// Puts settings, training, body and cardio together for the week's cardio plan and your own heart-rate range.
import type { Settings } from '../config/defaults';
import type { BodyData } from './body';
import type { BodyLog, Cardio } from './bodylog';
import type { TrainingData } from './training';
import type { Hr } from '../rules/cardiofit';
import type { Workout } from './strain';
import { suggestedDay } from './plan';
import { verdictFor } from '../rules/recovery';
import { outlook, type OutlookDay } from '../rules/habits5';
import { tripDates } from '../rules/plan5';
import { withBand } from '../rules/cardio';
import { weekStart } from '../rules/stats';
import { ownHrMax } from '../rules/cardiofit';
import { countsAs, weekPlan, type CardioPlan } from '../rules/cardioplan';
import { addDays, localDate } from '../lib/dates';

const REST_KEY = 'gym:rest-hr';
/** Awake resting heart rate from the Watch, kept from the last time Cardio was opened; 60 until then. */
export function restHr(): number { if (typeof localStorage === 'undefined') return 60; const v = Number(localStorage.getItem(REST_KEY)); return v >= 30 && v <= 100 ? v : 60; }
export function storeRestHr(v: number) { localStorage.setItem(REST_KEY, String(v)); }

export const ageOf = (s: Settings) => (s.profile.birthYear ? new Date().getFullYear() - s.profile.birthYear : null);
/** Weeks of Watch workouts the cardio numbers load. */
export const CARDIO_WEEKS = 12;

export const maxHrOf = (s: Settings, cardio: Cardio[]) => ownHrMax(cardio.map((c) => c.hr_peak), ageOf(s), s.profile.hrMax);

/** The 4x4 settings with your heart-rate band. */
export const fourByFourOf = (s: Settings, cardio: Cardio[]) => withBand(s.cardio.fourByFour, maxHrOf(s, cardio), !!s.profile.hrMax);

/** Your weight on a day: the weigh-in closest to it within 30 days. */
export function weightOn(b: BodyData | null, date: string): number | null {
  const gap = (d: string) => Math.abs(Date.parse(d) - Date.parse(date)) / 864e5;
  return (b?.weighIns ?? []).filter((w) => gap(w.date) <= 30).sort((p, q) => gap(p.date) - gap(q.date))[0]?.weight_kg ?? null;
}

/** The lifting outlook of the next `n` days, with `rest` as the days you marked as rest. */
export function daysAhead(s: Settings, t: TrainingData, b: BodyData, n: number, rest: string[], party: string[], checkinDue: string | null = null): OutlookDay[] {
  const today = localDate(), sug = suggestedDay(t, s);
  return outlook({
    today, n, rotation: s.training.rotation, next: sug.dayType, inARow: sug.inARow, maxInARow: s.training.maxSessionsInARow,
    trainedToday: t.sessions.some((x) => x.date === today), plannedRest: rest,
    tripDays: tripDates(b.trips, today, addDays(today, n - 1)), partyDays: party, checkinDue,
  });
}

/** Null until training, body and cardio have loaded. `week`: 1 plans the week after this one, from its Monday. */
export function cardioPlanFor(s: Settings, t: TrainingData | null, b: BodyData | null, log: BodyLog | null, week: 0 | 1 = 0): CardioPlan | null {
  if (!t || !b || !log?.ready) return null;
  const today = localDate(), next = addDays(weekStart(today), 7), from = week ? next : today;
  const done = t.sessions.filter((x) => x.date === today);
  return weekPlan({
    today: from, monday: weekStart(from), days: daysAhead(s, t, b, 16, s.training.plannedRest ?? [], b.partyDates).filter((d) => d.date >= from && d.date <= addDays(weekStart(from), 7)),
    liftedToday: week ? null : done[done.length - 1]?.day_type ?? null, partyDates: b.partyDates,
    verdict: week ? 'train' : verdictFor(b.recovery, today, { trips: b.trips, partyDates: b.partyDates }, s.recovery).verdict,
    // Next week keeps its distance from a hard ride still planned for this one.
    cardio: week ? [...log.cardio, ...(cardioPlanFor(s, t, b, log)?.days ?? []).map((d) => ({ date: d.date, kind: d.ride === 'hard' ? '4x4' : 'easy', minutes: 40, hr_avg: null }))] : log.cardio, goal: s.cardio.goal, fb: s.cardio.fourByFour, hrMax: maxHrOf(s, log.cardio), hrRest: restHr(),
  });
}

/** Rides per day for this week and next: planned ones, and today's when it is done. */
export function rideDays(s: Settings, t: TrainingData | null, b: BodyData | null, log: BodyLog | null): Map<string, 'hard' | 'easy' | 'done'> {
  const out = new Map<string, 'hard' | 'easy' | 'done'>();
  for (const w of [0, 1] as const) for (const d of cardioPlanFor(s, t, b, log, w)?.days ?? []) out.set(d.date, d.ride);
  const today = localDate();
  if (log?.cardio.some((c) => c.date === today && countsAs(c, maxHrOf(s, log.cardio), restHr()))) out.set(today, 'done');
  return out;
}

const ms = (x: string | null | undefined) => (x ? Date.parse(x) : NaN);

/** The Watch workout behind a cardio entry: the linked one, else the one overlapping its times the most. */
export function workoutOf(c: Cardio, workouts: Workout[]): Workout | null {
  if (c.health_ref?.startsWith('hae:')) { const w = workouts.find((x) => 'hae:' + x.ext_id === c.health_ref); if (w) return w; }
  const a = ms(c.started_at), z = Number.isNaN(ms(c.ended_at)) ? a + (c.minutes ?? 0) * 60000 : ms(c.ended_at);
  if (Number.isNaN(a) || z <= a) return null;
  const over = (w: Workout) => Math.min(z, ms(w.end_at)) - Math.max(a, ms(w.start_at));
  const best = [...workouts].sort((p, q) => over(q) - over(p))[0];
  return best && over(best) > 0.5 * (z - a) ? best : null;
}
export const hrOf = (w: Workout | null): Hr[] => (w?.hr ?? []).map(([t, v]) => ({ t: t * 1000, v }));

/**
 * The Watch entry a session you are logging already has: same day and type, still untouched. The hardest one for
 * intervals, the longest for an easy session (`easy`).
 */
export function watchTwin(cardio: Cardio[], date: string, times?: { from: number; to: number } | null, modality = 'bike', easy = false): Cardio | null {
  const xs = cardio.filter((c) => c.source === 'health' && c.kind === 'easy' && !c.details && c.date === date && c.modality === modality);
  if (easy && !times) return xs.sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0))[0] ?? null;
  const fits = times ? xs.filter((c) => ms(c.started_at) < times.to && ms(c.started_at) + (c.minutes ?? 0) * 60000 > times.from) : xs.filter((c) => (c.minutes ?? 0) >= 20);
  return fits.sort((a, b) => (b.hr_peak ?? 0) - (a.hr_peak ?? 0))[0] ?? null;
}

/** Other untouched Watch entries during the same ride: the Watch was stopped and started again. */
export const watchParts = (cardio: Cardio[], twin: Cardio, times: { from: number; to: number }): Cardio[] => cardio.filter((c) => c.id !== twin.id && c.source === 'health' && c.kind === 'easy' && c.modality === twin.modality
  && ms(c.started_at) < times.to && ms(c.started_at) + (c.minutes ?? 0) * 60000 > times.from);
