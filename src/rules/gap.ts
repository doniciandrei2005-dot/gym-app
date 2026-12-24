// Close the gap (idea 51): combinations of foods you actually eat, in amounts you actually eat them, that fill what
// is left today across calories, protein, net carbs and fat (fat also kept under its ceiling).
// Your eating style comes from your own log: which foods you eat at which meal, your usual portion of each
// (the range you have eaten), foods you eat together, and how your calories usually split over the day's meals.
import type { Food, Entry, MacrosLeft } from './nutrition';
import { scale } from './nutrition';

export interface Style {
  /** Per food: days eaten, usual grams (median), the range you eat (10th to 90th percentile), its usual meal(s), its usual serving. */
  foods: Map<string, { days: number; median: number; lo: number; hi: number; meals: Record<string, number>; serving: { name: string; grams: number } | null; /** Always the same amount (a bottle, a pack): planned whole. */ whole?: boolean }>;
  /** Foods eaten in the same meal: "a|b" -> times. */
  pairs: Map<string, number>;
  /** Share of a day's calories per meal (logged days only). */
  mealShare: Record<string, number>;
}

const quant = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))]; };
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Learns your eating style from entries (use about 60 days). */
export function eatingStyle(entries: Entry[], meals: { key: string }[]): Style {
  const grams = new Map<string, number[]>(), days = new Map<string, Set<string>>(), mealsOf = new Map<string, Record<string, number>>();
  const serving = new Map<string, { name: string; grams: number }>();
  const byMeal = new Map<string, Set<string>>();
  const dayKcal = new Map<string, Record<string, number>>();
  for (const e of entries) {
    const dk = dayKcal.get(e.date) ?? {}; dk[e.meal] = (dk[e.meal] ?? 0) + e.kcal; dayKcal.set(e.date, dk);
    if (!e.food_id || !e.grams || e.grams <= 0) continue;
    (grams.get(e.food_id) ?? grams.set(e.food_id, []).get(e.food_id)!).push(e.grams);
    (days.get(e.food_id) ?? days.set(e.food_id, new Set()).get(e.food_id)!).add(e.date);
    const m = mealsOf.get(e.food_id) ?? {}; m[e.meal] = (m[e.meal] ?? 0) + 1; mealsOf.set(e.food_id, m);
    if (e.serving_name && e.serving_qty) serving.set(e.food_id, { name: e.serving_name, grams: e.grams / e.serving_qty });
    const mk = `${e.date}|${e.meal}`;
    (byMeal.get(mk) ?? byMeal.set(mk, new Set()).get(mk)!).add(e.food_id);
  }
  const foods: Style['foods'] = new Map();
  for (const [id, g] of grams) foods.set(id, { days: days.get(id)!.size, median: quant(g, 0.5), lo: quant(g, 0.1), hi: quant(g, 0.9), meals: mealsOf.get(id)!, serving: serving.get(id) ?? null });
  const pairs = new Map<string, number>();
  for (const ids of byMeal.values()) {
    const xs = [...ids];
    for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) pairs.set(pairKey(xs[i], xs[j]), (pairs.get(pairKey(xs[i], xs[j])) ?? 0) + 1);
  }
  // Meal shares over days with at least 1200 kcal logged (a full day).
  const sums: Record<string, number> = {}; let n = 0;
  for (const dk of dayKcal.values()) {
    const tot = Object.values(dk).reduce((a, b) => a + b, 0);
    if (tot < 1200) continue;
    n++;
    for (const m of meals) sums[m.key] = (sums[m.key] ?? 0) + (dk[m.key] ?? 0) / tot;
  }
  const mealShare: Record<string, number> = {};
  for (const m of meals) mealShare[m.key] = n ? sums[m.key] / n : 1 / meals.length;
  return { foods, pairs, mealShare };
}

/**
 * The part of what's left that belongs to this meal: your usual share for it against the meals still to come today
 * (the ones starting later, and snacks).
 */
export function mealPart(meal: string, hour: number, meals: { key: string; fromHour: number }[], share: Record<string, number>): { part: number; later: string[] } {
  const later = meals.filter((m) => m.key !== meal && (m.fromHour > hour)).map((m) => m.key);
  const mine = share[meal] ?? 0;
  const rest = later.reduce((a, k) => a + (share[k] ?? 0), 0);
  const part = mine + rest > 0 ? Math.max(0.25, mine / (mine + rest)) : 1;
  return { part: Math.min(1, part), later };
}

export interface GapItem { food: Food; grams: number; serving_name: string | null; serving_qty: number | null }
export interface GapPlan {
  items: GapItem[];
  kcal: number; protein: number; net_carbs: number; fat: number;
  /** How far each macro ends from the goal (g or kcal; + = over). */
  miss: { kcal: number; protein: number; carbs: number | null; fat: number | null };
  loss: number;
}
export interface Goal { kcal: number; protein: number; proteinFloor: number; carbs: number | null; fat: number | null; fatMax: number | null; /** Fibre still to eat (idea 79). */ fibre?: number | null }

/** Amounts to try for a food: servings you use (1, 1.5, 2...) or grams across the range you eat, rounded. */
export function amounts(st: { median: number; lo: number; hi: number; serving: { name: string; grams: number } | null; whole?: boolean }): { grams: number; serving_name: string | null; serving_qty: number | null }[] {
  if (st.whole) {
    const q = st.serving && st.serving.grams > 0 ? st.median / st.serving.grams : null;
    return [1].map((n) => ({ grams: Math.round(n * st.median * 10) / 10, serving_name: q ? st.serving!.name : null, serving_qty: q ? Math.round(n * q * 100) / 100 : null }));
  }
  if (st.serving && st.serving.grams > 0) {
    const maxQ = Math.max(2, Math.ceil((st.hi * 1.25) / st.serving.grams));
    const qs = [0.5, 1, 1.5, 2, 3, 4, 5, 6].filter((q) => q <= maxQ && (q >= 1 || st.lo / st.serving!.grams < 1));
    return qs.map((q) => ({ grams: Math.round(q * st.serving!.grams * 10) / 10, serving_name: st.serving!.name, serving_qty: q }));
  }
  const lo = st.lo * 0.75, hi = st.hi * 1.25;
  const step = hi > 300 ? 25 : hi > 100 ? 10 : 5;
  const out = new Set<number>();
  for (const f of [0, 0.25, 0.5, 0.75, 1]) out.add(Math.max(step, Math.round((lo + (hi - lo) * f) / step) * step));
  out.add(Math.max(step, Math.round(st.median / step) * step));
  return [...out].sort((a, b) => a - b).map((g) => ({ grams: g, serving_name: null, serving_qty: null }));
}

/** How far a set of totals is from the goal: squared relative misses, protein short and fat or kcal over weigh more. */
export function gapLoss(t: { kcal: number; protein: number; net_carbs: number; fat: number; fibre?: number }, g: Goal): number {
  const rel = (x: number, goal: number) => (x - goal) / Math.max(goal, 1);
  const k = rel(t.kcal, g.kcal);
  let loss = (k > 0 ? 1.6 : 1) * k * k * 2;
  const p = rel(t.protein, g.protein);
  if (g.protein > 0) loss += (p < 0 ? (g.proteinFloor > 0 ? 2.5 : 1.5) : 0.3) * p * p;
  if (g.carbs != null && g.carbs > 0) { const c = rel(t.net_carbs, g.carbs); loss += 0.5 * c * c; }
  if (g.fat != null && g.fat > 0) { const f = rel(t.fat, g.fat); loss += (f > 0 ? 0.8 : 0.4) * f * f; }
  if (g.fatMax != null && t.fat > Math.max(0, g.fatMax)) loss += 2 + (t.fat - g.fatMax) / 10;
  if (t.kcal > g.kcal * 1.1) loss += 1;
  // Fibre short (idea 79): a light pull towards foods with fibre, only when the day is behind on it.
  if (g.fibre != null && g.fibre > 0 && t.fibre !== undefined && t.fibre < g.fibre) { const fb = rel(t.fibre, g.fibre); loss += 0.3 * fb * fb; }
  return loss;
}

/**
 * The best few ways to close the gap with your own foods: 1 to 3 foods, each in an amount within your usual range.
 * Foods you eat at this meal, eat often, and eat together score better. Each plan uses a different set of foods.
 */
export function closeGap(foods: Food[], st: Style, goal: Goal, meal: string, opts: { max?: number; candidates?: number; minDays?: number } = {}): GapPlan[] {
  if (goal.kcal < 60) return [];
  const byId = new Map(foods.map((f) => [f.id, f]));
  const totalMeal = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
  // Candidates: foods you've eaten at least twice, ranked by how much they belong to this meal and how often you eat them.
  const cands = [...st.foods.entries()]
    .map(([id, s]) => ({ id, s, f: byId.get(id) }))
    .filter((x) => x.f && x.f.kind === 'food' && x.f.kcal !== null && (x.s.days >= 2 || (x.s.days >= (opts.minDays ?? 2) && (x.s.meals[meal] ?? 0) >= 1)))
    .map((x) => ({ ...x, fit: ((x.s.meals[meal] ?? 0) + 0.5) / (totalMeal(x.s.meals) + 1), never: !x.s.meals[meal], often: Math.log2(1 + x.s.days) }))
    .sort((a, b) => b.fit * b.often - a.fit * a.often)
    .slice(0, opts.candidates ?? 24);
  type Opt = { id: string; style: number; never: boolean; a: ReturnType<typeof amounts>[number]; t: { kcal: number; protein: number; net_carbs: number; fat: number; fibre: number }; dev: number };
  const options: Opt[][] = cands.map((c) => amounts(c.s).map((a) => {
    const t = scale(c.f!, a.grams);
    return { id: c.id, style: 1 - c.fit, never: c.never, a, t: { kcal: t.kcal, protein: t.protein, net_carbs: t.net_carbs, fat: t.fat, fibre: Number(t.fibre) || 0 }, dev: Math.abs(Math.log(a.grams / Math.max(1, c.s.median))) };
  }).filter((o) => o.t.kcal > 0 && o.t.kcal <= goal.kcal * 1.15));
  const sum = (os: Opt[]) => os.reduce((s, o) => ({ kcal: s.kcal + o.t.kcal, protein: s.protein + o.t.protein, net_carbs: s.net_carbs + o.t.net_carbs, fat: s.fat + o.t.fat, fibre: s.fibre + o.t.fibre }), { kcal: 0, protein: 0, net_carbs: 0, fat: 0, fibre: 0 });
  // Style: each food off this meal and each portion away from your usual costs a little; foods you eat together save a little.
  const styleCost = (os: Opt[]) => {
    let c = os.reduce((s, o) => s + 0.35 * o.style + (o.never ? 0.4 : 0) + 0.1 * o.dev, 0) + 0.05 * (os.length - 1);
    for (let i = 0; i < os.length; i++) for (let j = i + 1; j < os.length; j++) c -= Math.min(0.25, 0.04 * (st.pairs.get(pairKey(os[i].id, os[j].id)) ?? 0));
    return c;
  };
  const score = (os: Opt[]) => gapLoss(sum(os), goal) + styleCost(os);
  // Beam search: best singles, then pairs from them, then triples.
  let beam: { os: Opt[]; s: number }[] = options.flat().map((o) => ({ os: [o], s: score([o]) }));
  const all = [...beam];
  for (let size = 2; size <= 3; size++) {
    beam.sort((a, b) => a.s - b.s);
    const next: { os: Opt[]; s: number }[] = [];
    for (const b of beam.slice(0, 60)) {
      const used = new Set(b.os.map((o) => o.id));
      for (const list of options) {
        if (!list.length || used.has(list[0].id)) continue;
        for (const o of list) { const os = [...b.os, o]; next.push({ os, s: score(os) }); }
      }
    }
    beam = next; all.push(...next);
  }
  all.sort((a, b) => a.s - b.s);
  const out: GapPlan[] = [], picked: Set<string>[] = [];
  for (const x of all) {
    const ids = new Set(x.os.map((o) => o.id));
    // Each further plan must be really different: not the same foods, nor a plan already picked with one food more or less.
    if (picked.some((p) => [...p].every((id) => ids.has(id)) || [...ids].every((id) => p.has(id)))) continue;
    picked.push(ids);
    const t = sum(x.os);
    out.push({
      items: x.os.map((o) => ({ food: byId.get(o.id)!, grams: o.a.grams, serving_name: o.a.serving_name, serving_qty: o.a.serving_qty })),
      kcal: Math.round(t.kcal), protein: Math.round(t.protein), net_carbs: Math.round(t.net_carbs), fat: Math.round(t.fat),
      miss: { kcal: Math.round(t.kcal - goal.kcal), protein: Math.round(t.protein - goal.protein), carbs: goal.carbs == null ? null : Math.round(t.net_carbs - goal.carbs), fat: goal.fat == null ? null : Math.round(t.fat - goal.fat) },
      loss: Math.round(x.s * 1000) / 1000,
    });
    if (out.length >= (opts.max ?? 4)) break;
  }
  return out;
}

/** The goal for this meal or the rest of the day: what's left, times the part (1 = all of it). */
export function goalFrom(left: MacrosLeft, part: number): Goal {
  const p = (x: number | null) => (x == null ? null : Math.max(0, x * part));
  return { kcal: Math.max(0, left.kcal * part), protein: Math.max(0, left.protein * part), proteinFloor: left.proteinFloor, carbs: p(left.carbs), fat: p(left.fat), fatMax: left.fatMax, fibre: p(left.fibre ?? null) };
}

/**
 * The rest of the day meal by meal: what's left split over this meal and the ones still to come by your usual
 * shares, and the best few plans for each from the foods you eat at that meal.
 */
export function dayPlan(foods: Food[], st: Style, left: MacrosLeft, meal: string, hour: number, meals: { key: string; label: string; fromHour: number }[]) {
  const keys = [meal, ...meals.filter((m) => m.key !== meal && m.fromHour > hour).map((m) => m.key)];
  const shares = keys.map((k) => Math.max(0, st.mealShare[k] ?? 0));
  const total = shares.reduce((a, b) => a + b, 0);
  return keys.map((k, i) => ({ meal: k, label: meals.find((m) => m.key === k)?.label ?? k, part: total ? shares[i] / total : 1 / keys.length }))
    .filter((x) => x.part >= 0.05)
    .map((x) => { const goal = goalFrom(left, x.part); return { ...x, goal, plans: closeGap(foods, st, goal, x.meal, { max: 3 }) }; });
}
