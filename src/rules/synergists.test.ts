import { describe, it, expect } from 'vitest';
import { muscleShares, defaultSecondary, shareOf, sessionMuscles, SYNERGISTS } from './synergists';
import { MOVEMENTS } from '../data/library';
import { DEFAULTS } from '../config/defaults';

describe('synergists', () => {
  it('every movement has a table with known muscles, shares 0 to 1', () => {
    const known = new Set(Object.keys(DEFAULTS.muscles));
    for (const mv of Object.keys(MOVEMENTS)) {
      const t = SYNERGISTS[mv];
      expect(t, mv).toBeTruthy();
      for (const [m, w] of Object.entries(t)) {
        expect(known.has(m), `${mv}: ${m}`).toBe(true);
        expect(w).toBeGreaterThanOrEqual(0); expect(w).toBeLessThanOrEqual(1);
      }
    }
  });
  it('no list set: the movement guessed from the name gives the helpers, from the studies', () => {
    expect(muscleShares({ name: 'Machine Chest Press', muscle: 'chest', secondary_muscles: [] }))
      .toEqual([['chest', 1], ['front_delts', 0.64], ['triceps', 0.57], ['side_delts', 0.17]]);
    expect(muscleShares({ name: 'Pull-Up', muscle: 'lats', secondary_muscles: [] })[1]).toEqual(['biceps', 1]);
    expect(muscleShares({ name: 'Machine Lying Leg Curl', muscle: 'hamstrings', secondary_muscles: [] })).toEqual([['hamstrings', 1]]);
    expect(muscleShares({ name: 'Mystery', muscle: 'abs', secondary_muscles: [] })).toEqual([['abs', 1]]);
  });
  it('a helper studied at zero growth is left out, even if you listed it', () => {
    expect(muscleShares({ name: 'Smith Machine Squat', muscle: 'quads', secondary_muscles: ['glutes', 'hamstrings'] }))
      .toEqual([['quads', 1], ['glutes', 0.92]]);
  });
  it('another main muscle: the usual main one counts as a helper', () => {
    expect(muscleShares({ name: 'x', movement: 'horizontal_row', muscle: 'lats', secondary_muscles: [] })[1]).toEqual(['upper_back', 1]);
    expect(defaultSecondary({ name: 'x', movement: 'hinge', muscle: 'lower_back', secondary_muscles: [] })[0]).toBe('hamstrings');
  });
  it('your own list wins; a helper the movement does not list counts half (fractional)', () => {
    expect(muscleShares({ name: 'Machine Chest Press', muscle: 'chest', secondary_muscles: ['triceps', 'abs'] }))
      .toEqual([['chest', 1], ['triceps', 0.57], ['abs', 0.5]]);
    expect(shareOf({ name: 'Leg Press', muscle: 'quads' }, 'glutes')).toBe(0.92);
  });
  it('session: direct sets and secondary sets per muscle', () => {
    const r = sessionMuscles([
      { ex: { name: 'Machine Chest Press', muscle: 'chest', secondary_muscles: [] }, sets: 3 },
      { ex: { name: 'Cable Single Arm Tricep Pushdown', muscle: 'triceps', secondary_muscles: [] }, sets: 3 },
    ]);
    expect(r.find((x) => x.muscle === 'triceps')).toEqual({ muscle: 'triceps', direct: 3, extra: 1.7, from: ['Machine Chest Press'] });
    expect(r.find((x) => x.muscle === 'front_delts')).toEqual({ muscle: 'front_delts', direct: 0, extra: 1.9, from: ['Machine Chest Press'] });
  });
});

describe('weekly sets show one decimal', () => {
  it('no float noise like 13.349999999999998', async () => {
    const { weeklySets } = await import('./stats');
    const ex = { id: 'p', name: 'Lat Pulldown (wide)', muscle: 'lats', secondary_muscles: [], day_type: 'pull', rep_min: 8, rep_max: 12, weight_step: 2.5, loading: 'stack' as const, active: true };
    const ch = { ...ex, id: 'c', name: 'Machine Chest Press', muscle: 'chest', day_type: 'push' };
    const sets = [...Array(7)].map(() => ({ session_id: 's', exercise_id: 'c' }));
    const rows = weeklySets('2026-12-14', [{ id: 's', date: '2026-12-15', day_type: 'push' }], sets, [ex, ch], []);
    for (const r of rows) expect(String(r.done)).toMatch(/^\d+(\.\d)?$/);
    expect(rows.find((r) => r.muscle === 'triceps')!.done).toBe(4);
  });
});
