import { takeQuick } from '../lib/quick';
import { useMemo, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { useBody, type BodyData } from '../data/body';
import { save, softDelete, patch } from '../data/outbox';
import { flagWeighIns, cleanAverage, trend, clean, type FlaggedWeighIn, type Flag } from '../rules/weight';
import { verdictFor, VERDICT_LABEL } from '../rules/recovery';
import { addDays, localDate, uuid, fmtDay } from '../lib/dates';
import { Info, Sheet, Loading } from './ui';
import { ScoreBar, scoreColor } from './ScoreBar';
import type { Settings } from '../config/defaults';
import { Checkins } from './Checkins';
import { Photos } from './Photos';
import { Markers } from './Markers';

const FLAG_LABEL: Record<Flag, string> = { before_start: 'Before start', post_trip: 'After trip', not_fasted: 'Not fasted', repeat: 'Second reading', off_trend: 'Far from trend' };
const kg = (x: number) => x.toFixed(1);
const sign = (x: number) => (x > 0 ? '+' : '') + x.toFixed(2);

export function Body() {
  const s = useSettings();
  const [d, err, update] = useBody();
  if (!s || !d) return <Loading err={err} />;
  return <BodyView d={d} s={s} err={err} update={update} />;
}

function BodyView({ d, s, err, update }: { d: BodyData; s: Settings; err: string; update: (d: BodyData) => void }) {
  const today = localDate();
  const flagged = useMemo(() => flagWeighIns(d.weighIns, d.trips, s.body), [d, s]);
  const avg = cleanAverage(flagged, today, s.body);
  const prev = cleanAverage(flagged, addDays(today, -7), s.body);
  const tr = trend(flagged, today);
  const start = s.body.startDate ? flagged.find((w) => w.date >= s.body.startDate!) : null;
  const [sel, setSel] = useState<FlaggedWeighIn | null>(null);

  function remove(w: FlaggedWeighIn) {
    softDelete('weigh_ins', w.id);
    update({ ...d, weighIns: d.weighIns.filter((x) => x.id !== w.id) });
    setSel(null);
  }
  function toggleFasted(w: FlaggedWeighIn) {
    patch('weigh_ins', w.id, { not_fasted: !w.not_fasted });
    update({ ...d, weighIns: d.weighIns.map((x) => (x.id === w.id ? { ...x, not_fasted: !x.not_fasted } : x)) });
    setSel(null);
  }

  const [all, setAll] = useState(false);
  const list = [...flagged].reverse().slice(0, all ? 90 : 5);
  return (
    <>
      {err && <p class="note">{err}</p>}
      <section class="card">
        <h2 class="card-title">Weight</h2>
        <div class={avg.lowConfidence ? 'big-stat muted' : 'big-stat'}>{avg.avg !== null ? kg(avg.avg) : '–'}<small> kg</small></div>
        <p class="stat-sub">Average of the last 7 days, from {avg.n} clean weigh-in{avg.n === 1 ? '' : 's'}{avg.lowConfidence ? '. Too few to trust yet' : ''}</p>
        <div class="facts">
          <div class="fact"><span>vs a week ago</span><strong>{avg.avg !== null && prev.avg !== null ? `${sign(avg.avg - prev.avg)} kg` : '–'}</strong></div>
          <div class="fact"><span>Trend, 14 days</span><strong>{tr ? `${sign(tr.perWeek)} kg/wk` : '–'}</strong>{tr && <small>likely {sign(tr.low)} to {sign(tr.high)}</small>}</div>
          {start && avg.avg !== null && <div class="fact" style="grid-column:1/3"><span>Since you started on {fmtDay(start.date, false)}</span><strong>{sign(avg.avg - start.weight_kg)} kg</strong> <small>from {kg(start.weight_kg)} kg</small></div>}
        </div>
        <AddWeighIn onAdd={(row) => { save('weigh_ins', row); update({ ...d, weighIns: [...d.weighIns, row] }); }} />
      </section>

      <section class="card">
        <h2 class="card-title">Weigh-ins <Info>Only weigh-ins marked Counts go into the average. Tap one to change it.</Info></h2>
        {list.map((w) => (
          <button class="list-row" onClick={() => setSel(w)}>
            <span><strong>{kg(w.weight_kg)}</strong> <span class="muted">{fmtDay(w.date)}{w.source === 'manual' ? ', typed' : ''}</span></span>
            <span class="badges">{clean(w) ? <span class="badge ok">Counts</span> : w.flags.map((f) => <span class="badge warn">{FLAG_LABEL[f]}</span>)}</span>
          </button>
        ))}
        {!flagged.length && <p class="muted">No weigh-ins yet. Type today's weight above, or let the scale app sync through Health.</p>}
        {flagged.length > 5 && <button class="link center-link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show older weigh-ins'}</button>}
      </section>

      <Checkins s={s} b={d} />
      <Markers s={s} b={d} />
      <Photos s={s} />
      <RecoveryLog d={d} s={s} />
      <Trips d={d} update={update} />

      {sel && (
        <Sheet title={`${kg(sel.weight_kg)} kg, ${fmtDay(sel.date, false)}`} onClose={() => setSel(null)}>
          {sel.expected !== null && <p class="muted">Your other weigh-ins around that day point to about {kg(sel.expected)} kg.</p>}
          {!clean(sel) && <p class="muted">Left out of the average: {sel.flags.map((f) => FLAG_LABEL[f].toLowerCase()).join(', ')}.</p>}
          <button class="secondary" onClick={() => toggleFasted(sel)}>{sel.not_fasted ? 'Mark as fasted' : 'Mark as not fasted'}</button>
          <button class="secondary danger" onClick={() => remove(sel)}>Delete weigh-in</button>
        </Sheet>
      )}
    </>
  );
}

export function AddWeighIn({ onAdd, quick = true }: { onAdd: (row: { id: string; date: string; measured_at: string; weight_kg: number; not_fasted: boolean; source: string }) => void; quick?: boolean }) {
  const [v, setV] = useState('');
  const [nf, setNf] = useState(false);
  const [focus] = useState(() => quick && takeQuick('weight'));
  const n = Number(v.replace(',', '.'));
  const ok = n >= 20 && n <= 400;
  const add = () => {
    onAdd({ id: uuid(), date: localDate(), measured_at: new Date().toISOString(), weight_kg: Math.round(n * 100) / 100, not_fasted: nf, source: 'manual' });
    setV(''); setNf(false);
  };
  return (
    <div class="add-row">
      <input type="text" inputMode="decimal" enterKeyHint="done" placeholder="Weight, kg" autoFocus={focus} aria-label="Today's weight in kg" value={v} onInput={(e) => setV((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && ok) add(); }} />
      <button class={nf ? 'toggle on' : 'toggle'} aria-pressed={nf} onClick={() => setNf(!nf)}>Not fasted</button>
      <button class="primary" disabled={!ok} onClick={add}>Add</button>
    </div>
  );
}

function RecoveryLog({ d, s }: { d: BodyData; s: Settings }) {
  const ctx = { trips: d.trips, partyDates: d.partyDates };
  const [all, setAll] = useState(false);
  const rows = useMemo(() => [...d.recovery].reverse().slice(0, all ? 30 : 7).map((r) => ({ r, v: verdictFor(d.recovery, r.date, ctx, s.recovery) })), [d, s, all]);
  return (
    <section class="card">
      <h2 class="card-title">Sleep and recovery <Info>The line on each bar is your normal morning ({s.recovery.scoreCentre}). Mornings after alcohol or away from home are shown but don't count toward your normal.</Info></h2>
      {rows.map(({ r, v }) => (
        <div class="rec-row" title={VERDICT_LABEL[v.verdict]}>
          <span class="rec-date">{fmtDay(r.date)}<small>{r.alcohol ? 'after alcohol' : r.away ? 'slept away' : !v.eligible ? 'not counted' : ''}</small></span>
          <ScoreBar score={v.score} centre={s.recovery.scoreCentre} compact />
          <span class="rec-score" style={{ color: scoreColor(v.score, s.recovery.scoreCentre) }}>{v.score ?? '–'}</span>
          <span class="rec-detail">
            Sleep {r.sleep_h !== null ? `${Math.floor(r.sleep_h)}h${String(Math.round((r.sleep_h % 1) * 60)).padStart(2, '0')}` : '–'},
            HRV {r.hrv_ms !== null ? Math.round(r.hrv_ms) : '–'}{v.hrvIgnored ? ' (ignored)' : ''},
            resting HR {r.resting_hr !== null ? Math.round(r.resting_hr) : '–'}
          </span>
        </div>
      ))}
      {d.recovery.length > 7 && <button class="link center-link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show older mornings'}</button>}
      {!rows.length && <p class="muted">No mornings yet. They arrive with the Health sync.</p>}
    </section>
  );
}

function Trips({ d, update }: { d: BodyData; update: (d: BodyData) => void }) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState(localDate());
  const [b, setB] = useState(localDate());
  const [place, setPlace] = useState('');
  const month = localDate().slice(0, 7);
  const parties = d.partyDates.filter((x) => x.startsWith(month)).length;
  const yesterday = addDays(localDate(), -1);
  const partied = d.partyDates.includes(yesterday);
  return (
    <section class="card">
      <h2 class="card-title">Trips and party days</h2>
      <p class="muted small">{parties} party day{parties === 1 ? '' : 's'} this month. Weigh-ins right after a trip are left out of the average.</p>
      {[...d.trips].reverse().slice(0, 3).map((t) => (
        <div class="trip"><span>{t.place || 'Trip'}</span><span class="muted">{fmtDay(t.start_date, false)} to {fmtDay(t.end_date, false)}</span></div>
      ))}
      {open ? (
        <div class="form" style="margin-top:0.75rem">
          <div class="row-gap">
            <label>From<input type="date" value={a} onInput={(e) => setA((e.target as HTMLInputElement).value)} /></label>
            <label>To<input type="date" value={b} onInput={(e) => setB((e.target as HTMLInputElement).value)} /></label>
          </div>
          <label>Where (optional)<input type="text" value={place} onInput={(e) => setPlace((e.target as HTMLInputElement).value)} /></label>
          <button class="primary" disabled={!a || !b || b < a} onClick={() => {
            const row = { id: uuid(), start_date: a, end_date: b, place: place || null };
            save('trips', row); update({ ...d, trips: [...d.trips, row] }); setOpen(false); setPlace('');
          }}>Save trip</button>
          <button class="ghost" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      ) : (
        <div class="row-gap">
          <button class="secondary" onClick={() => setOpen(true)}>Add a trip</button>
          <button class="secondary" disabled={partied} onClick={() => {
            if (partied) return;
            save('party_days', { id: uuid(), date: yesterday }); update({ ...d, partyDates: [...d.partyDates, yesterday] });
          }}>{partied ? 'Party logged' : 'Party last night'}</button>
        </div>
      )}
    </section>
  );
}
