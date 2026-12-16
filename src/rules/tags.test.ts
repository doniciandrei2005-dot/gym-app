import { describe, it, expect } from 'vitest';
import { tagEffects } from './tags';

describe('day tags', () => {
  it('compares tagged mornings with the rest', () => {
    const days = [
      ...[1, 2, 3].map(() => ({ tags: ['Late caffeine'], score: 40, sleep_h: 6.5 })),
      ...[1, 2, 3, 4].map(() => ({ tags: [], score: 60, sleep_h: 7.5 })),
      { tags: ['Sauna'], score: 70, sleep_h: 8 },
    ];
    const e = tagEffects(days);
    expect(e).toHaveLength(1);
    expect(e[0]).toEqual({ tag: 'Late caffeine', n: 3, scoreDiff: Math.round(40 - (60 * 4 + 70) / 5), sleepDiffMin: Math.round((6.5 - (7.5 * 4 + 8) / 5) * 60) });
  });
});
