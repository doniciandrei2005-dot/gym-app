import { describe, it, expect } from 'vitest';
import { theilSen, liftTrend, muscleTrends, strengthBalance, planChange, planTrim, siteTrends, moveFirst, reviewWindow, monthEnd, type MuscleTrend, type SiteTrend } from './strengthbalance';
import { adaptiveRest, usualKept } from './rest';
import { addDays } from '../lib/dates';
import type { Exercise } from './types';

const ex = (id: string, muscle: string): Exercise => ({ id, name: id, muscle, day_type: 'push', rep_min: 6, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true });
/** e1RM growing by `pct` % a month, one session a week for 12 weeks. */
const grow = (pct: number, start = 100) => Array.from({ length: 12 }, (_, i) => ({ date: addDays('2026-09-21', i * 7), value: start * Math.pow(1 + pct / 100, (i * 7) / 30.44) }));
const mt = (muscle: string, r: number): MuscleTrend => ({ muscle, pctPerMonth: r, sessions: 12, lifts: [] });

describe('strength trend per lift', () => {
  it('Theil-Sen ignores one odd point', () => {
    const pts = [0, 1, 2, 3, 4, 5].map((x) => ({ x, y: 2 * x }));
    pts[3].y = 100;
    expect(theilSen(pts)).toBe(2);
  });
  it('gives % per month from the log slope', () => {
    expect(liftTrend(grow(3), '2026-09-01', '2026-12-31')!.pctPerMonth).toBeCloseTo(3, 5);
    expect(liftTrend(grow(3).slice(0, 2), '2026-09-01', '2026-12-31')).toBeNull(); // too few sessions
    expect(liftTrend(grow(40), '2026-09-01', '2026-12-31')!.pctPerMonth).toBe(15); // capped
  });
  it('averages a muscle over its lifts, weighted by sessions; abs left out', () => {
    const data: Record<string, { date: string; value: number }[]> = { a: grow(4), b: grow(2).slice(0, 6), c: grow(1), z: grow(9) };
    const ms = muscleTrends([ex('a', 'chest'), ex('b', 'chest'), ex('c', 'lats'), ex('z', 'abs')], (e) => data[e.id], '2026-09-01', '2026-12-31');
    expect(ms.map((m) => m.muscle)).toEqual(['chest', 'lats']);
    expect(ms[0].pctPerMonth).toBeCloseTo((4 * 12 + 2 * 6) / 18, 1);
  });
});

describe('strength balance score', () => {
  it('is 100 when every muscle grows alike', () => {
    const b = strengthBalance(['chest', 'lats', 'quads', 'hamstrings', 'front_delts', 'rear_delts'].map((m) => mt(m, 2)), '2026-12-31')!;
    expect(b.score).toBe(100);
    expect(b.lagging).toEqual([]);
  });
  it('drops with spread and pair gaps, and finds the lagging muscle', () => {
    const b = strengthBalance([mt('chest', 3), mt('lats', 2.5), mt('quads', 3), mt('hamstrings', -0.5), mt('triceps', 2.8), mt('biceps', 2.6)], '2026-12-31')!;
    expect(b.lagging.map((l) => l.muscle)).toEqual(['hamstrings']);
    expect(b.lagging[0].behind).toBeCloseTo(3.2, 1);
    expect(b.pairGaps.find((g) => g.key === 'quadham')!.ahead).toBe('quads');
    expect(b.score).toBeLessThan(80);
    expect(b.score).toBeGreaterThan(40);
  });
  it('needs 4 muscles', () => { expect(strengthBalance([mt('chest', 1), mt('lats', 1), mt('quads', 1)], '2026-12-31')).toBeNull(); });
});

describe('program change for a lagging muscle', () => {
  const exs = [ex('curl', 'hamstrings'), ex('squat', 'quads'), ex('ext', 'quads')];
  const exOf = (id: string) => exs.find((e) => e.id === id);
  const slots = [
    { id: 's1', day_type: 'legs', position: 1, exercise_id: 'squat', sets: 3, backup_for: null, abs_rotation: false },
    { id: 's2', day_type: 'legs', position: 2, exercise_id: 'ext', sets: 3, backup_for: null, abs_rotation: false },
    { id: 's3', day_type: 'legs', position: 3, exercise_id: 'curl', sets: 3, backup_for: null, abs_rotation: false },
  ];
  it('adds a set when under the weekly max', () => {
    const c = planChange('hamstrings', 6, 2, slots, exOf, 20);
    expect(c).toMatchObject({ kind: 'sets', slotId: 's3', from: 3, to: 4, perWeek: 2 });
  });
  it('moves it first when sets are already high', () => {
    expect(planChange('hamstrings', 21, 2, slots, exOf, 20)).toMatchObject({ kind: 'first', slotId: 's3', day: 'legs' });
    expect(moveFirst(slots, 's3').map((x) => [x.id, x.position])).toEqual([['s3', 1], ['s1', 2], ['s2', 3]]);
  });
  it('offers a swap when already first', () => {
    expect(planChange('quads', 21, 2, slots, exOf, 20, () => ({ to: 'hack', name: 'Hack squat', lib: true }))).toMatchObject({ kind: 'swap', toName: 'Hack squat' });
    expect(planChange('calves', 4, 1, slots, exOf, 20).kind).toBe('none');
  });
});

describe('month-end review window', () => {
  it('last 3 days review this month, first 10 the month before', () => {
    expect(monthEnd('2026-02-10')).toBe('2026-02-28');
    expect(reviewWindow('2026-12-29')).toEqual({ month: '2026-12', to: '2026-12-29' });
    expect(reviewWindow('2027-01-05')).toEqual({ month: '2026-12', to: '2026-12-31' });
    expect(reviewWindow('2026-12-17')).toBeNull();
  });
});

describe('adaptive rest', () => {
  const B = { minSeconds: 120, maxSeconds: 240 };
  it('after set 1: longer when short of the plan', () => {
    expect(adaptiveRest(120, 1, { weight: 50, reps: 6, planned: 8, e1rm: 60 }, null, null, B)).toMatchObject({ seconds: 180, note: '2 reps under plan' });
    expect(adaptiveRest(120, 1, { weight: 50, reps: 7, planned: 8, e1rm: 60 }, null, null, B).seconds).toBe(150);
    expect(adaptiveRest(120, 1, { weight: 50, reps: 8, planned: 8, e1rm: 60 }, null, null, B)).toMatchObject({ seconds: 120, note: null });
  });
  it('after set 2: reps lost against your usual', () => {
    const prev = { weight: 50, reps: 10, e1rm: 66 };
    expect(adaptiveRest(120, 2, { weight: 50, reps: 9, planned: 10, e1rm: 63 }, prev, 0.9, B).seconds).toBe(120); // as usual
    expect(adaptiveRest(120, 2, { weight: 50, reps: 7, planned: 10, e1rm: 58 }, prev, 0.9, B)).toMatchObject({ seconds: 180, note: 'lost 3 reps from set 1, more than your usual' });
    expect(adaptiveRest(120, 2, { weight: 50, reps: 5, planned: 10, e1rm: 56 }, prev, 0.9, B).seconds).toBe(180);
    expect(adaptiveRest(120, 2, { weight: 50, reps: 4, planned: 10, e1rm: 55 }, prev, 0.9, B).seconds).toBe(180);
  });
  it('stays within 2 to 4 minutes', () => {
    expect(adaptiveRest(210, 2, { weight: 50, reps: 4, planned: 10, e1rm: 55 }, { weight: 50, reps: 10, e1rm: 66 }, 0.9, B).seconds).toBe(240);
    expect(adaptiveRest(120, 2, { weight: 50, reps: 10, planned: 10, e1rm: 66 }, { weight: 50, reps: 10, e1rm: 66 }, 0.85, B).seconds).toBe(120);
  });
  it('usual reps kept from your own pairs', () => {
    expect(usualKept([0.8, 0.9, 0.85, 0.95, 0.9, 0.88].map((kept) => ({ rest: 130, kept })), 120)).toBeCloseTo(0.89, 2);
    expect(usualKept([{ rest: 60, kept: 0.5 }], 120)).toBeNull();
  });
});

describe('size from the tape', () => {
  const tape = (site: string, start: number, cmPerMonth: number) => [0, 14, 28, 42, 56].map((d) => ({ date: addDays('2026-10-01', d), site, value: start + (cmPerMonth * d) / 30.44 }));
  it('trends per site, biceps relaxed stands in for flexed, waist ignored', () => {
    const t = siteTrends([...tape('biceps_relaxed', 38, 0.4), ...tape('waist', 84, 1), ...tape('calf', 39, 0).slice(0, 2)], '2026-09-01', '2026-12-31');
    expect(t.map((x) => x.site)).toEqual(['biceps_flexed']);
    expect(t[0].cmPerMonth).toBeCloseTo(0.4, 2);
  });
  const st = (site: string, pct: number): SiteTrend => ({ site, pctPerMonth: pct, cmPerMonth: 0, tapes: 5 });
  const strength = ['chest', 'lats', 'quads', 'hamstrings', 'biceps', 'triceps', 'side_delts'].map((m) => mt(m, 3));
  it('flags a muscle behind on size even when its strength is typical', () => {
    const b = strengthBalance(strength, '2026-12-31', 1, 12, [st('chest', 0.8), st('shoulders', 0.7), st('quad', 0.9), st('biceps_flexed', -0.6), st('calf', 0.6)])!;
    expect(b.size!.median).toBe(0.7);
    expect(b.lagging.map((l) => [l.muscle, l.why])).toEqual([['biceps', 'size'], ['triceps', 'size']]);
    expect(b.score).toBeLessThan(100);
  });
  it('does not flag strength-behind when the tape says it is growing fast', () => {
    const ms = strength.map((m) => (m.muscle === 'hamstrings' ? mt('hamstrings', 0) : m));
    const b = strengthBalance(ms, '2026-12-31', 1, 12, [st('chest', 0.5), st('shoulders', 0.5), st('quad', 2), st('biceps_flexed', 0.5)])!;
    expect(b.lagging).toEqual([]);
  });
  it('ahead on both gets a set less, keeping 10+ a week', () => {
    const ms = strength.map((m) => (m.muscle === 'chest' ? mt('chest', 6) : m));
    const b = strengthBalance(ms, '2026-12-31', 1, 12, [st('chest', 2), st('shoulders', 0.5), st('quad', 0.5), st('biceps_flexed', 0.5)])!;
    expect(b.ahead.map((a) => a.muscle)).toEqual(['chest']);
    const exs = [ex('press', 'chest'), ex('fly', 'chest')];
    const slots = [{ id: 'a', day_type: 'push', position: 1, exercise_id: 'press', sets: 4, backup_for: null, abs_rotation: false }, { id: 'b', day_type: 'push', position: 2, exercise_id: 'fly', sets: 3, backup_for: null, abs_rotation: false }];
    expect(planTrim('chest', 14, 2, slots, (id) => exs.find((e) => e.id === id), 10)).toMatchObject({ kind: 'less', slotId: 'a', from: 4, to: 3 });
    expect(planTrim('chest', 11, 2, slots, (id) => exs.find((e) => e.id === id), 10)).toBeNull();
  });
});
