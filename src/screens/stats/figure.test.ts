import { describe, expect, it } from 'vitest';
import { REGIONS } from './figureData';
import { depth, level } from './figure';

describe('muscle chart', () => {
  it('maps a change to a progress level', () => {
    expect(level(null)).toBe('none');
    expect(level(-0.02)).toBe('down');
    expect(level(0.005)).toBe('flat');
    expect(level(0.04)).toBe('up');
    expect(depth(0)).toBe(40);
    expect(depth(0.5)).toBe(100);
  });
  it('has one unique id per muscle and side', () => {
    const ids = REGIONS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of REGIONS) expect(r.id.startsWith(`${r.muscle}-${r.side}`)).toBe(true);
  });
});
