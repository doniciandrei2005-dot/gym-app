import { describe, it, expect } from 'vitest';
import { monthRange, shiftMonth, liftChange, bestWeek, drivers } from './report';
import { monthReport, reportMonths } from '../data/report';
import { DEFAULTS } from '../config/defaults';
import type { TrainingData } from '../data/training';
import type { Exercise } from './types';

describe('month range', () => {
  it('runs to the last day, or to today for this month', () => {
    expect(monthRange('2026-11', '2026-12-16')).toMatchObject({ from: '2026-11-01', to: '2026-11-30', partial: false, label: 'November 2026' });
    expect(monthRange('2026-12', '2026-12-16')).toMatchObject({ from: '2026-12-01', to: '2026-12-16', partial: true });
    expect(monthRange('2024-02', '2026-12-16').to).toBe('2024-02-29');
  });
  it('shifts months across years', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});

describe('lift change', () => {
  const pts = [{ date: '2026-10-28', value: 100 }, { date: '2026-11-03', value: 101 }, { date: '2026-11-17', value: 104 }, { date: '2026-11-24', value: 103 }];
  it('starts from the last session before the month', () => {
    const c = liftChange('Bench', pts, '2026-11-01', '2026-11-30')!;
    expect(c.start).toBe(100);
    expect(c.end).toBe(104);
    expect(c.pct).toBeCloseTo(0.04);
    expect(c.sessions).toBe(3);
  });
  it('uses the month\'s first session when nothing is close before it', () => {
    const c = liftChange('Bench', pts.slice(1), '2026-11-01', '2026-11-30')!;
    expect(c.start).toBe(101);
    expect(liftChange('Bench', pts.slice(1, 2), '2026-11-01', '2026-11-30')).toBeNull();
  });
});

describe('best week', () => {
  it('picks the strongest full week, not a stub at the month edge', () => {
    const s = [
      { date: '2026-11-30', formPct: 9 }, // Monday of a week with only 1 day in November: left out
      { date: '2026-11-02', formPct: 1 }, { date: '2026-11-04', formPct: 2 },
      { date: '2026-11-09', formPct: 3 }, { date: '2026-11-11', formPct: 4 },
    ];
    const b = bestWeek(s, '2026-11-01', '2026-11-30')!;
    expect(b.start).toBe('2026-11-09');
    expect(b.formPct).toBe(3.5);
  });
  it('falls back to the most sessions without form', () => {
    const s = [{ date: '2026-11-02', formPct: null }, { date: '2026-11-10', formPct: null }, { date: '2026-11-12', formPct: null }];
    expect(bestWeek(s, '2026-11-01', '2026-11-30')!.start).toBe('2026-11-09');
  });
});

describe('drivers', () => {
  it('averages each factor over the month and splits helped / held back', () => {
    const fit = { coef: { score: { b: 0.1, mean: 50 }, debt: { b: -0.5, mean: 2 } }, n: 40, sd: 2 };
    const rows = [{ date: '2026-11-03', x: { score: 70, debt: 4 } }, { date: '2026-11-05', x: { score: 60, debt: 4 } }, { date: '2026-10-01', x: { score: 0, debt: 0 } }];
    const d = drivers(fit, rows, '2026-11-01', '2026-11-30');
    expect(d.n).toBe(2);
    expect(d.helped[0]).toMatchObject({ key: 'score', pct: 1.5 });
    expect(d.held[0]).toMatchObject({ key: 'debt', pct: -1 });
    expect(drivers(null, rows, '2026-11-01', '2026-11-30').helped).toEqual([]);
  });
});

describe('month report', () => {
  const ex: Exercise = { id: 'b', name: 'Bench', muscle: 'chest', day_type: 'push', rep_min: 6, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true } as Exercise;
  const dates = ['2026-10-29', '2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'];
  const t: TrainingData = {
    loadedAt: 0, exercises: [ex], programVersionId: null, weighIns: [],
    slots: [{ id: 's', exercise_id: 'b' } as TrainingData['slots'][number]],
    sessions: dates.map((date, i) => ({ id: `x${i}`, date, day_type: 'push', started_at: `${date}T17:00:00Z`, ended_at: `${date}T18:00:00Z` })),
    sets: dates.flatMap((_, i) => [1, 2].map((n) => ({ session_id: `x${i}`, exercise_id: 'b', set_number: n, weight: 80 + i * 2.5, reps: 8, bodyweight: null }))),
  };
  it('counts the month\'s training and strength', () => {
    const r = monthReport('2026-11', '2026-12-16', t, null, null, null, DEFAULTS);
    expect(r.training.sessions).toBe(4);
    expect(r.training.sets).toBe(8);
    expect(r.training.minutes).toBe(60);
    expect(r.training.bests).toBe(4);
    expect(r.training.byType).toEqual([['Push', 4]]);
    expect(r.lifts[0].name).toBe('Bench');
    expect(r.lifts[0].pct).toBeGreaterThan(0.1);
    expect(r.weight).toBeNull();
    expect(r.food).toBeNull();
  });
  it('lists months with data, newest first', () => {
    expect(reportMonths('2026-12-16', t, null, null)).toEqual(['2026-12', '2026-11', '2026-10']);
  });
});
