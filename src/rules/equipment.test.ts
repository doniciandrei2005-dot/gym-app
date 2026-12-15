import { describe, it, expect } from 'vitest';
import { recommend, adjustAfterSet, effectiveLoad } from './recommend';
import { muscleWeights, weeklySets } from './stats';
import type { Exercise } from './types';

const ex = (o: Partial<Exercise>): Exercise => ({
  id: 'e', name: 'x', muscle: 'back', day_type: 'pull', rep_min: 6, rep_max: 10, weight_step: 5, loading: 'stack', active: true, ...o,
});
const base = { dayType: 'pull', sets: 3, bodyweight: 86, startWeight: null, maxRepsForProjection: 10, windowStart: '2026-09-01' };

describe('assisted machine', () => {
  const a = ex({ loading: 'assisted' });
  it('load is bodyweight minus the help', () => {
    expect(effectiveLoad(a, { weight: 20, bodyweight: 86 }, null)).toBe(66);
  });
  it('above the rep range: one step LESS help', () => {
    const r = recommend({ ...base, exercise: a, history: [{ date: '2026-12-10', day_type: 'pull', sets: [{ set_number: 1, weight: 20, reps: 11, bodyweight: 86 }] }] });
    expect(r.sets[0].weight).toBe(15);
    expect(r.reason).toContain('-5 kg help');
  });
  it('a short set: next set gets one step MORE help', () => {
    const next = adjustAfterSet(a, { weight: 20, reps: 3 }, { weight: 20, reps: 8, min: false }, 80, 86, 5);
    expect(next.weight).toBe(25);
  });
});

describe('secondary muscles', () => {
  const row = ex({ muscle: 'back', secondary_muscles: ['biceps', 'back', 'rear_delts'] });
  it('main counts 1, others 0.5, no duplicates', () => {
    expect(muscleWeights(row)).toEqual([['back', 1], ['biceps', 0.5], ['rear_delts', 0.5]]);
  });
  it('weekly sets count other muscles half', () => {
    const rows = weeklySets('2026-12-14', [{ id: 's', date: '2026-12-15', day_type: 'pull' }],
      [{ session_id: 's', exercise_id: 'e' }, { session_id: 's', exercise_id: 'e' }], [row],
      [{ day_type: 'pull', exercise_id: 'e', sets: 3, backup_for: null, abs_rotation: false }]);
    expect(rows.find((r) => r.muscle === 'back')).toEqual({ muscle: 'back', done: 2, planned: 3 });
    expect(rows.find((r) => r.muscle === 'biceps')).toEqual({ muscle: 'biceps', done: 1, planned: 1.5 });
  });
});
