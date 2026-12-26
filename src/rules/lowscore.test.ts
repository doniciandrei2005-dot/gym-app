import { describe, expect, it } from 'vitest';
import { addDays } from '../lib/dates';
import { verdictFor, type RecoveryDay, type RecoveryRules } from './recovery';
import { DEFAULTS } from '../config/defaults';

const R = DEFAULTS.recovery as RecoveryRules;
const T = '2026-12-26';
const ctx = { trips: [], partyDates: [] };
const day = (date: string, hrv: number, rhr: number, o: Partial<RecoveryDay> = {}): RecoveryDay =>
  ({ date, sleep_h: 8, hrv_ms: hrv, resting_hr: rhr, alcohol: null, away: null, illness: null, soreness: null, rhr_samples: 130, resp_rate: 12, wrist_temp: 34.5, ...o });
// HRV swings a lot from night to night (54 to 97), sleeping heart rate hardly (41 to 45).
const before = [...Array(30).keys()].map((i) => day(addDays(T, -1 - i), [97, 66, 84, 54, 95][i % 5], [41, 43, 45, 42, 43][i % 5]));
const low = (today: RecoveryDay) => verdictFor([...before, today], T, ctx, R);

describe('the reason under a low score names what pulled it down', () => {
  it('26 Dec: resting HR 49 against 43, not HRV 71 against 76', () => {
    const v = low(day(T, 70.6, 49));
    expect(v.score!).toBeLessThan(R.restScoreBelow);
    expect(v.reasons[0]).toBe('Resting HR 49 is well above your normal 43: train, but go easy.');
  });
  it('HRV when HRV did it', () => {
    expect(low(day(T, 45, 43)).reasons[0]).toMatch(/^HRV 45 ms is well under your normal \d+: train, but go easy\.$/);
  });
  it('both when both count', () => {
    expect(low(day(T, 50, 46)).reasons[0]).toMatch(/^Resting HR 46 is well above your normal 43 and HRV 50 ms is well under your normal \d+: /);
  });
  it('points per part add up to the score', () => {
    const v = low(day(T, 70.6, 47, { resp_rate: 12.4 }));
    const sum = Object.values(v.points).reduce((a, b) => a + b, 0);
    expect(Math.round(R.scoreCentre! + sum)).toBe(v.score);
    expect(v.points.restingHr!).toBeLessThan(v.points.hrv!);
  });
  it('few HRV readings: HRV counts less, the rest does not count more', () => {
    const full = low(day(T, 70.6, 47, { hrv_samples: 3 })), two = low(day(T, 70.6, 47, { hrv_samples: 2 }));
    expect(two.points.restingHr).toBeCloseTo(full.points.restingHr!);
    expect(two.points.hrv!).toBeCloseTo((full.points.hrv! * 2) / 3);
  });
});
