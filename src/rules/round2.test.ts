// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { baseE1rm, recommend, type RecommendInput } from './recommend';
import { sessionE1rm, series } from './stats';
import { openCheck, TOO_FEW } from './target';
import { DEFAULTS } from '../config/defaults';
import type { Exercise, PastSession } from './types';
import type { FlaggedWeighIn } from './weight';
import { lateMeal, type Entry, type Target } from './nutrition';
import { addDays } from '../lib/dates';

const ex = (x: Partial<Exercise> = {}) => ({ id: 'x', name: 'Raise', loading: 'dumbbell', rep_min: 10, rep_max: 15, weight_step: 2, max_weight: null, active: true, muscle: 'side_delts', ...x }) as unknown as Exercise;
const ses = (date: string, day_type: string, ...sets: [number, number][]) => ({ date, day_type, sets: sets.map(([weight, reps]) => ({ weight, reps, bodyweight: null })) }) as unknown as PastSession;
const inp = (history: PastSession[], x: Partial<RecommendInput> = {}): RecommendInput => ({ exercise: ex(), history, dayType: 'pull', sets: 3, bodyweight: 86, startWeight: null, maxRepsForProjection: 10, windowStart: '2026-09-01', ...x });

describe('a longer set is never worth less (idea 157)', () => {
  const row = ex({ rep_min: 5, rep_max: 10 });
  it('80 x 11 with 80 x 7 keeps the level of 80 x 10', () => {
    const a = ses('2026-12-11', 'pull', [80, 10], [80, 7]), b = ses('2026-12-17', 'pull', [80, 11], [80, 7]);
    expect(sessionE1rm(row, b.sets as never, 10)).toBe(sessionE1rm(row, a.sets as never, 10));
    expect(baseE1rm(row, [b], null, 10, '2026-09-01')).toBe(96); // the plan's projection stays careful
    expect(series(row, [a, b].map((s) => ({ ...s, counted: true })) as never, 10).at(-1)!.value).toBeCloseTo(106.67, 1);
  });
});

describe('the same lift on two days (idea 158)', () => {
  const pull = ses('2026-12-11', 'pull', [16, 12], [16, 11], [16, 10]), push = ses('2026-12-15', 'push', [18, 14], [18, 13], [18, 12]);
  it('meets the better day halfway, at most one step heavier', () => {
    const r = recommend(inp([pull, push]));
    expect(r.sets.map((s) => [s.weight, s.reps])).toEqual([[18, 11], [18, 10], [18, 9]]);
    expect(r.reason).toMatch(/push day/);
    expect(recommend(inp([pull, ses('2026-12-15', 'push', [24, 14])])).sets[0].weight).toBe(18);
  });
  it('leaves the plan alone when the other day is weaker, about equal or long ago', () => {
    const own = recommend(inp([pull])).sets;
    expect(own[0]).toMatchObject({ weight: 16, reps: 13 });
    expect(recommend(inp([pull, ses('2026-12-15', 'push', [14, 12])])).sets).toEqual(own);
    expect(recommend(inp([pull, ses('2026-12-15', 'push', [16, 12])])).sets).toEqual(own);
    expect(recommend(inp([ses('2026-11-01', 'push', [18, 14]), pull])).sets).toEqual(own);
  });
});

describe('second try of the target check (idea 159)', () => {
  const c = { ...DEFAULTS.nutrition.targetCheck, startDate: '2026-12-23' };
  const target = (reason: string) => [{ id: 't', start_date: '2026-12-24', kcal: 2700, reason }] as unknown as Target[];
  const weigh = (dates: string[]) => dates.map((date) => ({ date, weight_kg: 86, flag: null, flags: [], not_fasted: false })) as unknown as FlaggedWeighIn[];
  const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));
  it('comes back once both weeks have enough weigh-ins, and only after a check that could not judge', () => {
    const w = weigh(days('2026-12-16', 14));
    expect(openCheck('2026-12-30', c, target(`Only 0 and 3: ${TOO_FEW}, target kept.`), w)).toMatchObject({ open: '2026-12-30', retry: true });
    expect(openCheck('2026-12-30', c, target('Target kept: trend fine.'), w)).toMatchObject({ open: null, retry: false });
    expect(openCheck('2026-12-30', c, target(TOO_FEW), w.slice(8))).toMatchObject({ open: null });
    expect(openCheck('2027-01-04', c, target(TOO_FEW), weigh(days('2026-12-20', 14)))).toMatchObject({ open: null, next: '2027-01-06' });
    expect(openCheck('2027-01-06', c, target(TOO_FEW), w)).toMatchObject({ open: '2027-01-06', retry: false });
  });
});

describe('later sets follow your usual drop (idea 164)', () => {
  const row = ex({ rep_min: 5, rep_max: 10, weight_step: 2.5 });
  const h = [ses('2026-12-01', 'pull', [80, 8], [80, 6], [80, 5]), ses('2026-12-05', 'pull', [80, 9], [80, 7], [80, 5]), ses('2026-12-09', 'pull', [80, 9], [80, 7], [80, 6])];
  it('off: one more rep on every set; on: set 1 minus the usual drop', () => {
    expect(recommend(inp(h, { exercise: row })).sets.map((s) => s.reps)).toEqual([10, 8, 7]);
    expect(recommend(inp(h, { exercise: row, usualDrop: true })).sets.map((s) => s.reps)).toEqual([10, 8, 7]);
    const steep = [...h, ses('2026-12-13', 'pull', [80, 9], [80, 8], [80, 8])];
    expect(recommend(inp(steep, { exercise: row, usualDrop: true })).sets.map((s) => s.reps)).toEqual([10, 8, 7]) // not the 9 and 9 of one more rep each;
    expect(recommend(inp(h.slice(1), { exercise: row, usualDrop: true })).sets.map((s) => s.reps)).toEqual([10, 8, 7]);
  });
});

describe('late meal ticks itself (idea 161)', () => {
  const e = (kcal: number, at: string) => ({ date: '2026-12-23', kcal, eaten_at: new Date(at).toISOString() }) as Entry;
  it('a real meal after 21:00 on that day, not a snack and not an entry stamped another day', () => {
    expect(lateMeal([e(500, '2026-12-23T21:30')], '2026-12-23')).toBe(true);
    expect(lateMeal([e(150, '2026-12-23T21:30')], '2026-12-23')).toBe(false);
    expect(lateMeal([e(500, '2026-12-23T20:30')], '2026-12-23')).toBe(false);
    expect(lateMeal([e(500, '2026-12-24T21:30')], '2026-12-23')).toBe(false);
  });
});
