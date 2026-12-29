// Loads what Food and Today need (foods, recent entries, days, targets) and keeps a copy on the phone,
// so logging works without signal. Writes go through the outbox like every other screen.
import { useKept } from '../lib/keep';
import { useEffect, useState } from 'preact/hooks';
import { withGoodMaintenance } from '../rules/target';
import { supabase } from '../lib/supabase';
import { addDays, localDate } from '../lib/dates';
import { NUTRIENTS, type Food, type Entry, type NutritionDay, type Target, type RecipeItem, type Batch, partyFromEntries } from '../rules/nutrition';
import { uuid } from '../lib/dates';
import type { WeekPlan } from '../rules/weekplan';
import { save, withPending } from './outbox';
import { all } from './training';
import { dayId } from './body';

export interface FoodData {
  loadedAt: number;
  userId: string;
  foods: Food[];
  entries: Entry[];
  days: NutritionDay[];
  targets: Target[];
  recipeItems: RecipeItem[];
  /** Cooked pots from the last 60 days (finished ones included, for history). */
  batches: Batch[];
  /** Party days from the last 60 days; logged alcohol keeps them filled in. */
  parties: Party[];
  /** Planned weeks (week kitchen) from the last 60 days on. */
  weeks: WeekPlan[];
}
export interface Party { id: string; date: string; alcohol_g: number | null; est_kcal: number | null; note?: string | null }

const KEY = 'gym:food-cache';
const DAYS = 60;
const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
const nutrients = (x: Record<string, unknown>) => Object.fromEntries(NUTRIENTS.map((k) => [k, num(x[k])]));

export function cachedFood(): FoodData | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    // A copy from an older version with a different shape is ignored (it reloads from the database).
    return d && [d.foods, d.entries, d.days, d.targets].every(Array.isArray) ? { recipeItems: [], batches: [], parties: [], weeks: [], ...d } : null;
  } catch { return null; }
}
function store(d: FoodData) { localStorage.setItem(KEY, JSON.stringify(d)); }

const FOOD_COLS = 'id,kind,name,brand,barcode,source,source_ref,servings,favourite,prep,extra,' + NUTRIENTS.join(',');
const ENTRY_COLS = 'id,date,meal,eaten_at,food_id,batch_id,name,grams,serving_name,serving_qty,extra,' + NUTRIENTS.join(',');

export async function loadFood(): Promise<FoodData> {
  const sb = supabase!;
  const since = addDays(localDate(), -DAYS);
  const { data: u } = await sb.auth.getSession(); // on the phone, no request
  const [f, e, d, t, ri, rb, pd, wp] = await Promise.all([
    all((from, to) => sb.from('foods').select(FOOD_COLS).is('deleted_at', null).order('name').order('id').range(from, to)),
    all((from, to) => sb.from('food_entries').select(ENTRY_COLS).is('deleted_at', null).gte('date', since).order('date').order('id').range(from, to)),
    sb.from('nutrition_days').select('id,date,status,kcal,protein,carbs,fat,carbs_are_total,vague,creatine,source').is('deleted_at', null).gte('date', since).order('date').limit(1000),
    sb.from('nutrition_targets').select('id,start_date,kcal,kcal_low,kcal_high,protein,protein_floor,net_carbs,fat,fat_low,fat_high,maintenance,reason').is('deleted_at', null).order('start_date').order('created_at').limit(500),
    sb.from('recipe_items').select('id,recipe_id,food_id,grams,position').is('deleted_at', null).order('position').limit(5000),
    sb.from('recipe_batches').select('id,recipe_id,cooked_on,cooked_weight_g,per100,finished_at').is('deleted_at', null).gte('cooked_on', since).order('cooked_on').limit(1000),
    sb.from('party_days').select('id,date,alcohol_g,est_kcal,note').is('deleted_at', null).gte('date', since).order('date').limit(1000),
    sb.from('week_plans').select('id,start_date,days,cook_date,plan').is('deleted_at', null).gte('start_date', since).order('start_date').order('created_at').limit(100),
  ]);
  for (const x of [d, t, ri, rb, pd, wp]) if (x.error) throw new Error(x.error.message);
  const out: FoodData = {
    loadedAt: Date.now(),
    userId: u.session?.user.id ?? '',
    foods: (f as unknown as Record<string, unknown>[]).map((x) => ({ ...x, ...nutrients(x), servings: (x.servings as Food['servings']) ?? [] }) as Food),
    entries: (e as unknown as Record<string, unknown>[]).map((x) => ({ ...x, ...nutrients(x), grams: num(x.grams), serving_qty: num(x.serving_qty) }) as Entry),
    days: (d.data ?? []).map((x) => ({ ...x, kcal: num(x.kcal), protein: num(x.protein), carbs: num(x.carbs), fat: num(x.fat) }) as NutritionDay),
    targets: withGoodMaintenance((t.data ?? []) as Target[]),
    recipeItems: (ri.data ?? []).map((x) => ({ ...x, grams: Number(x.grams) })) as RecipeItem[],
    batches: (rb.data ?? []).map((x) => ({ ...x, cooked_weight_g: Number(x.cooked_weight_g) })) as Batch[],
    parties: (pd.data ?? []).map((x) => ({ ...x, alcohol_g: num(x.alcohol_g), est_kcal: num(x.est_kcal) })) as Party[],
    weeks: (wp.data ?? []) as WeekPlan[],
  };
  // Unsent changes from this phone (offline, or a reload that lands before the outbox is sent) stay visible:
  // new rows are kept, edits win over the database's older copy and deleted rows stay gone.
  out.foods = withPending('foods', out.foods).sort((a, b) => a.name.localeCompare(b.name));
  out.entries = withPending('food_entries', out.entries);
  out.days = withPending('nutrition_days', out.days).sort((a, b) => a.date.localeCompare(b.date));
  out.targets = withPending('nutrition_targets', out.targets).sort((a, b) => a.start_date.localeCompare(b.start_date));
  out.recipeItems = withPending('recipe_items', out.recipeItems);
  out.batches = withPending('recipe_batches', out.batches);
  out.parties = withPending('party_days', out.parties, (x) => ({ id: x.id as string, date: x.date as string, alcohol_g: (x.alcohol_g as number) ?? null, est_kcal: (x.est_kcal as number) ?? null, note: null }));
  out.weeks = withPending('week_plans', out.weeks);
  store(out);
  return out;
}

/** Food data from the phone's copy first, then fresh from the database. */
export function useFood(): [FoodData | null, string, (d: FoodData) => void] {
  const [d, setFresh, setD] = useKept<FoodData>(cachedFood);
  const [err, setErr] = useState('');
  const reload = () => { loadFood().then((x) => { setFresh(x); setErr(''); }).catch((e) => setErr(navigator.onLine ? e.message : 'Offline: using the copy on this phone.')); };
  useEffect(() => {
    reload();
    const onShow = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);
  const update = (x: FoodData) => { store(x); setD(x); };
  return [d, err, update];
}

// ---------------------------------------------------------------- writes

export function saveFood(d: FoodData, x: Food): FoodData {
  // The search-only fields are not columns.
  const { common: _c, alt: _a, ...f } = x;
  save('foods', { ...f });
  return { ...d, foods: [...d.foods.filter((x) => x.id !== f.id), f].sort((a, b) => a.name.localeCompare(b.name)) };
}

/**
 * Makes sure a food picked from the USDA list (id "usda:<fdcId>") or scanned from Open Food Facts
 * (id "off:<barcode>") is one of your foods, so it shows in
 * recents and can be favourited. Returns the data and the food's own id.
 */
export function ensureOwnCopy(d: FoodData, f: Food): [FoodData, Food] {
  if (!f.id.startsWith('usda:') && !f.id.startsWith('off:')) return [d, f];
  const have = d.foods.find((x) => (x.source === f.source && x.source_ref === f.source_ref) || (f.barcode && x.barcode === f.barcode));
  if (have) return [d, have];
  const copy: Food = { ...f, id: crypto.randomUUID() };
  return [saveFood(d, copy), copy];
}

export function saveEntry(d: FoodData, e: Entry): FoodData {
  save('food_entries', { ...e });
  const old = d.entries.find((x) => x.id === e.id);
  let out = { ...d, entries: [...d.entries.filter((x) => x.id !== e.id), e] };
  if (old && old.date !== e.date) out = syncParty(out, old.date);
  return syncParty(out, e.date);
}

export function deleteEntry(d: FoodData, id: string): FoodData {
  const e = d.entries.find((x) => x.id === id)!;
  save('food_entries', { ...e, deleted_at: new Date().toISOString() });
  return syncParty({ ...d, entries: d.entries.filter((x) => x.id !== id) }, e.date);
}

/**
 * Alcohol logged as food makes the day a party day: the party row (made here if missing) gets the
 * logged alcohol and the day's calories. A party day you marked yourself gets its calories once you
 * log food that day. Party rows are never removed here.
 */
export function syncParty(d: FoodData, date: string): FoodData {
  const es = d.entries.filter((x) => x.date === date);
  const p = partyFromEntries(es);
  const old = d.parties.find((x) => x.date === date);
  if (!old && p.alcohol_g <= 0) return d;
  if (old && !es.length) return d;
  const row: Party = { ...(old ?? { id: uuid(), date, note: null }), alcohol_g: p.alcohol_g > 0 ? p.alcohol_g : old?.alcohol_g ?? null, est_kcal: p.kcal };
  if (old && old.alcohol_g === row.alcohol_g && old.est_kcal === row.est_kcal) return d;
  save('party_days', { id: row.id, date: row.date, alcohol_g: row.alcohol_g, est_kcal: row.est_kcal });
  return { ...d, parties: [...d.parties.filter((x) => x.id !== row.id), row] };
}

/** Copies entries (a meal or a whole day) onto a date. */
export function copyInto(d: FoodData, copies: Entry[]): FoodData {
  let out = d;
  for (const e of copies) { save('food_entries', { ...e }); out = { ...out, entries: [...out.entries, e] }; }
  return copies.length ? syncParty(out, copies[0].date) : out;
}

/** Writes the day row (one per date, same id as the database would give it). */
export async function saveDay(d: FoodData, date: string, changes: Partial<NutritionDay>): Promise<FoodData> {
  const old = d.days.find((x) => x.date === date);
  const id = old?.id ?? (await dayId(d.userId, date));
  const row: NutritionDay = old
    ? { ...old, ...changes }
    : { id, date, status: null, kcal: null, protein: null, carbs: null, fat: null, carbs_are_total: false, vague: false, creatine: null, source: 'app', ...changes };
  save('nutrition_days', { ...row });
  return { ...d, days: [...d.days.filter((x) => x.date !== date), row].sort((a, b) => a.date.localeCompare(b.date)) };
}

/**
 * Saves a recipe: the recipe row (a food of kind "recipe", per-100 g from its latest cook) and its
 * ingredient list. Ingredients that were removed are soft-deleted.
 */
export function saveRecipe(d: FoodData, recipe: Food, items: RecipeItem[]): FoodData {
  let out = saveFood(d, recipe);
  const keepIds = new Set(items.map((i) => i.id));
  for (const old of d.recipeItems.filter((i) => i.recipe_id === recipe.id && !keepIds.has(i.id))) {
    save('recipe_items', { ...old, deleted_at: new Date().toISOString() });
  }
  for (const i of items) save('recipe_items', { ...i });
  out = { ...out, recipeItems: [...out.recipeItems.filter((i) => i.recipe_id !== recipe.id), ...items] };
  return out;
}

/** A new target row (targets are never edited: each change is a new row with its reason). */
export function saveTarget(d: FoodData, t: Target): FoodData {
  save('nutrition_targets', { ...t });
  return { ...d, targets: [...d.targets, t].sort((a, b) => a.start_date.localeCompare(b.start_date)) };
}

export function saveBatch(d: FoodData, b: Batch): FoodData {
  save('recipe_batches', { ...b });
  return { ...d, batches: [...d.batches.filter((x) => x.id !== b.id), b].sort((a, c) => a.cooked_on.localeCompare(c.cooked_on)) };
}

export function saveWeek(d: FoodData, w: WeekPlan): FoodData {
  save('week_plans', { ...w });
  return { ...d, weeks: [...d.weeks.filter((x) => x.id !== w.id), w] };
}

export function deleteWeek(d: FoodData, id: string): FoodData {
  const w = d.weeks.find((x) => x.id === id);
  if (w) save('week_plans', { ...w, deleted_at: new Date().toISOString() });
  return { ...d, weeks: d.weeks.filter((x) => x.id !== id) };
}

/** Hides a recipe everywhere. What you ate from it stays in the log; its pots go too. */
export function deleteRecipe(d: FoodData, id: string): FoodData {
  const r = d.foods.find((x) => x.id === id);
  if (r) save('foods', { ...r, deleted_at: new Date().toISOString() });
  return { ...d, foods: d.foods.filter((x) => x.id !== id) };
}
