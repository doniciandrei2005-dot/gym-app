// Strength balance from the loaded training data (rules in src/rules/strengthbalance.ts). Pure: today is passed in.
import type { Settings } from '../config/defaults';
import type { TrainingData } from './training';
import type { Exercise } from '../rules/types';
import { byExercise } from './stats';
import { sessionE1rm } from '../rules/stats';
import { addDays } from '../lib/dates';
import { muscleLoad, fullWeeks, programMuscles } from '../rules/links';
import { swapOptions, libraryFor } from './library';
import { muscleLevels, strengthBalance, planChange, planTrim, pickDonor, siteSizes, monthEnd, type Balance, type PlanChange } from '../rules/strengthbalance';
import { siteValues, type BodyLog } from './bodylog';
import { shiftMonth } from '../rules/report';

export type Tape = { date: string; site: string; value: number };

/** Every tape reading from the check-ins (one value per site per check-in), for the size part of the balance. */
export function tapesOf(log: BodyLog | null): Tape[] {
  if (!log?.ready) return [];
  const out: Tape[] = [];
  for (const c of log.checkins) {
    if (c.skipped) continue;
    for (const [site, value] of siteValues(log.measurements, c.id)) out.push({ date: c.date, site, value });
  }
  return out;
}

/**
 * Balance on `to`: each lift's best e1RM over the 6 weeks to `to` (counted sessions), for the muscles the program
 * trains now, and the latest tape. `bw` is the bodyweight then.
 */
export function balanceAt(t: TrainingData, s: Settings, to: string, bw: number | null, tapes: Tape[] = []): Balance | null {
  const per = byExercise(t, s.training.sore);
  const pm = programMuscles(t.slots, t.exercises);
  const maxReps = s.training.maxRepsForProjection;
  const from = addDays(to, -41);
  const best = (ex: Exercise) => {
    let b = 0;
    for (const x of per.get(ex.id) ?? []) if (x.counted && x.date >= from && x.date <= to) b = Math.max(b, sessionE1rm(ex, x.sets, maxReps, bw));
    return b || null;
  };
  const ms = muscleLevels(t.exercises, best, bw).filter((m) => !pm.size || pm.has(m.muscle));
  return strengthBalance(ms, to, siteSizes(tapes, to));
}

/** Bodyweight around a date: mean of weigh-ins within a week of it, else the given one. */
function bwAt(t: TrainingData, date: string, fallback: number | null): number | null {
  const w = t.weighIns.filter((x) => x.date >= addDays(date, -7) && x.date <= date);
  return w.length ? w.reduce((a, x) => a + x.weight_kg, 0) / w.length : fallback;
}

export interface BalanceReview {
  month: string;
  balance: Balance;
  /** Score at the end of each of the last 6 months (oldest first; null = not enough data then). */
  history: { month: string; score: number | null }[];
  changes: PlanChange[];
}

/**
 * Month-end review: the balance at `to`, its history, a program change for up to 2 lagging muscles, and a set less
 * for the muscle most ahead on strength and size (when something lags, or it is over the weekly max).
 */
export function balanceReview(t: TrainingData, s: Settings, month: string, to: string, bw: number | null, trips: { start_date: string; end_date: string }[], tapes: Tape[] = []): BalanceReview | null {
  const balance = balanceAt(t, s, to, bw, tapes);
  if (!balance) return null;
  const history: BalanceReview['history'] = [];
  for (let i = 5; i >= 1; i--) {
    const m = shiftMonth(month, -i);
    const end = monthEnd(`${m}-01`);
    history.push({ month: m, score: balanceAt(t, s, end, bwAt(t, end, bw), tapes)?.score ?? null });
  }
  history.push({ month, score: balance.score });
  const pm = programMuscles(t.slots, t.exercises);
  const loads = new Map(muscleLoad(fullWeeks(addDays(to, 1), 4, trips, s.game.streak.pauseDays), t.sessions, t.sets, t.exercises, pm).map((l) => [l.muscle, l]));
  const exOf = (id: string) => t.exercises.find((e) => e.id === id);
  const inProgram = new Set(t.slots.filter((z) => !z.backup_for).map((z) => z.exercise_id));
  const lib = libraryFor(t.exercises);
  const swap = (id: string) => {
    const e = exOf(id);
    if (!e) return null;
    const o = swapOptions(e, t.exercises.filter((z) => !inProgram.has(z.id)), lib);
    const mine = o.sameMine[0], l = o.sameLib[0];
    return mine ? { to: mine.id, name: mine.name, lib: false } : l ? { to: l.key, name: l.name, lib: true } : null;
  };
  // Keep the week's sets the same (0.53.3): every set added to a lagging muscle is taken from a muscle that is
  // not behind, on the same day where possible. With no donor, the change that costs no time (put it first) is used.
  const lagSet = new Set(balance.lagging.map((m) => m.muscle));
  const used = new Set<string>(lagSet);
  const minSets = s.tips.setsPerMuscle.min;
  const donorMin = s.tips.balance?.donorMinSets ?? 4;
  const changes: PlanChange[] = [];
  for (const m of balance.lagging.slice(0, s.tips.balance?.maxMuscles ?? 2)) {
    const l = loads.get(m.muscle);
    let c = planChange(m.muscle, l?.setsPerWeek ?? 0, l?.timesPerWeek ?? 0, t.slots, exOf, s.tips.setsPerMuscle.max, swap);
    if (c.kind === 'sets') {
      const day = t.slots.find((x) => x.id === (c as { slotId: string }).slotId)?.day_type ?? '';
      const d = pickDonor(day, balance.muscles, balance.median, used, loads, t.slots, exOf, donorMin);
      if (d) {
        used.add(d.muscle);
        c = { ...c, kind: 'move', donor: d, day, sameDay: d.day === day };
      } else {
        // No muscle can spare a set: the no-time levers instead (first on its day, else a swap).
        const f = planChange(m.muscle, Infinity, l?.timesPerWeek ?? 0, t.slots, exOf, s.tips.setsPerMuscle.max, swap);
        c = f.kind === 'none' ? { ...f, setsPerWeek: l?.setsPerWeek ?? 0, why: 'No muscle ahead of the rest can spare a set, and another set would make a session longer. Give it another month.' }
          : { ...f, setsPerWeek: l?.setsPerWeek ?? 0, noSpare: true } as PlanChange;
      }
    }
    changes.push(c);
  }
  // A muscle ahead on both and over the weekly max still gets a set less (that shortens a session).
  const top = balance.ahead.find((a) => !used.has(a.muscle));
  if (top) {
    const l = loads.get(top.muscle);
    if (l && l.setsPerWeek > s.tips.setsPerMuscle.max) {
      const c = planTrim(top.muscle, l.setsPerWeek, l.timesPerWeek, t.slots, exOf, minSets);
      if (c) changes.push(c);
    }
  }
  return { month, balance, history, changes };
}
