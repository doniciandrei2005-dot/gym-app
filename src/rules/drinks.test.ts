import { describe, it, expect } from 'vitest';
import { drinkOf, foodIntake, lateCaffeine } from './intake';
import { drinkInfo } from '../data/off';
import { nightOff } from './recovery';

const f = (name: string, kcal: number, extra?: { caffeine?: number; drink?: boolean }) => ({ name, kcal, extra });
describe('drinks from the food log (idea 150)', () => {
  it('knows drinks by name, and what you saved wins', () => {
    expect(drinkOf(f('Coffee, brewed', 1))).toMatchObject({ caffeine: 40, drink: true });
    expect(drinkOf(f('Energy drink, sugar free', 3))).toMatchObject({ caffeine: 32, drink: true });
    expect(drinkOf(f('Apă plată', 0))).toMatchObject({ caffeine: 0, drink: true });
    expect(drinkOf(f('Coffee yogurt', 85))).toMatchObject({ caffeine: 0, drink: false });
    expect(drinkOf(f('Fitness energy bar', 380))).toMatchObject({ caffeine: 0, drink: false });
    expect(drinkOf(f('Coffee, brewed', 1, { caffeine: 0, drink: true }))).toMatchObject({ caffeine: 0, drink: true });
  });
  it('turns entries into water and caffeine at the time they were drunk', () => {
    const foods = new Map([['e', f('Some can', 48, { caffeine: 32, drink: true })], ['r', f('Rice', 130)]]);
    const at = new Date('2026-12-24T18:30:00').toISOString();
    const rows = foodIntake([{ id: '1', date: '2026-12-24', eaten_at: at, food_id: 'e', grams: 500 }, { id: '2', date: '2026-12-24', eaten_at: at, food_id: 'r', grams: 200 }], foods);
    expect(rows.map((r) => [r.kind, r.amount])).toEqual([['water', 500], ['caffeine', 160]]);
    expect(lateCaffeine(rows, '2026-12-24', 23 * 60, 8)).toBe(true);
    // Typed in a day later: the hour isn't known, so it can't count as late.
    expect(lateCaffeine(foodIntake([{ id: '1', date: '2026-12-23', eaten_at: at, food_id: 'e', grams: 500 }], foods), '2026-12-23', 23 * 60, 8)).toBe(false);
  });
  it('reads a scanned product', () => {
    expect(drinkInfo({ nutriments: { caffeine_100g: 0.03 }, categories_tags: ['en:beverages', 'en:energy-drinks'] })).toEqual({ drink: true, caffeine: 30, checked: true });
    expect(drinkInfo({ nutriments: {}, categories_tags: ['en:beverages', 'en:energy-drinks'] })).toEqual({ drink: true, caffeine: 32, checked: true });
    expect(drinkInfo({ nutriments: {}, categories_tags: ['en:beverages', 'en:hot-beverages', 'en:coffees', 'en:ground-coffees'] })).toEqual({ checked: true });
    expect(drinkInfo({ nutriments: {}, categories_tags: ['en:snacks'] })).toEqual({ checked: true });
  });
});
describe('asking about alcohol only after an odd night (idea 151)', () => {
  const v = (parts: object, x: object = {}) => ({ parts, ...x }) as Parameters<typeof nightOff>[0];
  it('needs a clear difference, and a night with data', () => {
    expect(nightOff(v({ restingHr: -2 }))).toBe(true);
    expect(nightOff(v({ hrv: -0.8, restingHr: -1 }))).toBe(false);
    expect(nightOff(v({ restingHr: -3 }, { noNight: true }))).toBe(false);
  });
});
