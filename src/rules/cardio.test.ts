import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import { addDays } from '../lib/dates';
import { nextWatts, withBand, isMaxTest, MAX_NOTE, nextShortWatts, clash, sprintReps, sprintDue, vo2Trend, hrCheck, stepsSummary } from './cardio';
import { countsAs } from './cardioplan';

const fb = { ...DEFAULTS.cardio.fourByFour, startWatts: 190, hrBand: { min: 165, max: 180 } };
const iv = (n: number, arm = false, hr: number | null = 170) => ({ n, watts: 190, peak_hr: hr, arm_help: arm });

describe('4x4 watts', () => {
  it('starts at the start watts', () => expect(nextWatts([], fb).watts).toBe(190));
  it('adds 5 W after a clean 4x4', () => {
    expect(nextWatts([{ date: '2026-12-06', kind: '4x4', hard_watts: 190, intervals: [iv(1), iv(2), iv(3), iv(4)] }], fb).watts).toBe(195);
  });
  it('holds after arm help', () => {
    const r = nextWatts([{ date: '2026-12-06', kind: '4x4', hard_watts: 190, intervals: [iv(1), iv(2), iv(3, true), iv(4, true)] }], fb);
    expect(r.watts).toBe(190);
    expect(r.reason).toContain('intervals 3 and 4');
  });
  it('holds after a short 4x4', () => {
    expect(nextWatts([{ date: '2026-12-06', kind: '4x4', hard_watts: 190, intervals: [iv(1), iv(2), iv(3)] }], fb).reason).toContain('3 of 4');
  });
  it('checks the last peak HR against the band', () => {
    expect(hrCheck({ date: '', kind: '4x4', hard_watts: 1, intervals: [iv(1), iv(2, false, 185)] }, fb)).toBe('high');
    expect(hrCheck({ date: '', kind: '4x4', hard_watts: 1, intervals: [iv(1, false, 150)] }, fb)).toBe('low');
  });
});

describe('clash', () => {
  const sessions = [{ date: '2026-12-15', day_type: 'legs' }];
  it('flags a 4x4 the day before legs or on legs day', () => {
    expect(clash({ date: '2026-12-14', kind: '4x4' }, sessions, fb)).toBe('Day before legs');
    expect(clash({ date: '2026-12-15', kind: '4x4' }, sessions, fb)).toBe('Same day as legs');
    expect(clash({ date: '2026-12-13', kind: '4x4' }, sessions, fb)).toBeNull();
    expect(clash({ date: '2026-12-14', kind: 'easy' }, sessions, fb)).toBeNull();
  });
});

describe('sprint finisher', () => {
  const sp = { ...DEFAULTS.cardio.sprint, enabled: true };
  it('stays at the start number', () => expect(sprintReps(sp)).toBe(4));
  it('only after push or pull, not on rest, once a day', () => {
    const x = { dayType: 'push', verdict: 'train', today: '2026-12-16', cardio: [], sp };
    expect(sprintDue(x)).toBe(true);
    expect(sprintDue({ ...x, dayType: 'legs' })).toBe(false);
    expect(sprintDue({ ...x, verdict: 'rest' })).toBe(false);
    expect(sprintDue({ ...x, cardio: [{ date: '2026-12-16', kind: 'sprint' }] })).toBe(false);
    expect(sprintDue({ ...x, sp: { ...sp, enabled: false } })).toBe(false);
  });
});

describe('VO2max trend', () => {
  it('compares with about 90 days back', () => {
    const t = vo2Trend([{ date: '2026-08-01', value: 44 }, { date: '2026-09-10', value: 45 }, { date: '2026-12-10', value: 46.5 }]);
    expect(t.latest?.value).toBe(46.5);
    expect(t.change).toBe(1.5);
    expect(t.since).toBe('2026-09-10');
  });
  it('is empty with no readings', () => expect(vo2Trend([]).latest).toBeNull());
});

describe('steps', () => {
  const rows = [...Array(28).keys()].map((i) => ({ date: addDays('2026-12-14', -(i + 1)), steps: i < 7 ? 6000 : 9000 }));
  it('averages full days and compares weeks', () => {
    const x = stepsSummary([...rows, { date: '2026-12-14', steps: 2100 }], '2026-12-14', null);
    expect(x.today).toBe(2100);
    expect(x.avg7).toBe(6000);
    expect(x.prev7).toBe(9000);
    expect(x.avg28).toBe(8250);
    expect(x.goal).toBe(8250);
    expect(x.daysAtGoal7).toBe(0);
  });
  it('uses the goal when set and skips missing days', () => {
    const x = stepsSummary(rows.filter((r) => r.date !== '2026-12-13'), '2026-12-14', 5000);
    expect(x.avg7).toBe(6000);
    expect(x.daysAtGoal7).toBe(6);
  });
});

describe('smarter watts', () => {
  const ride = (watts: number, hr: number, arm = false, date = '2026-12-24') => ({ date, kind: '4x4', hard_watts: watts, intervals: [1, 2, 3, 4].map((n) => iv(n, arm, hr)) });
  it('double step under the band, one inside, none over', () => {
    expect(nextWatts([ride(195, 160)], fb).watts).toBe(205);
    expect(nextWatts([ride(195, 171)], fb).watts).toBe(200);
    expect(nextWatts([ride(195, 184)], fb).watts).toBe(195);
  });
  it('averages the last two clean rides', () => {
    // 184 alone is over 180; with 170 a week before it averages 177.
    expect(nextWatts([ride(190, 170, false, '2026-12-17'), ride(195, 184)], fb).watts).toBe(200);
    expect(nextWatts([ride(190, 170, true, '2026-12-17'), ride(195, 184)], fb).watts).toBe(195); // arm help: left out
    expect(nextWatts([ride(190, 170, false, '2026-10-17'), ride(195, 184)], fb).watts).toBe(195); // too long ago
  });
  it('band follows your max unless you typed your own', () => {
    expect(withBand(fb, 198, false).hrBand).toEqual({ min: 168, max: 188 });
    expect(withBand(fb, 200, true).hrBand).toEqual({ min: 180, max: 190 });
    expect(withBand({ ...fb, hrBandAuto: false }, 198, true).hrBand).toEqual({ min: 165, max: 180 });
    expect(withBand(fb, null, false).hrBand).toEqual({ min: 165, max: 180 });
  });
  it('a max test is hard but not a 4x4', () => {
    const t = { date: '2026-12-14', kind: 'other', note: MAX_NOTE, minutes: 35, hr_avg: 130 };
    expect(isMaxTest(t)).toBe(true);
    expect(countsAs(t, 198, 60)).toBe('hard');
    expect(clash(t, [{ date: '2026-12-15', day_type: 'legs' }], fb)).toBe('Day before legs');
  });
  it('steps back once after 3 weeks', () => {
    expect(nextWatts([ride(195, 171)], fb, '2027-01-13').watts).toBe(200);
    expect(nextWatts([ride(195, 171)], fb, '2027-01-14').watts).toBe(185);
  });
  it('30/15 starts over the 4x4 and has its own steps', () => {
    expect(nextShortWatts([ride(195, 171)], fb).watts).toBe(210);
    const s = { date: '2026-12-26', kind: 'short', hard_watts: 210, intervals: [1, 2, 3].map((n) => iv(n)) };
    expect(nextShortWatts([ride(195, 171), s], fb).watts).toBe(215);
    expect(nextShortWatts([{ ...s, intervals: [iv(1), iv(2, true), iv(3)] }], fb).watts).toBe(210);
  });
});
