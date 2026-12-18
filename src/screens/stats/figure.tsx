// Anatomy chart, front and back: the chart picture with one tappable outline per muscle and side on top
// (figureData.ts). A selected muscle is coloured by its group's strength change: green stronger, orange about
// the same, red weaker, grey no data; deeper for a bigger change. All muscles with data start selected; tap a muscle to toggle it.
import { useMemo, useState } from 'preact/hooks';
import chart from '../../assets/muscle-chart.webp';
import { CHART, REGIONS, type Region } from './figureData';

/** Progress level of a strength change (fraction, 0.05 = +5%). */
export function level(pct: number | null | undefined): 'none' | 'down' | 'flat' | 'up' {
  if (pct === null || pct === undefined) return 'none';
  if (pct < -0.005) return 'down';
  return pct <= 0.01 ? 'flat' : 'up';
}

/** How much of the level colour to show: more for a bigger change (full colour from about 30%). */
export const depth = (pct: number) => Math.round(40 + Math.min(60, Math.abs(pct) * 200));

const pctText = (v: number | null | undefined) => (v === null || v === undefined ? 'no data yet' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`);
const nice = (r: Region) => r.muscle.replace(/-/g, ' ');

type Lvl = 'none' | 'down' | 'flat' | 'up';
/**
 * change: per muscle group, the value to colour by. By default a strength change (see level/depth);
 * another use passes its own levelOf, depthOf and textOf (e.g. how recovered each muscle is).
 */
export function MuscleFigure({ change, labels, levelOf = level, depthOf = depth, textOf = pctText }: {
  change: Record<string, number | null>; labels: Record<string, string>;
  levelOf?: (v: number | null | undefined) => Lvl; depthOf?: (v: number) => number; textOf?: (v: number | null | undefined) => string;
}) {
  const withData = useMemo(() => REGIONS.filter((r) => change[r.group] !== null && change[r.group] !== undefined).map((r) => r.id), [change]);
  const [picked, setPicked] = useState<Set<string> | null>(null); // null = all muscles with data
  const [last, setLast] = useState<Region | null>(null);
  const sel = picked ?? new Set(withData);
  const toggle = (r: Region) => {
    const next = new Set(sel);
    if (next.has(r.id)) next.delete(r.id); else next.add(r.id);
    setPicked(next);
    setLast(next.has(r.id) ? r : null);
  };
  return (
    <>
      <div class="figure-wrap">
        <svg class="figure" viewBox={`0 0 ${CHART.width} ${CHART.height}`} role="img" aria-label="Muscle chart, front and back. Tap a muscle to select it.">
          <image href={chart} width={CHART.width} height={CHART.height} />
          {REGIONS.map((r) => {
            const on = sel.has(r.id);
            const v = change[r.group];
            const lv = levelOf(v);
            const fill = on && (lv === 'up' || lv === 'down') ? `color-mix(in srgb, var(--lvl-${lv}) ${depthOf(v!)}%, #ffffff)` : undefined;
            return (
              <path id={r.id} data-muscle={r.id} data-group={r.group} d={r.d}
                class={`m${on ? ` on ${lv}` : ''}${last?.id === r.id ? ' last' : ''}`} style={{ fill }}
                onClick={() => toggle(r)}>
                <title>{nice(r)}, {r.side} ({labels[r.group] ?? r.group}): {textOf(change[r.group])}</title>
              </path>
            );
          })}
        </svg>
      </div>
      <div class="figure-tools">
        <button class="small-btn" onClick={() => { setPicked(null); setLast(null); }}>All</button>
        <button class="small-btn" onClick={() => { setPicked(new Set()); setLast(null); }}>None</button>
      </div>
      <p class="figure-readout" aria-live="polite">
        {last ? <><strong>{labels[last.group] ?? last.group}</strong> <span class="muted">({nice(last)}, {last.side})</span> {textOf(change[last.group])}</>
          : <span class="muted">Tap a muscle to select it or clear it.</span>}
      </p>
    </>
  );
}

/**
 * Muscles worked on the chart: primary muscles in red, secondary ones in amber (a little lighter the less they count).
 * Not tappable: it shows what an exercise or a session worked. secondary: [muscle, share 0-1].
 */
export function ExerciseFigure({ primary, secondary, labels }: { primary: string[]; secondary: [string, number][]; labels: Record<string, string> }) {
  const main = new Set(primary);
  const w = new Map(secondary.filter(([m]) => !main.has(m)));
  const pc = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div class="figure-wrap ex-figure">
      <svg class="figure" viewBox={`0 0 ${CHART.width} ${CHART.height}`} role="img"
        aria-label={`Primary: ${primary.map((m) => labels[m] ?? m).join(', ')}. Secondary: ${[...w].map(([m, v]) => `${labels[m] ?? m} ${pc(v)}`).join(', ') || 'none'}`}>
        <image href={chart} width={CHART.width} height={CHART.height} />
        {REGIONS.filter((r) => main.has(r.group) || w.has(r.group)).map((r) => {
          const p = main.has(r.group);
          const v = w.get(r.group) ?? 1;
          return (
            <path d={r.d} class={p ? 'm on work primary' : 'm on work second'} style={p ? undefined : { fillOpacity: 0.75 + 0.2 * Math.min(1, v) }}>
              <title>{labels[r.group] ?? r.group}: {p ? 'primary' : `secondary, ${pc(v)} of a set`}</title>
            </path>
          );
        })}
      </svg>
      <p class="figure-legend"><span class="sw sw-main" /> Primary <span class="sw sw-second" /> Secondary</p>
    </div>
  );
}
