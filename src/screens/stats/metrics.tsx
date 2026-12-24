// Progress: the numbers. A scoreboard of big tiles you pick, the biggest moves, every number of a topic in one list,
// each number's own page (chart, change, range), and two numbers side by side.
import { useMemo, useState } from 'preact/hooks';
import { addDays, fmtDay, localDate } from '../../lib/dates';
import { saveSettings } from '../../lib/settings';
import { compare, movers, readMetric, type Metric, type P, type Reading, type Topic } from '../../rules/metrics';
import { DEFAULT_PINS } from '../../data/metrics';
import type { Fit } from '../../rules/trendline';
import { LineChart, BarChart } from './charts';
import { Info, Sheet } from '../ui';

export const RANGES: [string, number][] = [['4 weeks', 28], ['12 weeks', 84], ['6 months', 182]];
const rangeName = (days: number) => RANGES.find(([, d]) => d === days)?.[0] ?? `${days} days`;
const signed = (v: number, f: (v: number) => string) => (f(Math.abs(v)) === f(0) ? '±' : v > 0 ? '+' : '−') + f(Math.abs(v)).replace(/^[+−]/, '');
/** Coloured only when the change is more than the number's own noise. */
const toneOf = (m: Metric, r: Reading) => (r.change === null || !m.good || r.size < 0.6 ? '' : Math.sign(r.change) === m.good ? 'ok-text' : 'warn-text');
const TOPICS: Topic[] = ['Training', 'Body', 'Food', 'Recovery', 'Cardio'];

export function RangePick({ days, onChange }: { days: number; onChange: (d: number) => void }) {
  return (
    <div class="segmented small-seg" role="group" aria-label="Compare with">
      {RANGES.map(([l, d]) => <button class={d === days ? 'seg on' : 'seg'} aria-pressed={d === days} onClick={() => onChange(d)}>{l}</button>)}
    </div>
  );
}

/** The overview's big numbers. */
export function Scoreboard({ ms, pins, setPins, days }: { ms: Metric[]; pins: string[]; setPins: (p: string[]) => void; days: number }) {
  const [open, setOpen] = useState<Metric | null>(null);
  const [pick, setPick] = useState(false);
  const shown = pins.map((k) => ms.find((m) => m.key === k)).filter((m): m is Metric => !!m);
  return (
    <>
      <div class="stat-tiles">
        {shown.map((m) => <StatTile m={m} days={days} onOpen={() => setOpen(m)} />)}
      </div>
      <button class="link center-link" onClick={() => setPick(true)}>Choose your numbers</button>
      {pick && <PickPins ms={ms} pins={pins} setPins={setPins} onClose={() => setPick(false)} />}
      {open && <MetricSheet m={open} days={days} pins={pins} setPins={setPins} onClose={() => setOpen(null)} />}
    </>
  );
}

function StatTile({ m, days, onOpen }: { m: Metric; days: number; onOpen: () => void }) {
  const r = readMetric(m, localDate(), days);
  return (
    <button class="stat-tile" onClick={onOpen} aria-label={`${m.label}: ${m.fmt(r.now.y)} ${m.unit}. Open`}>
      <span class="stat-label">{m.label}</span>
      <strong class="stat-num">{m.fmt(r.now.y)}{m.unit && m.unit !== 'h' && <small> {m.unit}</small>}</strong>
      <span class={'stat-change ' + toneOf(m, r)}>{r.change === null ? <span class="muted">{r.trend ?? 'new'}</span> : <>{signed(r.change, m.fmt)} <small class="muted">in {rangeName(days)}</small></>}</span>
      <Spark pts={r.recent} fit={r.fit} bars={m.bars} wide />
    </button>
  );
}

function PickPins({ ms, pins, setPins, onClose }: { ms: Metric[]; pins: string[]; setPins: (p: string[]) => void; onClose: () => void }) {
  const move = (k: string, dir: -1 | 1) => { const i = pins.indexOf(k), j = i + dir; if (j < 0 || j >= pins.length) return; const p = [...pins]; [p[i], p[j]] = [p[j], p[i]]; setPins(p); };
  const mine = pins.map((k) => ms.find((m) => m.key === k)).filter((m): m is Metric => !!m);
  return (
    <Sheet full title="Your numbers" onClose={onClose} closeLabel="Done">
      <ul class="card-order">
        {mine.map((m, i) => (
          <li><label class="card-order-name"><input type="checkbox" checked onChange={() => setPins(pins.filter((k) => k !== m.key))} />{m.label}</label>
            <button class="icon-sm" aria-label={`Move ${m.label} up`} disabled={!i} onClick={() => move(m.key, -1)}>↑</button>
            <button class="icon-sm" aria-label={`Move ${m.label} down`} disabled={i === mine.length - 1} onClick={() => move(m.key, 1)}>↓</button></li>
        ))}
      </ul>
      {TOPICS.map((t) => {
        const rest = ms.filter((m) => m.topic === t && !pins.includes(m.key));
        return rest.length > 0 && <><p class="list-head">{t}</p>{rest.map((m) => <button class="list-btn" onClick={() => setPins([...pins, m.key])}>+ {m.label}</button>)}</>;
      })}
      <button class="link" onClick={() => setPins(DEFAULT_PINS)}>Back to the default</button>
    </Sheet>
  );
}

/** What moved most in the last 4 weeks, for its own usual spread. */
export function Movers({ ms }: { ms: Metric[] }) {
  const [open, setOpen] = useState<Metric | null>(null);
  const rows = useMemo(() => movers(ms, localDate()), [ms]);
  if (!rows.length) return null;
  return (
    <section class="card">
      <h2 class="card-title">Biggest moves in 4 weeks <Info>The change is compared with how much each number usually moves, so a small but steady change can rank above a big noisy one. Only clear trends are listed.</Info></h2>
      {rows.map(({ m, r }) => (
        <button class="mover-row" onClick={() => setOpen(m)}>
          <span>{m.label}<small class="muted">{m.fmt(r.now.y - r.change!)} to {m.fmt(r.now.y)} {m.unit}</small></span>
          <strong class={toneOf(m, r)}>{signed(r.change!, m.fmt)}</strong>
        </button>
      ))}
      {open && <MetricSheet m={open} days={28} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** All numbers of one topic, by section. */
export function TopicMetrics({ ms, topic, days, pins, setPins }: { ms: Metric[]; topic: Topic; days: number; pins: string[]; setPins: (p: string[]) => void }) {
  const [open, setOpen] = useState<Metric | null>(null);
  const mine = ms.filter((m) => m.topic === topic);
  return (
    <>
      {[...new Set(mine.map((m) => m.section))].map((sec) => (
        <section class="card">
          <h2 class="card-title">{sec}</h2>
          {mine.filter((m) => m.section === sec).map((m) => <MetricRow m={m} days={days} onOpen={() => setOpen(m)} />)}
        </section>
      ))}
      {!mine.length && <section class="card empty">Numbers show up here after a week or two of data.</section>}
      {open && <MetricSheet m={open} days={days} pins={pins} setPins={setPins} onClose={() => setOpen(null)} />}
    </>
  );
}

function MetricRow({ m, days, onOpen }: { m: Metric; days: number; onOpen: () => void }) {
  const r = readMetric(m, localDate(), days);
  return (
    <button class="trend-row" onClick={onOpen} aria-label={`${m.label}: now ${m.fmt(r.now.y)} ${m.unit}, trend ${r.trend ?? 'unknown'}. Open chart`}>
      <span class="trend-name">{m.label}<small class={toneOf(m, r) || 'muted'}>{r.change !== null ? `${signed(r.change, m.fmt)} in ${rangeName(days)}` : 'not enough history yet'}</small></span>
      <Spark pts={r.recent} fit={r.fit} bars={m.bars} />
      <span class="trend-now"><strong>{m.fmt(r.now.y)}</strong><small class="muted">{[m.unit === 'h' ? '' : m.unit, m.bars ? 'last week' : ''].filter(Boolean).join(', ')}</small></span>
    </button>
  );
}

/** One number's own page. */
function MetricSheet({ m, days, pins, setPins, onClose }: { m: Metric; days: number; pins?: string[]; setPins?: (p: string[]) => void; onClose: () => void }) {
  const [range, setRange] = useState<number>(days);
  const today = localDate();
  const r = readMetric(m, today, range);
  const from = addDays(today, -range);
  const pts = m.pts.filter((p) => p.date >= from);
  const show = pts.length >= 2 ? pts : m.pts;
  const on = pins?.includes(m.key);
  const u = m.unit && m.unit !== 'h' ? ` ${m.unit}` : '';
  const F = ({ l, v, d }: { l: string; v: string; d?: string }) => <div class="fact"><span>{l}</span><strong>{v}</strong>{d && <small>{d}</small>}</div>;
  return (
    <Sheet full title={m.label} onClose={onClose}>
      <RangePick days={range} onChange={setRange} />
      {m.bars
        ? <BarChart label={m.label} unit={m.unit} fmt={m.fmt} height={210} summary={false} bars={show.map((p) => ({ date: p.date, y: p.y, cls: 'neutral', note: `week of ${fmtDay(p.date, false)}` }))} />
        : <LineChart label={m.label} unit={m.unit === 'h' ? '' : m.unit} fmt={m.fmt} height={210} summary={false} dots={show} />}
      <div class="facts metric-facts">
        <F l={m.bars ? 'Last full week' : 'Now'} v={m.fmt(r.now.y) + u} d={fmtDay(r.now.date, false)} />
        <F l={`Change in ${rangeName(range)}`} v={r.change === null ? '–' : signed(r.change, m.fmt)} d={r.since ? `since ${fmtDay(r.since, false)}` : 'not enough history yet'} />
        <F l="Trend" v={r.trend ?? '–'} />
        <F l="Average" v={m.fmt(r.mean) + u} />
        <F l="Highest" v={m.fmt(r.high.y) + u} d={fmtDay(r.high.date, false)} />
        <F l="Lowest" v={m.fmt(r.low.y) + u} d={fmtDay(r.low.date, false)} />
      </div>
      <p class="hint">{m.hint}</p>
      {pins && setPins && <button class="secondary" onClick={() => setPins(on ? pins.filter((k) => k !== m.key) : [...pins, m.key])}>{on ? 'Remove from the overview' : 'Show on the overview'}</button>}
    </Sheet>
  );
}

function Spark({ pts, fit, bars, wide }: { pts: P[]; fit: Fit | null; bars?: boolean; wide?: boolean }) {
  const W = wide ? 150 : 84, H = wide ? 34 : 32;
  if (pts.length < 2) return <svg class="spark" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" />;
  const ys = pts.map((p) => p.y), lo = bars ? 0 : Math.min(...ys), hi = Math.max(...ys);
  const t0 = Date.parse(pts[0].date), t1 = Date.parse(pts[pts.length - 1].date);
  const sx = (d: string) => 3 + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (W - 6);
  const sy = (v: number) => 3 + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (H - 6);
  const last = pts[pts.length - 1], bw = Math.max(2, Math.min(8, (W - 6) / pts.length - 2));
  return (
    <svg class={'spark' + (wide ? ' wide' : '')} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {bars
        ? pts.map((p) => <rect x={sx(p.date) - bw / 2} width={bw} y={sy(p.y)} height={Math.max(0.5, H - 3 - sy(p.y))} rx="1" class="spark-bar" />)
        : <path class="spark-line" d={'M' + pts.map((p) => `${sx(p.date).toFixed(1)},${sy(p.y).toFixed(1)}`).join('L')} />}
      {fit && <line class="spark-trend" x1={sx(pts[0].date)} x2={sx(last.date)} y1={sy(fit.at(pts[0].date))} y2={sy(fit.at(last.date))} />}
      {!bars && <circle class="spark-dot" cx={sx(last.date)} cy={sy(last.y)} r="2.5" />}
    </svg>
  );
}

const TEXT = {
  together: 'They rise and fall together.', opposite: 'When one goes up, the other goes down.',
  none: 'No clear link in these weeks.', few: 'Needs 6 full weeks with both numbers.',
};
/** Two numbers week by week on one chart, each on its own scale. */
export function Compare({ ms }: { ms: Metric[] }) {
  const key = (k: string, d: string) => (ms.some((m) => m.key === k) ? k : ms.find((m) => m.key !== d)?.key ?? '');
  const [a, setA] = useState('sleep');
  const [b, setB] = useState('strength');
  const ma = ms.find((m) => m.key === key(a, b)), mb = ms.find((m) => m.key === key(b, a));
  const today = localDate();
  const c = useMemo(() => (ma && mb ? compare(ma.pts, mb.pts, today) : null), [ma, mb]);
  if (!ma || !mb || !c) return null;
  const Pick = ({ v, on, cls, label }: { v: string; on: (k: string) => void; cls: string; label: string }) => (
    <label class={'cmp-pick ' + cls}><i aria-hidden="true" />
      <select aria-label={label} value={v} onChange={(e) => on((e.target as HTMLSelectElement).value)}>
        {TOPICS.map((t) => <optgroup label={t}>{ms.filter((m) => m.topic === t).map((m) => <option value={m.key} selected={m.key === v}>{m.label}</option>)}</optgroup>)}
      </select></label>
  );
  const W = 340, H = 150, n = c.rows.length;
  const rows = c.rows;
  const line = (get: (r: typeof rows[number]) => number) => {
    const ys = rows.map(get), lo = Math.min(...ys), hi = Math.max(...ys);
    return { lo, hi, pts: ys.map((y, i) => [8 + (i / Math.max(1, n - 1)) * (W - 16), 10 + (1 - (y - lo) / Math.max(1e-9, hi - lo)) * (H - 34)] as const) };
  };
  const la = line((r) => r.a), lb = line((r) => r.b);
  const P = ({ l, cls }: { l: typeof la; cls: string }) => <g class={cls}><path d={'M' + l.pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join('L')} />{l.pts.map(([x, y]) => <circle cx={x} cy={y} r="2.5" />)}</g>;
  return (
    <section class="card cmp-card">
      <h2 class="card-title">Compare two numbers <Info>Weekly averages of the last 6 months, each line on its own scale. The link number (Pearson's r) goes from −1 to +1. It shows two things moving together, not that one causes the other, and with few weeks it can be chance.</Info></h2>
      <Pick v={ma.key} on={setA} cls="a" label="First number" />
      <Pick v={mb.key} on={setB} cls="b" label="Second number" />
      {n >= 2 && (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${ma.label} and ${mb.label} per week`}>
          <P l={la} cls="cmp-a" /><P l={lb} cls="cmp-b" />
          <text class="axis" x="8" y={H - 4}>{fmtDay(c.rows[0].week, false)}</text>
          <text class="axis" x={W - 8} y={H - 4} text-anchor="end">{fmtDay(c.rows[n - 1].week, false)}</text>
        </svg>
      )}
      <p class="small"><strong>{TEXT[c.text]}</strong>{c.r !== null && <span class="muted"> Link {c.r > 0 ? '+' : ''}{c.r.toFixed(2)} over {n} weeks.</span>}</p>
      {n >= 2 && <p class="muted small">{ma.label}: {ma.fmt(la.lo)} to {ma.fmt(la.hi)} {ma.unit === 'h' ? '' : ma.unit}. {mb.label}: {mb.fmt(lb.lo)} to {mb.fmt(lb.hi)} {mb.unit === 'h' ? '' : mb.unit}.</p>}
    </section>
  );
}

export const savePins = (pins: string[]) => { saveSettings({ stats: { pins } }).catch(() => {}); };
