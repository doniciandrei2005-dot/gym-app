// Groups the training data into per-exercise sessions for the stats rules.
import { bodyweightLookup, type TrainingData } from './training';
import type { StatSession } from '../rules/stats';

/** Sessions of each exercise, oldest first. A session counts for the stall rule unless it has an exclusion reason. */
export function byExercise(d: TrainingData): Map<string, StatSession[]> {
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
  for (const [k, m] of out) res.set(k, [...m.values()].sort((a, b) => a.date.localeCompare(b.date)));
  return res;
}
