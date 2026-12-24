import { describe, expect, it } from 'vitest';
import { lighter, soreDay, soreState, type SoreLift } from './sore';
import { byExercise } from '../data/stats';
import { buildSession } from '../data/plan';
import { DEFAULTS, type Settings } from '../config/defaults';
import type { TrainingData } from '../data/training';
import { addDays, localDate } from '../lib/dates';
import type { Exercise } from './types';

const ex = (id: string, o: Partial<Exercise> = {}): Exercise => ({ id, name: id, muscle: 'chest', day_type: 'push', rep_min: 5, rep_max: 8, weight_step: 2.5, loading: 'stack', active: true, ...o });
const e = (o: Partial<SoreLift> = {}): SoreLift => ({ exerciseId: 'a', since: '2026-12-10', swapTo: null, backFrom: null, ...o });

describe('sore lift', () => {
  it('goes from out, over two lighter sessions, to normal', () => {
    expect(soreState(e(), [], '2026-12-14')).toEqual({ kind: 'out', days: 4, long: false });
    expect(soreState(e(), [], '2026-12-31')).toMatchObject({ long: true });
    const b = e({ backFrom: '2026-12-20' });
    expect(soreState(b, ['2026-12-01'], '2026-12-20')).toEqual({ kind: 'back', step: 0, frac: 0.6 });
    expect(soreState(b, ['2026-12-20'], '2026-12-23')).toEqual({ kind: 'back', step: 1, frac: 0.8 });
    expect(soreState(b, ['2026-12-20', '2026-12-23'], '2026-12-26')).toEqual({ kind: 'over' });
  });
  it('leaves only the sore and lighter days out of progress', () => {
    const b = e({ backFrom: '2026-12-20' }), t = ['2026-12-01', '2026-12-12', '2026-12-20', '2026-12-23', '2026-12-26'];
    expect(t.map((d) => soreDay(b, t, d))).toEqual([false, true, true, true, false]);
  });
  it('lightens by loading type', () => {
    const p = [{ weight: 50, reps: 8, min: true }];
    expect(lighter(ex('a'), p, 0.6, 80)).toEqual([{ weight: 30, reps: 8, min: false }]);
    expect(lighter(ex('a', { loading: 'barbell', bar_weight: 20 }), [{ weight: 25, reps: 8, min: false }], 0.6, 80)[0].weight).toBe(20);
    expect(lighter(ex('a', { loading: 'bodyweight' }), [{ weight: 0, reps: 10, min: false }], 0.6, 80)[0].reps).toBe(6);
    expect(lighter(ex('a', { loading: 'assisted' }), [{ weight: 20, reps: 8, min: false }], 0.5, 80)[0].weight).toBe(50);
  });

  const today = localDate(), old = addDays(today, -20);
  const data: TrainingData = {
    loadedAt: 0, programVersionId: 'p', weighIns: [{ date: today, weight_kg: 80 }],
    exercises: [ex('a'), ex('b'), ex('c')],
    slots: ['a', 'b'].map((id, i) => ({ id: 's' + id, day_type: 'push', position: i + 1, label: null, exercise_id: id, sets: 3, start_weight: 20, backup_for: null, abs_rotation: false })) as TrainingData['slots'],
    sessions: [{ id: 'x', date: old, day_type: 'push' }],
    sets: [1, 2, 3].map((n) => ({ id: 'z' + n, session_id: 'x', exercise_id: 'a', set_number: n, weight: 50, reps: 6, bodyweight: 80 })),
  };
  const s = (sore: SoreLift[]): Settings => ({ ...DEFAULTS, training: { ...DEFAULTS.training, sore } });
  const ids = (x: Settings) => buildSession(data, x, 'push').items.map((i) => i.exerciseId);
  it('swaps it or leaves it out of the session, and never doubles an exercise', () => {
    expect(ids(s([]))).toEqual(['a', 'b']);
    expect(ids(s([e({ since: today })]))).toEqual(['b']);
    expect(ids(s([e({ since: today, swapTo: 'c' })]))).toEqual(['c', 'b']);
    expect(ids(s([e({ since: today, swapTo: 'b' })]))).toEqual(['b']);
  });
  it('comes back at 60% of the plan from before', () => {
    const full = buildSession(data, s([]), 'push').items[0].plan[0], back = buildSession(data, s([e({ since: addDays(today, -5), backFrom: today })]), 'push').items[0].plan[0];
    expect(back.reps).toBe(full.reps);
    expect(back.weight).toBeCloseTo(full.weight * 0.6, 0);
  });
  it('does not count sore sessions as stuck', () => {
    expect(byExercise(data, [e({ since: addDays(old, -1) })]).get('a')![0].counted).toBe(false);
    expect(byExercise(data).get('a')![0].counted).toBe(true);
  });
});
