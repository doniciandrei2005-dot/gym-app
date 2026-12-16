import { describe, it, expect } from 'vitest';
import { muscleFreshness, hoursNeeded, recovered, personalScale, type Outing } from './freshness';

const H = 3600000;
const chest = { muscle: 'chest', secondary_muscles: ['triceps'] };
const legs = { muscle: 'hamstrings', secondary_muscles: [] };

describe('muscle freshness', () => {
  it('legs take longer than chest, more sets longer', () => {
    expect(hoursNeeded('chest', 4)).toBe(48);
    expect(hoursNeeded('hamstrings', 4)).toBe(72);
    expect(hoursNeeded('chest', 9)).toBeCloseTo(48 * 1.4);
  });
  it('curve: fast first, 95% at the needed time', () => {
    expect(recovered(48, 48)).toBeCloseTo(0.95, 2);
    expect(recovered(24, 48)).toBeGreaterThan(0.7);
  });
  it('reads sessions', () => {
    const now = 100 * H;
    const f = muscleFreshness([{ endedAt: now - 24 * H, sets: Array(4).fill({ exercise: chest }) }], now);
    const g = muscleFreshness([{ endedAt: now - 24 * H, sets: Array(4).fill({ exercise: legs }) }], now);
    expect(f.chest).toBe(78);
    expect(g.hamstrings).toBeLessThan(f.chest);
    const easy = muscleFreshness([{ endedAt: now - 24 * H, easy: true, sets: Array(8).fill({ exercise: chest }) }], now);
    const hard = muscleFreshness([{ endedAt: now - 24 * H, sets: Array(8).fill({ exercise: chest }) }], now);
    expect(easy.chest).toBeGreaterThan(hard.chest);
  });
  it('stacks sessions and ignores old ones', () => {
    const now = 300 * H;
    const one = muscleFreshness([{ endedAt: now - 24 * H, sets: [{ exercise: chest }] }], now).chest;
    const two = muscleFreshness([{ endedAt: now - 24 * H, sets: [{ exercise: chest }] }, { endedAt: now - 30 * H, sets: [{ exercise: chest }] }, { endedAt: now - 200 * H, sets: [{ exercise: chest }] }], now).chest;
    expect(two).toBeLessThan(one);
  });
  it('your own scale shortens the time', () => {
    const now = 100 * H;
    const base = muscleFreshness([{ endedAt: now - 24 * H, sets: Array(4).fill({ exercise: chest }) }], now);
    const fast = muscleFreshness([{ endedAt: now - 24 * H, sets: Array(4).fill({ exercise: chest }) }], now, { chest: 0.7 });
    expect(fast.chest).toBeGreaterThan(base.chest);
  });
});

describe('personal scale', () => {
  const run = (gapH: number, n: number, ok: boolean): Outing[] =>
    Array.from({ length: n + 1 }, (_, i) => ({ exerciseId: 'b', muscle: 'chest', at: i * gapH * H, e1rm: ok ? 100 + i : 100 - i * 5, counted: true, load: 4 }));
  it('holds at 24 h often: faster than the default', () => {
    const r = personalScale(run(24, 20, true));
    expect(r.chest.scale).toBeLessThan(1);
    expect(r.chest.pairs).toBe(20);
  });
  it('drops at 48 h: slower', () => {
    expect(personalScale(run(48, 20, false)).chest.scale).toBeGreaterThan(1);
  });
  it('needs enough comparisons', () => {
    expect(personalScale(run(40, 3, true)).chest).toBeUndefined();
  });
});
