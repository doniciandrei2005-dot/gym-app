// Food > Vitamins, minerals, oils: your usual intake and each day against the reference values, where each nutrient comes
// from, and which generic food a packaged or restaurant food borrows its values from.
import { useMemo, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { saveSettingsLive } from '../lib/settings';
import { addDays, fmtDay, uuid } from '../lib/dates';
import { chooseLike, ctxOf, targetsOn, useMicroWeek } from '../data/micros';
import type { FoodData } from '../data/food';
import { useUsda } from '../data/usda';
import type { Entry, Food } from '../rules/nutrition';
import {
  MICROS, MICRO_MAX, MIN_DAYS, LOW, fmtMicro, dayLines, microDay, entryMicros, fatSplit, likeOf, logged, richFoods, searchLike, sources,
  type LikeFood, type MicroCtx, type MicroData, type MicroGroup, type MicroKey, type MicroLine, type Micros,
} from '../rules/micros';
import { BarChart } from './stats/charts';
import { Info, Sheet, Switch } from './ui';

const GROUPS: [MicroGroup, string][] = [['vitamins', 'Vitamins'], ['minerals', 'Minerals'], ['oils', 'Oils']];
const SHORT: Partial<Record<MicroKey, string>> = { lc: 'omega-3 from fish', ala: 'plant omega-3', la: 'omega-6', b1: 'thiamin', b2: 'riboflavin', b3: 'niacin', b9: 'folate' };
const short = (l: MicroLine) => SHORT[l.def.key] ?? l.def.label.replace(/^[CIMPSZ]/, (c) => c.toLowerCase()).replace(/^Vitamin/, 'vitamin');
const list = (ls: MicroLine[], max: number) => ls.slice(0, max).map(short).join(', ') + (ls.length > max ? ` and ${ls.length - max} more` : '');
const parse = (x: string) => { const v = Number(x.replace(',', '.')); return x.trim() && Number.isFinite(v) && v >= 0 ? v : null; };
/** Borrowed values are marked when they make up a tenth or more of the amount. */
const about = (est: number) => (est >= 0.1 ? '≈ ' : '');

/** The card under the day's macros: how many are covered on your usual days, and what is low. */
export function MicroCard({ d, s, date, today, onOpen }: { d: FoodData; s: Settings; date: string; today: string; onOpen: () => void }) {
  const r = useMicroWeek(d, s, date, today);
  if (!r) return null;
  const { week } = r;
  if (!week.days.length && !d.entries.some((e) => e.date === date)) return null;
  const enough = week.days.length >= MIN_DAYS;
  return (
    <button class="card micro-card" onClick={onOpen}>
      <span class="row-between"><strong>Vitamins, minerals, oils</strong><span class="link" aria-hidden="true">Open</span></span>
      {enough ? (
        <>
          <span class="micro-strip" aria-hidden="true">{GROUPS.map(([g]) => <span style={{ flex: MICROS.filter((m) => m.group === g).length }}>{week.lines.filter((l) => l.def.group === g).map((l) => <i class={l.status} />)}</span>)}</span>
          <span class="block small"><strong>{week.covered} of {week.lines.length}</strong> covered on your last {week.days.length} whole days</span>
          {week.low.length > 0 && <span class="block small muted">Low: {list(week.low, 4)}</span>}
          {week.high.length > 0 && <span class="block small warn-text">Over the upper limit: {list(week.high, 3)}</span>}
        </>
      ) : <span class="block small muted">Your average shows after {MIN_DAYS} whole logged days ({week.days.length} so far). Open it for this day.</span>}
    </button>
  );
}

type View = { k: 'list' } | { k: 'one'; key: MicroKey } | { k: 'matches' } | { k: 'pick'; entry: Entry; back: View };

export function MicroSheet({ d, s, date, today, update, onClose, entry }: { d: FoodData; s: Settings; date: string; today: string; update: (d: FoodData) => void; onClose: () => void; entry?: Entry }) {
  const [view, setView] = useState<View>(entry ? { k: 'pick', entry, back: { k: 'list' } } : { k: 'list' });
  const [mode, setMode] = useState<'avg' | 'day'>('avg');
  const r = useMicroWeek(d, s, date, today);
  const x = useMemo(() => (r ? ctxOf(r.m, d, s) : null), [r, d, s]);
  if (!r || !x) return <Sheet title="Vitamins, minerals, oils" onClose={onClose}><p class="muted">Loading the values. The first time needs a connection.</p></Sheet>;
  const { m, week } = r;
  const targets = targetsOn(date, d, s);
  const enough = week.days.length >= MIN_DAYS;
  const showAvg = mode === 'avg' && enough;
  const dates = showAvg ? week.days : [date];

  if (view.k === 'pick') return <PickSheet entry={view.entry} d={d} s={s} x={x} m={m} onClose={() => (entry ? onClose() : setView(view.back))} onPick={(c) => { update(chooseLike(d, view.entry, c)); if (entry) onClose(); else setView(view.back); }} />;
  if (view.k === 'matches') return <MatchList d={d} x={x} dates={dates} onClose={() => setView({ k: 'list' })} onPick={(e) => setView({ k: 'pick', entry: e, back: view })} />;
  const lines = showAvg ? week.lines : dayLines(microDay(d.entries.filter((e) => e.date === date), x), targets);
  if (view.k === 'one') return <OneSheet line={lines.find((l) => l.def.key === view.key)!} d={d} s={s} x={x} m={m} dates={dates} avg={showAvg} today={today} date={date} target={targets[view.key]} onClose={() => setView({ k: 'list' })} />;

  const split = fatSplit(dates.map((q) => microDay(d.entries.filter((e) => e.date === q), x)));
  const thin = lines.filter((l) => l.status === 'unknown').length;
  return (
    <Sheet full title="Vitamins, minerals, oils" onClose={onClose}>
      <div class="segmented" role="group" aria-label="Show">
        <button class={mode === 'avg' ? 'seg on' : 'seg'} aria-pressed={mode === 'avg'} onClick={() => setMode('avg')}>Your average</button>
        <button class={mode === 'day' ? 'seg on' : 'seg'} aria-pressed={mode === 'day'} onClick={() => setMode('day')}>{date === today ? 'Today' : fmtDay(date)}</button>
      </div>
      {mode === 'avg' && !enough && <p class="note">The average needs {MIN_DAYS} whole logged days in the last two weeks; you have {week.days.length}. This is {date === today ? 'today' : 'the day'} so far.</p>}
      <p class="small micro-sum"><span>
        {showAvg ? <><strong>{week.covered} of {lines.length} covered.</strong> Average of your last {week.days.length} whole days.</> : 'One day can be low without a problem: judge the average.'}</span>
        <Info>The line on each bar is the European reference for adults (EFSA). It covers nearly everyone, so a bit under it is not a shortage: from {Math.round(LOW * 100)}% it shows as nearly there. Only a blood test shows a real deficiency. Iodine isn't here, because food tables rarely measure it.</Info>
      </p>
      {GROUPS.map(([g, title]) => (
        <section>
          <h3 class="list-head">{title}</h3>
          {lines.filter((l) => l.def.group === g).map((l) => <Row l={l} day={!showAvg} onOpen={() => setView({ k: 'one', key: l.def.key })} />)}
          {g === 'oils' && split && <FatSplit f={split} />}
        </section>
      ))}
      {thin > 0 && <p class="muted small">{thin === 1 ? 'One has' : `${thin} have`} too little data: under 70% of the calories come from foods that list {thin === 1 ? 'it' : 'them'}.</p>}
      <h3 class="list-head">Where the numbers come from</h3>
      <p class="small">Labels rarely list vitamins and minerals. What yours leave out is borrowed from the closest generic food and marked ≈.</p>
      <button class="secondary" style="width:100%" onClick={() => setView({ k: 'matches' })}>Check the matches</button>
      <Switch label="Estimate what labels leave out" hint="Off: only measured values and labels" checked={s.nutrition.microEstimates !== false} onChange={(v) => void saveSettingsLive({ nutrition: { microEstimates: v } }).catch(() => {})} />
    </Sheet>
  );
}

function Row({ l, day, onOpen }: { l: MicroLine; day: boolean; onOpen: () => void }) {
  const u = l.def.unit;
  // One day gets no red or yellow: only what is already covered turns green.
  const cls = day && l.status !== 'ok' ? 'part' : l.status;
  return (
    <button class="micro-row" onClick={onOpen} aria-label={l.value === null ? `${l.def.label}: not enough data` : `${l.def.label}: ${l.est >= 0.1 ? 'about ' : ''}${fmtMicro(l.value, l.def)} of ${fmtMicro(l.target, l.def)} ${u}, ${Math.round(l.pct! * 100)}%`}>
      <span class="micro-head"><span>{l.def.label}</span>
      <span class="micro-val">{l.value === null ? <span class="muted">no data</span> : <>{about(l.est)}<strong>{fmtMicro(l.value, l.def)}</strong> <span class="muted">/ {fmtMicro(l.target, l.def)} {u}</span></>}</span></span>
      <span class="micro-track"><i class={cls} style={{ width: `${Math.min(100, ((l.pct ?? 0) / 1.5) * 100)}%` }} /><b /></span>
      <span class={`micro-pct ${cls}`}>{l.pct === null ? '' : l.status === 'high' ? 'over' : `${Math.round(l.pct * 100)}%`}</span>
    </button>
  );
}

function FatSplit({ f }: { f: { sat: number; mufa: number; pufa: number } }) {
  const all = f.sat + f.mufa + f.pufa;
  const parts = [['Saturated', f.sat, 'sat'], ['Monounsaturated', f.mufa, 'mufa'], ['Polyunsaturated', f.pufa, 'pufa']] as const;
  return (
    <div class="fat-split">
      <p class="small">Kinds of fat <Info>Olive oil, nuts and avocado are mostly monounsaturated; fish, seeds and sunflower oil polyunsaturated; butter, cheese and fatty meat saturated. The advice is to keep saturated fat as low as a good diet allows.</Info></p>
      <div class="fat-bar" aria-hidden="true">{parts.map(([, v, c]) => <i class={c} style={{ width: `${(v / all) * 100}%` }} />)}</div>
      <p class="fat-key small">{parts.map(([n, v, c]) => <span><i class={c} aria-hidden="true" />{n} <strong>{Math.round(v)} g</strong></span>)}</p>
    </div>
  );
}

function OneSheet({ line: l, d, s, x, m, dates, avg, today, date, target, onClose }: { line: MicroLine; d: FoodData; s: Settings; x: MicroCtx; m: MicroData; dates: string[]; avg: boolean; today: string; date: string; target: number; onClose: () => void }) {
  const { def } = l, k = def.key;
  const usda = useUsda();
  const from = useMemo(() => sources(k, dates, d.entries, x).slice(0, 6), [k, x]);
  const bars = useMemo(() => {
    const whole = new Set(logged(date, today, d.entries, d.days, s.nutrition, 27, 28));
    return Array.from({ length: 28 }, (_, i) => addDays(date, i - 27)).map((q) => {
      const v = whole.has(q) ? microDay(d.entries.filter((e) => e.date === q), x)[k] : null;
      const y = v && v.known >= 0.7 ? v.total / v.known : null;
      return { date: q, y, cls: y !== null && y >= target ? 'good' : '' };
    });
  }, [k, x]);
  const rich = useMemo(() => (usda ? richFoods(k, usda.filter((f) => f.common !== undefined), m) : []), [k, usda]);
  const max = MICRO_MAX[k === 'a' ? 'ret' : k];
  return (
    <Sheet full title={def.label} onClose={onClose} closeLabel="Back">
      <div class="big-stat">{l.value === null ? 'No data' : <>{about(l.est)}{fmtMicro(l.value, def)}<small> of {fmtMicro(target, def)} {def.unit}{avg ? ' a day' : ''}</small></>}</div>
      <p class="stat-sub">{l.value === null ? 'Too few of your foods say anything about it.' : `${Math.round(l.pct! * 100)}% of the reference${l.est >= 0.1 ? `, ${Math.round(l.est * 100)}% of it estimated` : ''}`}</p>
      <p>{def.what}</p>
      {max !== undefined && <p class={l.status === 'high' ? 'warn-text' : 'muted small'}>{l.status === 'high' ? 'Your average is over the upper limit' : 'Upper limit over the long run'}: {max.toLocaleString('en-GB')} {def.unit} a day{k === 'a' ? ' of retinol, the kind in liver and supplements' : ''}.</p>}
      <h3 class="list-head">Last 4 weeks</h3>
      <BarChart bars={bars} unit={` ${def.unit}`} ref={target} refLabel="reference" label={`${def.label} per whole logged day`} fmt={(v) => fmtMicro(v, def)} />
      <h3 class="list-head">{avg ? 'Where yours comes from' : 'From this day'}</h3>
      {!from.length && <p class="muted">None of the foods you logged gives any.</p>}
      {from.map((f) => (
        <div class="micro-src"><span>{f.name}</span><span class="nowrap">{f.est ? '≈ ' : ''}{fmtMicro(f.amount, def)} {def.unit} <strong>{Math.round(f.share * 100)}%</strong></span></div>
      ))}
      {rich.length > 0 && (
        <>
          <h3 class="list-head">Everyday foods with the most</h3>
          {rich.map((r) => <div class="micro-src"><span>{r.food.name} <span class="muted">{r.grams} g</span></span><span class="nowrap">{fmtMicro(r.amount, def)} {def.unit} <strong>{Math.round((r.amount / target) * 100)}%</strong></span></div>)}
          <p class="muted small">In a portion of at most 150 kcal or 150 g.</p>
        </>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- which generic food stands in

function sourceText(e: Entry, d: FoodData, x: MicroCtx): string {
  const food = e.food_id ? d.foods.find((f) => f.id === e.food_id) : undefined;
  if (food?.extra?.supplement) return 'Its own label';
  if (food?.kind === 'recipe' && !food.extra?.like && d.recipeItems.some((i) => i.recipe_id === food.id)) return 'Added up from its ingredients';
  const g = entryMicros(e, x);
  const label = food?.extra?.micros && Object.keys(food.extra.micros).length > 0;
  if (food?.source === 'usda' && g.est.size < 14) return 'Measured';
  if (g.like) return `${label ? 'Its label, rest like' : '≈ like'} ${g.like[1]}`;
  return label ? 'Its label only' : Object.keys(g.v).length ? 'Measured, with gaps' : 'Nothing: tap to choose';
}

function MatchList({ d, x, dates, onClose, onPick }: { d: FoodData; x: MicroCtx; dates: string[]; onClose: () => void; onPick: (e: Entry) => void }) {
  const on = new Set(dates), by = new Map<string, { e: Entry; kcal: number }>();
  for (const e of d.entries) if (on.has(e.date)) { const key = e.food_id ?? e.name; by.set(key, { e, kcal: (by.get(key)?.kcal ?? 0) + e.kcal }); }
  return (
    <Sheet full title="What each food counts as" onClose={onClose} closeLabel="Back">
      <p class="muted small">Biggest first. Tap one to choose a closer food. Your calories and macros never change.</p>
      {[...by.values()].sort((a, b) => b.kcal - a.kcal).map(({ e }) => (
        <button class="list-row" onClick={() => onPick(e)}><span>{e.name}<small class="muted block">{sourceText(e, d, x)}</small></span><span class="link" aria-hidden="true">Change</span></button>
      ))}
    </Sheet>
  );
}

function PickSheet({ entry, d, s, x, m, onClose, onPick }: { entry: Entry; d: FoodData; s: Settings; x: MicroCtx; m: MicroData; onClose: () => void; onPick: (c: number | 'none' | null) => void }) {
  const [q, setQ] = useState('');
  const food = entry.food_id ? d.foods.find((f) => f.id === entry.food_id) : undefined;
  const chosen = food ? food.extra?.like : entry.extra?.like;
  const auto = likeOf(entry.name, food?.kcal ?? (entry.grams ? (entry.kcal * 100) / entry.grams : null), null, m);
  const now = chosen === 'none' ? null : chosen ? m.byCode.get(chosen) ?? auto : auto;
  const hits = useMemo(() => searchLike(q, m), [q, m]);
  const g = entryMicros(entry, x);
  const targets = targetsOn(entry.date, d, s);
  const top = MICROS.map((def) => ({ def, v: g.v[def.key] ?? 0 })).filter((r) => r.v / targets[r.def.key] >= 0.05).sort((a, b) => b.v / targets[b.def.key] - a.v / targets[a.def.key]).slice(0, 6);
  const row = (l: LikeFood) => <button class="list-row" onClick={() => onPick(l[0])}><span>{l[1]}</span><span class="muted small nowrap">{l[2]} kcal</span></button>;
  return (
    <Sheet full title={entry.name} onClose={onClose} closeLabel="Back">
      <p class="small">{sourceText(entry, d, x)}</p>
      {top.length > 0 && <><h3 class="list-head">Most of the day's reference in this portion</h3>
        {top.map((r) => <div class="micro-src"><span>{r.def.label}</span><span class="nowrap">{g.est.has(r.def.key) ? '≈ ' : ''}{fmtMicro(r.v, r.def)} {r.def.unit} <strong>{Math.round((r.v / targets[r.def.key]) * 100)}%</strong></span></div>)}</>}
      {!food?.extra?.supplement && <>
        <h3 class="list-head">Count it as</h3>
        <input type="search" placeholder="Search generic foods, e.g. chocolate milk" aria-label="Search generic foods" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        {q.trim() ? (hits.length ? hits.map(row) : <p class="muted">Nothing matches. Try one plain English word.</p>) : (
          <>
            {now && <p class="small">Now: <strong>{now[1]}</strong>{chosen ? ', your choice' : ', the closest by name'}</p>}
            {chosen && <button class="list-row" onClick={() => onPick(null)}><span>Back to the closest by name<small class="muted block">{auto?.[1] ?? 'None found'}</small></span></button>}
            {chosen !== 'none' && now && <button class="list-row" onClick={() => onPick('none')}><span>Nothing fits<small class="muted block">Leaves its unknown values out</small></span></button>}
          </>
        )}
      </>}
    </Sheet>
  );
}

// ---------------------------------------------------------------- typing them in

const TYPED = MICROS.filter((m) => m.key !== 'la' && m.key !== 'ala');
type Typed = Partial<Record<MicroKey, string>>;
const typedOf = (m: Micros | undefined, per: number): Typed => Object.fromEntries(TYPED.flatMap((t) => (m?.[t.key] === undefined ? [] : [[t.key, String(Number((m[t.key]! * per).toPrecision(4)))]])));
/** The typed values per 100 g, over what was there before (fields left empty are taken out). */
const microsFrom = (v: Typed, per: number, old?: Micros): Micros => {
  const out: Micros = { ...old };
  for (const t of TYPED) { const x = parse(v[t.key] ?? ''); if (x === null) delete out[t.key]; else out[t.key] = Number((x / per).toPrecision(4)); }
  return out;
};
function Fields({ v, set }: { v: Typed; set: (v: Typed) => void }) {
  return <div class="grid2">{TYPED.map((t) => <label>{t.label}, {t.unit}<input type="text" inputMode="decimal" value={v[t.key] ?? ''} onInput={(e) => set({ ...v, [t.key]: (e.target as HTMLInputElement).value })} /></label>)}</div>;
}

/** In the food form: what the label lists per 100 g. Folded, as most labels list none. */
export function MicroFields({ value, onChange }: { value: Micros | undefined; onChange: (m: Micros) => void }) {
  const [v, setV] = useState<Typed>(() => typedOf(value, 1));
  const n = Object.keys(value ?? {}).filter((k) => TYPED.some((t) => t.key === k)).length;
  return (
    <details class="micro-more"><summary>Vitamins and minerals on the label{n ? ` (${n})` : ' (optional)'}</summary>
      <p class="muted small">Per 100 g. Leave out what isn't there: it is borrowed from a similar food.</p>
      <Fields v={v} set={(x) => { setV(x); onChange(microsFrom(x, 1, value)); }} />
    </details>
  );
}

/** A pill, capsule or scoop: only what its label lists, per dose. Saved as a food of 1 g a dose without calories. */
export function SupplementSheet({ food, onClose, onSave }: { food?: Food; onClose: () => void; onSave: (f: Food) => void }) {
  const [name, setName] = useState(food?.name ?? '');
  const [dose, setDose] = useState(food?.servings[0]?.name ?? '1 tablet');
  const [v, setV] = useState<Typed>(() => typedOf(food?.extra?.micros, 0.01));
  const micros = microsFrom(v, 0.01);
  const ok = name.trim() && dose.trim() && Object.keys(micros).length > 0;
  return (
    <Sheet full title={food ? 'Edit supplement' : 'New supplement'} onClose={onClose} closeLabel="Cancel">
      <div class="form">
        <label>Name<input type="text" placeholder="e.g. Vitamin D 2000 IU" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
        <label>One dose<input type="text" value={dose} onInput={(e) => setDose((e.target as HTMLInputElement).value)} /></label>
        <p class="muted small">What one dose gives, from the label. Vitamin D in IU: divide by 40 for µg.</p>
        <Fields v={v} set={setV} />
        <button class="primary" disabled={!ok} onClick={() => onSave({
          ...(food ?? { id: uuid(), kind: 'food', brand: null, barcode: null, source: 'own', favourite: false }),
          name: name.trim(), kcal: 0, protein: 0, net_carbs: 0, fat: 0, fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: null,
          servings: [{ name: dose.trim(), grams: 1 }], extra: { ...(food?.extra ?? {}), supplement: true, drink: false, caffeine: 0, ok: true, micros },
        } as Food)}>{food ? 'Save' : 'Save and add'}</button>
      </div>
    </Sheet>
  );
}
