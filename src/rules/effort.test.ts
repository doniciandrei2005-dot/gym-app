import { describe, it, expect } from 'vitest';
import { dayLoad, effortTarget, effortText } from './effort';

describe('effort', () => {
  it('counts sets and cardio', () => {
    expect(dayLoad(18, [])).toBe(6);
    expect(dayLoad(0, [{ kind: 'easy', minutes: 30 }])).toBe(3);
    expect(dayLoad(0, [{ kind: '4x4', minutes: 28 }])).toBe(5.6);
    expect(dayLoad(60, [])).toBe(10);
  });
  it('targets follow the morning', () => {
    expect(effortTarget('rest', 20)).toBe(2);
    expect(effortTarget('train', 50)).toBe(7);
    expect(effortTarget('train', 90)).toBe(9);
    expect(effortTarget('train', 10)).toBe(5);
    expect(effortTarget('unknown', null)).toBeNull();
  });
  it('says where you are', () => {
    expect(effortText(7, 7)).toMatch(/reached/);
    expect(effortText(3, 7)).toMatch(/4 more/);
  });
});
