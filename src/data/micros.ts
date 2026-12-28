// Loads the vitamin and mineral values (public/micros.json, built by scripts/build_micros.py) and puts your foods and log on them.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { targetFor, type Entry } from '../rules/nutrition';
import { logged, microCtx, microTargets, microWeek, type LikeFood, type MicroData, type MicroWeek } from '../rules/micros';
import { LIKE_RULES } from './likefoods';
import { saveEntry, saveFood, type FoodData } from './food';

let cache: MicroData | null = null;
let pending: Promise<MicroData> | null = null;
export const readMicros = (j: { usda: MicroData['usda']; like: LikeFood[] }): MicroData => ({ usda: j.usda, like: j.like, byCode: new Map(j.like.map((l) => [l[0], l])), rules: LIKE_RULES });

export function loadMicros(): Promise<MicroData> {
  if (cache) return Promise.resolve(cache);
  pending ??= fetch('/micros.json')
    .then((r) => { if (!r.ok) throw new Error(`Vitamin list: ${r.status}`); return r.json(); })
    .then((j) => (cache = readMicros(j)))
    .catch((e) => { pending = null; throw e; });
  return pending;
}
/** The values once loaded (null while loading or if it failed). */
export function useMicroData(): MicroData | null {
  const [m, setM] = useState(cache);
  useEffect(() => { if (!cache) loadMicros().then(setM).catch(() => {}); }, []);
  return m;
}
export const loadedMicros = () => cache;

/** Reference values for you on a day: your calorie target, sex and age. */
export function targetsOn(date: string, d: FoodData, s: Settings): Record<string, number> {
  const age = s.profile.birthYear ? Number(date.slice(0, 4)) - s.profile.birthYear : null;
  return microTargets(targetFor(date, d.targets)?.kcal ?? 2500, s.profile.sex, age);
}
export const ctxOf = (m: MicroData, d: FoodData, s: Settings) => microCtx(m, d.foods, d.recipeItems, s.nutrition.microEstimates !== false);
export function weekOf(m: MicroData, d: FoodData, s: Settings, date: string, today: string): MicroWeek {
  return microWeek(logged(date, today, d.entries, d.days, s.nutrition), d.entries, ctxOf(m, d, s), targetsOn(date, d, s));
}
export function useMicroWeek(d: FoodData, s: Settings, date: string, today: string) {
  const m = useMicroData();
  return useMemo(() => (m ? { m, week: weekOf(m, d, s, date, today) } : null), [m, d, s, date, today]);
}

/** Your choice of similar food for a logged entry: kept on its food, or on every entry of that name when it has none. */
export function chooseLike(d: FoodData, e: Entry, like: number | 'none' | null): FoodData {
  const food = e.food_id ? d.foods.find((f) => f.id === e.food_id) : undefined;
  if (food) return saveFood(d, { ...food, extra: { ...(food.extra ?? {}), like } });
  return d.entries.filter((x) => !x.food_id && x.name === e.name).reduce((a, x) => saveEntry(a, { ...x, extra: { ...(x.extra ?? {}), like } }), d);
}
