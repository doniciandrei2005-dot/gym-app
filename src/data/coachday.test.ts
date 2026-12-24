import { describe, expect, it } from 'vitest';
import { avoidInjured, applySessionPlan, goalProgress, habitCount, painTrend, withCheck, nextStep, showMessages, askLink, injuredBy, type Injury, type Goal } from './coachday';
import type { Exercise } from '../rules/types';

const ex = (id: string, name: string, movement: string | null): Exercise => ({ id, name, movement, muscle: 'chest', day_type: 'push', rep_min: 6, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true } as Exercise);
const exercises = [ex('a', 'Machine Chest Press', 'horizontal_press'), ex('b', 'Cable Fly', 'chest_fly'), ex('c', 'Lateral Raise', 'lateral_raise')];
const injury = (extra: Partial<Injury> = {}): Injury => ({ id: 'i', area: 'front shoulder', side: 'right', started_on: '2026-12-15', status: 'active', healed_on: null,
  avoid_movements: ['horizontal_press'], avoid_exercises: ['b'], ladder: [{ step: 2, text: 'Light 3x12', done_on: null }, { step: 1, text: 'Empty 2x15', done_on: '2026-12-20' }],
  checks: [{ date: '2026-12-17', pain: 5 }, { date: '2026-12-24', pain: 2 }], note: null, see_doctor_by: '2027-01-05', ...extra });
const items = [{ exerciseId: 'a', position: 0, plan: [{ weight: 80, reps: 8, min: false }] }, { exerciseId: 'b', position: 1, plan: [] }, { exerciseId: 'c', position: 2, plan: [] }];

describe('injuries', () => {
  it('leaves out avoided movements and exercises, only while active', () => {
    const r = avoidInjured(items, exercises, [injury()]);
    expect(r.items.map((x) => x.exerciseId)).toEqual(['c']);
    expect(r.items[0].position).toBe(0);
    expect(r.skipped).toEqual(['a', 'b']);
    expect(avoidInjured(items, exercises, [injury({ status: 'healed' })]).items).toHaveLength(3);
    expect(injuredBy(exercises[2], [injury()])).toBeNull();
  });
  it('tracks pain and the next step', () => {
    expect(painTrend(injury(), '2026-12-24')).toEqual({ last: 2, lastDate: '2026-12-24', change7: -3, checkedToday: true });
    expect(nextStep(injury())?.step).toBe(2);
    const c = withCheck(injury(), '2026-12-24', 3.6);
    expect(c.filter((x) => x.date === '2026-12-24')).toEqual([{ date: '2026-12-24', pain: 4, note: null }]);
  });
});

describe('session from the chat', () => {
  it('uses the chat order and sets, builds swaps and drops unknown ids', () => {
    const made: string[] = [];
    const r = applySessionPlan(items, { date: '2026-12-24', day: 'push', exercises: [{ id: 'c', sets: [{ w: 10, r: 15 }] }, { id: 'x', sets: [{ w: 5, r: 10 }] }, { id: 'a', sets: [{ w: 77.5, r: 8 }, { w: 77.5, r: 0 }] }] },
      (id, i) => { made.push(id); return id === 'x' ? { exerciseId: 'x', position: i, plan: [] } : null; });
    expect(r.items.map((x) => x.exerciseId)).toEqual(['c', 'x', 'a']);
    expect(r.items[2].plan).toEqual([{ weight: 77.5, reps: 8, min: false }]);
    expect(made).toEqual(['x']);
    expect(applySessionPlan(items, { date: '', day: 'push', exercises: [{ id: 'zz', sets: [{ w: 1, r: 1 }] }] }, () => null).missing).toEqual(['zz']);
  });
});

describe('goals', () => {
  const g = (extra: Partial<Goal>): Goal => ({ id: 'g', kind: 'weight', title: 't', exercise_id: null, habit: null, start_value: 82, target_value: 78, start_date: '2026-12-01', by_date: '2027-03-01', status: 'active', note: null, ...extra });
  it('compares progress with time gone (down is progress for weight)', () => {
    const p = goalProgress(g({}), 81, '2026-12-31');
    expect(p.pct).toBeCloseTo(0.25);
    expect(p.expectedPct).toBeCloseTo(30 / 90, 2);
    expect(p.onTrack).toBe(true);
    expect(goalProgress(g({}), 82.5, '2027-02-01').onTrack).toBe(false);
    expect(goalProgress(g({}), null, '2026-12-31').pct).toBeNull();
  });
  it('counts habits per week', () => {
    const d = { sessions: [{ date: '2026-12-21' }, { date: '2026-12-21' }, { date: '2026-12-23' }, { date: '2026-12-14' }], proteinDays: [{ date: '2026-12-22', protein: 170, target: 160 }, { date: '2026-12-23', protein: 120, target: 160 }],
      sleep: [{ date: '2026-12-22', h: 7.5 }, { date: '2026-12-23', h: 6 }], steps: [{ date: '2026-12-22', steps: 9000 }], stepsGoal: 8000 };
    expect(habitCount('sessions_per_week', '2026-12-21', '2026-12-24', d)).toBe(2);
    expect(habitCount('protein_days', '2026-12-21', '2026-12-24', d)).toBe(1);
    expect(habitCount('sleep_7h', '2026-12-21', '2026-12-24', d)).toBe(1);
    expect(habitCount('steps_days', '2026-12-21', '2026-12-24', d)).toBe(1);
    expect(goalProgress(g({ kind: 'habit', habit: 'sleep_7h', start_value: null, target_value: 5 }), 5, '2026-12-24').onTrack).toBe(true);
  });
});

describe('messages and ask links', () => {
  it('shows unread, unexpired messages, newest first', () => {
    const m = (id: string, extra: object) => ({ id, kind: 'message' as const, text: id, session_id: null, show_until: null, read_at: null, created_at: `2026-12-2${id}T10:00:00Z`, ...extra });
    expect(showMessages([m('1', {}), m('2', { read_at: 'x' }), m('3', { show_until: '2026-12-23' }), m('4', { kind: 'debrief' }), m('5', {})], '2026-12-24').map((x) => x.id)).toEqual(['5', '1']);
  });
  it('opens a new Claude chat with the question', () => {
    expect(askLink('Train today?')).toMatch(/^https:\/\/claude\.ai\/new\?q=Train%20today%3F/);
  });
});
