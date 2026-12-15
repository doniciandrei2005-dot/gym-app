// Body > Check-ins: the tape every 14 days (waist read 3 times, median used), US Navy body fat, lean mass,
// change vs the previous check-in and vs day 1, and marking a missed check-in as skipped.
import { useMemo, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import type { BodyData } from '../data/body';
import { useBodyLog, siteValues, type BodyLog, type Checkin, type Measurement } from '../data/bodylog';
import { save, softDelete } from '../data/outbox';
import { saveSettings } from '../lib/settings';
import { localDate, fmtDay, uuid } from '../lib/dates';
import { flagWeighIns, cleanAverage } from '../rules/weight';
import { currentDue, median, navyBodyFat, leanMass } from '../rules/checkin';
import { Sheet, Switch } from './ui';

const num = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() && n > 0 && n < 300 ? n : null; };
const sgn = (x: number, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x).toFixed(d);
const DUE_TEXT = { upcoming: 'Next check-in', soon: 'Check-in soon', today: 'Check-in today', late: 'Check-in late', done: 'Done', skipped: 'Skipped' } as const;

export function Checkins({ s, b }: { s: Settings; b: BodyData }) {
  const [log, err, update] = useBodyLog();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<Checkin | null>(null);
  if (!log) return null;
  if (!log.ready) return <section class="card empty">Check-ins appear once the database update (0008) has been run.</section>;
  const today = localDate();
  const due = currentDue(today, log.checkins, s.body);
  const list = [...log.checkins].filter((c) => !c.skipped).reverse();
  const first = list[list.length - 1];
  const weight = cleanAverage(flagWeighIns(b.weighIns, b.trips, s.body), today, s.body).avg;
  return (
    <section class="card">
      <div class="card-head">
        <h2 class="card-title">Check-ins</h2>
        {due && <span class={due.state === 'late' ? 'badge warn' : due.state === 'upcoming' ? 'badge' : 'badge ok'}>{DUE_TEXT[due.state]} {fmtDay(due.date, false)}</span>}
      </div>
      {err && <p class="note">{err}</p>}
      <div class="row-gap">
        <button class="primary" onClick={() => setOpen(true)}>New check-in</button>
        {due?.state === 'late' && <button class="secondary" onClick={() => {
          const row = { id: uuid(), date: today, skipped: true, tape: 'none', photos_taken: false };
          save('checkins', row);
          update({ ...log, checkins: [...log.checkins, { ...row, fasted: null, height_cm: null, navy_bf: null, weight_kg: null, note: null } as Checkin] });
        }}>Mark skipped</button>}
      </div>
      {list.map((c, i) => {
        const v = siteValues(log.measurements, c.id);
        const prev = list[i + 1];
        const pw = prev ? siteValues(log.measurements, prev.id).get('waist') : undefined;
        const w = v.get('waist');
        const lm = c.weight_kg && c.navy_bf ? leanMass(c.weight_kg, c.navy_bf) : null;
        return (
          <button class="list-row" onClick={() => setSel(c)}>
            <span><strong>{fmtDay(c.date, false)}</strong> <span class="muted small">{c.tape === 'partial' ? 'partial' : ''}</span>
              <small class="muted block">{[w !== undefined ? `waist ${w}${pw !== undefined ? ` (${sgn(w - pw)})` : ''}` : '', lm ? `lean ${lm} kg` : ''].filter(Boolean).join(', ')}</small>
            </span>
            <span class="badges">{c.navy_bf !== null && <span class="badge">{c.navy_bf}%</span>}</span>
          </button>
        );
      })}
      {!list.length && <p class="muted">No check-ins yet.</p>}
      <p class="hint">Every {s.body.checkinEveryDays} days: morning, fasted, after the toilet. Body fat is the US Navy estimate (±3-4%).</p>
      {open && <NewCheckin s={s} log={log} update={update} weight={weight} onClose={() => setOpen(false)} />}
      {sel && <Detail s={s} log={log} c={sel} first={first} onClose={() => setSel(null)} />}
    </section>
  );
}

function NewCheckin({ s, log, update, weight, onClose }: { s: Settings; log: BodyLog; update: (d: BodyLog) => void; weight: number | null; onClose: () => void }) {
  const k = s.body.checkin;
  const [date, setDate] = useState(localDate());
  const [fasted, setFasted] = useState(true);
  const [height, setHeight] = useState(k.heightCm ? String(k.heightCm) : '');
  const [vals, setVals] = useState<Record<string, string>>({});
  const set = (key: string, v: string) => setVals({ ...vals, [key]: v });
  const waist = median([...Array(k.waistReadings).keys()].map((i) => num(vals[`waist#${i + 1}`] ?? '')).filter((x): x is number => x !== null));
  const neck = num(vals.neck ?? '');
  const h = num(height);
  const bf = waist !== null && neck !== null && h ? navyBodyFat(waist, neck, h) : null;
  const filled = k.sites.filter((x) => x.key === 'waist' ? waist !== null : num(vals[x.key] ?? '') !== null).length;
  // One check-in per date (the database allows no second one): an existing one, e.g. from photos taken first, is filled in.
  const existing = log.checkins.find((c) => c.date === date) ?? null;
  const exists = !!existing && !existing.skipped;

  function submit() {
    const id = existing?.id ?? uuid();
    const ms: Measurement[] = [];
    for (const site of k.sites) {
      const reads = site.key === 'waist' ? [...Array(k.waistReadings).keys()].map((i) => [i + 1, num(vals[`waist#${i + 1}`] ?? '')] as const) : [[1, num(vals[site.key] ?? '')] as const];
      for (const [reading, v] of reads) if (v !== null) ms.push({ id: uuid(), checkin_id: id, date, site: site.key, side: site.side ?? null, reading, value_cm: v });
    }
    // Sites measured again replace that check-in's old readings; the others are kept.
    const redone = new Set(ms.map((m) => m.site));
    const replaced = log.measurements.filter((m) => m.checkin_id === id && redone.has(m.site));
    replaced.forEach((m) => softDelete('measurements', m.id));
    const kept = log.measurements.filter((m) => !replaced.includes(m));
    const sitesNow = new Set([...kept.filter((m) => m.checkin_id === id).map((m) => m.site), ...redone]);
    const filledAll = k.sites.filter((x) => sitesNow.has(x.key)).length;
    const tape = filledAll === 0 ? 'none' : filledAll === k.sites.length ? 'full' : 'partial';
    // Body fat from this tape, or from the readings the check-in already had.
    const keptOf = (site: string) => { const xs = kept.filter((m) => m.checkin_id === id && m.site === site).map((m) => m.value_cm); return median(xs); };
    const w2 = waist ?? keptOf('waist'), n2 = neck ?? keptOf('neck');
    const bf2 = bf ?? (w2 !== null && n2 !== null && h ? navyBodyFat(w2, n2, h) : existing?.navy_bf ?? null);
    const row = { id, date, tape, photos_taken: existing?.photos_taken ?? false, skipped: false, fasted, height_cm: h, navy_bf: bf2, weight_kg: weight !== null ? Math.round(weight * 100) / 100 : null, note: existing?.note ?? null };
    save('checkins', row);
    for (const m of ms) save('measurements', { ...m });
    if (h && h !== k.heightCm) saveSettings({ body: { checkin: { heightCm: h } } }).catch(() => {});
    update({ ...log, checkins: [...log.checkins.filter((c) => c.id !== id), row as Checkin], measurements: [...kept, ...ms] });
    onClose();
  }

  return (
    <Sheet title="New check-in" onClose={onClose} closeLabel="Cancel" full>
      <div class="form">
        <div class="row-gap">
          <label>Date<input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></label>
          <label>Height, cm<input type="text" inputMode="decimal" value={height} onInput={(e) => setHeight((e.target as HTMLInputElement).value)} /></label>
        </div>
        <Switch label="Fasted, after the toilet" checked={fasted} onChange={setFasted} />
        {k.sites.map((site) => site.key === 'waist' ? (
          <div class="tape-row">
            <span>Waist <small class="muted">{k.waistReadings} times, the middle one counts</small></span>
            <div class="tape-triple">
              {[...Array(k.waistReadings).keys()].map((i) => (
                <input type="text" inputMode="decimal" placeholder={`${i + 1}`} aria-label={`Waist reading ${i + 1}`} value={vals[`waist#${i + 1}`] ?? ''} onInput={(e) => set(`waist#${i + 1}`, (e.target as HTMLInputElement).value)} />
              ))}
            </div>
          </div>
        ) : (
          <label class="tape-row">
            <span>{site.label}{site.side && <small class="muted"> {site.side}</small>}</span>
            <input type="text" inputMode="decimal" placeholder="cm" value={vals[site.key] ?? ''} onInput={(e) => set(site.key, (e.target as HTMLInputElement).value)} />
          </label>
        ))}
        <div class="facts" style="margin-top:0.5rem">
          <div class="fact"><span>Waist (middle)</span><strong>{waist !== null ? `${waist} cm` : '–'}</strong></div>
          <div class="fact"><span>Body fat, Navy</span><strong>{bf !== null ? `${bf}%` : '–'}</strong><small>needs neck, waist, height</small></div>
          {bf !== null && weight !== null && <div class="fact" style="grid-column:1/3"><span>Lean mass</span><strong>{leanMass(weight, bf)} kg</strong><small>from your 7-day average {weight.toFixed(1)} kg</small></div>}
        </div>
        {exists && <p class="note">There is already a check-in on this date: this fills it in, and sites you measure again replace their old readings.</p>}
        <button class="primary" disabled={!filled} onClick={submit}>Save check-in</button>
        <p class="hint">Leave out any site you didn't measure. Photos come in the next update.</p>
      </div>
    </Sheet>
  );
}

function Detail({ s, log, c, first, onClose }: { s: Settings; log: BodyLog; c: Checkin; first: Checkin | undefined; onClose: () => void }) {
  const v = useMemo(() => siteValues(log.measurements, c.id), [log, c]);
  const earlier = log.checkins.filter((x) => !x.skipped && x.date < c.date).sort((a, b) => b.date.localeCompare(a.date));
  const prevOf = (site: string) => { for (const e of earlier) { const x = siteValues(log.measurements, e.id).get(site); if (x !== undefined) return x; } return undefined; };
  const f = first && first.id !== c.id ? siteValues(log.measurements, first.id) : null;
  const reads = log.measurements.filter((m) => m.checkin_id === c.id && m.site === 'waist').map((m) => m.value_cm);
  const prevBf = earlier.find((e) => e.navy_bf !== null)?.navy_bf ?? null;
  return (
    <Sheet title={`Check-in ${fmtDay(c.date, false)}`} onClose={onClose}>
      <table class="tape-table">
        <thead><tr><th></th><th>cm</th><th>vs last</th><th>vs day 1</th></tr></thead>
        <tbody>
          {s.body.checkin.sites.filter((x) => v.has(x.key)).map((x) => {
            const now = v.get(x.key)!, p = prevOf(x.key), d1 = f?.get(x.key);
            return <tr><td>{x.label}</td><td>{now}</td><td>{p !== undefined ? sgn(now - p) : '–'}</td><td>{d1 !== undefined ? sgn(now - d1) : '–'}</td></tr>;
          })}
          {c.navy_bf !== null && <tr><td>Body fat</td><td>{c.navy_bf}%</td><td>{prevBf !== null ? sgn(c.navy_bf - prevBf) : '–'}</td><td>{first?.navy_bf != null && first.id !== c.id ? sgn(c.navy_bf - first.navy_bf) : '–'}</td></tr>}
          {c.navy_bf !== null && c.weight_kg !== null && <tr><td>Lean mass</td><td>{leanMass(c.weight_kg, c.navy_bf)} kg</td><td></td><td></td></tr>}
        </tbody>
      </table>
      {reads.length > 1 && <p class="note">Waist readings: {reads.join(', ')}.</p>}
      {c.note && <p class="note">{c.note}</p>}
      <p class="hint">Navy body fat is an estimate, ±3-4%. Watch the trend, not one value.</p>
    </Sheet>
  );
}
