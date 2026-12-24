import { describe, it, expect } from 'vitest';
import { actionDone } from './scorecard';
import { DEFAULTS } from '../config/defaults';

const x = { monday: '2026-12-21', today: '2026-12-24', cardio: [], checkins: [], targets: [], s: DEFAULTS } as unknown as Parameters<typeof actionDone>[1];
describe('this week\'s own actions, once done (24 Dec)', () => {
  it('the hard ride', () => {
    const t = 'One 4x4 on the bike, not on legs day or the day before';
    expect(actionDone(t, x)).toBe(false);
    expect(actionDone(t, { ...x, cardio: [{ date: '2026-12-20', kind: '4x4' }] })).toBe(false);
    expect(actionDone(t, { ...x, cardio: [{ date: '2026-12-22', kind: '4x4' }] })).toBe(true);
  });
  it('the target check, and not a target changed by hand', () => {
    const T = (reason: string) => [{ start_date: '2026-12-24', reason }] as unknown as typeof x.targets;
    expect(actionDone('Target check on Wed 23 Dec', { ...x, targets: T('Check 23 Dec: skipped') })).toBe(true);
    expect(actionDone('Target check on Wed 23 Dec', { ...x, targets: T('Set by you') })).toBe(false);
  });
  it('protein and lifts wait for the end of the week', () => {
    expect(actionDone('Protein at or over 170 g on 5 days', x)).toBeNull();
  });
});
