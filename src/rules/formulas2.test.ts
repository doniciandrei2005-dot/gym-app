import { describe, it, expect } from 'vitest';
import { banister, restOf, srpeWeek } from './strain';
import { watchCalibration, burnOnDay, hrrRating, watchMinutesWeek, daylightWeek } from './fitness';
import { sessionHr } from '../data/strain';
import { addDays } from '../lib/dates';

describe('Banister TRIMP', () => {
  it('10 min at 100% reserve = 10 × 1 × 0.64·e^1.92', () => {
    const hr = [...Array(10).keys()].map((i) => ({ t: i * 60000, v: 190 }));
    expect(banister(hr, 0, 10 * 60000, 190, 50)).toBe(Math.round(10 * 0.64 * Math.exp(1.92)));
  });
  it('hard minutes count much more than easy ones', () => {
    const easy = [...Array(30).keys()].map((i) => ({ t: i * 60000, v: 100 }));
    const hard = [...Array(30).keys()].map((i) => ({ t: i * 60000, v: 160 }));
    expect(banister(hard, 0, 30 * 60000, 190, 50)! / banister(easy, 0, 30 * 60000, 190, 50)!).toBeGreaterThan(3);
  });
  it('needs 5 readings and a real reserve', () => {
    expect(banister([{ t: 0, v: 150 }], 0, 1e6, 190, 50)).toBeNull();
    expect(banister([...Array(6).keys()].map((i) => ({ t: i * 60000, v: 90 })), 0, 1e6, 80, 50)).toBeNull();
  });
  it('resting HR: median of the Watch readings, else 60', () => {
    expect(restOf([55, 52, 58, 300])).toBe(55);
    expect(restOf([])).toBe(60);
  });
  it('a Watch workout over the session gives its own series', () => {
    const w = { ext_id: 'a', name: 'Strength', start_at: '2026-12-16T16:00:00Z', end_at: '2026-12-16T17:00:00Z', minutes: 60, active_kcal: null, hr_avg: null, hr_max: null, effort: null,
      hr: [...Array(6).keys()].map((i) => [Date.parse('2026-12-16T16:00:00Z') / 1000 + i * 60, 90 + i] as [number, number]), hr_recovery: null };
    const from = Date.parse('2026-12-16T16:00:00Z'), to = Date.parse('2026-12-16T17:00:00Z');
    expect(sessionHr(from, to, [{ t: from + 1000, v: 150 }], [w])).toHaveLength(6);
    expect(sessionHr(from, to, [{ t: from + 1000, v: 150 }], [])).toHaveLength(1);
    // A second copy left open for a day with fewer readings inside the session does not win.
    const open = { ...w, start_at: '2026-12-16T06:00:00Z', end_at: '2026-12-17T06:00:00Z', hr: [[Date.parse('2026-12-16T16:10:00Z') / 1000, 120]] as [number, number][] };
    expect(sessionHr(from, to, [], [open, w])).toHaveLength(6);
  });
});

describe('session RPE (Foster)', () => {
  it('load, monotony and strain over 7 days', () => {
    const days = [{ date: '2026-12-10', load: 420 }, { date: '2026-12-12', load: 480 }, { date: '2026-12-14', load: 400 }, { date: '2026-12-16', load: 450 }];
    const w = srpeWeek(days, '2026-12-16', addDays)!;
    expect(w.load).toBe(1750);
    expect(w.monotony).toBeLessThan(2);
    expect(Math.abs(w.strain! - 1750 * w.monotony!)).toBeLessThan(1750 * 0.05);
  });
  it('every day the same = high monotony', () => {
    const days = [...Array(7).keys()].map((i) => ({ date: addDays('2026-12-16', -i), load: 400 + (i % 2) * 10 }));
    expect(srpeWeek(days, '2026-12-16', addDays)!.monotony!).toBeGreaterThan(2);
  });
});

describe('Watch calories against your maintenance', () => {
  const rows = [...Array(14).keys()].flatMap((i) => [
    { date: addDays('2026-12-16', -i), metric: 'active_kcal', value: 1000 }, { date: addDays('2026-12-16', -i), metric: 'resting_kcal', value: 2000 }]);
  it('factor = maintenance ÷ Watch total', () => {
    const c = watchCalibration(rows, [...Array(10).keys()].map((i) => addDays('2026-12-16', -i)), 2700)!;
    expect(c.factor).toBe(0.9);
    expect(c.watch).toBe(3000);
  });
  it('needs 7 days with both numbers', () => {
    expect(watchCalibration(rows, ['2026-12-16'], 2700)).toBeNull();
  });
  it('a day on your scale vs usual', () => {
    expect(burnOnDay(rows, '2026-12-16', 0.9)).toEqual({ kcal: 2700, usual: 2700 });
  });
});

describe('heart rate recovery, Watch minutes, daylight', () => {
  it('12 bpm or less is the risk line', () => {
    expect(hrrRating(12).good).toBe(false);
    expect(hrrRating(54).label).toBe('excellent');
  });
  it('weekly Watch minutes need 4 days', () => {
    const rows = [...Array(5).keys()].map((i) => ({ date: addDays('2026-12-16', -i), metric: 'exercise_min', value: 40 }));
    expect(watchMinutesWeek(rows, '2026-12-16')).toEqual({ minutes: 200, days: 5 });
    expect(watchMinutesWeek(rows.slice(0, 3), '2026-12-16')).toBeNull();
  });
  it('daylight average of the 7 days before today', () => {
    const rows = [...Array(7).keys()].map((i) => ({ date: addDays('2026-12-15', -i), metric: 'daylight_min', value: 30 + i }));
    expect(daylightWeek(rows, '2026-12-16')).toBe(33);
  });
});
