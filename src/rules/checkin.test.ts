import { describe, it, expect } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import { dueDates, dueState, currentDue, navyBodyFat, median, leanMass, type CheckinRow } from './checkin';
import { scorecard, ruleActions, type ScoreInput } from './scorecard';
import { flagWeighIns } from './weight';
import { addDays } from '../lib/dates';

const B = { ...DEFAULTS.body, startDate: '2026-10-28' };
const ci = (date: string, skipped = false): CheckinRow => ({ id: date, date, skipped });
// His history: 28 Oct, 12 Nov (due 11 Nov, one day late), 25 Nov, 9 Dec.
const HIST = [ci('2026-10-28'), ci('2026-11-12'), ci('2026-11-25'), ci('2026-12-09')];

describe('check-in schedule', () => {
  it('due every 14 days from day 1', () => {
    expect(dueDates(B, '2026-12-14').slice(-2)).toEqual(['2026-12-09', '2026-12-23']);
  });
  it('a check-in a day late counts', () => {
    expect(dueState('2026-11-11', '2026-12-14', HIST, B).state).toBe('done');
  });
  it('reminds 2 days before, late after, skipped after 3 days late', () => {
    expect(currentDue('2026-12-14', HIST, B)!.state).toBe('upcoming');
    expect(currentDue('2026-12-21', HIST, B)).toMatchObject({ date: '2026-12-23', state: 'soon' });
    expect(currentDue('2026-12-23', HIST, B)!.state).toBe('today');
    expect(currentDue('2026-12-25', HIST, B)!.state).toBe('late');
    expect(dueState('2026-12-23', '2026-12-27', HIST, B).state).toBe('skipped');
    expect(currentDue('2026-12-27', HIST, B)).toMatchObject({ date: '2027-01-06', state: 'upcoming' });
    expect(dueState('2026-12-23', '2026-12-24', [...HIST, ci('2026-12-24')], B).state).toBe('done');
    expect(dueState('2026-12-23', '2026-12-23', [...HIST, ci('2026-12-23', true)], B).state).toBe('skipped');
  });
});

describe('body fat', () => {
  it('Navy formula matches his logged values', () => {
    expect(navyBodyFat(82.2, 38.5, 186)).toBeCloseTo(12.4, 0); // logged 12.5
    expect(navyBodyFat(84, 39.5, 186)).toBeCloseTo(13.1, 0);
    expect(navyBodyFat(38, 39, 186)).toBeNull();
  });
  it('median of 3 waist readings and lean mass', () => {
    expect(median([82.4, 82.0, 83.5])).toBe(82.4);
    expect(median([82, 83])).toBe(82.5);
    expect(leanMass(85.8, 12.5)).toBe(75.1);
  });
});

describe('scorecard', () => {
  const s = { ...DEFAULTS, body: B, scorecard: { plannedSessionsPerWeek: 5, maxTypedActions: 3 },
    nutrition: { ...DEFAULTS.nutrition, targetCheck: { ...DEFAULTS.nutrition.targetCheck, startDate: '2026-12-23' } } };
  const base: ScoreInput = {
    weekStart: '2026-12-14', today: '2026-12-21', s,
    sessions: [{ id: 'a', date: '2026-12-14', day_type: 'push' }, { id: 'b', date: '2026-12-15', day_type: 'pull', exclude_reason: 'short sleep' }, { id: 'c', date: '2026-12-13', day_type: 'legs' }],
    exercises: [], perExercise: new Map(), bodyweight: null,
    weighIns: flagWeighIns([], [], B),
    recovery: [{ date: '2026-12-14', sleep_h: 6.5 }, { date: '2026-12-15', sleep_h: 7.5 }, { date: '2026-12-22', sleep_h: 5 }],
    partyDates: ['2026-12-19', '2026-12-05'],
    food: null, targets: [], checkins: HIST,
    cardio: [{ date: '2026-12-16', kind: 'sprint' }],
  };
  it('counts the Monday-Sunday week only', () => {
    const c = scorecard(base);
    expect(c.to).toBe('2026-12-20');
    expect(c.sessions).toMatchObject({ done: 2, planned: 5, notCounted: 1, byType: { push: 1, pull: 1 } });
    expect(c.shortSleep).toBe(1);
    expect(c.party).toMatchObject({ week: 1, month: 2, allowance: 3 });
    expect(c.cardio).toEqual({ fourByFour: 0, sprint: 1, other: 0 });
    expect(c.checkin).toBeNull();
  });
  it('planned defaults to the 4-week average, rounded', () => {
    const many = [...Array(18).keys()].map((i) => ({ id: 'x' + i, date: addDays('2026-11-16', Math.floor(i * 1.5)), day_type: 'push' }));
    const c = scorecard({ ...base, s: { ...s, scorecard: { plannedSessionsPerWeek: null, maxTypedActions: 3 } }, sessions: [...base.sessions, ...many] });
    expect(c.sessions.planned).toBe(5); // 18 in 16 Nov - 13 Dec (+ 13 Dec) = 19 / 4 = 4.75
  });
  it('rule actions for the next week', () => {
    const a = ruleActions(scorecard(base), s, 170);
    expect(a.some((x) => x.startsWith('One hard cardio'))).toBe(true);
    expect(a.some((x) => x.startsWith('Check-in on') && x.includes('23 Dec'))).toBe(true);
    expect(a.some((x) => x.startsWith('Target check on') && x.includes('23 Dec'))).toBe(true);
  });
  it('a check-in due in the week shows its state', () => {
    const c = scorecard({ ...base, weekStart: '2026-12-07', today: '2026-12-14' });
    expect(c.checkin).toMatchObject({ date: '2026-12-09', state: 'done' });
  });
});
