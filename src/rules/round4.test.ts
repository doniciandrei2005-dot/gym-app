import { describe, it, expect } from 'vitest';
import { eatingStyle, closeGap, mealPart, amounts, goalFrom, gapLoss } from './gap';
import { restPairs, bestRest, dropOff, effortFactor, effortLabel } from './rest';
import { waterTarget, lateCaffeine, caffeineCutoff } from './intake';
import { hhmm } from './bedtime';
import { briefModel } from '../data/model';
import type { Food, Entry } from './nutrition';

const food = (id: string, kcal: number, protein: number, net_carbs: number, fat: number): Food => ({
  id, kind: 'food', name: id, brand: null, barcode: null, source: 'own', servings: [], favourite: false,
  kcal, protein, net_carbs, fat, fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: null,
} as unknown as Food);
const MEALS = [{ key: 'breakfast', label: 'Breakfast', fromHour: 0 }, { key: 'lunch', label: 'Lunch', fromHour: 11 }, { key: 'dinner', label: 'Dinner', fromHour: 17 }, { key: 'snacks', label: 'Snacks', fromHour: 24 }];
let n = 0;
const entry = (date: string, meal: string, f: Food, grams: number): Entry => ({
  id: `e${n++}`, date, meal, eaten_at: null, food_id: f.id, name: f.id, grams, serving_name: null, serving_qty: null,
  kcal: (f.kcal! * grams) / 100, protein: (f.protein! * grams) / 100, net_carbs: (f.net_carbs! * grams) / 100, fat: (f.fat! * grams) / 100,
} as unknown as Entry);

describe('close the gap', () => {
  const chicken = food('chicken', 165, 31, 0, 3.6), rice = food('rice', 130, 2.7, 28, 0.3), oats = food('oats', 380, 13, 60, 7), oil = food('olive oil', 884, 0, 0, 100), yog = food('yogurt', 60, 10, 4, 0.2);
  const foods = [chicken, rice, oats, oil, yog];
  const entries: Entry[] = [];
  for (let d = 1; d <= 20; d++) {
    const date = `2026-11-${String(d).padStart(2, '0')}`;
    entries.push(entry(date, 'breakfast', oats, 70 + (d % 3) * 10), entry(date, 'breakfast', yog, 200));
    entries.push(entry(date, 'dinner', chicken, 180 + (d % 4) * 20), entry(date, 'dinner', rice, 200 + (d % 3) * 50), entry(date, 'dinner', oil, 8));
    entries.push(entry(date, 'lunch', chicken, 150), entry(date, 'lunch', rice, 150));
  }
  const st = eatingStyle(entries, MEALS);

  it('learns portions, meals, pairs and meal shares', () => {
    expect(st.foods.get('oats')!.meals.breakfast).toBe(20);
    expect(st.foods.get('chicken')!.median).toBeGreaterThanOrEqual(150);
    expect(st.pairs.get('chicken|rice')).toBe(40);
    const sum = Object.values(st.mealShare).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 5);
    expect(st.mealShare.dinner).toBeGreaterThan(st.mealShare.breakfast);
  });

  it('amounts stay inside the range you eat (with a margin) and include your usual', () => {
    const a = amounts(st.foods.get('rice')!);
    expect(Math.min(...a.map((x) => x.grams))).toBeGreaterThanOrEqual(100);
    expect(Math.max(...a.map((x) => x.grams))).toBeLessThanOrEqual(400);
    expect(a.length).toBeGreaterThanOrEqual(4);
  });

  it('this meal gets your usual share of what is left', () => {
    const p = mealPart('lunch', 12, MEALS, st.mealShare);
    expect(p.later).toContain('dinner');
    expect(p.part).toBeGreaterThan(0.3);
    expect(p.part).toBeLessThan(0.7);
    expect(mealPart('dinner', 19, MEALS, st.mealShare).part).toBe(1);
  });

  it('fills a dinner-sized gap with foods you eat at dinner, close on all macros', () => {
    const goal = goalFrom({ kcal: 750, protein: 60, proteinFloor: 10, carbs: 75, fat: 15, fatMax: 40 }, 1);
    const plans = closeGap(foods, st, goal, 'dinner');
    expect(plans.length).toBeGreaterThanOrEqual(2);
    const best = plans[0];
    expect(Math.abs(best.miss.kcal)).toBeLessThan(110);
    expect(Math.abs(best.miss.protein)).toBeLessThan(15);
    expect(best.items.map((x) => x.food.id)).toContain('chicken');
    expect(best.items.some((x) => x.food.id === 'oats')).toBe(false);
    // Plans are really different: no plan is another plus or minus a food.
    for (let i = 1; i < plans.length; i++) {
      const a = new Set(plans[0].items.map((x) => x.food.id)), b = new Set(plans[i].items.map((x) => x.food.id));
      expect([...a].every((x) => b.has(x)) || [...b].every((x) => a.has(x))).toBe(false);
    }
  });

  it('a protein-only gap picks protein foods, and nothing for a tiny gap', () => {
    const plans = closeGap(foods, st, { kcal: 200, protein: 35, proteinFloor: 35, carbs: 0, fat: 0, fatMax: 5 }, 'snacks');
    expect(plans[0].protein).toBeGreaterThanOrEqual(25);
    expect(closeGap(foods, st, { kcal: 40, protein: 2, proteinFloor: 0, carbs: null, fat: null, fatMax: null }, 'snacks')).toEqual([]);
  });

  it('loss prefers short of kcal over the same amount over, and fat over the ceiling costs a lot', () => {
    const g = { kcal: 600, protein: 40, proteinFloor: 0, carbs: null, fat: null, fatMax: 20 };
    expect(gapLoss({ kcal: 540, protein: 40, net_carbs: 0, fat: 10 }, g)).toBeLessThan(gapLoss({ kcal: 660, protein: 40, net_carbs: 0, fat: 10 }, g));
    expect(gapLoss({ kcal: 600, protein: 40, net_carbs: 0, fat: 30 }, g)).toBeGreaterThan(2);
  });
});

describe('best rest and drop-off', () => {
  const sets: { session_id: string; exercise_id: string; set_number: number; weight: number; reps: number; at: number }[] = [];
  // Short rests (about 70 s) lose reps, 2:00 to 3:00 keeps most, longer keeps the same.
  let t = 0;
  for (let s = 0; s < 12; s++) {
    for (const [rest, kept] of [[70, 0.7], [150, 0.9], [210, 0.9], [300, 0.9]] as const) {
      t += 86400e3;
      sets.push({ session_id: `s${s}-${rest}`, exercise_id: 'x', set_number: 1, weight: 50, reps: 10, at: t });
      sets.push({ session_id: `s${s}-${rest}`, exercise_id: 'x', set_number: 2, weight: 50, reps: Math.round(10 * kept), at: t + (rest + 40) * 1000 });
    }
  }
  it('finds the shortest rest that keeps almost all reps', () => {
    const pairs = restPairs(sets, 'x');
    expect(pairs.length).toBe(48);
    const b = bestRest(pairs)!;
    expect(b.seconds).toBeGreaterThanOrEqual(135);
    expect(b.seconds).toBeLessThanOrEqual(180);
    expect(b.bands[0].kept).toBeLessThan(0.85);
  });
  it('needs enough pairs', () => {
    expect(bestRest(restPairs(sets.slice(0, 10), 'x'))).toBeNull();
  });
  it('skips weight changes and very long gaps', () => {
    const p = restPairs([
      { session_id: 'a', exercise_id: 'x', set_number: 1, weight: 50, reps: 10, at: 0 },
      { session_id: 'a', exercise_id: 'x', set_number: 2, weight: 55, reps: 8, at: 120e3 },
      { session_id: 'a', exercise_id: 'x', set_number: 3, weight: 55, reps: 8, at: 1200e3 },
    ], 'x');
    expect(p).toEqual([]);
  });
  it('drop-off and effort', () => {
    expect(dropOff([{ weight: 60, reps: 10 }, { weight: 60, reps: 9 }, { weight: 60, reps: 7 }])).toBeCloseTo(0.3);
    expect(dropOff([{ weight: 60, reps: 10 }])).toBeNull();
    expect(effortLabel(0.05)).toMatch(/easy/);
    expect(effortLabel(0.3)).toMatch(/hard/);
    expect(effortFactor([])).toBe(1);
    expect(effortFactor([0.15])).toBe(1);
    expect(effortFactor([0.5])).toBe(1.15);
    expect(effortFactor([0])).toBe(0.9);
  });
});

describe('drinks', () => {
  it('water target from weight and training', () => {
    expect(waterTarget(80, 0, 35, 500)).toBe(2800);
    expect(waterTarget(80, 90, 35, 500)).toBe(3550);
    expect(waterTarget(null, 60, 35, 500)).toBeNull();
  });
  it('late caffeine is after bed minus the cutoff, local time', () => {
    expect(caffeineCutoff(23 * 60, 8)).toBe(15 * 60);
    const at = (h: number) => new Date(2026, 11, 15, h, 0).toISOString();
    const rows = [{ id: '1', kind: 'caffeine' as const, taken_at: at(9), date: '2026-12-15', amount: 80 }];
    expect(lateCaffeine(rows, '2026-12-15', 23 * 60, 8)).toBe(false);
    expect(lateCaffeine([...rows, { ...rows[0], id: '2', taken_at: at(16) }], '2026-12-15', 23 * 60, 8)).toBe(true);
  });
  it('hhmm wraps past midnight', () => {
    expect(hhmm(23 * 60 + 30)).toBe('23:30');
    expect(hhmm(24 * 60 + 15)).toBe('00:15');
    expect(hhmm(-30)).toBe('23:30');
  });
});

describe('morning notification model', () => {
  it('splits the strength model into known part and score/sleep effects', () => {
    const fit = { n: 40, sd: 3, coef: { score: { b: 0.1, mean: 60 }, sleep: { b: 1, mean: -0.5 }, debt: { b: -0.5, mean: 2 }, fresh: { b: 0.05, mean: 90 }, alcohol: { b: -2, mean: 0.1 }, off: { b: 0.2, mean: 2 } } };
    const m = briefModel(fit, { score: 70, sleep: 0, debt: 4, fresh: 100, alcohol: 0, off: 3 }, 8)!;
    expect(m.rest).toBeCloseTo(-0.5 * 2 + 0.05 * 10 + -2 * -0.1 + 0.2 * 1, 4);
    expect(m.bScore).toBe(0.1);
    expect(m.mSleep).toBe(-0.5);
    expect(briefModel(null, {}, 8)).toBeNull();
  });
});
