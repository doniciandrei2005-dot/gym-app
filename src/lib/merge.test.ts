import { describe, it, expect } from 'vitest';
import { deepMerge } from './merge';
import { DEFAULTS } from '../config/defaults';

describe('deepMerge', () => {
  it('keeps defaults for missing keys and overrides nested ones', () => {
    const s = deepMerge(DEFAULTS, { recovery: { reduceHrvBelow: 72 }, training: { restSeconds: 90 } });
    expect(s.recovery.reduceHrvBelow).toBe(72);
    expect(s.recovery.weights.hrv).toBe(0.55);
    expect(s.training.restSeconds).toBe(90);
    expect(s.training.repRange).toEqual({ min: 5, max: 10 });
  });
  it('replaces arrays instead of merging them', () => {
    const s = deepMerge(DEFAULTS, { training: { rotation: ['pull'] } });
    expect(s.training.rotation).toEqual(['pull']);
  });
  it('does not mutate the defaults', () => {
    deepMerge(DEFAULTS, { lifestyle: { partyDaysPerMonth: 9 } });
    expect(DEFAULTS.lifestyle.partyDaysPerMonth).toBe(3);
  });
});
