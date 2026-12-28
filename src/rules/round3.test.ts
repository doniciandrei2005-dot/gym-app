import { describe, it, expect } from 'vitest';
import { sleepDebt, ridge, expectedStrength, ownScoreWeights, planForToday } from './model';
import { liftKcal, cardioKcal, cutTooFast, goalRate, foodPatterns, proteinAfterTraining, learnedKcalPerKg, maintenanceRange, setsByResponse } from './links3';
import { cardioSets } from './cardioload';

describe('sleep debt', () => {
  it('adds the hours under the goal', () => {
    const rec = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'].map((date, i) => ({ date, sleep_h: i === 6 ? 9 : 7 }));
    expect(sleepDebt(rec, '2026-12-16', 8)).toBe(5); // six nights 1 h short, one night pays back 1 h
    expect(sleepDebt(rec.slice(0, 2), '2026-12-16', 8)).toBeNull();
  });
});

describe('strength model', () => {
  it('finds a real link and predicts with it', () => {
    const rows = Array.from({ length: 60 }, (_, i) => { const sc = 30 + (i * 37) % 60; return { x: { score: sc, other: (i * 13) % 7 }, y: (sc - 60) * 0.1 }; });
    const fit = ridge(rows, ['score', 'other'], 0.05)!;
    expect(fit.coef.score.b).toBeGreaterThan(0.05);
    const e = expectedStrength(fit, { score: 30, other: 3 })!;
    expect(e.pct).toBeLessThan(-1);
    expect(e.reasons[0].key).toBe('score');
  });
  it('needs enough sessions', () => {
    expect(ridge([{ x: { a: 1 }, y: 1 }], ['a'])).toBeNull();
  });
  it('own score weights favour what predicts strength', () => {
    const rows = Array.from({ length: 40 }, (_, i) => { const h = ((i * 7) % 11) / 5 - 1, r = ((i * 5) % 13) / 6 - 1, sl = ((i * 3) % 9) / 4 - 1; return { hrv: h, restingHr: r, sleep: sl, form: 1 + 0.02 * h }; });
    const w = ownScoreWeights(rows)!;
    expect(w.weights.hrv).toBeGreaterThan(0.8);
  });
  it('plan follows recovery', () => {
    const items = [{ exerciseId: 'a', plan: [{ reps: 8 }, { reps: 8 }] }, { exerciseId: 'b', plan: [{ reps: 10 }] }];
    const r = planForToday(items, (id) => (id === 'a' ? 'quads' : 'chest'), { quads: 60 }, -5);
    expect(r.items[0].plan[0].reps).toBe(6);
    expect(r.items[1].plan[0].reps).toBe(9);
    expect(r.tired).toEqual(['quads']);
  });
});

describe('round 3 links', () => {
  it('burn', () => {
    expect(liftKcal(60, 85)).toBe(340);
    expect(cardioKcal(30, 150, 85, 30, 'male')).toBeGreaterThan(300);
    expect(cardioKcal(30, null, 85, 30, 'male')).toBeNull();
  });
  it('cut too fast', () => {
    const lifts = [{ before: 100, now: 95 }, { before: 80, now: 77 }, { before: 60, now: 58 }, { before: 50, now: 51 }];
    expect(cutTooFast(-0.8, 85, lifts)!.fire).toBe(true);
    expect(cutTooFast(-0.4, 85, lifts)!.fire).toBe(false);
  });
  it('goal rate', () => {
    const g = goalRate(85, 80, '2026-12-16', '2027-02-10', 7700)!;
    expect(g.weeks).toBe(8);
    expect(g.perWeek).toBeCloseTo(-0.63, 1);
    expect(g.kcalPerDay).toBeLessThan(-600);
  });
  it('food patterns', () => {
    const days = Array.from({ length: 20 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, kcal: 2500, carbs: 250, lateKcal: i % 3 === 0 ? 500 : 0, complete: true }));
    const score = new Map(days.map((d, i) => [`2026-11-${String(i + 2).padStart(2, '0')}`, d.lateKcal ? 40 : 60]));
    expect(foodPatterns(days, score, 2700)[0].points).toBe(-20);
  });
  it('protein after training', () => {
    expect(proteinAfterTraining(90, 2, 85, 0.4)).toEqual({ left: 90, meals: 2, each: 45, dose: 34 });
    expect(proteinAfterTraining(-5, 2, 85, 0.4)).toBeNull();
  });
  it('kcal per kg from tape', () => {
    const k = learnedKcalPerKg({ weight: 86, bf: 18 }, { weight: 84, bf: 16.5 }, 7700)!;
    expect(k.dFat).toBeLessThan(0);
    expect(k.value).toBeGreaterThanOrEqual(4000);
    expect(learnedKcalPerKg({ weight: 86, bf: 18 }, { weight: 85.5, bf: 17 }, 7700)).toBeNull();
  });
  it('maintenance range', () => {
    const r = maintenanceRange(2500, { perWeek: -0.3, low: -0.5, high: -0.1 }, 7700);
    expect(r.mid).toBe(2830); expect(r.low).toBeLessThan(r.mid); expect(r.high).toBeGreaterThan(r.mid);
  });
  it('sets by response', () => {
    const a = setsByResponse([
      { muscle: 'chest', setsPerWeek: 10, progressPct: 0, freshBefore: 95 },
      { muscle: 'quads', setsPerWeek: 12, progressPct: -1, freshBefore: 60 },
      { muscle: 'lats', setsPerWeek: 12, progressPct: 3, freshBefore: 95 },
    ]);
    expect(a.map((x) => [x.muscle, x.change])).toEqual([['chest', 1], ['quads', -1]]);
  });
  it('cardio loads legs', () => {
    const total = (kind: string, minutes: number) => cardioSets({ kind, minutes }).reduce((n, [, x]) => n + x, 0);
    expect(total('4x4', 40)).toBeGreaterThan(5); expect(total('4x4', 40)).toBeLessThan(7);
    expect(total('easy', 20)).toBeLessThan(0.5);
  });
});
