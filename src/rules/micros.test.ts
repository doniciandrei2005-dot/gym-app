import { describe, it, expect } from 'vitest';
import file from '../../public/micros.json';
import usdaFile from '../../public/usda-foods.json';
import { readMicros } from '../data/micros';
import { LIKE_RULES } from '../data/likefoods';
import { COMMON } from '../data/commonfoods';
import { labelMicros } from '../data/off';
import { DEFAULTS } from '../config/defaults';
import { microCtx, microTargets, microDay, averageLines, dayLines, entryMicros, findLike, searchLike, logged, richFoods, fatSplit, MICROS, MICRO_KEYS } from './micros';
import type { Entry, Food, RecipeItem } from './nutrition';

const m = readMicros(file as unknown as Parameters<typeof readMicros>[0]);
const T = microTargets(2500, 'male', 30);
const food = (id: string, x: Partial<Food>): Food => ({ id, kind: 'food', name: id, brand: null, barcode: null, source: 'own', source_ref: null, kcal: 100, protein: 0, net_carbs: 0, fat: 0, fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: null, servings: [], favourite: false, extra: null, ...x } as Food);
const entry = (x: Partial<Entry>): Entry => ({ id: 'e', date: '2026-01-05', meal: 'lunch', food_id: null, name: 'x', grams: 100, kcal: 100, protein: 0, net_carbs: 0, fat: 0, ...x } as Entry);
const near = (a: number | undefined, b: number, pct = 0.15) => expect(Math.abs((a ?? NaN) - b) / b).toBeLessThan(pct);
const kefir = findLike('Kefir', 60, m)!;

describe('the vitamin file', () => {
  it('has a value slot for every key and covers the everyday foods', () => {
    expect((file as { keys: string[] }).keys).toEqual([...MICRO_KEYS]);
    const missing = COMMON.filter((c) => !m.usda[String((c as unknown as [number])[0])]);
    expect(missing.length).toBeLessThan(COMMON.length * 0.05);
  });
  it('every word rule points at a food that exists', () => {
    expect(LIKE_RULES.filter(([, code]) => code && !m.byCode.has(code)).map(String)).toEqual([]);
  });
});

describe('similar foods', () => {
  it('finds packaged and Romanian names, and leaves supplements alone', () => {
    expect(findLike('Kefir', 60, m)?.[1]).toMatch(/kefir/i);
    expect(findLike('Fasole batuta', 100, m)?.[1]).toMatch(/bean/i);
    expect(findLike('Whole wheat bread', 240, m)?.[1]).toMatch(/whole/i);
    expect(findLike('Paine integrala', 240, m)?.[1]).toMatch(/whole/i);
    expect(findLike('Vitamin D3', 0, m)).toBeNull();
    expect(findLike('Zzyzx', 100, m)).toBeNull();
  });
  it('search takes the start of each word', () => {
    // The first can be the closest by name; the rest hold every word.
    expect(searchLike('choc milk', m).slice(1).every((l) => /choc/i.test(l[1]) && /milk/i.test(l[1]))).toBe(true);
    expect(searchLike('', m)).toEqual([]);
  });
});

describe('one entry', () => {
  const ctx = (foods: Food[], items: RecipeItem[] = [], on = true) => microCtx(m, foods, items, on);
  it('the label wins, the rest is borrowed and marked; off means nothing borrowed', () => {
    const f = food('k', { name: 'Kefir', kcal: 60, extra: { micros: { ca: 200 } } });
    const e = entry({ food_id: 'k', name: 'Kefir', grams: 250, kcal: 150 });
    const g = entryMicros(e, ctx([f]));
    expect(g.v.ca).toBe(500);
    expect(g.est.has('ca')).toBe(false);
    expect(g.est.has('b12')).toBe(true);
    expect(entryMicros(e, ctx([f], [], false)).v).toEqual({ ca: 500 });
  });
  it('your own match wins, and "none" leaves it unknown', () => {
    expect(entryMicros(entry({ name: 'Zzyzx', extra: { like: kefir[0] } }), ctx([])).like).toBe(kefir);
    expect(entryMicros(entry({ name: 'Kefir', extra: { like: 'none' } }), ctx([])).v).toEqual({});
  });
  it('without a weight it goes by calories', () => {
    const a = entryMicros(entry({ name: 'Kefir', grams: null, kcal: kefir[2] * 2 }), ctx([])).v.ca!;
    near(a, kefir[3][MICRO_KEYS.indexOf('ca')]! * 2, 0.01);
  });
  it('a recipe is the sum of its ingredients for what you ate', () => {
    const a = food('a', { kcal: 100, extra: { micros: { c: 10 }, like: 'none' } }), b = food('b', { kcal: 300, extra: { micros: { c: 0 }, like: 'none' } }), r = food('r', { kind: 'recipe', kcal: 200 });
    const items = [{ recipe_id: 'r', food_id: 'a', grams: 100 }, { recipe_id: 'r', food_id: 'b', grams: 100 }] as unknown as RecipeItem[];
    expect(entryMicros(entry({ food_id: 'r', grams: 100, kcal: 200 }), ctx([a, b, r], items)).v.c).toBeCloseTo(5);
  });
  it('a supplement gives only its label, and is not scaled up', () => {
    const p = food('p', { name: 'Vitamin D', kcal: 0, extra: { supplement: true, micros: { d: 2500 } } });
    const none = food('n', { name: 'Zzyzx', kcal: 100, extra: { like: 'none' } }), some = food('s', { kcal: 100, extra: { like: 'none', micros: { d: 1 } } });
    const day = [entry({ food_id: 'p', grams: 1, kcal: 0 }), entry({ food_id: 'n', kcal: 200, grams: 200 }), entry({ food_id: 's', kcal: 800, grams: 800 })];
    const d = microDay(day, ctx([p, none, some]));
    expect(d.d.known).toBeCloseTo(0.8);
    const l = averageLines([d, d, d], T).find((x) => x.def.key === 'd')!;
    expect(l.value).toBeCloseTo(25 + 8 / 0.8);
    expect(l.status).toBe('ok');
  });
});

describe('against the reference', () => {
  const day = (micros: object) => microDay([entry({ food_id: 'f' })], microCtx(m, [food('f', { extra: { like: 'none', micros } as Food['extra'] })], [], true));
  const st = (micros: object, k: string) => averageLines([day(micros), day(micros), day(micros)], T).find((l) => l.def.key === k)!.status;
  it('low, nearly there, covered, over', () => {
    expect(st({ zn: 5 }, 'zn')).toBe('low');
    expect(st({ zn: 9 }, 'zn')).toBe('near');
    expect(st({ zn: 12 }, 'zn')).toBe('ok');
    expect(st({ zn: 30 }, 'zn')).toBe('high');
    expect(st({}, 'zn')).toBe('unknown');
  });
  it('the vitamin A limit is for retinol, not for carrots', () => {
    expect(st({ a: 5000, ret: 100 }, 'a')).toBe('ok');
    expect(st({ a: 5000, ret: 4000 }, 'a')).toBe('high');
  });
  it('needs 3 days for an average, and one day is never called too much', () => {
    expect(averageLines([day({ zn: 12 }), day({ zn: 12 })], T).find((l) => l.def.key === 'zn')!.status).toBe('unknown');
    expect(dayLines(day({ zn: 30 }), T).find((l) => l.def.key === 'zn')!.status).toBe('ok');
  });
  it('fat splits only when it is known', () => {
    expect(fatSplit([day({})])).toBeNull();
    expect(fatSplit([day({ sat: 10, mufa: 20, pufa: 5 })])).toEqual({ sat: 10, mufa: 20, pufa: 5 });
  });
  it('protein counts for niacin', () => {
    const d = microDay([entry({ food_id: 'f', protein: 60 })], microCtx(m, [food('f', { extra: { like: 'none', micros: { b3: 5 } } })], [], true));
    expect(d.b3.total).toBeCloseTo(15);
  });
  it('only whole days count; today in progress does not', () => {
    const es = ['2026-01-03', '2026-01-04', '2026-01-05'].map((date, i) => entry({ id: date, date, kcal: i === 1 ? 400 : 2400 }));
    expect(logged('2026-01-05', '2026-01-05', es, [], DEFAULTS.nutrition)).toEqual(['2026-01-03']);
  });
});

it('suggests foods that make sense', () => {
  const j = usdaFile as unknown as { foods: [number, string, number, ...number[]][] };
  const ids = new Set(COMMON.map((c) => String((c as unknown as [number])[0])));
  const foods = j.foods.filter((f) => ids.has(String(f[0]))).map((f) => food(String(f[0]), { name: f[1], kcal: f[2], source: 'usda', source_ref: String(f[0]) }));
  expect(richFoods('lc', foods, m)[0].food.name).toMatch(/salmon|mackerel|sardine|trout|herring/i);
  for (const d of MICROS) expect(richFoods(d.key, foods, m).length, d.label).toBeGreaterThan(2);
});

it('label values: units turned, impossible ones left out', () => {
  expect(labelMicros({ calcium_100g: 0.12, 'vitamin-d_100g': 0.00000125, 'vitamin-b12_100g': 0.38, iron_100g: 0 })).toEqual({ ca: 120, d: 1.25 });
});
