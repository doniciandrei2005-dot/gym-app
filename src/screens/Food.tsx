// Food tab: one day's log by meal, bars against the target, add foods, quick add, estimated day.
import { takeFoodDate } from '../lib/route';
import { takeQuick } from '../lib/quick';
import { cached as cachedTraining, bodyweightToday } from '../data/training';
import { proteinAfterTraining } from '../rules/links3';
import { dayTarget } from '../data/cycling';
import { usualMeals, proteinSpread, shoppingList } from '../rules/food5';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { useFood, cachedFood, saveFood, saveEntry, deleteEntry, saveDay, ensureOwnCopy, copyInto, type FoodData } from '../data/food';
import { useUsda, withCommon } from '../data/usda';
import { drinkOf } from '../rules/intake';
import { oddFoods, oddValues, type Odd } from '../rules/foodcheck';
import { lookupBarcode, lookupLabel } from '../data/off';
import { MicroCard, MicroSheet, MicroFields, SupplementSheet } from './Micros';
import { ScanSheet } from './Scan';
import { RecipesSheet, RecipeEditor, CookSheet } from './Recipes';
import { LibrarySheet } from './RecipeLibrary';
import { saveBatch } from '../data/food';
import { WeekCard, WeekSheet, PlannedRow, PlanShop, plannedFor, eatSlot, type WeekView } from './WeekKitchen';
import { currentPlan } from '../rules/weekplan';
import {
  scale, gramsFor, targetFor, defaultMeal, dayTotals, weekAverage, recentFoods, searchFoods, kcalFromMacros,
  batchLeft, copyEntries, copySources, whatFits, lastPortion, repeatPortion, amountChips, macrosLeft, mealTimes, eatenAt, atMinutes, type Fit, type MacrosLeft, type Food as FoodRow, type Entry, type Target, type DayTotals, type Nutrients, type Batch,
} from '../rules/nutrition';
import { addDays, localDate, uuid, fmtDay } from '../lib/dates';
import { weekBudget } from '../rules/balance';
import { eatingStyle, mealPart, closeGap, goalFrom, dayPlan, type GapItem, type GapPlan } from '../rules/gap';
import { fibreSaltDay, fibreTarget } from '../rules/fibresalt';
import { Info, Sheet, Switch, Loading, primeKeyboard } from './ui';
import type { Settings } from '../config/defaults';

const SOURCE: Record<string, string> = { own: '', off: 'Open Food Facts', usda: 'USDA', import: '' };
const fmt = (x: number) => Math.round(x).toLocaleString('en-GB');
const parse = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() === '' || !Number.isFinite(n) ? null : n; };

export function Food() {
  const s = useSettings();
  const [d, err, update] = useFood();
  if (!s || !d) return <Loading err={err} />;
  return <FoodView d={d} s={s} err={err} update={update} />;
}

type Open =
  | { kind: 'add'; meal: string }
  | { kind: 'amount'; meal: string; food: FoodRow; entry?: Entry; batch?: Batch; preset?: { unit: string; qty: number }; fromAdd?: boolean }
  | { kind: 'copy'; meal: string | null }
  | { kind: 'fits' }
  | { kind: 'shop' }
  | { kind: 'week'; view: WeekView }
  | { kind: 'editFood'; food: FoodRow }
  | { kind: 'recipes'; meal: string }
  | { kind: 'library'; meal: string }
  | { kind: 'recipeEdit'; meal: string; recipe: FoodRow | null }
  | { kind: 'cook'; meal: string; recipe: FoodRow }
  | { kind: 'entry'; entry: Entry }
  | { kind: 'new'; meal: string; name: string; barcode?: string; note?: string }
  | { kind: 'scan'; meal: string }
  | { kind: 'looking'; meal: string; code: string }
  | { kind: 'quick'; meal: string }
  | { kind: 'estimate' }
  | { kind: 'odd' }
  | { kind: 'micros'; entry?: Entry }
  | { kind: 'supplement'; meal: string; food?: FoodRow }
  | null;

function FoodView({ d, s, err, update }: { d: FoodData; s: Settings; err: string; update: (d: FoodData) => void }) {
  const today = localDate();
  const [date, setDate] = useState(() => takeFoodDate() ?? today);
  const [open, setOpen] = useState<Open>(() => takeQuick('food') ? { kind: 'add', meal: defaultMeal(new Date().getHours(), s.nutrition.meals) }
    : takeQuick('scan') ? { kind: 'scan', meal: defaultMeal(new Date().getHours(), s.nutrition.meals) } : null);
  const planned = useMemo(() => plannedFor(d, date), [d, date]);
  const day = d.days.find((x) => x.date === date) ?? null;
  const t = useMemo(() => dayTotals(date, today, d.entries, day, s.nutrition), [d, date, s]);
  const target = useMemo(() => dayTarget(date, d.targets, s, cachedTraining()), [d, date, s]);
  const week = useMemo(() => weekAverage(date, today, d.entries, d.days, s.nutrition), [d, date, s]);
  const entries = d.entries.filter((e) => e.date === date).sort((a, b) => (a.eaten_at ?? '').localeCompare(b.eaten_at ?? ''));
  // Foods added since the add sheet opened: it stays open after each add (fast logging) and lists them.
  const [added, setAdded] = useState<string[]>([]);
  const close = () => { setOpen(null); setAdded([]); };
  const [weekView, setWeekView] = useState(false);
  // Protein after training (idea 40): split what is left over the meals still to come today.
  const afterTraining = useMemo(() => {
    const tr = cachedTraining();
    if (date !== today || !target || !tr?.sessions.some((x) => x.date === today)) return null;
    const bw = bodyweightToday(tr);
    const hour = new Date().getHours();
    const mealsLeft = s.nutrition.meals.filter((m) => m.fromHour > hour).length + 1;
    return bw ? proteinAfterTraining(target.protein_floor - t.protein, mealsLeft, bw, s.tips.protein.perMealPerKg) : null;
  }, [date, t, target, s]);
  // Round 5: meals you repeat (64), protein spread over the day (66).
  const usual = useMemo(() => usualMeals(d.entries.filter((e) => e.date >= addDays(today, -60))), [d]);
  const spread = useMemo(() => { const tr = cachedTraining(); return proteinSpread(entries, tr ? bodyweightToday(tr) : null, s.nutrition.meals); }, [d, date, s]);
  const addUsual = (meal: string, foodIds: string[]) => {
    const src = foodIds.map((id) => [...d.entries].filter((e) => e.food_id === id && e.meal === meal).sort((a, b) => a.date.localeCompare(b.date)).pop()).filter((e): e is Entry => !!e);
    update(copyInto(d, stamp(copyEntries(src, date, meal, new Date().toISOString(), uuid))));
  };
  const budget = useMemo(() => {
    // The week's total uses the plain target: calorie cycling moves calories between days, not in or out of the week.
    const base = targetFor(today, d.targets);
    if (!target || !base || date !== today) return null;
    return weekBudget(today, base, (x) => {
      const tt = dayTotals(x, today, d.entries, d.days.find((y) => y.date === x) ?? null, s.nutrition);
      return tt.status === 'empty' ? null : { kcal: tt.kcal, protein: tt.protein };
    });
  }, [d, date, target, s]);

  /** A pot of a recipe, as a food with that pot's per-100 g values. */
  const potFood = (b: Batch, r: FoodRow): FoodRow => ({ ...r, ...b.per100, name: r.name });
  /** Picking a recipe uses its newest pot that still has food in it, else the recipe's own values. */
  function pick(meal: string, f: FoodRow, fromAdd = false) {
    if (f.kind === 'recipe') {
      const b = [...d.batches].reverse().find((x) => x.recipe_id === f.id && !x.finished_at && batchLeft(x, d.entries) > 0);
      if (b) { setOpen({ kind: 'amount', meal, food: potFood(b, f), batch: b, fromAdd }); return; }
    }
    setOpen({ kind: 'amount', meal, food: f, fromAdd });
  }
  /** One tap on + next to a recent food: the same amount as last time, straight into the log. */
  function repeatFood(meal: string, f: FoodRow) {
    const last = lastPortion(d.entries, f.id);
    const e = last && repeatPortion(f, last, date, meal, at(meal), uuid());
    if (!e) { pick(meal, f, true); return; }
    update(saveEntry(d, e));
    setAdded((a) => [...a, `${e.name} ${amountText(e)}`]);
  }
  /** Copies entries to today as new entries (the originals stay where they are). */
  const copyToToday = (src: Entry[]) => update(copyInto(d, stamp(copyEntries(src, today, null, new Date().toISOString(), uuid))));

  /** Your own foods first (typed or scanned before), then Open Food Facts; not found = type it in. */
  async function onBarcode(meal: string, code: string) {
    const mine = d.foods.find((f) => f.barcode === code);
    if (mine) { setOpen({ kind: 'amount', meal, food: mine }); return; }
    setOpen({ kind: 'looking', meal, code });
    const r = await lookupBarcode(code);
    if ('found' in r && r.found) setOpen({ kind: 'amount', meal, food: r.food });
    else setOpen({ kind: 'new', meal, name: '', barcode: code, note: 'error' in r ? `${r.error} Type it in from the label; it stays saved for next time.` : 'Not in Open Food Facts. Type it in from the label once; next time the scan finds it.' });
  }
  // Products scanned before the app kept drink details (idea 150) or label vitamins: looked up once, a few at a time.
  useEffect(() => {
    const recent = new Set(d.entries.filter((e) => e.date >= addDays(today, -30)).map((e) => e.food_id));
    const todo = d.foods.filter((x) => x.source === 'off' && x.barcode && recent.has(x.id) && !x.extra?.microsChecked).slice(0, 8);
    if (!todo.length) return;
    void Promise.all(todo.map(async (x) => { const e = await lookupLabel(x.barcode!);
      if (!e) return null;
      // Drink details only where they were never looked at, and not for calorie-rich foods.
      const { micros, microsChecked, ...drink } = e;
      return { ...x, extra: { ...(x.extra?.checked || (x.kcal ?? 999) > 90 ? {} : drink), ...(micros ? { micros } : {}), ...(x.extra ?? {}), checked: true, microsChecked } }; }))
      .then((xs) => { let out = cachedFood() ?? d; for (const x of xs) if (x) out = saveFood(out, x); if (xs.some(Boolean)) update(out); });
  }, []);
  // Real meal times (idea 154): another day, or a meal long past, gets the meal's usual time.
  const usualAt = useMemo(() => mealTimes(d.entries, s.nutrition.meals, today), [d, today]);
  const at = (meal: string, i = 0, day = date) => eatenAt(day, meal, new Date(), usualAt, i);
  const stamp = (es: Entry[]) => es.map((e, i) => ({ ...e, eaten_at: at(e.meal, i, e.date) }));
  // Foods whose saved values can't be right (idea 153).
  const odd = useMemo(() => oddFoods(d.foods, d.entries, s.nutrition.alcoholKcalPerG), [d, s]);
  const setDay = async (changes: Parameters<typeof saveDay>[2]) => update(await saveDay(d, date, changes));

  return (
    <>
      {err && <p class="note">{err}</p>}
      <div class="week-nav">
        <button class="icon-btn icon-sm" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}>‹</button>
        {date === today ? <strong>{fmtDay(date)}</strong>
          : <button class="link" aria-label={`${fmtDay(date)}. Back to today`} onClick={() => setDate(today)}><strong>{fmtDay(date)}</strong> <small>· back to today</small></button>}
        <button class="icon-btn icon-sm" aria-label="Next day" disabled={date >= today} onClick={() => setDate(addDays(date, 1))}>›</button>
      </div>

      <section class="card">
        <div class="row-between">
          <div>
            <div class="big-stat">{fmt(t.kcal)}<small> kcal</small></div>
            <p class="stat-sub">{target ? leftText(t, target) : 'No target set yet'}</p>
            {afterTraining && <p class="stat-sub ok-text">Trained today: {afterTraining.left} g protein to go, about {afterTraining.each} g in each of your {afterTraining.meals} meal{afterTraining.meals > 1 ? 's' : ''} left.</p>}
          </div>
          <StatusBadge t={t} />
        </div>
        {budget && (
          <div class="segmented small-seg" role="group" aria-label="View" style="margin-top:0.6rem">
            <button class={!weekView ? 'seg on' : 'seg'} aria-pressed={!weekView} onClick={() => setWeekView(false)}>Today</button>
            <button class={weekView ? 'seg on' : 'seg'} aria-pressed={weekView} onClick={() => setWeekView(true)}>This week</button>
          </div>
        )}
        {budget && weekView ? (
          <div class="week-budget">
            <div class="row-between"><span>Calories left this week <Info>Week from Monday at {fmt(budget.weekKcal / 7)} kcal a day. A day you didn't log counts at the target, so it doesn't free up calories.</Info></span><strong>{fmt(budget.kcalLeft)} kcal</strong></div>
            <div class="row-between"><span>Protein left this week</span><strong>{fmt(Math.max(0, budget.proteinLeft))} g</strong></div>
            <div class="row-between"><span>Each day from today ({budget.daysLeft} days)</span><strong>{fmt(budget.perDay)} kcal</strong></div>

          </div>
        ) : target && <Bars t={t} target={target} week={week} />}
        {!weekView && target && <FibreSalt entries={entries} kcalTarget={target.kcal} s={s} />}
        {week && <p class="week-avg small">7-day average <strong>{fmt(week.kcal)}</strong> kcal, <strong>{week.protein}</strong> g protein {target && <Info>From {week.n} logged day{week.n === 1 ? '' : 's'}. The small bars on the right show it for each number.</Info>}</p>}
        {target?.cycled && <p class="hint">{target.cycled === 'up' ? `Training day: +${s.nutrition.cycling!.plus} kcal, as carbs.` : 'Rest day: a little less, as carbs; the week adds up the same.'}</p>}
        {spread && entries.length > 0 && (
          <p class="protein-spread small">Protein in {spread.dose} g doses: <strong>{spread.hit} of {spread.of}</strong> meals{' '}
            ({spread.per.filter((m) => m.g > 0).map((m) => `${m.label.toLowerCase()} ${m.g} g`).join(', ')}) <Info>Four doses spread out build a little more muscle than the same protein in two.</Info></p>
        )}
        {t.carbsAreTotal && <p class="hint">Carbs on this day are total carbs (Cronometer before 16 Nov), not net.</p>}
        <div class="row-gap food-more">
          {date === today && target && t.basis !== 'estimate' && target.kcal - t.kcal > 0 && <button class="secondary" onClick={() => setOpen({ kind: 'fits' })}>What fits?</button>}
          {!entries.length && t.basis !== 'estimate' && <button class="secondary" onClick={() => setOpen({ kind: 'copy', meal: null })}>Copy a day</button>}
          {date === today && <button class="secondary" onClick={() => setOpen({ kind: 'shop' })}>Shopping</button>}
          <button class="secondary" onClick={() => setOpen({ kind: 'estimate' })}>{t.basis === 'estimate' ? 'Edit estimate' : 'Estimate'}</button>
          {t.basis === 'entries' && date < today && (
            <button class={day?.status === 'partly' ? 'toggle on' : 'toggle'} aria-pressed={day?.status === 'partly'} onClick={() => setDay({ status: day?.status === 'partly' ? null : 'partly' })}>Meals missing</button>
          )}
        </div>
        {date < today && t.basis === 'entries' && t.status === 'partly' && day?.status !== 'partly' && (
          <p class="hint" style="margin-top:0.5rem">Only {fmt(t.kcal)} kcal logged and the day was never finished, so it is left out of averages and targets as meals missing.{' '}
            <button class="link" onClick={() => setDay({ status: 'logged' })}>It was a complete day</button></p>
        )}
        {date === today && t.basis === 'entries' && t.status === 'open' && (
          <button class="secondary" style="margin-top:0.5rem;width:100%" onClick={() => setDay({ status: 'logged' })}>✓ Finish logging today</button>
        )}
        {date === today && t.basis === 'entries' && day?.status === 'logged' && (
          <p class="hint" style="margin-top:0.5rem">Day finished ✓ It now counts as a complete day: on or off target, the weekly numbers and the maintenance estimate.{' '}
            <button class="link" onClick={() => setDay({ status: null })}>Reopen day</button></p>
        )}
      </section>

      {t.basis !== 'estimate' && <MicroCard d={d} s={s} date={date} today={today} onOpen={() => setOpen({ kind: 'micros' })} />}
      {odd.length > 0 && (
        <button class="card morning-line" onClick={() => setOpen({ kind: 'odd' })}>
          <span><strong>{odd.length === 1 ? 'A food looks wrong' : `${odd.length} foods look wrong`}</strong> <span class="muted">Check the saved values</span></span><span class="link">Check</span>
        </button>
      )}
      {date === today && t.basis !== 'estimate' && <WeekCard d={d} s={s} update={update} onOpen={(view) => setOpen({ kind: 'week', view })} />}

      {s.nutrition.meals.map((m) => {
        const p = t.basis !== 'estimate' ? planned.get(m.key) : undefined;
        const plan = p && <PlannedRow d={d} p={p} onEat={() => update(eatSlot(d, p.w, p.s, s))} />;
        const es = entries.filter((e) => e.meal === m.key);
        const kcal = es.reduce((a, e) => a + e.kcal, 0), prot = es.reduce((a, e) => a + e.protein, 0);
        const mine = usual.filter((u) => u.meal === m.key);
        const add = () => { primeKeyboard(); setOpen({ kind: 'add', meal: m.key }); };
        // Nothing eaten yet: one line, with your usual meal as a tap.
        if (!es.length) return (
          <section class="card meal meal-empty">
            <div class="row-between"><h2 class="card-title">{m.label}</h2><button class="add-plus" aria-label={`Add food to ${m.label.toLowerCase()}`} onClick={add}>+</button></div>
            {plan}
            {!plan && mine.length > 0 && (
              <div class="chips usual-meals">
                {mine.map((u) => (
                  <button class="chip" onClick={() => addUsual(m.key, u.foods.map((x) => x.foodId))} aria-label={`Add your usual: ${u.foods.map((x) => x.name).join(', ')}`}>
                    ⟳ {u.foods.map((x) => short(x.name)).join(' + ')}
                  </button>
                ))}
              </div>
            )}
          </section>
        );
        return (
          <section class="card meal">
            <div class="row-between">
              <h2 class="card-title">{m.label}</h2>
              <span class="meal-sum"><strong>{fmt(kcal)}</strong> kcal · <strong>{fmt(prot)}</strong> g P</span>
            </div>
            {es.map((e) => (
              <button class="list-row" onClick={() => setOpen({ kind: 'entry', entry: e })}>
                <span>{e.name}<small class="muted block">{amountText(e)}</small></span>
                <span class="food-num"><strong>{fmt(e.kcal)}</strong><small class="muted block">{Math.round(e.protein)} g P</small></span>
              </button>
            ))}
            {plan}
            <div class="row-between">
              <button class="link" onClick={add}>+ Add food</button>
              {date !== today && <button class="link" onClick={() => copyToToday(es)}>Copy to today</button>}
            </div>
          </section>
        );
      })}
      {t.basis !== 'estimate' && (
        <div class="start-bar food-bar">
          <button class="primary big" onClick={() => { primeKeyboard(); setOpen({ kind: 'add', meal: defaultMeal(new Date().getHours(), s.nutrition.meals) }); }}>Add food</button>
          <button class="primary big" onClick={() => setOpen({ kind: 'scan', meal: defaultMeal(new Date().getHours(), s.nutrition.meals) })}>Scan</button>
        </div>
      )}

      {open?.kind === 'add' && (
        <AddSheet d={d} s={s} meal={open.meal} onClose={close} added={added}
          onPick={(food) => pick(open.meal, food, true)} onRepeat={(food) => repeatFood(open.meal, food)}
          onRecipes={() => setOpen({ kind: 'recipes', meal: open.meal })}
          onNew={(name) => setOpen({ kind: 'new', meal: open.meal, name })}
          onQuick={() => setOpen({ kind: 'quick', meal: open.meal })} onSupplement={() => setOpen({ kind: 'supplement', meal: open.meal })}
          onMeal={(meal) => setOpen({ kind: 'add', meal })} onCopy={() => setOpen({ kind: 'copy', meal: open.meal })}
          onScan={() => setOpen({ kind: 'scan', meal: open.meal })} />
      )}
      {open?.kind === 'micros' && <MicroSheet d={d} s={s} date={open.entry?.date ?? date} today={today} update={update} entry={open.entry} onClose={() => setOpen(open.entry ? { kind: 'entry', entry: open.entry } : null)} />}
      {open?.kind === 'supplement' && (
        <SupplementSheet food={open.food} onClose={close} onSave={(f) => {
          let out = saveFood(d, f);
          if (!open.food) out = saveEntry(out, { ...scale(f, 1), id: uuid(), date, meal: open.meal, eaten_at: at(open.meal), food_id: f.id, name: f.name, grams: 1, serving_name: f.servings[0].name, serving_qty: 1 });
          update(out);
          close();
        }} />
      )}
      {open?.kind === 'scan' && <ScanSheet onClose={close} onCode={(code) => onBarcode(open.meal, code)} />}
      {open?.kind === 'looking' && <Sheet title="Looking it up…" onClose={close} closeLabel="Cancel"><p class="muted">Barcode {open.code}</p></Sheet>}
      {open?.kind === 'amount' && (
        <AmountSheet food={open.food} meal={open.meal} entry={open.entry} preset={open.preset} s={s}
          target={target} before={open.entry ? withoutEntry(t, open.entry) : t}
          left={open.batch ? batchLeft(open.batch, d.entries.filter((x) => x.id !== open.entry?.id)) : undefined}
          lastTime={open.entry ? undefined : lastPortion(d.entries, open.food.id)}
          onFix={open.entry || open.batch || open.food.source === 'usda' || open.food.extra?.ok ? undefined : (set) => {
            const food = { ...open.food, ...set };
            if (d.foods.some((x) => x.id === food.id)) update(saveFood(d, food));
            setOpen({ ...open, food });
          }}
          onClose={() => (open.fromAdd ? setOpen({ kind: 'add', meal: open.meal }) : close())} onSave={(e) => {
            const [d2, own] = ensureOwnCopy(d, open.food);
            update(saveEntry(d2, { ...e, food_id: own.id, batch_id: open.batch?.id ?? null, date: open.entry?.date ?? date, eaten_at: open.entry ? e.eaten_at : at(e.meal) }));
            // Added from search: back to search for the next food (Done closes it).
            if (open.fromAdd && !open.entry) { setAdded((a) => [...a, `${e.name} ${amountText(e)}`]); setOpen({ kind: 'add', meal: e.meal }); }
            else close();
          }} />
      )}
      {open?.kind === 'copy' && (
        <CopySheet d={d} s={s} date={date} meal={open.meal} onClose={close} onCopy={(src) => {
          update(copyInto(d, stamp(copyEntries(src, date, open.meal, new Date().toISOString(), uuid))));
          close();
        }} />
      )}
      {open?.kind === 'fits' && target && (
        <FitsSheet d={d} s={s} fits={whatFits(d.foods, d.entries, macrosLeft(t, target))} onClose={close}
          left={{ ...macrosLeft(t, target), fibre: t.fibre !== null ? fibreTarget(target.kcal, s.tips.fibrePer1000Kcal) - t.fibre : null }}
          onAddAll={(es) => { update(copyInto(d, stamp(es))); close(); }}
          onPick={(x) => setOpen({ kind: 'amount', meal: defaultMeal(new Date().getHours(), s.nutrition.meals), food: x.food, preset: x.serving_name && x.serving_qty ? { unit: x.serving_name, qty: x.serving_qty } : { unit: 'g', qty: x.grams } })} />
      )}
      {open?.kind === 'editFood' && (
        <NewFoodSheet food={open.food} name={open.food.name} s={s} onClose={close} onSave={(f) => { update(saveFood(d, f)); close(); }} />
      )}
      {open?.kind === 'recipes' && (
        <RecipesSheet d={d} onClose={close}
          onEat={(b, r) => setOpen({ kind: 'amount', meal: open.meal, food: potFood(b, r), batch: b })}
          onNew={() => setOpen({ kind: 'recipeEdit', meal: open.meal, recipe: null })}
          onEdit={(r) => setOpen({ kind: 'recipeEdit', meal: open.meal, recipe: r })}
          onCook={(r) => setOpen({ kind: 'cook', meal: open.meal, recipe: r })}
          onLibrary={() => setOpen({ kind: 'library', meal: open.meal })}
          onFinish={(b) => update(saveBatch(d, { ...b, finished_at: new Date().toISOString() }))} />
      )}
      {open?.kind === 'library' && <LibrarySheet d={d} update={update} onClose={() => setOpen({ kind: 'recipes', meal: open.meal })} />}
      {open?.kind === 'recipeEdit' && (
        <RecipeEditor d={d} recipe={open.recipe} onClose={() => setOpen({ kind: 'recipes', meal: open.meal })} onSaved={(d2, r) => {
          update(d2);
          setOpen(open.recipe ? { kind: 'recipes', meal: open.meal } : { kind: 'cook', meal: open.meal, recipe: r });
        }} />
      )}
      {open?.kind === 'cook' && (
        <CookSheet d={d} recipe={open.recipe} onClose={() => setOpen({ kind: 'recipes', meal: open.meal })} onSaved={(d2) => {
          update(d2);
          setOpen({ kind: 'recipes', meal: open.meal });
        }} />
      )}
      {open?.kind === 'entry' && (
        <EntrySheet entry={open.entry} d={d} s={s} onClose={close}
          onEdit={(food) => {
            const b = open.entry.batch_id ? d.batches.find((x) => x.id === open.entry.batch_id) : undefined;
            setOpen({ kind: 'amount', meal: open.entry.meal, food: b ? potFood(b, food) : food, entry: open.entry, batch: b });
          }}
          onEditFood={(food) => setOpen(food.extra?.supplement ? { kind: 'supplement', meal: open.entry.meal, food } : { kind: 'editFood', food })}
          onMicros={() => setOpen({ kind: 'micros', entry: open.entry })}
          onMove={(meal) => { update(saveEntry(d, { ...open.entry, meal })); close(); }}
          onMoveDay={(day) => { update(saveEntry(d, { ...open.entry, date: day, eaten_at: at(open.entry.meal, 0, day) })); close(); }}
          onTime={(min) => { const e = { ...open.entry, eaten_at: atMinutes(open.entry.date, min) }; update(saveEntry(d, e)); setOpen({ kind: 'entry', entry: e }); }}
          onCopyToday={() => { copyToToday([open.entry]); close(); }}
          onDelete={() => { update(deleteEntry(d, open.entry.id)); close(); }} />
      )}
      {open?.kind === 'new' && (
        <NewFoodSheet name={open.name} barcode={open.barcode} note={open.note} s={s} onClose={close} onSave={(f) => {
          update(saveFood(d, f));
          setOpen({ kind: 'amount', meal: open.meal, food: f });
        }} />
      )}
      {open?.kind === 'quick' && (
        <QuickSheet meal={open.meal} s={s} onClose={close} onSave={(e) => { update(saveEntry(d, { ...e, date, eaten_at: at(e.meal) })); close(); }} />
      )}
      {open?.kind === 'shop' && <ShopSheet d={d} update={update} onClose={close} />}
      {open?.kind === 'week' && <WeekSheet d={d} s={s} view={open.view} update={update} onClose={close} />}
      {open?.kind === 'odd' && (
        <Sheet title="Check these foods" onClose={close} closeLabel="Done">
          <p class="muted small">Fixes apply from now on. Food you already logged keeps its numbers.</p>
          {!odd.length && <p>All fine now.</p>}
          {odd.slice(0, 20).map((x) => (
            <div class="odd-food" key={x.food.id}>
              <strong>{x.food.name}</strong>
              <OddList odd={x.odd} onFix={(set) => update(saveFood(d, { ...x.food, ...set }))} />
              <div class="row-gap"><button class="link" onClick={() => setOpen({ kind: 'editFood', food: x.food })}>Edit</button>
                <button class="link" onClick={() => update(saveFood(d, { ...x.food, extra: { ...(x.food.extra ?? {}), ok: true } }))}>It's right</button></div>
            </div>
          ))}
        </Sheet>
      )}
      {open?.kind === 'estimate' && (
        <EstimateSheet s={s} t={t} day={day} onClose={close} onSave={async (c) => { await setDay(c); close(); }} />
      )}
    </>
  );
}

/** First two words of a food name, for chips. */
const short = (n: string) => n.split(/[ ,(]+/).filter(Boolean).slice(0, 2).join(' ');

/** Shopping list: from your week plan when there is one, else (idea 67) what you actually ate over the last 2 weeks. */
function ShopSheet({ d, onClose, update }: { d: FoodData; onClose: () => void; update: (d: FoodData) => void }) {
  const w = currentPlan(d.weeks, localDate());
  const [usual, setUsual] = useState(!w);
  const [days, setDays] = useState(7);
  const list = useMemo(() => shoppingList(d.entries, localDate(), 14, days), [d, days]);
  const [got, setGot] = useState<string[]>([]);
  const text = list.map((x) => `${x.name}: ${x.grams >= 1000 ? `${(x.grams / 1000).toFixed(1)} kg` : `${x.grams} g`}`).join('\n');
  return (
    <Sheet title="Shopping list" onClose={onClose}>
      {w && (
        <div class="segmented small-seg" role="group" aria-label="Which list">
          <button class={!usual ? 'seg on' : 'seg'} aria-pressed={!usual} onClick={() => setUsual(false)}>Week plan</button>
          <button class={usual ? 'seg on' : 'seg'} aria-pressed={usual} onClick={() => setUsual(true)}>What you usually eat</button>
        </div>
      )}
      {w && !usual ? <PlanShop d={d} w={w} update={update} /> : <>
      <div class="segmented small-seg" role="group" aria-label="For how many days">
        {[3, 7, 14].map((n) => <button class={n === days ? 'seg on' : 'seg'} aria-pressed={n === days} onClick={() => setDays(n)}>{n} days</button>)}
      </div>
      {list.length ? (
        <ul class="shop-list">
          {list.map((x) => (
            <li class={got.includes(x.name) ? 'got' : ''}>
              <button onClick={() => setGot(got.includes(x.name) ? got.filter((g) => g !== x.name) : [...got, x.name])} aria-pressed={got.includes(x.name)}>
                <span class="tick" aria-hidden="true">{got.includes(x.name) ? '✓' : ''}</span>
                <span>{x.name}</span>
                <strong>{x.grams >= 1000 ? `${(x.grams / 1000).toFixed(1)} kg` : `${x.grams} g`}</strong>
              </button>
            </li>
          ))}
        </ul>
      ) : <p class="muted">Log food on 3 or more days of the last 2 weeks and your list shows up here.</p>}
      {list.length > 0 && <button class="secondary" onClick={() => navigator.clipboard?.writeText(text).catch(() => {})}>Copy as text</button>}
      <p class="hint">Amounts are what you ate on average per logged day over the last 2 weeks, times {days}, as eaten (cooked weight where you log cooked). Foods eaten only once are left out.</p>
      </>}
    </Sheet>
  );
}

function leftText(t: DayTotals, target: Target): string {
  const kcal = target.kcal - t.kcal;
  const p = target.protein_floor - t.protein;
  const kcalPart = kcal >= 0 ? `${fmt(kcal)} kcal left` : `${fmt(-kcal)} kcal over target`;
  const pPart = p > 0 ? `${Math.ceil(p)} g protein to your minimum` : 'protein minimum reached';
  return `${kcalPart}, ${pPart}`;
}

/** Day totals with one entry taken out, for showing a change to that entry against the target. */
function withoutEntry(t: DayTotals, e: Entry): DayTotals {
  if (t.basis !== 'entries') return t;
  return { ...t, kcal: t.kcal - e.kcal, protein: t.protein - e.protein, carbs: t.carbs - e.net_carbs, fat: t.fat - e.fat };
}

function StatusBadge({ t }: { t: DayTotals }) {
  const map: Record<DayTotals['status'], [string, string]> = {
    logged: ['Logged', 'ok'], estimated: ['Estimated', 'warn'], partly: ['Meals missing', 'warn'], open: ['In progress', ''], empty: ['Nothing yet', ''],
  };
  const [label, cls] = map[t.status];
  return <span class={'badge ' + cls}>{label}</span>;
}

/** Bars: fill = eaten; the shaded zone is the allowed band, the line is the target.
 *  The small upright bar on the right of each is the last 7 days' average on the same scale.
 *  With `add`, a lighter piece after the fill shows what a food would add, coloured by where the day ends up. */
type Week = ReturnType<typeof weekAverage>;
type Portion = { kcal: number; protein: number; net_carbs: number; fat: number };
function Bars({ t, target, week, add }: { t: DayTotals; target: Target; week: Week; add?: Portion }) {
  const kcalGood = (x: number) => (x > target.kcal_high ? false : x >= target.kcal_low ? true : null);
  const fatGood = (x: number) => (target.fat_high && x > target.fat_high ? false : null);
  // Net carbs have no band: when adding a food, flag ending more than 10% past the target.
  const carbsGood = (x: number) => (add && target.net_carbs && x > target.net_carbs * 1.1 ? false : null);
  const rows: { label: string; v: number; plus: number; avg: number | null; goal: number; low?: number | null; high?: number | null; unit: string; good: (x: number) => boolean | null }[] = [
    { label: 'Calories', v: t.kcal, plus: add?.kcal ?? 0, avg: week?.kcal ?? null, goal: target.kcal, low: target.kcal_low, high: target.kcal_high, unit: 'kcal', good: kcalGood },
    { label: 'Protein', v: t.protein, plus: add?.protein ?? 0, avg: week?.protein ?? null, goal: target.protein, low: target.protein_floor, high: null, unit: 'g', good: (x) => (x >= target.protein_floor ? true : null) },
    ...(target.net_carbs ? [{ label: t.carbsAreTotal ? 'Carbs (total)' : 'Net carbs', v: t.carbs, plus: add?.net_carbs ?? 0, avg: week?.carbs ?? null, goal: target.net_carbs, unit: 'g', good: carbsGood }] : []),
    ...(target.fat ? [{ label: 'Fat', v: t.fat, plus: add?.fat ?? 0, avg: week?.fat ?? null, goal: target.fat, low: target.fat_low, high: target.fat_high, unit: 'g', good: fatGood }] : []),
  ];
  const cls = (g: boolean | null) => (g === false ? ' over' : g ? ' good' : '');
  return (
    <div class="macro-bars">
      {rows.map((r) => {
        const after = r.v + r.plus;
        const g = r.good(after);
        const max = Math.max(r.goal * 1.25, after, r.avg ?? 0);
        const pct = (x: number) => `${Math.min(100, (x / max) * 100)}%`;
        const span = (lo: number, hi: number | null | undefined) => (hi != null ? `calc(${pct(hi)} - ${pct(lo)})` : `calc(100% - ${pct(lo)})`);
        return (
          <div class={week ? 'macro with-week' : 'macro'}>
            <div>
              <div class="row-between small"><span>{r.label}</span><span class={g === true ? 'ok-text' : g === false ? 'warn-text' : 'muted'}>{add && <span class="macro-plus">+{fmt(r.plus)} → </span>}<strong>{fmt(after)}</strong> / {fmt(r.goal)} {r.unit}</span></div>
              <div class="macro-track">
                {r.low != null && <div class="macro-band" style={{ left: pct(r.low), width: span(r.low, r.high) }} />}
                {add && r.plus > 0 && <div class={'macro-add' + cls(g)} style={{ left: pct(r.v), width: `calc(${pct(after)} - ${pct(r.v)})` }} />}
                <div class={'macro-fill' + cls(add ? r.good(r.v) : g)} style={{ width: pct(r.v) }} />
                <div class="macro-goal" style={{ left: pct(r.goal) }} />
              </div>
            </div>
            {week && (
                <div class="macro-week" title={r.avg != null ? `7-day average ${fmt(r.avg)} ${r.unit}` : 'No 7-day average'} aria-label={r.avg != null ? `${r.label}, 7-day average ${fmt(r.avg)} ${r.unit}` : `${r.label}, no 7-day average`}>
                  {r.low != null && <div class="macro-band" style={{ bottom: pct(r.low), height: span(r.low, r.high) }} />}
                  {r.avg != null && <div class={'macro-fill' + cls(r.good(r.avg))} style={{ height: pct(r.avg) }} />}
                  <div class="macro-goal" style={{ bottom: pct(r.goal) }} />
                </div>
              )}
          </div>
        );
      })}
    </div>
  );
}

/** Fibre and salt for the day (idea 79), with how much of the day's food lists them. */
function FibreSalt({ entries, kcalTarget, s }: { entries: Entry[]; kcalTarget: number; s: Settings }) {
  if (!entries.length) return null;
  const x = fibreSaltDay(entries);
  if (x.fibre === null && x.salt === null) return null;
  const goal = fibreTarget(kcalTarget, s.tips.fibrePer1000Kcal);
  const saltMax = s.tips.saltMaxG ?? 5;
  const known = Math.min(x.fibre !== null ? x.fibreKnown : 1, x.salt !== null ? x.saltKnown : 1);
  return (
    <p class="fibre-salt small">
      {x.fibre !== null && <span>Fibre <strong class={x.fibre >= goal ? 'ok-text' : ''}>{fmt(x.fibre)}</strong> / {goal} g</span>}
      {x.salt !== null && <span>Salt <strong class={x.salt > saltMax ? 'warn-text' : ''}>{x.salt.toFixed(1)}</strong> g{x.salt > saltMax ? ` (over ${saltMax})` : ` (under ${saltMax})`}</span>}
      {known < 0.9 && <span class="muted">from {Math.round(known * 100)}% of calories</span>}
    </p>
  );
}

function amountText(e: Entry): string {
  if (e.serving_name && e.serving_qty) return `${e.serving_qty} × ${e.serving_name}${e.grams ? ` (${fmt(e.grams)} g)` : ''}`;
  return e.grams ? `${fmt(e.grams)} g` : 'Quick add';
}

// ---------------------------------------------------------------- add: search and recents

function AddSheet({ d, s, meal, added, onClose, onPick, onRepeat, onNew, onQuick, onSupplement, onScan, onRecipes, onMeal, onCopy }: { onSupplement: () => void;
  d: FoodData; s: Settings; meal: string; added: string[]; onClose: () => void; onPick: (f: FoodRow) => void; onRepeat: (f: FoodRow) => void; onNew: (name: string) => void; onQuick: () => void; onScan: () => void; onRecipes: () => void; onMeal: (m: string) => void; onCopy: () => void;
}) {
  const [q, setQ] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  // Layout effect: runs in the same task as the tap that opened the sheet, which iPhone needs to show the keyboard.
  useLayoutEffect(() => { searchRef.current?.focus(); }, []);
  const usda = useUsda();
  const recents = useMemo(() => recentFoods(d.foods, d.entries, meal), [d, meal]);
  const results = q.trim() ? searchFoods(d.foods.map(withCommon), q) : recents;
  // USDA matches you have not already copied into your foods.
  const mine = new Set(d.foods.filter((f) => f.source === 'usda').map((f) => f.source_ref));
  const raw = q.trim().length >= 2 && usda ? searchFoods(usda.filter((f) => !mine.has(f.source_ref)), q, 25) : [];
  const label = s.nutrition.meals.find((m) => m.key === meal)?.label ?? meal;
  return (
    <Sheet full title={`Add to ${label.toLowerCase()}`} onClose={onClose} closeLabel={added.length ? 'Done' : 'Cancel'}>
      {added.length > 0 && <p class="added-note" role="status">✓ Added {added.length === 1 ? added[0] : `${added.length} foods: ${added.slice(-3).join(', ')}`}</p>}
      <MealPicker s={s} value={meal} onChange={onMeal} />
      <div class="add-row">
        <input ref={searchRef} type="search" placeholder="Search foods" aria-label="Search foods" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <button class="primary" onClick={onScan}>Scan</button>
      </div>
      {!q.trim() && recents.length > 0 && <p class="muted small" style="margin-top:0.5rem">Recent</p>}
      {results.map((f) => {
        const last = f.kind === 'food' ? lastPortion(d.entries, f.id) : undefined;
        const row = (
          <button class="list-row" onClick={() => onPick(f)}>
            <span>{f.favourite ? '★ ' : ''}{f.name}{(f.brand || f.source !== 'own' || last) && <small class="muted block">{[last && last.grams ? `last: ${amountText(last)}` : null, f.brand, SOURCE[f.source]].filter(Boolean).join(' · ')}</small>}</span>
            <span class="muted small nowrap">{fmt(f.kcal ?? 0)} kcal</span>
          </button>
        );
        return last && last.grams ? (
          <div class="row-with-add">{row}<button class="quick-plus" aria-label={`Add ${f.name}, ${amountText(last)} like last time`} onClick={() => onRepeat(f)}>+</button></div>
        ) : row;
      })}
      {raw.length > 0 && <p class="muted small" style="margin-top:0.75rem">Basic foods, kcal per 100 g</p>}
      {raw.map((f) => (
        <button class="list-row" onClick={() => onPick(f)}>
          <span>{f.name}</span>
          <span class="muted small nowrap">{fmt(f.kcal ?? 0)} kcal</span>
        </button>
      ))}
      {q.trim() && !results.length && !raw.length && <p class="muted">Nothing matches. Add it as a new food below.</p>}
      {!q.trim() && !recents.length && <p class="muted">Your foods appear here once you have added a few. Start with a new food or a quick add.</p>}
      <div class="btn-grid">
        <button class="secondary" onClick={() => onNew(q.trim())}>New food</button>
        <button class="secondary" onClick={onRecipes}>Recipes</button>
        <button class="secondary" onClick={onCopy}>Copy another day</button>
        <button class="secondary" onClick={onQuick}>Quick add</button>
        <button class="secondary" onClick={onSupplement}>Supplement</button>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- amount

/** What is odd about a food's values, each with its one-tap correction. */
function OddList({ odd, onFix }: { odd: Odd[]; onFix: (set: Partial<Nutrients>) => void }) {
  return <>{odd.map((o) => (
    <div class="odd-line"><p class="warn-text small">{o.text}{o.fix ? '' : ' Check it against the label.'}</p>
      {o.fix && <button class="secondary" onClick={() => onFix(o.fix!.set)}>{o.fix.label}</button>}</div>
  ))}</>;
}

function AmountSheet({ food, meal, entry, preset, s, left, target, before, lastTime, onFix, onClose, onSave }: { onFix?: (set: Partial<Nutrients>) => void;
  food: FoodRow; meal: string; entry?: Entry; preset?: { unit: string; qty: number }; s: Settings; left?: number; lastTime?: Entry;
  /** The day's target and totals without this food, to show where each macro ends up. */
  target?: Target | null; before?: DayTotals;
  onClose: () => void; onSave: (e: Entry) => void;
}) {
  const [unit, setUnit] = useState(entry?.serving_name ?? preset?.unit ?? (food.servings[0]?.name || 'g'));
  const [qty, setQty] = useState(entry ? String(entry.serving_name ? entry.serving_qty : entry.grams) : preset ? String(preset.qty) : unit === 'g' ? '' : '1');
  const [m, setM] = useState(meal);
  const n = parse(qty);
  const grams = n !== null ? gramsFor(food, n, unit) : null;
  const tot = grams !== null ? scale(food as Nutrients, grams) : null;
  const kind = drinkOf(food);
  return (
    <Sheet title={food.name} onClose={onClose} closeLabel="Cancel">
      {food.brand && <p class="muted small">{food.brand}</p>}
      {left !== undefined && <p class="muted small">{fmt(left)} g left in the pot{qty && parse(qty) ? `, ${fmt(Math.max(0, left - (gramsFor(food, parse(qty)!, unit))))} g after this` : ''}</p>}
      {food.source === 'off' && <p class="muted small">Data from Open Food Facts (ODbL), entered by volunteers: check it against the label.</p>}
      {onFix && <OddList odd={oddValues(food, s.nutrition.alcoholKcalPerG)} onFix={onFix} />}
      <div class="add-row">
        <input type="text" inputMode="decimal" aria-label="Amount" placeholder={unit === 'g' ? 'Grams' : 'How many'} value={qty} autoFocus onInput={(e) => setQty((e.target as HTMLInputElement).value)} />
        <select aria-label="Unit" value={unit} onChange={(e) => { const u = (e.target as HTMLSelectElement).value; setUnit(u); if (u !== 'g' && !qty) setQty('1'); }}>
          <option value="g">g</option>
          {food.servings.map((sv) => <option value={sv.name}>{sv.name} ({sv.grams} g)</option>)}
        </select>
      </div>
      <div class="chips amount-chips" role="group" aria-label="Quick amounts">
        {lastTime && (lastTime.serving_name ? lastTime.serving_name === unit || food.servings.some((x) => x.name === lastTime.serving_name) : true) && (lastTime.grams || lastTime.serving_qty) ? (
          <button class="chip-btn last" onClick={() => { if (lastTime.serving_name && lastTime.serving_qty) { setUnit(lastTime.serving_name); setQty(String(lastTime.serving_qty)); } else { setUnit('g'); setQty(String(lastTime.grams)); } }}>
            Last: {amountText(lastTime)}
          </button>
        ) : null}
        {amountChips(unit).map((v) => <button class={'chip-btn' + (n === v ? ' on' : '')} onClick={() => setQty(String(v))}>{unit === 'g' ? `${v} g` : v === 0.5 ? '½' : String(v)}</button>)}
        {n !== null && n > 0 && <button class="chip-btn" aria-label="Half" onClick={() => setQty(String(Math.round((n / 2) * 10) / 10))}>÷2</button>}
        {n !== null && n > 0 && <button class="chip-btn" aria-label="Double" onClick={() => setQty(String(Math.round(n * 2 * 10) / 10))}>×2</button>}
      </div>
      <MealPicker s={s} value={m} onChange={setM} />
      {(kind.drink || kind.caffeine > 0) && grams ? <p class="muted small">Counts on Today as {[kind.drink ? `${fmt(grams)} ml of water` : null, kind.caffeine ? `${Math.round((grams * kind.caffeine) / 100)} mg of caffeine` : null].filter(Boolean).join(' and ')}.</p> : null}
      {target && before && (
        <div class="amount-effect">
          <Bars t={before} target={target} week={null} add={tot ?? undefined} />
          <p class="hint">{tot ? 'Your day with this added: the lighter piece is this food.' : 'Your day so far. Type an amount to see what this food adds.'}</p>
        </div>
      )}
      {tot && !(target && before) && (
        <div class="facts" style="margin:0.75rem 0">
          <div class="fact"><span>Calories</span><strong>{fmt(tot.kcal ?? 0)} kcal</strong></div>
          <div class="fact"><span>Protein</span><strong>{tot.protein} g</strong></div>
          <div class="fact"><span>Net carbs</span><strong>{tot.net_carbs} g</strong></div>
          <div class="fact"><span>Fat</span><strong>{tot.fat} g</strong></div>
        </div>
      )}
      <button class="primary" disabled={!grams || grams <= 0} onClick={() => onSave({
        ...tot!, id: entry?.id ?? uuid(), date: entry?.date ?? '', meal: m, eaten_at: entry?.eaten_at ?? new Date().toISOString(),
        food_id: food.id, name: food.name, grams: Math.round(grams! * 10) / 10,
        serving_name: unit === 'g' ? null : unit, serving_qty: unit === 'g' ? null : n,
      })}>{entry ? 'Save' : 'Add'}</button>
    </Sheet>
  );
}

function MealPicker({ s, value, onChange }: { s: Settings; value: string; onChange: (m: string) => void }) {
  return (
    <div class="segmented" role="group" aria-label="Meal" style="margin-top:0.5rem">
      {s.nutrition.meals.map((m) => <button class={value === m.key ? 'seg on' : 'seg'} aria-pressed={value === m.key} onClick={() => onChange(m.key)}>{m.label}</button>)}
    </div>
  );
}

// ---------------------------------------------------------------- copy and what fits

function CopySheet({ d, s, date, meal, onClose, onCopy }: { d: FoodData; s: Settings; date: string; meal: string | null; onClose: () => void; onCopy: (src: Entry[]) => void }) {
  const sources = copySources(d.entries, date, meal);
  const label = meal ? s.nutrition.meals.find((m) => m.key === meal)?.label ?? meal : null;
  return (
    <Sheet full title={label ? `Copy ${label.toLowerCase()} from` : 'Copy a whole day from'} onClose={onClose} closeLabel="Cancel">
      {!sources.length && <p class="muted">Nothing logged{label ? ` for ${label.toLowerCase()}` : ''} in the days before this one.</p>}
      {sources.map((x) => (
        <button class="list-row" onClick={() => onCopy(x.entries)}>
          <span>{fmtDay(x.date)}<small class="muted block">{x.entries.map((e) => e.name).join(', ')}</small></span>
          <span class="muted small nowrap">{fmt(x.kcal)} kcal</span>
        </button>
      ))}
      <p class="muted small" style="margin-top:0.5rem">Copies are new entries; change or remove any of them after.</p>
    </Sheet>
  );
}

function FitsSheet({ d, s, fits, left, onClose, onPick, onAddAll }: {
  d: FoodData; s: Settings; fits: Fit[]; left: MacrosLeft; onClose: () => void; onPick: (f: Fit) => void; onAddAll: (es: Entry[]) => void;
}) {
  const short = [
    left.proteinFloor > 0 ? `${Math.ceil(left.proteinFloor)} g protein (minimum)` : left.protein > 0 ? `${Math.ceil(left.protein)} g protein to target` : null,
    left.carbs != null && left.carbs > 0 ? `${Math.ceil(left.carbs)} g net carbs` : null,
    left.fat != null && left.fat > 0 ? `${Math.ceil(left.fat)} g fat` : null,
  ].filter(Boolean);
  // Close the gap (idea 51): your own foods in your own amounts, for this meal or the rest of the day.
  const hour = new Date().getHours();
  const meal = defaultMeal(hour, s.nutrition.meals);
  const style = useMemo(() => eatingStyle(d.entries, s.nutrition.meals), [d, s]);
  const { part, later } = mealPart(meal, hour, s.nutrition.meals, style.mealShare);
  const [whole, setWhole] = useState(false);
  const goal = goalFrom(left, part);
  const plans = useMemo(() => closeGap(d.foods, style, goal, meal), [d, style]);
  const day = useMemo(() => (whole ? dayPlan(d.foods, style, left, meal, hour, s.nutrition.meals) : []), [d, style, whole]);
  const [pick, setPick] = useState<Record<string, number>>({});
  const mealLabel = s.nutrition.meals.find((m) => m.key === meal)?.label ?? meal;
  const amountOf = (x: GapItem) => (x.serving_name && x.serving_qty ? `${x.serving_qty} × ${x.serving_name}` : `${fmt(x.grams)} g`);
  const missText = (p: GapPlan, g: { kcal: number }) => {
    const sign = (v: number, u: string) => `${v > 0 ? '+' : '−'}${Math.abs(v)}${u}`;
    const parts = [
      Math.abs(p.miss.kcal) <= Math.max(40, g.kcal * 0.05) ? null : sign(p.miss.kcal, ' kcal'),
      Math.abs(p.miss.protein) <= 5 ? null : sign(p.miss.protein, ' P'),
      p.miss.carbs == null || Math.abs(p.miss.carbs) <= 10 ? null : sign(p.miss.carbs, ' C'),
      p.miss.fat == null || Math.abs(p.miss.fat) <= 5 ? null : sign(p.miss.fat, ' F'),
    ].filter(Boolean);
    return parts.length ? `vs goal ${parts.join(', ')}` : 'on goal';
  };
  const add = (p: GapPlan, m: string) => {
    const now = new Date().toISOString();
    onAddAll(p.items.map((x) => repeatPortion(x.food, x, localDate(), m, now, uuid())).filter((e): e is Entry => !!e));
  };
  const plan = (p: GapPlan, g: { kcal: number }, canAdd: boolean, m: string) => (
    <div class="gap-plan">
      <div class="gap-items">
        {p.items.map((x) => <div>{x.food.name} <span class="muted">{amountOf(x)}</span></div>)}
        <small class="muted">{fmt(p.kcal)} kcal · {p.protein} P · {p.net_carbs} C · {p.fat} F · {missText(p, g)}</small>
      </div>
      {canAdd && <button class="small-btn" onClick={() => add(p, m)}>Add</button>}
    </div>
  );
  const dayTotal = day.reduce((t, x) => { const p = x.plans[pick[x.meal] ?? 0]; return p ? { kcal: t.kcal + p.kcal, protein: t.protein + p.protein, c: t.c + p.net_carbs, f: t.f + p.fat } : t; }, { kcal: 0, protein: 0, c: 0, f: 0 });
  return (
    <Sheet full title="What fits" onClose={onClose}>
      <p class="muted small">{fmt(left.kcal)} kcal left.{short.length ? ` Still short: ${short.join(', ')}.` : ''}</p>
      <h3 class="list-head">Close the gap</h3>
      {later.length > 0 && (
        <div class="segmented" role="group" aria-label="For">
          <button class={'seg' + (!whole ? ' on' : '')} aria-pressed={!whole} onClick={() => setWhole(false)}>{mealLabel}</button>
          <button class={'seg' + (whole ? ' on' : '')} aria-pressed={whole} onClick={() => setWhole(true)}>Rest of the day</button>
        </div>
      )}
      {!whole ? (
        <>
          <p class="muted small">{mealLabel} goal: {fmt(Math.round(goal.kcal))} kcal, {Math.round(goal.protein)} g protein{goal.carbs != null ? `, ${Math.round(goal.carbs)} g net carbs` : ''}{goal.fat != null ? `, ${Math.round(goal.fat)} g fat` : ''}
            {later.length ? ` (${Math.round(part * 100)}% of what's left: your ${mealLabel.toLowerCase()} is usually ${Math.round((style.mealShare[meal] ?? 0) * 100)}% of the day)` : ''}. Foods you eat at this meal, in amounts you usually have.</p>
          {!plans.length && <p class="muted">Not enough of your own food history yet (each food needs 2 days).</p>}
          {plans.map((p) => plan(p, goal, true, meal))}
        </>
      ) : (
        <>
          <p class="muted small">What's left split over your meals the way you usually eat. Plan: {fmt(dayTotal.kcal)} kcal, {dayTotal.protein} g protein, {dayTotal.c} g net carbs, {dayTotal.f} g fat.</p>
          {day.map((x) => (
            <div class="gap-meal">
              <p class="list-head" style="margin:0.5rem 0 0">{x.label} <span class="muted small">{fmt(Math.round(x.goal.kcal))} kcal, {Math.round(x.goal.protein)} g protein</span>
                {x.plans.length > 1 && <button class="link inline small" style="margin-left:0.4rem" onClick={() => setPick({ ...pick, [x.meal]: ((pick[x.meal] ?? 0) + 1) % x.plans.length })}>Another</button>}</p>
              {x.plans.length ? plan(x.plans[pick[x.meal] ?? 0], x.goal, x.meal === meal, x.meal) : <p class="muted small">No foods of yours for this meal yet.</p>}
            </div>
          ))}
        </>
      )}
      <h3 class="list-head">Single foods</h3>
      <p class="muted small">
        {short.length ? 'Recent foods, most useful first: the share of calories that go to what is short.' : 'All covered: recent foods, biggest that fits first.'}
        {left.fatMax != null ? ' Foods that would push fat over its ceiling are left out.' : ''}
      </p>
      {!fits.length && <p class="muted">None of your recent foods fits in what's left.</p>}
      {fits.map((x) => (
        <button class="list-row" onClick={() => onPick(x)}>
          <span>{x.food.name}<small class="muted block">{x.serving_name && x.serving_qty ? `${x.serving_qty} × ${x.serving_name}` : `${fmt(x.grams)} g`}</small></span>
          <span class="food-num"><strong>{fmt(x.kcal)}</strong><small class="muted block nowrap">{Math.round(x.protein)} P · {Math.round(x.net_carbs)} C · {Math.round(x.fat)} F</small></span>
        </button>
      ))}
    </Sheet>
  );
}

// ---------------------------------------------------------------- an eaten entry

function EntrySheet({ entry, d, s, onClose, onEdit, onEditFood, onMove, onMoveDay, onTime, onCopyToday, onDelete, onMicros }: { onMicros: () => void; onTime: (min: number) => void;
  entry: Entry; d: FoodData; s: Settings; onClose: () => void; onEdit: (f: FoodRow) => void; onEditFood: (f: FoodRow) => void; onMove: (meal: string) => void;
  onMoveDay: (date: string) => void; onCopyToday: () => void; onDelete: () => void;
}) {
  const today = localDate();
  const yesterday = addDays(today, -1);
  const food = entry.food_id ? d.foods.find((f) => f.id === entry.food_id) : undefined;
  return (
    <Sheet title={entry.name} onClose={onClose}>
      <p class="muted">{amountText(entry)}: {fmt(entry.kcal)} kcal, {entry.protein} g protein, {entry.net_carbs} g net carbs, {entry.fat} g fat{entry.alcohol_g ? `, ${entry.alcohol_g} g alcohol` : ''}.</p>
      {food && (
        <div class="row-gap">
          <button class="secondary" onClick={() => onEdit(food)}>Change amount</button>
          {food.kind === 'food' && <button class="secondary" onClick={() => onEditFood(food)}>Edit food</button>}
        </div>
      )}
      <button class="link inline" style="margin-top:0.5rem" onClick={onMicros}>Vitamins and minerals in it</button>
      <label class="row-between" style="margin-top:0.75rem"><span>Eaten at</span>
        <input type="time" style="width:auto" value={entry.eaten_at ? new Date(entry.eaten_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}
          onChange={(e) => { const [h, m] = (e.target as HTMLInputElement).value.split(':').map(Number); if (Number.isFinite(h) && Number.isFinite(m)) onTime(h * 60 + m); }} /></label>
      <p class="muted small" style="margin-top:0.5rem">Move to</p>
      <MealPicker s={s} value={entry.meal} onChange={onMove} />
      <div class="row-gap" style="margin-top:0.5rem">
        {entry.date !== today && <button class="secondary" onClick={onCopyToday}>Copy to today</button>}
        {entry.date !== today && <button class="secondary" onClick={() => onMoveDay(today)}>Move to today</button>}
        {entry.date === today && <button class="secondary" onClick={() => onMoveDay(yesterday)}>Move to yesterday</button>}
      </div>
      <button class="secondary danger" style="margin-top:0.75rem" onClick={onDelete}>Remove from this day</button>
    </Sheet>
  );
}

// ---------------------------------------------------------------- new food (typed from the label)

const FIELDS: { k: keyof Nutrients; label: string; required?: boolean }[] = [
  { k: 'kcal', label: 'Calories, kcal', required: true }, { k: 'protein', label: 'Protein, g', required: true },
  { k: 'net_carbs', label: 'Carbohydrate, g', required: true }, { k: 'fat', label: 'Fat, g', required: true },
  { k: 'fibre', label: 'Fibre, g' }, { k: 'sugar', label: 'of which sugars, g' }, { k: 'sat_fat', label: 'of which saturates, g' },
  { k: 'salt', label: 'Salt, g' }, { k: 'alcohol_g', label: 'Alcohol, g' },
];

function NewFoodSheet({ food, name, barcode, note, s, onClose, onSave }: { food?: FoodRow; name: string; barcode?: string; note?: string; s: Settings; onClose: () => void; onSave: (f: FoodRow) => void }) {
  const str = (x: number | null | undefined) => (x === null || x === undefined ? '' : String(x));
  const [v, setV] = useState<Record<string, string>>(food
    ? { name: food.name, brand: food.brand ?? '', barcode: food.barcode ?? '', servName: food.servings[0]?.name ?? '', servGrams: str(food.servings[0]?.grams), ...Object.fromEntries(FIELDS.map((f) => [f.k, str(food[f.k])])) }
    : { name, brand: '', barcode: barcode ?? '', servName: '', servGrams: '' });
  const [fav, setFav] = useState(!!food?.favourite);
  const [k0] = useState(() => (food ? drinkOf(food) : null));
  const [caf, setCaf] = useState(k0?.caffeine ? String(k0.caffeine) : '');
  const [drink, setDrink] = useState(!!k0?.drink);
  const [micros, setMicros] = useState(food?.extra?.micros);
  const set = (k: string, x: string) => setV({ ...v, [k]: x });
  const n = Object.fromEntries(FIELDS.map((f) => [f.k, parse(v[f.k] ?? '')])) as Nutrients;
  const ok = v.name.trim() && FIELDS.every((f) => !f.required || n[f.k] !== null);
  const calc = kcalFromMacros(n, s.nutrition.alcoholKcalPerG);
  const mismatch = ok && n.kcal! > 0 && Math.abs(calc - n.kcal!) / n.kcal! > 0.15;
  const sg = parse(v.servGrams);
  const odd = ok ? oddValues({ ...n, name: v.name, servings: sg ? [{ name: v.servName, grams: sg }] : [] }, s.nutrition.alcoholKcalPerG) : [];
  return (
    <Sheet full title={food ? 'Edit food' : 'New food'} onClose={onClose} closeLabel="Cancel">
      {note && <p class="note">{note}</p>}
      {food && <p class="muted small">Changes apply from now on. Food you already logged keeps its numbers.</p>}
      <div class="form">
        <label>Name<input type="text" value={v.name} onInput={(e) => set('name', (e.target as HTMLInputElement).value)} /></label>
        <label>Brand (optional)<input type="text" value={v.brand} onInput={(e) => set('brand', (e.target as HTMLInputElement).value)} /></label>
        <p class="muted small">Per 100 g, as on the label. EU labels already show net carbs.</p>
        <div class="grid2">
          {FIELDS.map((f) => (
            <label>{f.label}<input type="text" inputMode="decimal" value={v[f.k] ?? ''} onInput={(e) => set(f.k, (e.target as HTMLInputElement).value)} /></label>
          ))}
        </div>
        <Switch label="It's a drink" hint="Its amount counts as water on Today" checked={drink} onChange={setDrink} />
        <label>Caffeine, mg per 100 g (optional)<input type="text" inputMode="decimal" value={caf} onInput={(e) => setCaf((e.target as HTMLInputElement).value)} /></label>
        {odd.length > 0 && <OddList odd={odd} onFix={(x) => setV({ ...v, ...Object.fromEntries(Object.entries(x).map(([k, y]) => [k, str(y)])) })} />}
        {mismatch && !odd.length && <p class="warn-text small">The macros add up to about {calc} kcal, not {n.kcal}. Check the numbers.</p>}
        <MicroFields value={micros} onChange={setMicros} />
        <p class="muted small">A serving (optional), e.g. "1 scoop" = 30 g</p>
        <div class="grid2">
          <label>Name<input type="text" value={v.servName} onInput={(e) => set('servName', (e.target as HTMLInputElement).value)} /></label>
          <label>Grams<input type="text" inputMode="decimal" value={v.servGrams} onInput={(e) => set('servGrams', (e.target as HTMLInputElement).value)} /></label>
        </div>
        <label>Barcode (optional)<input type="text" inputMode="numeric" value={v.barcode} onInput={(e) => set('barcode', (e.target as HTMLInputElement).value)} /></label>
        <Switch label="Favourite" hint="Shown in your list even when you haven't had it lately" checked={fav} onChange={setFav} />
        <button class="primary" disabled={!ok} onClick={() => onSave({
          ...(food ?? { source: 'own' as const }), ...n, id: food?.id ?? uuid(), kind: 'food', name: v.name.trim(), brand: v.brand.trim() || null, barcode: v.barcode.trim() || null,
          extra: { ...(food?.extra ?? {}), ...(odd.length ? { ok: true } : {}), drink, caffeine: parse(caf) ?? 0, ...(micros ? { micros } : {}) },
          favourite: fav, servings: v.servName.trim() && sg ? [{ name: v.servName.trim(), grams: sg }, ...(food?.servings.slice(1) ?? [])] : (food?.servings.slice(1) ?? []),
        })}>{odd.length ? 'Save as it is' : 'Save food'}</button>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- quick add and estimate

function QuickSheet({ meal, s, onClose, onSave }: { meal: string; s: Settings; onClose: () => void; onSave: (e: Entry) => void }) {
  const [v, setV] = useState<Record<string, string>>({ name: '', kcal: '', protein: '', net_carbs: '', fat: '', alcohol_g: '' });
  const [m, setM] = useState(meal);
  const set = (k: string, x: string) => setV({ ...v, [k]: x });
  const kcal = parse(v.kcal);
  return (
    <Sheet title="Quick add" onClose={onClose} closeLabel="Cancel">
      <div class="form">
        <label>What (optional)<input type="text" value={v.name} onInput={(e) => set('name', (e.target as HTMLInputElement).value)} /></label>
        <div class="grid2">
          {([['kcal', 'Calories, kcal'], ['protein', 'Protein, g'], ['net_carbs', 'Net carbs, g'], ['fat', 'Fat, g'], ['alcohol_g', 'Alcohol, g']] as const).map(([k, l]) => (
            <label>{l}<input type="text" inputMode="decimal" value={v[k]} onInput={(e) => set(k, (e.target as HTMLInputElement).value)} /></label>
          ))}
        </div>
        <MealPicker s={s} value={m} onChange={setM} />
        <button class="primary" disabled={kcal === null} onClick={() => onSave({
          id: uuid(), date: '', meal: m, eaten_at: new Date().toISOString(), food_id: null, name: v.name.trim() || 'Quick add',
          grams: null, serving_name: null, serving_qty: null, kcal: kcal ?? 0, protein: parse(v.protein) ?? 0,
          net_carbs: parse(v.net_carbs) ?? 0, fat: parse(v.fat) ?? 0, fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: parse(v.alcohol_g),
        })}>Add</button>
      </div>
    </Sheet>
  );
}

function EstimateSheet({ s, t, day, onClose, onSave }: {
  s: Settings; t: DayTotals; day: FoodData['days'][number] | null; onClose: () => void;
  onSave: (c: Parameters<typeof saveDay>[2]) => void;
}) {
  const est = day?.status === 'estimated';
  const [kcal, setKcal] = useState(est && day?.kcal !== null ? String(day!.kcal) : '');
  const [protein, setProtein] = useState(est && day?.protein !== null ? String(day!.protein) : '');
  const [vague, setVague] = useState(est ? !!day?.vague : false);
  const k = parse(kcal);
  return (
    <Sheet title="Estimate this day" onClose={onClose} closeLabel="Cancel">
      <p class="muted small">For a day you couldn't log. Type a rough total; it replaces anything logged that day{t.basis === 'entries' ? ` (${fmt(t.kcal)} kcal so far)` : ''}. Estimated days count as off target.</p>
      <div class="form">
        <div class="grid2">
          <label>Calories, kcal<input type="text" inputMode="decimal" value={kcal} onInput={(e) => setKcal((e.target as HTMLInputElement).value)} /></label>
          <label>Protein, g<input type="text" inputMode="decimal" value={protein} onInput={(e) => setProtein((e.target as HTMLInputElement).value)} /></label>
        </div>
        <Switch label="Vague guess" hint={`Adds ${s.nutrition.vagueUpliftPct}% to the calories${k ? `: ${fmt(k * (1 + s.nutrition.vagueUpliftPct / 100))} kcal` : ''}`} checked={vague} onChange={setVague} />
        <button class="primary" disabled={k === null} onClick={() => onSave({ status: 'estimated', kcal: k, protein: parse(protein), vague, source: 'app' })}>Save estimate</button>
        {est && <button class="secondary danger" onClick={() => onSave({ status: null, kcal: null, protein: null, carbs: null, fat: null, vague: false })}>Remove estimate</button>}
      </div>
    </Sheet>
  );
}

