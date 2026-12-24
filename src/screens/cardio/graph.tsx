// One ride's heart rate minute by minute, intervals shaded, with the ride before it behind (idea 119).
import { useState } from 'preact/hooks';
import type { Hr, Window } from '../../rules/cardiofit';

export interface RideHr { hr: Hr[]; windows: Window[] }
const W = 340, H = 210, L = 34, R = 8, T = 10, B = 22;

export function RideGraph({ now, prev, prevLabel, line }: { now: RideHr; prev: RideHr | null; prevLabel: string; /** A heart rate worth a line, e.g. 90% of max. */ line: { bpm: number; label: string } | null }) {
  const [pick, setPick] = useState<number | null>(null);
  // Minutes from the first interval, so two rides with a different warm-up lie on top of each other.
  const zero = (r: RideHr) => r.windows[0]?.from ?? [...r.hr].sort((a, b) => a.t - b.t)[0].t;
  const pts = (r: RideHr) => { const z = zero(r); return [...r.hr].sort((a, b) => a.t - b.t).map((x) => ({ m: (x.t - z) / 60000, v: x.v })); };
  const a = pts(now), first = a[0].m, last = a[a.length - 1].m;
  const b = prev ? pts(prev).filter((p) => p.m >= first && p.m <= last) : [];
  const vs = [...a, ...b].map((p) => p.v);
  const lo = Math.floor(Math.min(...vs) / 20) * 20, hi = Math.ceil((Math.max(...vs, line?.bpm ?? 0) + 2) / 20) * 20;
  const x = (m: number) => L + ((m - first) / Math.max(1, last - first)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = (xs: typeof a) => 'M' + xs.map((p) => `${x(p.m).toFixed(1)},${y(p.v).toFixed(1)}`).join('L');
  const near = (xs: typeof a, m: number) => xs.reduce<(typeof a)[number] | null>((q, p) => (Math.abs(p.m - m) <= 1 && (!q || Math.abs(p.m - m) < Math.abs(q.m - m)) ? p : q), null);
  const top = a.reduce((q, p) => (p.v > q.v ? p : q));
  const m = pick ?? top.m, at = near(a, m), was = near(b, m);
  const onPointer = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    setPick(Math.min(last, Math.max(first, first + ((((e.clientX - r.left) / r.width) * W - L) / (W - L - R)) * (last - first))));
  };
  return (
    <figure class="chart ride-graph">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Heart rate during the ride" onPointerDown={onPointer} onPointerMove={(e) => e.buttons && onPointer(e)}>
        {now.windows.map((w, i) => { const f = (w.from - zero(now)) / 60000, t = (w.to - zero(now)) / 60000; return <g><rect class="iv" x={x(f)} width={Math.max(1, x(t) - x(f))} y={T} height={H - T - B} /><text class="axis" x={(x(f) + x(t)) / 2} y={T + 11} text-anchor="middle">{i + 1}</text></g>; })}
        {[...Array((hi - lo) / 20 + 1).keys()].map((i) => lo + i * 20).map((v) => <g><line class="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text class="axis" x={L - 5} y={y(v) + 3.5} text-anchor="end">{v}</text></g>)}
        {line && <><line class="ref" x1={L} x2={W - R} y1={y(line.bpm)} y2={y(line.bpm)} /><text class="axis ref-label" x={W - R} y={y(line.bpm) - 4} text-anchor="end">{line.label}</text></>}
        <line class="cursor" x1={x(m)} x2={x(m)} y1={T} y2={H - B} />
        {b.length > 1 && <path class="line was" d={path(b)} />}
        <path class="line" d={path(a)} />
        {at && <circle class="line-dot" cx={x(at.m)} cy={y(at.v)} r={4.5} />}
        <text class="axis" x={L} y={H - 5}>start</text>
        <text class="axis" x={W - R} y={H - 5} text-anchor="end">{Math.round(last - first)} min</text>
      </svg>
      <figcaption class="readout"><strong>{Math.max(0, Math.round(m - first))} min</strong><span>{at ? `${Math.round(at.v)} bpm` : 'no reading'}</span>{b.length > 1 && <span class="muted">{was ? `${Math.round(was.v)} on ${prevLabel}` : ''}</span>}</figcaption>
      {b.length > 1 && <p class="hint">The dashed line is your ride on {prevLabel}, lined up on the first interval.</p>}
    </figure>
  );
}
