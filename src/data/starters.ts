// Starter dishes for the week kitchen (idea 136): one-pot or one-tray dishes that suit a big cook.
// Ingredients are USDA foods (public domain, public/usda-foods.json) by fdc id; amounts are raw.
// The plan scales every dish to the portion your own target needs. Added only when you tap them; then they are yours.
import type { FoodData } from './food';
import { ensureOwnCopy, saveRecipe } from './food';
import { recipePer100, rawWeight, type Food, type Prep, type RecipeItem, type Nutrients } from '../rules/nutrition';
import { uuid } from '../lib/dates';

/** The amounts below make 5 portions of about 600 kcal. */
export const STARTER_PORTIONS = 5;
export interface Starter { name: string; items: [fdcId: number, grams: number][]; prep: Prep }

const BEEF = 171790, CHICKEN = 171077, TURKEY = 172850, PORK = 168249;
const PASTA = 169736, RICE = 168877, BARLEY = 170284, LENTILS = 172420, POTATO = 170026;
const WHITE_BEANS = 173791, KIDNEY_BEANS = 174285, CORN = 169361, PEAS = 170016;
const PUREE = 170460, TOMATOES = 170138, ONION = 170000, PEPPER = 170108, CARROT = 170393, MUSHROOM = 169251, ZUCCHINI = 169291;
const OIL = 171413, YOGURT = 170903, MOZZARELLA = 329370, CURRY = 170924;

export const STARTERS: Starter[] = [
  { name: 'Beef giuvetti', items: [[BEEF, 800], [PASTA, 400], [PUREE, 500], [ONION, 200], [PEPPER, 300], [CARROT, 200], [OIL, 20]],
    prep: { freezes: true, fridge_days: 3, how: 'Brown the beef with the onion. Add the vegetables, tomato and 800 ml water, then the pasta. Simmer until the pasta is just firm: it softens again when reheated.' } },
  { name: 'Chicken and bean stew', items: [[CHICKEN, 700], [WHITE_BEANS, 1200], [PUREE, 600], [ONION, 300], [CARROT, 300], [OIL, 30]],
    prep: { freezes: true, fridge_days: 3, how: 'Brown the chicken in pieces, soften the onion and carrot, add tomato and beans. Simmer 25 minutes.' } },
  { name: 'Oven chicken with potatoes', items: [[CHICKEN, 850], [POTATO, 1600], [PEPPER, 550], [ONION, 250], [OIL, 40]],
    prep: { freezes: false, fridge_days: 3, how: 'Potatoes in wedges with the oil, 200 °C for 20 minutes. Add chicken, pepper and onion, 25 minutes more. Potatoes go grainy in the freezer, so these portions are for the first days.' } },
  { name: 'Beef chilli', items: [[BEEF, 750], [KIDNEY_BEANS, 900], [CORN, 250], [TOMATOES, 800], [PUREE, 300], [ONION, 250], [PEPPER, 300], [OIL, 15]],
    prep: { freezes: true, fridge_days: 3, how: 'Brown the beef with onion and pepper, add your spices, tomato, beans and corn. Simmer 40 minutes.' } },
  { name: 'Chicken curry with rice', items: [[CHICKEN, 800], [RICE, 330], [YOGURT, 300], [TOMATOES, 500], [ONION, 250], [PEAS, 250], [CURRY, 15], [OIL, 25]],
    prep: { freezes: true, fridge_days: 1, how: 'Cook the rice apart and cool it within an hour. Soften the onion with the curry, add chicken, tomato and peas for 20 minutes, yogurt off the heat. Rice keeps one day in the fridge, so most portions go in the freezer.' } },
  { name: 'Turkey meatballs with pasta', items: [[TURKEY, 800], [PASTA, 360], [PUREE, 700], [ONION, 200], [CARROT, 200], [OIL, 5]],
    prep: { freezes: true, fridge_days: 3, how: 'Roll the turkey with half the onion, bake at 200 °C for 18 minutes. Simmer the sauce, boil the pasta until just firm, mix.' } },
  { name: 'Beef and lentil stew', items: [[BEEF, 700], [LENTILS, 400], [TOMATOES, 800], [CARROT, 300], [ONION, 250], [MUSHROOM, 250], [OIL, 15]],
    prep: { freezes: true, fridge_days: 3, how: 'Brown the beef with onion, carrot and mushrooms. Add lentils, tomato and 1 l water. Simmer 35 minutes.' } },
  { name: 'Pork with barley and mushrooms', items: [[PORK, 900], [BARLEY, 380], [MUSHROOM, 500], [ONION, 250], [CARROT, 250], [OIL, 30]],
    prep: { freezes: true, fridge_days: 3, how: 'Brown the pork in cubes, soften the vegetables, add barley and 1.2 l water. Simmer 40 minutes.' } },
  { name: 'Chicken pasta bake', items: [[CHICKEN, 700], [PASTA, 400], [PUREE, 600], [ZUCCHINI, 600], [MOZZARELLA, 150], [ONION, 150], [OIL, 10]],
    prep: { freezes: true, fridge_days: 3, how: 'Boil the pasta until just firm. Fry chicken, onion and zucchini, add tomato, mix with the pasta, cheese on top, 200 °C for 20 minutes.' } },
  { name: 'Turkey pilaf', items: [[TURKEY, 750], [RICE, 380], [CARROT, 300], [PEPPER, 250], [ONION, 250], [PEAS, 200], [OIL, 5]],
    prep: { freezes: true, fridge_days: 1, how: 'Brown the turkey with the vegetables, add rice and 800 ml stock, cover, 18 minutes. Cool within an hour. Rice keeps one day in the fridge, so most portions go in the freezer.' } },
];

/** Kitchen names for the ingredients (the USDA ones are long); used only when the food isn't yours yet. */
export const INGREDIENT_NAMES: Record<number, string> = {
  [BEEF]: 'Beef mince 5% fat, raw', [CHICKEN]: 'Chicken breast, raw', [TURKEY]: 'Turkey mince 7% fat, raw', [PORK]: 'Pork tenderloin, raw',
  [PASTA]: 'Pasta, dry', [RICE]: 'White rice, dry', [BARLEY]: 'Pearl barley, dry', [LENTILS]: 'Lentils, dry', [POTATO]: 'Potatoes, raw',
  [WHITE_BEANS]: 'White beans, canned, low salt', [KIDNEY_BEANS]: 'Kidney beans, canned, drained', [CORN]: 'Sweetcorn, canned, drained', [PEAS]: 'Peas, frozen',
  [PUREE]: 'Tomato puree (passata), canned', [TOMATOES]: 'Tomatoes, canned', [ONION]: 'Onions, raw', [PEPPER]: 'Red peppers, raw', [CARROT]: 'Carrots, raw', [MUSHROOM]: 'Mushrooms, raw', [ZUCCHINI]: 'Zucchini, raw',
  [OIL]: 'Olive oil', [YOGURT]: 'Greek yogurt 2%', [MOZZARELLA]: 'Mozzarella, part skim', [CURRY]: 'Curry powder',
};

/** "1 portion" as a serving, so a portion can be logged without weighing the pot. */
export const portionServing = (weight: number, portions?: number) => (portions ? [{ name: PORTION, grams: Math.round(weight / portions) }] : []);
export const PORTION = 'portion';

/** Adds one starter dish as your own recipe, with its ingredients as your foods. Skipped when an ingredient isn't in the list. */
export function addStarter(d: FoodData, s: Starter, usda: Food[], names: Record<number, string> = INGREDIENT_NAMES): FoodData {
  const by = new Map(usda.map((f) => [f.source_ref, f]));
  if (!s.items.every(([id]) => by.has(String(id)))) return d;
  let data = d;
  const id = uuid();
  const items: RecipeItem[] = [], parts: { food: Nutrients; grams: number }[] = [];
  s.items.forEach(([fdc, grams], i) => {
    const [d2, own] = ensureOwnCopy(data, { ...by.get(String(fdc))!, name: names[fdc] ?? INGREDIENT_NAMES[fdc] });
    data = d2;
    items.push({ id: uuid(), recipe_id: id, food_id: own.id, grams, position: i });
    parts.push({ food: own, grams });
  });
  const r: Food = { ...recipePer100(parts, rawWeight(parts)), id, kind: 'recipe', name: s.name, brand: null, barcode: null, source: 'own', servings: portionServing(rawWeight(parts), s.prep.portions), favourite: false, prep: s.prep };
  return saveRecipe(data, r, items);
}
