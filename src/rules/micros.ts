// Vitamins, minerals and oils (fatty acids): what each logged food gives, a day's total, your usual intake against the
// European reference values, and how much of it is measured or borrowed from a similar food. Pure.
import { plainText, dayTotals, type Entry, type Food, type NutritionDay, type RecipeItem } from './nutrition';
import type { Settings } from '../config/defaults';
import { addDays } from '../lib/dates';

/** Order of the values in public/micros.json. ret = retinol (the part of vitamin A with an upper limit), lc = EPA + DHA in mg. */
export const MICRO_KEYS = ['a', 'c', 'd', 'e', 'k', 'b1', 'b2', 'b3', 'b6', 'b9', 'b12', 'chol', 'ca', 'p', 'mg', 'fe', 'zn', 'cu', 'se', 'kal', 'ret', 'sat', 'mufa', 'pufa', 'la', 'ala', 'lc'] as const;
export type MicroKey = (typeof MICRO_KEYS)[number];
export type Micros = Partial<Record<MicroKey, number>>;
export type MicroGroup = 'vitamins' | 'minerals' | 'oils';

export interface MicroDef { key: MicroKey; label: string; unit: string; group: MicroGroup; what: string; /** Digits shown. */ d?: number }
export const MICROS: MicroDef[] = [
  { key: 'a', label: 'Vitamin A', unit: 'µg', group: 'vitamins', what: 'Eyes, skin and defences. From liver, eggs and dairy, and from orange and dark green vegetables.' },
  { key: 'c', label: 'Vitamin C', unit: 'mg', group: 'vitamins', what: 'Tendons, skin and defences, and taking up iron from plants. Cooking loses some of it.' },
  { key: 'd', label: 'Vitamin D', unit: 'µg', group: 'vitamins', d: 1, what: 'Bones and muscle. Food alone rarely reaches the reference: your skin makes it from summer sun, very little in winter.' },
  { key: 'e', label: 'Vitamin E', unit: 'mg', group: 'vitamins', d: 1, what: 'Protects cell fats. From seeds, nuts and plant oils.' },
  { key: 'k', label: 'Vitamin K', unit: 'µg', group: 'vitamins', what: 'Blood clotting and bone. From green vegetables.' },
  { key: 'b1', label: 'Thiamin (B1)', unit: 'mg', group: 'vitamins', d: 1, what: 'Turns carbs into energy. From pork, whole grains, beans and seeds.' },
  { key: 'b2', label: 'Riboflavin (B2)', unit: 'mg', group: 'vitamins', d: 1, what: 'Energy use in every cell. From dairy, eggs and meat.' },
  { key: 'b3', label: 'Niacin (B3)', unit: 'mg', group: 'vitamins', what: 'Energy use in every cell. Your body also makes it from protein, which is counted here.' },
  { key: 'b6', label: 'Vitamin B6', unit: 'mg', group: 'vitamins', d: 1, what: 'Building and breaking down protein. From meat, fish, potatoes and bananas. Energy drinks add a lot.' },
  { key: 'b9', label: 'Folate (B9)', unit: 'µg', group: 'vitamins', what: 'Making new cells. From leafy greens, beans and liver.' },
  { key: 'b12', label: 'Vitamin B12', unit: 'µg', group: 'vitamins', d: 1, what: 'Blood and nerves. Only from animal foods: meat, fish, dairy and eggs.' },
  { key: 'chol', label: 'Choline', unit: 'mg', group: 'vitamins', what: 'Liver and nerve signals. From eggs, meat and fish.' },
  { key: 'ca', label: 'Calcium', unit: 'mg', group: 'minerals', what: 'Bones and muscle contraction. From dairy and some greens.' },
  { key: 'p', label: 'Phosphorus', unit: 'mg', group: 'minerals', what: 'Bones and energy. Comes along with protein.' },
  { key: 'mg', label: 'Magnesium', unit: 'mg', group: 'minerals', what: 'Muscle, nerves and energy. From seeds, nuts, beans and whole grains.' },
  { key: 'fe', label: 'Iron', unit: 'mg', group: 'minerals', d: 1, what: 'Carries oxygen. Iron from meat is taken up best; vitamin C helps with iron from plants.' },
  { key: 'zn', label: 'Zinc', unit: 'mg', group: 'minerals', d: 1, what: 'Growth, defences and hormones. From meat, cheese and seeds.' },
  { key: 'cu', label: 'Copper', unit: 'mg', group: 'minerals', d: 1, what: 'Iron use and connective tissue. From liver, nuts, seeds, beans and cocoa.' },
  { key: 'se', label: 'Selenium', unit: 'µg', group: 'minerals', what: 'Thyroid and defences. From fish, eggs and meat. European grain has less than the American values used here.' },
  { key: 'kal', label: 'Potassium', unit: 'mg', group: 'minerals', what: 'Fluid balance and blood pressure, against salt. From potatoes, beans, vegetables, fruit and dairy.' },
  { key: 'lc', label: 'Omega-3, EPA + DHA', unit: 'mg', group: 'oils', what: 'Heart and brain. Almost only from oily fish: about two portions a week cover it.' },
  { key: 'ala', label: 'Omega-3, plant (ALA)', unit: 'g', group: 'oils', d: 1, what: 'The omega-3 you must eat. From walnuts, flax, chia and rapeseed oil.' },
  { key: 'la', label: 'Omega-6 (linoleic)', unit: 'g', group: 'oils', d: 1, what: 'The other fat you must eat. From sunflower oil, seeds, nuts and poultry.' },
];
export const microDef = (k: MicroKey) => MICROS.find((m) => m.key === k)!;
export const fmtMicro = (v: number, m: Pick<MicroDef, 'd'>) => (v >= 100 ? Math.round(v).toLocaleString('en-GB') : v.toFixed(m.d ?? 0));

/**
 * Adult reference values per day, EFSA (PRI or AI): 2017 summary report, vitamin E and B12 2015, vitamin K 2017, fats 2010.
 * Thiamin 0.1 and niacin 1.6 mg per MJ, ALA 0.5% and linoleic acid 4% of energy, so these follow your calories. Zinc is for
 * a mixed diet (600 mg phytate). Calcium is 1000 mg up to age 24, then 950.
 */
export function microTargets(kcal: number, sex: 'male' | 'female', age: number | null): Record<string, number> {
  const f = sex === 'female', mj = kcal * 0.004184;
  return {
    a: f ? 650 : 750, c: f ? 95 : 110, d: 15, e: f ? 11 : 13, k: 70, b1: 0.1 * mj, b2: 1.6, b3: 1.6 * mj, b6: f ? 1.6 : 1.7, b9: 330, b12: 4, chol: 400,
    ca: age !== null && age >= 25 ? 950 : 1000, p: 550, mg: f ? 300 : 350, fe: f ? 16 : 11, zn: f ? 9.3 : 11.7, cu: f ? 1.3 : 1.6, se: 70, kal: 3500,
    lc: 250, ala: (kcal * 0.005) / 9, la: (kcal * 0.04) / 9,
  };
}
/** Most a day over the long run, EFSA upper levels (iron: safe level). Vitamin A's limit is for retinol only. */
export const MICRO_MAX: Partial<Record<MicroKey, number>> = { ret: 3000, d: 100, e: 300, b6: 12, ca: 2500, fe: 40, zn: 25, cu: 5, se: 255 };

// ---------------------------------------------------------------- the similar food

/** [code, name, kcal per 100 g, values in the order of MICRO_KEYS] */
export type LikeFood = [number, string, number, (number | null)[]];
export interface MicroData { usda: Record<string, (number | null)[]>; like: LikeFood[]; byCode: Map<number, LikeFood>; rules: [RegExp, number][] }

const SPLIT = /[^a-z0-9%]+/;
const STOP = new Set(['de', 'la', 'cu', 'din', 'si', 'in', 'of', 'with', 'and', 'the', 'estimate', 'homemade', 'raw', 'cooked', 'fresh', 'plain', 'pcs', 'for', 'or', 'very', 'little', 'made', 'commercially', 'prepared']);
const stem = (w: string) => (w.length > 4 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
const words = (t: string) => plainText(t).split(SPLIT).filter((w) => w.length > 2 && !STOP.has(w)).map(stem);

const memo = new WeakMap<MicroData, { names: string[][]; found: Map<string, LikeFood | null> }>();
/**
 * The generic food closest to a name: first the word rules (data/likefoods), then the generic food that shares the most
 * words, if its first word and at least half of the name match and its calories are in the same range. Null = none.
 */
export function findLike(name: string, kcal100: number | null, m: MicroData): LikeFood | null {
  const c = memo.get(m) ?? { names: m.like.map((l) => words(l[1])), found: new Map() };
  memo.set(m, c);
  const key = `${name}|${kcal100 === null ? '' : Math.round(kcal100)}`;
  if (c.found.has(key)) return c.found.get(key)!;
  const text = plainText(name);
  let best: LikeFood | null = null;
  for (const [re, code] of m.rules) if (re.test(text)) { if (!code) { c.found.set(key, null); return null; } best = m.byCode.get(code) ?? null; if (best) break; }
  if (!best) {
    const q = words(name);
    let top = 0;
    if (q.length) m.like.forEach((l, i) => {
      const w = c.names[i];
      if (!w.length || !q.includes(w[0])) return;
      const hits = q.filter((x) => w.includes(x)).length;
      if (hits * 2 < q.length) return;
      if (kcal100 !== null && kcal100 > 20 && (l[2] < kcal100 * 0.6 || l[2] > kcal100 * 1.67)) return;
      const score = hits * 10 - w.length;
      if (!best || score > top) { best = l; top = score; }
    });
  }
  c.found.set(key, best);
  return best;
}

/** Search of the generic foods, for choosing the match yourself. */
export function searchLike(q: string, m: MicroData, limit = 40): LikeFood[] {
  const ws = plainText(q).split(SPLIT).filter(Boolean).map(stem);
  if (!ws.length) return [];
  const rule = findLike(q, null, m);
  const hits = m.like.filter((l) => { const t = plainText(l[1]).split(SPLIT); return ws.every((w) => t.some((x) => x.startsWith(w))); })
    .sort((a, b) => Number(plainText(b[1]).startsWith(ws[0])) - Number(plainText(a[1]).startsWith(ws[0])) || a[1].length - b[1].length);
  return [...(rule && !hits.includes(rule) ? [rule] : []), ...hits].slice(0, limit);
}

// ---------------------------------------------------------------- what one entry gives

export interface MicroCtx {
  data: MicroData; foods: Map<string, Food>; items: Map<string, RecipeItem[]>;
  /** false: only measured values and labels, nothing borrowed. */
  estimate: boolean;
}
export interface Given {
  /** Amounts for the portion; a missing key is unknown. */
  v: Micros;
  /** Keys whose amount is borrowed from a similar food (in a recipe: some of it). */
  est: Set<MicroKey>;
  like: LikeFood | null;
}
const toMicros = (v: (number | null)[] | undefined): Micros => (v ? Object.fromEntries(MICRO_KEYS.flatMap((k, i) => (v[i] === null || v[i] === undefined ? [] : [[k, v[i]]]))) : {});

export function microCtx(data: MicroData, foods: Food[], items: RecipeItem[], estimate: boolean): MicroCtx {
  const by = new Map<string, RecipeItem[]>();
  for (const i of items) by.set(i.recipe_id, [...(by.get(i.recipe_id) ?? []), i]);
  return { data, foods: new Map(foods.map((f) => [f.id, f])), items: by, estimate };
}

/** The similar food in use: yours if you chose one, null if you said none fits, else the closest by name. */
export function likeOf(name: string, kcal100: number | null, chosen: number | 'none' | null | undefined, m: MicroData): LikeFood | null {
  if (chosen === 'none') return null;
  return (chosen && m.byCode.get(chosen)) || findLike(name, kcal100, m);
}

function given(name: string, grams: number | null, kcal: number, food: Food | undefined, chosen: number | 'none' | null | undefined, x: MicroCtx): Given {
  const v: Micros = {}, est = new Set<MicroKey>();
  if (grams) {
    const measured = { ...(food?.source === 'usda' && food.source_ref ? toMicros(x.data.usda[food.source_ref]) : {}), ...(food?.extra?.micros ?? {}) };
    for (const k of MICRO_KEYS) if (measured[k] !== undefined && measured[k] !== null) v[k] = (measured[k]! * grams) / 100;
  }
  // A supplement is only what its label says.
  if (food?.extra?.supplement) { for (const k of MICRO_KEYS) v[k] ??= 0; return { v, est, like: null }; }
  const kcal100 = food?.kcal ?? (grams ? (kcal * 100) / grams : null);
  const like = x.estimate && MICRO_KEYS.some((k) => v[k] === undefined) ? likeOf(name, kcal100, chosen, x.data) : null;
  if (like) {
    // By weight when it is about as rich (or a drink or vegetable, which have few calories anyway); else by calories,
    // so a portion without a weight, or with a wrong one, still gets its share.
    const r = grams ? (kcal * 100) / grams / Math.max(1, like[2]) : 0;
    const part = grams && (like[2] < 60 || (r >= 0.5 && r <= 2)) ? grams / 100 : like[2] > 0 ? kcal / like[2] : 0;
    MICRO_KEYS.forEach((k, i) => { if (v[k] === undefined && like[3][i] !== null) { v[k] = like[3][i]! * part; est.add(k); } });
  }
  return { v, est, like };
}

/** Vitamins, minerals and fatty acids in one logged entry. A recipe is the sum of its ingredients, for the calories eaten. */
export function entryMicros(e: Pick<Entry, 'name' | 'grams' | 'kcal' | 'food_id' | 'extra'>, x: MicroCtx): Given {
  const food = e.food_id ? x.foods.get(e.food_id) : undefined;
  const items = food?.kind === 'recipe' ? (x.items.get(food.id) ?? []).filter((i) => x.foods.has(i.food_id)) : [];
  if (items.length && !food?.extra?.like) {
    const total = items.reduce((a, i) => a + ((x.foods.get(i.food_id)!.kcal ?? 0) * i.grams) / 100, 0);
    if (total > 0) {
      const parts = items.map((i) => { const f = x.foods.get(i.food_id)!; return given(f.name, i.grams, ((f.kcal ?? 0) * i.grams) / 100, f, f.extra?.like, x); });
      const v: Micros = {}, est = new Set<MicroKey>();
      for (const k of MICRO_KEYS) {
        // Known when the ingredients that list it carry most of the calories.
        const known = parts.filter((p) => p.v[k] !== undefined);
        const share = items.reduce((a, i, n) => a + (parts[n].v[k] !== undefined ? ((x.foods.get(i.food_id)!.kcal ?? 0) * i.grams) / 100 : 0), 0) / total;
        if (!known.length || share < 0.7) continue;
        v[k] = (known.reduce((a, p) => a + p.v[k]!, 0) * e.kcal) / total;
        if (known.some((p) => p.est.has(k))) est.add(k);
      }
      return { v, est, like: null };
    }
  }
  return given(e.name, e.grams, e.kcal, food, food ? food.extra?.like : e.extra?.like, x);
}

// ---------------------------------------------------------------- a day and your usual intake

export interface MicroSum {
  total: number;
  /** Share of the calories from foods that say something about it (0-1). */
  known: number;
  /** Share of the amount that is borrowed from similar foods (0-1). */
  est: number;
  /** The part from things without calories (a supplement, water): never scaled up for unknown food. */
  fixed: number;
}
export type MicroDay = Record<MicroKey, MicroSum>;

/** Protein gives niacin too: about 1% of it is tryptophan, and 60 mg of that makes 1 mg (EFSA counts both). */
const niacin = (proteinG: number) => proteinG / 6;

export function microDay(entries: Entry[], x: MicroCtx): MicroDay {
  const kcal = entries.reduce((a, e) => a + Math.max(0, e.kcal), 0);
  const rows = entries.map((e) => ({ e, g: entryMicros(e, x) }));
  return Object.fromEntries(MICRO_KEYS.map((k) => {
    let total = 0, est = 0, covered = 0, fixed = 0;
    for (const { e, g } of rows) {
      if (g.v[k] === undefined) continue;
      const n = g.v[k]! + (k === 'b3' ? niacin(e.protein) : 0);
      total += n; covered += Math.max(0, e.kcal);
      if (e.kcal <= 0) fixed += n;
      if (g.est.has(k)) est += g.v[k]!;
    }
    return [k, { total, known: kcal > 0 ? covered / kcal : rows.some((r) => r.g.v[k] !== undefined) ? 1 : 0, est: total > 0 ? est / total : 0, fixed }];
  })) as MicroDay;
}

export type MicroStatus = 'ok' | 'near' | 'low' | 'high' | 'unknown';
export interface MicroLine { def: MicroDef; value: number | null; target: number; pct: number | null; est: number; known: number; days: number; status: MicroStatus; max: number | null }
/** Under this share of the reference counts as low; between it and the full amount, nearly there (own limits). */
export const LOW = 0.7;
/** A day counts for a nutrient when foods with this much of the calories say something about it (like the salt average). */
const ENOUGH = 0.7;
export const MIN_DAYS = 3;

const status = (v: number, target: number, over: boolean): MicroStatus => (over ? 'high' : v >= target ? 'ok' : v >= target * LOW ? 'near' : 'low');

/** One day against the reference. No verdict on a single day beyond the numbers; the average gives that. */
export function dayLines(day: MicroDay, targets: Record<string, number>): MicroLine[] {
  return MICROS.map((def) => lineOf(def, [day], targets, 1));
}
/** Average over whole logged days, each scaled up for the food that says nothing about the nutrient. */
export function averageLines(days: MicroDay[], targets: Record<string, number>): MicroLine[] {
  return MICROS.map((def) => lineOf(def, days, targets, MIN_DAYS));
}
function average(days: MicroDay[], k: MicroKey, scaleUp: boolean) {
  const ok = days.filter((d) => d[k].known >= (scaleUp ? ENOUGH : 0.0001));
  return { n: ok.length, value: ok.length ? ok.reduce((a, d) => a + (scaleUp ? (d[k].total - d[k].fixed) / d[k].known + d[k].fixed : d[k].total), 0) / ok.length : null, est: ok.length ? ok.reduce((a, d) => a + d[k].est, 0) / ok.length : 0, known: ok.length ? ok.reduce((a, d) => a + d[k].known, 0) / ok.length : 0 };
}
function lineOf(def: MicroDef, days: MicroDay[], targets: Record<string, number>, min: number): MicroLine {
  const a = average(days, def.key, min > 1), target = targets[def.key];
  const limitKey: MicroKey = def.key === 'a' ? 'ret' : def.key;
  const max = MICRO_MAX[limitKey] ?? null;
  const top = def.key === 'a' ? average(days, 'ret', min > 1).value : a.value;
  const value = a.n >= min ? a.value : null;
  return { def, value, target, pct: value === null ? null : value / target, est: a.est, known: a.known, days: a.n, max,
    status: value === null ? 'unknown' : status(value, target, min > 1 && max !== null && top !== null && top > max) };
}

export interface MicroWeek { days: string[]; lines: MicroLine[]; covered: number; low: MicroLine[]; near: MicroLine[]; high: MicroLine[]; known: number }
/** The last whole logged days (up to 7, from the 14 days before `date`; that day too once finished). */
export function logged(date: string, today: string, entries: Entry[], days: NutritionDay[], s: Settings['nutrition'], span = 14, max = 7): string[] {
  const by = new Map(days.map((d) => [d.date, d])), out: string[] = [];
  for (let i = 0; i <= span && out.length < max; i++) {
    const d = addDays(date, -i), t = dayTotals(d, today, entries, by.get(d) ?? null, s);
    if (t.basis === 'entries' && t.status === 'logged') out.push(d);
  }
  return out;
}
export function microWeek(dates: string[], entries: Entry[], x: MicroCtx, targets: Record<string, number>): MicroWeek {
  const lines = averageLines(dates.map((d) => microDay(entries.filter((e) => e.date === d), x)), targets);
  const by = (st: MicroStatus) => lines.filter((l) => l.status === st).sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0));
  return { days: dates, lines, covered: lines.filter((l) => l.status === 'ok' || l.status === 'high').length, low: by('low'), near: by('near'), high: by('high'), known: lines.filter((l) => l.status !== 'unknown').length };
}

/** Which foods gave a nutrient over the days, biggest first. `share` is of the total. */
export function sources(k: MicroKey, dates: string[], entries: Entry[], x: MicroCtx): { name: string; amount: number; share: number; est: boolean }[] {
  const on = new Set(dates), by = new Map<string, { amount: number; est: boolean }>();
  let total = 0;
  for (const e of entries) {
    if (!on.has(e.date)) continue;
    const g = entryMicros(e, x), n = g.v[k] === undefined ? 0 : g.v[k]! + (k === 'b3' ? niacin(e.protein) : 0);
    if (n <= 0) continue;
    const old = by.get(e.name) ?? { amount: 0, est: false };
    by.set(e.name, { amount: old.amount + n / dates.length, est: old.est || g.est.has(k) });
    total += n / dates.length;
  }
  return [...by].map(([name, y]) => ({ name, ...y, share: total > 0 ? y.amount / total : 0 })).sort((a, b) => b.amount - a.amount);
}

/** Everyday foods that give the most of a nutrient in a normal portion: 150 kcal of it, at most 150 g. */
export function richFoods(k: MicroKey, foods: Food[], data: MicroData, limit = 6): { food: Food; grams: number; amount: number }[] {
  const i = MICRO_KEYS.indexOf(k), seen = new Set<string>();
  return foods.flatMap((food) => {
    const v = data.usda[food.source_ref ?? '']?.[i];
    if (!v || !food.kcal || (food.alcohol_g ?? 0) > 0 || /, dry|liver|mustard|ketchup|espresso|coffee|tea,|garlic|olives|sugar/i.test(food.name) || (/, raw/i.test(food.name) && RAW_MEAT.test(food.name))) return [];
    const grams = Math.max(5, Math.round(Math.min(150, 15000 / food.kcal) / 5) * 5);
    return [{ food, grams, amount: (v * grams) / 100 }];
  }).sort((a, b) => b.amount - a.amount).filter((r) => { const w = r.food.name.split(/[ ,]/)[0]; if (seen.has(w)) return false; seen.add(w); return true; }).slice(0, limit);
}
const RAW_MEAT = /chicken|turkey|beef|pork|lamb|salmon|trout|cod|tilapia|shrimp|squid|egg|potato|mince/i;

/** How the day's fat splits, in grams: saturated, monounsaturated, polyunsaturated. Null when too little is known. */
export function fatSplit(days: MicroDay[]): { sat: number; mufa: number; pufa: number } | null {
  const g = (k: MicroKey) => average(days, k, true).value;
  const sat = g('sat'), mufa = g('mufa'), pufa = g('pufa');
  return sat === null || mufa === null || pufa === null || sat + mufa + pufa <= 0 ? null : { sat, mufa, pufa };
}
