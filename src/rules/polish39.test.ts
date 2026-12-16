import { describe, it, expect } from 'vitest';
import { exerciseRecords } from './stats';
import { setsLeft, finishAt } from './estimate';
import type { Exercise } from './types';

const ex = { id: 'x', name: 'Press', loading: 'stack', rep_min: 6, rep_max: 10 } as unknown as Exercise;
const set = (weight: number, reps: number, n = 1) => ({ weight, reps, bodyweight: null, set_number: n });

describe('exercise records', () => {
  it('finds best e1RM, heaviest and most reps', () => {
    const r = exerciseRecords(ex, [
      { id: 'a', date: '2026-11-01', counted: true, sets: [set(100, 8), set(100, 6, 2)] },
      { id: 'b', date: '2026-12-01', counted: true, sets: [set(110, 5), set(80, 14, 2)] },
    ], 10);
    expect(r.sessions).toBe(2); expect(r.sets).toBe(4); expect(r.first).toBe('2026-11-01');
    expect(r.heaviest).toMatchObject({ weight: 110, reps: 5 });
    expect(r.mostReps).toMatchObject({ weight: 80, reps: 14 });
    expect(r.best).toMatchObject({ weight: 100, reps: 8 });
  });
  it('is empty with no sessions', () => {
    expect(exerciseRecords(ex, [], 10).best).toBeNull();
  });
});

describe('session clock', () => {
  it('counts sets left, skipping exercises stopped for pain', () => {
    expect(setsLeft([{ plan: [1, 2, 3], logged: [1] }, { plan: [1, 2], logged: [], stoppedForPain: true }, { plan: [1, 2], logged: [] }])).toBe(4);
  });
  it('projects the finish time', () => {
    expect(finishAt(0, 4, 5)).toBe(20 * 60000);
  });
});

import { muscleFreshness } from './stats';
describe('muscle freshness', () => {
  const H = 3600000;
  const chest = { muscle: 'chest', secondary_muscles: ['triceps'] };
  it('scales with time and sets', () => {
    const now = 100 * H;
    const f = muscleFreshness([{ endedAt: now - 24 * H, sets: Array(4).fill({ exercise: chest }) }], now);
    expect(f.chest).toBe(50);          // 4 sets: 48 h needed, 24 h done
    expect(f.triceps).toBe(50);        // 2 sets counted: still 48 h
    const g = muscleFreshness([{ endedAt: now - 24 * H, sets: Array(10).fill({ exercise: chest }) }], now);
    expect(g.chest).toBe(29);          // 10 sets: 84 h needed
  });
  it('ignores old sessions and keeps the worst', () => {
    const now = 200 * H;
    const f = muscleFreshness([
      { endedAt: now - 150 * H, sets: [{ exercise: chest }] },
      { endedAt: now - 36 * H, sets: [{ exercise: chest }] },
      { endedAt: now - 12 * H, sets: [{ exercise: { muscle: 'chest', secondary_muscles: [] } }] },
    ], now);
    expect(f.chest).toBe(25); expect(f.triceps).toBe(75);
  });
});
