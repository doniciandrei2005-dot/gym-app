import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import { nextWatts, clash, suggest4x4, sprintReps, sprintDue, vo2Trend, hrCheck } from './cardio';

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

describe('clash and suggestion', () => {
  const sessions = [{ date: '2026-12-15', day_type: 'legs' }];
  it('flags a 4x4 the day before legs or on legs day', () => {
    expect(clash({ date: '2026-12-14', kind: '4x4' }, sessions, fb)).toBe('Day before legs');
    expect(clash({ date: '2026-12-15', kind: '4x4' }, sessions, fb)).toBe('Same day as legs');
    expect(clash({ date: '2026-12-13', kind: '4x4' }, sessions, fb)).toBeNull();
    expect(clash({ date: '2026-12-14', kind: 'easy' }, sessions, fb)).toBeNull();
  });
  const base = { today: '2026-12-16', verdict: 'train', liftedToday: false, nextDay: 'push', cardio: [], fb };
  it('suggests on a free day', () => expect(suggest4x4(base).show).toBe(true));
  it('never on rest or reduce', () => {
    expect(suggest4x4({ ...base, verdict: 'rest' }).show).toBe(false);
    expect(suggest4x4({ ...base, verdict: 'reduce' }).show).toBe(false);
  });
  it('not before legs, not after lifting, once a week', () => {
    expect(suggest4x4({ ...base, nextDay: 'legs' }).show).toBe(false);
    expect(suggest4x4({ ...base, liftedToday: true }).show).toBe(false);
    expect(suggest4x4({ ...base, cardio: [{ date: '2026-12-14', kind: '4x4', hard_watts: 190, intervals: [] }] }).show).toBe(false);
    expect(suggest4x4({ ...base, cardio: [{ date: '2026-12-13', kind: '4x4', hard_watts: 190, intervals: [] }] }).show).toBe(true);
  });
});

describe('sprint finisher', () => {
  const sp = { ...DEFAULTS.cardio.sprint, enabled: true };
  it('adds a rep for each earlier week with sprints, up to 6', () => {
    expect(sprintReps([], '2026-12-16', sp)).toBe(4);
    expect(sprintReps([{ date: '2026-12-09', kind: 'sprint' }, { date: '2026-12-10', kind: 'sprint' }], '2026-12-16', sp)).toBe(5);
    expect(sprintReps([{ date: '2026-12-14', kind: 'sprint' }], '2026-12-16', sp)).toBe(4);
    const many = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].map((date) => ({ date, kind: 'sprint' }));
    expect(sprintReps(many, '2026-12-16', sp)).toBe(6);
  });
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
