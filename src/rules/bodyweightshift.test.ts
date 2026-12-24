import { describe, it, expect } from 'vitest';
import { recommend, bodyweightRepShift } from './recommend';
import { bodyweightLookup } from '../data/training';
import type { Exercise, Loading } from './types';

const ex = (loading: Loading): Exercise => ({ id: 'p', name: 'Pull-Up', muscle: 'lats', day_type: 'pull', rep_min: 5, rep_max: 10, weight_step: 2.5, loading, active: true });
const run = (bw: number | null, then: number | null = 85.92, loading: Loading = 'bodyweight_plus_load') => recommend({
  exercise: ex(loading), dayType: 'pull', sets: 3, bodyweight: bw, startWeight: null, maxRepsForProjection: 10, windowStart: '2026-09-01',
  history: [{ date: '2026-12-17', day_type: 'pull', sets: [10, 8, 6].map((reps, i) => ({ set_number: i + 1, weight: 5, reps, bodyweight: then })) }] });
const reps = (r: ReturnType<typeof run>) => r.sets.map((s) => s.reps);

describe('pull-up targets follow bodyweight', () => {
  it('2.5 kg heavier: same added weight, one rep less than usual', () => {
    const r = run(88.38);
    expect(r.sets.map((s) => s.weight)).toEqual([5, 5, 5]);
    expect(reps(r)).toEqual([10, 8, 6]);
    expect(r.bwNote).toBe('You are 2.5 kg heavier than last time, so targets are 1 rep lower than usual.');
  });
  it('lighter: more reps', () => {
    expect(reps(run(83.4))).toEqual([12, 10, 8]);
    expect(run(83.4).bwNote).toContain('2.5 kg lighter than last time, so targets are 1 rep higher');
  });
  it('small daily swings and unknown bodyweight change nothing', () => {
    for (const r of [run(86.8), run(85.1), run(null), run(88.4, null)]) {
      expect(reps(r)).toEqual([11, 9, 7]);
      expect(r.bwNote).toBeUndefined();
    }
  });
  it('machines ignore bodyweight; assisted machines count it', () => {
    expect(reps(run(90, 85.92, 'stack'))).toEqual([11, 9, 7]);
    expect(bodyweightRepShift(ex('assisted'), { set_number: 1, weight: 30, reps: 8, bodyweight: 86 }, 88.5)).toBe(-1);
  });
});

describe('bodyweight on a past day', () => {
  const at = bodyweightLookup([{ date: '2026-12-01', weight_kg: 84 }, { date: '2026-12-10', weight_kg: 86 }]);
  it('same day, else closest within a week, else unknown', () => {
    expect(at('2026-12-10')).toBe(86);
    expect(at('2026-12-03')).toBe(84);
    expect(at('2026-11-01')).toBeNull();
  });
});
