// Puts the loaded data together for the Tips rules (src/rules/tips.ts), and keeps "Not now" on the phone.
import { useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import type { TrainingData } from './training';
import { bodyweightToday } from './training';
import type { BodyData } from './body';
import type { FoodData } from './food';
import type { BodyLog } from './bodylog';
import { byExercise } from './stats';
import { suggestedDay } from './plan';
import { addDays, localDate } from '../lib/dates';
import { dayTotals } from '../rules/nutrition';
import { flagWeighIns, cleanAverage } from '../rules/weight';
import { verdictFor } from '../rules/recovery';
import { median } from '../rules/checkin';
import { weekStart } from '../rules/stats';
import { buildTips, type Tip } from '../rules/tips';
import type { TapePoint } from '../rules/links';

export function tipsFrom(s: Settings, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null): Tip[] {
  const today = localDate();
  const ctx = { trips: b?.trips ?? [], partyDates: b?.partyDates ?? [] };
  const weighIns = b ? flagWeighIns(b.weighIns, b.trips, s.body) : [];
  const avg = cleanAverage(weighIns, today, s.body).avg;
  const bw = avg !== null ? Math.round(avg * 10) / 10 : bodyweightToday(t);
  let food = null;
  if (f) {
    const byDate = new Map(f.days.map((x) => [x.date, x]));
    const days = [];
    for (let d = addDays(today, -30); d <= today; d = addDays(d, 1)) days.push({ date: d, t: dayTotals(d, today, f.entries, byDate.get(d) ?? null, s.nutrition) });
    food = { entries: f.entries.map((e) => ({ date: e.date, meal: e.meal, protein: e.protein })), days, targets: f.targets, creatine: f.days.filter((x) => x.creatine).map((x) => x.date) };
  }
  const ready = !!log?.ready;
  const checkins: TapePoint[] = ready ? log!.checkins.filter((c) => !c.skipped).map((c) => {
    const waist = median(log!.measurements.filter((m) => m.checkin_id === c.id && m.site === 'waist').map((m) => m.value_cm));
    return { date: c.date, weight: c.weight_kg, waist, bf: c.navy_bf };
  }) : [];
  const monday = weekStart(today);
  return buildTips({
    today, s,
    verdict: b ? verdictFor(b.recovery, today, ctx, s.recovery) : null,
    recovery: b?.recovery ?? [], ctx, weighIns, bw,
    sessions: t.sessions, sets: t.sets, slots: t.slots, exercises: t.exercises, perExercise: byExercise(t),
    food,
    steps: log?.steps ?? [],
    cardio: ready ? log!.cardio : [],
    checkins,
    vo2: ready ? log!.vo2 : [],
    nextDay: t.slots.length ? suggestedDay(t, s).dayType : null,
    weekActions: ready ? log!.actions.filter((a) => a.week_start === monday && a.origin === 'rule').sort((a, c) => a.position - c.position).map((a) => a.text) : [],
  });
}

const KEY = 'gym:tips-snoozed';
function readSnoozed(): Record<string, string> { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } }

/** "Not now": tip id -> hidden until this date. Old entries are dropped on write. */
export function useSnoozed(days: number): [Record<string, string>, (id: string) => void, (id: string) => void] {
  const [m, setM] = useState(readSnoozed());
  const write = (x: Record<string, string>) => {
    const today = localDate();
    const keep = Object.fromEntries(Object.entries(x).filter(([, until]) => until > today));
    localStorage.setItem(KEY, JSON.stringify(keep)); setM(keep);
  };
  return [m, (id) => write({ ...m, [id]: addDays(localDate(), days) }), (id) => { const n = { ...m }; delete n[id]; write(n); }];
}
