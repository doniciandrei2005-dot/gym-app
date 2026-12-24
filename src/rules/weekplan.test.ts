import { describe, it, expect } from 'vitest';
import usdaFile from '../../public/usda-foods.json';
import { STARTERS, INGREDIENT_NAMES } from '../data/starters';
import { eatingStyle } from './gap';
import { recipePer100, rawWeight, type Batch, type Entry, type Food, type RecipeItem, type Target } from './nutrition';
import {
  canBatch, planWeek, planDay, storeFor, typicalOut, refit, drift, setOut, swapsFor, swapBoxes, entriesFor, planShopping, leftoverBoxes, otherIdea, currentPlan, boxTotals, isDone,
  type Ctx, type PlanInput, type RefitInput, type WeekPlan, type Slot,
} from './weekplan';
import { addDays } from '../lib/dates';

const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'];
const cfg = { dishShare: 0.28, dishes: 3, fridgeDays: 3, dishMeals: ['lunch', 'dinner'] };
const target: Target = { id: 't', start_date: '2026-01-01', kcal: 2600, kcal_low: 2450, kcal_high: 2750, protein: 170, protein_floor: 160, net_carbs: 300, fat: 80, fat_low: null, fat_high: null, reason: null };
const food = (id: string, kcal: number, protein: number, net_carbs: number, fat: number, o: Partial<Food> = {}): Food => ({ id, kind: 'food', name: id, brand: null, barcode: null, source: 'own', servings: [], favourite: false, kcal, protein, net_carbs, fat, fibre: 1, sugar: null, salt: null, sat_fat: null, alcohol_g: null, ...o });

const list = (usdaFile as unknown as { foods: (number | string | null)[][] }).foods;
const usda = new Map(list.map((r) => [r[0] as number, r]));
const own: Food[] = [
  food('Oat flakes', 370, 13, 59, 7), food('Milk', 60, 3.3, 4.7, 3.3), food('Protein drink', 65, 8, 6, 1), food('Skyr', 62, 11, 4, 0.2), food('Banana', 89, 1.1, 20, 0.3),
  food('Bread', 250, 9, 46, 3), food('Eggs', 143, 12.6, 0.7, 9.5), food('Kebab plate', 250, 12, 20, 13), food('Gummies', 362, 3, 77, 2), food('Soda', 42, 0, 10.6, 0, { fibre: 0 }), food('Buns (estimate)', 300, 9, 50, 7), food('Chicken breast, raw', 120, 22, 0, 2.6),
];
let n = 0;
const entry = (date: string, meal: string, id: string, grams: number): Entry => {
  const f = own.find((x) => x.id === id)!, k = grams / 100;
  return { id: `e${n++}`, date, meal, eaten_at: null, food_id: id, name: id, grams, serving_name: null, serving_qty: null, kcal: f.kcal! * k, protein: f.protein! * k, net_carbs: f.net_carbs! * k, fat: f.fat! * k, fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: null };
};
const log: Entry[] = [];
for (let i = 1; i <= 12; i++) {
  const d = addDays('2026-06-01', -i);
  log.push(entry(d, 'breakfast', i % 2 ? 'Oat flakes' : 'Bread', i % 2 ? 80 + i : 100 + i), entry(d, 'breakfast', i % 2 ? 'Milk' : 'Eggs', i % 2 ? 200 + i : 120 + i), entry(d, 'breakfast', 'Banana', 110 + i));
  log.push(entry(d, 'lunch', 'Protein drink', 330), entry(d, 'lunch', 'Chicken breast, raw', 200 + i), entry(d, 'snacks', 'Skyr', 150 + 5 * i), entry(d, 'snacks', 'Soda', 500), entry(d, 'snacks', 'Gummies', 60 + i), entry(d, 'snacks', 'Buns (estimate)', 100));
  if (i % 3 === 0) log.push(entry(d, 'dinner', 'Kebab plate', 550));
}
const style = eatingStyle(log, MEALS.map((key) => ({ key })));

function world(names = STARTERS.map((s) => s.name)): Ctx {
  const foods = new Map(own.map((f) => [f.id, f])), items: RecipeItem[] = [];
  for (const s of STARTERS.filter((x) => names.includes(x.name))) {
    const parts = s.items.map(([id, grams], position) => {
      const r = usda.get(id)!;
      const f = food(`u${id}`, Number(r[2]), Number(r[3] ?? 0), Number(r[4] ?? 0), Number(r[5] ?? 0), { name: String(r[1]), source: 'usda' });
      foods.set(f.id, f); items.push({ id: `${s.name}${position}`, recipe_id: s.name, food_id: f.id, grams, position });
      return { food: f, grams };
    });
    foods.set(s.name, { ...food(s.name, 0, 0, 0, 0), ...recipePer100(parts, rawWeight(parts)), kind: 'recipe', prep: s.prep });
  }
  return { foods, items, batches: [] };
}
const input = (o: Partial<PlanInput> = {}): PlanInput => ({ id: 'w', start: '2026-06-01', days: 7, cook: '2026-05-31', meals: MEALS, outs: new Set(), out: { kcal: 1300, protein: 50, net_carbs: 120, fat: 65 }, dishes: 3, pins: [], targetOf: () => target, style, ctx: world(), cfg, ...o });
const dates = Array.from({ length: 7 }, (_, i) => addDays('2026-06-01', i));
const boxes = (w: WeekPlan) => w.plan.slots.filter((s) => s.box);
/** The pot of every dish weighed. */
function cookAll(w: WeekPlan, ctx: Ctx): { w: WeekPlan; ctx: Ctx } {
  const batches: Batch[] = w.plan.dishes.map((d) => ({ id: `b-${d.recipe_id}`, recipe_id: d.recipe_id, cooked_on: w.cook_date, cooked_weight_g: d.portions * 600, per100: { ...ctx.foods.get(d.recipe_id)!, kcal: 120, protein: 10, net_carbs: 12, fat: 3 }, finished_at: null }));
  return { ctx: { ...ctx, batches }, w: { ...w, plan: { ...w.plan, dishes: w.plan.dishes.map((d) => ({ ...d, batch_id: `b-${d.recipe_id}` })) } } };
}
const refitIn = (ctx: Ctx, today: string, entries: Entry[]): RefitInput => ({ today, ctx, entries, targetOf: () => target, style, cfg });

describe('starter dishes', () => {
  it('never cooks a breakfast or a salad as a big dish', () => {
    expect(canBatch(food('Oats', 1, 1, 1, 1, { kind: 'recipe', prep: { freezes: false, fridge_days: 2, meal: 'breakfast', batch: false } }))).toBe(false);
    expect(canBatch(food('Own stew', 1, 1, 1, 1, { kind: 'recipe' }))).toBe(true);
    const c = world();
    const id = STARTERS[0].name;
    c.foods.set(id, { ...c.foods.get(id)!, prep: { ...STARTERS[0].prep, batch: false } });
    const w = planWeek(input({ ctx: c, pins: [id] }))!;
    expect(w.plan.dishes.length).toBeGreaterThan(0);
    expect(w.plan.dishes.some((x) => x.recipe_id === id)).toBe(false);
  });

  it('use foods that are in the shipped list, and their portion fits a macro target', () => {
    for (const s of STARTERS) {
      for (const [id] of s.items) { expect(usda.has(id), `${s.name} ${id}`).toBe(true); expect(INGREDIENT_NAMES[id]).toBeTruthy(); }
      const parts = s.items.map(([id, grams]) => { const r = usda.get(id)!; return { food: food('x', Number(r[2]), Number(r[3]), Number(r[4]), Number(r[5])), grams }; });
      const p = recipePer100(parts, 100), k = 728 / p.kcal!;
      expect(p.protein! * k, s.name).toBeGreaterThan(44);
      expect(p.fat! * k, s.name).toBeLessThan(21);
    }
  });
});

describe('planning a week', () => {
  const w = planWeek(input())!;
  it('puts every lunch and dinner in a box and every day in the calorie range with enough protein', () => {
    expect(boxes(w)).toHaveLength(14);
    expect(w.plan.dishes.reduce((a, d) => a + d.portions, 0)).toBe(14);
    for (const d of dates) {
      const m = planDay(d, w.plan, world());
      expect(m.kcal, d).toBeGreaterThanOrEqual(target.kcal_low); expect(m.kcal, d).toBeLessThanOrEqual(target.kcal_high);
      expect(m.protein, d).toBeGreaterThanOrEqual(target.protein_floor);
    }
  });
  it('keeps the first days in the fridge, freezes the rest, and never repeats a dish within a day', () => {
    for (const s of boxes(w)) {
      expect(s.box!.store).toBe(storeFor(world().foods.get(s.box!.recipe_id)!, s.date, w.cook_date, 3));
      if (s.date > '2026-06-03') expect(s.box!.store).toBe('freezer');
    }
    for (const d of dates) { const ids = boxes(w).filter((s) => s.date === d).map((s) => s.box!.recipe_id); expect(new Set(ids).size).toBe(ids.length); }
  });
  it('plans from what you eat, without raw meat, soft drinks, estimates or takeaway', () => {
    const used = new Set(w.plan.slots.flatMap((s) => (s.items ?? []).map((i) => i.food_id)));
    for (const x of ['Soda', 'Gummies', 'Buns (estimate)', 'Chicken breast, raw', 'Kebab plate']) expect(used.has(x), x).toBe(false);
  });
  it('plans a fixed-size drink whole', () => {
    for (const i of w.plan.slots.flatMap((s) => s.items ?? [])) if (i.food_id === 'Protein drink') expect(i.grams).toBe(330);
  });
  it('fills a day around a meal out', () => {
    const x = planWeek(input({ outs: new Set(['2026-06-04|dinner']) }))!;
    expect(x.plan.slots.find((s) => s.id === '2026-06-04|dinner')!.kind).toBe('out');
    const m = planDay('2026-06-04', x.plan, world());
    expect(m.kcal).toBeLessThanOrEqual(target.kcal_high); expect(m.protein).toBeGreaterThanOrEqual(target.protein_floor);
    expect(boxes(x)).toHaveLength(13);
  });
  it('a dish that does not freeze is only planned while it keeps', () => {
    const x = planWeek(input({ pins: ['Oven chicken with potatoes'] }))!;
    const mine = boxes(x).filter((s) => s.box!.recipe_id === 'Oven chicken with potatoes');
    expect(mine.length).toBe(3);
    for (const s of mine) expect(s.date <= '2026-06-03').toBe(true);
    // Alone: the meals it can't reach are filled with foods instead.
    const only = planWeek(input({ dishes: 1, ctx: world(['Oven chicken with potatoes']) }))!;
    expect(boxes(only)).toHaveLength(3);
    expect(only.plan.slots.find((s) => s.id === '2026-06-05|lunch')!.kind).toBe('food');
  });
  it('rice waits one day in the fridge, then only frozen', () => {
    const f = world().foods.get('Turkey pilaf')!;
    expect([storeFor(f, '2026-06-01', '2026-05-31', 3), storeFor(f, '2026-06-02', '2026-05-31', 3), storeFor(f, '2026-05-30', '2026-05-31', 3)]).toEqual(['fridge', 'freezer', null]);
  });
  it('cooks other dishes the week after', () => {
    const last = w.plan.dishes.map((d) => d.recipe_id);
    const next = planWeek(input({ last }))!.plan.dishes.map((d) => d.recipe_id);
    expect(next.some((id) => last.includes(id))).toBe(false);
  });
  it('works without recipes and without a log', () => {
    expect(planWeek(input({ ctx: world([]) }))!.plan.dishes).toEqual([]);
    const bare = planWeek(input({ style: eatingStyle([], MEALS.map((key) => ({ key }))) }))!;
    expect(boxes(bare)).toHaveLength(14);
    expect(bare.plan.slots.filter((s) => s.meal === 'breakfast').every((s) => s.kind === 'empty')).toBe(true);
    expect(planWeek(input({ targetOf: () => null }))).toBe(null);
  });
});

describe('meals out', () => {
  it('count as the middle of your big single meals, or a typical plate when there are few', () => {
    expect(typicalOut(log, target)).toMatchObject({ kcal: 1400, protein: 66, from: 4 });
    expect(typicalOut([], target)).toMatchObject({ kcal: 1150, from: 0 });
  });
  it('a box you no longer need is a spare once cooked, or not cooked at all before that', () => {
    const ctx = world(), w = planWeek(input())!;
    const raw = setOut(w, '2026-06-05|dinner', w.plan.out, refitIn(ctx, '2026-05-30', []));
    expect(raw.plan.spare).toHaveLength(0);
    expect(raw.plan.dishes.reduce((a, d) => a + d.portions, 0)).toBe(13);
    const c = cookAll(w, ctx), out = setOut(c.w, '2026-06-05|dinner', w.plan.out, refitIn(c.ctx, '2026-06-02', []));
    expect(out.plan.spare).toHaveLength(1);
    const back = setOut(out, '2026-06-05|dinner', null, refitIn(c.ctx, '2026-06-02', []));
    expect(back.plan.spare).toHaveLength(0);
    expect(back.plan.slots.find((s) => s.id === '2026-06-05|dinner')!.kind).toBe('dish');
  });
});

describe('when the week goes differently', () => {
  const c = cookAll(planWeek(input())!, world());
  const eat = (w: WeekPlan, ids: string[]) => {
    const entries: Entry[] = [], slots = w.plan.slots.map((s) => { if (!ids.includes(s.id)) return s; const es = entriesFor(s, w, c.ctx, '2026-06-01T12:00:00Z', () => `p${n++}`); entries.push(...es); return { ...s, entry_ids: es.map((e) => e.id) }; });
    return { w: { ...w, plan: { ...w.plan, slots } }, entries };
  };
  it('"Ate it" logs the portion from its pot, and deleting the entry undoes it', () => {
    const { w, entries } = eat(c.w, ['2026-06-01|lunch']);
    expect(entries[0]).toMatchObject({ grams: 600, kcal: 720, protein: 60, meal: 'lunch', date: '2026-06-01', batch_id: `b-${entries[0].food_id}` });
    const s = w.plan.slots.find((x) => x.id === '2026-06-01|lunch')!;
    expect(isDone(s, new Set(entries.map((e) => e.id)))).toBe(true);
    expect(isDone(s, new Set())).toBe(false);
  });
  it('a portion not eaten yesterday moves on: no box is lost or doubled', () => {
    const { w, entries } = eat(c.w, ['2026-06-01|lunch']);
    expect(drift(w, '2026-06-02', entries, c.ctx).boxes).toBe(1);
    const r = refit(w, refitIn(c.ctx, '2026-06-02', entries));
    const all = [...r.plan.slots.filter((s) => s.box && s.id !== '2026-06-01|lunch').map((s) => s.box!), ...r.plan.spare];
    const before = w.plan.slots.filter((s) => s.box && s.id !== '2026-06-01|lunch').map((s) => s.box!);
    expect(all.map((b) => b.recipe_id).sort()).toEqual(before.map((b) => b.recipe_id).sort());
    expect(r.plan.spare).toHaveLength(1);
    expect(drift(r, '2026-06-02', entries, c.ctx)).toEqual({ boxes: 0, kcal: 0 });
    // Nothing in the fridge is planned past its days.
    for (const s of r.plan.slots) if (s.box?.store === 'fridge') expect(s.date <= '2026-06-03').toBe(true);
  });
  it('fridge portions left too long are dropped, frozen ones stay', () => {
    const r = refit(c.w, refitIn(c.ctx, '2026-06-05', []));
    expect([...r.plan.spare, ...r.plan.slots.filter((s) => s.date >= '2026-06-05' && s.box).map((s) => s.box!)].every((b) => b.store === 'freezer')).toBe(true);
  });
  it('a big breakfast out of plan makes the rest of the day smaller; a coffee does not replace a meal', () => {
    const big = [entry('2026-06-02', 'breakfast', 'Kebab plate', 500)];
    expect(drift(c.w, '2026-06-02', big, c.ctx).kcal).toBeGreaterThan(300);
    const r = refit(c.w, refitIn(c.ctx, '2026-06-02', big));
    const rest = r.plan.slots.filter((s) => s.date === '2026-06-02');
    expect(rest.find((s) => s.meal === 'breakfast')!.kind).toBe('empty');
    expect(planDay('2026-06-02', r.plan, c.ctx).kcal + 1250).toBeLessThan(planDay('2026-06-02', c.w.plan, c.ctx).kcal + 500);
    expect(drift(r, '2026-06-02', big, c.ctx).kcal).toBe(0);
    const small = refit(c.w, refitIn(c.ctx, '2026-06-02', [entry('2026-06-02', 'lunch', 'Milk', 100)]));
    expect(small.plan.slots.find((s) => s.id === '2026-06-02|lunch')!.kind).toBe('dish');
  });
  it('a logged meal out counts against its estimate, not on top of it', () => {
    const w = planWeek(input({ outs: new Set(['2026-06-02|dinner']) }))!;
    expect(Math.abs(drift(w, '2026-06-02', [entry('2026-06-02', 'dinner', 'Kebab plate', 520)], c.ctx).kcal)).toBeLessThan(5);
  });
  it('a kept meal stays through a refit', () => {
    const id = '2026-06-04|breakfast', w = { ...c.w, plan: { ...c.w.plan, slots: c.w.plan.slots.map((s) => (s.id === id ? { ...s, locked: true, items: [{ food_id: 'Bread', grams: 77, serving_name: null, serving_qty: null }] } : s)) } };
    expect(refit(w, refitIn(c.ctx, '2026-06-02', [])).plan.slots.find((s) => s.id === id)!.items![0].grams).toBe(77);
  });
  it('another idea has none of the foods you turned down', () => {
    const s = c.w.plan.slots.find((x) => x.id === '2026-06-04|breakfast')!, no = s.items!.map((i) => i.food_id);
    const x = otherIdea(c.w, s.id, no, refitIn(c.ctx, '2026-06-02', []));
    if (x) { expect(x.plan.slots.find((y) => y.id === s.id)!.items!.some((i) => no.includes(i.food_id))).toBe(false); expect(x.plan.banned).toEqual(c.w.plan.banned); }
  });
  it('swaps only boxes that still keep', () => {
    const find = (id: string): Slot => c.w.plan.slots.find((s) => s.id === id)!;
    // Cooked: a fridge box can't move to Friday.
    expect(swapsFor(c.w, find('2026-06-02|lunch'), '2026-06-01', new Set(), c.ctx, cfg).every((s) => s.date <= '2026-06-03')).toBe(true);
    const a = find('2026-06-05|lunch'), b = swapsFor(c.w, a, '2026-06-01', new Set(), c.ctx, cfg).find((s) => s.date > '2026-06-05')!;
    const w = swapBoxes(c.w, a, b, c.ctx, cfg);
    expect(w.plan.slots.find((s) => s.id === a.id)!.box!.recipe_id).toBe(b.box!.recipe_id);
  });
  it('frozen portions left at the end feed the next plan, with their own weight', () => {
    const left = leftoverBoxes(c.w, '2026-06-08', new Set(), c.ctx);
    expect(left).toHaveLength(8);
    const next = planWeek(input({ start: '2026-06-08', cook: '2026-06-07', ctx: c.ctx, stock: left }))!;
    expect(boxes(next)).toHaveLength(14);
    expect(next.plan.dishes.reduce((a, d) => a + d.portions, 0)).toBe(6);
    const old = boxes(next).find((s) => s.box!.batch_id)!;
    expect(boxTotals(old.box!, next.plan, c.ctx)).toMatchObject({ grams: 600 });
  });
});

describe('shopping and which plan shows', () => {
  it('buys raw amounts for what is not cooked yet, then only what is left to eat', () => {
    const ctx = world(), w = planWeek(input())!;
    const list = planShopping(w, '2026-05-30', new Set(), ctx);
    expect(list.some((x) => x.aisle === 'meat' && x.grams > 500)).toBe(true);
    expect(list.find((x) => x.name.startsWith('Tomato products, canned'))?.aisle).toBe('cupboard');
    const c = cookAll(w, ctx), after = planShopping(c.w, '2026-06-03', new Set(), c.ctx);
    expect(after.every((x) => x.aisle === 'ready')).toBe(true);
  });
  it('shows the running plan, else the next one', () => {
    const a = planWeek(input())!, b = { ...a, id: 'b', start_date: '2026-06-08' };
    expect(currentPlan([a, b], '2026-06-03')!.id).toBe('w');
    expect(currentPlan([a, b], '2026-06-08')!.id).toBe('b');
    expect(currentPlan([b], '2026-06-03')!.id).toBe('b');
    expect(currentPlan([a], '2026-06-08')).toBe(null);
  });
});
