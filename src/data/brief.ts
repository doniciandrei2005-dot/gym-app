// What the morning and evening notifications need, worked out when the app opens and saved in the user's settings
// (pushBrief). The server (notify_tick, migration 0020) adds this morning's score and sleep itself.
import { dayTarget, isTrainingDay } from './cycling';
import { stepsSummary } from '../rules/cardio';
import type { Settings, PushBrief } from '../config/defaults';
import type { TrainingData } from './training';
import type { BodyData } from './body';
import type { FoodData } from './food';
import type { Cardio } from './bodylog';
import { saveSettings } from '../lib/settings';
import { suggestedDay } from './plan';
import { buildModel, briefModel } from './model';
import { tonight, hhmm } from '../rules/bedtime';
import { addDays, localDate } from '../lib/dates';

const DAY: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };

export function makeBrief(s: Settings, t: TrainingData, b: BodyData, f: FoodData | null, cardio: Cardio[], now = Date.now(), steps: { date: string; steps: number }[] = []): PushBrief {
  const today = localDate(new Date(now));
  const hour = new Date(now).getHours() + new Date(now).getMinutes() / 60;
  const [mh, mm] = (s.notify?.morning.time ?? '09:00').split(':').map(Number);
  // The next morning notification is today's while it hasn't come yet, else tomorrow's.
  const date = hour < mh + (mm || 0) / 60 ? today : addDays(today, 1);
  const next = suggestedDay(t, s);
  const exIds = [...new Set(t.slots.filter((x) => x.day_type === next.dayType && !x.backup_for).map((x) => x.exercise_id))];
  let model: PushBrief['model'] = null;
  try {
    const m = buildModel(t, b, cardio, s, today, now, []);
    if (m.accuracy?.better !== false) model = briefModel(m.fit, m.features(date, Date.parse(`${date}T17:00:00`), exIds), s.recovery.sleepTargetH);
  } catch { model = null; }
  const target = f ? dayTarget(date, f.targets, s, t) : null;
  const rest = !isTrainingDay(date, t, s);
  if (rest) model = null;
  const night = tonight(b.recovery, today, s.recovery.sleepTargetH);
  return {
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    // A planned rest day, or a rest due after sessions in a row, reads "Rest day" in the morning notification.
    next: rest ? 'Rest' : DAY[next.dayType] ?? next.dayType ?? null,
    kcal: target?.kcal ?? null,
    protein: target?.protein ?? null,
    bed: night.bed ? hhmm(night.bed.bed) : null,
    debt: night.debt,
    model,
    stepsGoal: steps.length ? stepsSummary(steps, today, s.cardio.steps.dailyGoal).goal : s.cardio.steps.dailyGoal,
  };
}

let last = '';
/** Saves the brief when it changed (needs notifications on for this phone to matter, but is cheap either way). */
export function saveBrief(s: Settings, brief: PushBrief) {
  const key = JSON.stringify(brief);
  if (key === last || key === JSON.stringify(s.pushBrief)) return;
  last = key;
  saveSettings({ pushBrief: brief }).catch(() => { last = ''; });
}
