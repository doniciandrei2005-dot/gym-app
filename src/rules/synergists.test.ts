import { describe, it, expect } from 'vitest';
import { muscleShares, defaultSecondary, shareOf, SYNERGISTS, MAX_SHARE } from './synergists';
import { MOVEMENTS } from '../data/library';
import { DEFAULTS } from '../config/defaults';

describe('synergists', () => {
  it('every movement has a table with known muscles, helpers at most 0.6', () => {
    const known = new Set(Object.keys(DEFAULTS.muscles));
    for (const mv of Object.keys(MOVEMENTS)) {
      const t = SYNERGISTS[mv];
      expect(t, mv).toBeTruthy();
      for (const [m, w] of Object.entries(t)) {
        expect(known.has(m), `${mv}: ${m}`).toBe(true);
        if (w < 1) expect(w).toBeLessThanOrEqual(MAX_SHARE);
      }
    }
  });
  it('no list set: the movement guessed from the name gives the helpers', () => {
    expect(muscleShares({ name: 'Machine Chest Press', muscle: 'chest', secondary_muscles: [] }))
      .toEqual([['chest', 1], ['front_delts', 0.5], ['triceps', 0.4]]);
    expect(muscleShares({ name: 'Dumbbell Hammer Curl', muscle: 'biceps', secondary_muscles: [] })).toEqual([['biceps', 1], ['forearms', 0.45]]);
    expect(muscleShares({ name: 'Machine Lying Leg Curl', muscle: 'hamstrings', secondary_muscles: [] })).toEqual([['hamstrings', 1], ['calves', 0.1]]);
    expect(muscleShares({ name: 'Mystery', muscle: 'abs', secondary_muscles: [] })).toEqual([['abs', 1]]);
  });
  it('another main muscle: the usual main one counts as a helper, capped', () => {
    // One-arm dumbbell row trains lats first; upper back still works hard.
    expect(muscleShares({ name: 'x', movement: 'horizontal_row', muscle: 'lats', secondary_muscles: [] })[1]).toEqual(['upper_back', 0.6]);
    expect(defaultSecondary({ name: 'x', movement: 'hinge', muscle: 'lower_back', secondary_muscles: [] })[0]).toBe('hamstrings');
  });
  it('your own list wins; a helper the movement does not list counts 0.3', () => {
    expect(muscleShares({ name: 'Machine Chest Press', muscle: 'chest', secondary_muscles: ['triceps', 'abs'] }))
      .toEqual([['chest', 1], ['triceps', 0.4], ['abs', 0.3]]);
    expect(shareOf({ name: 'Leg Press', muscle: 'quads' }, 'glutes')).toBe(0.5);
  });
});
