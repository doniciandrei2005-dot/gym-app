// Groups the training data into per-exercise sessions for the stats rules.
import { bodyweightLookup, type TrainingData } from './training';
import type { StatSession } from '../rules/stats';
import { soreDay, type SoreLift } from '../rules/sore';

/** Sessions of each exercise, oldest first. A session counts for the stall rule unless it has an exclusion reason or the lift was sore. */
export function byExercise(d: TrainingData, sore: SoreLift[] = []): Map<string, StatSession[]> {
  const sess = new Map(d.sessions.map((s) => [s.id, s]));
  const bwOn = bodyweightLookup(d.weighIns);
  const out = new Map<string, Map<string, StatSession>>();
  for (const x of d.sets) {
    const s = sess.get(x.session_id);
    if (!s) continue;
    let m = out.get(x.exercise_id);
    if (!m) { m = new Map(); out.set(x.exercise_id, m); }
    let g = m.get(s.id);
    if (!g) { g = { id: s.id, date: s.date, counted: !s.exclude_reason, sets: [] }; m.set(s.id, g); }
    g.sets.push({ weight: x.weight, reps: x.reps, bodyweight: x.bodyweight ?? bwOn(s.date), set_number: x.set_number });
  }
  const res = new Map<string, StatSession[]>();
  for (const [k, m] of out) {
    const list = [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
    for (const e of sore) if (e.exerciseId === k) { const dates = list.map((x) => x.date); for (const x of list) if (soreDay(e, dates, x.date)) x.counted = false; }
    res.set(k, list);
  }
  return res;
}
