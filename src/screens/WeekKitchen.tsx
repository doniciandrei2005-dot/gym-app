// Week kitchen (idea 136): plan a week of meals around one big cook. The rules are in rules/weekplan.ts.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { cached as cachedTraining } from '../data/training';
import { dayTarget } from '../data/cycling';
import { copyInto, saveWeek, deleteWeek, type FoodData } from '../data/food';
import { STARTERS, addStarter } from '../data/starters';
import { LibrarySheet } from './RecipeLibrary';
import { useUsda } from '../data/usda';
import { eatingStyle } from '../rules/gap';
import { targetFor, type Entry } from '../rules/nutrition';
import {
  planWeek, planDay, typicalOut, outOf, slotMacros, currentPlan, dishOf, canBatch, cookAmounts, storeFor, refit, refillDay, otherIdea, setOut, swapsFor, swapBoxes,
  addM, drift, replacedToday, isDone, entriesFor, planShopping, leftoverBoxes, type WeekPlan, type Slot, type Ctx, type RefitInput, type Aisle, type Macros,
} from '../rules/weekplan';
import { addDays, localDate, uuid, fmtDay } from '../lib/dates';
import { CookSheet } from './Recipes';
import { Info, Sheet } from './ui';
import type { Settings } from '../config/defaults';
import { eatenAt, mealTimes } from '../rules/nutrition';

const fmt = (x: number) => Math.round(x).toLocaleString('en-GB');
const grams = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(g % 100 ? 2 : 1)} kg` : `${Math.round(g)} g`);
const wday = (d: string, long = false) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { weekday: long ? 'long' : 'short' });
const dayNo = (d: string) => String(Number(d.slice(8)));
/** The part of a food name that says what it is. */
const short = (n: string) => n.split(/, | \(/)[0].trim();

const ctxOf = (d: FoodData): Ctx => ({ foods: new Map(d.foods.map((f) => [f.id, f])), items: d.recipeItems, batches: d.batches });
const refitInput = (d: FoodData, s: Settings): RefitInput => {
  const tr = cachedTraining();
  return { today: localDate(), ctx: ctxOf(d), entries: d.entries, targetOf: (x) => dayTarget(x, d.targets, s, tr), style: eatingStyle(d.entries, s.nutrition.meals), cfg: s.nutrition.week };
};
const idsOf = (d: FoodData) => new Set(d.entries.map((e) => e.id));

/** What a planned meal is, in words. */
function slotText(s: Slot, ctx: Ctx): string {
  if (s.kind === 'out') return 'Meal out';
  if (s.kind === 'dish') return ctx.foods.get(s.box!.recipe_id)?.name ?? 'A dish you deleted';
  if (s.kind === 'food') return (s.items ?? []).map((i) => { const f = ctx.foods.get(i.food_id); return f ? short(f.name) : null; }).filter(Boolean).join(', ') || 'Open';
  return 'Open';
}
const itemText = (i: { grams: number; serving_name: string | null; serving_qty: number | null }) => (i.serving_name && i.serving_qty ? `${i.serving_qty} × ${i.serving_name}` : `${fmt(i.grams)} g`);
function slotDetail(s: Slot, ctx: Ctx): string | null {
  if (s.kind === 'dish') return `1 portion, from the ${s.box!.store}`;
  if (s.kind === 'food') return (s.items ?? []).map((i) => { const f = ctx.foods.get(i.food_id); return f ? `${short(f.name)} ${itemText(i)}` : null; }).filter(Boolean).join(' · ');
  return null;
}
const Where = ({ s }: { s: Slot }) => s.kind === 'dish' ? <span class={`wk-pill ${s.box!.store}`}>{s.box!.store === 'fridge' ? 'Fridge' : 'Freezer'}</span> : s.kind === 'out' ? <span class="wk-pill out">Out</span> : null;

/** "Ate it": the planned meal goes into the log, and the plan remembers which entries it made. */
export function eatSlot(d: FoodData, w: WeekPlan, s: Slot, cfg: Settings): FoodData {
  const es: Entry[] = entriesFor(s, w, ctxOf(d), eatenAt(s.date, s.meal, new Date(), mealTimes(d.entries, cfg.nutrition.meals, localDate())), uuid);
  if (!es.length) return d;
  const d2 = copyInto(d, es);
  return saveWeek(d2, { ...w, plan: { ...w.plan, slots: w.plan.slots.map((x) => (x.id === s.id ? { ...x, entry_ids: es.map((e) => e.id) } : x)) } });
}

/** The planned meals of a day that are not eaten yet, by meal key. */
export function plannedFor(d: FoodData, date: string): Map<string, { w: WeekPlan; s: Slot }> {
  const ids = idsOf(d), ctx = ctxOf(d), out = new Map<string, { w: WeekPlan; s: Slot }>();
  const w = [...d.weeks].filter((x) => x.start_date <= date && date < addDays(x.start_date, x.days)).sort((a, b) => a.start_date.localeCompare(b.start_date)).pop();
  if (!w) return out;
  // Something else logged for a meal out: it has happened, nothing left to remind of.
  const rep = replacedToday(w, date, d.entries, ctx);
  for (const s of w.plan.slots) if (s.date === date && s.kind !== 'empty' && !isDone(s, ids) && !(s.kind === 'out' && rep.has(s.id))) out.set(s.meal, { w, s });
  return out;
}

/** A planned meal on the Food tab, with one tap to log it. */
export function PlannedRow({ d, p, onEat }: { d: FoodData; p: { w: WeekPlan; s: Slot }; onEat: () => void }) {
  const ctx = ctxOf(d), m = slotMacros(p.s, p.w.plan, ctx);
  return (
    <div class="wk-planned">
      <span>{slotText(p.s, ctx)}<small class="muted block">{p.s.kind === 'out' ? `Planned, about ${fmt(m.kcal)} kcal. Log what you eat.` : `Planned · ${fmt(m.kcal)} kcal · ${fmt(m.protein)} g P · ${slotDetail(p.s, ctx)}`}</small></span>
      {p.s.kind !== 'out' && <button class="primary pill" onClick={onEat}>Ate it</button>}
    </div>
  );
}

export type WeekView = 'setup' | 'week' | 'cook' | 'shop' | 'starters' | 'library';

/** One line on the Food tab: the plan, what is next in it, and a refit when the week went differently. */
export function WeekCard({ d, s, onOpen, update }: { d: FoodData; s: Settings; onOpen: (v: WeekView) => void; update: (d: FoodData) => void }) {
  const today = localDate();
  const w = currentPlan(d.weeks, today);
  if (!w) return (
    <button class="card wk-card" onClick={() => onOpen('setup')}>
      <span><strong>Plan a week of meals</strong><small class="muted block">One big cook, a shopping list, and your macros worked out</small></span><span class="chev" aria-hidden="true">›</span>
    </button>
  );
  const uncooked = w.plan.dishes.filter((x) => !x.batch_id).length;
  const off = drift(w, today, d.entries, ctxOf(d));
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
  const line = uncooked && today >= w.cook_date ? `Big cook: ${uncooked} dish${uncooked > 1 ? 'es' : ''} to go`
    : uncooked ? `Big cook on ${fmtDay(w.cook_date, false)}` : today < w.start_date ? `Starts ${fmtDay(w.start_date, false)}` : `Until ${fmtDay(addDays(w.start_date, w.days - 1), false)}`;
  return (
    <section class="card wk-cardbox">
      <button class="wk-card" onClick={() => onOpen(uncooked && today >= w.cook_date ? 'cook' : 'week')}>
        <span><strong>Week plan</strong><small class="muted block">{line}</small></span><span class="chev" aria-hidden="true">›</span>
      </button>
      {(off.boxes > 0 || Math.abs(off.kcal) > 150) && (
        <div class="wk-off">
          <span class="small">{cap([off.boxes ? `${off.boxes} portion${off.boxes > 1 ? 's' : ''} not eaten` : '', Math.abs(off.kcal) > 150 ? `today is ${fmt(Math.abs(off.kcal))} kcal ${off.kcal > 0 ? 'over' : 'under'} the plan` : ''].filter(Boolean).join(', '))}</span>
          <button class="small-btn" onClick={() => update(saveWeek(d, refit(w, refitInput(d, s))))}>Refit the rest</button>
        </div>
      )}
    </section>
  );
}

export function WeekSheet({ d, s, view: first, onClose, update }: { d: FoodData; s: Settings; view: WeekView; onClose: () => void; update: (d: FoodData) => void }) {
  const [view, setView] = useState<WeekView>(first);
  const w = currentPlan(d.weeks, localDate());
  const [shown, setShown] = useState<string | null>(w?.id ?? null);
  // After planning next week while this week still runs, the new plan is shown.
  const plan = d.weeks.find((x) => x.id === shown) ?? w;
  const hasDishes = useMemo(() => { const c = ctxOf(d); return d.foods.some((f) => f.kind === 'recipe' && canBatch(f) && dishOf(f.id, c)); }, [d]);
  const v = view === 'starters' ? 'starters' : !plan || view === 'setup' ? 'setup' : view;
  const others = d.weeks.filter((x) => addDays(x.start_date, x.days) > localDate()).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const title = v === 'starters' ? 'Starter dishes' : v === 'setup' ? 'Plan a week' : v === 'cook' ? 'The big cook' : v === 'shop' ? 'Shopping' : 'Your week';
  // Each part starts at its top.
  useEffect(() => { document.querySelector('.sheet.full')?.scrollTo(0, 0); }, [v]);
  if (view === 'library') return <LibrarySheet d={d} update={update} batchOnly onClose={() => setView('setup')} />;
  return (
    <Sheet full title={title} onClose={onClose}>
      {plan && v !== 'setup' && v !== 'starters' && (
        <>
          <div class="segmented small-seg" role="group" aria-label="Part of the plan">
            {([['week', 'Week'], ['cook', 'Big cook'], ['shop', 'Shopping']] as const).map(([k, label]) => <button class={v === k ? 'seg on' : 'seg'} aria-pressed={v === k} onClick={() => setView(k)}>{label}</button>)}
          </div>
          {others.length > 1 && (
            <div class="chips">{others.map((x) => <button class={x.id === plan.id ? 'chip on' : 'chip'} aria-pressed={x.id === plan.id} onClick={() => setShown(x.id)}>From {fmtDay(x.start_date, false)}</button>)}</div>
          )}
        </>
      )}
      {v === 'starters' && <Starters d={d} onAdd={(d2) => { update(d2); setView(first === 'starters' ? 'week' : 'setup'); if (first === 'starters') onClose(); }} />}
      {v === 'setup' && !hasDishes && (
        <>
          <p>The big cook needs dishes. Start with a few that suit it, or add your own under Add food, Recipes.</p>
          <button class="secondary" onClick={() => setView('library')}>Choose from the recipe library</button>
          <Starters d={d} onAdd={update} />
        </>
      )}
      {v === 'setup' && hasDishes && <Setup d={d} s={s} onStarters={() => setView('library')} onMade={(d2, id) => { update(d2); setShown(id); setView('week'); }} onBack={plan ? () => setView('week') : undefined} />}
      {v === 'week' && <Week d={d} s={s} w={plan!} update={update} onNew={() => setView('setup')} />}
      {v === 'cook' && <Cook d={d} w={plan!} update={update} />}
      {v === 'shop' && <PlanShop d={d} w={plan!} update={update} />}
    </Sheet>
  );
}

// ---------------------------------------------------------------- starter dishes

function Starters({ d, onAdd }: { d: FoodData; onAdd: (d: FoodData) => void }) {
  const usda = useUsda();
  const have = new Set(d.foods.filter((f) => f.kind === 'recipe').map((f) => f.name));
  const list = STARTERS.filter((x) => !have.has(x.name));
  const [off, setOff] = useState<string[]>([]);
  const chosen = list.filter((x) => !off.includes(x.name));
  if (!list.length) return <p class="muted">You have all the starter dishes. They are in Add food, Recipes, where you can change or delete them.</p>;
  return (
    <>
      <p class="muted small">Tap one to leave it out. They become your own recipes: change or delete them any time. The amounts follow your calorie target.</p>
      <ul class="shop-list">
        {list.map((x) => {
          const on = !off.includes(x.name);
          return (
            <li class={on ? 'got wk-pick' : 'wk-pick'}>
              <button aria-pressed={on} onClick={() => setOff(on ? [...off, x.name] : off.filter((n) => n !== x.name))}>
                <span class="tick" aria-hidden="true">{on ? '✓' : ''}</span>
                <span>{x.name}<small class="muted block">{!x.prep.freezes ? 'For the first days, not for the freezer' : x.prep.fridge_days < 3 ? 'Rice: 1 day in the fridge, else frozen' : 'Fridge or freezer'}</small></span>
              </button>
            </li>
          );
        })}
      </ul>
      <button class="primary" disabled={!usda || !chosen.length} onClick={() => onAdd(chosen.reduce((x, st) => addStarter(x, st, usda!), d))}>
        {usda ? `Add ${chosen.length} dish${chosen.length === 1 ? '' : 'es'}` : 'Loading the food list…'}
      </button>
    </>
  );
}

// ---------------------------------------------------------------- setup

function Setup({ d, s, onMade, onStarters, onBack }: { d: FoodData; s: Settings; onMade: (d: FoodData, id: string) => void; onStarters: () => void; onBack?: () => void }) {
  const today = localDate(), cfg = s.nutrition.week;
  const dow = (new Date(today + 'T12:00:00').getDay() + 6) % 7; // Monday = 0
  const monday = addDays(today, 7 - dow);
  const [start, setStart] = useState(monday);
  const [cookBack, setCookBack] = useState(1);
  const [outs, setOuts] = useState<string[]>([]);
  const [n, setN] = useState(cfg.dishes);
  const [pins, setPins] = useState<string[]>([]);
  const [bad, setBad] = useState(false);
  const target = targetFor(start, d.targets);
  const typical = useMemo(() => (target ? typicalOut(d.entries, target) : null), [d, target?.id]);
  const [kcal, setKcal] = useState('');
  const ctx = useMemo(() => ctxOf(d), [d]);
  const pool = useMemo(() => d.foods.filter((f) => f.kind === 'recipe' && canBatch(f) && dishOf(f.id, ctx)), [d]);
  const last = [...d.weeks].sort((a, b) => a.start_date.localeCompare(b.start_date)).pop();
  const stock = useMemo(() => d.weeks.flatMap((x) => leftoverBoxes(x, today, idsOf(d), ctx)), [d]);
  if (!target || !typical) return <p class="muted">Set a food target first: the plan is worked out against it.</p>;
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const cook = [addDays(start, -cookBack), today].sort().pop()!;
  const grid = s.nutrition.meals.filter((m) => m.key !== 'snacks');
  const toggle = (k: string) => setOuts(outs.includes(k) ? outs.filter((x) => x !== k) : [...outs, k]);
  const outKcal = Number(kcal.replace(',', '.')) > 0 ? Number(kcal.replace(',', '.')) : typical.kcal;
  const out: Macros = outOf(outKcal, typical);
  const boxes = dates.length * cfg.dishMeals.length - outs.filter((k) => cfg.dishMeals.includes(k.split('|')[1])).length;

  function make() {
    const r = refitInput(d, s);
    const id = uuid();
    const w = planWeek({
      id, start, days: 7, cook, meals: s.nutrition.meals.map((m) => m.key), outs: new Set(outs), out, dishes: n, pins,
      targetOf: r.targetOf, style: r.style, ctx, cfg, last: last?.plan.dishes.map((x) => x.recipe_id), stock, banned: last?.plan.banned,
    });
    if (!w) { setBad(true); return; }
    // A plan for the same week that hasn't been cooked is replaced. Boxes taken from an older plan leave it.
    let d2 = d;
    for (const x of d.weeks) if (x.start_date === start && x.plan.dishes.every((y) => !y.batch_id)) d2 = deleteWeek(d2, x.id);
    if (stock.length) for (const x of d2.weeks) {
      const ids = idsOf(d2);
      if (!leftoverBoxes(x, today, ids, ctx).length) continue;
      d2 = saveWeek(d2, { ...x, plan: { ...x.plan, spare: x.plan.spare.filter((b) => b.store !== 'freezer'), slots: x.plan.slots.map((y) => (y.box?.store === 'freezer' && y.date < today && !isDone(y, ids) ? { ...y, kind: 'empty' as const, box: undefined } : y)) } });
    }
    // Starting today: what is already logged today counts, and the rest of the day is filled around it.
    const today0 = start === today && d.entries.some((e) => e.date === today);
    onMade(saveWeek(d2, today0 ? refit(w, r) : w), id);
  }

  return (
    <>
      <p class="muted small">Starts on</p>
      <div class="chips">
        {[...new Set([monday, addDays(today, 1), today])].map((x) => <button class={x === start ? 'chip on' : 'chip'} aria-pressed={x === start} onClick={() => { setStart(x); setOuts([]); }}>{x === today ? 'Today' : x === addDays(today, 1) ? 'Tomorrow' : fmtDay(x, false)}</button>)}
      </div>
      <h3 class="wk-h">Where are you eating out?</h3>
      <p class="muted small">Tap the meals you won't eat at home.</p>
      <div class="wk-grid" style={{ gridTemplateColumns: `3.4rem repeat(${grid.length}, 1fr)` }}>
        <span />{grid.map((m) => <span class="wk-gh">{m.label}</span>)}
        {dates.map((x) => (
          <>
            <strong class="small">{wday(x)} {dayNo(x)}</strong>
            {grid.map((m) => { const k = `${x}|${m.key}`, on = outs.includes(k); return <button class={on ? 'wk-cell out' : 'wk-cell'} aria-pressed={on} aria-label={`${wday(x, true)} ${m.label.toLowerCase()}`} onClick={() => toggle(k)}>{on ? 'Out' : 'Home'}</button>; })}
          </>
        ))}
      </div>
      {outs.length > 0 && (
        <label class="wk-out">A meal out counts as, kcal <Info>{typical.from ? `The middle of your ${typical.from} biggest single meals in the log.` : 'A typical restaurant plate, until your log has a few.'} Protein, carbs and fat move with it: {fmt(out.protein)} g, {fmt(out.net_carbs)} g and {fmt(out.fat)} g. You can change it per meal later.</Info>
          <input type="text" inputMode="numeric" placeholder={String(typical.kcal)} value={kcal} onInput={(e) => setKcal((e.target as HTMLInputElement).value)} />
        </label>
      )}
      <h3 class="wk-h">The big cook</h3>
      <div class="chips">
        {[2, 1, 0].map((b) => ({ b, day: addDays(start, -b) })).filter((x) => x.day >= today).map(({ b, day }) => <button class={day === cook ? 'chip on' : 'chip'} aria-pressed={day === cook} onClick={() => setCookBack(b)}>{fmtDay(day, false)}</button>)}
      </div>
      <div class="row-between"><span>Dishes</span>
        <span class="mini-stepper"><button aria-label="Fewer dishes" disabled={n <= 1} onClick={() => setN(n - 1)}>−</button><strong>{n}</strong><button aria-label="More dishes" disabled={n >= 4} onClick={() => setN(n + 1)}>+</button></span>
      </div>
      <div class="row-between"><span>Portions</span><strong>{Math.max(0, boxes - stock.length)}{stock.length > 0 && <small class="muted"> + {stock.length} from the freezer</small>}</strong></div>
      <p class="muted small" style="margin-top:0.6rem">Want a dish in particular? Tap it. The rest is picked for you.</p>
      <div class="chips">
        {pool.map((r) => { const on = pins.includes(r.id); return <button class={on ? 'chip on' : 'chip'} aria-pressed={on} onClick={() => setPins(on ? pins.filter((x) => x !== r.id) : [...pins, r.id].slice(-n))}>{r.name}</button>; })}
        <button class="chip" onClick={onStarters}>+ From the library</button>
      </div>
      {bad && <p class="error">No food target for that week yet.</p>}
      <button class="primary big" style="margin-top:1rem" onClick={make}>Make the plan</button>
      {onBack && <button class="ghost" onClick={onBack}>Back to your plan</button>}
    </>
  );
}

// ---------------------------------------------------------------- week

function Week({ d, s, w, update, onNew }: { d: FoodData; s: Settings; w: WeekPlan; update: (d: FoodData) => void; onNew: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const today = localDate(), ctx = useMemo(() => ctxOf(d), [d]), ids = idsOf(d);
  const tr = cachedTraining();
  const rep = replacedToday(w, today, d.entries, ctx);
  /** A day's numbers: planned, or what was logged so far plus today's meals still to come. */
  const dayNow = (date: string): Macros => {
    const es = d.entries.filter((e) => e.date === date);
    if (date > today || !es.length) return planDay(date, w.plan, ctx);
    const eaten = es.reduce((a, e) => addM(a, e), { kcal: 0, protein: 0, net_carbs: 0, fat: 0 });
    return date < today ? eaten : w.plan.slots.filter((x) => x.date === date && !isDone(x, ids) && !rep.has(x.id)).reduce((a, x) => addM(a, slotMacros(x, w.plan, ctx)), eaten);
  };
  const other = (x: Slot) => !isDone(x, ids) && (x.date < today ? d.entries.some((e) => e.date === x.date && e.meal === x.meal) : rep.has(x.id));
  const days = Array.from({ length: w.days }, (_, i) => addDays(w.start_date, i)).map((date) => ({ date, m: dayNow(date), t: dayTarget(date, d.targets, s, tr) }));
  const n = (f: (x: (typeof days)[number]) => boolean) => days.filter((x) => x.t && f(x)).length;
  const fatTop = (t: { fat: number | null; fat_high: number | null }) => t.fat_high ?? (t.fat ? t.fat * 1.1 : Infinity);
  const avg = (k: keyof Macros) => fmt(days.reduce((a, x) => a + x.m[k], 0) / days.length);
  const label = (k: string) => s.nutrition.meals.find((m) => m.key === k)?.label ?? k;
  const slot = w.plan.slots.find((x) => x.id === open);
  return (
    <>
      <div class="glance-row area-food">
        <div class="glance-cell"><strong>{n((x) => x.m.kcal >= x.t!.kcal_low && x.m.kcal <= x.t!.kcal_high)}/{w.days}</strong><small>days in calorie range</small></div>
        <div class="glance-cell"><strong>{n((x) => x.m.protein >= x.t!.protein_floor)}/{w.days}</strong><small>days over protein minimum</small></div>
        <div class="glance-cell"><strong>{n((x) => x.m.fat <= fatTop(x.t!))}/{w.days}</strong><small>days within fat</small></div>
      </div>
      <p class="hint">Average a day: {avg('kcal')} kcal, {avg('protein')} g protein, {avg('net_carbs')} g net carbs, {avg('fat')} g fat. Tap a meal to change it.</p>
      <div class="wk-days">
        {days.map(({ date, m, t }) => (
          <div class={date < today ? 'wk-day past' : 'wk-day'}>
            <div class="wk-date"><strong>{wday(date)}</strong><small class="muted block">{dayNo(date)}</small></div>
            <div>
              {w.plan.slots.filter((x) => x.date === date).map((x) => {
                const done = isDone(x, ids);
                return (
                  <button class={done ? 'wk-meal done' : 'wk-meal'} onClick={() => setOpen(x.id)} aria-label={`${wday(date, true)} ${label(x.meal)}: ${slotText(x, ctx)}`}>
                    <span class="wk-l">{label(x.meal)[0]}</span><span class="wk-n">{other(x) ? 'Something else, as logged' : slotText(x, ctx)}{x.locked && <span aria-label="kept"> 🔒</span>}</span>{done ? <span class="ok-text small">✓</span> : !other(x) && <Where s={x} />}
                  </button>
                );
              })}
              <p class="wk-tot"><strong>{fmt(m.kcal)}</strong> kcal · P {fmt(m.protein)} · C {fmt(m.net_carbs)} · <span class={t && m.fat > fatTop(t) ? 'warn-text' : ''}>F {fmt(m.fat)}</span></p>
            </div>
          </div>
        ))}
      </div>
      {w.plan.spare.length > 0 && (
        <div class="wk-spare">
          <strong class="small">Spare portions</strong>
          {w.plan.spare.map((b, i) => (
            <div class="row-between small"><span>{ctx.foods.get(b.recipe_id)?.name}, in the {b.store}</span>
              {b.store === 'fridge' && <button class="small-btn" onClick={() => update(saveWeek(d, { ...w, plan: { ...w.plan, spare: w.plan.spare.map((x, j) => (j === i ? { ...x, store: 'freezer' as const } : x)) } }))}>I froze it</button>}
              <button class="small-btn" onClick={() => update(saveWeek(d, { ...w, plan: { ...w.plan, spare: w.plan.spare.filter((_, j) => j !== i) } }))}>Gone</button>
            </div>
          ))}
          <p class="hint">Frozen ones are used by your next plan.</p>
        </div>
      )}
      <button class="secondary" onClick={onNew}>Plan another week</button>
      <button class={sure ? 'secondary danger' : 'danger-link muted'} onClick={() => (sure ? update(deleteWeek(d, w.id)) : setSure(true))}>{sure ? 'Tap again to delete this plan' : 'Delete this plan'}</button>
      {slot && <SlotSheet d={d} s={s} w={w} slot={slot} label={label(slot.meal)} onClose={() => setOpen(null)} update={update} />}
    </>
  );
}

function SlotSheet({ d, s, w, slot, label, onClose, update }: { d: FoodData; s: Settings; w: WeekPlan; slot: Slot; label: string; onClose: () => void; update: (d: FoodData) => void }) {
  const r = useMemo(() => refitInput(d, s), [d, s]);
  const ids = idsOf(d), done = isDone(slot, ids), past = slot.date < r.today;
  const m = slotMacros(slot, w.plan, r.ctx);
  const [seen, setSeen] = useState<string[]>([]);
  const [none, setNone] = useState(false);
  const [swap, setSwap] = useState(false);
  const [kcal, setKcal] = useState(String(Math.round(m.kcal)));
  const put = (x: WeekPlan) => update(saveWeek(d, x));
  const set = (x: Partial<Slot>) => put({ ...w, plan: { ...w.plan, slots: w.plan.slots.map((y) => (y.id === slot.id ? { ...y, ...x } : y)) } });
  const swaps = slot.kind === 'dish' && !done && !past ? swapsFor(w, slot, r.today, ids, r.ctx, r.cfg) : [];
  const foods = (slot.items ?? []).map((i) => ({ i, f: r.ctx.foods.get(i.food_id) })).filter((x) => x.f);
  const how = slot.kind === 'dish' ? r.ctx.foods.get(slot.box!.recipe_id)?.prep?.how : null;
  return (
    <Sheet title={`${wday(slot.date, true)} ${label.toLowerCase()}`} onClose={onClose}>
      <p><strong>{slotText(slot, r.ctx)}</strong></p>
      <p class="muted small">{fmt(m.kcal)} kcal · {fmt(m.protein)} g protein · {fmt(m.net_carbs)} g net carbs · {fmt(m.fat)} g fat</p>
      {slot.kind === 'dish' && <p class="small">One portion from the {slot.box!.store}. {slot.box!.store === 'freezer' ? 'Heat it until it steams all the way through. No need to thaw it first.' : 'Heat it until it steams all the way through.'}</p>}
      {how && past === false && !w.plan.dishes.find((x) => x.recipe_id === slot.box!.recipe_id)?.batch_id && !slot.box!.batch_id && <p class="hint">{how}</p>}
      {foods.map(({ i, f }) => (
        <div class="list-row"><span>{f!.name}<small class="muted block">{itemText(i)}</small></span>
          {!done && !past && <button class="small-btn" onClick={() => put([...new Set(w.plan.slots.filter((x) => x.date >= r.today && x.items?.some((y) => y.food_id === f!.id)).map((x) => x.date))].reduce((acc, day) => refillDay(acc, day, r), { ...w, plan: { ...w.plan, banned: [...new Set([...w.plan.banned, f!.id])], slots: w.plan.slots.map((x) => (x.items?.some((y) => y.food_id === f!.id) && x.date >= r.today && !isDone(x, ids) ? { ...x, kind: 'empty' as const, items: undefined, locked: undefined } : x)) } } as WeekPlan))}>Never plan</button>}
        </div>
      ))}
      {done ? <p class="ok-text">In your log ✓ Delete it there to undo.</p> : (
        <>
          {slot.date <= r.today && (slot.kind === 'dish' || slot.kind === 'food') && <button class="primary" onClick={() => { update(eatSlot(d, w, slot, s)); onClose(); }}>Ate it</button>}
          {!past && slot.kind === 'food' && (
            <div class="row-gap">
              <button class="secondary" onClick={() => {
                const avoid = [...seen, ...(slot.items ?? []).map((i) => i.food_id)], x = otherIdea(w, slot.id, avoid, r);
                if (x) { setSeen(avoid); setNone(false); put(x); } else { setSeen([]); setNone(true); }
              }}>Another idea</button>
              <button class={slot.locked ? 'secondary on' : 'secondary'} aria-pressed={!!slot.locked} onClick={() => set({ locked: slot.locked ? undefined : true })}>{slot.locked ? '🔒 Kept' : 'Keep this'}</button>
            </div>
          )}
          {none && <p class="hint">That was the last idea from your foods. Tap again to start over.</p>}
          {swaps.length > 0 && !swap && <button class="secondary" onClick={() => setSwap(true)}>Swap with another day</button>}
          {swap && swaps.map((x) => <button class="list-row" onClick={() => { put(refillDay(refillDay(swapBoxes(w, slot, x, r.ctx, r.cfg), slot.date, r), x.date, r)); onClose(); }}><span>{slotText(x, r.ctx)}<small class="muted block">{fmtDay(x.date, false)}</small></span><span class="chev" aria-hidden="true">›</span></button>)}
          {!past && slot.kind !== 'out' && <button class="secondary" onClick={() => { put(setOut(w, slot.id, w.plan.out, r)); onClose(); }}>I'm eating out</button>}
          {!past && slot.kind === 'out' && (
            <>
              <label>About how many kcal<input type="text" inputMode="numeric" value={kcal} onInput={(e) => setKcal((e.target as HTMLInputElement).value)} /></label>
              <div class="row-gap">
                <button class="secondary" disabled={!(Number(kcal) > 0)} onClick={() => { put(setOut(w, slot.id, outOf(Number(kcal), w.plan.out), r)); onClose(); }}>Save</button>
                <button class="secondary" onClick={() => { put(setOut(w, slot.id, null, r)); onClose(); }}>At home after all</button>
              </div>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- the big cook

function Cook({ d, w, update }: { d: FoodData; w: WeekPlan; update: (d: FoodData) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const ctx = useMemo(() => ctxOf(d), [d]);
  const mine = (id: string) => w.plan.slots.filter((x) => x.box && !x.box.batch_id && x.box.recipe_id === id);
  const cur = w.plan.dishes.find((x) => x.recipe_id === open), curDish = cur && dishOf(cur.recipe_id, ctx);
  const frozen = w.plan.slots.filter((x) => x.box?.store === 'freezer'), fridge = w.plan.slots.filter((x) => x.box?.store === 'fridge');
  if (!w.plan.dishes.length) return <p class="muted">Nothing to cook for this plan.</p>;
  return (
    <>
      <p class="muted small">{fmtDay(w.cook_date, false)}. Amounts are raw. Weigh each finished pot, so the portions and their numbers are exact.</p>
      {w.plan.dishes.map((x) => {
        const dish = dishOf(x.recipe_id, ctx), name = ctx.foods.get(x.recipe_id)?.name ?? 'A dish you deleted';
        const nF = mine(x.recipe_id).filter((y) => y.box!.store === 'fridge').length, nZ = mine(x.recipe_id).length - nF;
        const batch = d.batches.find((b) => b.id === x.batch_id);
        return (
          <section class="wk-dish">
            <div class="card-head"><h3 class="card-title">{name}</h3><strong>{x.portions} portion{x.portions > 1 ? 's' : ''}</strong></div>
            {batch ? <p class="ok-text small">Cooked ✓ {fmt(batch.cooked_weight_g / x.portions)} g a portion, {fmt(((batch.per100.kcal ?? 0) * batch.cooked_weight_g) / 100 / x.portions)} kcal</p> : dish && (
              <>
                <ul class="wk-ing">{cookAmounts(dish, x.portions, w.plan.portion_kcal).map((i) => <li><span>{i.food.name}</span><strong>{grams(i.grams)}</strong></li>)}</ul>
                {dish.recipe.prep?.how && <p class="small">{dish.recipe.prep.how}</p>}
              </>
            )}
            <div class="wk-boxes">{nF > 0 && <span class="wk-pill fridge">{nF} fridge</span>}{nZ > 0 && <span class="wk-pill freezer">{nZ} freezer</span>}</div>
            {!batch && dish && <button class="secondary" onClick={() => setOpen(x.recipe_id)}>Cooked: weigh the pot</button>}
          </section>
        );
      })}
      <section class="wk-dish">
        <h3 class="card-title">Storing it</h3>
        <p class="small">Split it into shallow boxes and put them in the fridge or freezer within 2 hours. Anything with rice: within 1 hour.</p>
        {fridge.length > 0 && <p class="small"><strong>Fridge:</strong> eat by {fmtDay(fridge.map((x) => x.date).sort().pop()!, false)}.</p>}
        {frozen.length > 0 && <p class="small"><strong>Freezer:</strong> from {fmtDay(frozen.map((x) => x.date).sort()[0], false)}. Heat until it steams all the way through; no need to thaw first.</p>}
      </section>
      {cur && curDish && (
        <CookSheet d={d} recipe={curDish.recipe} scaled={{ items: cookAmounts(curDish, cur.portions, w.plan.portion_kcal), portions: cur.portions }} onClose={() => setOpen(null)}
          onSaved={(d2, b) => { update(saveWeek(d2, { ...w, plan: { ...w.plan, dishes: w.plan.dishes.map((x) => (x.recipe_id === cur.recipe_id ? { ...x, batch_id: b.id } : x)), slots: moveCook(w, b.cooked_on, cur.recipe_id, ctx) } })); setOpen(null); }} />
      )}
    </>
  );
}

/** Cooked on another day than planned: the boxes keep from that day on. */
function moveCook(w: WeekPlan, cookedOn: string, recipeId: string, ctx: Ctx): Slot[] {
  if (cookedOn === w.cook_date) return w.plan.slots;
  return w.plan.slots.map((x) => {
    if (!x.box || x.box.batch_id || x.box.recipe_id !== recipeId) return x;
    const st = storeFor(ctx.foods.get(recipeId)!, x.date, cookedOn, 3);
    return { ...x, box: { ...x.box, cooked_on: cookedOn, store: st ?? x.box.store } };
  });
}

// ---------------------------------------------------------------- shopping

const AISLE: Record<Aisle, string> = { meat: 'Meat and fish', veg: 'Vegetables', cupboard: 'Cupboard and dairy', ready: 'Breakfasts and snacks' };

export function PlanShop({ d, w, update }: { d: FoodData; w: WeekPlan; update: (d: FoodData) => void }) {
  const list = useMemo(() => planShopping(w, localDate(), idsOf(d), ctxOf(d)), [d, w]);
  const [copied, setCopied] = useState(false);
  const got = new Set(w.plan.got);
  const amount = (x: (typeof list)[number]) => x.servings ?? grams(x.grams);
  const toggle = (id: string) => update(saveWeek(d, { ...w, plan: { ...w.plan, got: got.has(id) ? w.plan.got.filter((g) => g !== id) : [...w.plan.got, id] } }));
  const text = list.filter((x) => !got.has(x.food_id)).map((x) => `${x.name}: ${amount(x)}`).join('\n');
  if (!list.length) return <p class="muted">Nothing left to buy for this plan.</p>;
  return (
    <>
      <p class="muted small">Everything the plan still needs. Tick what you have at home or in the basket.</p>
      {(Object.keys(AISLE) as Aisle[]).map((a) => { const xs = list.filter((x) => x.aisle === a); return xs.length > 0 && (
        <>
          <h3 class="wk-h">{AISLE[a]}</h3>
          <ul class="shop-list">
            {xs.map((x) => (
              <li class={got.has(x.food_id) ? 'got' : ''}>
                <button onClick={() => toggle(x.food_id)} aria-pressed={got.has(x.food_id)}>
                  <span class="tick" aria-hidden="true">{got.has(x.food_id) ? '✓' : ''}</span><span>{x.name}</span><strong>{amount(x)}</strong>
                </button>
              </li>
            ))}
          </ul>
        </>
      ); })}
      <button class="secondary" onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => {})}>{copied ? 'Copied ✓' : 'Copy what is left as text'}</button>
    </>
  );
}
