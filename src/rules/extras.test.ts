import { describe, it, expect } from 'vitest';
import { verdictFor, sameRhrKind, illnessSigns, baseline, type RecoveryDay, type RecoveryRules } from './recovery';
import { movement, fitnessTrend, bodyComposition, type Daily } from './fitness';
import { withNightSigns } from '../data/body';
import { addDays } from '../lib/dates';

const RR: RecoveryRules = { baselineDays: 30, weights: { hrv: 0.55, restingHr: 0.45, sleep: 0 }, sleepTargetH: 8, scoreCentre: 58, scoreScale: 29,
  shortSleepH: 7, restScoreBelow: 40, restRestingHrAbove: null, reduceHrvBelow: null, reduceRestingHrAboveMean: 3,
  reduceClearRestingHrWithin: 2, restAfterReduceMornings: 3, restSleepBelowH: 5 };
const ctx = { trips: [], partyDates: [] };
const day = (date: string, hrv: number, rhr: number, extra: Partial<RecoveryDay> = {}): RecoveryDay =>
  ({ date, sleep_h: 8, hrv_ms: hrv, resting_hr: rhr, alcohol: null, away: null, illness: null, soreness: null, ...extra });
const T = '2026-12-30';
const history = (n: number, f: (i: number) => Partial<RecoveryDay>) =>
  [...Array(n).keys()].map((i) => day(addDays(T, -n + i), i % 2 ? 60 : 64, i % 2 ? 51 : 53, f(i)));

describe('resting HR from part nights and whole nights', () => {
  it('compares only mornings of the same kind', () => {
    expect(sameRhrKind({ ...day('a', 1, 1), rhr_samples: 120 }, { ...day('b', 1, 1), rhr_samples: 16 })).toBe(false);
    expect(sameRhrKind({ ...day('a', 1, 1), rhr_samples: 120 }, { ...day('b', 1, 1), rhr_samples: 90 })).toBe(true);
    expect(sameRhrKind({ ...day('a', 1, 1), rhr_samples: null }, { ...day('b', 1, 1), rhr_samples: 16 })).toBe(true);
    // Rows from before 0028 (no count, the Watch's own resting HR) are not whole nights.
    expect(sameRhrKind({ ...day('a', 1, 1), rhr_samples: 127 }, { ...day('b', 1, 1), rhr_samples: null })).toBe(false);
  });
  it('a whole-night 41 after Shortcut mornings of 52 is left out of the score, not scored as superb', () => {
    const days = [...history(10, () => ({ rhr_samples: 16 })), ...history(10, () => ({})).map((x) => ({ ...x, date: addDays(x.date, -10) })), day(T, 62, 41, { rhr_samples: 126 })];
    const v = verdictFor(days, T, ctx, RR);
    expect(v.parts.restingHr).toBe(0);
    expect(v.normal.restingHr).toBeNull();
    expect(v.reasons.join(' ')).toMatch(/whole night/);
  });
  it('after 7 whole nights resting HR counts again', () => {
    const days = [...history(20, (i) => ({ rhr_samples: i >= 12 ? 120 : 16, resting_hr: i >= 12 ? 41 + (i % 2) : 52 })), day(T, 62, 41, { rhr_samples: 126 })];
    const v = verdictFor(days, T, ctx, RR);
    expect(v.parts.restingHr).toBeDefined();
    expect(Math.round(v.normal.restingHr!)).toBe(42);
  });
});

describe('illness signs', () => {
  const base = history(20, (i) => ({ resp_rate: 14 + (i % 2) * 0.4, wrist_temp: 34.5 + (i % 2) * 0.1, spo2: 96 + (i % 2) }));
  it('none on an ordinary morning', () => {
    const days = [...base, day(T, 62, 52, { resp_rate: 14.2, wrist_temp: 34.55, spo2: 96 })];
    expect(verdictFor(days, T, ctx, RR).illness).toEqual([]);
  });
  it('two signs warn, three make it a reduce day', () => {
    const two = [...base, day(T, 62, 52, { resp_rate: 16.5, wrist_temp: 35.3, spo2: 96 })];
    const v2 = verdictFor(two, T, ctx, RR);
    expect(v2.illness).toHaveLength(2);
    expect(v2.verdict).toBe('train');
    expect(v2.reasons[0]).toMatch(/Watch for illness/);
    const three = [...base, day(T, 62, 60, { resp_rate: 16.5, wrist_temp: 35.3, spo2: 96 })];
    const v3 = verdictFor(three, T, ctx, RR);
    expect(v3.verdict).toBe('reduce');
    expect(v3.reasons[0]).toMatch(/Possible illness/);
  });
  it('low blood oxygen counts on its own scale', () => {
    const b = baseline(new Map(base.map((x) => [x.date, x])), T, ctx, RR);
    expect(illnessSigns(day(T, 62, 52, { spo2: 92 }), b)).toEqual(['blood oxygen 92%']);
  });
  it('breathing and wrist temperature lower the score when up', () => {
    const calm = verdictFor([...base, day(T, 62, 52, { resp_rate: 14.2, wrist_temp: 34.55 })], T, ctx, RR).score!;
    const warm = verdictFor([...base, day(T, 62, 52, { resp_rate: 15.2, wrist_temp: 34.85 })], T, ctx, RR).score!;
    expect(warm).toBeLessThan(calm);
  });
});

describe('daily numbers', () => {
  const rows: Daily[] = [];
  for (let i = 0; i < 56; i++) {
    const d = addDays(T, -i);
    rows.push({ date: d, metric: 'active_kcal', value: i === 0 ? 300 : 500 });
    rows.push({ date: d, metric: 'vo2max', value: i < 28 ? 48 : 46 });
    rows.push({ date: d, metric: 'walking_hr', value: i < 28 ? 98 : 99 });
  }
  rows.push({ date: T, metric: 'resp_rate', value: 14.1 }, { date: addDays(T, -1), metric: 'wrist_temp_c', value: 34.6 });
  rows.push({ date: addDays(T, -3), metric: 'body_fat_pct', value: 15.2 }, { date: addDays(T, -1), metric: 'body_fat_pct', value: 15 });
  it('movement today against the 30-day average', () => {
    expect(movement(rows, T)).toEqual([{ key: 'active_kcal', label: 'Active energy', unit: 'kcal', today: 300, avg30: 500 }]);
  });
  it('fitness trend: VO2 max up 2, walking HR within noise', () => {
    const f = fitnessTrend(rows, T);
    expect(f.items.map((x) => [x.key, x.dir])).toEqual([['vo2max', 'better'], ['walking_hr', 'steady']]);
    expect(f.overall).toBe('better');
  });
  it('latest body composition', () => {
    expect(bodyComposition(rows).fat?.value).toBe(15);
  });
  it('night signs land on the morning (or the evening before)', () => {
    const [r] = withNightSigns([day(T, 60, 50)], rows);
    expect([r.resp_rate, r.wrist_temp, r.spo2]).toEqual([14.1, 34.6, null]);
  });
});

describe('score while resting HR has no comparable mornings', () => {
  it('low HRV alone does not push the score to the floor', () => {
    const days = [...history(20, () => ({ rhr_samples: 16 })).map((x, i) => ({ ...x, hrv_ms: [70, 78, 90, 85, 66][i % 5] })), day(T, 47, 41, { rhr_samples: 127 })];
    const v = verdictFor(days, T, ctx, RR);
    expect(v.parts.hrv).toBeLessThan(-1);
    expect(v.score!).toBeGreaterThanOrEqual(10);
  });
});

describe('formulas using the new Health data (0.49.0)', () => {
  it('HRV from few readings counts less', async () => {
    const { hrvConfidence } = await import('./recovery');
    expect(hrvConfidence(1)).toBeCloseTo(1 / 3);
    expect(hrvConfidence(2)).toBeCloseTo(2 / 3);
    expect(hrvConfidence(6)).toBe(1);
    expect(hrvConfidence(null)).toBe(1);
  });
  it('unlogged Watch minutes', async () => {
    const { unloggedMinutes } = await import('./effort');
    expect(unloggedMinutes(null, [], 0)).toBe(0);
    expect(unloggedMinutes(90, [{ started_at: '2026-12-16T10:00:00Z', ended_at: '2026-12-16T11:00:00Z' }], 10)).toBe(20);
    expect(unloggedMinutes(30, [{ started_at: '2026-12-16T10:00:00Z', ended_at: '2026-12-16T11:00:00Z' }], 0)).toBe(0);
  });
  it('Watch energy needs 3 days with both numbers', async () => {
    const { watchEnergy } = await import('./fitness');
    const rows = ['2026-12-10', '2026-12-11', '2026-12-12'].flatMap((d) => [{ date: d, metric: 'active_kcal', value: 600 }, { date: d, metric: 'resting_kcal', value: 1900 }]);
    expect(watchEnergy(rows.slice(0, 4), '2026-12-01', '2026-12-15')).toBeNull();
    expect(watchEnergy(rows, '2026-12-01', '2026-12-15')).toEqual({ active: 600, total: 2500, days: 3 });
  });
});
