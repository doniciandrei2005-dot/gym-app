import { describe, expect, it } from 'vitest';
import { content, unchanged } from './keep';

const now = new Date(2026, 11, 28, 12, 0).getTime();
const raw = content({ loadedAt: 0, sets: [1, 2] });
describe('unchanged', () => {
  it('skips a fresh load with the same content', () => {
    expect(unchanged(raw, now - 60_000, { loadedAt: now, sets: [1, 2] }, now)).toBe(true);
  });
  it('sees the same content in another order, with empty parts left out', () => {
    expect(content({ a: 1, b: [2], c: undefined, loadedAt: 5 })).toBe(content({ loadedAt: 7, b: [2], a: 1 }));
  });
  it('takes new content', () => {
    expect(unchanged(raw, now - 60_000, { loadedAt: now, sets: [1, 2, 3] }, now)).toBe(false);
  });
  it('takes equal content after 10 minutes, as muscle recovery and the day move on', () => {
    expect(unchanged(raw, now - 11 * 60_000, { loadedAt: now, sets: [1, 2] }, now)).toBe(false);
  });
  it('takes equal content on a new day', () => {
    const midnight = new Date(2026, 11, 29, 0, 2).getTime();
    expect(unchanged(raw, midnight - 5 * 60_000, { loadedAt: midnight, sets: [1, 2] }, midnight)).toBe(false);
  });
});
