// Calorie cycling (idea 65): the day's target with the training-day bump or rest-day cut applied when it is on.
import type { Settings } from '../config/defaults';
import type { TrainingData } from './training';
import { targetFor, type Target } from '../rules/nutrition';
import { cycledTarget } from '../rules/food5';
import { daysInARow } from '../rules/rotation';
import { addDays, localDate } from '../lib/dates';

/** Training day: a session was logged that day; today also counts when no rest is due or planned. */
export function isTrainingDay(date: string, tr: TrainingData | null, s: Settings): boolean {
  if (!tr) return false;
  if (tr.sessions.some((x) => x.date === date)) return true;
  const today = localDate();
  if (date < today) return false;
  if ((s.training.plannedRest ?? []).includes(date)) return false;
  return daysInARow(tr.sessions.map((x) => x.date).filter((d) => d < date), date) < s.training.maxSessionsInARow;
}

export function sessionsPerWeek(tr: TrainingData | null): number {
  if (!tr) return 3;
  const since = addDays(localDate(), -28);
  const n = new Set(tr.sessions.filter((x) => x.date >= since).map((x) => x.date)).size;
  return n ? Math.round(n / 4) : 3;
}

/** The target for a day, cycled when the setting is on. `cycled` says which way. */
export function dayTarget(date: string, targets: Target[], s: Settings, tr: TrainingData | null): (Target & { cycled?: 'up' | 'down' }) | null {
  const t = targetFor(date, targets);
  const c = s.nutrition.cycling;
  if (!t || !c?.on || !c.plus) return t;
  const training = isTrainingDay(date, tr, s);
  return { ...cycledTarget(t, training, c.plus, sessionsPerWeek(tr)), cycled: training ? 'up' : 'down' };
}
