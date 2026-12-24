// The USDA raw-food list shipped with the app (public/usda-foods.json, built by scripts/build_usda.py).
// Public domain (USDA FoodData Central). Loaded on first search, then kept in memory; the service worker
// caches the file, so it works offline.
import { useEffect, useState } from 'preact/hooks';
import { COMMON } from './commonfoods';
import type { Food } from '../rules/nutrition';

type Row = [number, string, number, number | null, number | null, number | null, number | null, number | null, number | null, number | null, number | null, [string, number][]];

const common = new Map(COMMON.map(([id, name, ro], i) => [String(id), { name, ro, i }]));
/** An everyday food's short name and Romanian words, by its USDA id (also for copies you made before 0.72). */
export const withCommon = (f: Food): Food => { const c = f.source === 'usda' && f.source_ref ? common.get(f.source_ref) : undefined; return c ? { ...f, common: c.i, alt: `${c.name} ${c.ro} ${f.name}` } : f; };

let cache: Food[] | null = null;
let pending: Promise<Food[]> | null = null;

export function loadUsda(): Promise<Food[]> {
  if (cache) return Promise.resolve(cache);
  pending ??= fetch('/usda-foods.json')
    .then((r) => { if (!r.ok) throw new Error(`USDA list: ${r.status}`); return r.json(); })
    .then((j: { foods: Row[] }) => {
      cache = j.foods.map(([id, name, kcal, protein, net_carbs, fat, fibre, sugar, salt, sat_fat, alcohol_g, servings]) => ({
        id: `usda:${id}`, kind: 'food', name, brand: null, barcode: null, source: 'usda', source_ref: String(id), favourite: false,
        servings: servings.map(([n, g]) => ({ name: n, grams: g })),
        kcal, protein: protein ?? 0, net_carbs: net_carbs ?? 0, fat: fat ?? 0, fibre, sugar, salt, sat_fat, alcohol_g,
      }) as Food).map((f) => { const c = withCommon(f); return c === f ? f : { ...c, name: common.get(f.source_ref!)!.name }; });
      return cache;
    })
    .catch((e) => { pending = null; throw e; });
  return pending;
}

/** The USDA list once loaded (null while loading or if it failed). */
export function useUsda(): Food[] | null {
  const [f, setF] = useState<Food[] | null>(cache);
  useEffect(() => { if (!cache) loadUsda().then(setF).catch(() => setF(null)); }, []);
  return f;
}

export const isUsdaPick = (f: Food) => f.id.startsWith('usda:');
