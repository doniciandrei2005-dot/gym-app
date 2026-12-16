import { describe, expect, it } from 'vitest';
import { buildNight, stageOf, bedtimeShift } from './sleep';

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, h < 18 ? 15 : 14, h, m)).toISOString();

describe('sleep stages', () => {
  it('names stages, ignoring in bed', () => {
    expect(['Core', 'Deep', 'REM', 'Awake', 'In Bed', 'Asleep'].map(stageOf)).toEqual(['core', 'deep', 'rem', 'awake', null, 'asleep']);
  });
  it('builds the night, counting overlaps once and the more detailed stage first', () => {
    const n = buildNight([
      { start: at(23), end: at(1), category: 'Core' },
      { start: at(1), end: at(2), category: 'Deep' },
      { start: at(2), end: at(2, 10), category: 'Awake' },
      { start: at(2, 10), end: at(4), category: 'REM' },
      { start: at(23, 30), end: at(3), category: 'Asleep' }, // a second writer over the same time
      { start: at(22), end: at(5), category: 'In Bed' },
    ])!;
    expect(n.minutes).toEqual({ core: 120, deep: 60, awake: 10, rem: 110, asleep: 0 });
    expect(n.asleepMin).toBe(290);
    expect(n.staged).toBe(true);
    expect(n.segments.map((s) => s.stage)).toEqual(['core', 'deep', 'awake', 'rem']);
  });
  it('counts a gap between samples as awake, and needs some sleep', () => {
    const n = buildNight([{ start: at(23), end: at(1), category: 'Asleep' }, { start: at(1, 30), end: at(6), category: 'Asleep' }])!;
    expect(n.minutes.awake).toBe(30);
    expect(n.staged).toBe(false);
    expect(buildNight([{ start: at(23), end: at(1), category: 'Awake' }])).toBeNull();
  });
  it('bedtime shift against the median of earlier nights', () => {
    expect(bedtimeShift(330, [300, 310, 300, 290, 305])).toBe(30);
    expect(bedtimeShift(330, [300])).toBeNull();
  });
});

import { bedtimeTarget } from './sleep';
describe('bedtime target', () => {
  it('works back from the usual wake time', () => {
    expect(bedtimeTarget([450, 455, 440, 460, 450], 8)).toEqual({ bed: 1395, wake: 450 }) // 07:30 wake - 8 h - 15 min = 23:15;
  });
  it('needs 5 nights', () => {
    expect(bedtimeTarget([450, 455], 8)).toBeNull();
  });
});
