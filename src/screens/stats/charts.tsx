// Small SVG charts with a tap/drag readout. One y-axis each; thin marks; recessive grid.
import { useState } from 'preact/hooks';
import { fmtDay, addDays, localDate } from '../../lib/dates';
import { Sheet } from '../ui';
import { linFit, trendText } from '../../rules/trendline';

const W = 340, PAD_L = 34, PAD_R = 8, PAD_T = 10, PAD_B = 20;
const t = (d: string) => Date.parse(d + 'T12:00:00Z');

export interface Pt { date: string; y: number; hollow?: boolean; note?: string }

function tickStep(lo: number, hi: number): number {
  const span = hi - lo || 1;
  return [0.1, 0.2, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000].find((s) => span / s <= 4) ?? 10000;
}
function niceTicks(lo: number, hi: number): number[] {
  const step = tickStep(lo, hi);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

function frame(dates: string[], ys: number[], H: number, yMin?: number, yTop?: number) {
  const x0 = Math.min(...dates.map(t)), x1 = Math.max(...dates.map(t));
  let lo = yMin ?? Math.min(...ys), hi = Math.max(...ys);
  const padY = (hi - lo) * 0.12 || 1;
  if (yMin === undefined) lo -= padY;
  // A scale with a natural top (a 0-100 score) stops there instead of running past it.
  if (yTop !== undefined && hi <= yTop) hi = yTop; else hi += padY;
  // Snap the range to whole axis steps, so there are always labels near both ends (no lone tick).
  const step = tickStep(lo, hi);
  lo = Math.floor(lo / step + 1e-9) * step; hi = Math.ceil(hi / step - 1e-9) * step;
  const sx = (d: string) => PAD_L + ((t(d) - x0) / Math.max(1, x1 - x0)) * (W - PAD_L - PAD_R);
  const sy = (v: number) => PAD_T + (1 - (v - lo) / (hi - lo)) * (H - PAD_T - PAD_B);
  return { sx, sy, ticks: niceTicks(lo, hi), x0, x1 };
}

/** Readout line under the chart; tapping or dragging picks the nearest date. */
function usePick(dates: string[], sx: (d: string) => number) {
  const [pick, setPick] = useState<string | null>(null);
  const onPointer = (e: PointerEvent) => {
    const svg = e.currentTarget as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    let best: string | null = null, dist = Infinity;
    for (const d of dates) { const dd = Math.abs(sx(d) - x); if (dd < dist) { dist = dd; best = d; } }
    setPick(best);
  };
  return { pick, onPointer };
}

const DAY = 86400000;
/** The middle value's size, so 'flat' means under 3% of the usual level. */
const spanOf = (pts: { y: number }[]) => { const v = pts.map((p) => Math.abs(p.y)).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; };
const signed = (v: number, f: (x: number) => string) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${f(Math.abs(v))}`;

/** One line over a line chart: the change from about `days` ago to the latest reading. */
export function lineSummary(pts: { date: string; y: number }[], unit: string, f: (v: number) => string, days = 28): string | null {
  const p = [...pts].sort((a, b) => a.date.localeCompare(b.date));
  if (p.length < 2) return null;
  const last = p[p.length - 1];
  const cut = t(last.date) - days * DAY;
  const base = [...p].reverse().find((x) => t(x.date) <= cut) ?? p[0];
  const span = Math.round((t(last.date) - t(base.date)) / DAY);
  if (span < 3 || base === last) return null;
  const when = span >= 14 ? `${Math.round(span / 7)} weeks` : `${span} days`;
  const u = unit ? ` ${unit}` : '';
  return `${signed(last.y - base.y, f)}${u} in ${when} · now ${f(last.y)}${u}`;
}

/** One line over a bar chart: average of the last n bars, and the change from the n before. */
export function barSummary(bars: { y: number | null }[], unit: string, f: (v: number) => string, n = 7): string | null {
  const vals = bars.map((b) => b.y).filter((y): y is number => y !== null);
  if (vals.length < 3) return null;
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const now = vals.slice(-n), before = vals.slice(-2 * n, -n);
  const u = unit ? ` ${unit}` : '';
  const head = `Average of the last ${now.length}: ${f(avg(now))}${u}`;
  return before.length >= 3 ? `${head} (${signed(avg(now) - avg(before), f)} vs the ${before.length} before)` : head;
}

/** Dots (raw readings) plus an optional line (e.g. an average or e1RM trend). */
type LineProps = { dots: Pt[]; line?: Pt[]; unit: string; height?: number; fmt?: (v: number) => string; label: string; summary?: string | false; tickFmt?: (v: number) => string;
  /** Trend line and its rate per week (on by default); `flat` is the change over the span that still reads as flat. */ trend?: boolean; flat?: number;
  /** What the line is, in the readout. */ lineLabel?: string };
export function LineChart(p: LineProps) {
  if (p.dots.length + (p.line?.length ?? 0) < 2) return <p class="muted small">Not enough data for a chart yet.</p>;
  return <Zoomable label={p.label} render={(from, h) => {
    const f = <T extends { date: string }>(xs: T[]) => (from ? xs.filter((x) => x.date >= from) : xs);
    const q = { ...p, dots: f(p.dots), line: p.line ? f(p.line) : undefined };
    return q.dots.length + (q.line?.length ?? 0) < 2 ? <p class="muted small">Not enough data in this range.</p> : <Line {...q} height={h ?? p.height} />;
  }} />;
}

const RANGES: [string, number | null][] = [['7 days', 7], ['30 days', 30], ['90 days', 90], ['All', null]];
/** A chart with a ⤢ button that opens it full screen, with 7, 30, 90 days or everything. */
function Zoomable({ label, render }: { label: string; render: (from: string | null, height?: number) => preact.ComponentChildren }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<number | null>(null);
  const from = days ? addDays(localDate(), -(days - 1)) : null;
  return (
    <div class="zoomable">
      <button class="zoom-btn" aria-label={`${label}: full screen`} onClick={() => setOpen(true)}>⤢</button>
      {render(null)}
      {open && (
        <Sheet full title={label} onClose={() => setOpen(false)}>
          <div class="segmented small-seg" role="group" aria-label="Range">
            {RANGES.map(([l, n]) => <button class={n === days ? 'seg on' : 'seg'} aria-pressed={n === days} onClick={() => setDays(n)}>{l}</button>)}
          </div>
          {render(from, 300)}
        </Sheet>
      )}
    </div>
  );
}
function Line({ dots, line, unit, height = 170, fmt = (v: number) => v.toFixed(1), label, summary, trend = true, flat, tickFmt, lineLabel = 'avg' }: LineProps) {
  const base = line && line.length > 1 ? line : dots.filter((p) => !p.hollow);
  const fit = trend ? linFit(base) : null;
  const tt = trendText(fit, unit, fmt, flat ?? spanOf(base) * 0.03);
  const sum0 = summary === false ? null : summary ?? lineSummary(base, unit, fmt);
  const sum = [sum0, tt ? (tt === 'no clear trend' ? tt : `trend ${tt}`) : null].filter(Boolean).join(' · ') || null;
  const all = [...dots, ...(line ?? [])];
  const f = frame(all.map((p) => p.date), all.map((p) => p.y), height);
  const dates = [...new Set(all.map((p) => p.date))].sort();
  const { pick, onPointer } = usePick(dates, f.sx);
  const show = pick ?? dates[dates.length - 1];
  const dotAt = dots.find((p) => p.date === show), lineAt = line?.find((p) => p.date === show);
  const path = line && line.length > 1 ? 'M' + line.map((p) => `${f.sx(p.date).toFixed(1)},${f.sy(p.y).toFixed(1)}`).join('L') : null;
  // Without a line of its own, the readings are joined in date order (left-out ones are skipped).
  const joined = !path ? [...dots].filter((p) => !p.hollow).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const joinPath = joined.length > 1 ? 'M' + joined.map((p) => `${f.sx(p.date).toFixed(1)},${f.sy(p.y).toFixed(1)}`).join('L') : null;
  return (
    <figure class="chart">
      {sum && <p class="chart-summary">{sum}</p>}
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} onPointerDown={onPointer} onPointerMove={(e) => e.buttons && onPointer(e)}>
        {f.ticks.map((v) => (
          <g>
            <line class="grid" x1={PAD_L} x2={W - PAD_R} y1={f.sy(v)} y2={f.sy(v)} />
            <text class="axis" x={PAD_L - 5} y={f.sy(v) + 3.5} text-anchor="end">{tickFmt ? tickFmt(v) : v}</text>
          </g>
        ))}
        <text class="axis" x={PAD_L} y={height - 4}>{fmtDay(dates[0], false)}</text>
        <text class="axis" x={W - PAD_R} y={height - 4} text-anchor="end">{fmtDay(dates[dates.length - 1], false)}</text>
        <line class="cursor" x1={f.sx(show)} x2={f.sx(show)} y1={PAD_T} y2={height - PAD_B} />
        {joinPath && <path class="line joined" d={joinPath} />}
        {dots.map((p) => <circle class={p.hollow ? 'dot hollow' : 'dot'} cx={f.sx(p.date)} cy={f.sy(p.y)} r={p.date === show ? 4.5 : 3} />)}
        {path && <path class="line" d={path} />}
        {fit && <line class="trend" x1={f.sx(base[0].date)} x2={f.sx(base[base.length - 1].date)} y1={f.sy(fit.at(base[0].date))} y2={f.sy(fit.at(base[base.length - 1].date))} />}
        {lineAt && <circle class="line-dot" cx={f.sx(lineAt.date)} cy={f.sy(lineAt.y)} r={4.5} />}
      </svg>
      <figcaption class="readout">
        <strong>{fmtDay(show, false)}</strong>
        {dotAt && <span>{fmt(dotAt.y)} {unit}{dotAt.note ? ` (${dotAt.note})` : ''}</span>}
        {lineAt && <span class="line-key">{line === undefined ? '' : `${fmt(lineAt.y)} ${unit} ${lineLabel}`}</span>}
      </figcaption>
    </figure>
  );
}

/** Daily bars from a baseline, each with its own colour class; optional reference line. */
type BarProps = {
  bars: { date: string; y: number | null; cls: string; note?: string }[]; unit: string; height?: number; ref?: number; refLabel?: string; /** Shaded range behind the bars. */ band?: { lo: number; hi: number };
  yMax?: number; label: string; fmt?: (v: number) => string; summary?: string | false; trend?: boolean; flat?: number;
};
export function BarChart(p: BarProps) {
  if (p.bars.filter((b) => b.y !== null).length < 2) return <p class="muted small">Not enough data for a chart yet.</p>;
  return <Zoomable label={p.label} render={(from, h) => {
    const bars = from ? p.bars.filter((b) => b.date >= from) : p.bars;
    return bars.filter((b) => b.y !== null).length < 2 ? <p class="muted small">Not enough data in this range.</p> : <Bars {...p} bars={bars} height={h ?? p.height} />;
  }} />;
}
function Bars({ bars, unit, height = 130, ref, refLabel, band, yMax, label, fmt = (v: number) => String(Math.round(v)), summary, trend = true, flat }: BarProps) {
  const vals = bars.filter((b) => b.y !== null);
  const pts = vals.map((b) => ({ date: b.date, y: b.y! }));
  const fit = trend ? linFit(pts) : null;
  const tt = trendText(fit, unit, fmt, flat ?? spanOf(pts) * 0.03);
  const sum0 = summary === false ? null : summary ?? barSummary(bars, unit, fmt);
  const sum = [sum0, tt ? (tt === 'no clear trend' ? tt : `trend ${tt}`) : null].filter(Boolean).join(' · ') || null;
  const f = frame(bars.map((b) => b.date), [...vals.map((b) => b.y!), yMax ?? 0, ref ?? 0, band?.hi ?? 0], height, 0, yMax);
  const n = bars.length;
  // Each bar gets its own slot: the first and last sit half a slot in from the edges, so none overlap.
  const slot = (W - PAD_L - PAD_R) / n;
  const bw = Math.max(2, slot - 2);
  const dates = bars.map((b) => b.date);
  const sx = (d: string) => PAD_L + slot / 2 + ((t(d) - f.x0) / Math.max(1, f.x1 - f.x0)) * (W - PAD_L - PAD_R - slot);
  const { pick, onPointer } = usePick(dates, sx);
  const show = pick ?? [...vals].pop()!.date;
  const at = bars.find((b) => b.date === show);
  return (
    <figure class="chart">
      {sum && <p class="chart-summary">{sum}</p>}
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} onPointerDown={onPointer} onPointerMove={(e) => e.buttons && onPointer(e)}>
        {f.ticks.map((v) => (
          <g>
            <line class="grid" x1={PAD_L} x2={W - PAD_R} y1={f.sy(v)} y2={f.sy(v)} />
            <text class="axis" x={PAD_L - 5} y={f.sy(v) + 3.5} text-anchor="end">{v}</text>
          </g>
        ))}
        {band && <rect class="band" x={PAD_L} width={W - PAD_L - PAD_R} y={f.sy(band.hi)} height={Math.max(2, f.sy(band.lo) - f.sy(band.hi))} />}
        {bars.map((b) => b.y !== null && (
          <rect class={'bar ' + b.cls + (b.date === show ? ' on' : '')} x={sx(b.date) - bw / 2} width={bw}
            y={f.sy(b.y)} height={Math.max(1, f.sy(0) - f.sy(b.y))} rx={Math.min(3, bw / 2)} />
        ))}
        {fit && pts.length > 1 && <line class="trend" x1={sx(pts[0].date)} x2={sx(pts[pts.length - 1].date)} y1={f.sy(Math.max(0, fit.at(pts[0].date)))} y2={f.sy(Math.max(0, fit.at(pts[pts.length - 1].date)))} />}
        {ref !== undefined && <line class="ref" x1={PAD_L} x2={W - PAD_R} y1={f.sy(ref)} y2={f.sy(ref)} />}
        {ref !== undefined && refLabel && <text class="axis ref-label" x={W - PAD_R} y={f.sy(ref) - 4} text-anchor="end">{refLabel}</text>}
        <text class="axis" x={PAD_L} y={height - 4}>{fmtDay(dates[0], false)}</text>
        <text class="axis" x={W - PAD_R} y={height - 4} text-anchor="end">{fmtDay(dates[n - 1], false)}</text>
      </svg>
      <figcaption class="readout">
        <strong>{fmtDay(show, false)}</strong>
        <span>{at && at.y !== null ? `${fmt(at.y)} ${unit}` : 'no data'}{at?.note ? ` (${at.note})` : ''}</span>
      </figcaption>
    </figure>
  );
}

/** Up to 3 series of the same unit on one chart; each has its own colour and dot shape, and a key that shows the value picked. */
export interface Series { name: string; cls: 'a' | 'b' | 'c'; pts: Pt[] }
export function MultiLine({ label, unit, series, fmt = (v: number) => v.toFixed(1), height = 190 }: { label: string; unit: string; series: Series[]; fmt?: (v: number) => string; height?: number }) {
  if (series.reduce((n, s) => n + s.pts.length, 0) < 2) return <p class="muted small">Not enough data for a chart yet.</p>;
  return <Zoomable label={label} render={(from, h) => {
    const xs = series.map((s) => ({ ...s, pts: from ? s.pts.filter((p) => p.date >= from) : s.pts }));
    return xs.reduce((n, s) => n + s.pts.length, 0) < 2 ? <p class="muted small">Not enough data in this range.</p> : <Multi label={label} unit={unit} series={xs} fmt={fmt} height={h ?? height} />;
  }} />;
}
function Multi({ label, unit, series, fmt, height }: { label: string; unit: string; series: Series[]; fmt: (v: number) => string; height: number }) {
  const all = series.flatMap((s) => s.pts);
  const f = frame(all.map((p) => p.date), all.map((p) => p.y), height);
  const dates = [...new Set(all.map((p) => p.date))].sort();
  const { pick, onPointer } = usePick(dates, f.sx);
  const show = pick && dates.includes(pick) ? pick : dates[dates.length - 1];
  const dot = (s: Series, p: Pt) => {
    const x = f.sx(p.date), y = f.sy(p.y), r = p.date === show ? 5 : 3.5;
    const c = p.hollow ? 'mdot hollow' : 'mdot';
    return s.cls === 'a' ? <circle class={c} cx={x} cy={y} r={r} /> : s.cls === 'b' ? <rect class={c} x={x - r} y={y - r} width={2 * r} height={2 * r} rx={1} />
      : <path class={c} d={`M${x},${y - r * 1.3}L${x + r * 1.3},${y}L${x},${y + r * 1.3}L${x - r * 1.3},${y}Z`} />;
  };
  /** The value on the picked day, else the latest one before it. */
  const at = (s: Series) => [...s.pts].filter((p) => p.date <= show).sort((a, b) => a.date.localeCompare(b.date)).pop();
  return (
    <figure class="chart multi">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} onPointerDown={onPointer} onPointerMove={(e) => e.buttons && onPointer(e)}>
        {f.ticks.map((v) => <g><line class="grid" x1={PAD_L} x2={W - PAD_R} y1={f.sy(v)} y2={f.sy(v)} /><text class="axis" x={PAD_L - 5} y={f.sy(v) + 3.5} text-anchor="end">{v}</text></g>)}
        <text class="axis" x={PAD_L} y={height - 4}>{fmtDay(dates[0], false)}</text>
        <text class="axis" x={W - PAD_R} y={height - 4} text-anchor="end">{fmtDay(dates[dates.length - 1], false)}</text>
        <line class="cursor" x1={f.sx(show)} x2={f.sx(show)} y1={PAD_T} y2={height - PAD_B} />
        {series.map((s) => (
          <g class={'ms-' + s.cls}>
            {s.pts.length > 1 && <path class="mline" d={'M' + s.pts.map((p) => `${f.sx(p.date).toFixed(1)},${f.sy(p.y).toFixed(1)}`).join('L')} />}
            {s.pts.map((p) => dot(s, p))}
          </g>
        ))}
      </svg>
      <figcaption class="mkey">
        {series.filter((s) => s.pts.length).map((s) => { const p = at(s); return <span class={'ms-' + s.cls}><i /><span>{s.name}</span><strong>{p ? `${fmt(p.y)} ${unit}` : '–'}</strong>{p && <small class="muted">{fmtDay(p.date, false)}</small>}</span>; })}
      </figcaption>
    </figure>
  );
}
