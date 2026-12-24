// Logging or editing one cardio session by hand, or saving a ride from the timer. A 4x4 or 30/15 joins the Watch's
// entry of the same ride instead of making a second one.
import { useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { BodyLog, Cardio as CardioRow, Interval } from '../../data/bodylog';
import { save, patch, softDelete } from '../../data/outbox';
import { watchParts, watchTwin } from '../../data/cardioplan';
import { isHardKind, isMaxTest, keepMaxNote, MAX_NOTE, ridePeak, sprintReps } from '../../rules/cardio';
import { SHORT } from '../../rules/cardioplan';
import type { IntervalHr } from '../../rules/cardiofit';
import type { RideResult } from './Ride';
import { localDate, uuid } from '../../lib/dates';
import { Sheet, Switch } from '../ui';

export const KIND: Record<string, string> = { '4x4': '4x4', short: '30/15', sprint: 'Sprints', easy: 'Easy', other: 'Other', check: 'Bike check' };
export const num = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() && n > 0 ? n : null; };
export const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));

export interface FormSpec { kind: string; row?: CardioRow; ride?: RideResult; /** Intervals read from the Watch for this row. */ found?: IntervalHr[] }

export function LogSheet({ s, log, update, spec, watts, onClose }: {
  s: Settings; log: BodyLog; update: (d: BodyLog) => void; spec: FormSpec; watts: { '4x4': number | null; short: number | null }; onClose: () => void;
}) {
  const { row, ride, found } = spec;
  const fb = s.cardio.fourByFour;
  const [kind, setKind] = useState(spec.kind);
  const hardKind = isHardKind(kind), isMax = ride?.kind === 'max';
  const [date, setDate] = useState(row?.date ?? (ride ? localDate(new Date(ride.from)) : localDate()));
  const [hard, setHard] = useState(str(row?.hard_watts ?? ride?.watts ?? (kind === 'short' ? watts.short : watts['4x4'])));
  const [easy, setEasy] = useState(str(row?.easy_watts));
  const defMin = kind === 'short' ? Math.round(fb.warmupMin + fb.cooldownMin + (SHORT.sets * (SHORT.reps * 45 - 15)) / 60 + 2 * SHORT.restMin)
    : fb.warmupMin + fb.intervals * fb.hardMin + (fb.intervals - 1) * fb.easyMin + fb.cooldownMin;
  const [minutes, setMinutes] = useState(str(row?.minutes ?? (ride ? Math.round((ride.to - ride.from) / 60000) : null)));
  const [avg, setAvg] = useState(str(row?.hr_avg));
  const [note, setNote] = useState(row?.note ?? (isMax ? MAX_NOTE : ''));
  const [checkHr, setCheckHr] = useState('');
  const count = kind === 'short' ? SHORT.sets : fb.intervals;
  const [ivs, setIvs] = useState(() => {
    if (row && isHardKind(row.kind) && row.intervals.length) return row.intervals.map((i) => ({ ...i, done: true, hr: str(i.peak_hr) }));
    return [...Array(count).keys()].map((k) => {
      const w = ride?.intervals.find((x) => x.n === k + 1), f = found?.[k];
      return { n: k + 1, watts: null as number | null, peak_hr: null as number | null, arm_help: w?.arm_help ?? false, from: w?.from ?? f?.from, to: w?.to ?? f?.to, drop: f?.drop as number | null | undefined, done: !ride || !!w, hr: str(f?.peak) };
    });
  });
  const [reps, setReps] = useState(row?.kind === 'sprint' ? row.intervals.length : sprintReps(s.cardio.sprint));
  const setIv = (n: number, ch: Partial<(typeof ivs)[number]>) => setIvs(ivs.map((x) => (x.n === n ? { ...x, ...ch } : x)));

  // The Watch already added this ride as a plain one: put the watts on that entry.
  const twin = !row && (hardKind || isMax) ? watchTwin(log.cardio, date, ride) : null;
  // A ride the Watch split in two: the other parts belong to this one entry too.
  const parts = twin && ride ? watchParts(log.cardio, twin, ride) : [];
  const [same, setSame] = useState(true);
  const target = row ?? (twin && same ? twin : null);

  function submit() {
    const hw = num(hard);
    const intervals: Interval[] = hardKind
      ? ivs.filter((x) => x.done).map((x) => ({ n: x.n, watts: hw, peak_hr: num(x.hr), arm_help: x.arm_help, ...(x.from && x.to ? { from: x.from, to: x.to } : {}), ...(x.drop !== undefined ? { drop: x.drop } : {}) }))
      : kind === 'sprint' ? [...Array(reps).keys()].map((i) => ({ n: i + 1, watts: null, peak_hr: null, arm_help: false })) : [];
    const peak = Math.max(0, ...intervals.map((i) => i.peak_hr ?? 0));
    const fields = {
      date, kind: kind as CardioRow['kind'], minutes: num(minutes) ?? target?.minutes ?? (hardKind ? defMin : null), hard_watts: hardKind ? hw : null, easy_watts: hardKind ? num(easy) : null,
      intervals, hr_avg: num(avg) ? Math.round(num(avg)!) : target?.hr_avg ?? null, hr_peak: ridePeak(peak, target, hardKind),
      note: (isMax || (row && isMaxTest(row)) ? keepMaxNote(note.trim()) : note.trim()) || null,
    };
    let cardio = log.cardio;
    if (target) {
      patch('cardio_sessions', target.id, fields);
      cardio = cardio.map((x) => (x.id === target.id ? { ...x, ...fields } : x));
      if (!row) {
        parts.forEach((x) => softDelete('cardio_sessions', x.id));
        cardio = cardio.filter((x) => !parts.includes(x));
      }
    } else {
      const r = { id: uuid(), ...fields, modality: 'bike', source: 'app', session_id: null, health_ref: null,
        started_at: ride ? new Date(ride.from).toISOString() : null, ended_at: ride ? new Date(ride.to).toISOString() : null };
      save('cardio_sessions', r);
      cardio = [...cardio, r];
    }
    if (ride?.check) {
      const c = { id: uuid(), date, kind: 'check' as const, modality: 'bike', minutes: null, hard_watts: ride.check.watts, easy_watts: null, intervals: [], hr_avg: num(checkHr) ? Math.round(num(checkHr)!) : null,
        hr_peak: null, note: null, source: 'app', session_id: null, health_ref: null, started_at: new Date(ride.check.from).toISOString(), ended_at: new Date(ride.check.to).toISOString() };
      save('cardio_sessions', c);
      cardio = [...cardio, c];
    }
    update({ ...log, cardio: [...cardio].sort((a, b) => a.date.localeCompare(b.date)) });
    onClose();
  }

  const time = (x: string | null) => (x ? new Date(x).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
  return (
    <Sheet title={isMax ? 'Save your test' : ride ? 'Save your ride' : row && row.kind === kind ? 'Edit cardio' : `Log ${hardKind ? KIND[kind] : 'cardio'}`} onClose={onClose} closeLabel={ride ? 'Discard' : 'Cancel'} full>
      <div class="form">
        {!row && !ride && (
          <div class="segmented small-seg">
            {(['4x4', 'short', 'easy', 'sprint', 'other'] as const).map((x) => <button class={kind === x ? 'seg on' : 'seg'} onClick={() => {
              setKind(x);
              if (isHardKind(x)) { setHard(str(x === 'short' ? watts.short : watts['4x4'])); setIvs([...Array(x === 'short' ? SHORT.sets : fb.intervals).keys()].map((k) => ({ n: k + 1, watts: null, peak_hr: null, arm_help: false, from: undefined, to: undefined, drop: undefined, done: true, hr: '' }))); }
            }}>{KIND[x]}</button>)}
          </div>
        )}
        {twin && <Switch label={`Same ride as your Watch's${twin.started_at ? ` at ${time(twin.started_at)}` : ''}`} hint={`${Math.round(twin.minutes ?? 0)} min${twin.hr_avg ? `, average ${twin.hr_avg} bpm` : ''}. ${parts.length ? `Your Watch split it in ${parts.length + 1} parts. ` : ''}Saved as one entry.`} checked={same} onChange={setSame} />}
        <div class="row-gap">
          <label>Date<input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></label>
          <label>Minutes<input type="text" inputMode="decimal" value={minutes} placeholder={str(target?.minutes ?? (hardKind ? defMin : null))} onInput={(e) => setMinutes((e.target as HTMLInputElement).value)} /></label>
        </div>
        {hardKind && (
          <>
            <div class="row-gap">
              <label>Hard watts<input type="text" inputMode="decimal" value={hard} onInput={(e) => setHard((e.target as HTMLInputElement).value)} /></label>
              <label>Easy watts<input type="text" inputMode="decimal" value={easy} onInput={(e) => setEasy((e.target as HTMLInputElement).value)} /></label>
            </div>
            <p class="note">Peak heart rate fills in from your Watch after it syncs. Type it only if you want it now.</p>
            {ivs.map((x) => (
              <div class={'interval-row' + (x.done ? '' : ' off')}>
                <strong>{x.n}</strong>
                <input type="text" inputMode="numeric" placeholder="peak HR" aria-label={`Peak HR ${kind === 'short' ? 'set' : 'interval'} ${x.n}`} value={x.hr} disabled={!x.done} onInput={(e) => setIv(x.n, { hr: (e.target as HTMLInputElement).value })} />
                <button class={x.arm_help ? 'toggle on' : 'toggle'} aria-pressed={x.arm_help} disabled={!x.done} onClick={() => setIv(x.n, { arm_help: !x.arm_help })}>Arm help</button>
                <button class={x.done ? 'toggle on' : 'toggle'} aria-pressed={x.done} onClick={() => setIv(x.n, { done: !x.done })}>{x.done ? 'Done' : 'Not done'}</button>
              </div>
            ))}
          </>
        )}
        {ride?.check && <label>Heart rate at the end of the bike check ({ride.check.watts} W)<input type="text" inputMode="numeric" placeholder="fills in from your Watch" value={checkHr} onInput={(e) => setCheckHr((e.target as HTMLInputElement).value)} /></label>}
        {kind === 'sprint' && (
          <label class="tape-row"><span>Sprints done <small class="muted">{s.cardio.sprint.seconds} s each</small></span>
            <input type="text" inputMode="numeric" value={String(reps)} onInput={(e) => setReps(Math.max(0, Math.min(20, Math.round(Number((e.target as HTMLInputElement).value) || 0))))} />
          </label>
        )}
        {!ride && <label>Average HR<input type="text" inputMode="numeric" value={avg} placeholder={str(target?.hr_avg)} onInput={(e) => setAvg((e.target as HTMLInputElement).value)} /></label>}
        <label>Note<input type="text" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></label>
        <button class="primary" disabled={!date || (hardKind && !num(hard))} onClick={submit}>Save</button>
      </div>
    </Sheet>
  );
}
