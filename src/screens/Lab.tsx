// Progress > Lab: your own dashboards, two numbers compared day by day, and the links that hold up (rules/lab.ts).
import { useMemo, useState } from 'preact/hooks';
import { useSettings, saveSettings } from '../lib/settings';
import { useTraining, type TrainingData } from '../data/training';
import { useBody, type BodyData } from '../data/body';
import { useBodyLog } from '../data/bodylog';
import { useFood } from '../data/food';
import { useMetrics } from '../data/metrics';
import { boardMetrics, labRows, starterBoards, typeName, useLab, type LabData } from '../data/lab';
import type { Settings } from '../config/defaults';
import type { Metric } from '../rules/metrics';
import { analyse, findLinks, lagsFor, moveBy, pairUp, sentence, LAB_MIN, type Analysis, type Board, type Card, type CompareSetup, type Found, type Group, type LabSeries, type Row, type Unit } from '../rules/lab';
import { addDays, fmtDay, localDate, uuid } from '../lib/dates';
import { Info, Loading, Sheet, Switch } from './ui';
import { BarChart, LineChart } from './stats/charts';
import { MetricSheet, RangePick, signed, StatTile, TOPICS, TwoLines } from './stats/metrics';

type Tab = 'boards' | 'compare' | 'links';
const TAB = 'gym:lab-tab';
const START: CompareSetup = { a: 'sleep', b: 'form', unit: 'day', lag: 0, detrend: true, f: { types: [] } };

export function Lab() {
  const s = useSettings();
  const [t, err] = useTraining();
  const [b] = useBody();
  if (!s || !t) return <Loading err={err} />;
  return <LabView s={s} t={t} b={b} />;
}

function LabView({ s, t, b }: { s: Settings; t: TrainingData; b: BodyData | null }) {
  const [tab, setT] = useState<Tab>(() => (sessionStorage.getItem(TAB) as Tab | null) ?? 'boards');
  const setTab = (x: Tab) => { sessionStorage.setItem(TAB, x); setT(x); scrollTo(0, 0); };
  const [log] = useBodyLog();
  const [f] = useFood();
  const base = useMetrics(s, t, b);
  const ms = useMemo(() => [...base, ...boardMetrics(s, t)], [base, s, t]);
  const { lab, state } = useLab(s, t, b, log, f);
  const [setup, setSetup] = useState<CompareSetup>(START);
  const [boards, setB] = useState<Board[]>(() => (s.lab?.boards ? s.lab.boards : starterBoards(t)));
  const [failed, setFailed] = useState(false);
  const setBoards = (x: Board[]) => { setB(x); saveSettings({ lab: { boards: x } }).then(() => setFailed(false)).catch(() => setFailed(true)); };
  const openPair = (c: CompareSetup) => { setSetup(c); setTab('compare'); };
  return (
    <>
      <div class="segmented small-seg" role="tablist" aria-label="Lab">
        {([['boards', 'Dashboards'], ['compare', 'Compare'], ['links', 'Links']] as [Tab, string][]).map(([k, l]) =>
          <button role="tab" aria-selected={k === tab} class={k === tab ? 'seg on' : 'seg'} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {failed && <p class="lab-note" role="status">Your dashboards are not saved yet: no connection. Change one again when you are back online.</p>}
      {state === 'short' && <p class="lab-note" role="status">The longer history could not be loaded, so this uses only the last months kept on this phone.</p>}
      {tab === 'boards' && <Boards boards={boards} setBoards={setBoards} ms={ms} lab={lab} openPair={openPair} />}
      {tab === 'compare' && <CompareTab c={setup} setC={setSetup} ms={base} lab={lab} boards={boards} setBoards={setBoards} />}
      {tab === 'links' && (state === 'loading' ? <Loading /> : <Links lab={lab} openPair={openPair} />)}
    </>
  );
}

// ---------------------------------------------------------------- comparing
/** A weekly number of Progress in the lab's terms. */
const asSeries = (m: Metric): LabSeries => {
  const name = /^[A-Z][a-z]/.test(m.label) ? m.label[0].toLowerCase() + m.label.slice(1) : m.label;
  return { key: m.key, topic: m.topic, label: m.label, unit: m.unit, fmt: m.fmt, pts: m.pts, when: 'day', fams: [], more: `higher ${name}`, less: `lower ${name}` };
};
const optionsFor = (unit: Unit, ms: Metric[], lab: LabData) => (unit === 'week' ? ms.map(asSeries) : lab.series);
const unitText = (x: LabSeries) => (x.unit && x.unit !== 'h' && x.unit !== 'vs usual' ? ` ${x.unit}` : '');

interface Read { a: LabSeries; b: LabSeries; an: Analysis; rows: Row[]; lagLabel: string }
/** One comparison worked out; null when one of its numbers has no data. */
function read(c: CompareSetup, ms: Metric[], lab: LabData): Read | null {
  const xs = optionsFor(c.unit, ms, lab), a = xs.find((x) => x.key === c.a), b = xs.find((x) => x.key === c.b);
  if (!a || !b) return null;
  const rows = c.unit === 'week' ? pairUp(a.pts, b.pts, { unit: 'week', lag: c.lag, today: localDate() }) : labRows(lab, c);
  const lag = lagsFor(a.when, b.when, c.unit).find((l) => l.lag === c.lag);
  return { a, b, rows, an: analyse(rows, { unit: c.unit, detrend: c.detrend, yesNo: a.yesNo }), lagLabel: lag?.label ?? '' };
}
const UNIT_WORD: Record<Unit, string> = { day: 'days', session: 'sessions', week: 'weeks' };
const strength = (r: number) => (Math.abs(r) < 0.3 ? 'Weak' : Math.abs(r) < 0.5 ? 'Medium' : 'Strong');
const r2 = (r: number) => `${r < 0 ? '−' : '+'}${Math.abs(r).toFixed(2)}`;

function headline({ a, b, an, lagLabel }: Read, unit: Unit): string {
  if (an.says === 'few') return `Not enough ${UNIT_WORD[unit]} yet`;
  if (an.says === 'none') return 'No clear link';
  return sentence(a, b, an.link!.r, lagLabel);
}
function detail({ an }: Read, unit: Unit): string {
  if (!an.link) return `${an.rows.length} ${UNIT_WORD[unit]} with both numbers. It takes at least ${unit === 'week' ? 6 : LAB_MIN}, spread over a few weeks.`;
  const l = an.link;
  return `${an.says === 'none' ? 'Link' : `${strength(l.r)} link`} ${r2(l.r)}, likely between ${r2(l.lo)} and ${r2(l.hi)}, over ${l.n} ${UNIT_WORD[unit]}.`;
}
/** A difference in the second number, in its own terms. */
function diff(b: LabSeries, d: number): string {
  if (b.key === 'bed') return `${signed(d, (v) => String(Math.round(v)))} min`;
  if (b.unit === 'h') return `${signed(d * 60, (v) => String(Math.round(v)))} min`;
  if (b.yesNo) return `${signed(d * 100, (v) => String(Math.round(v)))}%`;
  return signed(d, b.fmt) + unitText(b);
}
const GROUP: Record<Group['label'], string> = { least: 'Lowest third', middle: 'Middle', most: 'Highest third', no: 'No', yes: 'Yes' };

/** The second number after low, middle and high values of the first, each bar from the usual level outwards. */
function Groups({ r, short }: { r: Read; short?: boolean }) {
  const g = r.an.groups;
  if (g.length < 2) return null;
  const top = Math.max(...g.map((x) => Math.abs(x.d))) || 1;
  return (
    <div class="lab-groups">
      {!short && <p class="muted small">{r.b.label}, against your usual level</p>}
      {g.map((x) => (
        <div class="lab-group">
          <span>{r.a.key === 'bed' && x.label === 'least' ? 'Earliest third' : r.a.key === 'bed' && x.label === 'most' ? 'Latest third' : GROUP[x.label]}<small class="muted">{r.a.yesNo ? `${x.n} times` : `${r.a.fmt(x.a)}${unitText(r.a)}`}</small></span>
          <span class="lab-bar" aria-hidden="true"><i class={x.d < 0 ? 'neg' : 'pos'} style={{ width: `${(Math.abs(x.d) / top) * 50}%` }} /></span>
          <strong>{diff(r.b, x.d)}</strong>
        </div>
      ))}
    </div>
  );
}

/** Each day as a dot, first number across, second one up; tap a dot for its date. */
function Scatter({ r }: { r: Read }) {
  const [pick, setPick] = useState<number | null>(null);
  const rows = r.an.rows, W = 340, H = 210, L = 44, B = 34;
  if (rows.length < 5) return null;
  const mean = (get: (x: typeof rows[number]) => number) => rows.reduce((n, x) => n + get(x), 0) / rows.length;
  const ma = mean((x) => x.a), mb = mean((x) => x.b);
  const pts = rows.map((x) => ({ x: x.ra + ma, y: x.rb + mb }));
  const span = (v: number[]) => { const lo = Math.min(...v), hi = Math.max(...v), p = (hi - lo) * 0.06 || 1; return [lo - p, hi + p] as const; };
  const [x0, x1] = span(pts.map((p) => p.x)), [y0, y1] = span(pts.map((p) => p.y));
  const sx = (v: number) => L + ((v - x0) / (x1 - x0)) * (W - L - 8), sy = (v: number) => 8 + (1 - (v - y0) / (y1 - y0)) * (H - B - 8);
  const xx = rows.reduce((n, x) => n + x.ra ** 2, 0), k = xx ? rows.reduce((n, x) => n + x.ra * x.rb, 0) / xx : 0;
  const lo = Math.min(...pts.map((p) => p.x)), hi = Math.max(...pts.map((p) => p.x)), fit = (v: number) => mb + k * (v - ma);
  const inside = (v: number) => Math.max(y0, Math.min(y1, v));
  const tap = (e: PointerEvent) => {
    const q = (e.currentTarget as SVGSVGElement).getBoundingClientRect(), X = ((e.clientX - q.left) / q.width) * W, Y = ((e.clientY - q.top) / q.height) * H;
    let best = 0, d = Infinity;
    pts.forEach((p, i) => { const z = Math.hypot(sx(p.x) - X, sy(p.y) - Y); if (z < d) { d = z; best = i; } });
    setPick(best);
  };
  const at = pick === null ? null : rows[pick];
  return (
    <figure class="chart lab-scatter">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${r.a.label} across, ${r.b.label} up, one dot per row`} onPointerDown={tap}>
        <line class="grid" x1={L} x2={W - 8} y1={sy(mb)} y2={sy(mb)} />
        {[y0 + (y1 - y0) * 0.06, mb, y1 - (y1 - y0) * 0.06].map((v) => <text class="axis" x={L - 5} y={sy(v) + 3.5} text-anchor="end">{r.b.fmt(v)}</text>)}
        {!r.a.yesNo && [[lo, 'start'], [hi, 'end']].map(([v, anchor]) => <text class="axis" x={sx(v as number)} y={H - B + 14} text-anchor={anchor as string}>{r.a.fmt(v as number)}</text>)}
        <text class="axis" x={(L + W) / 2} y={H - 4} text-anchor="middle">{r.a.label}{r.a.yesNo ? ' (yes to the right)' : ''}</text>
        {pts.map((p, i) => <circle class={'lab-dot' + (i === pick ? ' on' : '')} cx={sx(p.x)} cy={sy(p.y)} r={i === pick ? 5.5 : 3.5} />)}
        {r.an.says !== 'few' && <line class={r.an.says === 'none' ? 'lab-fit weak' : 'lab-fit'} x1={sx(lo)} x2={sx(hi)} y1={sy(inside(fit(lo)))} y2={sy(inside(fit(hi)))} />}
      </svg>
      <figcaption class="readout">{at ? <><strong>{fmtDay(at.date, false)}</strong><span>{r.a.fmt(at.a)}{unitText(r.a)}, then {r.b.fmt(at.b)}{unitText(r.b)}</span></> : <span class="muted">Tap a dot to see its day.</span>}</figcaption>
    </figure>
  );
}

const filterText = (c: CompareSetup) => (c.unit === 'week' ? '' : [c.f.types.length ? `${c.f.types.map(typeName).join(' and ')} days only` : '', c.f.noParty ? 'no party days' : '', c.f.noTrips ? 'no trips' : ''].filter(Boolean).join(', '));

function CompareTab({ c, setC, ms, lab, boards, setBoards }: { c: CompareSetup; setC: (c: CompareSetup) => void; ms: Metric[]; lab: LabData; boards: Board[]; setBoards: (b: Board[]) => void }) {
  const xs = optionsFor(c.unit, ms, lab);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState('');
  /** Applies a change and keeps the delay one that makes sense for the pair. */
  const set = (x: Partial<CompareSetup>) => {
    const n = { ...c, ...x }, o = optionsFor(n.unit, ms, lab), has = (k: string) => o.some((q) => q.key === k);
    if (!has(n.a)) n.a = o.find((q) => q.key === 'sleep')?.key ?? o[0]?.key ?? '';
    if (!has(n.b) || n.b === n.a) n.b = (n.unit === 'week' ? o.find((q) => q.key === 'strength' && q.key !== n.a) : o.find((q) => q.key === 'form' && q.key !== n.a))?.key ?? o.find((q) => q.key !== n.a)?.key ?? '';
    const a = o.find((q) => q.key === n.a), b = o.find((q) => q.key === n.b);
    const lags = a && b ? lagsFor(a.when, b.when, n.unit) : [];
    if (lags.length && !lags.some((l) => l.lag === n.lag)) n.lag = lags[0].lag;
    setAdded(''); setC(n);
  };
  const r = useMemo(() => read(c, ms, lab), [c, ms, lab]);
  if (xs.length < 2) return <section class="card empty">Two numbers with a week or two of data are needed first.</section>;
  const a = xs.find((x) => x.key === c.a) ?? null, b = xs.find((x) => x.key === c.b) ?? null;
  const Pick = ({ v, on, cls, label }: { v: string; on: (k: string) => void; cls: string; label: string }) => (
    <label class={'cmp-pick ' + cls}><i aria-hidden="true" />
      <select aria-label={label} value={v} onChange={(e) => on((e.target as HTMLSelectElement).value)}>
        {!xs.some((x) => x.key === v) && <option value={v} selected>Pick a number</option>}
        {TOPICS.map((t) => xs.some((x) => x.topic === t) && <optgroup label={t}>{xs.filter((x) => x.topic === t).map((x) => <option value={x.key} selected={x.key === v}>{x.label}</option>)}</optgroup>)}
      </select></label>
  );
  const flip = (k: string) => set({ f: { ...c.f, types: c.f.types.includes(k) ? c.f.types.filter((x) => x !== k) : [...c.f.types, k] } });
  return (
    <>
      <section class="card cmp-card">
        <Pick v={c.a} on={(k) => set({ a: k, ...(k === c.b ? { b: c.a } : {}) })} cls="a" label="First number" />
        <Pick v={c.b} on={(k) => set({ b: k, ...(k === c.a ? { a: c.b } : {}) })} cls="b" label="Second number" />
        <p class="lab-label">Compare by</p>
        <div class="segmented small-seg" role="group" aria-label="Compare by">
          {(['day', 'session', 'week'] as Unit[]).map((u) => <button class={u === c.unit ? 'seg on' : 'seg'} aria-pressed={u === c.unit} onClick={() => set({ unit: u })}>{typeName(u)}</button>)}
        </div>
        {a && b && <>
          <p class="lab-label">The second number is read</p>
          <div class="segmented small-seg" role="group" aria-label="Delay">
            {lagsFor(a.when, b.when, c.unit).map((l) => <button class={l.lag === c.lag ? 'seg on' : 'seg'} aria-pressed={l.lag === c.lag} onClick={() => set({ lag: l.lag })}>{l.label}</button>)}
          </div>
        </>}
        {c.unit !== 'week' && <>
          <p class="lab-label">Only these days</p>
          <div class="chips">
            {lab.types.map((k) => <button class={c.f.types.includes(k) ? 'chip on' : 'chip'} aria-pressed={c.f.types.includes(k)} onClick={() => flip(k)}>{typeName(k)}</button>)}
            <button class={c.f.noParty ? 'chip on' : 'chip'} aria-pressed={!!c.f.noParty} onClick={() => set({ f: { ...c.f, noParty: !c.f.noParty } })}>No party days</button>
            <button class={c.f.noTrips ? 'chip on' : 'chip'} aria-pressed={!!c.f.noTrips} onClick={() => set({ f: { ...c.f, noTrips: !c.f.noTrips } })}>No trips</button>
          </div>
        </>}
        <Switch label="Take out slow trends" hint="Two numbers that both climb for months are not a link." checked={c.detrend} onChange={(v) => set({ detrend: v })} />
      </section>
      {r && (
        <section class="card cmp-card">
          <h2 class="card-title">{headline(r, c.unit)} <Info>The link number goes from −1 to +1; 0 means no link. When the likely range includes 0, it can be chance. It shows two things moving together, not that one causes the other. If you try many pairs, about 1 in 20 looks linked by luck, so trust the ones under Links more.{c.detrend && c.unit !== 'week' ? ' Slow trends are taken out by comparing each day with the two or four weeks around it.' : ''}</Info></h2>
          <p class="muted small">{detail(r, c.unit)}</p>
          {c.unit === 'week' && <TwoLines rows={r.rows} label={`${r.a.label} and ${r.b.label} per week`} />}
          <Scatter key={JSON.stringify(c)} r={r} />
          <Groups r={r} />
          <button class="secondary" onClick={() => setAdding(true)}>Add to a dashboard</button>
          {added && <p class="muted small" role="status">Added to {added}.</p>}
        </section>
      )}
      {adding && (
        <Sheet title="Add to a dashboard" onClose={() => setAdding(false)}>
          {boards.map((x) => <button class="list-btn" onClick={() => { setBoards(boards.map((y) => (y.id === x.id ? { ...y, cards: [...y.cards, { id: uuid(), k: 'cmp', ...c }] } : y))); setAdded(x.name); setAdding(false); }}>{x.name}</button>)}
          <button class="list-btn" onClick={() => { const name = freeName(boards, 'New dashboard'); setBoards([...boards, { id: uuid(), name, days: 84, cards: [{ id: uuid(), k: 'cmp', ...c }] }]); setAdded(name); setAdding(false); }}>+ New dashboard</button>
        </Sheet>
      )}
    </>
  );
}

const freeName = (boards: Board[], name: string) => { let n = name, i = 2; while (boards.some((b) => b.name === n)) n = `${name} ${i++}`; return n; };

// ---------------------------------------------------------------- dashboards
const BOARD = 'gym:lab-board';
function Boards({ boards, setBoards, ms, lab, openPair }: { boards: Board[]; setBoards: (b: Board[]) => void; ms: Metric[]; lab: LabData; openPair: (c: CompareSetup) => void }) {
  const [id, setI] = useState(() => localStorage.getItem(BOARD) ?? '');
  const setId = (x: string) => { localStorage.setItem(BOARD, x); setI(x); };
  const [open, setOpen] = useState<Metric | null>(null);
  const [edit, setEdit] = useState(false);
  const board = boards.find((b) => b.id === id) ?? boards[0] ?? null;
  const change = (b: Board) => setBoards(boards.map((x) => (x.id === b.id ? b : x)));
  const make = () => { const b: Board = { id: uuid(), name: freeName(boards, 'New dashboard'), days: 28, cards: [] }; setBoards([...boards, b]); setId(b.id); setEdit(true); };
  // Numbers next to each other share a grid of tiles.
  const parts: (Card | Card[])[] = [];
  for (const c of board?.cards ?? []) { const last = parts[parts.length - 1]; if (c.k !== 'num') parts.push(c); else if (Array.isArray(last)) last.push(c); else parts.push([c]); }
  const metric = (k: string) => ms.find((m) => m.key === k);
  return (
    <>
      <div class="lab-boards" role="group" aria-label="Your dashboards">
        {boards.map((b) => <button class={b === board ? 'chip on' : 'chip'} aria-pressed={b === board} onClick={() => setId(b.id)}>{b.name}</button>)}
        <button class="chip" onClick={make}>+ New</button>
      </div>
      {!board ? <section class="card empty">No dashboards yet. Tap + New to make one.</section> : (
        <>
          <RangePick days={board.days} onChange={(d) => change({ ...board, days: d })} />
          {!board.cards.length && <section class="card empty">This dashboard is empty. Tap Edit to add numbers, charts and comparisons.</section>}
          {parts.map((p) => Array.isArray(p)
            ? <div class="stat-tiles">{p.map((c) => { const m = c.k === 'num' ? metric(c.m) : undefined; return m ? <StatTile key={c.id} m={m} days={board.days} onOpen={() => setOpen(m)} /> : <div class="stat-tile"><span class="stat-label">No data for this number yet</span></div>; })}</div>
            : p.k === 'cmp' ? <CompareCard key={p.id} c={p} ms={ms} lab={lab} onOpen={() => openPair({ a: p.a, b: p.b, unit: p.unit, lag: p.lag, f: p.f, detrend: p.detrend })} />
              : p.k === 'chart' && <ChartCard key={p.id} m={metric(p.m)} days={board.days} />)}
          <button class="link center-link" onClick={() => setEdit(true)}>Edit this dashboard</button>
        </>
      )}
      {open && board && <MetricSheet m={open} days={board.days} onClose={() => setOpen(null)} />}
      {edit && board && <EditBoard board={board} ms={ms} lab={lab} onChange={change} onClose={() => setEdit(false)}
        onDelete={() => { setBoards(boards.filter((b) => b.id !== board.id)); setEdit(false); }} />}
    </>
  );
}

function ChartCard({ m, days }: { m: Metric | undefined; days: number }) {
  if (!m) return <section class="card empty">No data for this chart yet.</section>;
  const from = addDays(localDate(), -days), some = m.pts.filter((p) => p.date >= from), pts = some.length >= 2 ? some : m.pts;
  return (
    <section class="card">
      <h2 class="card-title">{m.label}</h2>
      {m.bars ? <BarChart label={m.label} unit={m.unit} fmt={m.fmt} bars={pts.map((p) => ({ date: p.date, y: p.y, cls: 'neutral', note: `week of ${fmtDay(p.date, false)}` }))} />
        : <LineChart label={m.label} unit={m.unit === 'h' ? '' : m.unit} fmt={m.fmt} dots={pts} />}
    </section>
  );
}

const pairName = (c: CompareSetup, ms: Metric[], lab: LabData) => { const o = optionsFor(c.unit, ms, lab), n = (k: string) => o.find((x) => x.key === k)?.label ?? 'no data yet'; return `${n(c.a)} and ${n(c.b)}`; };
function CompareCard({ c, ms, lab, onOpen }: { c: CompareSetup; ms: Metric[]; lab: LabData; onOpen: () => void }) {
  const r = useMemo(() => read(c, ms, lab), [c, ms, lab]);
  return (
    <section class="card cmp-card">
      <h2 class="card-title">{pairName(c, ms, lab)}</h2>
      {!r ? <p class="muted small">One of these numbers has no data yet.</p> : (
        <>
          <p><strong>{headline(r, c.unit)}</strong></p>
          <p class="muted small">{detail(r, c.unit)}{filterText(c) && ` ${filterText(c)[0].toUpperCase()}${filterText(c).slice(1)}.`}</p>
          {r.an.link && <Groups r={r} />}
        </>
      )}
      <button class="link" onClick={onOpen}>Open in Compare</button>
    </section>
  );
}

function EditBoard({ board, ms, lab, onChange, onClose, onDelete }: { board: Board; ms: Metric[]; lab: LabData; onChange: (b: Board) => void; onClose: () => void; onDelete: () => void }) {
  const [name, setName] = useState(board.name);
  const [adding, setAdding] = useState<'num' | 'chart' | null>(null);
  const [sure, setSure] = useState(false);
  const cards = board.cards, put = (x: Card[]) => onChange({ ...board, cards: x });
  const label = (c: Card) => (c.k === 'cmp' ? pairName(c, ms, lab) : ms.find((m) => m.key === c.m)?.label ?? 'No data yet');
  const rename = () => { const n = name.trim(); if (n && n !== board.name) onChange({ ...board, name: n }); else setName(board.name); };
  if (adding) return (
    <Sheet full title={adding === 'num' ? 'Add a number' : 'Add a chart'} onClose={() => setAdding(null)} closeLabel="Back">
      {TOPICS.map((t) => { const xs = ms.filter((m) => m.topic === t && !cards.some((c) => c.k === adding && c.m === m.key)); return xs.length > 0 && <><p class="list-head">{t}</p>{xs.map((m) => <button class="list-btn" onClick={() => { put([...cards, { id: uuid(), k: adding, m: m.key }]); setAdding(null); }}>+ {m.label}</button>)}</>; })}
    </Sheet>
  );
  return (
    <Sheet full title="Edit dashboard" onClose={() => { rename(); onClose(); }} closeLabel="Done">
      <label class="lab-name">Name<input type="text" maxLength={24} value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} onBlur={rename} /></label>
      <ul class="card-order">
        {cards.map((c, i) => (
          <li key={c.id}><span class="card-order-name"><span>{label(c)}<small class="muted lab-kind">{c.k === 'num' ? 'Number' : c.k === 'chart' ? 'Chart' : 'Comparison'}</small></span></span>
            <button class="icon-sm" aria-label={`Move ${label(c)} up`} disabled={!i} onClick={() => put(moveBy(cards, i, -1))}>↑</button>
            <button class="icon-sm" aria-label={`Move ${label(c)} down`} disabled={i === cards.length - 1} onClick={() => put(moveBy(cards, i, 1))}>↓</button>
            <button class="icon-sm" aria-label={`Remove ${label(c)}`} onClick={() => put(cards.filter((x) => x.id !== c.id))}>×</button></li>
        ))}
      </ul>
      <button class="secondary" onClick={() => setAdding('num')}>Add a number</button>
      <button class="secondary" onClick={() => setAdding('chart')}>Add a chart</button>
      <p class="hint">To add a comparison, set it up under Compare and tap "Add to a dashboard".</p>
      <button class="link danger-text" onClick={() => (sure ? onDelete() : setSure(true))}>{sure ? 'Tap again to delete this dashboard' : 'Delete this dashboard'}</button>
    </Sheet>
  );
}

// ---------------------------------------------------------------- links
function Links({ lab, openPair }: { lab: LabData; openPair: (c: CompareSetup) => void }) {
  const today = localDate();
  const res = useMemo(() => findLinks(lab.series, today), [lab, today]);
  const get = (k: string) => lab.series.find((x) => x.key === k)!;
  const held = res.found.filter((x) => x.state === 'held'), maybe = res.found.filter((x) => x.state === 'maybe');
  const RowOf = ({ x }: { x: Found }) => {
    const a = get(x.a), b = get(x.b), lag = lagsFor(a.when, b.when, 'day').find((l) => l.lag === x.lag)!;
    const lo = x.groups[0], hi = x.groups[x.groups.length - 1];
    return (
      <button class="lab-link" onClick={() => openPair({ a: x.a, b: x.b, unit: 'day', lag: x.lag, detrend: true, f: { types: [] } })}>
        <span class="lab-link-top"><strong>{sentence(a, b, x.all.r, lag.label)}</strong><span class={x.state === 'held' ? 'badge ok' : 'badge warn'}>{x.state === 'held' ? 'Held up' : 'Maybe'}</span></span>
        {x.groups.length > 1 && <span class="small">{b.label}: {diff(b, hi.d - lo.d)} {a.yesNo ? 'when yes, against no' : (a.key === 'bed' ? 'on your latest third of nights against your earliest' : 'on your highest third of days against your lowest')}.</span>}
        <span class="muted small">Link {r2(x.all.r)} over {x.all.n} days. {x.state === 'held' ? 'Found in some weeks, held in the others.' : x.weeks ? `Needs about ${x.weeks} more week${x.weeks === 1 ? '' : 's'} to settle.` : 'Too weak to settle within a year.'}</span>
      </button>
    );
  };
  if (!res.pairs) return <section class="card empty">The search needs about 6 weeks of mornings, food or steps to start.</section>;
  return (
    <>
      <section class="card">
        <h2 class="card-title">Links that held up <Info>The app looks for links in every second two-week block, then checks each one in the blocks between, which it did not search. Only links that show up in both are listed here. A link is still not a cause: something else can move both numbers.</Info></h2>
        {held.length ? held.map((x) => <RowOf x={x} />) : <p class="muted">None yet. That is normal with a few months of data: only strong links can be proven this early.</p>}
      </section>
      <section class="card">
        <h2 class="card-title">Maybe</h2>
        {maybe.length ? <><p class="muted small">These could be chance, so don't change anything because of them yet.</p>{maybe.map((x) => <RowOf x={x} />)}</> : <p class="muted">Nothing being checked right now.</p>}
      </section>
      <section class="card">
        <h2 class="card-title">What the search covered</h2>
        <p class="small">{res.pairs.toLocaleString('en-GB')} pairs searched, {held.length} held up, {res.failed} looked promising but failed the check or were too weak.</p>
        <p class="muted small">{res.from && `The oldest data used is ${Math.round((Date.parse(res.to) - Date.parse(res.from)) / 6048e5)} weeks old; many numbers start later. `}The list updates every Monday. Numbers that are tied by arithmetic, such as calories and carbs, are not paired. In a test with a year of random numbers, a false link showed up in about 1 of 20 tries.</p>
      </section>
    </>
  );
}
