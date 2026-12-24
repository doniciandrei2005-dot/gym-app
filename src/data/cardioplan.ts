// Puts settings, training, body and cardio together for the week's cardio plan and your own heart-rate range.
import type { Settings } from '../config/defaults';
import type { BodyData } from './body';
import type { BodyLog, Cardio } from './bodylog';
import type { TrainingData } from './training';
import type { Hr } from '../rules/cardiofit';
import type { Workout } from './strain';
import { suggestedDay } from './plan';
import { verdictFor } from '../rules/recovery';
import { outlook } from '../rules/habits5';
import { tripDates } from '../rules/plan5';
import { weekStart } from '../rules/stats';
import { ownHrMax } from '../rules/cardiofit';
import { weekPlan, type CardioPlan } from '../rules/cardioplan';
import { addDays, localDate } from '../lib/dates';

const REST_KEY = 'gym:rest-hr';
/** Awake resting heart rate from the Watch, kept from the last time Cardio was opened; 60 until then. */
export function restHr(): number { const v = Number(localStorage.getItem(REST_KEY)); return v >= 30 && v <= 100 ? v : 60; }
export function storeRestHr(v: number) { localStorage.setItem(REST_KEY, String(v)); }

export const ageOf = (s: Settings) => (s.profile.birthYear ? new Date().getFullYear() - s.profile.birthYear : null);
export const maxHrOf = (s: Settings, cardio: Cardio[]) => ownHrMax(cardio.map((c) => c.hr_peak), ageOf(s), s.profile.hrMax);

/** Null until training, body and cardio have loaded. */
export function cardioPlanFor(s: Settings, t: TrainingData | null, b: BodyData | null, log: BodyLog | null): CardioPlan | null {
  if (!t || !b || !log?.ready) return null;
  const today = localDate();
  const sug = suggestedDay(t, s);
  const done = t.sessions.filter((x) => x.date === today);
  const days = outlook({
    today, n: 8, rotation: s.training.rotation, next: sug.dayType, inARow: sug.inARow, maxInARow: s.training.maxSessionsInARow,
    trainedToday: done.length > 0, plannedRest: s.training.plannedRest ?? [],
    tripDays: tripDates(b.trips, today, addDays(today, 7)), partyDays: b.partyDates, checkinDue: null,
  });
  return weekPlan({
    today, monday: weekStart(today), days, liftedToday: done[done.length - 1]?.day_type ?? null, partyDates: b.partyDates,
    verdict: verdictFor(b.recovery, today, { trips: b.trips, partyDates: b.partyDates }, s.recovery).verdict,
    cardio: log.cardio, goal: s.cardio.goal, fb: s.cardio.fourByFour, hrMax: maxHrOf(s, log.cardio), hrRest: restHr(),
  });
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

/** The Watch entry an interval ride you are logging already has: same day, still a plain ride from Health; the hardest one. */
export function watchTwin(cardio: Cardio[], date: string, times?: { from: number; to: number } | null): Cardio | null {
  const xs = cardio.filter((c) => c.source === 'health' && c.kind === 'easy' && c.date === date && c.modality === 'bike');
  const fits = times ? xs.filter((c) => ms(c.started_at) < times.to && ms(c.started_at) + (c.minutes ?? 0) * 60000 > times.from) : xs.filter((c) => (c.minutes ?? 0) >= 20);
  return fits.sort((a, b) => (b.hr_peak ?? 0) - (a.hr_peak ?? 0))[0] ?? null;
}
