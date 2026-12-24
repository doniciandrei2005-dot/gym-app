// Recipes: ingredients once, then each cook is a "pot" (batch) with its cooked weight, so the app knows the
// per-100 g values of what you eat and how much is left.
import { useMemo, useState } from 'preact/hooks';
import { saveRecipe, saveBatch, ensureOwnCopy, deleteRecipe, type FoodData } from '../data/food';
import { useUsda, withCommon } from '../data/usda';
import { PORTION, portionServing } from '../data/starters';
import {
  recipePer100, rawWeight, batchLeft, searchFoods, type Food, type RecipeItem, type Batch, type Nutrients,
} from '../rules/nutrition';
import { localDate, uuid, fmtDay } from '../lib/dates';
import { Sheet, Switch } from './ui';

const fmt = (x: number) => Math.round(x).toLocaleString('en-GB');
const parse = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() === '' || !Number.isFinite(n) ? null : n; };

/** Open pots first (what's in the fridge), then every recipe with Cook and Edit. */
export function RecipesSheet({ d, onClose, onEat, onNew, onEdit, onCook, onFinish, onLibrary }: {
  d: FoodData; onClose: () => void; onEat: (b: Batch, recipe: Food) => void; onNew: () => void;
  onEdit: (r: Food) => void; onCook: (r: Food) => void; onFinish: (b: Batch) => void; onLibrary: () => void;
}) {
  const recipes = d.foods.filter((f) => f.kind === 'recipe');
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const open = d.batches
    .filter((b) => !b.finished_at && byId.has(b.recipe_id))
    .map((b) => ({ b, r: byId.get(b.recipe_id)!, left: batchLeft(b, d.entries) }))
    .filter((x) => x.left > 0)
    .reverse();
  const [q, setQ] = useState('');
  const shown = q.trim() ? recipes.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase())) : recipes;
  return (
    <Sheet full title="Recipes" onClose={onClose} closeLabel="Cancel">
      <button class="card wk-card" onClick={onLibrary}>
        <span><strong>Recipe library</strong><small class="muted block">Healthy recipes to add, from breakfasts to snacks</small></span><span class="chev" aria-hidden="true">›</span>
      </button>
      {open.length > 0 && <p class="muted small">In the fridge</p>}
      {open.map(({ b, r, left }) => (
        <div class="list-row">
          <button class="link-row" onClick={() => onEat(b, r)}>
            <span>{r.name}<small class="muted block">Cooked {fmtDay(b.cooked_on).toLowerCase()} · {fmt(left)} g left · {fmt(b.per100.kcal ?? 0)} kcal / 100 g</small></span>
          </button>
          <button class="small-btn" onClick={() => onFinish(b)}>Empty</button>
        </div>
      ))}
      <p class="muted small" style="margin-top:0.75rem">Your recipes</p>
      {recipes.length > 8 && <input type="search" placeholder="Search your recipes" aria-label="Search your recipes" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />}
      {shown.map((r) => (
        <div class="list-row">
          <span>{r.name}<small class="muted block">{d.recipeItems.filter((i) => i.recipe_id === r.id).length} ingredients</small></span>
          <span class="row-gap">
            <button class="small-btn" onClick={() => onEdit(r)}>Edit</button>
            <button class="small-btn" onClick={() => onCook(r)}>Cook</button>
          </span>
        </div>
      ))}
      {!recipes.length && <p class="muted">No recipes yet. Take some from the library, or add your own: type the ingredients once, then after each cook weigh the pot.</p>}
      <button class="secondary" style="margin-top:0.75rem" onClick={onNew}>New recipe</button>
    </Sheet>
  );
}

interface Draft { key: string; food: Food; grams: string }

/** Name and ingredients (raw weights as weighed). Saving goes straight on to "Cook". */
export function RecipeEditor({ d, recipe, onClose, onSaved }: {
  d: FoodData; recipe: Food | null; onClose: () => void; onSaved: (d: FoodData, r: Food) => void;
}) {
  const usda = useUsda();
  const foodsById = new Map(d.foods.map((f) => [f.id, f]));
  const [name, setName] = useState(recipe?.name ?? '');
  const [rows, setRows] = useState<Draft[]>(() => (recipe ? d.recipeItems.filter((i) => i.recipe_id === recipe.id) : [])
    .filter((i) => foodsById.has(i.food_id))
    .map((i) => ({ key: i.id, food: foodsById.get(i.food_id)!, grams: String(i.grams) })));
  const [freezes, setFreezes] = useState(recipe?.prep?.freezes ?? true);
  const [sure, setSure] = useState(false);
  const [q, setQ] = useState('');
  const own = d.foods.filter((f) => f.kind === 'food').map(withCommon);
  const results = useMemo(() => {
    if (q.trim().length < 2) return [];
    const mine = searchFoods(own, q, 8);
    const seen = new Set(own.filter((f) => f.source === 'usda').map((f) => f.source_ref));
    return [...mine, ...(usda ? searchFoods(usda.filter((f) => !seen.has(f.source_ref)), q, 12) : [])];
  }, [q, d, usda]);
  const items = rows.map((r) => ({ food: r.food as Nutrients, grams: parse(r.grams) ?? 0 }));
  const raw = rawWeight(items);
  const ok = name.trim() && rows.length > 0 && rows.every((r) => (parse(r.grams) ?? 0) > 0);

  function save() {
    let data = d;
    const id = recipe?.id ?? uuid();
    const its: RecipeItem[] = rows.map((r, i) => {
      const [d2, own] = ensureOwnCopy(data, r.food);
      data = d2;
      return { id: r.key.startsWith('new:') ? uuid() : r.key, recipe_id: id, food_id: own.id, grams: parse(r.grams)!, position: i };
    });
    // Until the first cook, a recipe's per-100 g assumes nothing is lost or gained (cooked = raw weight).
    const cooked = recipe && d.batches.some((b) => b.recipe_id === recipe.id);
    const per = cooked ? recipe : recipePer100(items, raw || 1);
    const r: Food = {
      ...(per as Nutrients), id, kind: 'recipe', name: name.trim(), brand: null, barcode: null, source: 'own',
      servings: recipe && !cooked && recipe.prep?.portions ? portionServing(raw, recipe.prep.portions) : recipe?.servings ?? [], favourite: recipe?.favourite ?? false,
      prep: { ...(recipe?.prep ?? { fridge_days: 3 }), freezes },
    };
    data = saveRecipe(data, r, its);
    onSaved(data, r);
  }

  return (
    <Sheet full title={recipe ? 'Edit recipe' : 'New recipe'} onClose={onClose} closeLabel="Cancel">
      <div class="form">
        <label>Name<input type="text" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
        <p class="muted small">Ingredients, raw, as you weigh them</p>
        {rows.map((r, i) => (
          <div class="ingredient">
            <span>{r.food.name}</span>
            <input type="text" inputMode="decimal" aria-label={`Grams of ${r.food.name}`} value={r.grams}
              onInput={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, grams: (e.target as HTMLInputElement).value } : x)))} />
            <span class="muted small">g</span>
            <button class="icon-btn icon-sm" aria-label={`Remove ${r.food.name}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button>
          </div>
        ))}
        {rows.length > 0 && <p class="muted small">Raw total {fmt(raw)} g</p>}
        <input type="search" placeholder="Add an ingredient" aria-label="Add an ingredient" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        {results.map((f) => (
          <button class="list-row" onClick={() => { setRows([...rows, { key: 'new:' + uuid(), food: f, grams: '' }]); setQ(''); }}>
            <span>{f.name}{f.source === 'usda' && <small class="muted block">USDA</small>}</span>
            <span class="muted small nowrap">{fmt(f.kcal ?? 0)} kcal</span>
          </button>
        ))}
        <Switch label="Freezes well" hint="The week plan freezes portions for the later days. Off: it is only planned for the first days." checked={freezes} onChange={setFreezes} />
        <button class="primary" disabled={!ok} onClick={save}>{recipe ? 'Save' : 'Save and cook'}</button>
        {recipe && <button class={sure ? 'secondary danger' : 'danger-link muted'} onClick={() => (sure ? onSaved(deleteRecipe(d, recipe.id), recipe) : setSure(true))}>{sure ? 'Tap again to delete this recipe' : 'Delete recipe'}</button>}
      </div>
    </Sheet>
  );
}

/** One cook: weigh the finished pot (food only, not the pot) and the app works out per-100 g values. */
export function CookSheet({ d, recipe, onClose, onSaved, scaled }: {
  d: FoodData; recipe: Food; onClose: () => void; onSaved: (d: FoodData, b: Batch) => void;
  /** From the week plan: the amounts for this cook and how many portions it makes. */
  scaled?: { items: { food: Food; grams: number }[]; portions: number };
}) {
  const foodsById = new Map(d.foods.map((f) => [f.id, f]));
  const its = d.recipeItems.filter((i) => i.recipe_id === recipe.id && foodsById.has(i.food_id));
  const items = scaled ? scaled.items.map((i) => ({ food: i.food as Nutrients, grams: i.grams })) : its.map((i) => ({ food: foodsById.get(i.food_id)! as Nutrients, grams: i.grams }));
  const raw = rawWeight(items);
  const [w, setW] = useState('');
  const [date, setDate] = useState(localDate());
  const cooked = parse(w);
  const per = cooked && cooked > 0 ? recipePer100(items, cooked) : null;
  return (
    <Sheet title={`Cook ${recipe.name}`} onClose={onClose} closeLabel="Cancel">
      <p class="muted small">{(scaled ? scaled.items.map((i) => ({ n: i.food.name, g: i.grams })) : its.map((i) => ({ n: foodsById.get(i.food_id)!.name, g: i.grams }))).map((i) => `${i.n.split(',')[0]} ${fmt(i.g)} g`).join(', ')}. Raw total {fmt(raw)} g.</p>
      {recipe.prep?.how && <p class="small">{recipe.prep.how}</p>}
      <div class="form">
        <label>Cooked weight, g (the food only, without the pot)
          <input type="text" inputMode="decimal" placeholder={`e.g. ${fmt(raw)}`} value={w} onInput={(e) => setW((e.target as HTMLInputElement).value)} />
        </label>
        <button class="link inline" onClick={() => setW(String(raw))}>Nothing lost or added: use the raw total</button>
        <label>Cooked on<input type="date" value={date} max={localDate()} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></label>
        {per && scaled && <p class="ok-text">{scaled.portions} portions of <strong>{fmt(cooked! / scaled.portions)} g</strong> each.</p>}
        {per && (
          <div class="facts">
            <div class="fact"><span>Per 100 g</span><strong>{fmt(per.kcal ?? 0)} kcal</strong></div>
            <div class="fact"><span>Protein</span><strong>{per.protein} g</strong></div>
            <div class="fact"><span>Net carbs</span><strong>{per.net_carbs} g</strong></div>
            <div class="fact"><span>Fat</span><strong>{per.fat} g</strong></div>
          </div>
        )}
        <button class="primary" disabled={!per || !its.length} onClick={() => {
          const b: Batch = { id: uuid(), recipe_id: recipe.id, cooked_on: date, cooked_weight_g: cooked!, per100: per!, finished_at: null };
          // The recipe itself takes the latest cook's values, so it can also be logged without picking a pot.
          let data = saveBatch(d, b);
          const n = scaled?.portions ?? recipe.prep?.portions;
          const servings = n ? [...portionServing(cooked!, n), ...recipe.servings.filter((x) => x.name !== PORTION)] : recipe.servings;
          data = saveRecipe(data, { ...recipe, ...per!, servings }, d.recipeItems.filter((i) => i.recipe_id === recipe.id));
          onSaved(data, b);
        }}>Save cook</button>
      </div>
    </Sheet>
  );
}
