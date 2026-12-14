import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import { addDays } from '../lib/dates';
import { nextWatts, clash, suggest4x4, sprintReps, sprintDue, vo2Trend, hrCheck, detectEfforts, stepsSummary } from './cardio';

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

describe('efforts from Health heart rate', () => {
  // A 4x4 sampled every 5 s: 4 min hard (HR climbs to the peak), 3 min easy at 125.
  function fourByFour(startMs: number, peaks: number[]) {
    const out: { t: string; v: number }[] = [];
    let ms = startMs;
    for (const p of peaks) {
      for (let s = 0; s < 240; s += 5) out.push({ t: new Date(ms + s * 1000).toISOString(), v: Math.round(130 + (p - 130) * (s / 235)) });
      ms += 240_000;
      for (let s = 0; s < 180; s += 5) out.push({ t: new Date(ms + s * 1000).toISOString(), v: 125 });
      ms += 180_000;
    }
    return out;
  }
  it('finds the intervals and their peaks', () => {
    const e = detectEfforts(fourByFour(Date.parse('2026-12-13T16:10:00Z'), [160, 163, 166, 172]), fb);
    expect(e).toHaveLength(1);
    expect(e[0].peaks).toEqual([160, 163, 166, 172]);
    expect(e[0].date).toBe('2026-12-13');
  });
  it('keeps two sessions on different days apart and ignores one short spike', () => {
    const a = fourByFour(Date.parse('2026-12-06T16:00:00Z'), [160, 165, 170, 171]);
    const b = fourByFour(Date.parse('2026-12-13T16:00:00Z'), [158, 162, 166, 170]);
    const spike = [{ t: '2026-12-10T12:00:00Z', v: 170 }];
    expect(detectEfforts([...b, ...spike, ...a], fb).map((x) => x.date)).toEqual(['2026-12-06', '2026-12-13']);
  });
  it('works with sparse readings, one per interval', () => {
    const t0 = Date.parse('2026-12-13T16:00:00Z');
    const e = detectEfforts([0, 1, 2, 3].map((i) => ({ t: new Date(t0 + i * 420_000).toISOString(), v: 165 + i })), fb);
    expect(e[0].peaks).toEqual([165, 166, 167, 168]);
  });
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
