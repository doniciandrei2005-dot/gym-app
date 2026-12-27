import { describe, it, expect } from 'vitest';
import { AREAS, affected, areasFor, painInjury, recentPain } from './pain';
import { avoidInjured, comeBack, type Injury } from '../data/coachday';
import { sessionFelt } from './feedback';
import type { Exercise } from './types';

const E = (id: string, name: string): Exercise => ({ id, name }) as unknown as Exercise;
const press = E('a', 'Plate-Loaded Chest Press'), machine = E('b', 'Machine Chest Press'), fly = E('c', 'Pec Deck'), curl = E('d', 'Cable Bayesian Curl'), row = E('e', 'Cable Seated Row');
const program = [press, machine, fly, curl, row];
const front = AREAS.find((a) => a.key === 'front_shoulder')!;

describe('pain leads to a plan (idea 148)', () => {
  it('offers the spots this lift loads first, and the lifts that load the spot', () => {
    expect(areasFor(press)[0].key).toBe('front_shoulder');
    expect(affected(front, press, program).map((e) => e.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('the injury keeps out what was picked and nothing else', () => {
    const offered = affected(front, press, program);
    const i = painInjury({ id: 'i', area: front, side: 'right', pain: 4, date: '2026-12-24', leaveOut: offered.filter((e) => e.id !== 'b'), offered });
    // The machine press was kept, so flat presses are not left out as a movement.
    expect(i.avoid_movements).toEqual(['chest_fly']);
    expect(i.avoid_exercises).toEqual(['a', 'd']);
    expect(avoidInjured(program.map((e, k) => ({ exerciseId: e.id, position: k })), program, [i]).items.map((x) => x.exerciseId)).toEqual(['b', 'e']);
    expect(i.see_doctor_by).toBe('2027-01-14');
    expect(i.checks).toEqual([{ date: '2026-12-24', pain: 4, note: null }]);
  });
  it('the same spot again adds to the injury there is', () => {
    const old = painInjury({ id: 'i', area: front, side: null, pain: 5, date: '2026-12-20', leaveOut: [press], offered: [press] });
    const next = painInjury({ id: 'x', area: front, side: null, pain: 3, date: '2026-12-24', leaveOut: [curl], offered: [curl], old });
    expect(next.id).toBe('i');
    expect(next.started_on).toBe('2026-12-20');
    expect(next.avoid_exercises).toEqual(['d']);
    expect(next.avoid_movements).toEqual(['horizontal_press']);
    expect(next.checks.map((c) => c.pain)).toEqual([5, 3]);
  });
  it('healed: the lifts come back in lighter steps, except those another injury still keeps out', () => {
    const i = painInjury({ id: 'i', area: front, side: null, pain: 5, date: '2026-12-01', leaveOut: [press, curl], offered: [press, curl] });
    const other: Injury = { ...i, id: 'o', avoid_movements: [], avoid_exercises: ['d'] };
    const s = comeBack(i, [i, other], program, [], '2026-12-24');
    expect(s.map((x) => x.exerciseId)).toEqual(['a', 'b']);
    expect(s[0]).toMatchObject({ since: '2026-12-01', backFrom: '2026-12-24', swapTo: null });
    expect(comeBack(i, [i, other], program, s, '2026-12-24')).toHaveLength(2);
  });
  it('asks again only about the last time a lift was trained', () => {
    const dates = new Map([['s1', '2026-12-15'], ['s2', '2026-12-19'], ['s3', '2026-12-22']]);
    const sets = [{ session_id: 's1', exercise_id: 'a', pain: true }, { session_id: 's2', exercise_id: 'a', pain: true }, { session_id: 's1', exercise_id: 'c', pain: true }, { session_id: 's3', exercise_id: 'c' }];
    expect(recentPain(sets, dates, '2026-12-24')).toEqual([{ exerciseId: 'a', date: '2026-12-19' }]);
    expect(recentPain(sets, dates, '2027-01-20')).toEqual([{ exerciseId: 'a', date: '2026-12-19' }]); // not trained since: still open
    expect(recentPain(sets, dates, '2027-06-20')).toEqual([]);
  });
  it('one question for the session: the rest counts as normal (idea 149)', () => {
    expect(sessionFelt([{ id: 'a', pain: true }, { id: 'b' }, { id: 'c' }], { b: { pump: 2 } })).toEqual({ a: { pump: 1, joints: 'achy' }, b: { pump: 2, joints: 'ok' }, c: { pump: 1, joints: 'ok' } });
  });
});
