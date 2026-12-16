// Cardio tab: today's advice (4x4 and sprint finisher), the next 4x4 plan, logging, weekly stats,
// hard-watts and VO2max charts, history with the legs clash flag, and the cardio settings.
import { takeQuick } from '../lib/quick';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { useSettings, saveSettings } from '../lib/settings';
import { useBodyLog, loadHr, type BodyLog, type Cardio as CardioRow, type Interval } from '../data/bodylog';
import { useTraining, type TrainingData } from '../data/training';
import { useBody } from '../data/body';
import { suggestedDay } from '../data/plan';
import { save, patch, softDelete } from '../data/outbox';
import { verdictFor } from '../rules/recovery';
import { nextWatts, hrCheck, clash, suggest4x4, sprintReps, vo2Trend, last4x4, isClean, detectEfforts, stepsSummary, type Effort } from '../rules/cardio';
import { weekStart } from '../rules/stats';
import { addDays, localDate, fmtDay, uuid } from '../lib/dates';
import { Sheet, Switch, Loading } from './ui';
import { LineChart, BarChart } from './stats/charts';

const KIND: Record<string, string> = { '4x4': '4x4', sprint: 'Sprints', easy: 'Easy', other: 'Other' };
const num = (v: string) => { const n = Number(v.replace(',', '.')); return v.trim() && n > 0 ? n : null; };
const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
type Cfg = Settings['cardio'];

export function Cardio() {
  const s0 = useSettings();
  const [log, err, update] = useBodyLog();
  const [t] = useTraining();
  const [b] = useBody();
  const [cfg, setCfg] = useState<Cfg | null>(null);
  if (!s0 || !log) return <Loading err={err} />;
  if (!log.ready) return <section class="card empty">Cardio appears once the database update (0008) has been run.</section>;
  const s: Settings = cfg ? { ...s0, cardio: cfg } : s0;
  return <CardioView s={s} log={log} err={err} update={update} t={t} verdict={b ? verdictFor(b.recovery, localDate(), { trips: b.trips, partyDates: b.partyDates }, s.recovery).verdict : 'unknown'} onCfg={setCfg} />;
}

function CardioView({ s, log, err, update, t, verdict, onCfg }: {
  s: Settings; log: BodyLog; err: string; update: (d: BodyLog) => void; t: TrainingData | null; verdict: string; onCfg: (c: Cfg) => void;
}) {
  const today = localDate();
  const fb = s.cardio.fourByFour, sp = s.cardio.sprint;
  const sessions = t?.sessions ?? [];
  const next = t ? suggestedDay(t, s).dayType : null;
  const nw = nextWatts(log.cardio, fb);
  const sug = suggest4x4({ today, verdict, liftedToday: sessions.some((x) => x.date === today), nextDay: next, cardio: log.cardio, fb });
  const last = last4x4(log.cardio);
  const hr = last ? hrCheck(last, fb) : null;
  const [form, setForm] = useState<{ kind: string; row?: CardioRow; effort?: Effort } | null>(() => takeQuick('cardio') ? { kind: 'easy' } : null);
  const [efforts, setEfforts] = useState<Effort[]>([]);
  useEffect(() => { loadHr(addDays(today, -21)).then((hr) => setEfforts(detectEfforts(hr, fb))).catch(() => {}); }, []);
  const unlogged = efforts.filter((e) => !log.cardio.some((c) => c.kind === '4x4' && c.date === e.date));
  const [sel, setSel] = useState<CardioRow | null>(null);
  const [vo2Open, setVo2Open] = useState(false);
  const [cfgOpen, setCfgOpen] = useState(false);
  const [all, setAll] = useState(false);

  const recs: string[] = [];
  recs.push(nw.reason + '.');
  if (hr === 'low') recs.push(`Peak HR stayed under ${fb.hrBand!.min} in the last interval: the watts may be too easy.`);
  if (hr === 'high') recs.push(`Peak HR went over ${fb.hrBand!.max} in the last interval: keep the watts, ease the cadence if you fade.`);
  const wk = weekStart(today);
  const sprintsThisWeek = log.cardio.filter((c) => c.kind === 'sprint' && c.date >= wk).length;
  if (sp.enabled) recs.push(`Sprint finisher after ${sp.afterDays.join(' or ')}: ${sprintReps(log.cardio, today, sp)} × ${sp.seconds}\u00a0s, ${sp.restSeconds / 60} min easy between.${sprintsThisWeek ? ` ${sprintsThisWeek} done this week.` : ''}`);
  const v = vo2Trend(log.vo2);
  if (v.latest && v.change !== null) recs.push(`VO2max ${v.change > 0 ? 'up' : v.change < 0 ? 'down' : 'flat'} ${Math.abs(v.change)} since ${fmtDay(v.since!, false)}${v.change <= 0 ? ': keep the weekly 4x4 going' : ''}.`);
  const st = stepsSummary(log.steps ?? [], today, s.cardio.steps.dailyGoal);
  if (st.avg7 !== null && st.prev7 !== null && st.avg7 < st.prev7 * 0.85) recs.push(`Steps down ${Math.round((1 - st.avg7 / st.prev7) * 100)}% on the week before (${st.avg7.toLocaleString('en-GB')} a day): add a walk after meals.`);
  else if (st.avg7 !== null && st.goal !== null && s.cardio.steps.dailyGoal !== null && st.avg7 < st.goal) recs.push(`Steps average ${st.avg7.toLocaleString('en-GB')}, under your ${st.goal.toLocaleString('en-GB')} goal.`);
  const clashes = log.cardio.filter((c) => c.date >= addDays(today, -28) && clash(c, sessions, fb));
  if (clashes.length) recs.push(clashes.length > 1 ? `${clashes.length} of your 4×4s in the last 4 weeks were on or the day before legs: move them to keep legs fresh.` : 'One 4×4 in the last 4 weeks was on or the day before legs: move it to keep legs fresh.');

  return (
    <>
      {err && <p class="note">{err}</p>}
      <section class={'card' + (sug.show ? ' hero v-train' : '')}>
        <div class="card-head">
          <h2 class="card-title">{sug.show ? '4x4 today' : 'Today'}</h2>
          <button class="link" onClick={() => setCfgOpen(true)}>Settings</button>
        </div>
        <p class="hero-reason" style="margin-top:0">{sug.text}</p>
        {nw.watts !== null ? (
          <p class="plan-line">
            Warm up {fb.warmupMin} min, then {fb.intervals} × {fb.hardMin} min at <strong>{nw.watts} W</strong>
            {fb.hrBand ? ` (peak HR ${fb.hrBand.min}-${fb.hrBand.max})` : ''}, {fb.easyMin} min easy between, cool down {fb.cooldownMin} min.
          </p>
        ) : <p class="note">Set your start watts in Settings to get a plan.</p>}
        <div class="row-gap">
          <button class="primary" onClick={() => setForm({ kind: '4x4' })}>Log 4x4</button>
          <button class="secondary" onClick={() => setForm({ kind: 'easy' })}>Log other</button>
        </div>
      </section>

      {unlogged.length > 0 && (
        <section class="card">
          <h2 class="card-title">Found in Health</h2>
          {unlogged.map((e) => (
            <div class="list-row">
              <span><strong>Hard effort</strong> <span class="muted">{fmtDay(e.date)}, {new Date(e.startedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                <small class="muted block">{e.peaks.length} intervals, peaks {e.peaks.join('/')}</small>
              </span>
              <button class="primary pill" onClick={() => setForm({ kind: '4x4', effort: e })}>Log</button>
            </div>
          ))}
          <p class="hint">From your watch's heart rate. Add the watts and arm help, then save.</p>
        </section>
      )}

      <section class="card">
        <h2 class="card-title">Recommendations</h2>
        <ul class="facts-list">{recs.map((r) => <li>{r}</li>)}</ul>
      </section>

      <WeekStats log={log} today={today} />
      <Steps log={log} today={today} st={st} hasGoal={s.cardio.steps.dailyGoal !== null} />

      <section class="card">
        <h2 class="card-title">4x4 hard watts</h2>
        <LineChart label="4x4 hard watts" unit="W" fmt={(x) => String(Math.round(x))}
          dots={log.cardio.filter((c) => c.kind === '4x4' && c.hard_watts !== null).map((c) => ({ date: c.date, y: c.hard_watts!, hollow: !isClean(c, fb), note: isClean(c, fb) ? 'clean' : 'not clean' }))} />
        <p class="hint">Hollow dots: not clean (arm help or an interval short).</p>
      </section>

      <section class="card">
        <div class="card-head">
          <h2 class="card-title">VO2max</h2>
          <button class="link" onClick={() => setVo2Open(true)}>Add reading</button>
        </div>
        {v.latest ? (
          <div class="facts">
            <div class="fact"><span>Latest, {fmtDay(v.latest.date, false)}</span><strong>{v.latest.value}</strong><small>mL/kg/min</small></div>
            <div class="fact"><span>Change</span><strong>{v.change === null ? '–' : (v.change > 0 ? '+' : '') + v.change}</strong><small>{v.since ? `since ${fmtDay(v.since, false)}` : ''}</small></div>
          </div>
        ) : <p class="muted">No readings yet.</p>}
        <LineChart label="VO2max" unit="mL/kg/min" dots={log.vo2.map((x) => ({ date: x.date, y: x.value, hollow: !x.exact, note: x.exact ? undefined : 'read off a chart' }))} />
        <p class="hint">From the watch's cardio fitness. It moves slowly: look at months, not weeks.</p>
      </section>

      <section class="card">
        <h2 class="card-title">History</h2>
        {[...log.cardio].reverse().slice(0, all ? 200 : 8).map((c) => {
          const cl = clash(c, sessions, fb);
          return (
            <button class="list-row" onClick={() => setSel(c)}>
              <span><strong>{KIND[c.kind] ?? c.kind}</strong> <span class="muted">{fmtDay(c.date)}</span>
                <small class="muted block">{line(c)}</small>
              </span>
              <span class="badges">
                {c.kind === '4x4' && (isClean(c, fb) ? <span class="badge ok">clean</span> : <span class="badge">held</span>)}
                {cl && <span class="badge warn">{cl}</span>}
              </span>
            </button>
          );
        })}
        {!log.cardio.length && <p class="muted">Nothing logged yet.</p>}
        {log.cardio.length > 8 && <button class="link" onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show all'}</button>}
      </section>

      {form && <LogSheet s={s} log={log} update={update} kind={form.kind} row={form.row} effort={form.effort} watts={nw.watts} onClose={() => setForm(null)} />}
      {sel && (
        <Sheet title={`${KIND[sel.kind] ?? sel.kind}, ${fmtDay(sel.date, false)}`} onClose={() => setSel(null)}>
          <p>{line(sel)}</p>
          {sel.intervals.length > 0 && sel.kind === '4x4' && (
            <table class="tape-table">
              <thead><tr><th>#</th><th>W</th><th>peak HR</th><th>arm help</th></tr></thead>
              <tbody>{sel.intervals.map((i) => <tr><td>{i.n}</td><td>{i.watts ?? sel.hard_watts ?? '–'}</td><td>{i.peak_hr ?? '–'}</td><td>{i.arm_help ? 'yes' : ''}</td></tr>)}</tbody>
            </table>
          )}
          {clash(sel, sessions, fb) && <p class="note">{clash(sel, sessions, fb)}: a 4x4 here takes from your legs session.</p>}
          {sel.note && <p class="note">{sel.note}</p>}
          <div class="row-gap">
            <button class="secondary" onClick={() => { setForm({ kind: sel.kind, row: sel }); setSel(null); }}>Edit</button>
            <button class="secondary danger" onClick={() => { softDelete('cardio_sessions', sel.id); update({ ...log, cardio: log.cardio.filter((x) => x.id !== sel.id) }); setSel(null); }}>Delete</button>
          </div>
        </Sheet>
      )}
      {vo2Open && <Vo2Sheet log={log} update={update} onClose={() => setVo2Open(false)} />}
      {cfgOpen && <CfgSheet cfg={s.cardio} hasHistory={!!last} onSave={onCfg} onClose={() => setCfgOpen(false)} />}
    </>
  );
}

function line(c: CardioRow): string {
  const parts: string[] = [];
  if (c.kind === '4x4' && c.hard_watts !== null) parts.push(`${c.hard_watts} W`);
  if (c.kind === '4x4' && c.intervals.some((i) => i.peak_hr)) parts.push('peaks ' + c.intervals.map((i) => i.peak_hr ?? '–').join('/'));
  if (c.kind === 'sprint' && c.intervals.length) parts.push(`${c.intervals.length} sprints`);
  if (c.minutes) parts.push(`${c.minutes} min`);
  if (c.hr_avg) parts.push(`avg HR ${c.hr_avg}`);
  if (c.source === 'health') parts.push('from Health');
  return parts.join(', ');
}

function WeekStats({ log, today }: { log: BodyLog; today: string }) {
  const wk = weekStart(today);
  const weeks = useMemo(() => [...Array(8).keys()].map((i) => addDays(wk, -7 * (7 - i))), [wk]);
  const inWeek = (c: { date: string }, w: string) => c.date >= w && c.date <= addDays(w, 6);
  const mins = (w: string) => log.cardio.filter((c) => inWeek(c, w)).reduce((n, c) => n + (c.minutes ?? 0), 0);
  const cur = log.cardio.filter((c) => inWeek(c, wk));
  return (
    <section class="card">
      <h2 class="card-title">This week</h2>
      <div class="facts">
        <div class="fact"><span>4x4</span><strong>{cur.filter((c) => c.kind === '4x4').length} / 1</strong></div>
        <div class="fact"><span>Sprint finishers</span><strong>{cur.filter((c) => c.kind === 'sprint').length}</strong></div>
        <div class="fact" style="grid-column:1/3"><span>Cardio minutes</span><strong>{Math.round(mins(wk))}</strong><small>all kinds, this week so far</small></div>
      </div>
      <BarChart label="Cardio minutes per week" unit="min" bars={weeks.map((w) => ({ date: w, y: mins(w), cls: log.cardio.some((c) => c.kind === '4x4' && inWeek(c, w)) ? 'good' : 'neutral', note: `week of ${fmtDay(w, false)}` }))} />
      <p class="hint">Green weeks had a 4x4.</p>
    </section>
  );
}

function Steps({ log, today, st, hasGoal }: { log: BodyLog; today: string; st: ReturnType<typeof stepsSummary>; hasGoal: boolean }) {
  const by = new Map((log.steps ?? []).map((r) => [r.date, r.steps]));
  const days = [...Array(28).keys()].map((i) => addDays(today, -(27 - i)));
  const k = (n: number | null) => (n === null ? '–' : n.toLocaleString('en-GB'));
  const diff = st.avg7 !== null && st.prev7 ? Math.round((st.avg7 / st.prev7 - 1) * 100) : null;
  return (
    <section class="card">
      <h2 class="card-title">Steps</h2>
      {!(log.steps ?? []).length ? <p class="muted">No steps yet. They come from the Health sync every morning.</p> : (
        <>
          <div class="facts">
            <div class="fact"><span>Today so far</span><strong>{k(st.today)}</strong><small>as of the last sync</small></div>
            <div class="fact"><span>Last 7 days, average</span><strong>{k(st.avg7)}</strong><small>{diff === null ? '' : `${diff > 0 ? '+' : ''}${diff}% on the week before`}</small></div>
            <div class="fact" style="grid-column:1/3"><span>{hasGoal ? 'Daily goal' : '4-week average'}</span><strong>{k(st.goal)}</strong><small>reached on {st.daysAtGoal7} of the last 7 days</small></div>
          </div>
          <BarChart label="Steps per day, thousands" unit="k steps" ref={st.goal !== null ? st.goal / 1000 : undefined} refLabel={hasGoal ? 'goal' : '4-wk avg'} fmt={(v) => v.toFixed(1)}
            bars={days.map((d) => ({ date: d, y: by.has(d) ? by.get(d)! / 1000 : null, cls: st.goal !== null && (by.get(d) ?? 0) >= st.goal ? 'good' : 'neutral' }))} />
          <p class="hint">Walking and everyday movement. Today's bar fills in at each sync. Set a goal in Settings above.</p>
        </>
      )}
    </section>
  );
}

function LogSheet({ s, log, update, kind: k0, row, effort, watts, onClose }: {
  s: Settings; log: BodyLog; update: (d: BodyLog) => void; kind: string; row?: CardioRow; effort?: Effort; watts: number | null; onClose: () => void;
}) {
  const fb = s.cardio.fourByFour;
  const [kind, setKind] = useState(row?.kind ?? k0);
  const [date, setDate] = useState(row?.date ?? effort?.date ?? localDate());
  const [hard, setHard] = useState(str(row?.hard_watts ?? watts));
  const [easy, setEasy] = useState(str(row?.easy_watts));
  const defMin = fb.warmupMin + fb.intervals * fb.hardMin + (fb.intervals - 1) * fb.easyMin + fb.cooldownMin;
  const [minutes, setMinutes] = useState(str(row?.minutes ?? (k0 === '4x4' ? defMin : null)));
  const [avg, setAvg] = useState(str(row?.hr_avg));
  const [note, setNote] = useState(row?.note ?? '');
  const init: Interval[] = row?.kind === '4x4' && row.intervals.length ? row.intervals
    : [...Array(Math.max(fb.intervals, effort?.peaks.length ?? 0)).keys()].map((i) => ({ n: i + 1, watts: null, peak_hr: effort?.peaks[i] ?? null, arm_help: false }));
  const [ivs, setIvs] = useState(init.map((i) => ({ ...i, done: !effort || i.peak_hr !== null, hr: str(i.peak_hr) })));
  const [reps, setReps] = useState(row?.kind === 'sprint' ? row.intervals.length : sprintReps(log.cardio, localDate(), s.cardio.sprint));
  const setIv = (n: number, ch: Partial<(typeof ivs)[number]>) => setIvs(ivs.map((x) => (x.n === n ? { ...x, ...ch } : x)));

  function submit() {
    const hw = num(hard);
    const intervals: Interval[] = kind === '4x4'
      ? ivs.filter((x) => x.done).map((x) => ({ n: x.n, watts: hw, peak_hr: num(x.hr), arm_help: x.arm_help }))
      : kind === 'sprint' ? [...Array(reps).keys()].map((i) => ({ n: i + 1, watts: null, peak_hr: null, arm_help: false })) : [];
    const peaks = intervals.map((i) => i.peak_hr ?? 0);
    const fields = {
      date, kind, minutes: num(minutes), hard_watts: kind === '4x4' ? hw : null, easy_watts: kind === '4x4' ? num(easy) : null,
      intervals, hr_avg: num(avg) ? Math.round(num(avg)!) : null, hr_peak: Math.max(0, ...peaks) || (row?.hr_peak ?? null), note: note.trim() || null,
    };
    if (row) {
      patch('cardio_sessions', row.id, fields);
      update({ ...log, cardio: log.cardio.map((x) => (x.id === row.id ? { ...x, ...fields } as CardioRow : x)) });
    } else {
      const r = { id: uuid(), ...fields, source: effort ? 'health' : 'app', started_at: effort?.startedAt ?? null, ended_at: effort?.endedAt ?? null, health_ref: effort?.ref ?? null, session_id: null };
      save('cardio_sessions', r);
      update({ ...log, cardio: [...log.cardio, r as CardioRow].sort((a, b) => a.date.localeCompare(b.date)) });
    }
    onClose();
  }

  return (
    <Sheet title={row ? 'Edit cardio' : kind === '4x4' ? 'Log 4x4' : 'Log cardio'} onClose={onClose} closeLabel="Cancel" full>
      <div class="form">
        {!row && kind !== '4x4' && (
          <div class="segmented small-seg">
            {(['easy', 'sprint', 'other'] as const).map((x) => <button class={kind === x ? 'seg on' : 'seg'} onClick={() => setKind(x)}>{KIND[x]}</button>)}
          </div>
        )}
        <div class="row-gap">
          <label>Date<input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></label>
          <label>Minutes<input type="text" inputMode="decimal" value={minutes} onInput={(e) => setMinutes((e.target as HTMLInputElement).value)} /></label>
        </div>
        {kind === '4x4' && (
          <>
            <div class="row-gap">
              <label>Hard watts<input type="text" inputMode="decimal" value={hard} onInput={(e) => setHard((e.target as HTMLInputElement).value)} /></label>
              <label>Easy watts<input type="text" inputMode="decimal" value={easy} onInput={(e) => setEasy((e.target as HTMLInputElement).value)} /></label>
            </div>
            <p class="note">Each interval: peak HR near its end, and whether your arms helped push.</p>
            {ivs.map((x) => (
              <div class={'interval-row' + (x.done ? '' : ' off')}>
                <strong>{x.n}</strong>
                <input type="text" inputMode="numeric" placeholder="peak HR" aria-label={`Peak HR interval ${x.n}`} value={x.hr} disabled={!x.done} onInput={(e) => setIv(x.n, { hr: (e.target as HTMLInputElement).value })} />
                <button class={x.arm_help ? 'toggle on' : 'toggle'} aria-pressed={x.arm_help} disabled={!x.done} onClick={() => setIv(x.n, { arm_help: !x.arm_help })}>Arm help</button>
                <button class={x.done ? 'toggle on' : 'toggle'} aria-pressed={x.done} onClick={() => setIv(x.n, { done: !x.done })}>{x.done ? 'Done' : 'Not done'}</button>
              </div>
            ))}
          </>
        )}
        {kind === 'sprint' && (
          <label class="tape-row"><span>Sprints done <small class="muted">{s.cardio.sprint.seconds} s each</small></span>
            <input type="text" inputMode="numeric" value={String(reps)} onInput={(e) => setReps(Math.max(0, Math.min(20, Math.round(Number((e.target as HTMLInputElement).value) || 0))))} />
          </label>
        )}
        <label>Average HR<input type="text" inputMode="numeric" value={avg} onInput={(e) => setAvg((e.target as HTMLInputElement).value)} /></label>
        <label>Note<input type="text" value={note} onInput={(e) => setNote((e.target as HTMLInputElement).value)} /></label>
        <button class="primary" disabled={!date || (kind === '4x4' && !num(hard))} onClick={submit}>Save</button>
        {kind === '4x4' && <p class="hint">Clean (all intervals, no arm help) means +{fb.wattsStep} W next time.</p>}
      </div>
    </Sheet>
  );
}

function Vo2Sheet({ log, update, onClose }: { log: BodyLog; update: (d: BodyLog) => void; onClose: () => void }) {
  const [date, setDate] = useState(localDate());
  const [val, setVal] = useState('');
  const v = num(val);
  function submit() {
    const ex = log.vo2.find((x) => x.date === date);
    if (ex) {
      patch('vo2max', ex.id, { value: v, exact: true, source: 'manual' });
      update({ ...log, vo2: log.vo2.map((x) => (x.id === ex.id ? { ...x, value: v!, exact: true, source: 'manual' } : x)) });
    } else {
      const r = { id: uuid(), date, value: v!, exact: true, source: 'manual' };
      save('vo2max', r);
      update({ ...log, vo2: [...log.vo2, r].sort((a, b) => a.date.localeCompare(b.date)) });
    }
    onClose();
  }
  return (
    <Sheet title="VO2max reading" onClose={onClose} closeLabel="Cancel">
      <div class="form">
        <div class="row-gap">
          <label>Date<input type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></label>
          <label>mL/kg/min<input type="text" inputMode="decimal" value={val} onInput={(e) => setVal((e.target as HTMLInputElement).value)} /></label>
        </div>
        {log.vo2.some((x) => x.date === date) && <p class="note">This replaces the reading on that date.</p>}
        <button class="primary" disabled={!v || v >= 100} onClick={submit}>Save</button>
      </div>
    </Sheet>
  );
}

function CfgSheet({ cfg, hasHistory, onSave, onClose }: { cfg: Cfg; hasHistory: boolean; onSave: (c: Cfg) => void; onClose: () => void }) {
  const fb = cfg.fourByFour, sp = cfg.sprint;
  const [start, setStart] = useState(str(fb.startWatts));
  const [step, setStep] = useState(str(fb.wattsStep));
  const [lo, setLo] = useState(str(fb.hrBand?.min));
  const [hi, setHi] = useState(str(fb.hrBand?.max));
  const [on, setOn] = useState(sp.enabled);
  const [goal, setGoal] = useState(str(cfg.steps.dailyGoal));
  const [err, setErr] = useState('');
  async function submit() {
    const band = num(lo) && num(hi) ? { min: num(lo)!, max: num(hi)! } : null;
    const g = num(goal) ? Math.round(num(goal)!) : null;
    const next: Cfg = { fourByFour: { ...fb, startWatts: num(start), wattsStep: num(step) ?? fb.wattsStep, hrBand: band }, sprint: { ...sp, enabled: on }, steps: { dailyGoal: g } };
    try {
      await saveSettings({ cardio: { fourByFour: { startWatts: next.fourByFour.startWatts, wattsStep: next.fourByFour.wattsStep, hrBand: band }, sprint: { enabled: on }, steps: { dailyGoal: g } } });
      onSave(next);
      onClose();
    } catch (e) { setErr(navigator.onLine ? (e as Error).message : 'Needs a connection.'); }
  }
  return (
    <Sheet title="Cardio settings" onClose={onClose} closeLabel="Cancel">
      <div class="form">
        <div class="row-gap">
          <label>Start watts<input type="text" inputMode="decimal" value={start} onInput={(e) => setStart((e.target as HTMLInputElement).value)} /></label>
          <label>Step, W<input type="text" inputMode="decimal" value={step} onInput={(e) => setStep((e.target as HTMLInputElement).value)} /></label>
        </div>
        {hasHistory && <p class="note">Start watts only count before your first 4x4; after that the app goes from your last one.</p>}
        <div class="row-gap">
          <label>Peak HR from<input type="text" inputMode="numeric" value={lo} onInput={(e) => setLo((e.target as HTMLInputElement).value)} /></label>
          <label>to<input type="text" inputMode="numeric" value={hi} onInput={(e) => setHi((e.target as HTMLInputElement).value)} /></label>
        </div>
        <Switch label="Sprint finisher" hint={`after ${sp.afterDays.join(' and ')}, ${sp.startReps} to ${sp.maxReps} × ${sp.seconds} s`} checked={on} onChange={setOn} />
        <label>Daily steps goal<input type="text" inputMode="numeric" placeholder="none: compare with my 4-week average" value={goal} onInput={(e) => setGoal((e.target as HTMLInputElement).value)} /></label>
        {err && <p class="note">{err}</p>}
        <button class="primary" onClick={submit}>Save</button>
      </div>
    </Sheet>
  );
}
