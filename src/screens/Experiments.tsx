// Experiments on yourself (idea 127): setting one up, the running one, and results. The running test never shows a
// score, only how many nights are done: watching it would tempt you to stop when it looks good.
import { useMemo, useState } from 'preact/hooks';
import type { BodyData } from '../data/body';
import { changeTest, mark, startDinnerTest, useExperiments, type Experiments } from '../data/experiments';
import { armText, defaultStart, DINNER, dinnerTimes, MATTERS_BPM, NIGHTS, nightsOf, timesProblem, verdictText, verdictTitle, type Diff, type Night, type Result, type TestRow } from '../rules/experiments';
import { clockMinutes } from '../rules/sleep';
import { addDays, fmtDay, localDate } from '../lib/dates';
import { pushState } from '../lib/restpush';
import { go } from '../lib/route';
import { Info, Sheet, Switch } from './ui';

const DECIDES = `Decided by your average heart rate while asleep, from the Watch. Nights with drinks, illness, a trip or no Watch data don't count and are replaced. Every other night counts in the version it was drawn for, also when the evening went differently.`;

/** The card on Tips. */
export function ExperimentsCard({ b }: { b: BodyData | null }) {
  const x = useExperiments(b);
  const [setup, setSetup] = useState(false);
  const [nights, setNights] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  if (!x.ready || !b) return null;
  const fresh = x.rows.filter((r) => r.end_reason === 'done' && r.result && !r.seen);
  const past = x.rows.filter((r) => r.ended_on && !fresh.includes(r)).reverse();
  const shown = past.find((r) => r.id === open);
  return (
    <>
      {fresh.map((r) => (
        <article class="card tip trial tone-info">
          <p class="tip-link">Your test is finished</p>
          <ResultBody r={r.result!} nights={nightsFor(r, b)} />
          <button class="primary test-setup" onClick={() => changeTest(r.id, { seen: true })}>OK</button>
        </article>
      ))}
      <section class="card">
        <h2 class="card-title">Experiments <Info>The app draws at random which evenings get which version, then compares the mornings after. Because chance picks the evenings, the result can show cause, not only coincidence. "Did it help?" looks back at changes you already made; this plans ahead.</Info></h2>
        {x.current ? <Running x={x} t={x.current} onNights={() => setNights(true)} /> : (
          <>
            <p class="tip-title">{DINNER.title}</p>
            <p class="tip-body">{DINNER.question} {NIGHTS} nights, about 4 weeks.</p>
            <button class="primary test-setup" onClick={() => setSetup(true)}>Set it up</button>
          </>
        )}
        {past.map((r) => (
          <button class="list-row test-past" disabled={!r.result} onClick={() => setOpen(r.id)}>
            <span>{DINNER.title}<small class="muted block">{r.result ? verdictTitle(r.result) : `Stopped ${fmtDay(r.ended_on!, false)}, no result`}</small></span>
            {r.result && <span class="chev" aria-hidden="true">›</span>}
          </button>
        ))}
      </section>
      {setup && <Setup b={b} onClose={() => setSetup(false)} />}
      {nights && x.current && <Nights t={x.current} b={b} onClose={() => setNights(false)} />}
      {shown?.result && <Sheet title={DINNER.title} onClose={() => setOpen(null)}><ResultBody r={shown.result} nights={nightsFor(shown, b)} /></Sheet>}
    </>
  );
}

/** The nights behind a result, for the chart: only while the phone still has all of them (180 days). */
function nightsFor(t: TestRow, b: BodyData): Night[] {
  const ns = nightsOf(t, b.recovery, { trips: b.trips, partyDates: b.partyDates }, addDays(t.ended_on!, -1)).filter((n) => !n.skip).slice(0, t.result!.n);
  return ns.length === t.result!.n ? ns : [];
}

function Running({ x, t, onNights }: { x: Experiments; t: TestRow; onNights: () => void }) {
  const [stop, setStop] = useState(false);
  const st = x.state;
  const n = st?.state === 'running' ? Math.min(st.counted, t.nights) : 0;
  const skipped = st?.state === 'running' ? st.nights.length - st.counted : 0;
  return (
    <>
      <p class="tip-title">{DINNER.title}</p>
      {st?.state === 'waiting' ? <p class="tip-body">Starts on {fmtDay(t.start_date, false)}. That evening the app tells you which version it is.</p>
        : st?.state === 'running' ? (
          <>
            {st.tonight ? <p class="tip-body">Tonight: {armText(t, st.tonight).toLowerCase()}.</p> : <p class="tip-body">All nights are in. The result comes tomorrow.</p>}
            <div class="test-bar" role="img" aria-label={`${n} of ${t.nights} nights`}><span style={{ width: `${(n / t.nights) * 100}%` }} /></div>
            <p class="muted small">{n} of {t.nights} nights{skipped ? ` · ${skipped} replaced` : ''} <Info>{DECIDES} There is no score until the end on purpose.</Info></p>
          </>
        ) : null}
      <Remind at={t.remind_at} early={t.config.a} onChange={(v) => changeTest(t.id, { remind_at: v })} />
      {stop ? (
        <>
          <p class="note">A stopped test gives no result, and you can't pick it up again.</p>
          <div class="row-gap">
            <button class="secondary" onClick={() => setStop(false)}>Keep going</button>
            <button class="primary" onClick={() => changeTest(t.id, { ended_on: localDate(), end_reason: 'stopped' })}>Stop the test</button>
          </div>
        </>
      ) : (
        <div class="tip-foot">
          {st?.state === 'running' && st.nights.length > 0 && <button class="link inline" onClick={onNights}>Nights so far</button>}
          <button class="link inline muted" onClick={() => setStop(true)}>Stop</button>
        </div>
      )}
    </>
  );
}

const before = (t: string, min: number) => { const [h, m] = t.split(':').map(Number); const v = (h * 60 + m - min + 1440) % 1440; return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
function Remind({ at, early, onChange }: { at: string | null; early: string; onChange: (v: string | null) => void }) {
  return (
    <>
      <Switch label="Evening reminder" hint={pushState() === 'on' ? "Tonight's version as a notification." : 'Needs notifications: turn them on in Settings.'} checked={!!at} onChange={(v) => onChange(v ? before(early, 120) : null)} />
      {at && <label class="notify-row"><span class="muted small">At</span><input type="time" value={at} onChange={(e) => { const v = (e.target as HTMLInputElement).value; if (v) onChange(v); }} /></label>}
    </>
  );
}

function Setup({ b, onClose }: { b: BodyData; onClose: () => void }) {
  const today = localDate();
  const usual = useMemo(() => dinnerTimes(b.recovery.filter((r) => r.date >= addDays(today, -28) && r.sleep_start).map((r) => clockMinutes(Date.parse(r.sleep_start!)))), [b]);
  const [c, setC] = useState(usual);
  const [start, setStart] = useState(defaultStart(today));
  const [at, setAt] = useState<string | null>(before(usual.a, 120));
  const wrong = timesProblem(c) ?? (!start || start < today ? 'Pick a start date from today on.' : null);
  const val = (e: Event) => (e.target as HTMLInputElement).value;
  return (
    <Sheet title={DINNER.title} onClose={onClose} closeLabel="Not now">
      <p>{DINNER.question}</p>
      <p class="hint">You usually fall asleep around {usual.bed}. Early is 3 hours before that, late is 1 hour before. Change them if they don't fit your evenings.</p>
      <label class="notify-row"><span>Early: finished by</span><input type="time" value={c.a} onInput={(e) => setC({ ...c, a: val(e) })} /></label>
      <label class="notify-row"><span>Late: finished around</span><input type="time" value={c.b} onInput={(e) => setC({ ...c, b: val(e) })} /></label>
      <label class="notify-row"><span>First evening</span><input type="date" min={today} value={start} onInput={(e) => setStart(val(e))} /></label>
      <Remind at={at} early={c.a || usual.a} onChange={setAt} />
      <ul class="test-rules">
        <li>Same food and amount on both kinds of evening. Only the time changes.</li>
        <li>{NIGHTS} nights that count. {DECIDES}</li>
        <li>If your heart rate really changes by 3 bpm, this finds it about 3 times in 4. With a small or no effect, "can't tell" is a common ending.</li>
        <li>The times, the draw and the number of nights are locked once you start.</li>
      </ul>
      {wrong && <p class="bad-text small">{wrong}</p>}
      <button class="primary" disabled={!!wrong} onClick={() => { startDinnerTest(c, start, at); onClose(); }}>Start on {start ? fmtDay(start, false) : '…'}</button>
    </Sheet>
  );
}

/** Past evenings with their version and your answer, to fill in or correct. No heart rates. */
function Nights({ t, b, onClose }: { t: TestRow; b: BodyData; onClose: () => void }) {
  const ns = nightsOf(t, b.recovery, { trips: b.trips, partyDates: b.partyDates }, localDate()).reverse();
  return (
    <Sheet title="Nights so far" onClose={onClose}>
      <p class="hint">Did the evening go as drawn? Say it as it was: a "no" still counts, it only shows how closely you followed the plan.</p>
      {ns.map((n) => (
        <div class="list-row test-night">
          <span>{fmtDay(n.date, false)}<small class="muted block">{n.arm === 'a' ? 'Early dinner' : 'Late dinner'}{n.skip ? ` · doesn't count: ${n.skip}` : ''}</small></span>
          {!n.skip && <YesNo value={n.followed} label={fmtDay(n.date, false)} onChange={(v) => mark(t.id, n.date, v)} />}
        </div>
      ))}
    </Sheet>
  );
}

function YesNo({ value, onChange, label }: { value: boolean | null; onChange: (v: boolean) => void; label: string }) {
  return (
    <span class="yes-no" role="group" aria-label={`${label}: did it go as drawn`}>
      <button class={value === true ? 'toggle on' : 'toggle'} aria-pressed={value === true} onClick={() => onChange(true)}>Yes</button>
      <button class={value === false ? 'toggle on' : 'toggle'} aria-pressed={value === false} onClick={() => onChange(false)}>No</button>
    </span>
  );
}

const sg = (v: number, d: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
function ResultBody({ r, nights }: { r: Result; nights: Night[] }) {
  const line = (label: string, d: Diff | null, unit: string, dec: number) => d && (
    <div class="list-row"><span>{label}</span><span class="small nowrap"><strong>{sg(d.diff, dec)} {unit}</strong> <span class="muted">({sg(d.lo, dec)} to {sg(d.hi, dec)})</span></span></div>
  );
  return (
    <>
      <p class="tip-title">{verdictTitle(r)}</p>
      <p class="tip-body">{verdictText(r)} <Info>Late dinners minus early ones. The range holds the true difference about 9 times in 10. "Matters" means {MATTERS_BPM} bpm or more. You knew which version you had, so expectations can play a small part.</Info></p>
      {r.hr && (
        <div class="trial-nums">
          <div><span class="stat-label">Early dinner</span><strong class="stat-num">{r.hr.meanA.toFixed(1)}<small> bpm</small></strong></div>
          <div><span class="stat-label">Late dinner</span><strong class="stat-num">{r.hr.meanB.toFixed(1)}<small> bpm</small></strong></div>
        </div>
      )}
      {nights.length > 0 && <Dots nights={nights} />}
      <p class="muted small">{r.n} nights ({r.nA} early, {r.nB} late), {r.followed} went as drawn.</p>
      {(r.sleepMin || r.hrvPct) && <p class="stat-label">Also measured, not part of the verdict</p>}
      {line('Sleep', r.sleepMin, 'min', 0)}
      {line('HRV', r.hrvPct, '%', 0)}
    </>
  );
}

/** Every night as a dot, early above late, with each version's average as a line. Hollow = didn't go as drawn. */
function Dots({ nights }: { nights: Night[] }) {
  const W = 340, L = 44, R = 10, H = 118;
  const ys = nights.map((n) => n.hr!), lo = Math.floor(Math.min(...ys)) - 1, hi = Math.ceil(Math.max(...ys)) + 1;
  const sx = (v: number) => L + ((v - lo) / (hi - lo)) * (W - L - R);
  const step = [1, 2, 5, 10, 20].find((s) => (hi - lo) / s <= 6) ?? 20;
  const ticks = Array.from({ length: Math.floor(hi / step) - Math.ceil(lo / step) + 1 }, (_, i) => (Math.ceil(lo / step) + i) * step);
  return (
    <figure class="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sleeping heart rate per night, early and late dinners">
        {ticks.map((v) => <g><line class="grid" x1={sx(v)} x2={sx(v)} y1={8} y2={H - 20} /><text class="axis" x={sx(v)} y={H - 6} text-anchor="middle">{v}</text></g>)}
        {(['a', 'b'] as const).map((arm, row) => {
          const xs = nights.filter((n) => n.arm === arm), y = 30 + row * 46, m = xs.reduce((s, n) => s + n.hr!, 0) / xs.length;
          return (
            <g class={'test-arm-' + arm}>
              <text class="axis" x={0} y={y + 4}>{arm === 'a' ? 'Early' : 'Late'}</text>
              <line class="test-mean" x1={sx(m)} x2={sx(m)} y1={y - 17} y2={y + 17} />
              {xs.map((n, i) => <circle class={n.followed ? 'test-dot' : 'test-dot hollow'} cx={sx(n.hr!)} cy={y + ((i % 5) - 2) * 5} r={4} />)}
            </g>
          );
        })}
      </svg>
      <figcaption class="muted small">bpm while asleep, one dot per night. The line is the average{nights.some((n) => !n.followed) ? '; an open dot is a night not marked as drawn' : ''}.</figcaption>
    </figure>
  );
}

/** One line on Today: tonight's version, or that the result is in. */
export function TestLine({ x, b }: { x: Experiments; b: BodyData }) {
  const done = x.rows.find((r) => r.end_reason === 'done' && r.result && !r.seen);
  const today = localDate(), t = x.current, st = x.state;
  const onTrip = b.trips.some((p) => today >= p.start_date && today <= p.end_date);
  const text = done ? ['Your test is finished', verdictTitle(done.result!)]
    : t && st?.state === 'running' && st.tonight ? (onTrip ? ['Your test', "On a trip: tonight doesn't count"] : [`Your test · ${Math.min(st.counted, t.nights)} of ${t.nights} nights`, `Tonight: ${armText(t, st.tonight).toLowerCase()}`]) : null;
  if (!text) return null;
  return (
    <button class="card morning-line test-line" onClick={() => go('tips')}>
      <span><small class="muted block">{text[0]}</small><strong>{text[1]}</strong></span><span class="chev" aria-hidden="true">›</span>
    </button>
  );
}

/** In the morning check-in: did last night go as drawn? */
export function TestQuestion({ x }: { x: Experiments }) {
  const st = x.state, y = addDays(localDate(), -1);
  const n = st?.state === 'running' ? st.nights.find((v) => v.date === y) : null;
  if (!n || !x.current) return null;
  return (
    <div class="test-ask">
      <span>Your test: {n.arm === 'a' ? `early dinner last night, by ${x.current.config.a}` : `late dinner last night, around ${x.current.config.b}`}?</span>
      <YesNo value={n.followed} label="Last night" onChange={(v) => mark(x.current!.id, y, v)} />
    </div>
  );
}
