// Food rules: pure functions, no database. Numbers come from settings and the target table.
import type { Settings } from '../config/defaults';
import { addDays, localDate } from '../lib/dates';
import type { MicroKey } from './micros';

export const NUTRIENTS = ['kcal', 'protein', 'net_carbs', 'fat', 'fibre', 'sugar', 'salt', 'sat_fat', 'alcohol_g'] as const;
export type Nutrient = (typeof NUTRIENTS)[number];
export type Nutrients = Record<Nutrient, number | null>;
/** Nutrients where the four main ones are always known (entries and scaled amounts). */
export type Totals = Nutrients & { kcal: number; protein: number; net_carbs: number; fat: number };

export interface Serving { name: string; grams: number }
/** How a cooked recipe keeps (week kitchen). */
export type MealType = 'breakfast' | 'main' | 'soup' | 'salad' | 'snack' | 'side';
export interface Prep {
  freezes: boolean; fridge_days: number; how?: string;
  meal?: MealType; /** Portions the ingredient amounts make. */ portions?: number;
  /** false: not a dish for the big cook (a breakfast, a salad, or best eaten at once). */ batch?: boolean;
}
export interface Food extends Nutrients {
  id: string; kind: 'food' | 'recipe'; name: string; brand: string | null; barcode: string | null;
  source: 'own' | 'off' | 'usda' | 'import'; source_ref?: string | null; servings: Serving[]; favourite: boolean;
  prep?: Prep | null;
  /** What it is as a drink (idea 150): mg of caffeine per 100 g, and whether its grams count as fluid. Unset: rules/intake guesses. */
  extra?: FoodExtra | null;
  /** Search only, never saved: place in the everyday list (data/commonfoods) and other words it is found by. */
  common?: number; alt?: string;
}
export interface FoodExtra { caffeine?: number | null; drink?: boolean; /** You said its odd-looking values are right (idea 153). */ ok?: boolean; /** Looked up once in Open Food Facts. */ checked?: boolean;
  /** Vitamins, minerals and fatty acids per 100 g from its label (rules/micros). */ micros?: Partial<Record<MicroKey, number>>;
  /** Its label was looked up for them. */ microsChecked?: boolean;
  /** The generic food it borrows the rest from: a code you chose, or none. Unset: the closest by name. */ like?: number | 'none' | null;
  /** A pill or powder with only what its label lists. */ supplement?: boolean }
export interface Entry extends Totals {
  id: string; date: string; meal: string; eaten_at: string | null; food_id: string | null; batch_id?: string | null;
  name: string; grams: number | null; serving_name: string | null; serving_qty: number | null;
  /** The generic food you chose for its vitamins (entries without a food of their own). */
  extra?: { like?: number | 'none' | null } | null;
}
export type DayStatus = 'logged' | 'estimated' | 'partly';
export interface NutritionDay {
  id: string; date: string; status: DayStatus | null;
  kcal: number | null; protein: number | null; carbs: number | null; fat: number | null;
  carbs_are_total: boolean; vague: boolean; creatine: boolean | null; source: 'app' | 'import';
}
export interface Target {
  id: string; start_date: string; kcal: number; kcal_low: number; kcal_high: number;
  protein: number; protein_floor: number; net_carbs: number | null; fat: number | null;
  fat_low: number | null; fat_high: number | null; reason: string | null;
  /** Estimated maintenance when this target was set. */
  maintenance?: number | null;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Nutrients for `grams` of a food whose values are per 100 g. Optional nutrients stay null when unknown. */
export function scale(per100: Nutrients, grams: number): Totals {
  const out = {} as Totals;
  for (const k of NUTRIENTS) {
    const v = per100[k];
    (out as Nutrients)[k] = v === null || v === undefined ? (k === 'kcal' || k === 'protein' || k === 'net_carbs' || k === 'fat' ? 0 : null) : r1((Number(v) * grams) / 100);
  }
  // Salt is small: keep two decimals.
  if (per100.salt !== null && per100.salt !== undefined) out.salt = Math.round(Number(per100.salt) * grams) / 100;
  return out;
}

/** kcal from macros (4/4/9, alcohol from settings), used to sanity-check a typed food. */
export function kcalFromMacros(n: Pick<Nutrients, 'protein' | 'net_carbs' | 'fat' | 'alcohol_g' | 'fibre'>, alcoholKcalPerG: number): number {
  return Math.round(4 * (n.protein ?? 0) + 4 * (n.net_carbs ?? 0) + 2 * (n.fibre ?? 0) + 9 * (n.fat ?? 0) + alcoholKcalPerG * (n.alcohol_g ?? 0));
}

/** Grams for an amount typed in a unit: 'g' or the name of one of the food's servings. */
export function gramsFor(food: Pick<Food, 'servings'>, qty: number, unit: string): number {
  if (unit === 'g') return qty;
  const s = food.servings.find((x) => x.name === unit);
  return s ? qty * s.grams : qty;
}

/** The meal to preselect at this hour: the last meal whose start hour has passed. */
export function defaultMeal(hour: number, meals: Settings['nutrition']['meals']): string {
  let pick = meals[0]?.key ?? 'snacks';
  for (const m of meals) if (m.fromHour <= hour) pick = m.key;
  return pick;
}

/** The target in force on a date: the latest version starting on or before it (two on the same day: the later one in the list, which is the newer). */
export function targetFor(date: string, targets: Target[]): Target | null {
  let best: Target | null = null;
  for (const t of targets) if (t.start_date <= date && (!best || t.start_date >= best.start_date)) best = t;
  return best;
}

export interface DayTotals {
  kcal: number; protein: number; carbs: number; fat: number;
  fibre: number | null; sugar: number | null; salt: number | null; sat_fat: number | null; alcohol_g: number;
  /** Where the numbers come from: entries, a typed estimate, an imported total, or nothing. */
  basis: 'entries' | 'estimate' | 'import' | 'none';
  /** Final status: estimated / partly as marked; days with entries count as logged unless marked partly. */
  status: DayStatus | 'open' | 'empty';
  carbsAreTotal: boolean;
}

/** One day's totals. An estimate replaces entries; the vague switch adds settings.vagueUpliftPct. */
export function dayTotals(date: string, today: string, entries: Entry[], day: NutritionDay | null, s: Settings['nutrition']): DayTotals {
  const es = entries.filter((e) => e.date === date);
  if (day?.status === 'estimated' && day.kcal !== null) {
    const up = day.vague ? 1 + s.vagueUpliftPct / 100 : 1;
    return {
      kcal: Math.round(day.kcal * up), protein: day.protein ?? 0, carbs: day.carbs ?? 0, fat: day.fat ?? 0,
      fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: 0,
      basis: 'estimate', status: 'estimated', carbsAreTotal: day.carbs_are_total,
    };
  }
  if (!es.length && day && day.kcal !== null) {
    return {
      kcal: day.kcal, protein: day.protein ?? 0, carbs: day.carbs ?? 0, fat: day.fat ?? 0,
      fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: 0,
      basis: 'import', status: day.status ?? 'logged', carbsAreTotal: day.carbs_are_total,
    };
  }
  const sum = (k: Nutrient) => r1(es.reduce((a, e) => a + (Number(e[k]) || 0), 0));
  const sumOpt = (k: Nutrient) => (es.some((e) => e[k] !== null && e[k] !== undefined) ? sum(k) : null);
  const kcal = Math.round(sum('kcal'));
  // Finished days are whole. A past day that was never finished and is far too small (a couple of entries) is treated as meals missing.
  const status: DayTotals['status'] = !es.length ? 'empty' : day?.status === 'partly' ? 'partly' : day?.status === 'logged' ? 'logged'
    : date >= today ? 'open' : kcal < (s.unfinishedMinKcal ?? 0) ? 'partly' : 'logged';
  return {
    kcal, protein: sum('protein'), carbs: sum('net_carbs'), fat: sum('fat'),
    fibre: sumOpt('fibre'), sugar: sumOpt('sugar'), salt: sumOpt('salt'), sat_fat: sumOpt('sat_fat'), alcohol_g: sum('alcohol_g'),
    basis: es.length ? 'entries' : 'none', status, carbsAreTotal: false,
  };
}

/** A day whose totals are whole: logged (or finished) and estimated days. "Meals missing", in-progress and empty days are not. */
export const completeDay = (t: DayTotals) => t.status === 'logged' || t.status === 'estimated';

/** Calories and protein of each complete day before today (today too once it is finished), oldest first. */
export function intakeSeries(today: string, entries: Entry[], days: NutritionDay[], s: Settings['nutrition']) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const dates = [...new Set([...entries.map((e) => e.date), ...days.map((d) => d.date)])].filter((d) => d <= today).sort();
  return dates.map((date) => ({ date, t: dayTotals(date, today, entries, byDate.get(date) ?? null, s) }))
    .filter((r) => completeDay(r.t) && r.t.kcal > 0)
    .map((r) => ({ date: r.date, kcal: r.t.kcal, protein: r.t.protein }));
}

/** On target: logged day inside the kcal band and at or over the protein floor. Estimated days never count. */
export function onTarget(t: DayTotals, target: Target | null): boolean | null {
  if (!target || t.status === 'empty' || t.status === 'open' || t.status === 'partly') return null;
  if (t.status === 'estimated') return false;
  return t.kcal >= target.kcal_low && t.kcal <= target.kcal_high && t.protein >= target.protein_floor;
}

/** Average kcal and protein over the 7 days before `date` (not counting it), complete days only. */
export function weekAverage(date: string, today: string, entries: Entry[], days: NutritionDay[], s: Settings['nutrition']) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  let n = 0, kcal = 0, protein = 0, nm = 0, carbs = 0, fat = 0;
  for (let i = 1; i <= 7; i++) {
    const d = addDays(date, -i);
    const t = dayTotals(d, today, entries, byDate.get(d) ?? null, s);
    if (completeDay(t)) { n++; kcal += t.kcal; protein += t.protein; }
    // Carbs and fat only from days that have them (an estimated day is calories + protein only).
    if (t.status === 'logged' && t.basis !== 'estimate') { nm++; carbs += t.carbs; fat += t.fat; }
  }
  return n ? { n, kcal: Math.round(kcal / n), protein: Math.round(protein / n), carbs: nm ? Math.round(carbs / nm) : null, fat: nm ? Math.round(fat / nm) : null } : null;
}

/** Days in a row with creatine ticked, ending today (or yesterday, if today is not ticked yet). */
export function creatineStreak(today: string, days: NutritionDay[]): number {
  const on = new Set(days.filter((d) => d.creatine).map((d) => d.date));
  let d = on.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (on.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

/** Foods most recently eaten at this meal first, then other recent foods, then favourites. */
export function recentFoods(foods: Food[], entries: Entry[], meal: string, limit = 12): Food[] {
  const byId = new Map(foods.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const out: Food[] = [];
  const sorted = [...entries].sort((a, b) => (b.date + (b.eaten_at ?? '')).localeCompare(a.date + (a.eaten_at ?? '')));
  for (const pass of [true, false]) {
    for (const e of sorted) {
      if (!e.food_id || seen.has(e.food_id) || (pass && e.meal !== meal)) continue;
      const f = byId.get(e.food_id);
      if (f) { seen.add(f.id); out.push(f); }
      if (out.length >= limit) return out;
    }
  }
  for (const f of foods) if (f.favourite && !seen.has(f.id) && out.length < limit) { seen.add(f.id); out.push(f); }
  return out;
}

const PLAIN = new Set(['raw', 'cooked', 'boiled', 'whole', 'fresh']);
const PROCESSED = new Set(['dried', 'dry', 'dehydrated', 'powder', 'mix', 'flour', 'canned', 'frozen']);

/** Lower case without accents: "Brânză" finds "branza". */
export const plainText = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Words that say nothing about which food it is ("piept de pui la gratar"). */
const FILLER = new Set(['de', 'la', 'cu', 'din', 'si', 'in', 'of', 'with', 'and', 'the']);
const PUNCT = /[\s,()/;-]+/;

/**
 * Search: every word of the query must start a word of the name, brand or other names (Romanian for everyday foods);
 * when nothing does, a word inside another word counts too. Ranking: favourites, then everyday foods, then names that
 * start with the first word, whole-word matches, and shorter names.
 */
export function searchFoods(foods: Food[], q: string, limit = 30): Food[] {
  const all = plainText(q).split(PUNCT).filter(Boolean);
  const words = all.filter((w) => !FILLER.has(w)).length ? all.filter((w) => !FILLER.has(w)) : all;
  if (!words.length) return [];
  /** "eggs" finds "Egg", "potatoes" finds "Potato". */
  const forms = words.map((w) => [w, ...(w.length > 3 && w.endsWith('es') ? [w.slice(0, -2)] : []), ...(w.length > 3 && w.endsWith('s') ? [w.slice(0, -1)] : [])]);
  const rows = foods.map((f) => ({ f, text: plainText(`${f.name} ${f.brand ?? ''} ${f.alt ?? ''}`), name: plainText(f.name) })).map((r) => ({ ...r, tokens: r.text.split(PUNCT) }));
  let hits = rows.filter((r) => forms.every((ws) => ws.some((w) => r.tokens.some((t) => t.startsWith(w)))));
  if (!hits.length) hits = rows.filter((r) => words.every((w) => r.text.includes(w)));
  const score = ({ f, name, tokens }: (typeof rows)[number]) => {
    const own = name.split(PUNCT);
    const first = forms[0].some((w) => (f.common !== undefined ? tokens.some((t) => t.startsWith(w)) : name.startsWith(w)));
    let s = (f.favourite ? 1000 : 0) + (f.common !== undefined ? 80 : 0) + (first ? 100 : 0);
    s += 20 * forms.filter((ws) => ws.some((w) => tokens.includes(w) || tokens.includes(w + 's'))).length;
    // The food itself before foods that only contain it: "Rice, white" before "Pudding, rice".
    if (f.common !== undefined && forms[0].some((w) => own[0].startsWith(w))) s += 5;
    if (f.common !== undefined) return s - f.common / 100;
    // Plain foods first: "raw"/"cooked" up, dried or powdered forms down (unless asked for).
    if (own.some((t) => PLAIN.has(t))) s += 15;
    if (own.some((t) => PROCESSED.has(t) && !words.includes(t))) s -= 25;
    return s - name.length / 10;
  };
  return hits.map((r) => [score(r), r.f] as const).sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, f]) => f);
}

// ---------------------------------------------------------------- recipes

export interface RecipeItem { id: string; recipe_id: string; food_id: string; grams: number; position: number }
export interface Batch { id: string; recipe_id: string; cooked_on: string; cooked_weight_g: number; per100: Nutrients; finished_at: string | null }

/** Per-100 g values of a cooked pot: everything that went in, divided by what the pot weighs after cooking. */
export function recipePer100(items: { food: Nutrients; grams: number }[], cookedWeightG: number): Nutrients {
  const out = {} as Nutrients;
  for (const k of NUTRIENTS) {
    const known = items.filter((i) => i.food[k] !== null && i.food[k] !== undefined);
    const core = k === 'kcal' || k === 'protein' || k === 'net_carbs' || k === 'fat';
    if (!known.length && !core) { out[k] = null; continue; }
    const total = known.reduce((a, i) => a + (Number(i.food[k]) * i.grams) / 100, 0);
    out[k] = Math.round((total / cookedWeightG) * 100 * (k === 'salt' ? 100 : 10)) / (k === 'salt' ? 100 : 10);
  }
  return out;
}

/** Raw weight of all ingredients, the default cooked weight when nothing is lost in cooking (e.g. a shake). */
export const rawWeight = (items: { grams: number }[]) => items.reduce((a, i) => a + i.grams, 0);

/** Grams left in a pot: cooked weight minus what has been logged from it. */
export function batchLeft(b: Batch, entries: Entry[]): number {
  const eaten = entries.filter((e) => e.batch_id === b.id).reduce((a, e) => a + (e.grams ?? 0), 0);
  return Math.max(0, Math.round(b.cooked_weight_g - eaten));
}

// ---------------------------------------------------------------- copy, what fits, party days

/** Entries copied to another day (and meal, or each keeps its own), as new rows eaten now. */
export function copyEntries(src: Entry[], date: string, meal: string | null, now: string, newId: () => string): Entry[] {
  return src.map((e, i) => ({ ...e, id: newId(), date, meal: meal ?? e.meal, eaten_at: new Date(Date.parse(now) + i).toISOString() }));
}

/** Earlier days (newest first, within `days`) that have entries, optionally only in one meal. */
export function copySources(entries: Entry[], before: string, meal: string | null, days = 14): { date: string; entries: Entry[]; kcal: number }[] {
  const by = new Map<string, Entry[]>();
  for (const e of entries) {
    if (e.date >= before || (meal && e.meal !== meal)) continue;
    by.set(e.date, [...(by.get(e.date) ?? []), e]);
  }
  return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, days)
    .map(([date, es]) => ({ date, entries: es.sort((a, b) => (a.eaten_at ?? '').localeCompare(b.eaten_at ?? '')), kcal: r1(es.reduce((s, e) => s + e.kcal, 0)) }));
}

export interface Fit {
  food: Food; grams: number; serving_name: string | null; serving_qty: number | null;
  kcal: number; protein: number; net_carbs: number; fat: number;
  /** Share of the food's calories that go to macros still short (protein below the floor counts double). */
  score: number;
}

/** What is still open on a day against its target. Negative = over. Carbs and fat are null without a target. */
export interface MacrosLeft {
  kcal: number; protein: number; proteinFloor: number;
  carbs: number | null; fat: number | null;
  /** Fibre still to eat to reach the day's fibre target (idea 79); null or absent when unknown. */
  fibre?: number | null;
  /** Room under the fat ceiling (fat_high), null when there is none. */
  fatMax: number | null;
}

export function macrosLeft(t: { kcal: number; protein: number; carbs: number; fat: number }, target: Target): MacrosLeft {
  return {
    kcal: target.kcal - t.kcal,
    protein: target.protein - t.protein,
    proteinFloor: target.protein_floor - t.protein,
    carbs: target.net_carbs != null ? target.net_carbs - t.carbs : null,
    fat: target.fat != null ? target.fat - t.fat : null,
    fatMax: target.fat_high != null ? target.fat_high - t.fat : null,
  };
}

/** Calories of a portion that go to macros still short, as a share of its calories (0 to 2). */
export function fitScore(p: { kcal: number; protein: number; net_carbs: number; fat: number }, left: MacrosLeft): number {
  if (p.kcal <= 0) return 0;
  const use = (x: number, room: number | null) => (room == null ? 0 : Math.min(x, Math.max(0, room)));
  const proteinWeight = left.proteinFloor > 0 ? 2 : 1;
  const useful = proteinWeight * 4 * use(p.protein, left.protein) + 4 * use(p.net_carbs, left.carbs) + 9 * use(p.fat, left.fat);
  return Math.round((useful / p.kcal) * 100) / 100;
}

/**
 * Foods you've eaten recently, at the amount you last had, that fit in the calories left and
 * don't push fat past its ceiling. Ranked by how much of each food's calories go to what you
 * still need (protein, net carbs, fat against their targets; protein counts double while under
 * the floor). When nothing is short any more, the biggest that still fits comes first.
 */
export function whatFits(foods: Food[], entries: Entry[], left: MacrosLeft, limit = 6): Fit[] {
  if (left.kcal <= 0) return [];
  const byId = new Map(foods.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const out: Fit[] = [];
  const sorted = [...entries].sort((a, b) => (b.date + (b.eaten_at ?? '')).localeCompare(a.date + (a.eaten_at ?? '')));
  for (const e of sorted) {
    if (!e.food_id || !e.grams || seen.has(e.food_id)) continue;
    seen.add(e.food_id);
    const f = byId.get(e.food_id);
    if (!f || f.kind !== 'food' || f.kcal === null) continue;
    const t = scale(f as Nutrients, e.grams);
    if (t.kcal <= 0 || t.kcal > left.kcal) continue;
    if (left.fatMax != null && t.fat > Math.max(0, left.fatMax)) continue;
    out.push({ food: f, grams: e.grams, serving_name: e.serving_name, serving_qty: e.serving_qty, kcal: t.kcal, protein: t.protein, net_carbs: t.net_carbs, fat: t.fat, score: fitScore(t, left) });
  }
  out.sort((a, b) => b.score - a.score || b.kcal - a.kcal);
  return out.slice(0, limit);
}

/** What a day's logged food says about its party-day row: alcohol in grams and the day's calories. */
export function partyFromEntries(dayEntries: Entry[]): { alcohol_g: number; kcal: number } {
  return {
    alcohol_g: r1(dayEntries.reduce((s, e) => s + (e.alcohol_g ?? 0), 0)),
    kcal: Math.round(dayEntries.reduce((s, e) => s + e.kcal, 0)),
  };
}

/** The newest entry of a food (to repeat its amount), or undefined. */
export function lastPortion(entries: Entry[], foodId: string): Entry | undefined {
  let best: Entry | undefined;
  for (const e of entries) if (e.food_id === foodId && (!best || (e.date + (e.eaten_at ?? '')) > (best.date + (best.eaten_at ?? '')))) best = e;
  return best;
}

/** A new entry of `food` with the same amount as `last` (grams or servings), values from the food as it is now. */
export function repeatPortion(food: Food, last: Pick<Entry, 'grams' | 'serving_name' | 'serving_qty'>, date: string, meal: string, now: string, id: string): Entry | null {
  const grams = last.serving_name && last.serving_qty ? gramsFor(food, last.serving_qty, last.serving_name) : last.grams;
  if (!grams || grams <= 0) return null;
  return {
    ...scale(food as Nutrients, grams), id, date, meal, eaten_at: now, food_id: food.id, name: food.name,
    grams: r1(grams), serving_name: last.serving_name && last.serving_qty ? last.serving_name : null, serving_qty: last.serving_name && last.serving_qty ? last.serving_qty : null,
  };
}

/** One-tap amounts under the amount box: grams for weighed food, counts for servings. */
export function amountChips(unit: string): number[] {
  return unit === 'g' ? [50, 100, 150, 200, 250] : [0.5, 1, 2, 3];
}

// ---------------------------------------------------------------- when it was eaten (idea 154)

/** Middle of the times you logged each meal on the day itself, in minutes after midnight; else an hour into the meal's window. */
export function mealTimes(entries: Entry[], meals: { key: string; fromHour: number }[], today: string): Map<string, number> {
  const from = addDays(today, -60);
  return new Map(meals.map((m) => {
    const mins = entries.filter((e) => e.meal === m.key && e.date >= from && e.eaten_at && localDate(new Date(e.eaten_at)) === e.date)
      .map((e) => { const d = new Date(e.eaten_at!); return d.getHours() * 60 + d.getMinutes(); }).sort((a, b) => a - b);
    return [m.key, mins.length >= 3 ? mins[Math.floor(mins.length / 2)] : Math.min(m.fromHour + 1, 23) * 60];
  }));
}
export const atMinutes = (date: string, min: number) => new Date(`${date}T${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00`).toISOString();

/** The time to save with a food: now for a meal you are having now; the meal's usual time for another day, or for a
 *  meal of today whose usual time is 3 hours or more ago (breakfast typed in at night). `i` keeps the order. */
export function eatenAt(date: string, meal: string, now: Date, usual: Map<string, number>, i = 0): string {
  const u = usual.get(meal) ?? 12 * 60;
  const late = date === localDate(now) && now.getHours() * 60 + now.getMinutes() - u < 180;
  return new Date(Date.parse(late ? now.toISOString() : atMinutes(date, u)) + i).toISOString();
}

/** Minutes after midnight an entry was eaten; one stamped on another day than its own gets its meal's usual time. */
export function eatenMinutes(e: Pick<Entry, 'date' | 'meal' | 'eaten_at'>, usual: Map<string, number>): number | null {
  if (e.eaten_at) { const d = new Date(e.eaten_at); if (localDate(d) === e.date) return d.getHours() * 60 + d.getMinutes(); }
  return usual.get(e.meal) ?? null;
}

/** A real meal (not a snack) eaten from `hour` on, on that day: used to tick "Late meal" the morning after (idea 161). */
export function lateMeal(entries: Entry[], date: string, hour = 21, minKcal = 300): boolean {
  return entries.filter((e) => e.date === date && e.eaten_at && localDate(new Date(e.eaten_at)) === date && new Date(e.eaten_at).getHours() >= hour)
    .reduce((n, e) => n + (e.kcal ?? 0), 0) >= minKcal;
}
