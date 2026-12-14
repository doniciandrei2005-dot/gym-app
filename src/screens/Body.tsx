import { useMemo, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { useBody, type BodyData } from '../data/body';
import { save, softDelete, patch } from '../data/outbox';
import { flagWeighIns, cleanAverage, trend, clean, type FlaggedWeighIn, type Flag } from '../rules/weight';
import { verdictFor, VERDICT_LABEL } from '../rules/recovery';
import { addDays, localDate, uuid } from '../lib/dates';
import type { Settings } from '../config/defaults';

const FLAG_LABEL: Record<Flag, string> = { before_start: 'before start', post_trip: 'after trip', not_fasted: 'not fasted', off_median: 'off median' };
const kg = (x: number) => x.toFixed(1);
const sign = (x: number) => (x > 0 ? '+' : '') + x.toFixed(2);

export function Body() {
  const s = useSettings();
  const [d, err, update] = useBody();
  if (!s || !d) return <section class="card muted">{err || 'Loading…'}</section>;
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

  return (
    <>
      {err && <p class="muted small-left">{err}</p>}
      <section class="card">
        <h2>Weight</h2>
        <div class="big-stat">
          <span class={avg.lowConfidence ? 'muted' : ''}>{avg.avg !== null ? `${kg(avg.avg)} kg` : '–'}</span>
          <small class="muted">7-day average of {avg.n} clean weigh-in{avg.n === 1 ? '' : 's'}{avg.lowConfidence ? ' · low confidence' : ''}</small>
        </div>
        {avg.avg !== null && prev.avg !== null && <p class="muted">vs a week ago: {sign(avg.avg - prev.avg)} kg</p>}
        {tr && <p class="muted">Trend (14 days): {sign(tr.perWeek)} kg/week, likely between {sign(tr.low)} and {sign(tr.high)}</p>}
        {start && avg.avg !== null && <p class="muted">Since {start.date}: {sign(avg.avg - start.weight_kg)} kg (from {kg(start.weight_kg)})</p>}
        <AddWeighIn onAdd={(row) => { save('weigh_ins', row); update({ ...d, weighIns: [...d.weighIns, row] }); }} />
      </section>

      <section class="card">
        <h2>Weigh-ins</h2>
        {[...flagged].reverse().slice(0, 21).map((w) => (
          <button class="list-row" onClick={() => setSel(w)}>
            <span>{w.date} · <strong>{kg(w.weight_kg)}</strong>{w.source === 'manual' ? ' · typed' : ''}</span>
            <span class="badges">{clean(w) ? <span class="badge ok">clean</span> : w.flags.map((f) => <span class="badge">{FLAG_LABEL[f]}</span>)}</span>
          </button>
        ))}
        {!flagged.length && <p class="muted">No weigh-ins yet.</p>}
      </section>

      <RecoveryLog d={d} s={s} />
      <Trips d={d} update={update} />

      {sel && (
        <div class="sheet-bg" onClick={() => setSel(null)}>
          <div class="sheet" onClick={(e) => e.stopPropagation()}>
            <h2>{sel.date} · {kg(sel.weight_kg)} kg</h2>
            {sel.median !== null && <p class="muted">7-day median {kg(sel.median)} kg</p>}
            <button class="secondary" onClick={() => toggleFasted(sel)}>{sel.not_fasted ? 'Mark as fasted' : 'Mark as not fasted'}</button>
            <button class="secondary danger-text" onClick={() => remove(sel)}>Delete weigh-in</button>
            <button class="link" style="display:block;margin:0.5rem auto 0" onClick={() => setSel(null)}>Close</button>
          </div>
        </div>
      )}
    </>
  );
}

function AddWeighIn({ onAdd }: { onAdd: (row: { id: string; date: string; measured_at: string; weight_kg: number; not_fasted: boolean; source: string }) => void }) {
  const [v, setV] = useState('');
  const [nf, setNf] = useState(false);
  const n = Number(v.replace(',', '.'));
  const ok = n >= 20 && n <= 400;
  return (
    <div class="add-row">
      <input type="text" inputMode="decimal" placeholder="Weight kg" value={v} onInput={(e) => setV((e.target as HTMLInputElement).value)} />
      <label class="check"><input type="checkbox" checked={nf} onChange={(e) => setNf((e.target as HTMLInputElement).checked)} /> not fasted</label>
      <button class="primary" disabled={!ok} onClick={() => {
        onAdd({ id: uuid(), date: localDate(), measured_at: new Date().toISOString(), weight_kg: Math.round(n * 100) / 100, not_fasted: nf, source: 'manual' });
        setV(''); setNf(false);
      }}>Add</button>
    </div>
  );
}

function RecoveryLog({ d, s }: { d: BodyData; s: Settings }) {
  const ctx = { trips: d.trips, partyDates: d.partyDates };
  const rows = useMemo(() => [...d.recovery].reverse().slice(0, 14).map((r) => ({ r, v: verdictFor(d.recovery, r.date, ctx, s.recovery) })), [d, s]);
  return (
    <section class="card">
      <h2>Sleep and recovery</h2>
      <div class="table">
        <div class="tr th"><span>Morning</span><span>Sleep</span><span>HRV</span><span>RHR</span><span>Score</span></div>
        {rows.map(({ r, v }) => (
          <div class="tr" title={VERDICT_LABEL[v.verdict]}>
            <span>{r.date.slice(5)}{r.alcohol ? ' 🍷' : ''}{v.eligible ? '' : ' ·'}</span>
            <span>{r.sleep_h !== null ? r.sleep_h.toFixed(1) : '–'}</span>
            <span>{r.hrv_ms !== null ? Math.round(r.hrv_ms) : '–'}{v.hrvIgnored ? '?' : ''}</span>
            <span>{r.resting_hr !== null ? Math.round(r.resting_hr) : '–'}</span>
            <span class={'v-' + v.verdict}>{v.score ?? '–'}</span>
          </div>
        ))}
      </div>
      {!rows.length && <p class="muted">No mornings yet. They arrive with the Health sync.</p>}
      <p class="muted small">Score: 50 is your normal morning. Colour shows the verdict. “·” marks a morning after alcohol or away, which the flags skip.</p>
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
  return (
    <section class="card">
      <h2>Trips and party days</h2>
      <p class="muted">Party days this month: {parties}</p>
      {[...d.trips].reverse().slice(0, 5).map((t) => <p>{t.start_date} → {t.end_date}{t.place ? ` · ${t.place}` : ''}</p>)}
      {open ? (
        <div class="form">
          <label>From<input type="date" value={a} onInput={(e) => setA((e.target as HTMLInputElement).value)} /></label>
          <label>To<input type="date" value={b} onInput={(e) => setB((e.target as HTMLInputElement).value)} /></label>
          <label>Place<input type="text" value={place} onInput={(e) => setPlace((e.target as HTMLInputElement).value)} /></label>
          <button class="primary" disabled={!a || !b || b < a} onClick={() => {
            const row = { id: uuid(), start_date: a, end_date: b, place: place || null };
            save('trips', row); update({ ...d, trips: [...d.trips, row] }); setOpen(false); setPlace('');
          }}>Save trip</button>
        </div>
      ) : (
        <div class="row-gap">
          <button class="secondary" onClick={() => setOpen(true)}>Add trip</button>
          <button class="secondary" onClick={() => {
            const date = addDays(localDate(), -1);
            if (d.partyDates.includes(date)) return;
            save('party_days', { id: uuid(), date }); update({ ...d, partyDates: [...d.partyDates, date] });
          }}>Party last night</button>
        </div>
      )}
    </section>
  );
}
