import { describe, it, expect } from 'vitest';
import { shareData } from './sharecard';

describe('share card numbers', () => {
  it('sums sets, volume and new bests, and picks each top set', () => {
    const d = shareData({ title: 'Push', date: 'Wed 16 Dec', startedAt: '2026-12-16T17:00:00Z', finishedAt: '2026-12-16T18:25:00Z', xp: 120,
      items: [
        { name: 'Press', trend: '↑', logged: [{ weight: 100, reps: 8 }, { weight: 105, reps: 6, newBest: true }] },
        { name: 'Fly', logged: [{ weight: 20, reps: 12 }] },
        { name: 'Skipped', logged: [] },
      ] });
    expect(d.minutes).toBe(85); expect(d.sets).toBe(3); expect(d.volume).toBe(100 * 8 + 105 * 6 + 240); expect(d.bests).toBe(1);
    expect(d.exercises).toEqual([{ name: 'Press', best: '105 kg × 6', up: true }, { name: 'Fly', best: '20 kg × 12', up: false }]);
  });
});
