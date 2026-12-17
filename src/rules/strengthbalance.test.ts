import { describe, it, expect } from 'vitest';
import { standardFor, liftZ, pctOf, muscleLevels, siteSizes, strengthBalance, planChange, planTrim, pickDonor, moveFirst, reviewWindow, monthEnd, levelWord, type MuscleLevel, type SiteSize } from './strengthbalance';
import { adaptiveRest, usualKept } from './rest';
import type { Exercise } from './types';

const ex = (id: string, muscle: string, loading: Exercise['loading'] = 'stack'): Exercise => ({ id, name: id, muscle, day_type: 'push', rep_min: 6, rep_max: 10, weight_step: 2.5, loading, active: true });
const ml = (muscle: string, z: number): MuscleLevel => ({ muscle, z, pct: pctOf(z), lifts: [], noise: 0 });

describe('strength standards', () => {
  it('matches lifts to standards, one arm × 1.7, per side × 2, Smith plates + bar', () => {
    expect(standardFor({ name: 'Machine Chest Press', loading: 'stack' })).toMatchObject({ key: 'chestPress', factor: 1, weight: 1 });
    expect(standardFor({ name: 'One hand machine row', loading: 'stack' })).toMatchObject({ key: 'machineRow', factor: 1.7, weight: 0.5 });
    expect(standardFor({ name: 'Machine Lying Leg Curl', loading: 'stack' })!.key).toBe('legCurl');
    expect(standardFor({ name: 'Dumbbell Hammer Curl', loading: 'dumbbell' })).toMatchObject({ key: 'hammerCurl', factor: 1 });
    expect(standardFor({ name: 'Cable Single Arm Lateral Raise', loading: 'stack' })).toMatchObject({ key: 'lateralRaise', factor: 1 });
    expect(standardFor({ name: 'Plate-Loaded V-Squat', loading: 'plates_per_side' })).toMatchObject({ key: 'hackSquat', factor: 2 });
    expect(standardFor({ name: 'Smith Machine Squat', loading: 'plates_total' })).toMatchObject({ key: 'smithSquat', plus: 20 });
    expect(standardFor({ name: 'Cable adductor', loading: 'stack' })).toBeNull();
    expect(standardFor({ name: 'Weighted Hyperextension', loading: 'stack' })).toBeNull();
  });
  it('places a 1RM on the levels', () => {
    expect(liftZ('chestPress', 86, 76)).toBeCloseTo(0, 5); // intermediate = 50th percentile
    expect(pctOf(liftZ('chestPress', 121, 76)!)).toBe(80);
    expect(liftZ('chestPress', 86, 90)!).toBeLessThan(0); // heavier lifter, same weight: lower
    expect(liftZ('pullUps', 31, 76)).toBeCloseTo(0, 5);
    expect(levelWord(0.1)).toBe('Intermediate');
  });
  it('averages a muscle over its lifts, half weight for one-arm lifts', () => {
    const ms = muscleLevels([{ ...ex('Machine Chest Press', 'chest') }, { ...ex('Single Arm Chest Press', 'chest') }], (e) => (e.name.startsWith('Machine') ? 86 : 71), 76);
    expect(ms[0].lifts.map((l) => l.oneRm)).toEqual([121, 86]);
    expect(ms[0].z).toBeCloseTo((0 + 0.842 * 0.5) / 1.5, 1);
  });
});

describe('balance score', () => {
  it('is 100 when every muscle sits at the same level', () => {
    const b = strengthBalance(['chest', 'lats', 'quads', 'hamstrings', 'biceps', 'triceps'].map((m) => ml(m, 0.3)), '2026-12-31')!;
    expect(b.score).toBe(100);
    expect(b.lagging).toEqual([]);
  });
  it('falls with spread and finds muscles behind and ahead', () => {
    const b = strengthBalance([ml('chest', 0.3), ml('lats', -0.4), ml('quads', 0.4), ml('hamstrings', 0.2), ml('biceps', 0.3), ml('front_delts', 1.2)], '2026-12-31')!;
    expect(b.lagging.map((l) => l.muscle)).toEqual(['lats']);
    expect(b.score).toBeLessThan(80);
    expect(b.score).toBeGreaterThan(30);
    expect(b.pairGaps.find((g) => g.key === 'pushpull')!.ahead).toBe('push');
  });
  it('machine noise alone does not lower the score', () => {
    const noisy = [0.2, -0.2, 0.25, -0.25, 0.1, -0.1].map((z, i) => ({ ...ml('m' + i, z), noise: 0.35 ** 2 }));
    expect(strengthBalance(noisy, '2026-12-31')!.score).toBe(100);
  });
  it('needs 4 muscles', () => { expect(strengthBalance([ml('chest', 0), ml('lats', 0), ml('quads', 0)], '2026-12-31')).toBeNull(); });
});

describe('size from the tape', () => {
  const t = (site: string, value: number, date = '2026-12-01') => ({ date, site, value });
  it('each site against proportion to your typical site', () => {
    const s = siteSizes([t('chest', 104), t('biceps_flexed', 37.4), t('quad', 55.1), t('calf', 32), t('waist', 84)], '2026-12-31');
    expect(s.map((x) => x.site).sort()).toEqual(['biceps_flexed', 'calf', 'chest', 'quad']);
    expect(s.find((x) => x.site === 'calf')!.dev).toBeLessThan(-5);
    expect(Math.abs(s.find((x) => x.site === 'chest')!.dev)).toBeLessThan(1);
  });
  it('averages the last 2 tapes within 6 weeks; relaxed biceps stands in', () => {
    const s = siteSizes([t('chest', 103, '2026-11-17'), t('chest', 105), t('biceps_relaxed', 35.3), t('quad', 55)], '2026-12-31');
    expect(s.find((x) => x.site === 'chest')!.cm).toBe(104);
    expect(s.find((x) => x.site === 'biceps_flexed')!.cm).toBeCloseTo(37.4, 1);
  });
  const sz = (site: string, dev: number): SiteSize => ({ site, cm: 0, ideal: 0, dev, date: '2026-12-01' });
  const even = ['chest', 'lats', 'quads', 'hamstrings', 'biceps', 'triceps', 'side_delts'].map((m) => ml(m, 0.3));
  it('a muscle small on the tape lags even at a typical strength', () => {
    const b = strengthBalance(even, '2026-12-31', [sz('chest', 0), sz('shoulders', 1), sz('quad', 2), sz('biceps_flexed', -9)])!;
    expect(b.lagging.map((l) => [l.muscle, l.why])).toEqual([['biceps', 'size'], ['triceps', 'size']]);
    expect(b.sizeScore).toBeLessThan(100);
  });
  it('ahead on both strength and size', () => {
    const ms = even.map((m) => (m.muscle === 'chest' ? ml('chest', 1) : m));
    const b = strengthBalance(ms, '2026-12-31', [sz('chest', 7), sz('shoulders', 0), sz('quad', 0), sz('biceps_flexed', -1)])!;
    expect(b.ahead.map((a) => a.muscle)).toEqual(['chest']);
  });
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


describe('set less for a muscle ahead', () => {
  it('keeps 10+ a week', () => {
    const exs = [ex('press', 'chest'), ex('fly', 'chest')];
    const slots = [{ id: 'a', day_type: 'push', position: 1, exercise_id: 'press', sets: 4, backup_for: null, abs_rotation: false }, { id: 'b', day_type: 'push', position: 2, exercise_id: 'fly', sets: 3, backup_for: null, abs_rotation: false }];
    expect(planTrim('chest', 14, 2, slots, (id) => exs.find((e) => e.id === id), 10)).toMatchObject({ kind: 'less', slotId: 'a', from: 4, to: 3 });
    expect(planTrim('chest', 11, 2, slots, (id) => exs.find((e) => e.id === id), 10)).toBeNull();
  });
});


describe('set moved from a muscle ahead (same session length)', () => {
  const exs = [ex('row', 'lats'), ex('press', 'chest'), ex('lat', 'side_delts'), ex('fly', 'chest'), ex('legext', 'quads')];
  const exOf = (id: string) => exs.find((e) => e.id === id);
  const slots = [
    { id: 'p1', day_type: 'push', position: 1, exercise_id: 'press', sets: 4, backup_for: null, abs_rotation: false },
    { id: 'p2', day_type: 'push', position: 2, exercise_id: 'lat', sets: 3, backup_for: null, abs_rotation: false },
    { id: 'l1', day_type: 'pull', position: 1, exercise_id: 'row', sets: 3, backup_for: null, abs_rotation: false },
    { id: 'l2', day_type: 'pull', position: 2, exercise_id: 'fly', sets: 3, backup_for: null, abs_rotation: false },
    { id: 'g1', day_type: 'legs', position: 1, exercise_id: 'legext', sets: 3, backup_for: null, abs_rotation: false },
  ];
  const muscles = [{ muscle: 'lats', z: -0.8 }, { muscle: 'chest', z: 0.9 }, { muscle: 'side_delts', z: 1.2 }, { muscle: 'quads', z: 0.1 }];
  const loads = new Map([['chest', { setsPerWeek: 14, timesPerWeek: 2 }], ['side_delts', { setsPerWeek: 12, timesPerWeek: 2 }], ['quads', { setsPerWeek: 12, timesPerWeek: 2 }]]);
  it('prefers a donor on the same day, then the strongest', () => {
    expect(pickDonor('pull', muscles, 0.1, new Set(['lats']), loads, slots, exOf, 10)).toMatchObject({ muscle: 'chest', slotId: 'l2', from: 3, to: 2, day: 'pull' });
    expect(pickDonor('arms', muscles, 0.1, new Set(['lats']), loads, slots, exOf, 4)).toMatchObject({ muscle: 'side_delts', slotId: 'p2', keep: 8 });
  });
  it('never takes a muscle below the weekly minimum or one already used', () => {
    expect(pickDonor('pull', muscles, 0.1, new Set(['lats', 'chest', 'side_delts']), loads, slots, exOf, 4)).toMatchObject({ muscle: 'quads', keep: 8 });
    expect(pickDonor('pull', muscles, 0.1, new Set(['lats', 'chest', 'side_delts']), loads, slots, exOf, 9)).toBeNull();
  });
});
