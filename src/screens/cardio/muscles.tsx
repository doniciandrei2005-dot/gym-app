// "Cost to your muscles": what cardio takes out of each muscle, what is left of it now, how machines compare, and what
// your own lifts after cardio say about it (rules/cardioload.ts).
import { useMemo, useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { BodyLog, Cardio } from '../../data/bodylog';
import type { TrainingData } from '../../data/training';
import { cardioCost, freshSessions, loadCtx, ownScales } from '../../data/model';
import { cardioEnd, cardioFresh, cardioLeft, cardioSets, COUNT_FROM, hoursTo90, MACHINE, machineOf, STUDY_LOSS, type AfterCardio, type CardioFactor, type LoadCtx } from '../../rules/cardioload';
import { TYPES } from '../../rules/cardiotypes';
import { muscleWeights } from '../../rules/stats';
import { addDays, fmtDay, localDate } from '../../lib/dates';
import { Info } from '../ui';

export interface Cost { ctx: LoadCtx; scales: Record<string, number>; rows: AfterCardio[]; learned: CardioFactor[] }
export function costOf(s: Settings, t: TrainingData | null, cardio: Cardio[]): Cost {
  if (!t) return { ctx: loadCtx(s, cardio), scales: {}, rows: [], learned: [] };
  const c = cardioCost(t, cardio, s);
  const car = cardio.map((x) => cardioFresh(x, c.ctx)).filter((x) => x !== null);
  return { ...c, scales: Object.fromEntries(Object.entries(ownScales(t, s.training.maxRepsForProjection, s.training.sore, car)).map(([m, v]) => [m, v.scale])) };
}

const n1 = (x: number) => x.toFixed(1);
const plus = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`;
/** "today 19:00", "tomorrow 08:00", "Wed 30 Dec 08:00", to the full hour: more would be false precision. */
function when(exact: number): string {
  const at = Math.ceil(exact / 3600000) * 3600000;
  const d = localDate(new Date(at)), time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), today = localDate();
  return `${d === today ? 'today' : d === addDays(today, 1) ? 'tomorrow' : fmtDay(d)} ${time}`;
}

function Bars({ rows, max, unit }: { rows: { label: string; a: number; b?: number; text: string }[]; max: number; unit: string }) {
  return (
    <div class="cost-bars" role="img" aria-label={rows.map((r) => `${r.label} ${r.text} ${unit}`).join(', ')}>
      {rows.map((r) => (
        <div class="cost-row"><span>{r.label}</span>
          <span class="cost-track"><i class="cost-a" style={`width:${(r.a / max) * 100}%`} />{r.b ? <i class="cost-b" style={`width:${(r.b / max) * 100}%`} /> : null}</span>
          <strong>{r.text}</strong></div>
      ))}
    </div>
  );
}

/** In a session's details: sets per muscle, and when each is back. */
export function SessionCost({ c, s, cost }: { c: Cardio; s: Settings; cost: Cost }) {
  if (c.kind === 'check') return null;
  const sets = cardioSets(c, cost.ctx), end = cardioEnd(c), clock = MACHINE[machineOf(c)].clock;
  if (!sets.length) return <p class="note">Too light to tire a muscle, so it doesn't count in muscle recovery.</p>;
  const back = (m: string, n: number) => end + hoursTo90(m, n, clock, cost.scales[m] ?? 1) * 3600000;
  return (
    <>
      <h3 class="sub-title">Cost to your muscles <Info>In lifting sets, from minutes, heart rate and the muscles this machine uses{cost.learned.length ? ', adjusted to how strong you were after cardio' : ''}. "Back" is when a muscle is 90% recovered from this session alone.</Info></h3>
      <table class="tape-table cost-table"><thead><tr><th /><th>sets</th><th>back</th></tr></thead>
        <tbody>{sets.map(([m, n]) => <tr><td>{s.muscles[m] ?? m}</td><td>{n1(n)}</td><td>{when(back(m, n))}</td></tr>)}</tbody></table>
    </>
  );
}

/** Strength against the tiredness cardio had left. */
function Scatter({ rows, loss, base, label }: { rows: AfterCardio[]; loss: number; base: number; label: string }) {
  const [pick, setPick] = useState<number | null>(null);
  const W = 340, H = 180, L = 34, R = 8, T = 10, B = 32;
  const xm = Math.max(30, Math.ceil(Math.max(...rows.map((r) => r.left * 100)) / 10) * 10), ym = Math.max(5, Math.ceil(Math.max(...rows.map((r) => Math.abs(r.strength))) / 5) * 5);
  const sx = (v: number) => L + (v / xm) * (W - L - R), sy = (v: number) => T + ((ym - v) / (2 * ym)) * (H - T - B);
  const show = rows[pick ?? rows.length - 1];
  const tap = (e: PointerEvent) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
    let best = 0, d = Infinity;
    rows.forEach((p, i) => { const q = Math.hypot(sx(p.left * 100) - x, sy(p.strength) - y); if (q < d) { d = q; best = i; } });
    setPick(best);
  };
  // The line stops at the edge of the chart.
  const xEnd = Math.min(xm, loss > 0 ? ((base + ym) / loss) * 100 : xm);
  return (
    <figure class="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} onPointerDown={tap} onPointerMove={(e) => e.buttons && tap(e)}>
        {[ym, 0, -ym].map((v) => <g><line class="grid" x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} /><text class="axis" x={L - 5} y={sy(v) + 3.5} text-anchor="end">{v > 0 ? '+' : ''}{v}%</text></g>)}
        {[0, xm / 2, xm].map((v, i) => <text class="axis" x={sx(v)} y={H - B + 14} text-anchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}>{v}%</text>)}
        <text class="axis" x={(L + W - R) / 2} y={H - 3} text-anchor="middle">tiredness left from cardio</text>
        <line class="trend" x1={sx(0)} x2={sx(xEnd)} y1={sy(base)} y2={sy(base - (loss * xEnd) / 100)} />
        {rows.map((r) => <circle class={r.left >= COUNT_FROM ? 'dot' : 'dot hollow'} cx={sx(r.left * 100)} cy={sy(r.strength)} r={r === show ? 4.5 : 3} />)}
      </svg>
      <figcaption class="readout"><strong>{fmtDay(show.date, false)}</strong><span>{plus(show.strength)}% strength</span><span>{Math.round(show.left * 100)}% tired from cardio</span></figcaption>
    </figure>
  );
}

const VIEWS = [['weeks', 'Last 4 weeks'], ['machines', 'Machines'], ['you', 'Learned']] as const;
type View = typeof VIEWS[number][0];
const LEGS = ['quads', 'glutes', 'hamstrings', 'calves'];
const PRESETS = [['4x4', '4x4', 40], ['eight', '4x8', 50], ['ten', '10x1', 30], ['easy', 'Easy 45 min', 45]] as const;

export function MuscleCostCard({ s, t, log, cost }: { s: Settings; t: TrainingData | null; log: BodyLog; cost: Cost }) {
  const [view, setView] = useState<View>('weeks');
  const [preset, setPreset] = useState(0);
  const [pick, setPick] = useState<string | null>(null);
  const name = (m: string) => s.muscles[m] ?? m, today = localDate();
  const now = useMemo(() => {
    const car = freshSessions({ ...(t ?? { sets: [], exercises: [] }), sessions: [], sets: [], exercises: [] } as unknown as TrainingData, log.cardio, undefined, cost.ctx), at = Date.now();
    return Object.keys(s.muscles).map((m) => ({ m, left: cardioLeft(car, m, at, cost.scales[m] ?? 1) })).filter((x) => x.left >= 0.05).sort((a, b) => b.left - a.left);
  }, [log.cardio, cost]);
  const weeks = useMemo(() => {
    const from = addDays(today, -27), car = new Map<string, number>(), lift = new Map<string, number>();
    for (const c of log.cardio) if (c.date >= from && c.date <= today) for (const [m, n] of cardioSets(c, cost.ctx)) car.set(m, (car.get(m) ?? 0) + n);
    if (t) {
      const ids = new Set(t.sessions.filter((x) => x.date >= from && x.date <= today).map((x) => x.id)), ex = new Map(t.exercises.map((e) => [e.id, e]));
      for (const z of t.sets) if (ids.has(z.session_id)) for (const [m, w] of muscleWeights(ex.get(z.exercise_id))) lift.set(m, (lift.get(m) ?? 0) + w);
    }
    return [...car].map(([m, n]) => ({ m, car: n / 4, lift: (lift.get(m) ?? 0) / 4 })).sort((a, b) => b.car - a.car);
  }, [log.cardio, t, cost, today]);
  if (!log.cardio.length) return null;

  const [kind, , minutes] = PRESETS[preset];
  // Compared at the same effort: no heart rate, so each machine gets the same points.
  const example = (modality: string) => ({ kind, minutes, modality, details: modality === 'walk' ? { incline: 10 } : null });
  const equal = (modality: string) => { const c = example(modality), x = kind === 'easy' ? { ...c, hr_avg: Math.round(cost.ctx.rest + 0.45 * ((cost.ctx.max ?? 190) - cost.ctx.rest)) } : c; return new Map(cardioSets(x, cost.ctx)); };
  const machines = TYPES.filter((x) => kind === 'easy' || x.formats.length).map((x) => { const m = equal(x.key), legs = LEGS.map((k) => m.get(k) ?? 0), other = [...m].filter(([k]) => !LEGS.includes(k)); return { x, legs, back: Math.max(0, ...LEGS.map((k) => hoursTo90(k, m.get(k) ?? 0, MACHINE[x.key].clock, cost.scales[k] ?? 1))), other }; }).sort((a, b) => a.back - b.back);

  const muscles = [...new Set(cost.rows.filter((r) => r.left >= 0.03).map((r) => r.muscle))];
  const sel = pick && muscles.includes(pick) ? pick : cost.learned[0]?.muscle ?? muscles[0] ?? null;
  const l = cost.learned.find((x) => x.muscle === sel), rows = cost.rows.filter((r) => r.muscle === sel);
  const none = rows.filter((r) => r.left < 0.03), base = none.length ? none.reduce((a, r) => a + r.strength, 0) / none.length : 0;
  return (
    <section class="card" id="cardio-muscles">
      <h2 class="card-title">Cost to your muscles <Info>Every session is turned into lifting sets per muscle: minutes × heart rate (hard minutes count far more) × the muscles the machine uses. Those sets go into Muscle recovery on Train. Running clears slower than the bike because of the landings.</Info></h2>
      {now.length > 0 ? <><p class="cost-lead">Still tired from cardio now</p><Bars unit="tired" max={100} rows={now.map((x) => ({ label: name(x.m), a: x.left * 100, text: `${Math.round(x.left * 100)}%` }))} /></>
        : <p class="note">Nothing left in your muscles from cardio right now.</p>}
      <div class="segmented small-seg">{VIEWS.map(([k, v]) => <button class={view === k ? 'seg on' : 'seg'} aria-pressed={view === k} onClick={() => setView(k)}>{v}</button>)}</div>

      {view === 'weeks' && (weeks.length ? <>
        <p class="hint cost-key"><i class="cost-a" /> cardio <i class="cost-b" /> lifting, sets a week</p>
        <Bars unit="sets a week" max={Math.max(...weeks.map((w) => w.car + w.lift))} rows={weeks.map((w) => ({ label: name(w.m), a: w.car, b: w.lift, text: `${n1(w.car)} + ${n1(w.lift)}` }))} />
      </> : <p class="note">No cardio in the last 4 weeks that was hard or long enough to tire a muscle.</p>)}

      {view === 'machines' && <>
        <div class="chips">{PRESETS.map(([, v], i) => <button class={i === preset ? 'chip on' : 'chip'} aria-pressed={i === preset} onClick={() => setPreset(i)}>{v}</button>)}</div>
        <table class="tape-table cost-table"><thead><tr><th>Sets</th>{['quads', 'glutes', 'hams', 'calves', 'back in'].map((h) => <th>{h}</th>)}</tr></thead>
          <tbody>{machines.map(({ x, legs, back, other }) => <tr><td>{x.label}{other.length > 0 && <small class="muted block">{other.map(([m, v]) => `${name(m).toLowerCase()} ${n1(v)}`).join(', ')}</small>}</td>{legs.map((v) => <td>{v ? n1(v) : '–'}</td>)}<td><strong>{back ? `${Math.round(back)} h` : '–'}</strong></td></tr>)}</tbody></table>
        <p class="hint">At the same effort, {minutes} minutes. "Back in" is when every leg muscle is 90% recovered. The walk is at 10% incline.</p>
      </>}

      {view === 'you' && (!sel ? <p class="note">Learns from lifting sessions done while a muscle is still a little tired from cardio. None so far.</p> : <>
        {muscles.length > 1 && <div class="chips">{muscles.map((m) => <button class={m === sel ? 'chip on' : 'chip'} aria-pressed={m === sel} onClick={() => setPick(m)}>{name(m)}</button>)}</div>}
        <div class="facts">
          <div class="fact"><span>Cardio costs you</span><strong>{l ? `${l.factor.toFixed(2)}×` : '1.00×'}</strong><small>1× is like in the studies</small></div>
          <div class="fact"><span>Strength after cardio</span><strong>{l && l.diff !== null ? `${plus(l.diff)}%` : '–'}</strong><small>{l?.after ?? 0} against {none.length} without</small></div>
        </div>
        <Bars unit="of the number comes from your own lifts" max={100} rows={[{ label: 'Your own data', a: (l?.own ?? 0) * 100, text: `${Math.round((l?.own ?? 0) * 100)}%` }]} />
        {rows.length > 1 && <Scatter rows={rows} loss={l?.loss ?? STUDY_LOSS} base={base} label={`${name(sel)}: strength against tiredness left from cardio`} />}
        <p class="hint">Each dot is a lifting session. The line is what the app expects: {n1(l?.loss ?? STUDY_LOSS)}% weaker with a fully tired muscle. {l ? 'It moves to your own number with every session after cardio, most with sessions within a day of it.' : `That is from studies: it becomes your own number once you train ${name(sel).toLowerCase()} within about a day of cardio.`}</p>
      </>)}
    </section>
  );
}
