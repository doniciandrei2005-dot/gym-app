import { describe, it, expect } from 'vitest';
import { lineSummary, barSummary } from './charts';

const f = (v: number) => v.toFixed(1);
describe('chart one-liners', () => {
  it('line: change over about 4 weeks', () => {
    expect(lineSummary([{ date: '2026-11-01', y: 100 }, { date: '2026-11-16', y: 102 }, { date: '2026-12-14', y: 104 }], 'kg', f)).toBe('+2.0 kg in 4 weeks · now 104.0 kg');
  });
  it('line: short history uses the first point', () => {
    expect(lineSummary([{ date: '2026-12-01', y: 86 }, { date: '2026-12-08', y: 85.5 }], 'kg', f)).toBe('−0.5 kg in 7 days · now 85.5 kg');
    expect(lineSummary([{ date: '2026-12-01', y: 86 }], 'kg', f)).toBeNull();
  });
  it('bars: last 7 average vs the 7 before', () => {
    const bars = [...Array(14)].map((_, i) => ({ y: i < 7 ? 7 : 8 }));
    expect(barSummary(bars, 'h', f)).toBe('Average of the last 7: 8.0 h (+1.0 vs the 7 before)');
    expect(barSummary([{ y: 1 }, { y: null }, { y: 3 }, { y: 2 }], '', f)).toBe('Average of the last 3: 2.0');
  });
});
