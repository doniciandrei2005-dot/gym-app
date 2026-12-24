import { describe, expect, it } from 'vitest';
import usdaFile from '../../public/usda-foods.json';
import { INGREDIENTS, LIBRARY, LIBRARY_NAMES } from './recipes';
import { STARTERS, STARTER_PORTIONS } from './starters';

// Per portion. WHO: salt under 5 g, fibre at least 25 g a day, saturated fat at most 10% of energy, 400 g fruit and vegetables a day.
// A meal gets a third of the day's salt; the kcal, protein and vegetable limits are this app's own.
const HEALTHY = {
  breakfast: { kcal: [280, 560], protein: 17, fibre: 5, salt: 1.7, veg: 0 },
  main: { kcal: [380, 720], protein: 25, fibre: 6, salt: 1.7, veg: 150 },
  soup: { kcal: [280, 650], protein: 20, fibre: 6, salt: 1.7, veg: 150 },
  salad: { kcal: [330, 680], protein: 25, fibre: 6, salt: 1.7, veg: 150 },
  snack: { kcal: [70, 300], protein: 0, fibre: 0, salt: 1, veg: 0 },
  side: { kcal: [60, 320], protein: 0, fibre: 3, salt: 1, veg: 0 },
};
const usda = new Map((usdaFile as unknown as { foods: (number | string | null)[][] }).foods.map((r) => [r[0] as number, r]));
const VEG = new Set(('tom tomc puree paste sund onion spring leek pepper gpepper carrot celeriac parsnip beet beetc mush zuc egg_p broc caul sprout gbean aspar spin spinf kale cab rcab savoy kraut squash pumpkin cuc lettuce rocket radish fennel mungs parsley '
  + 'apple banana blue straw rasp cherry blackb pear peach plum mango pine kiwi orange pom peas corn avo chick black white_b kidney pinto edam lentil rlent split').split(' ').filter((k) => INGREDIENTS[k]).map((k) => INGREDIENTS[k][0]));
const PULSES = new Set(['lentil', 'rlent', 'split'].map((k) => INGREDIENTS[k][0])); // dry: cooked they weigh about 2.5 times as much
const portion = (items: [number, number][], n: number) => {
  const sum = (col: number) => items.reduce((a, [id, g]) => a + (Number(usda.get(id)![col] ?? 0) * g) / 100, 0) / n;
  return { kcal: sum(2), protein: sum(3), fibre: sum(6), salt: sum(8), sat: sum(9), veg: items.reduce((a, [id, g]) => a + (VEG.has(id) ? g * (PULSES.has(id) ? 2.5 : 1) : 0), 0) / n };
};

describe('recipe library', () => {
  it('has many recipes of every kind, each once, none twice a starter dish', () => {
    expect(LIBRARY.length).toBeGreaterThanOrEqual(230);
    const names = [...LIBRARY, ...STARTERS].map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
    for (const m of Object.keys(HEALTHY)) expect(LIBRARY.filter((r) => r.meal === m).length, m).toBeGreaterThanOrEqual(10);
  });

  it('uses only foods of the bundled list, with real amounts and a method', () => {
    for (const r of LIBRARY) {
      for (const [id, g] of r.items) { expect(usda.has(id), `${r.name} ${id}`).toBe(true); expect(LIBRARY_NAMES[id]).toBeTruthy(); expect(g, r.name).toBeGreaterThan(0); }
      expect(new Set(r.items.map(([id]) => id)).size, r.name).toBe(r.items.length);
      expect(r.prep.how!.length, r.name).toBeGreaterThan(12);
      expect(r.prep.fridge_days, r.name).toBeGreaterThanOrEqual(1);
      expect(r.minutes, r.name).toBeGreaterThan(0);
    }
  });

  it('keeps every recipe within the healthy limits', () => {
    const bad: string[] = [];
    const all = [...LIBRARY, ...STARTERS.map((s) => ({ ...s, meal: 'main' as const, portions: STARTER_PORTIONS }))];
    for (const r of all) {
      const p = portion(r.items, r.portions), h = HEALTHY[r.meal];
      const say = (what: string, v: number) => bad.push(`${r.name}: ${what} ${v.toFixed(1)}`);
      if (p.kcal < h.kcal[0] || p.kcal > h.kcal[1]) say('kcal', p.kcal);
      if (p.protein < h.protein) say('protein', p.protein);
      if (p.fibre < h.fibre) say('fibre', p.fibre);
      if (p.salt > h.salt) say('salt', p.salt);
      if (p.sat * 9 > p.kcal * 0.1) say('saturated fat %', (p.sat * 900) / p.kcal);
      if (p.veg < h.veg) say('vegetables', p.veg);
      if (r.meal === 'snack' && p.protein < 8 && p.fibre < 4) say('snack protein', p.protein);
    }
    expect(bad).toEqual([]);
  });

  it('never keeps cooked rice more than a day in the fridge', () => {
    const rice = [INGREDIENTS.brice[0], 168877];
    for (const r of LIBRARY) if (r.prep.batch !== false && r.items.some(([id]) => rice.includes(id))) expect(r.prep.fridge_days, r.name).toBe(1);
  });
});
