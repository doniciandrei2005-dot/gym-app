import { describe, it, expect } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import { addDays } from '../lib/dates';
import { believable, withGoodMaintenance, targetCheck, checkSchedule, nextCheckFrom, adherence, type DayRow } from './target';
import type { Target, DayTotals } from './nutrition';
import type { FlaggedWeighIn } from './weight';

const C = { ...DEFAULTS.nutrition.targetCheck, startDate: '2026-12-23' };
const T: Target = { id: 't', start_date: '2026-10-28', kcal: 2724, kcal_low: 2574, kcal_high: 2874, protein: 180, protein_floor: 170, net_carbs: 320, fat: 80, fat_low: 70, fat_high: 85, reason: null };
const tot = (kcal: number, protein = 180, x: Partial<DayTotals> = {}): DayTotals => ({ kcal, protein, carbs: 0, fat: 0, fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: 0, basis: 'entries', status: 'logged', carbsAreTotal: false, ...x });
const w = (date: string, kg: number, flags: FlaggedWeighIn['flags'] = []): FlaggedWeighIn => ({ id: date, date, measured_at: date + 'T07:00:00Z', weight_kg: kg, not_fasted: false, source: 'x', flags, expected: null });
/** Weigh-ins every day for 14 days before `date`, changing by `perWeek` kg. */
const series = (date: string, perWeek: number, start = 80) => Array.from({ length: 14 }, (_, i) => w(addDays(date, -14 + i), start + (perWeek / 7) * i + (i % 2 ? 0.05 : -0.05)));
const days = (date: string, kcal: number): DayRow[] => Array.from({ length: 14 }, (_, i) => ({ date: addDays(date, -14 + i), t: tot(kcal) }));

describe('target check', () => {
  const D = '2026-12-23';
  it('waist rule: -150 when the waist rose 0.5 cm or more since the last tape', () => {
    const CW = { ...C, lowerIfWaistUpCm: 0.5 };
    const up = targetCheck(D, series(D, 0), days(D, 2700), T, [], CW, { now: 82.7, prev: 82.2, date: D });
    expect(up.action).toBe('lower');
    expect(up.reasons[0]).toContain('waist up');
    expect(targetCheck(D, series(D, 0), days(D, 2700), T, [], CW, { now: 82.6, prev: 82.2, date: D }).action).toBe('keep');
    expect(targetCheck(D, series(D, 0), days(D, 2700), T, [], C, { now: 83.2, prev: 82.2, date: D }).action).toBe('keep');
  });
  it('raises carbs when losing faster than 0.4 kg a week, and estimates maintenance', () => {
    const r = targetCheck(D, series(D, -0.6), days(D, 2700), T, [], C);
    expect(r.action).toBe('raise');
    expect(r.proposed).toMatchObject({ kcal: 2874, kcal_low: 2724, kcal_high: 3024, net_carbs: 358, fat: 80, protein: 180 });
    expect(r.maintenance).toBeGreaterThan(3250); // 2700 + ~0.6 * 1100
    expect(r.maintenance).toBeLessThan(3400);
  });
  it('raises for a lift stalled two weeks even when weight is steady', () => {
    const r = targetCheck(D, series(D, -0.1), days(D, 2700), T, ['Bench press'], C);
    expect(r.action).toBe('raise');
    expect(r.reasons[0]).toContain('Bench press');
  });
  it('lowers only when gaining with the interval above 0', () => {
    expect(targetCheck(D, series(D, 0.5), days(D, 2700), T, [], C).action).toBe('lower');
    expect(targetCheck(D, series(D, 0.5), days(D, 2700), T, [], C).proposed?.kcal).toBe(2574);
    expect(targetCheck(D, series(D, 0), days(D, 2700), T, [], C).action).toBe('keep');
  });
  it('skips with fewer than 4 clean weigh-ins in a week; flagged ones do not count', () => {
    const ws = series(D, -0.6).map((x, i) => (i < 7 && i > 2 ? { ...x, flags: ['post_trip' as const] } : x));
    const r = targetCheck(D, ws, days(D, 2700), T, [], C);
    expect(r.action).toBe('skip');
    expect(r.cleanPerWeek).toEqual([3, 7]);
  });
  it('maintenance uses fully logged days only', () => {
    const ds = days(D, 2700).map((d, i) => (i < 4 ? { ...d, t: tot(4000, 100, { status: 'estimated', basis: 'estimate' }) } : d));
    const r = targetCheck(D, series(D, 0), ds, T, [], C);
    expect(r.intake).toEqual({ kcal: 2700, days: 10 });
  });
  it('schedules a check every 14 days; a new target answers it', () => {
    expect(checkSchedule('2026-12-22', C, [T])).toEqual({ open: null, next: '2026-12-23' });
    expect(checkSchedule('2026-12-24', C, [T])).toEqual({ open: '2026-12-23', next: '2027-01-06' });
    expect(checkSchedule('2026-12-24', C, [T, { ...T, id: 'n', start_date: '2026-12-24' }])).toEqual({ open: null, next: '2027-01-06' });
    expect(nextCheckFrom('2026-10-28', '2026-12-14', 14)).toBe('2026-12-23');
  });
  it('adherence: band and floor, estimated days off, open days ignored', () => {
    const rows: DayRow[] = [
      { date: 'a', t: tot(2700) }, { date: 'b', t: tot(2700, 150) }, { date: 'c', t: tot(3000) },
      { date: 'd', t: tot(2700, 180, { status: 'estimated', basis: 'estimate' }) }, { date: 'e', t: tot(500, 20, { status: 'open' }) },
    ];
    expect(adherence(rows, () => T)).toEqual({ on: 1, n: 4, pct: 0.25 });
  });
});

describe('maintenance that cannot be real (24 Dec)', () => {
  it('a skipped check keeps the last good estimate', () => {
    const D = '2026-12-23';
    const few = series(D, 2.2).filter((_, i) => i > 10);
    const r = targetCheck(D, few, days(D, 2700), { ...T, maintenance: 2800 }, [], C);
    expect(r.action).toBe('skip');
    expect(r.maintenance).toBeNull();
  });
  it('knows what is possible', () => {
    expect(believable(335)).toBe(false);
    expect(believable(2800, 86)).toBe(true);
    expect(believable(1300, 86)).toBe(false);
  });
  it('replaces a saved impossible one with the last good one', () => {
    expect(withGoodMaintenance([{ maintenance: 335 }, { maintenance: 2790 }, { maintenance: null }, { maintenance: 335 }]).map((t) => t.maintenance)).toEqual([null, 2790, null, 2790]);
  });
});
