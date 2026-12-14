// Open Food Facts lookup by barcode, straight from the phone (no key, no server of ours).
// Data licence: Open Database License (ODbL). Personal use is free; if the app is ever made public, it must
// credit Open Food Facts, and product data stored from it stays under the ODbL. Product photos are not used.
// Rate limit: about 100 product lookups a minute, far above one person's use.
import type { Food } from '../rules/nutrition';

const FIELDS = 'code,product_name,product_name_en,generic_name,brands,quantity,serving_size,serving_quantity,nutriments';

export type OffResult = { found: true; food: Food } | { found: false } | { error: string };

const n = (x: unknown) => (x === undefined || x === null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const r = (x: number | null, d = 1) => (x === null ? null : Math.round(x * 10 ** d) / 10 ** d);

/** Maps an Open Food Facts product to a food. EU labels give carbohydrates without fibre, i.e. net carbs. */
export function offToFood(code: string, p: Record<string, unknown>): Food | null {
  const nu = (p.nutriments ?? {}) as Record<string, unknown>;
  let kcal = n(nu['energy-kcal_100g']);
  if (kcal === null && n(nu['energy_100g']) !== null) kcal = n(nu['energy_100g'])! / 4.184; // kJ
  const name = String(p.product_name || p.product_name_en || p.generic_name || '').trim();
  if (kcal === null || !name) return null;
  // Alcohol on Open Food Facts is % vol; per 100 g of drink that is about 0.789 g per % (ethanol density).
  const alc = n(nu['alcohol_100g']);
  const sq = n(p.serving_quantity);
  // "15 g" as a serving name says nothing new: call it "1 serving" (shown as "1 serving (15 g)").
  const label = String(p.serving_size || '').trim();
  const servings = sq && sq > 0 ? [{ name: (!label || /^[\d.,]+\s*(g|ml)$/i.test(label) ? '1 serving' : label).slice(0, 40), grams: sq }] : [];
  return {
    id: `off:${code}`, kind: 'food', name, brand: String(p.brands || '').split(',')[0].trim() || null, barcode: code,
    source: 'off', source_ref: code, favourite: false, servings,
    kcal: Math.round(kcal), protein: r(n(nu['proteins_100g'])) ?? 0, net_carbs: r(n(nu['carbohydrates_100g'])) ?? 0, fat: r(n(nu['fat_100g'])) ?? 0,
    fibre: r(n(nu['fiber_100g'])), sugar: r(n(nu['sugars_100g'])), salt: r(n(nu['salt_100g']), 2), sat_fat: r(n(nu['saturated-fat_100g'])),
    alcohol_g: alc === null ? null : r(alc * 0.789),
  };
}

export async function lookupBarcode(code: string): Promise<OffResult> {
  if (!navigator.onLine) return { error: 'No signal, so the product can\'t be looked up.' };
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${FIELDS}`);
    if (res.status === 404) return { found: false };
    if (!res.ok) return { error: `Open Food Facts answered ${res.status}.` };
    const j = await res.json();
    if (j.status !== 1 || !j.product) return { found: false };
    const food = offToFood(code, j.product);
    return food ? { found: true, food } : { found: false };
  } catch {
    return { error: 'Open Food Facts could not be reached.' };
  }
}
