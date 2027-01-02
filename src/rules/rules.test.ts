import { describe, it, expect } from 'vitest';
import { e1rm, projectedReps, roundToStep } from './brzycki';
import { recommend, adjustAfterSet, baseE1rm, followWeight } from './recommend';
import { startPosition, warmupPlan, warmups, type WarmItem } from './warmup';
import { gateVerdict, goHome } from './gate';
import { estimateMinutes, minutesPerSet } from './estimate';
import { nextDayType, daysInARow, absToday } from './rotation';
import { platesPerSide } from './plates';
import type { Exercise } from './types';
import { DEFAULTS } from '../config/defaults';

const ex = (o: Partial<Exercise>): Exercise => ({
  id: 'x', name: 'x', muscle: 'chest', day_type: 'push', rep_min: 5, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true, ...o,
});
const base = { dayType: 'push', sets: 3, bodyweight: 86, startWeight: null, maxRepsForProjection: 10, windowStart: '2026-09-01' };

describe('brzycki', () => {
  it('e1rm and projection are inverse', () => {
    const E = e1rm(100, 8);
    expect(E).toBeCloseTo(124.14, 2);
    expect(projectedReps(100, E)).toBe(8);
    expect(projectedReps(105, E)).toBe(6);
  });
  it('rounds to the step', () => {
    expect(roundToStep(103.7, 2.5)).toBe(102.5);
    expect(roundToStep(17.6, 2)).toBe(18);
    expect(roundToStep(18.9, 1.25)).toBe(18.75);
  });
});

describe('recommend (real cases from Dec 2026)', () => {
  it('chest press 102.5 x 11 on set 1 -> +2.5 kg, projected minimum reps', () => {
    const r = recommend({ ...base, exercise: ex({}), history: [
      { date: '2026-12-10', day_type: 'push', sets: [{ set_number: 1, weight: 102.5, reps: 11 }, { set_number: 2, weight: 102.5, reps: 9 }] }] });
    expect(r.sets[0].weight).toBe(105);
    expect(r.sets[0].min).toBe(true);
    // base = 102.5 x 9 (11-rep set not used): E = 36*102.5/28 = 131.8 -> at 105: floor(37 - 28.68) = 8
    expect(r.sets.map((s) => s.reps)).toEqual([8, 8, 8]);
  });
  it('pull-ups +5 x 9,8,6 -> keep +5, last achieved + 1', () => {
    const r = recommend({ ...base, dayType: 'pull', exercise: ex({ loading: 'bodyweight_plus_load', day_type: 'pull' }), history: [
      { date: '2026-12-11', day_type: 'pull', sets: [{ set_number: 1, weight: 5, reps: 9 }, { set_number: 2, weight: 5, reps: 8 }, { set_number: 3, weight: 5, reps: 6 }] }] });
    expect(r.sets).toEqual([{ weight: 5, reps: 10, min: false }, { weight: 5, reps: 9, min: false }, { weight: 5, reps: 7, min: false }]);
  });
  it('uses the last session of the same day type (laterals 18 on push, 16 on pull)', () => {
    const lat = ex({ rep_min: 10, rep_max: 15, weight_step: 2, loading: 'dumbbell' });
    const history = [
      { date: '2026-12-10', day_type: 'push', sets: [{ set_number: 1, weight: 18, reps: 12 }] },
      { date: '2026-12-11', day_type: 'pull', sets: [{ set_number: 1, weight: 16, reps: 12 }] },
    ];
    expect(recommend({ ...base, exercise: lat, history }).sets[0].weight).toBe(18);
    expect(recommend({ ...base, dayType: 'pull', exercise: lat, history }).sets[0].weight).toBe(16);
  });
  it('reduced last time (2 sets): set 3 target reuses the last set', () => {
    const r = recommend({ ...base, exercise: ex({}), history: [
      { date: '2026-12-10', day_type: 'push', sets: [{ set_number: 1, weight: 55, reps: 10 }, { set_number: 2, weight: 55, reps: 8 }] }] });
    expect(r.sets.map((s) => s.reps)).toEqual([11, 9, 9]);
  });
  it('set dropped lighter last time: planned at its own weight, reps + 1', () => {
    const r = recommend({ ...base, exercise: ex({}), history: [
      { date: '2026-12-10', day_type: 'push', sets: [{ set_number: 1, weight: 60, reps: 9 }, { set_number: 2, weight: 60, reps: 7 }, { set_number: 3, weight: 57.5, reps: 8 }] }] });
    expect(r.sets).toEqual([{ weight: 60, reps: 10, min: false }, { weight: 60, reps: 8, min: false }, { weight: 57.5, reps: 9, min: false }]);
  });
  it('only 11+ rep sets: best counted as 10 reps', () => {
    const E = baseE1rm(ex({}), [{ date: '2026-12-01', day_type: 'push', sets: [{ set_number: 1, weight: 50, reps: 14 }] }], null, 10, '2026-09-01');
    expect(E).toBeCloseTo(e1rm(50, 10), 6);
  });
  it('ignores sets outside the window', () => {
    const E = baseE1rm(ex({}), [{ date: '2025-01-01', day_type: 'push', sets: [{ set_number: 1, weight: 200, reps: 5 }] }], null, 10, '2026-09-01');
    expect(E).toBeNull();
  });
  it('no history: template start weight', () => {
    const r = recommend({ ...base, exercise: ex({}), history: [], startWeight: 35 });
    expect(r.sets[0]).toEqual({ weight: 35, reps: 5, min: false });
  });
  it('a set under 5 reps -> next set one step lighter', () => {
    const n = adjustAfterSet(ex({}), { weight: 105, reps: 4 }, { weight: 105, reps: 8, min: false }, 131.8, null, 5);
    expect(n.weight).toBe(102.5);
    expect(n.min).toBe(true);
    expect(adjustAfterSet(ex({}), { weight: 105, reps: 5 }, { weight: 105, reps: 8, min: false }, 131.8, null, 5).weight).toBe(105);
  });
});

describe('the next set follows the weight used (idea 180)', () => {
  const p = (weight: number, reps: number) => ({ weight, reps, min: false });
  it('chest press of 30 Dec: 35 instead of 62.5, then 40', () => {
    const e = ex({ rep_min: 10, rep_max: 15 });
    const later = followWeight(e, p(62.5, 12), { weight: 35, reps: 12 }, [p(62.5, 10), p(62.5, 10)], null);
    expect(later).toEqual([p(35, 10), p(35, 10)]);
    expect(followWeight(e, later[0], { weight: 40, reps: 12 }, [later[1]], null)).toEqual([p(40, 12)]);
  });
  it('heavier than planned, and a new lift without a weight yet', () => {
    expect(followWeight(ex({}), p(11.25, 9), { weight: 12.5, reps: 9 }, [p(11.25, 8)], null)).toEqual([p(12.5, 8)]);
    expect(followWeight(ex({}), p(0, 6), { weight: 45, reps: 9 }, [p(0, 6)], null)).toEqual([p(45, 9)]);
  });
  it('as planned: nothing moves, whatever the reps', () => {
    const later = [p(60, 9), p(55, 8)];
    expect(followWeight(ex({}), p(60, 10), { weight: 60, reps: 7 }, later, null)).toBe(later);
  });
  it('uneven weights shift by the same kg and never go below zero or past the range', () => {
    const r = followWeight(ex({}), p(60, 8), { weight: 55, reps: 8 }, [p(55, 8), p(2.5, 8)], null);
    expect(r[0].weight).toBe(50); expect(r[0].reps).toBeGreaterThanOrEqual(8); expect(r[0].reps).toBeLessThanOrEqual(10);
    expect(r[1].weight).toBe(0);
  });
  it('bodyweight lifts: added kg', () => {
    const pull = ex({ loading: 'bodyweight_plus_load' });
    expect(followWeight(pull, p(5, 10), { weight: 0, reps: 10 }, [p(5, 8)], 86)).toEqual([p(0, 8)]);
  });
});

describe('warm-ups', () => {
  const t = DEFAULTS.training;
  it('first 2 exercises: 12@25, 8@50, 3@90; others 8@50', () => {
    expect(warmups(0, 105, 2.5, t.warmupFirstExercises, t.warmupOtherExercises)).toEqual([
      { reps: 12, weight: 27.5 }, { reps: 8, weight: 52.5 }, { reps: 3, weight: 95 }]);
    expect(warmups(2, 27.5, 1.25, t.warmupFirstExercises, t.warmupOtherExercises)).toEqual([{ reps: 8, weight: 13.75 }]);
  });
  const at = (m: number) => ({ logged_at: `2027-01-02T10:${String(m).padStart(2, '0')}:00.000Z` });
  const it3 = (key: string, over: Partial<WarmItem> = {}): WarmItem => ({ key, plan: [{ weight: 60, reps: 8 }], logged: [], ...over });
  const stack = { loading: 'stack' as const, weight_step: 2.5, bar_weight: null };
  const plan = (items: WarmItem[], key: string, e: Parameters<typeof warmupPlan>[2] = stack) => warmupPlan(items, key, e, t.warmupFirstExercises, t.warmupOtherExercises);
  it('gives 3 warm-ups to the first two exercises really done, wherever they sit in the plan', () => {
    const fresh = [it3('pullups'), it3('row1'), it3('row2'), it3('pulldown'), it3('curl')];
    expect(plan(fresh, 'row2')).toHaveLength(3);
    const one = fresh.map((i) => (i.key === 'row2' ? { ...i, warm: [at(1)] } : i));
    expect(plan(one, 'row2')).toHaveLength(3);
    expect(plan(one, 'pulldown')).toHaveLength(3);
    const two = one.map((i) => (i.key === 'pulldown' ? { ...i, logged: [at(9)] } : i));
    expect(plan(two, 'curl')).toEqual([{ reps: 8, weight: 30 }]);
    // Its place stays when others start later.
    expect(startPosition(two, 'row2')).toBe(0);
    expect(startPosition(two, 'pulldown')).toBe(1);
  });
  it('skipping and adding warm-ups', () => {
    expect(plan([it3('a', { warmTarget: 0 })], 'a')).toEqual([]);
    expect(plan([it3('a', { warmTarget: 4 })], 'a')[3]).toEqual({ reps: 3, weight: 55 });
  });
  it('bodyweight lifts get none by themselves, one can be added', () => {
    const pull = { loading: 'bodyweight_plus_load' as const, weight_step: 2.5, bar_weight: null };
    expect(plan([it3('a')], 'a', pull)).toEqual([]);
    expect(plan([it3('a', { warmTarget: 1 })], 'a', pull)).toEqual([{ reps: 5, weight: 0 }]);
  });
  it('never asks for less than the bar', () => {
    expect(plan([it3('a')], 'a', { loading: 'barbell', weight_step: 2.5, bar_weight: 20 })[0]).toEqual({ reps: 12, weight: 20 });
  });
});

describe('gates', () => {
  const push = { exercise: 'Machine Chest Press', mode: 'relative' as const, full: 1,
    goHome: { exercise: 'One hand machine shoulder press', mode: 'relative' as const, threshold: 3 } };
  const legs = { exercise: 'Machine Lying Leg Curl', mode: 'absolute' as const, full: 8, allSetsTwoShort: 6,
    goHome: { exercise: 'Smith Machine Squat', mode: 'absolute' as const, threshold: 6 } };
  it('push: on target or 1 short = full, 2+ short = reduced', () => {
    expect(gateVerdict(push, 8, 8)).toBe('full');
    expect(gateVerdict(push, 7, 8)).toBe('full');
    expect(gateVerdict(push, 6, 8)).toBe('reduced');
    expect(gateVerdict({ ...push, allSetsTwoShort: 3 }, 6, 8)).toBe('all_sets_2_short');
    expect(gateVerdict({ ...push, allSetsTwoShort: 3 }, 4, 8)).toBe('reduced');
    expect(goHome(push.goHome, 8, 11)).toBe(true);
    expect(goHome(push.goHome, 9, 11)).toBe(false);
  });
  it('legs: >=8 full, 6-7 all sets 2 short, <6 reduced; Smith <6 go home', () => {
    expect(gateVerdict(legs, 9, 10)).toBe('full');
    expect(gateVerdict(legs, 7, 10)).toBe('all_sets_2_short');
    expect(gateVerdict(legs, 5, 10)).toBe('reduced');
    expect(goHome(legs.goHome, 5, 8)).toBe(true);
  });
});

describe('rotation and abs', () => {
  it('push -> pull -> legs, never resets', () => {
    expect(nextDayType(['push', 'pull', 'legs'], ['push', 'pull', 'legs'])).toBe('push');
    expect(nextDayType(['push', 'pull', 'legs'], ['legs', 'other', 'push'])).toBe('pull');
    expect(nextDayType(['push', 'pull', 'legs'], [])).toBe('push');
    // After a change of program the other half of the body comes next.
    expect(nextDayType(['upper', 'lower'], ['legs', 'push'])).toBe('lower');
    expect(nextDayType(['upper', 'lower'], ['pull', 'legs'])).toBe('upper');
    expect(nextDayType(['push', 'pull', 'legs'], ['push', 'lower', 'upper'])).toBe('legs');
  });
  it('counts days in a row', () => {
    expect(daysInARow(['2026-12-11', '2026-12-12', '2026-12-13'], '2026-12-14')).toBe(3);
    expect(daysInARow(['2026-12-11', '2026-12-13'], '2026-12-14')).toBe(1);
  });
  it('abs every other session, leg days included, alternating', () => {
    const abs = ['Hanging Straight Leg-Hip Raise', 'Weighted Incline Sit-Up'];
    expect(absToday([null], abs)).toBe('Hanging Straight Leg-Hip Raise');
    expect(absToday(['Weighted Incline Sit-Up'], abs)).toBeNull();
    expect(absToday(['Weighted Incline Sit-Up', null], abs)).toBe('Hanging Straight Leg-Hip Raise');
    // Missed abs day: due one session later, then the off day follows.
    expect(absToday(['Weighted Incline Sit-Up', null, null], abs)).toBe('Hanging Straight Leg-Hip Raise');
    expect(absToday([null, 'Hanging Straight Leg-Hip Raise'], abs)).toBeNull();
    expect(absToday([], [])).toBeNull();
  });
});

describe('plates', () => {
  it('per side breakdown', () => {
    expect(platesPerSide(42.5, [25, 20, 15, 10, 5, 2.5, 1.25])).toEqual([25, 15, 2.5]);
    expect(platesPerSide(1, [25, 20, 1.25])).toBeNull();
  });
});

describe('estimate', () => {
  it('counts warm-ups, rests and sets', () => {
    const t = { restSeconds: 120, warmupRestSeconds: 60, setSeconds: 40 };
    // 3 warm-ups + 3 sets: 6*40 + 2*60 + 120 + 2*120 = 720 s = 12 min
    expect(estimateMinutes([{ warmups: 3, sets: 3 }], t)).toBe(12);
    // plus 120 s changeover + (1+2)*40 + 120 + 120 = 480 s -> 20 min
    expect(estimateMinutes([{ warmups: 3, sets: 3 }, { warmups: 1, sets: 2 }], t)).toBe(20);
  });
});

describe('minutesPerSet', () => {
  it('median of timed sessions, null when too few', () => {
    const ses = [10, 20, 30].map((m, i) => ({ id: 's' + i, started_at: '2026-12-01T10:00:00Z', ended_at: new Date(Date.parse('2026-12-01T10:00:00Z') + m * 5 * 60000).toISOString() }));
    const sets = ses.flatMap((x) => Array.from({ length: 5 }, () => ({ session_id: x.id })));
    // 50/5=10, 100/5=20 (dropped, >15), 150/5=30 (dropped) -> too few
    expect(minutesPerSet(ses, sets)).toBeNull();
    const ok = [4, 5, 6].map((r, i) => ({ id: 'k' + i, started_at: '2026-12-01T10:00:00Z', ended_at: new Date(Date.parse('2026-12-01T10:00:00Z') + r * 5 * 60000).toISOString() }));
    expect(minutesPerSet(ok, ok.flatMap((x) => Array.from({ length: 5 }, () => ({ session_id: x.id }))))).toBe(5);
  });
});
