// Second bug review (16 Dec): regressions for the fixes in 0.46.1.
import { describe, it, expect } from 'vitest';
import { caffeineCutoff, lateCaffeine } from './intake';
import { rampBack } from './plan5';
import { parseSpoken } from './voice';
import { cycledTargetOn } from './food5';
import type { Target } from './nutrition';

const at = (date: string, h: number, m = 0) => new Date(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).toISOString();

describe('caffeine cutoff with a bedtime after midnight', () => {
  it('00:15 bed means a 16:15 cutoff, not every coffee being late', () => {
    expect(caffeineCutoff(15, 8)).toBe(16 * 60 + 15);
    const morning = [{ id: '1', kind: 'caffeine' as const, taken_at: at('2026-12-15', 8), date: '2026-12-15', amount: 80 }];
    expect(lateCaffeine(morning, '2026-12-15', 15, 8)).toBe(false);
    expect(lateCaffeine([{ ...morning[0], taken_at: at('2026-12-15', 17) }], '2026-12-15', 15, 8)).toBe(true);
  });
  it('a normal 23:00 bedtime is unchanged', () => expect(caffeineCutoff(23 * 60, 8)).toBe(15 * 60));
});

describe('ease back in after a break', () => {
  it('second session after a break gets 85%', () => {
    expect(rampBack(['2026-11-01', '2026-11-20'], [], '2026-11-22', 7)!.frac).toBe(0.85);
  });
  it('not again after a new break (that first session is shortened by the recovery rules)', () => {
    expect(rampBack(['2026-11-01', '2026-11-20'], [], '2026-12-10', 7)).toBeNull();
  });
});

describe('voice logging', () => {
  it('reads "8 reps at 100" as 100 kg for 8', () => expect(parseSpoken('8 reps at 100')).toEqual({ weight: 100, reps: 8 }));
  it('still reads "100 for 8 reps" and "100 for 8"', () => {
    expect(parseSpoken('100 for 8 reps')).toEqual({ weight: 100, reps: 8 });
    expect(parseSpoken('100 for 8')).toEqual({ weight: 100, reps: 8 });
  });
});

describe('calorie cycling when judging past days', () => {
  const tg: Target = { id: 't', start_date: '2026-11-01', kcal: 2400, kcal_low: 2300, kcal_high: 2500, protein: 160, protein_floor: 140, net_carbs: 250, fat: 70, fat_low: null, fat_high: null, reason: null } as Target;
  const sessions = ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-08', '2026-12-10', '2026-12-12', '2026-12-15'];
  it('a training day gets the higher target, a rest day the lower one', () => {
    expect(cycledTargetOn('2026-12-15', [tg], { on: true, plus: 200 }, sessions)!.kcal_high).toBe(2700);
    expect(cycledTargetOn('2026-12-14', [tg], { on: true, plus: 200 }, sessions)!.kcal).toBeLessThan(2400);
  });
  it('without cycling it is the plain target', () => expect(cycledTargetOn('2026-12-15', [tg], { on: false, plus: 200 }, sessions)!.kcal).toBe(2400));
});

import { targetFor } from './nutrition';
describe('two targets starting the same day', () => {
  it('the newer one (later in the list) is in force', () => {
    const a = { id: 'a', start_date: '2026-12-16', kcal: 2400 } as Target, b = { id: 'b', start_date: '2026-12-16', kcal: 2550 } as Target;
    expect(targetFor('2026-12-16', [a, b])!.id).toBe('b');
    expect(targetFor('2026-12-20', [{ ...a, start_date: '2026-12-01' }, b])!.id).toBe('b');
  });
});
