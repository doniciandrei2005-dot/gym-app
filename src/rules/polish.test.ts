import { describe, it, expect } from 'vitest';
import { recommend, atLimit } from './recommend';
import { currentItemKey, type SessionItem } from '../data/session';
import type { Exercise } from './types';

const ex = (o: Partial<Exercise>): Exercise => ({
  id: 'e', name: 'x', muscle: 'chest', day_type: 'push', rep_min: 6, rep_max: 10, weight_step: 5, loading: 'stack', active: true, ...o,
});
const base = { dayType: 'push', sets: 3, bodyweight: 86, startWeight: null, maxRepsForProjection: 10, windowStart: '2026-09-01' };
const hist = (w: number, reps: number) => [{ date: '2026-12-10', day_type: 'push', sets: [{ set_number: 1, weight: w, reps }, { set_number: 2, weight: w, reps: reps - 1 }] }];

describe('machine max', () => {
  it('at the max: no weight jump, reps + 1, flagged for a swap', () => {
    const r = recommend({ ...base, exercise: ex({ max_weight: 100 }), history: hist(100, 12) });
    expect(r.sets[0]).toEqual({ weight: 100, reps: 13, min: false });
    expect(r.maxed).toBe(true);
  });
  it('below the max: normal +step', () => {
    const r = recommend({ ...base, exercise: ex({ max_weight: 110 }), history: hist(100, 12) });
    expect(r.sets[0].weight).toBe(105);
    expect(r.maxed).toBeFalsy();
  });
  it('assisted machine: no help left is the limit', () => {
    expect(atLimit(ex({ loading: 'assisted' }), 0)).toBe(true);
    expect(atLimit(ex({ loading: 'assisted' }), 10)).toBe(false);
    expect(atLimit(ex({}), 500)).toBe(false);
  });
});

describe('superset order', () => {
  const it2 = (key: string, logged: number, superset = false): SessionItem =>
    ({ key, exerciseId: key, slotId: null, position: 0, plan: [1, 2, 3].map(() => ({ weight: 10, reps: 10, min: false })), E: null, reason: '',
      logged: Array.from({ length: logged }, (_, i) => ({ id: `${key}${i}`, set_number: i + 1, weight: 10, reps: 10, recommended_weight: null, recommended_reps: null, pain: false, logged_at: '' })), superset });
  it('alternates A, B, A, B and then moves on', () => {
    expect(currentItemKey([it2('a', 0, true), it2('b', 0), it2('c', 0)])).toBe('a');
    expect(currentItemKey([it2('a', 1, true), it2('b', 0), it2('c', 0)])).toBe('b');
    expect(currentItemKey([it2('a', 1, true), it2('b', 1), it2('c', 0)])).toBe('a');
    expect(currentItemKey([it2('a', 3, true), it2('b', 2), it2('c', 0)])).toBe('b');
    expect(currentItemKey([it2('a', 3, true), it2('b', 3), it2('c', 0)])).toBe('c');
    expect(currentItemKey([it2('a', 1), it2('b', 0)])).toBe('a');
  });
  it('stays on the exercise you started, also after only a warm-up', () => {
    const c = { ...it2('c', 0), warm: [{ ...it2('x', 1).logged[0], logged_at: '2027-01-02T10:00:00.000Z' }] };
    expect(currentItemKey([it2('a', 0), it2('b', 0), c])).toBe('c');
    const fin = it2('c', 3); fin.logged.forEach((x) => { x.logged_at = '2027-01-02T10:00:00.000Z'; });
    expect(currentItemKey([it2('a', 0), it2('b', 0), fin])).toBe('a');
  });
});
