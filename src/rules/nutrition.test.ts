import { describe, it, expect } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import {
  scale, gramsFor, defaultMeal, targetFor, dayTotals, onTarget, weekAverage, intakeSeries, creatineStreak, recentFoods, searchFoods,
  kcalFromMacros, recipePer100, batchLeft, rawWeight, copyEntries, copySources, whatFits, macrosLeft, fitScore, partyFromEntries, type Entry, type NutritionDay, type Target, type Food, type Nutrients,
} from './nutrition';

const N = DEFAULTS.nutrition;
const per100: Nutrients = { kcal: 370, protein: 13, net_carbs: 60, fat: 7, fibre: 10, sugar: 1, salt: 0.02, sat_fat: 1.2, alcohol_g: null };
const target: Target = { id: 't', start_date: '2026-10-28', kcal: 2724, kcal_low: 2574, kcal_high: 2874, protein: 180, protein_floor: 170, net_carbs: 320, fat: 80, fat_low: 70, fat_high: 85, reason: null };
const entry = (date: string, kcal: number, protein: number, extra: Partial<Entry> = {}): Entry => ({
  id: `${date}-${kcal}`, date, meal: 'lunch', eaten_at: null, food_id: null, name: 'x', grams: 100, serving_name: null, serving_qty: null,
  kcal, protein, net_carbs: 0, fat: 0, fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: null, ...extra,
});
const day = (date: string, x: Partial<NutritionDay>): NutritionDay => ({
  id: date, date, status: null, kcal: null, protein: null, carbs: null, fat: null, carbs_are_total: false, vague: false, creatine: null, source: 'app', ...x,
});

describe('nutrition rules', () => {
  it('scales per-100 g values, unknown optional nutrients stay null', () => {
    const n = scale(per100, 80);
    expect(n.kcal).toBe(296);
    expect(n.protein).toBe(10.4);
    expect(n.salt).toBe(0.02);
    expect(n.alcohol_g).toBeNull();
  });
  it('converts servings to grams', () => {
    expect(gramsFor({ servings: [{ name: '1 scoop', grams: 30 }] }, 2, '1 scoop')).toBe(60);
    expect(gramsFor({ servings: [] }, 150, 'g')).toBe(150);
  });
  it('kcal from macros counts alcohol at 7 kcal/g', () => {
    expect(kcalFromMacros({ protein: 0, net_carbs: 3.6, fat: 0, fibre: 0, alcohol_g: 4 }, 7)).toBe(42);
  });
  it('picks the meal by hour', () => {
    expect(defaultMeal(7, N.meals)).toBe('breakfast');
    expect(defaultMeal(13, N.meals)).toBe('lunch');
    expect(defaultMeal(21, N.meals)).toBe('dinner');
  });
  it('uses the latest target that has started', () => {
    const later = { ...target, id: 'u', start_date: '2026-12-23', kcal: 2874 };
    expect(targetFor('2026-12-20', [target, later])?.id).toBe('t');
    expect(targetFor('2026-12-23', [target, later])?.id).toBe('u');
    expect(targetFor('2026-10-01', [target])).toBeNull();
  });
  it('sums entries; a past day with entries is logged, today is open', () => {
    const es = [entry('2026-12-13', 1500, 100), entry('2026-12-13', 1200, 80)];
    const t = dayTotals('2026-12-13', '2026-12-14', es, null, N);
    expect([t.kcal, t.protein, t.status]).toEqual([2700, 180, 'logged']);
    expect(onTarget(t, target)).toBe(true);
    expect(dayTotals('2026-12-14', '2026-12-14', [entry('2026-12-14', 500, 30)], null, N).status).toBe('open');
    // Finish logging: today marked logged counts as a complete day; undo (status null) reopens it.
    const fin = dayTotals('2026-12-14', '2026-12-14', [entry('2026-12-14', 500, 30)], day('2026-12-14', { status: 'logged' }), N);
    expect(fin.status).toBe('logged');
    expect(fin.basis).toBe('entries');
    expect(dayTotals('2026-12-14', '2026-12-14', [entry('2026-12-14', 500, 30)], day('2026-12-14', { status: null }), N).status).toBe('open');
  });
  it('a day marked partly is left out of on-target', () => {
    const t = dayTotals('2026-12-13', '2026-12-14', [entry('2026-12-13', 2700, 180)], day('2026-12-13', { status: 'partly' }), N);
    expect(t.status).toBe('partly');
    expect(onTarget(t, target)).toBeNull();
  });
  it('an estimate replaces entries, vague adds 15%, and never counts as on target', () => {
    const d = day('2026-12-13', { status: 'estimated', kcal: 2600, protein: 175, vague: true });
    const t = dayTotals('2026-12-13', '2026-12-14', [entry('2026-12-13', 100, 5)], d, N);
    expect([t.kcal, t.protein, t.basis]).toEqual([2990, 175, 'estimate']);
    expect(onTarget(t, target)).toBe(false);
  });
  it('imported totals are used when a day has no entries', () => {
    const d = day('2026-11-01', { status: 'logged', kcal: 2579.8, protein: 193, carbs: 244.5, fat: 82.6, carbs_are_total: true, source: 'import' });
    const t = dayTotals('2026-11-01', '2026-12-14', [], d, N);
    expect([t.basis, t.kcal, t.carbsAreTotal]).toEqual(['import', 2579.8, true]);
  });
  it('protein under the floor is off target', () => {
    const t = dayTotals('2026-12-13', '2026-12-14', [entry('2026-12-13', 2700, 160)], null, N);
    expect(onTarget(t, target)).toBe(false);
  });
  it('week average skips empty and open days', () => {
    const es = [entry('2026-12-13', 2600, 180, { net_carbs: 300, fat: 80 }), entry('2026-12-12', 2800, 190, { net_carbs: 340, fat: 70 }), entry('2026-12-14', 900, 50)];
    expect(weekAverage('2026-12-14', '2026-12-14', es, [], N)).toEqual({ n: 2, kcal: 2700, protein: 185, carbs: 320, fat: 75 });
    // An estimated day counts for calories and protein, not for carbs and fat.
    const est = [day('2026-12-11', { status: 'estimated', kcal: 3000, protein: 100 })];
    expect(weekAverage('2026-12-14', '2026-12-14', es, est, N)).toEqual({ n: 3, kcal: 2800, protein: 157, carbs: 320, fat: 75 });
  });
  it('averages leave out partly logged and never-finished tiny days (17 Dec bug)', () => {
    const days = [
      day('2026-12-09', { status: 'logged', kcal: 2840.8, protein: 129.7, source: 'import' }),
      day('2026-12-10', { status: 'partly', kcal: 1065.6, protein: 73.3, source: 'import' }),
      day('2026-12-11', { status: 'partly', kcal: 1427.4, protein: 70.5, source: 'import' }),
      day('2026-12-16', { status: 'logged' }),
    ];
    const es = [entry('2026-12-14', 200, 40), entry('2026-12-14', 176, 28), entry('2026-12-15', 2687, 200), entry('2026-12-16', 2695, 210)];
    // 14 Dec: 2 entries, 376 kcal, never finished -> meals missing.
    expect(dayTotals('2026-12-14', '2026-12-17', es, null, N).status).toBe('partly');
    // ...unless it was finished.
    expect(dayTotals('2026-12-14', '2026-12-17', es, day('2026-12-14', { status: 'logged' }), N).status).toBe('logged');
    expect(intakeSeries('2026-12-17', es, days, N).map((r) => r.date)).toEqual(['2026-12-09', '2026-12-15', '2026-12-16']);
    expect(weekAverage('2026-12-17', '2026-12-17', es, days, N)).toMatchObject({ n: 2, kcal: 2691, protein: 205 });
    // Today counts once finished, not before.
    const today = [entry('2026-12-17', 2500, 190)];
    expect(intakeSeries('2026-12-17', today, [], N)).toEqual([]);
    expect(intakeSeries('2026-12-17', today, [day('2026-12-17', { status: 'logged' })], N)).toEqual([{ date: '2026-12-17', kcal: 2500, protein: 190 }]);
  });
  it('creatine streak counts back from today or yesterday', () => {
    const ds = ['2026-12-11', '2026-12-12', '2026-12-13'].map((d) => day(d, { creatine: true }));
    expect(creatineStreak('2026-12-14', ds)).toBe(3);
    expect(creatineStreak('2026-12-14', [...ds, day('2026-12-14', { creatine: true })])).toBe(4);
    expect(creatineStreak('2026-12-15', ds)).toBe(0);
  });
  it('recent foods: this meal first, then other meals, then favourites', () => {
    const f = (id: string, fav = false): Food => ({ id, kind: 'food', name: id, brand: null, barcode: null, source: 'own', servings: [], favourite: fav, ...per100 });
    const foods = [f('oats'), f('rice'), f('skyr', true)];
    const es = [entry('2026-12-13', 1, 1, { food_id: 'rice', meal: 'dinner' }), entry('2026-12-12', 1, 1, { food_id: 'oats', meal: 'breakfast' })];
    expect(recentFoods(foods, es, 'breakfast').map((x) => x.id)).toEqual(['oats', 'rice', 'skyr']);
    expect(searchFoods(foods, 'sky').map((x) => x.id)).toEqual(['skyr']);
  });
  it('search ranks plain foods before dried or powdered ones', () => {
    const mk = (name: string): Food => ({ id: name, kind: 'food', name, brand: null, barcode: null, source: 'usda', servings: [], favourite: false, ...per100 });
    const foods = ['Bananas, dehydrated, or banana powder', 'Bananas, raw', 'Banana chips'].map(mk);
    expect(searchFoods(foods, 'banana')[0].name).toBe('Bananas, raw');
  });
  it('recipe per 100 g = ingredients / cooked weight; leftovers = cooked minus eaten', () => {
    const rice: Nutrients = { kcal: 360, protein: 7, net_carbs: 79, fat: 0.6, fibre: 1, sugar: null, salt: null, sat_fat: null, alcohol_g: null };
    const chicken: Nutrients = { kcal: 120, protein: 22.5, net_carbs: 0, fat: 2.6, fibre: null, sugar: null, salt: 0.11, sat_fat: 0.6, alcohol_g: null };
    const items = [{ food: rice, grams: 500 }, { food: chicken, grams: 1000 }];
    expect(rawWeight(items)).toBe(1500);
    const p = recipePer100(items, 2400); // rice absorbs water
    expect(p.kcal).toBe(125);           // (1800 + 1200) / 2400 * 100
    expect(p.protein).toBe(10.8);       // (35 + 225) / 24
    expect(p.salt).toBe(0.05);          // only chicken has salt: 1.1 / 24
    expect(p.sugar).toBeNull();
    const b = { id: 'b', recipe_id: 'r', cooked_on: '2026-12-13', cooked_weight_g: 2400, per100: p, finished_at: null };
    expect(batchLeft(b, [entry('2026-12-13', 1, 1, { batch_id: 'b', grams: 450 }), entry('2026-12-14', 1, 1, { batch_id: 'x', grams: 300 })])).toBe(1950);
  });
  it('copies a meal to another day as new rows', () => {
    const src = [entry('2026-12-13', 300, 20, { meal: 'breakfast', food_id: 'oats' }), entry('2026-12-13', 200, 40, { meal: 'breakfast', id: 'w' })];
    let n = 0;
    const out = copyEntries(src, '2026-12-14', null, '2026-12-14T07:00:00.000Z', () => `new${n++}`);
    expect(out.map((e) => [e.id, e.date, e.meal, e.kcal])).toEqual([['new0', '2026-12-14', 'breakfast', 300], ['new1', '2026-12-14', 'breakfast', 200]]);
    expect(out[0].eaten_at! < out[1].eaten_at!).toBe(true);
    const days = copySources([...src, entry('2026-12-12', 500, 30, { meal: 'lunch' }), entry('2026-12-14', 100, 1, { meal: 'breakfast' })], '2026-12-14', 'breakfast');
    expect(days.map((x) => [x.date, x.kcal])).toEqual([['2026-12-13', 500]]);
  });
  it('suggests what fits: last amount, under the calories left, ranked by the macros still short', () => {
    const f = (id: string, kcal: number, protein: number, net_carbs: number, fat: number): Food => ({ id, kind: 'food', name: id, brand: null, barcode: null, source: 'own', servings: [], favourite: false, ...per100, kcal, protein, net_carbs, fat });
    const foods = [f('skyr', 60, 11, 4, 0.2), f('nuts', 600, 20, 10, 50), f('rice', 130, 2.7, 28, 0.3)];
    const es = [entry('2026-12-13', 0, 0, { food_id: 'skyr', grams: 300 }), entry('2026-12-12', 0, 0, { food_id: 'nuts', grams: 50 }), entry('2026-12-11', 0, 0, { food_id: 'rice', grams: 500 })];
    const eaten = (kcal: number, protein: number, carbs: number, fat: number) => macrosLeft({ kcal, protein, carbs, fat }, target);
    // Protein short, carbs and fat roomy: skyr first, nuts (300 kcal) fits, rice (650) does not.
    expect(whatFits(foods, es, eaten(2324, 140, 200, 40)).map((x) => [x.food.id, x.kcal])).toEqual([['skyr', 180], ['nuts', 300]]);
    // Protein done, carbs short, fat nearly at its ceiling (85): rice first, nuts (25 g fat) is left out.
    const late = whatFits(foods, es, eaten(2000, 185, 150, 75));
    expect(late.map((x) => x.food.id)).toEqual(['rice', 'skyr']);
    expect(late[0]).toMatchObject({ net_carbs: 140, fat: 1.5 });
    // Protein done, carbs done, fat short: nuts beat rice and skyr.
    expect(whatFits(foods, es, eaten(2000, 185, 330, 30)).map((x) => x.food.id)).toEqual(['nuts', 'skyr', 'rice']);
    // Nothing short: biggest that fits first.
    expect(whatFits(foods, es, eaten(2000, 185, 330, 82)).map((x) => x.food.id)).toEqual(['rice', 'skyr']);
    expect(whatFits(foods, es, eaten(2800, 140, 100, 40))).toEqual([]);
  });
  it('scores a portion by the share of its calories that go to what is still short', () => {
    const left = macrosLeft({ kcal: 2000, protein: 100, carbs: 300, fat: 80 }, target);
    expect(left).toEqual({ kcal: 724, protein: 80, proteinFloor: 70, carbs: 20, fat: 0, fatMax: 5 });
    // 20 g protein x2 x4 = 160, 20 of 40 g carbs x4 = 80, fat all over: (160 + 80) / 400
    expect(fitScore({ kcal: 400, protein: 20, net_carbs: 40, fat: 8 }, left)).toBe(0.6);
  });
  it('sums alcohol and calories for a party day', () => {
    expect(partyFromEntries([entry('d', 450, 2, { alcohol_g: 20.5 }), entry('d', 800, 40)])).toEqual({ alcohol_g: 20.5, kcal: 1250 });
  });
});
