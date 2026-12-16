// Round 5 food rules: saved meals from habits (64), calorie cycling (65), protein spread (66), shopping list (67).
import { targetFor, type Entry, type Target } from './nutrition';
import { addDays } from '../lib/dates';

export interface UsualMeal { meal: string; foods: { foodId: string; name: string; grams: number; serving_name: string | null; serving_qty: number | null }[]; times: number }

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/**
 * Meals you repeat: per meal, the largest set of 2 to 4 foods you had together on 3+ days, then the next one that
 * isn't inside it. Amounts are your median for that food at that meal.
 */
export function usualMeals(entries: Entry[], minTimes = 3, perMeal = 2): UsualMeal[] {
  const baskets = new Map<string, Map<string, Entry[]>>(); // meal -> date -> entries
  for (const e of entries) {
    if (!e.food_id || !e.grams) continue;
    const m = baskets.get(e.meal) ?? baskets.set(e.meal, new Map()).get(e.meal)!;
    (m.get(e.date) ?? m.set(e.date, []).get(e.date)!).push(e);
  }
  const out: UsualMeal[] = [];
  for (const [meal, days] of baskets) {
    const sets = [...days.values()].map((es) => [...new Set(es.map((e) => e.food_id!))].sort());
    const count = new Map<string, number>();
    for (const ids of sets) {
      // Every combination of 2 to 4 foods of that day's meal (meals are small, so this stays cheap).
      const n = Math.min(ids.length, 8);
      for (let mask = 1; mask < 1 << n; mask++) {
        const pick = ids.slice(0, n).filter((_, i) => mask & (1 << i));
        if (pick.length < 2 || pick.length > 4) continue;
        const k = pick.join('|');
        count.set(k, (count.get(k) ?? 0) + 1);
      }
    }
    const ranked = [...count].filter(([, c]) => c >= minTimes).map(([k, c]) => ({ ids: k.split('|'), c }))
      .sort((a, b) => b.ids.length * Math.sqrt(b.c) - a.ids.length * Math.sqrt(a.c) || b.c - a.c);
    const picked: { ids: string[]; c: number }[] = [];
    for (const r of ranked) {
      if (picked.some((p) => r.ids.every((id) => p.ids.includes(id)) || p.ids.every((id) => r.ids.includes(id)))) continue;
      picked.push(r);
      if (picked.length >= perMeal) break;
    }
    const all = [...days.values()].flat();
    for (const p of picked) {
      out.push({ meal, times: p.c, foods: p.ids.map((id) => {
        const es = all.filter((e) => e.food_id === id);
        const last = es[es.length - 1];
        const g = median(es.map((e) => e.grams!));
        return { foodId: id, name: last.name, grams: Math.round(g), serving_name: null, serving_qty: null };
      }) });
    }
  }
  return out;
}

/**
 * Calorie cycling (idea 65): the same week, more on training days and less on rest days. `plus` goes to training
 * days; rest days give back plus × training days ÷ rest days. The change is carbs (4 kcal/g); protein stays the same.
 */
export function cycledTarget(t: Target, training: boolean, plus: number, sessionsPerWeek: number): Target {
  const n = Math.min(6, Math.max(1, sessionsPerWeek));
  const delta = training ? plus : -Math.round((plus * n) / (7 - n) / 10) * 10;
  return { ...t, kcal: t.kcal + delta, kcal_low: t.kcal_low + delta, kcal_high: t.kcal_high + delta, net_carbs: t.net_carbs == null ? null : Math.max(0, t.net_carbs + Math.round(delta / 4)) };
}

/**
 * Protein spread (idea 66): meals with at least 0.4 g/kg (Schoenfeld and Aragon 2018), out of 4. The meal the
 * spread is short in (eaten, under the dose) is named so close the gap can favour it.
 */
export function proteinSpread(dayEntries: Entry[], kg: number | null, meals: { key: string; label: string }[]) {
  if (!kg) return null;
  const dose = Math.round(0.4 * kg);
  const per = meals.map((m) => ({ key: m.key, label: m.label, g: Math.round(dayEntries.filter((e) => e.meal === m.key).reduce((s, e) => s + e.protein, 0)) }));
  const hit = per.filter((m) => m.g >= dose).length;
  return { dose, hit, of: 4, per };
}

/**
 * Shopping list (idea 67): what you ate per food over the last `days` days (logged days only), scaled to `for` days,
 * biggest first. Foods eaten on fewer than 2 days are left out.
 */
export function shoppingList(entries: Entry[], today: string, days = 14, forDays = 7) {
  const since = new Date(Date.parse(today) - days * 864e5).toISOString().slice(0, 10);
  const xs = entries.filter((e) => e.date >= since && e.date < today && e.food_id && e.grams);
  const logged = new Set(xs.map((e) => e.date)).size;
  if (logged < 3) return [];
  const by = new Map<string, { name: string; grams: number; days: Set<string> }>();
  for (const e of xs) {
    const r = by.get(e.food_id!) ?? by.set(e.food_id!, { name: e.name, grams: 0, days: new Set() }).get(e.food_id!)!;
    r.grams += e.grams!; r.days.add(e.date);
  }
  const step = (g: number) => (g >= 1000 ? 100 : g >= 200 ? 50 : 10);
  return [...by.values()].filter((r) => r.days.size >= 2)
    .map((r) => { const g = (r.grams / logged) * forDays; return { name: r.name, grams: Math.max(step(g), Math.round(g / step(g)) * step(g)), days: r.days.size }; })
    .sort((a, b) => b.grams - a.grams);
}

/**
 * A past (or any) day's target with calorie cycling applied, from the sessions you logged: a day with a session is a
 * training day. Sessions a week come from the 4 weeks before that day. Without cycling it is the plain target.
 * Used wherever a day is judged on target (game, stats, weekly summary, report), so a training day eaten at its
 * higher target isn't "over" and a rest day at its lower one isn't "under".
 */
export function cycledTargetOn(date: string, targets: Target[], cycling: { on: boolean; plus: number } | undefined, sessionDates: string[]): Target | null {
  const t = targetFor(date, targets);
  if (!t || !cycling?.on || !cycling.plus) return t;
  const since = addDays(date, -28);
  const n = new Set(sessionDates.filter((d) => d >= since && d < date)).size;
  return cycledTarget(t, sessionDates.includes(date), cycling.plus, n ? Math.round(n / 4) : 3);
}
