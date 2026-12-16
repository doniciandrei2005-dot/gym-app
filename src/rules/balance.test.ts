import { describe, it, expect } from 'vitest';
import { energyBalance, weekBudget, goalDate, monday } from './balance';
import type { DayRow } from './target';
import type { Target } from './nutrition';

const row = (date: string, kcal: number): DayRow => ({ date, t: { kcal, protein: 180, status: 'logged', basis: 'entries' } as unknown as DayRow['t'] });
const T = { kcal: 2700, protein: 190 } as Target;

describe('energy balance', () => {
  it('needs a week of logged days and a maintenance', () => {
    expect(energyBalance([row('a', 2500)], 2700, null, 7700)).toBeNull();
    const b = energyBalance([...Array(10)].map((_, i) => row('d' + i, 2450)), 2700, -0.2, 7700)!;
    expect(b.balance).toBe(-250); expect(b.expectedPerWeek).toBe(-0.23); expect(b.actualPerWeek).toBe(-0.2);
  });
});

describe('week budget', () => {
  it('Monday is the start', () => { expect(monday('2026-12-16')).toBe('2026-12-14'); expect(monday('2026-12-14')).toBe('2026-12-14'); });
  it('spreads what is left over the days to come', () => {
    const eaten = (d: string) => (d === '2026-12-14' ? { kcal: 3200, protein: 200 } : d === '2026-12-15' ? { kcal: 2500, protein: 190 } : d === '2026-12-16' ? { kcal: 1000, protein: 60 } : null);
    const w = weekBudget('2026-12-16', T, eaten);
    expect(w.daysLeft).toBe(5);
    expect(w.kcalLeft).toBe(2700 * 7 - 3200 - 2500 - 1000);
    expect(w.perDay).toBe(Math.round((2700 * 7 - 5700) / 5));
  });
  it('an empty past day counts at the target', () => {
    expect(weekBudget('2026-12-15', T, () => null).kcalLeft).toBe(2700 * 6);
  });
});

describe('goal date', () => {
  it('dates the goal at the trend, with a range', () => {
    const g = goalDate('2026-12-16', 86, 84, { perWeek: -0.25, low: -0.4, high: -0.1 })!;
    expect(g.weeks).toBe(8); expect(g.date).toBe('2027-02-10'); expect(g.earliest).toBe('2027-01-20'); expect(g.latest).toBe('2027-05-05');
  });
  it('null when the trend goes the other way', () => {
    expect(goalDate('2026-12-16', 86, 84, { perWeek: 0.1, low: 0, high: 0.2 })).toBeNull();
  });
});

import { deloadAdjust } from './recovery';
describe('deloadAdjust', () => {
  it('is on until the end date, then off', () => {
    expect(deloadAdjust('2026-12-16', '2026-12-22')?.mode).toBe('reduced');
    expect(deloadAdjust('2026-12-22', '2026-12-22')?.exclude).toBe('Deload week');
    expect(deloadAdjust('2026-12-23', '2026-12-22')).toBeNull();
    expect(deloadAdjust('2026-12-16', null)).toBeNull();
  });
});
