import { describe, it, expect } from 'vitest';
import { sessionE1rm, series, change, stallStatus, weeklySets, weekStart, figureScale, type StatSession } from './stats';
import type { Exercise } from './types';

const ex: Exercise = { id: 'e', name: 'Press', muscle: 'chest', day_type: 'push', rep_min: 5, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true };
let n = 0;
const S = (date: string, sets: [number, number][], counted = true): StatSession =>
  ({ id: 's' + n++, date, counted, sets: sets.map(([weight, reps], i) => ({ weight, reps, bodyweight: null, set_number: i + 1 })) });

describe('e1RM and change', () => {
  it('longer sets count as 10, also next to a shorter one (idea 157, was: only when alone)', () => {
    expect(sessionE1rm(ex, [{ weight: 100, reps: 12, bodyweight: null, set_number: 1 }, { weight: 100, reps: 8, bodyweight: null, set_number: 2 }], 10)).toBeCloseTo(133.33, 1);
    expect(sessionE1rm(ex, [{ weight: 100, reps: 12, bodyweight: null, set_number: 1 }], 10)).toBeCloseTo(133.33, 1);
  });
  it('change = first session since start vs best of the last 2', () => {
    const pts = series(ex, [S('2026-10-20', [[90, 8]]), S('2026-10-29', [[100, 8]]), S('2026-11-05', [[105, 8]]), S('2026-11-12', [[102.5, 8]])], 10);
    const c = change(pts, '2026-10-28')!;
    expect(c.pct).toBeCloseTo(0.05, 3);
    expect(change(pts, '2026-10-28', '2026-10-30')).toBeNull();
  });
});

describe('stall rule', () => {
  it('3 counted sessions without progress = stalled, uncounted ones skipped', () => {
    const st = stallStatus(ex, [S('2026-11-01', [[100, 8], [100, 8]]), S('2026-11-02', [[100, 8], [100, 7]]), S('2026-11-03', [[100, 7], [100, 7]], false),
      S('2026-11-04', [[100, 8], [100, 6]]), S('2026-11-05', [[100, 7], [100, 7]])], 10);
    expect(st.count).toBe(3); expect(st.stalled).toBe(true); expect(st.fix).toContain('add reps');
  });
  it('more total reps at the same weight is progress', () => {
    expect(stallStatus(ex, [S('2026-11-01', [[100, 8], [100, 6]]), S('2026-11-02', [[100, 7], [100, 6]]), S('2026-11-03', [[100, 8], [100, 7]])], 10).count).toBe(0);
  });
  it('a weight increase that lands within 2% of the best is progress', () => {
    expect(stallStatus(ex, [S('2026-11-01', [[100, 9]]), S('2026-11-02', [[102.5, 8]])], 10).count).toBe(0);
  });
  it('a set above the range top is progress', () => {
    expect(stallStatus(ex, [S('2026-11-01', [[60, 9]]), S('2026-11-02', [[50, 11]])], 10).count).toBe(0);
  });
  it('deload watch: last 2 counted sessions 5%+ under the earlier best', () => {
    const st = stallStatus(ex, [S('2026-11-01', [[100, 9]]), S('2026-11-02', [[90, 8]]), S('2026-11-03', [[90, 9]])], 10);
    expect(st.deload).toBe(true); expect(st.fix).toContain('sleep');
  });
});

describe('weekly sets per muscle', () => {
  it('counts done sets and the plan for the day types trained', () => {
    const rows = weeklySets('2026-12-07', [{ id: 'a', date: '2026-12-08', day_type: 'push' }, { id: 'b', date: '2026-12-15', day_type: 'push' }],
      [{ session_id: 'a', exercise_id: 'e' }, { session_id: 'a', exercise_id: 'e' }, { session_id: 'b', exercise_id: 'e' }], [ex],
      [{ day_type: 'push', exercise_id: 'e', sets: 3, backup_for: null, abs_rotation: false }, { day_type: 'push', exercise_id: 'e', sets: 3, backup_for: 'x', abs_rotation: false }]);
    expect(rows).toEqual([{ muscle: 'chest', done: 2, planned: 3 }]);
  });
  it('week starts on Monday; figure scale is capped', () => {
    expect(weekStart('2026-12-13')).toBe('2026-12-07');
    expect(weekStart('2026-12-14')).toBe('2026-12-14');
    expect(figureScale(0.05)).toBeCloseTo(1.1); expect(figureScale(0.4)).toBe(1.25); expect(figureScale(-0.4)).toBe(0.75);
  });
});

describe('pull-ups: reps at the same added weight (24 Dec)', () => {
  const pull = { id: 'p', name: 'Pull-Up', loading: 'bodyweight_plus_load', rep_min: 5, rep_max: 10 } as unknown as Exercise;
  const P = (date: string, bw: number, sets: [number, number][]): StatSession => ({ id: date, date, counted: true, sets: sets.map(([weight, reps], i) => ({ weight, reps, bodyweight: bw, set_number: i + 1 })) });
  it('one more rep at a slightly lower body weight is progress', () => {
    expect(stallStatus(pull, [P('2026-12-11', 87, [[5, 9], [5, 8], [5, 6]]), P('2026-12-17', 86.4, [[5, 10], [5, 8], [5, 6]])], 10).count).toBe(0);
  });
  it('the same reps while lighter is not, and neither is a rep more at clearly lower body weight', () => {
    expect(stallStatus(pull, [P('2026-12-11', 87, [[5, 9]]), P('2026-12-17', 86.4, [[5, 9]])], 10).count).toBe(1);
    expect(stallStatus(pull, [P('2026-12-11', 87, [[5, 9]]), P('2026-12-17', 83, [[5, 10]])], 10).count).toBe(1);
  });
});
