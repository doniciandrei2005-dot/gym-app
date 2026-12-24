// Water and caffeine (ideas 52 and 53).
import { addDays, localDate } from '../lib/dates';

export interface IntakeRow { id: string; kind: 'water' | 'caffeine'; taken_at: string; date: string; amount: number }

/**
 * Today's water target in ml: body weight × ml per kg (about 35, the usual guideline range is 30 to 40) plus about
 * 500 ml per hour of training or cardio (sweat losses run 0.5 to 1 l an hour). Rounded to 50 ml.
 */
export function waterTarget(weightKg: number | null, trainingMin: number, perKg: number, perHour: number): number | null {
  if (!weightKg) return null;
  return Math.round((weightKg * perKg + (trainingMin / 60) * perHour) / 50) * 50;
}

/** Bedtime on today's clock: a bedtime after midnight (before noon) belongs to tonight, so it is 24 h later. */
export const bedOfDay = (bedMin: number) => (bedMin < 720 ? bedMin + 1440 : bedMin);

/** The time caffeine should stop today: `hours` before bedtime (minutes after midnight). */
export function caffeineCutoff(bedMin: number, hours: number): number {
  return bedOfDay(bedMin) - hours * 60;
}

/** Was caffeine taken after the cutoff on that day (bed is minutes after midnight on that day, e.g. 23:00 = 1380)? */
export function lateCaffeine(rows: IntakeRow[], date: string, bedMin: number, hours: number): boolean {
  const cut = caffeineCutoff(bedMin, hours);
  return rows.some((r) => r.kind === 'caffeine' && r.date === date && minutesOf(r.taken_at) >= cut);
}

export function minutesOf(iso: string): number {
  const d = new Date(iso);
  return d.getHours() * 60 + d.getMinutes();
}

/**
 * The morning whose row should carry the "Late caffeine" tag: tags describe the day before, so caffeine late on
 * `date` goes on the next morning.
 */
export const tagMorning = (date: string) => addDays(date, 1);

export const sumOf = (rows: IntakeRow[], kind: IntakeRow['kind'], date: string) => rows.filter((r) => r.kind === kind && r.date === date).reduce((s, r) => s + r.amount, 0);

// ---------------------------------------------------------------- drinks from the food log (idea 150)
/** Usual caffeine per 100 g by kind of drink (USDA FoodData Central; energy drinks: the common 32 mg). */
const KINDS: [RegExp, number][] = [
  [/espresso|ristretto/i, 212], [/energy drink|energizant/i, 32], [/decaf|fara cofeina/i, 1], [/latte|cappuccino|flat white|macchiato|iced coffee|frappe/i, 25],
  [/\b(coffee|cafea|americano|cold brew)\b/i, 40], [/\b(black tea|ceai negru)\b/i, 20], [/\b(green tea|ceai verde|matcha)\b/i, 12], [/\b(cola)\b/i, 9],
];
const FLUID = /\b(water|apa|juice|suc|tea|ceai|milk|lapte|lemonade|limonada|soda|squash|smoothie|drink)\b/i;
const NOT_DRINK = /yog|iaurt|skyr|pudding|budinc|ice cream|inghetata|jelly|cake/i;
type DrinkFood = { name: string; kcal: number | null; alcohol_g?: number | null; extra?: { caffeine?: number | null; drink?: boolean } | null };

/** Caffeine per 100 g and whether the food is a drink: what you saved, else a guess from the name for thin liquids. */
export function drinkOf(f: DrinkFood): { caffeine: number; drink: boolean; guessed: boolean } {
  const maybe = f.kcal !== null && f.kcal <= 90 && !(f.alcohol_g ?? 0);
  const name = f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const thin = maybe && !NOT_DRINK.test(name);
  const kind = thin ? KINDS.find(([re]) => re.test(name))?.[1] ?? null : null;
  const x = f.extra ?? {};
  return { caffeine: x.caffeine ?? kind ?? 0, drink: x.drink ?? (kind !== null || (thin && FLUID.test(name))), guessed: x.caffeine == null && kind !== null };
}

/** The food log's drinks as water and caffeine rows. Logged for another day than it was typed in: noon, so it can't look late. */
export function foodIntake(entries: { id: string; date: string; eaten_at: string | null; food_id: string | null; grams: number | null }[], foods: Map<string, DrinkFood>): IntakeRow[] {
  const out: IntakeRow[] = [];
  for (const e of entries) {
    const f = e.food_id ? foods.get(e.food_id) : undefined;
    if (!f || !e.grams) continue;
    const k = drinkOf(f);
    const taken_at = e.eaten_at && localDate(new Date(e.eaten_at)) === e.date ? e.eaten_at : new Date(`${e.date}T12:00:00`).toISOString();
    if (k.drink) out.push({ id: `food-w:${e.id}`, kind: 'water', taken_at, date: e.date, amount: Math.round(e.grams) });
    if (k.caffeine > 0) out.push({ id: `food-c:${e.id}`, kind: 'caffeine', taken_at, date: e.date, amount: Math.round((e.grams * k.caffeine) / 100) });
  }
  return out;
}
