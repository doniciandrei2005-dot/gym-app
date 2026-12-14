import { useMemo, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { useBody, dayId, type BodyData, type RecoveryRow } from '../data/body';
import { cached as cachedTraining } from '../data/training';
import { suggestedDay } from '../data/plan';
import { save } from '../data/outbox';
import { verdictFor, VERDICT_LABEL } from '../rules/recovery';
import { flagWeighIns, cleanAverage } from '../rules/weight';
import { minutesPerSet } from '../rules/estimate';
import { localDate } from '../lib/dates';
import { go } from '../lib/route';
import type { Settings } from '../config/defaults';

const DAY_LABEL: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };

export function Today() {
  const s = useSettings();
  const [d, err, update, reload] = useBody();
  if (!s || !d) return <section class="card muted">{err || 'Loading…'}</section>;
  return <TodayView d={d} s={s} err={err} update={update} reload={reload} />;
}

function TodayView({ d, s, err, update, reload }: { d: BodyData; s: Settings; err: string; update: (d: BodyData) => void; reload: () => void }) {
  const today = localDate();
  const ctx = { trips: d.trips, partyDates: d.partyDates };
  const v = useMemo(() => verdictFor(d.recovery, today, ctx, s.recovery), [d, s]);
  const row = d.recovery.find((r) => r.date === today) ?? null;
  const flagged = useMemo(() => flagWeighIns(d.weighIns, d.trips, s.body), [d, s]);
  const avg = cleanAverage(flagged, today, s.body);
  const weighedToday = d.weighIns.some((w) => w.date === today);
  const t = cachedTraining();
  const next = t ? suggestedDay(t, s) : null;
  const plannedSets = t && next ? t.slots.filter((x) => x.day_type === next.dayType && !x.backup_for).reduce((n, x) => n + x.sets, 0) : 0;
  const pace = t ? minutesPerSet(t.sessions, t.sets) : null;
  const month = today.slice(0, 7);
  const parties = d.partyDates.filter((x) => x.startsWith(month)).length;
  const allowed = s.lifestyle.partyDaysPerMonth;

  return (
    <>
      {err && <p class="muted small-left">{err}</p>}
      <section class={'card verdict v-' + v.verdict}>
        <div class="row-between">
          <h2 style="margin:0">{VERDICT_LABEL[v.verdict]}</h2>
          {v.score !== null && <span class="score">{v.score}</span>}
        </div>
        {v.reasons.map((r) => <p class="muted">{r}</p>)}
        {row && (
          <p class="small">
            {row.sleep_h !== null && <>Sleep {Math.floor(row.sleep_h)}h{String(Math.round((row.sleep_h % 1) * 60)).padStart(2, '0')} · </>}
            {row.hrv_ms !== null && <>HRV {Math.round(row.hrv_ms)} ms · </>}
            {row.resting_hr !== null && <>RHR {Math.round(row.resting_hr)}</>}
            {row.soreness !== null && <> · soreness {row.soreness}/10</>}
          </p>
        )}
        {v.hrv7 !== null && <p class="muted small">7-day HRV average {Math.round(v.hrv7)} ms (context only, it lags)</p>}
        {v.verdict === 'unknown' && (
          <button class="secondary" onClick={() => { location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(s.health.shortcutName); setTimeout(reload, 15000); }}>Sync Health now</button>
        )}
      </section>

      <CheckIn d={d} row={row} update={update} />

      {next && (
        <section class="card">
          <div class="row-between">
            <span>Next: <strong>{DAY_LABEL[next.dayType] ?? next.dayType}</strong>{pace !== null && plannedSets ? ` · about ${Math.round(pace * plannedSets)} min` : ''}</span>
            <button class="link" onClick={() => go('train')}>Open</button>
          </div>
          {next.inARow >= s.training.maxSessionsInARow && <p class="muted">{next.inARow} sessions in a row: rest day recommended.</p>}
          {(v.verdict === 'rest') && <p class="muted">Recovery says rest today, cardio included.</p>}
        </section>
      )}

      <section class="card">
        <div class="row-between">
          <span>Weight: <strong>{avg.avg !== null ? `${avg.avg.toFixed(1)} kg` : '–'}</strong> <small class="muted">7-day avg{avg.lowConfidence ? ', low confidence' : ''}</small></span>
          <button class="link" onClick={() => go('body')}>Body</button>
        </div>
        <p class="muted">{weighedToday ? 'Weighed in today.' : 'No weigh-in yet today.'}</p>
        <p class={parties > allowed ? 'bad' : parties === allowed ? 'warn-text' : 'muted'}>Party days this month: {parties} of {allowed}</p>
      </section>
    </>
  );
}

const ILL = [['none', 'No'], ['cold_above_neck', 'Cold above neck'], ['fever_aches_chest', 'Fever, aches or chest']] as const;

function CheckIn({ d, row, update }: { d: BodyData; row: RecoveryRow | null; update: (d: BodyData) => void }) {
  const [open, setOpen] = useState(false);
  const [alcohol, setAlcohol] = useState(!!row?.alcohol);
  const [away, setAway] = useState(!!row?.away);
  const [ill, setIll] = useState<string>(row?.illness ?? 'none');
  const [sore, setSore] = useState<number>(row?.soreness ?? 0);
  const done = !!row && (row.alcohol !== null || row.illness !== null || row.soreness !== null || row.away !== null);

  async function submit() {
    const date = localDate();
    const id = row?.id ?? (await dayId(d.userId, date));
    const changes = { alcohol, away, illness: ill, soreness: sore };
    save('recovery_days', { id, date, ...changes });
    const base: RecoveryRow = row ?? { id, date, sleep_h: null, hrv_ms: null, resting_hr: null, alcohol: null, away: null, illness: null, soreness: null };
    update({ ...d, recovery: [...d.recovery.filter((r) => r.date !== date), { ...base, ...changes }].sort((a, b) => a.date.localeCompare(b.date)) });
    setOpen(false);
  }

  if (!open) {
    return (
      <section class="card">
        <div class="row-between">
          <span>{done ? 'Morning check-in done' : 'Morning check-in'}</span>
          <button class="link" onClick={() => setOpen(true)}>{done ? 'Edit' : 'Start'}</button>
        </div>
      </section>
    );
  }
  return (
    <section class="card form">
      <h2>Morning check-in</h2>
      <label class="check"><input type="checkbox" checked={alcohol} onChange={(e) => setAlcohol((e.target as HTMLInputElement).checked)} /> Alcohol last night</label>
      <label class="check"><input type="checkbox" checked={away} onChange={(e) => setAway((e.target as HTMLInputElement).checked)} /> Slept away from home</label>
      <label>Sick?
        <select value={ill} onChange={(e) => setIll((e.target as HTMLSelectElement).value)}>
          {ILL.map(([k, l]) => <option value={k}>{l}</option>)}
        </select>
      </label>
      <label>Soreness</label>
      <div class="mini-stepper">
        <button onClick={() => setSore(Math.max(0, sore - 1))}>−</button>
        <strong>{sore} / 10</strong>
        <button onClick={() => setSore(Math.min(10, sore + 1))}>+</button>
      </div>
      <button class="primary" onClick={submit}>Save</button>
      <button class="link" style="display:block;margin:0.5rem auto 0" onClick={() => setOpen(false)}>Cancel</button>
    </section>
  );
}
