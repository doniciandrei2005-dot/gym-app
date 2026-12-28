import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import { ownHrMax, effortOf, zoneMinutes, findIntervals, readIntervals, wattsPerBeat, efficiencyTrend, checkVo2max, rideVo2max, checkWatts, checkDue, sessionPoints, weekScore, type Hr } from './cardiofit';
import { weekPlan, countsAs, timerSteps, totalSec, timerAt, intervalWindows, SHORT } from './cardioplan';
import type { OutlookDay } from './habits5';

const fb = { ...DEFAULTS.cardio.fourByFour, startWatts: 190, hrBand: { min: 165, max: 180 } };
const T0 = Date.parse('2026-12-24T07:00:00Z');

/** A made-up 4x4: one reading a minute, heart rate lagging behind the work. */
function fake4x4(warm: number, minutes = 46): Hr[] {
  let hr = 90;
  return [...Array(minutes).keys()].map((m) => {
    const x = m - warm, block = x >= 0 && x < 25 ? x % 7 : -1;
    const goal = x < 0 ? 115 : block >= 0 && block < 4 ? 172 : x < 25 ? 125 : 105;
    hr += (goal - hr) * 0.6;
    return { t: T0 + (m + 1) * 60000, v: Math.round(hr) };
  });
}

describe('own max and zones', () => {
  it('takes the higher of formula and 2nd highest peak, or the set one', () => {
    expect(ownHrMax([171, 181, 172], 21, null)).toBe(198);
    expect(ownHrMax([203, 201, 172], 21, null)).toBe(201);
    expect(ownHrMax([171], 21, 190)).toBe(190);
    expect(ownHrMax([], null, null)).toBeNull();
  });
  it('labels effort by heart-rate reserve', () => {
    expect(effortOf(95, 198, 52)).toBe('easy');
    expect(effortOf(123, 198, 52)).toBe('moderate');
    expect(effortOf(151, 198, 52)).toBe('hard');
  });
  it('adds up zone minutes to the ride length', () => {
    const z = zoneMinutes(fake4x4(10), 198, 52)!;
    expect(z.easy + z.moderate + z.hard).toBeCloseTo(46, 0);
    expect(z.hard).toBeGreaterThan(12);
  });
});

describe('intervals from the Watch', () => {
  it.each([5, 8, 10, 14])('finds them after a %i-minute warm-up', (warm) => {
    const w = findIntervals(fake4x4(warm), 4, 4, 3)!;
    expect(w).toHaveLength(4);
    expect(Math.abs(w[0].from - (T0 + warm * 60000))).toBeLessThanOrEqual(90000);
    const r = readIntervals(fake4x4(warm), w);
    r.forEach((x) => { expect(x.peak).toBeGreaterThan(165); expect(x.drop!).toBeGreaterThan(5); });
  });
  it('sees nothing in a steady ride', () => {
    expect(findIntervals([...Array(46).keys()].map((m) => ({ t: T0 + m * 60000, v: 128 + (m % 3) })), 4, 4, 3)).toBeNull();
  });
});

describe('getting fitter', () => {
  const ride = (date: string, w: number, p: number[]) => ({ date, kind: '4x4', hard_watts: w, intervals: p.map((x, i) => ({ n: i + 1, watts: w, peak_hr: x, arm_help: false })) });
  const a = ride('2026-12-05', 180, [150, 155, 160, 165]), b = ride('2026-12-22', 190, [152, 158, 162, 164]);
  it('watts per beat', () => {
    expect(wattsPerBeat([b, a], 57.5).map((x) => [x.wpb, x.climb])).toEqual([[1.8, 15], [1.872, 12]]);
    expect(efficiencyTrend(wattsPerBeat([a, b], 57.5))).toEqual({ need: 2 });
    const e = (wpb: number) => ({ date: '', wpb, climb: 0 });
    expect(efficiencyTrend([1.1, 1.1, 1.11, 1.12].map(e))).toMatchObject({ dir: 'flat' });
    expect(efficiencyTrend([1.1, 1.1, 1.16, 1.18].map(e))).toMatchObject({ dir: 'up' });
  });
  it('harder riding alone is not fitter', () => {
    // Same fitness: beats above resting (60) grow with the watts. Per whole heartbeat this read as +4%.
    const at = (date: string, w: number) => ride(date, w, Array(4).fill(Math.round(60 + (111 * w) / 195)));
    const xs = [at('2026-10-01', 195), at('2026-10-08', 195), at('2026-11-01', 220), at('2026-11-08', 220)];
    expect(efficiencyTrend(wattsPerBeat(xs, 60))).toMatchObject({ dir: 'flat' });
  });
  it('VO2max from a 4x4', () => {
    // 190 W at 80 kg: 32.6 ml/kg/min at 82% of the range.
    expect(rideVo2max(ride('', 190, [160, 165, 170, 173]), 80, 198, 60, 'male')).toBeCloseTo(39, 0);
    expect(rideVo2max(ride('', 190, [160, 165]), 80, 198, 60, 'male')).toBeNull();
    expect(rideVo2max(ride('', 190, [160, 165, 170, 173]), null, 198, 60, 'male')).toBeNull();
  });
  it('bike check', () => {
    // 165 W at 80 kg: 29.3 ml/kg/min; at 70% of the range that is about 40.4.
    expect(checkVo2max(165, 154, 80, 198, 52, 'male')).toBeCloseTo(40.4, 0);
    expect(checkVo2max(165, 110, 80, 198, 52, 'male')).toBeNull();
    expect(checkWatts([b], 80, 198, 52, 'male')).toBeGreaterThan(150);
    expect(checkWatts([b], 80, 198, 52, 'male')).toBeLessThan(175);
    expect(checkWatts([b, { date: '2026-12-26', kind: 'check', hard_watts: 140, intervals: [] }], 80, 198, 52, 'male')).toBe(140);
    expect(checkDue([{ date: '2026-12-01', kind: 'check' }], '2026-12-28')).toBe(false);
    expect(checkDue([{ date: '2026-12-01', kind: 'check' }], '2026-12-29')).toBe(true);
  });
  it('weekly score', () => {
    const walk = sessionPoints({ date: '', kind: 'easy', minutes: 45, hr_avg: 95 }, [], 198, 52, 'male');
    const hard = sessionPoints({ date: '', kind: '4x4', minutes: 45, hr_avg: 123 }, fake4x4(10), 198, 52, 'male');
    expect(hard).toBeGreaterThan(2 * walk);
    expect(sessionPoints({ date: '', kind: 'check', minutes: null, hr_avg: 150 }, [], 198, 52, 'male')).toBe(0);
    const rows = [{ date: '2026-12-22', points: 40 }, { date: '2026-12-15', points: 30 }, { date: '2026-12-12', points: 50 }];
    // On a Tuesday only the usual Monday and Tuesday count; Saturday's 50 waits for the whole week.
    expect(weekScore(rows, '2026-12-21', '2026-12-22')).toEqual({ now: 40, sameDays: 15, usual: 40, range: { lo: 30, hi: 50 } });
    expect(weekScore(rows, '2026-12-21', '2026-12-27').sameDays).toBe(40);
    expect(weekScore([rows[0]], '2026-12-21', '2026-12-22').usual).toBeNull();
  });
});

describe('week plan', () => {
  // Mon 21 Dec 2026 on. T = train day, R = rest.
  const day = (date: string, day: string | null): OutlookDay => ({ date, kind: day ? 'train' : 'rest', day, notes: [] });
  const week = (kinds: (string | null)[], from = 21) => kinds.map((k, i) => day(`2026-12-${String(from + i).padStart(2, '0')}`, k));
  const base = { today: '2026-12-21', monday: '2026-12-21', verdict: 'train', liftedToday: null, cardio: [], goal: 'hold' as const, fb, hrMax: 198, hrRest: 52 };
  it('puts the hard ride on a rest day that is not before legs', () => {
    const p = weekPlan({ ...base, days: week(['push', 'pull', null, 'legs', 'push', null, 'pull', 'legs']) });
    expect(p.days.find((d) => d.ride === 'hard')!.date).toBe('2026-12-26');
    expect(p.days).toHaveLength(2);
  });
  it('uses an upper-body day when there is no such rest day, never legs or the day before', () => {
    const p = weekPlan({ ...base, days: week(['push', 'pull', 'legs', 'push', 'pull', 'legs', 'push', 'pull']) });
    expect(p.today).toBe('hard');
    expect(p.text).toContain('after your push workout');
  });
  it('moves on a go-lighter morning', () => {
    const p = weekPlan({ ...base, verdict: 'reduce', days: week([null, 'push', 'pull', 'legs', null, 'push', 'pull', 'legs']) });
    expect(p.days.find((d) => d.ride === 'hard')!.date).toBe('2026-12-25');
  });
  it('one hard ride done: only an easy one is left', () => {
    const cardio = [{ date: '2026-12-24', kind: '4x4', minutes: 45, hr_avg: 123, modality: 'bike' }];
    const p = weekPlan({ ...base, today: '2026-12-24', cardio, days: week([null, 'pull', 'legs', null, 'push'], 24) });
    expect(p.today).toBeNull();
    expect(p.days.map((d) => d.ride)).toEqual(['easy']);
    expect(p.text).toContain('Today\'s cardio is done');
  });
  it('says so when no day is left', () => {
    const p = weekPlan({ ...base, today: '2026-12-27', days: week(['legs', 'push'], 27) });
    expect(p.days.some((d) => d.ride === 'hard')).toBe(false);
  });
  it('build: two hard rides at least two days apart', () => {
    const p = weekPlan({ ...base, goal: 'build', days: week(['push', null, 'push', 'pull', null, 'push', 'pull', 'legs']) });
    const h = p.days.filter((d) => d.ride === 'hard').map((d) => Date.parse(d.date));
    expect(h).toHaveLength(2);
    expect(h[1] - h[0]).toBeGreaterThanOrEqual(2 * 864e5);
  });
  it('everyday walks do not count, a brisk one or a run does', () => {
    expect(countsAs({ date: '', kind: 'easy', minutes: 68, hr_avg: 95, modality: 'walk' }, 198, 52)).toBeNull();
    expect(countsAs({ date: '', kind: 'easy', minutes: 40, hr_avg: 118, modality: 'walk' }, 198, 52)).toBe('easy');
    expect(countsAs({ date: '', kind: 'easy', minutes: 26, hr_avg: 141, modality: 'run' }, 198, 52)).toBe('hard');
    expect(countsAs({ date: '', kind: 'easy', minutes: 26, hr_avg: 97, modality: 'bike' }, 198, 52)).toBe('easy');
  });
});

describe('interval timer', () => {
  it('4x4 is 40 minutes and 30/15 has 39 hard blocks', () => {
    expect(totalSec(timerSteps('4x4', fb, 200, null)) / 60).toBe(40);
    const s = timerSteps('short', fb, 210, null);
    expect(s.filter((x) => x.kind === 'hard')).toHaveLength(SHORT.sets * SHORT.reps);
    expect(totalSec(s) / 60).toBeCloseTo(49.5, 1);
  });
  it('the bike check fits in the warm-up', () => {
    const s = timerSteps('4x4', fb, 200, 165);
    expect(s.slice(0, 3).map((x) => [x.kind, x.sec])).toEqual([['warm', 240], ['check', 360], ['easy', 120]]);
  });
  it('knows where you are', () => {
    const s = timerSteps('4x4', fb, 200, null);
    expect(timerAt(s, 0)).toEqual({ i: 0, left: 600, done: false });
    expect(timerAt(s, 601)).toEqual({ i: 1, left: 239, done: false });
    expect(timerAt(s, 99999).done).toBe(true);
  });
  it('gives the times of finished intervals only', () => {
    const s = timerSteps('4x4', fb, 200, null);
    const began: Record<number, number> = {}; let t = T0;
    s.forEach((x, i) => { began[i] = t; t += x.sec * 1000; });
    expect(intervalWindows(s, began, t, s.length)).toHaveLength(4);
    // Ended a minute into the third interval (step 5).
    expect(intervalWindows(s, began, began[5] + 60000, 5).map((x) => x.n)).toEqual([1, 2]);
    // Skipped the second one after 30 s.
    const skip = Object.fromEntries(Object.entries(began).map(([k, v]) => [k, Number(k) >= 4 ? v - 210000 : v]));
    expect(intervalWindows(s, skip, t, s.length).map((x) => x.n)).toEqual([1, 3, 4]);
  });
  it('30/15 windows are whole sets', () => {
    const s = timerSteps('short', fb, 210, null);
    const began: Record<number, number> = {}; let t = T0;
    s.forEach((x, i) => { began[i] = t; t += x.sec * 1000; });
    const w = intervalWindows(s, began, t, s.length);
    expect(w).toHaveLength(3);
    expect((w[0].to - w[0].from) / 60000).toBeCloseTo(9.5, 5);
  });
});
