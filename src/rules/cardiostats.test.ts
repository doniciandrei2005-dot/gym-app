import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import { addDays } from '../lib/dates';
import { afterHardRides, cardioRecords, cardioTotals, dropOf, last4, minutesAbove } from './cardiostats';

const fb = DEFAULTS.cardio.fourByFour;
const ride = (date: string, w: number, arm = false, drop?: number) => ({ date, kind: '4x4', modality: 'bike', minutes: 45, kcal_active: 400, hard_watts: w,
  intervals: [1, 2, 3, 4].map((n) => ({ n, watts: w, peak_hr: 170, arm_help: arm, ...(drop !== undefined ? { drop: n === 4 ? null : drop + n } : {}) })) });

describe('cardio numbers', () => {
  it('minutes above a heart rate', () => {
    const hr = [160, 170, 180, 185, 170, 150].map((v, i) => ({ t: i * 60000, v }));
    expect(minutesAbove(hr, 178)).toBe(2);
    expect(minutesAbove(hr, 168)).toBe(4);
    expect(minutesAbove(hr.slice(0, 3), 168)).toBeNull();
  });
  it('recovery drop per ride and over 4 rides', () => {
    expect(dropOf(ride('', 190, false, 20))).toBe(22);
    expect(dropOf(ride('', 190))).toBeNull();
    expect(last4([10, 20, 30, 40, 50].map((y, i) => ({ date: String(i), y }))).map((p) => p.y)).toEqual([10, 15, 20, 25, 35]);
  });
  it('records count clean rides only', () => {
    const xs = [ride('2026-12-01', 190), ride('2026-12-08', 200, true), { ...ride('2026-12-10', 0), kind: 'easy', modality: 'walk', minutes: 90, hard_watts: null }];
    const r = cardioRecords(xs, fb, () => 80);
    expect(r.map((x) => [x.label, x.value])).toEqual([['Best clean 4x4', '190 W'], ['Best for your weight', '2.38 W/kg'], ['Longest ride', '45 min'], ['Longest walk', '90 min']]);
    expect(cardioRecords([], fb, () => 80)).toEqual([]);
    expect(cardioTotals([...xs, { ...ride('2026-12-10', 100), kind: 'check' }], '2026-12-05')).toEqual({ sessions: 2, hours: 2.3, kcal: 800 });
  });
  it('lifting after hard rides', () => {
    const hard = [...Array(8).keys()].map((i) => addDays('2026-10-01', i * 7));
    const form = (d: number) => hard.flatMap((h, i) => [{ date: addDays(h, 1), pct: d + (i % 2) }, { date: addDays(h, 4), pct: i % 2 }]);
    expect(afterHardRides(form(-3), hard)).toMatchObject({ diff: -3, clear: true, n: 8 });
    expect(afterHardRides(form(-0.2), hard)).toMatchObject({ clear: false });
    expect(afterHardRides(form(-3), hard.slice(0, 2))).toMatchObject({ need: 6, rides: 2 });
  });
});
