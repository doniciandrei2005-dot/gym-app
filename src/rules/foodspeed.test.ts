import { describe, it, expect } from 'vitest';
import { lastPortion, repeatPortion, amountChips, type Entry, type Food } from './nutrition';

const food = { id: 'f1', name: 'Rice', kind: 'food', servings: [{ name: 'cup', grams: 180 }], kcal: 130, protein: 2.7, net_carbs: 28, fat: 0.3 } as unknown as Food;
const e = (date: string, at: string, grams: number | null, sn: string | null = null, sq: number | null = null) =>
  ({ id: date + at, date, meal: 'lunch', eaten_at: at, food_id: 'f1', name: 'Rice', grams, serving_name: sn, serving_qty: sq, kcal: 0, protein: 0, net_carbs: 0, fat: 0 }) as unknown as Entry;

describe('repeat a food in one tap', () => {
  it('finds the newest entry of the food', () => {
    expect(lastPortion([e('2026-12-10', '09', 100), e('2026-12-12', '08', 300), e('2026-12-12', '07', 50)], 'f1')?.grams).toBe(300);
    expect(lastPortion([e('2026-12-10', '09', 100)], 'nope')).toBeUndefined();
  });
  it('repeats grams with the food values as they are now', () => {
    const r = repeatPortion(food, { grams: 200, serving_name: null, serving_qty: null }, '2026-12-16', 'dinner', 'T', 'id')!;
    expect(r.kcal).toBe(260); expect(r.grams).toBe(200); expect(r.meal).toBe('dinner'); expect(r.serving_name).toBeNull();
  });
  it('repeats servings', () => {
    const r = repeatPortion(food, { grams: 360, serving_name: 'cup', serving_qty: 2 }, '2026-12-16', 'lunch', 'T', 'id')!;
    expect(r.grams).toBe(360); expect(r.serving_qty).toBe(2);
  });
  it('skips a quick add with no amount', () => {
    expect(repeatPortion(food, { grams: null, serving_name: null, serving_qty: null }, 'd', 'm', 'T', 'id')).toBeNull();
  });
  it('chips depend on the unit', () => {
    expect(amountChips('g')).toContain(100);
    expect(amountChips('cup')).toEqual([0.5, 1, 2, 3]);
  });
});
