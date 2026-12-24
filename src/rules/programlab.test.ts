import { describe, expect, it } from 'vitest';
import type { Exercise } from './types';
import { changesOf, liftsOf, upperLower, LOWER, daySets, evener, focusOn, measure, programOf, sameProgram, shorter, weekSets, whyOf, MIN_WEEK, type LabContext, type LabProgram } from './programlab';

const ex = (id: string, muscle: string, movement: string): Exercise => ({ id, name: id, muscle, movement, secondary_muscles: [], day_type: null, rep_min: 5, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true });
const all = [ex('press', 'chest', 'horizontal_press'), ex('fly', 'chest', 'chest_fly'), ex('pushdown', 'triceps', 'triceps_pushdown'), ex('overhead', 'triceps', 'triceps_overhead'), ex('raise', 'side_delts', 'lateral_raise'),
  ex('pullup', 'lats', 'vertical_pull'), ex('row', 'upper_back', 'horizontal_row'), ex('curl', 'biceps', 'curl'), ex('hammer', 'biceps', 'hammer_curl'), ex('rear', 'rear_delts', 'rear_delt'),
  ex('squat', 'quads', 'squat'), ex('legcurl', 'hamstrings', 'leg_curl'), ex('ext', 'quads', 'leg_extension'), ex('calf', 'calves', 'calf_raise')];
const exOf = (id: string) => all.find((e) => e.id === id);
const day = (...xs: [string, number][]) => xs.map(([exerciseId, sets]) => ({ slotId: `s-${exerciseId}`, exerciseId, sets }));
const now: LabProgram = { rotation: ['push', 'pull', 'legs'], days: {
  push: day(['press', 3], ['fly', 3], ['pushdown', 3], ['overhead', 3], ['raise', 3]),
  pull: day(['pullup', 3], ['row', 5], ['curl', 3], ['hammer', 3], ['rear', 3]),
  legs: day(['squat', 3], ['legcurl', 3], ['ext', 3]) } };
const c: LabContext = { exOf, perWeek: 3.6, perSetMin: 5 };
const lengths = (p: LabProgram) => Object.values(p.days).map(daySets);

describe('program lab: measuring', () => {
  it('counts helpers at their share and each day at your own pace', () => {
    const w = weekSets(now, c);
    expect(w.chest).toBeCloseTo(6 * 1.2);
    expect(w.triceps).toBeCloseTo((6 + 3 * 0.57) * 1.2);
    expect(measure(now, c).days.find((d) => d.day === 'pull')).toEqual({ day: 'pull', sets: 17, minutes: 85 });
  });
  it('a muscle trained more often with the same rest is less recovered', () => {
    const f = (perWeek: number) => measure(now, { ...c, perWeek }).muscles.find((m) => m.muscle === 'chest')!.fresh;
    expect(f(7)).toBeLessThan(f(3));
  });
  it('leaves out abs and backups', () => {
    const slot = { position: 1, sets: 3, backup_for: null, abs_rotation: false };
    const p = programOf([{ ...slot, id: 'a', day_type: 'push', exercise_id: 'press' }, { ...slot, id: 'b', day_type: 'push', exercise_id: 'fly', backup_for: 'a' }, { ...slot, id: 'c', day_type: 'abs', exercise_id: 'x', abs_rotation: true }], ['push']);
    expect(p.days).toEqual({ push: [{ slotId: 'a', exerciseId: 'press', sets: 3 }] });
  });
});

describe('program lab: drafts', () => {
  it('never changes the program it starts from', () => {
    const copy = JSON.stringify(now);
    evener(now, c); shorter(now, c); focusOn(now, c, ['chest']);
    expect(JSON.stringify(now)).toBe(copy);
  });
  it('evener keeps every session as long as it was and feeds the muscles that get least', () => {
    const e = evener(now, c);
    expect(lengths(e)).toEqual(lengths(now));
    expect(weekSets(e, c).chest).toBeGreaterThan(weekSets(now, c).chest);
    expect(weekSets(e, c).biceps).toBeLessThanOrEqual(weekSets(now, c).biceps);
  });
  it('shorter cuts about a fifth and keeps the weekly minimum', () => {
    const s = shorter(now, c), w = weekSets(s, c), was = weekSets(now, c);
    Object.keys(now.days).forEach((d) => expect(daySets(s.days[d])).toBeLessThan(daySets(now.days[d])));
    for (const m of ['chest', 'triceps', 'lats', 'biceps', 'quads', 'hamstrings']) expect(w[m]).toBeGreaterThanOrEqual(Math.min(MIN_WEEK, was[m]) - 1e-6);
  });
  it('focus gives sets only to the picked muscle', () => {
    const up = changesOf(now, focusOn(now, c, ['chest']), c).filter((x) => x.to > x.from);
    expect(up.length).toBeGreaterThan(0);
    expect(up.every((x) => x.muscle === 'chest')).toBe(true);
    expect(sameProgram(now, focusOn(now, c, []), c)).toBe(true);
  });
  it('focus adds an exercise for a muscle that has none, in the same session length', () => {
    const f = focusOn(now, c, ['calves'], [{ muscle: 'calves', exerciseId: 'calf', day: 'legs' }]);
    expect(f.days.legs.find((x) => x.exerciseId === 'calf')!.sets).toBeGreaterThan(0);
    expect(daySets(f.days.legs)).toBe(daySets(now.days.legs));
  });
  it('adds no sets to a muscle that hurts', () => {
    const h = { ...c, hurting: ['chest'] };
    for (const p of [evener(now, h), shorter(now, h), focusOn(now, h, ['chest'])]) expect(changesOf(now, p, c).filter((x) => x.muscle === 'chest' && x.to > x.from)).toEqual([]);
  });
  it('copes with an empty day, one exercise and no muscle set', () => {
    const odd: LabProgram = { rotation: ['push', 'pull'], days: { push: [], pull: day(['nope', 3]) } };
    for (const p of [evener(odd, c), shorter(odd, c), focusOn(odd, c, ['chest'])]) expect(measure(p, c).days).toHaveLength(2);
    expect(measure(odd, { ...c, perWeek: 0 }).weekMinutes).toBe(0);
  });
  it('says why, also when other lifts make up for a lost set', () => {
    const next = focusOn(now, c, ['chest']);
    const up = changesOf(now, next, c).find((x) => x.to > x.from)!;
    expect(whyOf(up, c, ['chest'], (m) => m)).toMatch(/^chest .* sets a week\. Your pick\.$/);
    expect(whyOf({ day: 'legs', exerciseId: 'ext', from: 3, to: 2, muscle: 'quads', weekFrom: 7, weekTo: 7.5 }, c, [], (m) => m)).toContain('Other lifts cover it');
  });
});

describe('program lab: upper / lower', () => {
  const add = [{ muscle: 'calves', exerciseId: 'calf' }];
  const next = upperLower(now, c, add), ids = (d: string) => next.days[d].map((x) => x.exerciseId);
  it('puts every lift on its half, with no session longer than the longest now', () => {
    expect(next.rotation).toEqual(['upper', 'lower']);
    expect(ids('lower').every((id) => LOWER.has(exOf(id)!.muscle!))).toBe(true);
    expect(ids('upper').some((id) => LOWER.has(exOf(id)!.muscle!))).toBe(false);
    expect(Math.max(...lengths(next))).toBeLessThanOrEqual(Math.max(...lengths(now)));
  });
  it('keeps the first lift of each day and an exercise for every muscle, and adds calves', () => {
    for (const id of ['press', 'pullup']) expect(ids('upper')).toContain(id);
    expect(ids('lower')).toEqual(expect.arrayContaining(['squat', 'calf']));
    const muscles = (p: LabProgram) => new Set(Object.values(p.days).flat().map((x) => exOf(x.exerciseId)!.muscle));
    for (const m of muscles(now)) expect(muscles(next)).toContain(m);
  });
  it('counts a lift on two days once, and starts with the day that does not hurt', () => {
    const twice = { ...now, days: { ...now.days, pull: [...now.days.pull, ...day(['raise', 3])] } };
    expect(upperLower(twice, c).days.upper.filter((x) => x.exerciseId === 'raise').length).toBeLessThanOrEqual(1);
    expect(ids('upper')[0]).toBe('press');
    const hurt = upperLower(now, { ...c, hurting: ['chest'] }).days.upper;
    expect(hurt[0].exerciseId).toBe('pullup');
    expect(hurt.find((x) => x.exerciseId === 'press')!.sets).toBeLessThanOrEqual(3);
  });
  it('shows each lift by its sets a week', () => {
    const l = liftsOf(now, next, c), squat = l.find((x) => x.exerciseId === 'squat')!;
    expect(squat.from).toBeCloseTo(3.6);
    expect(squat.to).toBeCloseTo(next.days.lower.find((x) => x.exerciseId === 'squat')!.sets * 1.8);
    expect(l.find((x) => x.exerciseId === 'calf')!.from).toBe(0);
  });
});
