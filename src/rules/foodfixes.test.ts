// @vitest-environment node
import { describe, expect, it } from 'vitest';
import usdaFile from '../../public/usda-foods.json';
import { COMMON } from '../data/commonfoods';
import { oddFoods, oddValues } from './foodcheck';
import { atMinutes, eatenAt, eatenMinutes, mealTimes, searchFoods, type Entry, type Food } from './nutrition';

const usda = usdaFile as unknown as { foods: [number, string, number, number, number, number][] };
const common = new Map(COMMON.map(([id, name, ro], i) => [id, { name, ro, i }]));
const foods = usda.foods.map(([id, name, kcal, protein, net_carbs, fat]) => {
  const c = common.get(id);
  return { id: `usda-${id}`, name: c?.name ?? name, brand: null, kind: 'food', source: 'usda', source_ref: String(id), favourite: false, kcal, protein, net_carbs, fat, servings: [], ...(c ? { common: c.i, alt: `${c.name} ${c.ro} ${name}` } : {}) } as unknown as Food;
});
const top = (q: string, n = 3) => searchFoods(foods, q, n).map((f) => f.name);

describe('food search knows normal food (idea 152)', () => {
  it('every everyday food is in the USDA list, once', () => {
    expect(COMMON.filter(([id]) => !usda.foods.some((f) => f[0] === id))).toEqual([]);
    expect(new Set(COMMON.map((c) => c[1])).size).toBe(COMMON.length);
  });
  it.each([['chicken', /^Chicken breast/], ['potato', /^Potato/], ['potatoes', /^Potato/], ['salmon', /^Salmon/], ['rice', /^Rice|rice/], ['egg', /^Egg/], ['eggs', /^Egg/], ['banana', /^Banana/], ['milk', /^Milk/],
    ['pui', /^Chicken/], ['piept de pui', /^Chicken breast/], ['orez', /rice/i], ['ou', /^Egg/], ['brânză', /cheese|cottage/i], ['cartofi', /^Potato/], ['unt', /^Butter/], ['lapte', /^Milk/]])('%s', (q, first) => {
    expect(top(q, 1)[0]).toMatch(first);
  });
  it('still finds the rest of the list and parts of words', () => {
    expect(top('chicken giblets', 1)[0]).toMatch(/giblets/i);
    expect(searchFoods(foods, 'hicke').length).toBeGreaterThan(0);
    expect(top('unt', 10).some((n) => /mountain/i.test(n))).toBe(false);
  });
});

const f = (x: Partial<Food>) => ({ name: 'Thing', kind: 'food', source: 'custom', servings: [], kcal: null, protein: null, net_carbs: null, fat: null, fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: null, ...x }) as unknown as Food;
describe('wrong food values (idea 153)', () => {
  it('leaves normal foods alone', () => {
    expect(oddValues(f({ kcal: 899, protein: 0, net_carbs: 0, fat: 100 }))).toEqual([]);
    expect(oddValues(f({ kcal: 120, protein: 22.5, net_carbs: 0, fat: 2.6 }))).toEqual([]);
    expect(oddValues(f({ name: 'Chia seeds', kcal: 486, protein: 17, net_carbs: 8, fat: 31, fibre: 34 }))).toEqual([]);
    const flagged = foods.filter((x) => x.common !== undefined && oddValues(x).length).map((x) => x.name);
    expect(flagged).toEqual([]);
  });
  it('kilojoules, whole portions and copied fibre get a one-tap fix', () => {
    expect(oddValues(f({ kcal: 1000, protein: 10, net_carbs: 30, fat: 9 }))[0]).toMatchObject({ key: 'kj', fix: { set: { kcal: 239 } } });
    const portion = oddValues(f({ kcal: 1600, protein: 80, net_carbs: 120, fat: 88, servings: [{ name: 'piece', grams: 500 }] }))[0];
    expect(portion).toMatchObject({ key: 'fat_max', fix: { set: { kcal: 320, protein: 16, net_carbs: 24, fat: 17.6 } } });
    expect(oddValues(f({ name: 'Biscuits', kcal: 480, protein: 6, net_carbs: 66, fat: 20, fibre: 20 })).map((o) => [o.key, o.fix?.set])).toEqual([['fibre', { fibre: null }]]);
    expect(oddValues(f({ kcal: 100, protein: 20, net_carbs: 40, fat: 10 }))[0]).toMatchObject({ key: 'kcal', fix: { set: { kcal: 330 } } });
  });
  it('lists your own odd foods, most eaten first, without the ones you called right', () => {
    const bad = { kcal: 1200, protein: 10, net_carbs: 10, fat: 10 };
    const list = oddFoods([f({ id: 'a', ...bad }), f({ id: 'b', ...bad }), f({ id: 'c', ...bad, extra: { ok: true } }), f({ id: 'd', ...bad, source: 'usda' })], [{ food_id: 'b' }]);
    expect(list.map((x) => x.food.id)).toEqual(['b', 'a']);
  });
});

describe('real meal times (idea 154)', () => {
  const meals = [{ key: 'breakfast', fromHour: 5 }, { key: 'dinner', fromHour: 17 }];
  const e = (date: string, meal: string, iso: string) => ({ date, meal, eaten_at: new Date(iso).toISOString() }) as Entry;
  const es = [e('2026-12-20', 'dinner', '2026-12-20T19:30'), e('2026-12-21', 'dinner', '2026-12-21T20:00'), e('2026-12-22', 'dinner', '2026-12-22T20:30'), e('2026-12-23', 'dinner', '2026-12-24T09:15')];
  const usual = mealTimes(es, meals, '2026-12-24');
  it('uses the middle of the times logged on the day itself', () => {
    expect(usual.get('dinner')).toBe(20 * 60);
    expect(usual.get('breakfast')).toBe(6 * 60);
  });
  it('now for a meal of today, the usual time for another day or a meal long past', () => {
    const now = new Date('2026-12-24T09:15');
    expect(eatenAt('2026-12-24', 'dinner', now, usual)).toBe(now.toISOString());
    expect(eatenAt('2026-12-23', 'dinner', now, usual)).toBe(atMinutes('2026-12-23', 20 * 60));
    expect(eatenAt('2026-12-24', 'breakfast', new Date('2026-12-24T22:00'), usual)).toBe(atMinutes('2026-12-24', 6 * 60));
  });
  it('an entry stamped on another day reads as its meal\'s usual time', () => {
    expect(eatenMinutes(es[3], usual)).toBe(20 * 60);
    expect(eatenMinutes(es[0], usual)).toBe(19 * 60 + 30);
  });
});
