// Values that can't be right (idea 153): checked when a food is saved or scanned, and over the foods you have. Each
// finding says what is odd and, when the mistake is a known one, the values that fix it. Per 100 g. Pure.
import { kcalFromMacros, type Food, type Nutrients } from './nutrition';

export interface Odd { key: 'kj' | 'fat_max' | 'sum' | 'kcal' | 'fibre' | 'part' | 'salt'; text: string; fix?: { label: string; set: Partial<Nutrients> } }
/** Alcohol often isn't on the label, so its calories look unexplained. */
const ALCOHOL = /beer|bere|wine|vin\b|cider|cidru|vodka|gin\b|rum\b|whisk|liqueur|lichior|cocktail|spritz|prosecco|champagne|sampanie|palinca|tuica/i;
type Row = Nutrients & Pick<Food, 'servings' | 'name'>;

const r1 = (x: number) => Math.round(x * 10) / 10;
const HIGH_FIBRE = /bran|psyllium|tarate|seeds?|seminte|chia|inulin|fibre|fiber|cocoa|cacao|spice|cinnamon|oregano|lentil|bean/i;
const SALTY = /salt|sare|stock|bouillon|supa|soy|sauce|sos|olive|masline|season|condiment|baking|anchov/i;

export function oddValues(f: Row, alcoholKcalPerG = 7): Odd[] {
  const kcal = f.kcal ?? 0, p = f.protein ?? 0, c = f.net_carbs ?? 0, fat = f.fat ?? 0;
  const calc = kcalFromMacros(f, alcoholKcalPerG);
  let fibre: Odd | null = null;
  if (f.fibre !== null && f.fibre >= 5 && !HIGH_FIBRE.test(f.name)) {
    const twin = f.fibre === fat ? 'fat' : f.fibre === c && c > 0 ? 'carbs' : f.fibre === p ? 'protein' : null;
    if ((twin && f.fibre >= 8) || f.fibre > 25) fibre = { key: 'fibre', text: `${f.fibre} g fibre per 100 g is a lot${twin ? `, and the same number as its ${twin}` : ''}.`, fix: { label: 'Leave fibre empty', set: { fibre: null } } };
  }
  // A copied fibre value shouldn't make the rest look wrong too.
  const sum = p + c + fat + (fibre ? 0 : f.fibre ?? 0) + (f.alcohol_g ?? 0);
  // A label with a macro left empty says nothing about its calories.
  const known = f.protein !== null && f.net_carbs !== null && f.fat !== null;
  const out: Odd[] = [];
  const serving = f.servings[0]?.grams ?? 0;
  const scaled = (g: number): Partial<Nutrients> => Object.fromEntries((['kcal', 'protein', 'net_carbs', 'fat', 'fibre', 'sugar', 'salt', 'sat_fat', 'alcohol_g'] as const)
    .filter((k) => f[k] !== null && f[k] !== undefined).map((k) => [k, k === 'kcal' ? Math.round((f[k]! * 100) / g) : r1((f[k]! * 100) / g)]));
  const booze = !f.alcohol_g && ALCOHOL.test(f.name);
  const kj = !booze && calc > 0 && Math.abs(kcal / 4.184 - calc) <= Math.max(3, calc * 0.12);
  if (kj && kcal > calc * 2) out.push({ key: 'kj', text: `${kcal} looks like kilojoules, not calories.`, fix: { label: `Use ${Math.round(kcal / 4.184)} kcal`, set: { kcal: Math.round(kcal / 4.184) } } });
  else if (kcal > 902 || sum > 103) {
    const per = serving > 100 && (kcal * 100) / serving <= 902 && (sum * 100) / serving <= 100;
    out.push({ key: kcal > 902 ? 'fat_max' : 'sum', text: kcal > 902 ? `${kcal} kcal per 100 g is more than pure fat has (900). These may be the numbers for a whole portion.`
      : `Protein, carbs, fat and fibre add up to ${Math.round(sum)} g in 100 g. These may be the numbers for a whole portion.`,
    ...(per ? { fix: { label: `They are for ${serving} g: convert`, set: scaled(serving) } } : {}) });
  } else if (known && !(kcal > calc && booze) && calc > 0 && kcal > 0 && Math.abs(calc - kcal) > Math.max(40, kcal * 0.3)) {
    out.push({ key: 'kcal', text: `The macros add up to about ${calc} kcal, not ${kcal}.`, fix: { label: `Use ${calc} kcal`, set: { kcal: calc } } });
  } else if (kcal === 0 && calc > 40) out.push({ key: 'kcal', text: `No calories, though the macros add up to ${calc}.`, fix: { label: `Use ${calc} kcal`, set: { kcal: calc } } });
  if (fibre) out.push(fibre);
  if ((f.sugar ?? 0) > c + 1) out.push({ key: 'part', text: `More sugar (${f.sugar} g) than carbs (${c} g).` });
  if ((f.sat_fat ?? 0) > fat + 0.5) out.push({ key: 'part', text: `More saturated fat (${f.sat_fat} g) than fat (${fat} g).` });
  if ((f.salt ?? 0) > 8 && !SALTY.test(f.name)) {
    const mg = f.salt! >= 40;
    out.push({ key: 'salt', text: `${f.salt} g salt per 100 g is very high.`, ...(mg ? { fix: { label: `It was mg of sodium: use ${r1((f.salt! * 2.5) / 1000)} g`, set: { salt: r1((f.salt! * 2.5) / 1000) } } } : {}) });
  }
  return out;
}

/** Your own and scanned foods with odd values, those eaten most first; ones you called right are left alone. */
export function oddFoods(foods: Food[], entries: { food_id: string | null }[], alcoholKcalPerG = 7): { food: Food; odd: Odd[] }[] {
  const n = new Map<string, number>();
  for (const e of entries) if (e.food_id) n.set(e.food_id, (n.get(e.food_id) ?? 0) + 1);
  return foods.filter((f) => f.kind === 'food' && f.source !== 'usda' && !f.extra?.ok).map((food) => ({ food, odd: oddValues(food, alcoholKcalPerG) })).filter((x) => x.odd.length)
    .sort((a, b) => (n.get(b.food.id) ?? 0) - (n.get(a.food.id) ?? 0));
}
