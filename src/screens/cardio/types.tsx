// "By type": every number a kind of cardio has (speed, metres per beat, VO2max, distance, climb...), its records and
// the totals of all types side by side.
import { useMemo, useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { BodyData } from '../../data/body';
import type { BodyLog } from '../../data/bodylog';
import { weightOn } from '../../data/cardioplan';
import { paceText, speedOf, targetText, typeRecords, typeSeries, typeTotals, typeOf, type Metric, type TypeKey } from '../../rules/cardiotypes';
import { fmtDay } from '../../lib/dates';
import { Info } from '../ui';
import { LineChart } from '../stats/charts';

export function TypesCard({ log, b, fb, max, rest, sex, today }: { log: BodyLog; b: BodyData | null; fb: Settings['cardio']['fourByFour']; max: number | null; rest: number; sex: 'male' | 'female'; today: string }) {
  const [pick, setPick] = useState<TypeKey | null>(null);
  const [metric, setMetric] = useState<Metric | null>(null);
  const totals = useMemo(() => typeTotals(log.cardio, '0000'), [log.cardio]);
  const year = useMemo(() => typeTotals(log.cardio, today.slice(0, 5) + '01-01'), [log.cardio, today]);
  const key = pick ?? totals[0]?.type.key ?? null;
  const series = useMemo(() => (key ? typeSeries(log.cardio, key, { rest, max, sex, kgOn: (d) => weightOn(b, d), fb }) : []), [log.cardio, key, rest, max, sex, b]);
  const recs = useMemo(() => typeRecords(log.cardio), [log.cardio]);
  if (!key || !series.length) return null;
  const type = typeOf(key), s = series.find((x) => x.key === metric) ?? series[0];
  const last = s.pts[s.pts.length - 1], best = s.pts.reduce((m, p) => (p.y > m.y ? p : m)), low = s.key === 'hr';
  // Speed is drawn in km/h; the pace people know stands under it.
  const paceOf = (d: string) => { const c = log.cardio.find((x) => x.date === d && typeOf(x.modality).key === key && speedOf(x) !== null); return c && s.key === 'speed' ? paceText(key, speedOf(c)!) : s.key === 'hard' && type.target?.split ? targetText(type, s.pts.find((p) => p.date === d)!.y) : ''; };
  const avg = s.pts.reduce((n, p) => n + p.y, 0) / s.pts.length;
  const climbs = year.some((x) => x.climb > 0);
  return (
    <section class="card fit">
      <h2 class="card-title">By type <Info>{s.help}</Info></h2>
      <div class="chips">{totals.map((t) => <button class={t.type.key === key ? 'chip on' : 'chip'} aria-pressed={t.type.key === key} onClick={() => setPick(t.type.key)}>{t.type.plural} <span class="chip-pct">{t.sessions}</span></button>)}</div>
      <div class="segmented small-seg seg-3">{series.map((x) => <button class={x.key === s.key ? 'seg on' : 'seg'} aria-pressed={x.key === s.key} onClick={() => setMetric(x.key)}>{x.label}</button>)}</div>
      <div class="facts">
        <div class="fact"><span>Last</span><strong>{s.fmt(last.y)}</strong><small>{[s.unit, paceOf(last.date), fmtDay(last.date, false)].filter(Boolean).join(', ')}</small></div>
        {low ? <div class="fact"><span>Average</span><strong>{s.fmt(avg)}</strong><small>{s.pts.length} sessions</small></div>
          : <div class="fact"><span>Best</span><strong>{s.fmt(best.y)}</strong><small>{[paceOf(best.date), fmtDay(best.date, false)].filter(Boolean).join(', ')}</small></div>}
      </div>
      {s.pts.length > 1 ? <LineChart label={`${type.title}: ${s.label.toLowerCase()}`} unit={s.unit} height={190} fmt={s.fmt} dots={s.pts} trend={s.pts.length >= 4} summary={false} /> : <p class="note">One more session makes a chart.</p>}
      <p class="hint">{s.help}</p>
      {recs.length > 0 && <><h3 class="sub-title">Best by type</h3><div class="facts">{recs.map((r) => <div class="fact"><span>{r.label}</span><strong>{r.value}</strong><small>{fmtDay(r.date, false)}</small></div>)}</div></>}
      {year.length > 0 && (
        <>
          <h3 class="sub-title">This year</h3>
          <table class="tape-table totals"><thead><tr><th /><th>no.</th><th>hours</th><th>km</th>{climbs && <th>climb, m</th>}<th>kcal/h</th></tr></thead>
            <tbody>{year.map((x) => <tr><td>{x.type.plural}</td><td>{x.sessions}</td><td>{x.hours}</td><td>{x.km || '–'}</td>{climbs && <td>{x.climb ? x.climb.toLocaleString('en-GB') : '–'}</td>}<td>{x.kcalH ?? '–'}</td></tr>)}</tbody></table>
        </>
      )}
    </section>
  );
}
