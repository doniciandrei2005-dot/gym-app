import { describe, expect, it } from 'vitest';
import { bestDates, compare, movers, readMetric, rolling, setKg, weeksBack, type Metric, type P } from './metrics';
import { addDays } from '../lib/dates';
import type { Exercise } from './types';

const TODAY = '2026-12-24'; // a Thursday
const line = (n: number, f: (i: number) => number, step = 1): P[] => [...Array(n).keys()].map((i) => ({ date: addDays(TODAY, -(n - 1 - i) * step), y: f(i) }));
const metric = (pts: P[], o: Partial<Metric> = {}): Metric => ({ key: 'k', topic: 'Body', section: 's', label: 'x', unit: 'kg', fmt: (v) => v.toFixed(1), good: 1, hint: '', pts, ...o });
const ex = (loading: Exercise['loading']): Exercise => ({ id: 'e', name: 'Lift', muscle: 'chest', day_type: 'push', rep_min: 5, rep_max: 8, weight_step: 2.5, loading, active: true });

describe('metrics', () => {
  it('rolls over days, not over readings, and waits for enough of them', () => {
    const r = rolling([{ date: '2026-12-01', y: 10 }, { date: '2026-12-10', y: 1 }, { date: '2026-12-11', y: 2 }, { date: '2026-12-12', y: 3 }]);
    expect(r).toEqual([{ date: '2026-12-12', y: 2 }]);
  });
  it('starts weeks at the first week with data', () => {
    expect(weeksBack(TODAY, 26, '2026-12-08')).toEqual(['2026-12-07', '2026-12-14', '2026-12-21']);
    expect(weeksBack(TODAY, 26, null)).toEqual([]);
  });
  it('counts both hands, both sides and body weight in the weight moved', () => {
    expect(setKg(ex('dumbbell'), { weight: 20, reps: 10 })).toBe(400);
    expect(setKg(ex('barbell'), { weight: 60, reps: 5 })).toBe(300);
    expect(setKg(ex('bodyweight_plus_load'), { weight: 10, reps: 5, bodyweight: 70 })).toBe(400);
    expect(setKg(ex('assisted'), { weight: 20, reps: 5, bodyweight: 70 })).toBe(250);
  });
  it('finds new bests, not the first session or a repeat', () => {
    const s = (date: string, weight: number) => ({ id: date, date, counted: true, sets: [{ set_number: 1, weight, reps: 5, bodyweight: null }] });
    expect(bestDates(ex('barbell'), [s('2026-12-01', 60), s('2026-12-08', 60), s('2026-12-15', 62.5), s('2026-12-22', 60)], 10, null)).toEqual(['2026-12-15']);
  });
  it('reads where a number is, its change and its trend', () => {
    const r = readMetric(metric(line(60, (i) => 70 + i * 0.1)), TODAY, 28);
    expect(r.change).toBeCloseTo(2.8);
    expect(r.trend).toBe('+0.7 kg/week');
    expect(r.tone).toBe('good');
    expect(r.high.date).toBe(TODAY);
  });
  it('leaves the week in progress out of weekly numbers', () => {
    const weeks = [...Array(9).keys()].map((i) => ({ date: addDays('2026-12-21', -7 * (8 - i)), y: i === 8 ? 1 : 60 }));
    expect(readMetric(metric(weeks, { bars: true }), TODAY, 28).now).toEqual({ date: '2026-12-14', y: 60 });
  });
  it('gives no change without old enough data', () => {
    expect(readMetric(metric(line(8, () => 70)), TODAY, 84).change).toBeNull();
  });
  it('ranks clear moves above noise', () => {
    const steady = metric(line(60, (i) => 50 + i * 0.05), { key: 'steady' }), noise = metric(line(60, (i) => 50 + (i % 2 ? 5 : -5)), { key: 'noise' });
    expect(movers([noise, steady], TODAY).map((x) => x.m.key)).toEqual(['steady']);
  });
  it('compares two numbers by week and says when there is too little', () => {
    const a = line(100, (i) => i), b = line(100, (i) => -2 * i + (i % 5));
    expect(compare(a, b, TODAY).text).toBe('opposite');
    expect(compare(a, line(20, (i) => i), TODAY)).toMatchObject({ r: null, text: 'few' });
    expect(compare(a, line(100, () => 5), TODAY).text).toBe('none');
  });
});
