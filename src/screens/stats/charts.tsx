// Small SVG charts with a tap/drag readout. One y-axis each; thin marks; recessive grid.
import { useState } from 'preact/hooks';
import { fmtDay } from '../../lib/dates';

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

/** Dots (raw readings) plus an optional line (e.g. an average or e1RM trend). */
type LineProps = { dots: Pt[]; line?: Pt[]; unit: string; height?: number; fmt?: (v: number) => string; label: string };
export function LineChart(p: LineProps) {
  return p.dots.length + (p.line?.length ?? 0) < 2 ? <p class="muted small">Not enough data for a chart yet.</p> : <Line {...p} />;
}
function Line({ dots, line, unit, height = 170, fmt = (v: number) => v.toFixed(1), label }: LineProps) {
  const all = [...dots, ...(line ?? [])];
  const f = frame(all.map((p) => p.date), all.map((p) => p.y), height);
  const dates = [...new Set(all.map((p) => p.date))].sort();
  const { pick, onPointer } = usePick(dates, f.sx);
  const show = pick ?? dates[dates.length - 1];
  const dotAt = dots.find((p) => p.date === show), lineAt = line?.find((p) => p.date === show);
  const path = line && line.length > 1 ? 'M' + line.map((p) => `${f.sx(p.date).toFixed(1)},${f.sy(p.y).toFixed(1)}`).join('L') : null;
  return (
    <figure class="chart">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} onPointerDown={onPointer} onPointerMove={(e) => e.buttons && onPointer(e)}>
        {f.ticks.map((v) => (
          <g>
            <line class="grid" x1={PAD_L} x2={W - PAD_R} y1={f.sy(v)} y2={f.sy(v)} />
            <text class="axis" x={PAD_L - 5} y={f.sy(v) + 3.5} text-anchor="end">{v}</text>
          </g>
        ))}
        <text class="axis" x={PAD_L} y={height - 4}>{fmtDay(dates[0], false)}</text>
        <text class="axis" x={W - PAD_R} y={height - 4} text-anchor="end">{fmtDay(dates[dates.length - 1], false)}</text>
        <line class="cursor" x1={f.sx(show)} x2={f.sx(show)} y1={PAD_T} y2={height - PAD_B} />
        {dots.map((p) => <circle class={p.hollow ? 'dot hollow' : 'dot'} cx={f.sx(p.date)} cy={f.sy(p.y)} r={p.date === show ? 4.5 : 3} />)}
        {path && <path class="line" d={path} />}
        {lineAt && <circle class="line-dot" cx={f.sx(lineAt.date)} cy={f.sy(lineAt.y)} r={4.5} />}
      </svg>
      <figcaption class="readout">
        <strong>{fmtDay(show, false)}</strong>
        {dotAt && <span>{fmt(dotAt.y)} {unit}{dotAt.note ? ` (${dotAt.note})` : ''}</span>}
        {lineAt && <span class="line-key">{line === undefined ? '' : `${fmt(lineAt.y)} ${unit} avg`}</span>}
      </figcaption>
    </figure>
  );
}

/** Daily bars from a baseline, each with its own colour class; optional reference line. */
type BarProps = {
  bars: { date: string; y: number | null; cls: string; note?: string }[]; unit: string; height?: number; ref?: number; refLabel?: string;
  yMax?: number; label: string; fmt?: (v: number) => string;
};
export function BarChart(p: BarProps) {
  return p.bars.filter((b) => b.y !== null).length < 2 ? <p class="muted small">Not enough data for a chart yet.</p> : <Bars {...p} />;
}
function Bars({ bars, unit, height = 130, ref, refLabel, yMax, label, fmt = (v: number) => String(Math.round(v)) }: BarProps) {
  const vals = bars.filter((b) => b.y !== null);
  const f = frame(bars.map((b) => b.date), [...vals.map((b) => b.y!), yMax ?? 0, ref ?? 0], height, 0, yMax);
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
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} onPointerDown={onPointer} onPointerMove={(e) => e.buttons && onPointer(e)}>
        {f.ticks.map((v) => (
          <g>
            <line class="grid" x1={PAD_L} x2={W - PAD_R} y1={f.sy(v)} y2={f.sy(v)} />
            <text class="axis" x={PAD_L - 5} y={f.sy(v) + 3.5} text-anchor="end">{v}</text>
          </g>
        ))}
        {bars.map((b) => b.y !== null && (
          <rect class={'bar ' + b.cls + (b.date === show ? ' on' : '')} x={sx(b.date) - bw / 2} width={bw}
            y={f.sy(b.y)} height={Math.max(1, f.sy(0) - f.sy(b.y))} rx={Math.min(3, bw / 2)} />
        ))}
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
