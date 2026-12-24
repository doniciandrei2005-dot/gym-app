// Week kitchen (idea 136): plans a week of meals from your own foods and recipes. Pure functions, no database.
// - One big cook: lunches and dinners at home are boxes of a few dishes. The first days' boxes stay in the fridge, the rest
//   is frozen (USDA FSIS: leftovers 3 to 4 days in the fridge; cooked rice one day, UK FSA).
// - Meals out are marked ahead and count as a typical meal out of yours; the rest of that day is filled around them.
// - Breakfasts and snacks come from the foods you eat, in your usual amounts (rules/gap.ts), against the day's target.
import { scale, rawWeight, recipePer100, type Batch, type Entry, type Food, type Nutrients, type RecipeItem, type Target, type Totals } from './nutrition';
import { closeGap, gapLoss, type Goal, type Style } from './gap';
import { addDays } from '../lib/dates';

export interface PlanItem { food_id: string; grams: number; serving_name: string | null; serving_qty: number | null }
export interface Macros { kcal: number; protein: number; net_carbs: number; fat: number }
export type Store = 'fridge' | 'freezer';
/** One portion of a dish. batch_id: the pot it came from once cooked in an earlier plan; null = this plan's cook. */
export interface Box { recipe_id: string; batch_id: string | null; grams: number | null; store: Store; cooked_on: string }
export interface Slot {
  id: string; date: string; meal: string;
  /** dish = a box, food = foods to eat as they are, out = a meal out, empty = nothing found for it. */
  kind: 'dish' | 'food' | 'out' | 'empty';
  box?: Box; items?: PlanItem[]; out?: Macros; locked?: boolean;
  /** The log entries "Ate it" made. */
  entry_ids?: string[];
}
export interface PlanDish { recipe_id: string; portions: number; batch_id: string | null }
export interface PlanBody {
  slots: Slot[]; dishes: PlanDish[]; portion_kcal: number; out: Macros;
  /** Foods ticked on the shopping list. */
  got: string[];
  /** Foods never to plan. */
  banned: string[];
  /** Portions without a meal: used by the next refit or the next plan. */
  spare: Box[];
  /** Calories outside the plan already counted by the last refit of that day. */
  fit?: { date: string; kcal: number };
}
export interface WeekPlan { id: string; start_date: string; days: number; cook_date: string; plan: PlanBody }

export interface Ctx { foods: Map<string, Food>; items: RecipeItem[]; batches: Batch[] }
export interface WeekCfg { dishShare: number; dishes: number; fridgeDays: number; dishMeals: string[] }

const ZERO: Macros = { kcal: 0, protein: 0, net_carbs: 0, fat: 0 };
export const addM = (a: Macros, b: Macros): Macros => ({ kcal: a.kcal + b.kcal, protein: a.protein + b.protein, net_carbs: a.net_carbs + b.net_carbs, fat: a.fat + b.fat });
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);

// ---------------------------------------------------------------- dishes

export interface Dish { recipe: Food; items: { food: Food; grams: number }[]; raw: number; per100: Nutrients; kcal: number }

/** A recipe with its raw ingredients, or null when it can't be planned (no ingredients, or no calories in them). */
export function dishOf(recipeId: string, ctx: Ctx): Dish | null {
  const recipe = ctx.foods.get(recipeId);
  if (!recipe || recipe.kind !== 'recipe') return null;
  const items = ctx.items.filter((i) => i.recipe_id === recipeId && ctx.foods.has(i.food_id)).sort((a, b) => a.position - b.position).map((i) => ({ food: ctx.foods.get(i.food_id)!, grams: i.grams }));
  const raw = rawWeight(items);
  if (!raw) return null;
  const per100 = recipePer100(items, raw);
  const kcal = scale(per100, raw).kcal;
  return kcal > 0 ? { recipe, items, raw, per100, kcal } : null;
}

/** Breakfasts, salads and dishes best eaten at once are never picked for the big cook. */
export const canBatch = (f: Food) => f.prep?.batch !== false;

const prepOf = (f: Food, fridgeDays: number) => ({ freezes: f.prep?.freezes ?? true, days: Math.min(4, Math.max(1, f.prep?.fridge_days ?? fridgeDays)) });

/** Where a box for `date` waits after a cook on `cook`: the fridge while it keeps, else the freezer; null = it can't. */
export function storeFor(f: Food, date: string, cook: string, fridgeDays: number): Store | null {
  const n = dayDiff(date, cook), p = prepOf(f, fridgeDays);
  return n < 0 ? null : n <= p.days ? 'fridge' : p.freezes ? 'freezer' : null;
}

/** Raw grams of each ingredient for this many portions, rounded to what a kitchen scale is used for. */
export function cookAmounts(d: Dish, portions: number, portionKcal: number): { food: Food; grams: number }[] {
  const f = (portions * portionKcal) / d.kcal;
  return d.items.map((i) => {
    const g = i.grams * f, step = g >= 1000 ? 50 : g >= 200 ? 25 : g >= 50 ? 10 : g >= 10 ? 5 : 1;
    return { food: i.food, grams: Math.max(step, Math.round(g / step) * step) };
  });
}

/** What a box holds: the pot's own values once it is cooked, else the raw ingredients' share. */
export function boxTotals(b: Box, plan: PlanBody, ctx: Ctx): { t: Totals; grams: number; batch: Batch | null } | null {
  const own = plan.dishes.find((x) => x.recipe_id === b.recipe_id);
  const batch = ctx.batches.find((x) => x.id === (b.batch_id ?? own?.batch_id)) ?? null;
  if (batch) {
    const grams = b.grams ?? Math.round(batch.cooked_weight_g / Math.max(1, own?.portions ?? 1));
    return { t: scale(batch.per100, grams), grams, batch };
  }
  const d = dishOf(b.recipe_id, ctx);
  if (!d) return null;
  const grams = Math.round((d.raw * plan.portion_kcal) / d.kcal);
  return { t: scale(d.per100, grams), grams, batch: null };
}

export function slotMacros(s: Slot, plan: PlanBody, ctx: Ctx): Macros {
  if (s.kind === 'out') return s.out ?? plan.out;
  if (s.kind === 'dish' && s.box) { const x = boxTotals(s.box, plan, ctx); return x ? pick(x.t) : ZERO; }
  return (s.items ?? []).reduce((a, i) => { const f = ctx.foods.get(i.food_id); return f ? addM(a, pick(scale(f, i.grams))) : a; }, ZERO);
}
const pick = (t: Totals): Macros => ({ kcal: t.kcal, protein: t.protein, net_carbs: t.net_carbs, fat: t.fat });

export const planDay = (date: string, plan: PlanBody, ctx: Ctx): Macros => plan.slots.filter((s) => s.date === date).reduce((a, s) => addM(a, slotMacros(s, plan, ctx)), ZERO);

// ---------------------------------------------------------------- meals out

/**
 * What a meal out counts as: the middle of your single big meals (one entry of 35% or more of a day's calories) in the
 * log. Fewer than 3 of those: 45% of a day's calories, as a typical restaurant plate (15% protein, 40% carbs, 45% fat).
 */
export function typicalOut(entries: Entry[], target: Pick<Target, 'kcal'>): Macros & { from: number } {
  const big = entries.filter((e) => e.kcal >= target.kcal * 0.35);
  const mid = (k: keyof Macros) => { const s = big.map((e) => Number(e[k]) || 0).sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  if (big.length >= 3) return { kcal: Math.round(mid('kcal') / 50) * 50, protein: Math.round(mid('protein')), net_carbs: Math.round(mid('net_carbs')), fat: Math.round(mid('fat')), from: big.length };
  return { ...outOf(Math.round((target.kcal * 0.45) / 50) * 50), from: 0 };
}
export const outOf = (kcal: number, like?: Macros): Macros => like && like.kcal > 0
  ? { kcal, protein: Math.round((like.protein * kcal) / like.kcal), net_carbs: Math.round((like.net_carbs * kcal) / like.kcal), fat: Math.round((like.fat * kcal) / like.kcal) }
  : { kcal, protein: Math.round((kcal * 0.15) / 4), net_carbs: Math.round((kcal * 0.4) / 4), fat: Math.round((kcal * 0.45) / 9) };

// ---------------------------------------------------------------- filling a day

const goalOf = (t: Target, eaten: Macros, part = 1): Goal => {
  const left = (g: number | null, x: number) => (g == null ? null : Math.max(0, (g - x) * part));
  return {
    kcal: Math.max(0, (t.kcal - eaten.kcal) * part), protein: Math.max(0, (t.protein - eaten.protein) * part), proteinFloor: t.protein_floor - eaten.protein,
    carbs: left(t.net_carbs, eaten.net_carbs), fat: left(t.fat, eaten.fat), fatMax: null,
  };
};
/** How far a whole day is from its target. Under the protein minimum or outside the calorie range costs extra. */
export function dayLoss(m: Macros, t: Target): number {
  return gapLoss(m, { kcal: t.kcal, protein: t.protein, proteinFloor: 1, carbs: t.net_carbs, fat: t.fat, fatMax: null })
    + (m.protein < t.protein_floor ? 0.3 : 0) + (m.kcal > t.kcal_high || m.kcal < t.kcal_low ? 0.3 : 0);
}

/**
 * The foods to plan with. Left out: banned ones, and anything that is a whole meal on its own (over a third of a day,
 * such as takeaway), one-off estimates, raw meat, and sweets and soft drinks (no protein, fat or fibre, or
 * under 6% of their calories from protein): those are yours to add.
 * What you always have in the same amount (a bottle, a pack) is planned whole. Snacks are hardly ever logged as snacks, so any food you eat can be one, breakfast foods first.
 */
export function planStyle(st: Style, foods: Map<string, Food>, banned: string[], dayKcal: number): Style {
  const no = new Set(banned), out: Style['foods'] = new Map();
  for (const [id, s] of st.foods) {
    const f = foods.get(id);
    if (!f || no.has(id) || f.kind !== 'food' || (f.alcohol_g ?? 0) > 0 || scale(f, s.median).kcal > dayKcal * 0.3) continue;
    if (/\bestimate\b/i.test(f.name) || (/\braw\b/i.test(f.name) && MEAT.test(f.name)) || ((f.protein ?? 0) < 0.5 && (f.fat ?? 0) < 0.5 && !((f.fibre ?? 0) > 0))) continue;
    if ((f.kcal ?? 0) >= 250 && (f.protein ?? 0) * 4 < (f.kcal ?? 0) * 0.06) continue;
    const all = Object.values(s.meals).reduce((a, b) => a + b, 0), morning = s.meals.breakfast ?? 0;
    out.set(id, { ...s, whole: s.lo === s.hi && s.days >= 2, meals: MEAT.test(f.name) ? s.meals : { ...s.meals, snacks: Math.max(s.meals.snacks ?? 0, morning + 0.3 * (all - morning)) } });
  }
  return { ...st, foods: out };
}

/** Fills the open meals of one day. `used`: how often each food is already in the week, so it doesn't repeat every day. */
export function fillDay(open: Slot[], fixed: Macros, target: Target, st: Style, foods: Food[], used: Map<string, number>): Slot[] {
  const byId = new Map(foods.map((f) => [f.id, f]));
  const share = (s: Slot) => Math.max(0.12, st.mealShare[s.meal] ?? 0);
  // A short log: foods eaten once count too at the meal they were eaten, else the same two or three would come back every day.
  const minDays = [...st.foods.values()].filter((s) => s.days >= 2).length < 20 ? 1 : 2;
  type Try = { slots: Slot[]; m: Macros; cost: number };
  let best: Try | null = null;
  const go = (i: number, slots: Slot[], m: Macros, rep: number) => {
    if (i === open.length) {
      const cost = dayLoss(m, target) + rep;
      if (!best || cost < best.cost) best = { slots, m, cost };
      return;
    }
    const s = open[i], rest = open.slice(i).reduce((a, x) => a + share(x), 0);
    const today = new Set(slots.flatMap((x) => (x.items ?? []).map((y) => y.food_id)));
    const style: Style = { ...st, foods: new Map([...st.foods].filter(([id]) => !today.has(id))) };
    // Many open meals: only the best idea for the first ones, so it stays quick on a phone.
    const wide = open.length - i <= 2 ? 6 : 1;
    const plans = closeGap(foods, style, goalOf(target, m, share(s) / rest), s.meal, { max: wide, candidates: 24, minDays });
    if (!plans.length) { go(i + 1, [...slots, { ...s, kind: 'empty', items: undefined }], m, rep); return; }
    for (const p of plans) {
      const r = p.items.reduce((a, x) => a + 0.03 * (used.get(x.food.id) ?? 0), 0);
      go(i + 1, [...slots, { ...s, kind: 'food', items: p.items.map((x) => ({ food_id: x.food.id, grams: x.grams, serving_name: x.serving_name, serving_qty: x.serving_qty })) }],
        p.items.reduce((a, x) => addM(a, pick(scale(byId.get(x.food.id)!, x.grams))), m), rep + r);
    }
  };
  go(0, [], fixed, 0);
  const out = (best as Try | null)?.slots ?? open;
  for (const s of out) for (const i of s.items ?? []) used.set(i.food_id, (used.get(i.food_id) ?? 0) + 1);
  return out;
}

// ---------------------------------------------------------------- the plan

export interface PlanInput {
  id: string; start: string; days: number; cook: string; meals: string[];
  /** Meals out, "date|meal". */
  outs: Set<string>; out: Macros;
  /** How many dishes, and the ones you asked for. */
  dishes: number; pins: string[];
  targetOf: (date: string) => Target | null;
  style: Style; ctx: Ctx; cfg: WeekCfg;
  /** Dishes of the last plan (used less) and portions still in the freezer (used first). */
  last?: string[]; stock?: Box[]; banned?: string[];
}

/** Which dishes to cook: yours first, then the ones whose portion fits the target best, not last week's, not twice the same main ingredient. */
export function pickDishes(pool: Dish[], n: number, pins: string[], portionKcal: number, t: Target, last: string[]): Dish[] {
  const out = pins.map((id) => pool.find((d) => d.recipe.id === id)).filter((d): d is Dish => !!d).slice(0, n);
  const share = portionKcal / t.kcal;
  const goal: Goal = { kcal: portionKcal, protein: t.protein * share, proteinFloor: 1, carbs: t.net_carbs == null ? null : t.net_carbs * share, fat: t.fat == null ? null : t.fat * share, fatMax: null };
  const cost = (d: Dish) => {
    let c = gapLoss(pick(scale(d.per100, (d.raw * portionKcal) / d.kcal)), goal);
    if (last.includes(d.recipe.id)) c += 0.5;
    if (out.some((o) => o.items[0].food.id === d.items[0].food.id)) c += 0.3;
    // Only the first days can take a dish that doesn't freeze: one of those is enough.
    if (d.recipe.prep?.freezes === false && out.some((o) => o.recipe.prep?.freezes === false)) c += 1;
    return c;
  };
  while (out.length < n) {
    const left = pool.filter((d) => !out.includes(d));
    if (!left.length) break;
    out.push(left.sort((a, b) => cost(a) - cost(b) || a.recipe.name.localeCompare(b.recipe.name))[0]);
  }
  return out;
}

/** Hands out boxes to meals in day order: what keeps shortest first, not the same dish twice a day if it can be helped. */
function giveBoxes(slots: Slot[], boxes: { box: Box; ok: (date: string) => Store | null; until: number }[], taken: Slot[]): { slots: Slot[]; left: Box[] } {
  const left = [...boxes], done: Slot[] = [];
  for (const s of slots) {
    const sameDay = new Set([...taken, ...done].filter((x) => x.date === s.date && x.box).map((x) => x.box!.recipe_id));
    const prev = done[done.length - 1]?.box?.recipe_id;
    const count = (id: string) => left.filter((x) => x.box.recipe_id === id).length;
    const fits = left.map((x, i) => ({ x, i, store: x.ok(s.date) })).filter((c) => c.store)
      .sort((a, b) => Number(sameDay.has(a.x.box.recipe_id)) - Number(sameDay.has(b.x.box.recipe_id)) || a.x.until - b.x.until
        || count(b.x.box.recipe_id) - count(a.x.box.recipe_id) || Number(a.x.box.recipe_id === prev) - Number(b.x.box.recipe_id === prev) || a.i - b.i);
    if (!fits.length) { done.push({ ...s, kind: 'empty', box: undefined }); continue; }
    left.splice(fits[0].i, 1);
    done.push({ ...s, kind: 'dish', items: undefined, box: { ...fits[0].x.box, store: fits[0].store! } });
  }
  return { slots: done, left: left.map((x) => x.box) };
}

export function planWeek(p: PlanInput): WeekPlan | null {
  const dates = Array.from({ length: p.days }, (_, i) => addDays(p.start, i));
  const t0 = p.targetOf(p.start);
  if (!t0) return null;
  const portion = Math.round((t0.kcal * p.cfg.dishShare) / 10) * 10;
  const slots: Slot[] = dates.flatMap((date) => p.meals.map((meal): Slot => ({ id: `${date}|${meal}`, date, meal, kind: p.outs.has(`${date}|${meal}`) ? 'out' : 'empty' })));
  const wantBox = slots.filter((s) => s.kind === 'empty' && p.cfg.dishMeals.includes(s.meal));

  // Portions from the freezer first.
  const stock = (p.stock ?? []).filter((b) => b.store === 'freezer');
  const fromStock = stock.length ? giveBoxes(wantBox.slice(-stock.length), stock.map((box) => ({ box, until: 99, ok: () => 'freezer' as Store })), []) : { slots: [] as Slot[], left: [] as Box[] };
  const toCook = wantBox.filter((s) => !fromStock.slots.some((x) => x.id === s.id) && s.date >= p.cook);

  const pool = p.ctx.items.length ? [...new Set(p.ctx.items.map((i) => i.recipe_id))].map((id) => dishOf(id, p.ctx)).filter((d): d is Dish => !!d && canBatch(d.recipe)) : [];
  const n = Math.min(p.dishes, Math.max(1, Math.floor(toCook.length / 2)));
  const dishes = toCook.length ? pickDishes(pool, n, p.pins, portion, t0, p.last ?? []) : [];
  // Portions per dish. A dish that doesn't freeze: at most one for each day it keeps.
  const quota = new Map(dishes.map((d) => [d.recipe.id, 0]));
  const cap = (d: Dish) => (prepOf(d.recipe, p.cfg.fridgeDays).freezes ? Infinity : new Set(toCook.filter((s) => storeFor(d.recipe, s.date, p.cook, p.cfg.fridgeDays)).map((s) => s.date)).size);
  for (let i = 0; i < toCook.length; i++) {
    const d = dishes.filter((x) => quota.get(x.recipe.id)! < cap(x)).sort((a, b) => quota.get(a.recipe.id)! - quota.get(b.recipe.id)!)[0];
    if (!d) break;
    quota.set(d.recipe.id, quota.get(d.recipe.id)! + 1);
  }
  const boxes = dishes.flatMap((d) => Array.from({ length: quota.get(d.recipe.id)! }, () => {
    const pr = prepOf(d.recipe, p.cfg.fridgeDays);
    return { box: { recipe_id: d.recipe.id, batch_id: null, grams: null, store: 'fridge' as Store, cooked_on: p.cook }, until: pr.freezes ? 9 : pr.days, ok: (date: string) => storeFor(d.recipe, date, p.cook, p.cfg.fridgeDays) };
  }));
  const given = giveBoxes(toCook, boxes, fromStock.slots);

  const plan: PlanBody = {
    slots: slots.map((s) => given.slots.find((x) => x.id === s.id) ?? fromStock.slots.find((x) => x.id === s.id) ?? s),
    dishes: [], portion_kcal: portion, out: p.out, got: [], banned: p.banned ?? [], spare: fromStock.left,
  };
  plan.dishes = dishes.map((d) => ({ recipe_id: d.recipe.id, portions: given.slots.filter((s) => s.box?.recipe_id === d.recipe.id).length, batch_id: null })).filter((d) => d.portions > 0);
  plan.slots = fillSlots(plan, dates, p.targetOf, p.style, p.ctx, () => false);
  return { id: p.id, start_date: p.start, days: p.days, cook_date: p.cook, plan };
}

/** Fills every meal that is neither a box, nor out, nor kept. `eaten` replaces the planned value of a day's logged part. */
function fillSlots(plan: PlanBody, dates: string[], targetOf: (d: string) => Target | null, style: Style, ctx: Ctx, keep: (s: Slot) => boolean, eaten?: (date: string) => Macros | null): Slot[] {
  const foods = [...ctx.foods.values()];
  const used = new Map<string, number>();
  const stays = (s: Slot) => s.kind === 'dish' || s.kind === 'out' || !!s.locked || keep(s) || !dates.includes(s.date);
  for (const s of plan.slots) if (stays(s)) for (const i of s.items ?? []) used.set(i.food_id, (used.get(i.food_id) ?? 0) + 1);
  const out = new Map(plan.slots.map((s) => [s.id, s]));
  for (const date of dates) {
    const t = targetOf(date);
    if (!t) continue;
    const day = plan.slots.filter((s) => s.date === date), open = day.filter((s) => !stays(s));
    if (!open.length) continue;
    const log = eaten?.(date) ?? null;
    // With a log for the day, what was eaten counts as logged; only the kept meals still to come are added.
    const fixed = day.filter((s) => stays(s) && !(log && keep(s))).reduce((a, s) => addM(a, slotMacros(s, plan, ctx)), log ?? ZERO);
    for (const s of fillDay(open, fixed, t, planStyle(style, ctx.foods, plan.banned, t.kcal), foods, used)) out.set(s.id, s);
  }
  return plan.slots.map((s) => out.get(s.id)!);
}

// ---------------------------------------------------------------- living with the plan

/** A meal is done while the entries "Ate it" made are still in the log (deleting them undoes it). */
export const isDone = (s: Slot, entryIds: Set<string>) => (s.entry_ids ?? []).some((id) => entryIds.has(id));

export interface RefitInput { today: string; ctx: Ctx; entries: Entry[]; targetOf: (d: string) => Target | null; style: Style; cfg: WeekCfg }

/** Entries that aren't from the plan. */
const extras = (w: WeekPlan, date: string, entries: Entry[]) => { const mine = new Set(w.plan.slots.flatMap((s) => s.entry_ids ?? [])); return entries.filter((e) => e.date === date && !mine.has(e.id)); };

/** Today's meals that something else was logged for: at least half the planned calories (a coffee doesn't replace breakfast). */
export function replacedToday(w: WeekPlan, today: string, entries: Entry[], ctx: Ctx): Set<string> {
  const ex = extras(w, today, entries), ids = new Set(entries.map((e) => e.id)), out = new Set<string>();
  for (const s of w.plan.slots) {
    if (s.date !== today || isDone(s, ids)) continue;
    const kcal = ex.filter((e) => e.meal === s.meal).reduce((a, e) => a + e.kcal, 0);
    if (kcal >= Math.max(150, slotMacros(s, w.plan, ctx).kcal / 2)) out.add(s.id);
  }
  return out;
}

/** What went differently: portions from earlier days not eaten, and today's calories against the plan (a logged meal out counts against its estimate). */
export function drift(w: WeekPlan, today: string, entries: Entry[], ctx: Ctx): { boxes: number; kcal: number } {
  const ids = new Set(entries.map((e) => e.id));
  const cooked = (b: Box) => !!b.batch_id || !!w.plan.dishes.find((d) => d.recipe_id === b.recipe_id)?.batch_id;
  const boxes = w.plan.slots.filter((s) => s.date < today && s.box && cooked(s.box) && !isDone(s, ids)).length;
  if (today < w.start_date || today >= addDays(w.start_date, w.days)) return { boxes, kcal: 0 };
  const rep = replacedToday(w, today, entries, ctx);
  const planned = w.plan.slots.filter((s) => rep.has(s.id)).reduce((a, s) => a + slotMacros(s, w.plan, ctx).kcal, 0);
  const seen = w.plan.fit?.date === today ? w.plan.fit.kcal : 0;
  return { boxes, kcal: Math.round(extras(w, today, entries).reduce((a, e) => a + e.kcal, 0) - planned - seen) };
}

/**
 * Fits the rest of the week again: boxes that weren't eaten move to later meals (fridge ones first, while they keep),
 * and today's open meals are filled around what is already logged. Eaten, locked and past meals stay.
 */
export function refit(w: WeekPlan, r: RefitInput): WeekPlan {
  const ids = new Set(r.entries.map((e) => e.id)), rep = replacedToday(w, r.today, r.entries, r.ctx);
  const done = (s: Slot) => isDone(s, ids);
  const over = (s: Slot) => !done(s) && (s.date < r.today || rep.has(s.id));
  // An own dish still to be cooked has nothing to move: those boxes are just not needed.
  const cooked = (b: Box) => !!b.batch_id || !!w.plan.dishes.find((d) => d.recipe_id === b.recipe_id)?.batch_id;
  const free: Box[] = [...w.plan.spare, ...w.plan.slots.filter((s) => s.box && over(s) && cooked(s.box)).map((s) => s.box!)];
  const dates = Array.from({ length: w.days }, (_, i) => addDays(w.start_date, i)).filter((d) => d >= r.today);
  const ahead = w.plan.slots.filter((s) => s.date >= r.today && s.box && !done(s) && !over(s) && !s.locked);
  const okFor = (b: Box) => (date: string): Store | null => {
    const f = r.ctx.foods.get(b.recipe_id);
    if (!f) return null;
    if (cooked(b)) return b.store === 'freezer' ? 'freezer' : dayDiff(date, b.cooked_on) <= prepOf(f, r.cfg.fridgeDays).days && dayDiff(date, b.cooked_on) >= 0 ? 'fridge' : null;
    return storeFor(f, date, b.cooked_on, r.cfg.fridgeDays);
  };
  const boxes = [...free, ...ahead.map((s) => s.box!)].map((box) => {
    const f = r.ctx.foods.get(box.recipe_id);
    const until = box.store === 'freezer' && cooked(box) ? 99 : dayDiff(addDays(box.cooked_on, f ? prepOf(f, r.cfg.fridgeDays).days : 0), r.today);
    return { box, until, ok: okFor(box) };
  });
  const kept = w.plan.slots.filter((s) => !ahead.includes(s) && !over(s));
  const given = giveBoxes(ahead, boxes, kept);
  // Left over: still good (fridge within its days, or frozen) stays as a spare portion; the rest is past its days.
  const spare = given.left.filter((b) => cooked(b) && okFor(b)(r.today));
  const plan: PlanBody = { ...w.plan, spare, slots: w.plan.slots.map((s) => given.slots.find((x) => x.id === s.id) ?? (over(s) && (s.box ? s.date === r.today || cooked(s.box) : s.date === r.today && s.kind === 'food') ? { ...s, kind: 'empty', box: undefined, items: undefined } : s)) };
  // Dishes not cooked yet: portions follow the boxes still needed.
  plan.dishes = plan.dishes.map((d) => (d.batch_id ? d : { ...d, portions: plan.slots.filter((s) => s.box && !s.box.batch_id && s.box.recipe_id === d.recipe_id).length })).filter((d) => d.portions > 0);
  plan.slots = fillSlots(plan, dates, r.targetOf, r.style, r.ctx, (s) => done(s) || over(s), loggedOn(r));
  plan.fit = { date: r.today, kcal: drift({ ...w, plan: { ...plan, fit: undefined } }, r.today, r.entries, r.ctx).kcal };
  return { ...w, plan };
}

const loggedOn = (r: RefitInput) => { const xs = r.entries.filter((e) => e.date === r.today); return (date: string) => (date === r.today && xs.length ? xs.reduce((a, e) => addM(a, { kcal: e.kcal, protein: e.protein, net_carbs: e.net_carbs, fat: e.fat }), ZERO) : null); };

/** Turns a meal into a meal out (`out`), or back into one at home (null): a spare portion if there is one, else foods. */
export function setOut(w: WeekPlan, slotId: string, out: Macros | null, r: RefitInput): WeekPlan {
  const s = w.plan.slots.find((x) => x.id === slotId)!;
  const cooked = (b: Box) => !!b.batch_id || !!w.plan.dishes.find((d) => d.recipe_id === b.recipe_id)?.batch_id;
  let spare = w.plan.spare, next: Slot;
  if (out) {
    if (s.box && cooked(s.box)) spare = [...spare, s.box];
    next = { ...s, kind: 'out', out, box: undefined, items: undefined, locked: undefined };
  } else {
    const i = spare.findIndex((b) => moved(w, b, s.date, r.ctx, r.cfg));
    next = i >= 0 ? { ...s, kind: 'dish', box: moved(w, spare[i], s.date, r.ctx, r.cfg)!, out: undefined } : { ...s, kind: 'empty', out: undefined };
    if (i >= 0) spare = spare.filter((_, j) => j !== i);
  }
  const plan: PlanBody = { ...w.plan, spare, slots: w.plan.slots.map((x) => (x.id === slotId ? next : x)) };
  plan.dishes = plan.dishes.map((d) => (d.batch_id ? d : { ...d, portions: plan.slots.filter((x) => x.box && !x.box.batch_id && x.box.recipe_id === d.recipe_id).length })).filter((d) => d.portions > 0);
  return refillDay({ ...w, plan }, s.date, r);
}

/** Fills one day's open meals again. */
export function refillDay(w: WeekPlan, date: string, r: RefitInput): WeekPlan {
  if (date < r.today) return w;
  const ids = new Set(r.entries.map((e) => e.id)), rep = replacedToday(w, r.today, r.entries, r.ctx);
  return { ...w, plan: { ...w.plan, slots: fillSlots(w.plan, [date], r.targetOf, r.style, r.ctx, (s) => isDone(s, ids) || rep.has(s.id), loggedOn(r)) } };
}

/** Another idea for one meal of foods: the rest of the day stays, `avoid` are the foods already seen. */
export function otherIdea(w: WeekPlan, slotId: string, avoid: string[], r: RefitInput): WeekPlan | null {
  const s = w.plan.slots.find((x) => x.id === slotId)!;
  const plan = { ...w.plan, banned: [...w.plan.banned, ...avoid], slots: w.plan.slots.map((x) => (x.id === slotId ? { ...x, locked: undefined } : x)) };
  const slots = fillSlots(plan, [s.date], r.targetOf, r.style, r.ctx, (x) => x.id !== slotId, undefined);
  const got = slots.find((x) => x.id === slotId)!;
  return got.kind === 'food' ? { ...w, plan: { ...w.plan, slots } } : null;
}

/** Portions of a finished or past plan that can still be eaten: spare and uneaten frozen boxes, tied to their pot. */
export function leftoverBoxes(w: WeekPlan, today: string, entryIds: Set<string>, ctx: Ctx): Box[] {
  const undone = w.plan.slots.filter((s) => s.box && s.date < today && !isDone(s, entryIds)).map((s) => s.box!);
  return [...w.plan.spare, ...undone].flatMap((b) => {
    if (b.store !== 'freezer') return [];
    const x = boxTotals(b, w.plan, ctx);
    return x?.batch ? [{ ...b, batch_id: x.batch.id, grams: x.grams }] : [];
  });
}

/** Other days' boxes this one can trade places with (both must still keep on the new day). */
export function swapsFor(w: WeekPlan, s: Slot, today: string, entryIds: Set<string>, ctx: Ctx, cfg: WeekCfg): Slot[] {
  if (!s.box) return [];
  return w.plan.slots.filter((x) => x.id !== s.id && x.box && x.date >= today && !isDone(x, entryIds) && x.box.recipe_id !== s.box!.recipe_id && moved(w, s.box!, x.date, ctx, cfg) && moved(w, x.box, s.date, ctx, cfg));
}
function moved(w: WeekPlan, b: Box, date: string, ctx: Ctx, cfg: WeekCfg): Box | null {
  const f = ctx.foods.get(b.recipe_id);
  if (!f) return null;
  const cooked = !!b.batch_id || !!w.plan.dishes.find((d) => d.recipe_id === b.recipe_id)?.batch_id;
  if (cooked && b.store === 'freezer') return date >= b.cooked_on ? b : null;
  const st = storeFor(f, date, b.cooked_on, cfg.fridgeDays);
  // Once cooked, a fridge box can't be planned past its days.
  return !st || (cooked && st === 'freezer') ? null : { ...b, store: st };
}
export function swapBoxes(w: WeekPlan, a: Slot, b: Slot, ctx: Ctx, cfg: WeekCfg): WeekPlan {
  const ba = moved(w, a.box!, b.date, ctx, cfg), bb = moved(w, b.box!, a.date, ctx, cfg);
  if (!ba || !bb) return w;
  return { ...w, plan: { ...w.plan, slots: w.plan.slots.map((s) => (s.id === a.id ? { ...s, box: bb } : s.id === b.id ? { ...s, box: ba } : s)) } };
}

/** The log entries for a planned meal. */
export function entriesFor(s: Slot, w: WeekPlan, ctx: Ctx, now: string, newId: () => string): Entry[] {
  const at = (i: number) => new Date(Date.parse(now) + i).toISOString();
  if (s.kind === 'dish' && s.box) {
    const x = boxTotals(s.box, w.plan, ctx), f = ctx.foods.get(s.box.recipe_id);
    return x && f ? [{ ...x.t, id: newId(), date: s.date, meal: s.meal, eaten_at: at(0), food_id: f.id, batch_id: x.batch?.id ?? null, name: f.name, grams: x.grams, serving_name: null, serving_qty: null }] : [];
  }
  return (s.items ?? []).flatMap((i, n) => {
    const f = ctx.foods.get(i.food_id);
    return f ? [{ ...scale(f, i.grams), id: newId(), date: s.date, meal: s.meal, eaten_at: at(n), food_id: f.id, batch_id: null, name: f.name, grams: i.grams, serving_name: i.serving_name, serving_qty: i.serving_qty }] : [];
  });
}

// ---------------------------------------------------------------- shopping

export type Aisle = 'meat' | 'veg' | 'cupboard' | 'ready';
export interface ShopRow { food_id: string; name: string; grams: number; aisle: Aisle; /** "3 × 1 bottle" when every use was in the same serving. */ servings: string | null }

/** Tap water in the USDA list: in soups, never on the shopping list. */
const WATER = '173647';
const MEAT = /\b(chicken|beef|pork|turkey|lamb|veal|rabbit|fish|salmon|tuna|cod|trout|mackerel|tilapia|herring|mussels|shrimp|ham|bacon|sausage)/i;
const VEG = /\b(onions?|peppers?|carrots?|potato(es)?|tomatoes|mushrooms?|squash|zucchini|garlic|celery|spinach|cabbage|broccoli|cauliflower|lettuce|cucumber|apples?|bananas?|lemons?|leeks?|eggplant|aubergine|celeriac|parsnips?|beetroot|sprouts|green beans|asparagus|kale|cabbage|rocket|radishes|fennel|avocado|ginger|peas|pears?|peach(es)?|plums?|mango|pineapple|kiwis?|oranges?|parsley|dill|coriander, fresh|basil)\b/i;
export const aisleOf = (name: string): Aisle => (/canned|powder|dried|dry\b/i.test(name) ? 'cupboard' : MEAT.test(name) ? 'meat' : VEG.test(name) ? 'veg' : 'cupboard');

/** Everything the plan still needs: raw ingredients of dishes not cooked yet, and foods of meals still to come. */
export function planShopping(w: WeekPlan, today: string, entryIds: Set<string>, ctx: Ctx): ShopRow[] {
  const by = new Map<string, ShopRow & { q: number; s: string | null; mixed: boolean }>();
  const add = (f: Food, grams: number, aisle: Aisle, s: string | null, q: number) => {
    const r = by.get(f.id);
    if (!r) { by.set(f.id, { food_id: f.id, name: f.name, grams, aisle, servings: null, q, s, mixed: s === null }); return; }
    r.grams += grams; r.q += q; if (r.s !== s) r.mixed = true;
  };
  for (const d of w.plan.dishes) {
    const dish = d.batch_id ? null : dishOf(d.recipe_id, ctx);
    if (dish) for (const i of cookAmounts(dish, d.portions, w.plan.portion_kcal)) if (i.food.source_ref !== WATER) add(i.food, i.grams, aisleOf(i.food.name), null, 0);
  }
  for (const s of w.plan.slots) {
    if (s.kind !== 'food' || s.date < today || isDone(s, entryIds)) continue;
    for (const i of s.items ?? []) { const f = ctx.foods.get(i.food_id); if (f) add(f, i.grams, 'ready', i.serving_name, i.serving_qty ?? 0); }
  }
  const order: Aisle[] = ['meat', 'veg', 'cupboard', 'ready'];
  return [...by.values()].map(({ q, s, mixed, ...r }) => ({ ...r, grams: Math.round(r.grams), servings: !mixed && s ? `${Math.round(q * 10) / 10} × ${s}` : null }))
    .sort((a, b) => order.indexOf(a.aisle) - order.indexOf(b.aisle) || b.grams - a.grams);
}

/** The plan to show: the one running today, else the next one, else none. The newest wins when two overlap. */
export function currentPlan(plans: WeekPlan[], today: string): WeekPlan | null {
  const alive = plans.filter((w) => addDays(w.start_date, w.days) > today);
  const on = alive.filter((w) => w.start_date <= today);
  const xs = (on.length ? on : alive).sort((a, b) => a.start_date.localeCompare(b.start_date));
  return (on.length ? xs[xs.length - 1] : xs[0]) ?? null;
}
