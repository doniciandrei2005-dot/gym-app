import { describe, expect, it } from 'vitest';
import { parseTyped } from './Train';

describe('typed weight and reps', () => {
  it('reads a decimal comma or point', () => {
    expect(parseTyped('62,5', false)).toBe(62.5);
    expect(parseTyped(' 41.25 ', false)).toBe(41.25);
  });
  it('rounds reps to whole numbers', () => {
    expect(parseTyped('8.4', true)).toBe(8);
  });
  it('rejects empty, negative or silly input', () => {
    expect(parseTyped('', false)).toBeNull();
    expect(parseTyped('-5', false)).toBeNull();
    expect(parseTyped('abc', false)).toBeNull();
    expect(parseTyped('5000', false)).toBeNull();
  });
});
