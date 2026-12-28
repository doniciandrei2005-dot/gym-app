import { describe, expect, it } from 'vitest';
import { rideAlerts, timerSteps, totalSec } from './cardioplan';
import { DEFAULTS } from '../config/defaults';

const fb = DEFAULTS.cardio.fourByFour, T = Date.parse('2026-05-01T10:00:00Z');
describe('ride alerts for the lock screen', () => {
  it('one per change of effort in a 4x4, then the end', () => {
    const s = timerSteps('4x4', fb, 190, null), a = rideAlerts(s, T, T);
    expect(a).toHaveLength(s.length); // every step but the first, plus "Cardio done"
    expect(a[0]).toEqual({ at: new Date(T + s[0].sec * 1000).toISOString(), title: `Hard 1 of ${fb.intervals}`, body: `${fb.hardMin} min at 190 W` });
    expect(a[a.length - 1]).toMatchObject({ at: new Date(T + totalSec(s) * 1000).toISOString(), title: 'Cardio done' });
  });
  it('only the start and end of each set in a 30/15', () => {
    const a = rideAlerts(timerSteps('short', fb, 230, null), T, T);
    expect(a.map((x) => x.title)).toEqual(['Set 1 of 3', 'Easy between sets', 'Set 2 of 3', 'Easy between sets', 'Set 3 of 3', 'Cool down', 'Cardio done']);
    expect(a[0].body).toBe('13 × 30 s at 230 W');
  });
  it('leaves out what has already passed', () => {
    const s = timerSteps('4x4', fb, null, null);
    expect(rideAlerts(s, T, T + totalSec(s) * 1000 - 1000).map((x) => x.title)).toEqual(['Cardio done']);
    expect(rideAlerts(s, T, T + totalSec(s) * 1000)).toEqual([]);
  });
});
