// Logging or editing one cardio session by hand, or saving one from the timer. You pick the machine and the workout;
// nothing is preselected. It joins the Watch's entry of the same session instead of making a second one.
import { useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { BodyLog, Cardio as CardioRow, Interval } from '../../data/bodylog';
import { save, patch, softDelete } from '../../data/outbox';
import { watchParts, watchTwin } from '../../data/cardioplan';
import { FORMATS, hardN, isHardKind, isMaxTest, keepMaxNote, MAX_NOTE, ridePeak, sprintReps, type HardKind } from '../../rules/cardio';
import { timerSteps, totalSec } from '../../rules/cardioplan';
import type { IntervalHr } from '../../rules/cardiofit';
import { clock, FIELD, kmOf, OTHER, parseSplit, splitWatts, targetText, typeOf, TYPES, wattsSplit, type Details, type Field, type Next, type TypeKey } from '../../rules/cardiotypes';
import type { RideResult } from './Ride';
import { localDate, uuid } from '../../lib/dates';
import { Sheet, Switch } from '../ui';

export const KIND: Record<string, string> = { ...Object.fromEntries(Object.entries(FORMATS).map(([k, f]) => [k, f.name])), sprint: 'Sprints', easy: 'Easy', other: 'Other', check: 'Bike check' };
export const num = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() && n > 0 ? n : null; };
export const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));

export interface FormSpec { /** Empty: you pick it in the sheet. */ kind: string; type?: TypeKey; row?: CardioRow; ride?: RideResult; /** Intervals read from the Watch for this row. */ found?: IntervalHr[] }
type Iv = Interval & { done: boolean; hr: string };
const SPRINTS: TypeKey[] = ['bike', 'run', 'row', 'ski'];
/** The workouts a machine offers. */
const kindsOf = (t: TypeKey | null): string[] => { const x = t ? typeOf(t) : null; return ['easy', ...(Object.keys(FORMATS) as HardKind[]).filter((k) => !x || x.formats.includes(k)), ...(!t || SPRINTS.includes(t) ? ['sprint'] : [])]; };

export function LogSheet({ s, log, update, spec, next, onClose }: {
  s: Settings; log: BodyLog; update: (d: BodyLog) => void; spec: FormSpec; next: (t: TypeKey, k: HardKind) => Next; onClose: () => void;
}) {
  const { row, ride, found } = spec;
  const fb = s.cardio.fourByFour;
  const [kind, setKind] = useState(spec.kind);
  const [key, setKey] = useState<TypeKey | null>(ride?.type ?? (row ? typeOf(row.modality).key : spec.type ?? null));
  const type = key ? typeOf(key) : null, split = !!type?.target?.split;
  const isMax = ride?.kind === 'max';
  const hardKind = isHardKind(kind);
  const [date, setDate] = useState(row?.date ?? (ride ? localDate(new Date(ride.from)) : localDate()));
  const show = (v: number | null | undefined, t: TypeKey | null) => (v == null ? '' : t && typeOf(t).target?.split ? clock(wattsSplit(v)) : String(v));
  const first = (t: TypeKey | null, k: string) => (t && isHardKind(k) ? show(next(t, k).value, t) : '');
  const [hard, setHard] = useState(() => show(row?.hard_watts ?? row?.details?.target ?? (ride ? ride.watts ?? ride.target : null), key) || (ride ? '' : first(key, kind)));
  const [easy, setEasy] = useState(str(row?.easy_watts));
  const d0 = row?.details ?? {};
  const [extra, setExtra] = useState<Partial<Record<Field, string>>>({ km: str(d0.km), m: str(d0.km ? Math.round(d0.km * 1000) : null), incline: str(d0.incline), level: str(d0.level), floors: str(d0.floors), watts: str(d0.watts) });
  const defMin = hardKind ? Math.round(totalSec(timerSteps(kind, fb, null, null)) / 60) : null;
  const [minutes, setMinutes] = useState(str(row?.minutes ?? (ride ? Math.round((ride.to - ride.from) / 60000) : null)));
  const [avg, setAvg] = useState(str(row?.hr_avg));
  const [note, setNote] = useState(row?.note ?? (isMax ? MAX_NOTE : ''));
  const [checkHr, setCheckHr] = useState('');
  const blank = (k: string): Iv[] => (isHardKind(k) ? [...Array(hardN(k, fb)).keys()].map((i) => ({ n: i + 1, watts: null, peak_hr: null, arm_help: false, done: true, hr: '' })) : []);
  const [ivs, setIvs] = useState<Iv[]>(() => {
    if (row && isHardKind(row.kind) && row.intervals.length) return row.intervals.map((i) => ({ ...i, done: true, hr: str(i.peak_hr) }));
    return blank(kind).map((x, k) => {
      const w = ride?.intervals.find((i) => i.n === k + 1), f = found?.[k];
      return { ...x, arm_help: w?.arm_help ?? false, from: w?.from ?? f?.from, to: w?.to ?? f?.to, drop: f?.drop, done: !ride || !!w, hr: str(f?.peak) };
    });
  });
  const [reps, setReps] = useState(row?.kind === 'sprint' ? row.intervals.length : sprintReps(s.cardio.sprint));
  const setIv = (n: number, ch: Partial<Iv>) => setIvs(ivs.map((x) => (x.n === n ? { ...x, ...ch } : x)));
  const pickType = (t: TypeKey) => {
    const k = row || kindsOf(t).includes(kind) ? kind : '';
    setKey(t); setKind(k); if (k !== kind) setIvs([]);
    setHard(first(t, k));
  };
  const pickKind = (k: string) => { const t = key && kindsOf(key).includes(k) ? key : null; setKind(k); setKey(t); setIvs(blank(k)); setHard(first(t, k)); };

  // The Watch already added this session as a plain one: put the numbers on that entry.
  const joins = hardKind || isMax || kind === 'easy';
  const twin = !row && key && joins ? watchTwin(log.cardio, date, ride, key, kind === 'easy') : null;
  // A session the Watch split in two: the other parts belong to this one entry too.
  const parts = twin && ride ? watchParts(log.cardio, twin, ride) : [];
  const [same, setSame] = useState(true);
  const target = row ?? (twin && same ? twin : null);
  const hardVal = split ? (parseSplit(hard) ? Math.round(splitWatts(parseSplit(hard)!)) : null) : num(hard);
  const fields: Field[] = !type || kind === 'sprint' || isMax ? [] : hardKind ? type.fields.filter((f) => f === 'km' || f === 'm' || f === 'floors') : type.fields;

  function submit() {
    if (!key) return;
    const bike = key === 'bike', hw = hardKind && bike ? hardVal : null;
    const intervals: Interval[] = hardKind
      ? ivs.filter((x) => x.done).map((x) => ({ n: x.n, watts: hw, peak_hr: num(x.hr), arm_help: x.arm_help, ...(x.from && x.to ? { from: x.from, to: x.to } : {}), ...(x.drop !== undefined ? { drop: x.drop } : {}) }))
      : kind === 'sprint' ? [...Array(reps).keys()].map((i) => ({ n: i + 1, watts: null, peak_hr: null, arm_help: false })) : [];
    const peak = Math.max(0, ...intervals.map((i) => i.peak_hr ?? 0));
    const details: Details = {};
    for (const f of fields) {
      const v = num(extra[f] ?? '');
      if (v !== null) { if (f === 'm') details.km = v / 1000; else details[f] = v; }
    }
    if (hardKind && !bike && hardVal !== null) details.target = hardVal;
    const vals = {
      date, kind: kind as CardioRow['kind'], modality: key as string, minutes: num(minutes) ?? target?.minutes ?? defMin, hard_watts: hw, easy_watts: hardKind && bike ? num(easy) : null,
      intervals, hr_avg: num(avg) ? Math.round(num(avg)!) : target?.hr_avg ?? null, hr_peak: ridePeak(peak, target, hardKind),
      note: (isMax || (row && isMaxTest(row)) ? keepMaxNote(note.trim()) : note.trim()) || (target && !row ? target.note : null),
      details: Object.keys(details).length ? details : null,
    };
    let cardio = log.cardio;
    if (target) {
      patch('cardio_sessions', target.id, vals);
      cardio = cardio.map((x) => (x.id === target.id ? { ...x, ...vals } : x));
      if (!row) {
        parts.forEach((x) => softDelete('cardio_sessions', x.id));
        cardio = cardio.filter((x) => !parts.includes(x));
      }
    } else {
      const r = { id: uuid(), ...vals, source: 'app', session_id: null, health_ref: null,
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
  const val = (set: (v: string) => void) => (e: Event) => set((e.target as HTMLInputElement).value);
  const ready = !!key && !!kind, watchKm = target ? kmOf(target) : null;
  // Bike watts are the point of a bike session; elsewhere the number may stay empty.
  const needsHard = hardKind && key === 'bike' && hardVal === null, badSplit = hardKind && split && hard.trim() !== '' && hardVal === null;
  const what = isHardKind(kind) ? `${KIND[kind]}${type ? `, ${type.label.toLowerCase()}` : ''}` : type?.title.toLowerCase() ?? 'cardio';
  return (
    <Sheet title={isMax ? 'Save your test' : ride ? 'Save your workout' : row && row.kind === kind ? 'Edit cardio' : `Log ${what}`} onClose={onClose} closeLabel={ride ? 'Discard' : 'Cancel'} full>
      <div class="form">
        {!ride && (
          <div class="pick">
            <span class="pick-l">Machine</span>
            <div class="chips">{[...TYPES, OTHER].map((t) => <button class={key === t.key ? 'chip on' : 'chip'} aria-pressed={key === t.key} onClick={() => pickType(t.key)}>{t.label}</button>)}</div>
          </div>
        )}
        {!row && !ride && (
          <div class="pick">
            <span class="pick-l">Workout</span>
            <div class="chips">{kindsOf(key).map((x) => <button class={kind === x ? 'chip on' : 'chip'} aria-pressed={kind === x} onClick={() => pickKind(x)}>{KIND[x]}</button>)}</div>
          </div>
        )}
        {!ready && <p class="note">{!key && !kind ? 'Pick a machine and a workout.' : !key ? 'Now pick the machine.' : 'Now pick the workout.'}</p>}
        {twin && <Switch label={`Same as your Watch's${twin.started_at ? ` at ${time(twin.started_at)}` : ''}`} hint={`${Math.round(twin.minutes ?? 0)} min${twin.hr_avg ? `, average ${twin.hr_avg} bpm` : ''}. ${parts.length ? `Your Watch split it in ${parts.length + 1} parts. ` : ''}Saved as one entry.`} checked={same} onChange={setSame} />}
        {ready && (
          <>
            <div class="row-gap">
              <label>Date<input type="date" value={date} onInput={val(setDate)} /></label>
              <label>Minutes<input type="text" inputMode="decimal" value={minutes} placeholder={str(target?.minutes ?? defMin)} onInput={val(setMinutes)} /></label>
            </div>
            {hardKind && type?.target && (
              <div class="row-gap">
                <label>{type.target.label}<input type="text" inputMode={split ? 'text' : 'decimal'} placeholder={split ? '2:05' : ''} value={hard} onInput={val(setHard)} /></label>
                {key === 'bike' && <label>Easy watts<input type="text" inputMode="decimal" value={easy} onInput={val(setEasy)} /></label>}
              </div>
            )}
            {badSplit && <p class="note">Type the split as minutes and seconds, like 2:05.</p>}
            {hardKind && split && hardVal !== null && <p class="hint">{targetText(type!, hardVal)} is {hardVal} W.</p>}
            {fields.length > 0 && (
              <div class="field-grid">
                {fields.map((f) => <label>{FIELD[f]}<input type="text" inputMode="decimal" value={extra[f] ?? ''} placeholder={watchKm && f === 'km' ? `${watchKm.toFixed(2)} from your Watch` : watchKm && f === 'm' ? `${Math.round(watchKm * 1000)} from your Watch` : 'optional'} onInput={(e) => setExtra({ ...extra, [f]: (e.target as HTMLInputElement).value })} /></label>)}
              </div>
            )}
            {hardKind && (
              <>
                <p class="note">Peak heart rate fills in from your Watch after it syncs. Type it only if you want it now.</p>
                {ivs.map((x) => (
                  <div class={'interval-row' + (x.done ? '' : ' off')}>
                    <strong>{x.n}</strong>
                    <input type="text" inputMode="numeric" placeholder="peak HR" aria-label={`Peak HR ${kind === 'short' ? 'set' : 'interval'} ${x.n}`} value={x.hr} disabled={!x.done} onInput={(e) => setIv(x.n, { hr: (e.target as HTMLInputElement).value })} />
                    <button class={x.arm_help ? 'toggle on' : 'toggle'} aria-pressed={x.arm_help} disabled={!x.done} onClick={() => setIv(x.n, { arm_help: !x.arm_help })}>{type?.help}</button>
                    <button class={x.done ? 'toggle on' : 'toggle'} aria-pressed={x.done} onClick={() => setIv(x.n, { done: !x.done })}>{x.done ? 'Done' : 'Not done'}</button>
                  </div>
                ))}
              </>
            )}
            {ride?.check && <label>Heart rate at the end of the bike check ({ride.check.watts} W)<input type="text" inputMode="numeric" placeholder="fills in from your Watch" value={checkHr} onInput={val(setCheckHr)} /></label>}
            {kind === 'sprint' && (
              <label class="tape-row"><span>Sprints done <small class="muted">{s.cardio.sprint.seconds} s each</small></span>
                <input type="text" inputMode="numeric" value={String(reps)} onInput={(e) => setReps(Math.max(0, Math.min(20, Math.round(Number((e.target as HTMLInputElement).value) || 0))))} />
              </label>
            )}
            {!ride && <label>Average HR<input type="text" inputMode="numeric" value={avg} placeholder={str(target?.hr_avg)} onInput={val(setAvg)} /></label>}
            <label>Note<input type="text" value={note} onInput={val(setNote)} /></label>
          </>
        )}
        <button class="primary" disabled={!ready || !date || needsHard || badSplit} onClick={submit}>Save</button>
      </div>
    </Sheet>
  );
}
