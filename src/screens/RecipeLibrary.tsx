// The recipe library: healthy recipes to look through and add to your own. The recipes load when this opens.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { FoodData } from '../data/food';
import { useUsda } from '../data/usda';
import { STARTERS, INGREDIENT_NAMES, STARTER_PORTIONS, addStarter } from '../data/starters';
import type { LibraryRecipe } from '../data/recipes';
import { rawWeight, recipePer100, scale, type Food, type MealType, type Totals } from '../rules/nutrition';
import { Sheet } from './ui';

const fmt = (x: number) => Math.round(x).toLocaleString('en-GB');
const one = (x: number | null) => (x === null ? '–' : String(Math.round(x * 10) / 10));

const MEALS: [MealType | 'all', string][] = [['all', 'All'], ['breakfast', 'Breakfast'], ['main', 'Mains'], ['soup', 'Soups'], ['salad', 'Salads'], ['snack', 'Snacks'], ['side', 'Sides']];
const TAGS = { quick: '20 min or less', protein: 'High protein', fibre: 'High fibre', meatless: 'Meatless', fish: 'Fish', freezer: 'Freezer' };
type Tag = keyof typeof TAGS;
interface Row { r: LibraryRecipe; t: Totals; items: { name: string; grams: number }[]; tags: Set<Tag>; text: string }

function useLibrary(): Row[] | null {
  const usda = useUsda();
  const [lib, setLib] = useState<typeof import('../data/recipes') | null>(null);
  useEffect(() => { import('../data/recipes').then(setLib).catch(() => setLib(null)); }, []);
  return useMemo(() => {
    if (!usda || !lib) return null;
    const by = new Map(usda.map((f) => [f.source_ref, f]));
    const ids = (keys: string[]) => new Set(keys.map((k) => lib.INGREDIENTS[k][0]));
    const fish = ids(lib.FISH), meat = ids(lib.MEAT);
    for (const s of STARTERS) meat.add(s.items[0][0]); // every starter dish leads with its meat
    const starters = STARTERS.map((s): LibraryRecipe => ({ ...s, meal: 'main', portions: STARTER_PORTIONS, minutes: null, prep: { ...s.prep, meal: 'main', portions: STARTER_PORTIONS } }));
    return [...starters, ...lib.LIBRARY].flatMap((r) => {
      const parts = r.items.map(([id, grams]) => ({ food: by.get(String(id)) as Food, grams }));
      if (parts.some((p) => !p.food)) return [];
      const raw = rawWeight(parts), t = scale(recipePer100(parts, raw), raw / r.portions);
      const items = r.items.map(([id, grams]) => ({ name: lib.LIBRARY_NAMES[id] ?? INGREDIENT_NAMES[id], grams }));
      const tags = new Set<Tag>();
      if (r.minutes !== null && r.minutes <= 20) tags.add('quick');
      if (t.protein >= 20 && t.protein * 4 >= t.kcal * 0.3) tags.add('protein');
      if ((t.fibre ?? 0) >= 10) tags.add('fibre');
      if (r.items.some(([id]) => fish.has(id))) tags.add('fish');
      else if (!r.items.some(([id]) => meat.has(id))) tags.add('meatless');
      if (r.prep.freezes) tags.add('freezer');
      return [{ r, t, items, tags, text: `${r.name} ${items.map((i) => i.name).join(' ')}`.toLowerCase() }];
    });
  }, [usda, lib]);
}

export function LibrarySheet({ d, update, onClose, batchOnly = false }: { d: FoodData; update: (d: FoodData) => void; onClose: () => void; /** Only dishes that suit the big cook. */ batchOnly?: boolean }) {
  const all = useLibrary(), usda = useUsda();
  const [meal, setMeal] = useState<MealType | 'all'>('all');
  const [on, setOn] = useState<Tag[]>([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  // Back from a recipe, the list is where you left it.
  const at = useRef(0), box = () => document.querySelector('.sheet.full');
  useLayoutEffect(() => { box()?.scrollTo(0, open ? 0 : at.current); }, [open]);
  const have = useMemo(() => new Set(d.foods.filter((f) => f.kind === 'recipe').map((f) => f.name)), [d.foods]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const base = (all ?? []).filter((x) => !batchOnly || x.r.prep.batch !== false);
  const list = base.filter((x) => (meal === 'all' || x.r.meal === meal) && on.every((t) => x.tags.has(t)) && words.every((w) => x.text.includes(w)));
  const add = async (x: Row) => { const { LIBRARY_NAMES } = await import('../data/recipes'); update(addStarter(d, x.r, usda!, LIBRARY_NAMES)); };
  if (open) return <Detail x={open} have={have.has(open.r.name)} onAdd={() => add(open)} onBack={() => setOpen(null)} />;
  return (
    <Sheet full title="Recipe library" onClose={onClose} closeLabel="Back">
      <input type="search" placeholder="Search a dish or an ingredient" aria-label="Search the library" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <div class="chips lib-chips" role="group" aria-label="Kind of meal">
        {MEALS.filter(([k]) => !batchOnly || ['all', 'main', 'soup'].includes(k)).map(([k, label]) => <button class={meal === k ? 'chip on' : 'chip'} aria-pressed={meal === k} onClick={() => setMeal(k)}>{label}</button>)}
      </div>
      <div class="chips lib-chips" role="group" aria-label="Filters">
        {(Object.keys(TAGS) as Tag[]).map((k) => <button class={on.includes(k) ? 'chip on' : 'chip'} aria-pressed={on.includes(k)} onClick={() => setOn(on.includes(k) ? on.filter((x) => x !== k) : [...on, k])}>{TAGS[k]}</button>)}
      </div>
      <p class="muted small">{all ? `${list.length} of ${base.length} recipes. Values are for one portion.` : 'Loading the recipes…'}</p>
      {list.map((x) => (
        <div class="list-row">
          <button class="link-row" onClick={() => { at.current = box()?.scrollTop ?? 0; setOpen(x); }}>
            <span>{x.r.name}<small class="muted block">{fmt(x.t.kcal)} kcal · {fmt(x.t.protein)} g protein{x.r.minutes ? ` · ${x.r.minutes} min` : ''}</small></span>
          </button>
          {have.has(x.r.name) ? <span class="muted small nowrap">Added</span> : <button class="small-btn" aria-label={`Add ${x.r.name}`} onClick={() => add(x)}>Add</button>}
        </div>
      ))}
      {all && !list.length && <p class="muted">Nothing matches. Take off a filter or search for another ingredient.</p>}
    </Sheet>
  );
}

function Detail({ x, have, onAdd, onBack }: { x: Row; have: boolean; onAdd: () => void; onBack: () => void }) {
  const [n, setN] = useState(x.r.portions);
  const p = x.r.prep;
  return (
    <Sheet full title={x.r.name} onClose={onBack} closeLabel="Back">
      <p class="muted small">{[x.r.minutes ? `${x.r.minutes} minutes` : '', ...[...x.tags].filter((t) => t !== 'quick' && t !== 'freezer').map((t) => TAGS[t])].filter(Boolean).join(' · ')}</p>
      <div class="facts">
        <div class="fact"><span>One portion</span><strong>{fmt(x.t.kcal)} kcal</strong></div>
        <div class="fact"><span>Protein</span><strong>{fmt(x.t.protein)} g</strong></div>
        <div class="fact"><span>Net carbs</span><strong>{fmt(x.t.net_carbs)} g</strong></div>
        <div class="fact"><span>Fat</span><strong>{fmt(x.t.fat)} g</strong></div>
        <div class="fact"><span>Fibre</span><strong>{fmt(x.t.fibre ?? 0)} g</strong></div>
        <div class="fact"><span>Salt</span><strong>{one(x.t.salt)} g</strong></div>
      </div>
      <div class="lib-n">
        <span>Ingredients for {n} portion{n === 1 ? '' : 's'}</span>
        <span class="row-gap">
          <button class="small-btn" aria-label="One portion less" disabled={n <= 1} onClick={() => setN(n - 1)}>−</button>
          <button class="small-btn" aria-label="One portion more" disabled={n >= 12} onClick={() => setN(n + 1)}>+</button>
        </span>
      </div>
      <ul class="wk-ing">{x.items.map((i) => <li><span>{i.name}</span><span class="nowrap">{fmt((i.grams * n) / x.r.portions)} g</span></li>)}</ul>
      <p>{p.how}</p>
      <p class="muted small">{p.freezes ? `Keeps ${p.fridge_days} day${p.fridge_days === 1 ? '' : 's'} in the fridge, or freeze it the same day.` : p.batch === false && p.fridge_days === 1 ? 'Best eaten right away.' : `Keeps ${p.fridge_days} day${p.fridge_days === 1 ? '' : 's'} in the fridge. Not for the freezer.`} Salt you add yourself is not counted.</p>
      {have ? <p class="ok-text">In your recipes. Change or delete it under Add food, Recipes.</p> : <button class="primary" onClick={onAdd}>Add to my recipes</button>}
    </Sheet>
  );
}
