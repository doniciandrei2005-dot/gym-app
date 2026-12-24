// Cardio tab: this week's rides around your lifting, the interval timer, the weekly score, fitness trends,
// steps, history and settings.
import { takeQuick } from '../lib/quick';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { useSettings, saveSettings } from '../lib/settings';
import { useBodyLog, type BodyLog, type Cardio as CardioRow } from '../data/bodylog';
import { useTraining, type TrainingData } from '../data/training';
import { useBody, type BodyData } from '../data/body';
import { loadWorkouts, loadRestHr, type Workout } from '../data/strain';
import { cardioPlanFor, workoutOf, hrOf, maxHrOf, restHr, storeRestHr, ageOf } from '../data/cardioplan';
import { save, patch, softDelete } from '../data/outbox';
import { nextWatts, nextShortWatts, hrCheck, clash, sprintReps, vo2Trend, last4x4, isClean, isHardKind, stepsSummary } from '../rules/cardio';
import { zoneMinutes, zoneEdges, readIntervals, findIntervals, wattsPerBeat, efficiencyTrend, checkVo2max, checkWatts, checkDue, sessionPoints, weekScore, effortOf, hrMaxForAge } from '../rules/cardiofit';
import { timerSteps, totalSec, countsAs, SHORT, GOALS, BUILD_WEEKS, type Goal } from '../rules/cardioplan';
import { restOf } from '../rules/strain';
import { weekStart } from '../rules/stats';
import { addDays, localDate, fmtDay, uuid } from '../lib/dates';
import { Sheet, Switch, Loading } from './ui';
import { LineChart, BarChart } from './stats/charts';
import { Ride, savedRide, startRide, type RideState } from './cardio/Ride';
import { LogSheet, KIND, num, str, type FormSpec } from './cardio/LogSheet';

type Cfg = Settings['cardio'];
const WD = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function Cardio() {
  const s0 = useSettings();
  const [log, err, update] = useBodyLog();
  const [t] = useTraining();
  const [b] = useBody();
  const [cfg, setCfg] = useState<{ cardio: Cfg; hrMax: number | null } | null>(null);
  if (!s0 || !log) return <Loading err={err} />;
  if (!log.ready) return <section class="card empty">Cardio appears once the database update (0008) has been run.</section>;
  const s: Settings = cfg ? { ...s0, cardio: cfg.cardio, profile: { ...s0.profile, hrMax: cfg.hrMax } } : s0;
  return <CardioView s={s} log={log} err={err} update={update} t={t} b={b} onCfg={(cardio, hrMax) => setCfg({ cardio, hrMax })} />;
}

/** Your weight on a day: the weigh-in closest to it within 30 days. */
function weightOn(b: BodyData | null, date: string): number | null {
  const gap = (d: string) => Math.abs(Date.parse(d) - Date.parse(date)) / 864e5;
  const xs = (b?.weighIns ?? []).filter((w) => gap(w.date) <= 30).sort((p, q) => gap(p.date) - gap(q.date));
  return xs[0]?.weight_kg ?? null;
}

function CardioView({ s, log, err, update, t, b, onCfg }: {
  s: Settings; log: BodyLog; err: string; update: (d: BodyLog) => void; t: TrainingData | null; b: BodyData | null; onCfg: (c: Cfg, hrMax: number | null) => void;
}) {
  const today = localDate();
  const fb = s.cardio.fourByFour, sp = s.cardio.sprint, sex = s.profile.sex;
  const sessions = t?.sessions ?? [];
  const [form, setForm] = useState<FormSpec | null>(() => takeQuick('cardio') ? { kind: 'easy' } : null);
  const [ride, setRide] = useState<RideState | null>(savedRide);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [rest, setRest] = useState(restHr);
  const [mode, setMode] = useState<'4x4' | 'short'>('4x4');
  const [withCheck, setWithCheck] = useState(false);
  const [sel, setSel] = useState<CardioRow | null>(null);
  const [vo2Open, setVo2Open] = useState(false);
  const [cfgOpen, setCfgOpen] = useState(false);
  const [all, setAll] = useState(false);

  const monday = weekStart(today);
  useEffect(() => {
    loadWorkouts(addDays(monday, -29)).then(setWorkouts).catch(() => {});
    loadRestHr(addDays(today, -30)).then((xs) => { if (xs.length) { const v = restOf(xs); storeRestHr(v); setRest(v); } }).catch(() => {});
  }, []);
  const max = maxHrOf(s, log.cardio);
  const plan = useMemo(() => cardioPlanFor(s, t, b, log), [s, t, b, log, rest]);
  const nw = nextWatts(log.cardio, fb, today), ns = nextShortWatts(log.cardio, fb, SHORT.sets);
  const cur = mode === 'short' ? ns : nw;

  /** Intervals of a ride from its Watch readings: at the timer's times, else found in the readings. */
  const watchIntervals = (c: CardioRow) => {
    const hr = hrOf(workoutOf(c, workouts));
    if (!hr.length) return null;
    const timed = c.intervals.filter((i) => i.from && i.to).map((i) => ({ from: i.from!, to: i.to! }));
    const win = timed.length && timed.length === c.intervals.length ? timed
      : c.kind === 'short' ? findIntervals(hr, SHORT.sets, (SHORT.reps * 45 - 15) / 60, SHORT.restMin) : findIntervals(hr, fb.intervals, fb.hardMin, fb.easyMin);
    return win ? readIntervals(hr, win) : null;
  };

  // Once the Watch workout has arrived, fill the empty peaks of a logged ride and the heart rate of a bike check.
  useEffect(() => {
    if (!workouts.length) return;
    let changed = false;
    const cardio = log.cardio.map((c) => {
      if (isHardKind(c.kind) && c.intervals.length && c.intervals.some((i) => i.peak_hr === null)) {
        const w = watchIntervals(c);
        if (!w || w.length !== c.intervals.length) return c;
        const intervals = c.intervals.map((i, k) => (i.peak_hr === null ? { ...i, peak_hr: w[k].peak } : i));
        patch('cardio_sessions', c.id, { intervals }); changed = true;
        return { ...c, intervals };
      }
      if (c.kind === 'check' && c.hr_avg === null && c.started_at && c.ended_at) {
        const to = Date.parse(c.ended_at);
        const xs = hrOf(workoutOf(c, workouts)).filter((x) => x.t > to - 120000 && x.t <= to).map((x) => x.v);
        if (!xs.length) return c;
        const hr_avg = Math.round(xs.reduce((p, q) => p + q, 0) / xs.length);
        patch('cardio_sessions', c.id, { hr_avg }); changed = true;
        return { ...c, hr_avg };
      }
      return c;
    });
    if (changed) update({ ...log, cardio });
  }, [workouts, log.cardio]);

  // Watch rides that look like a 4x4 but are saved as a plain ride.
  const found = useMemo(() => log.cardio.filter((c) => c.source === 'health' && c.kind === 'easy' && c.modality === 'bike' && c.date >= addDays(today, -21)
    && !log.cardio.some((o) => o.id !== c.id && isHardKind(o.kind) && o.date === c.date))
    .flatMap((c) => { const w = watchIntervals(c); return w && w.length === fb.intervals ? [{ c, w }] : []; }), [workouts, log.cardio]);

  const due = checkDue(log.cardio, today);
  const kg = weightOn(b, today);
  const cw = checkWatts(log.cardio, kg, max, rest, sex);
  const steps = timerSteps(mode, fb, cur.watts, due && withCheck ? cw : null);
  const v = vo2Trend(log.vo2);
  const st = stepsSummary(log.steps ?? [], today, s.cardio.steps.dailyGoal);

  const notes: string[] = [];
  const last = last4x4(log.cardio);
  if (last && !isClean(last, fb) && hrCheck(last, fb) === 'high') notes.push(`Peak HR went over ${fb.hrBand!.max} in the last interval: keep the watts, ease the cadence if you fade.`);
  const clashes = log.cardio.filter((c) => c.date >= addDays(today, -28) && clash(c, sessions, fb));
  if (clashes.length) notes.push(clashes.length > 1 ? `${clashes.length} of your hard rides in the last 4 weeks were on or the day before legs: move them to keep legs fresh.` : 'One hard ride in the last 4 weeks was on or the day before legs.');
  if (s.cardio.goal === 'build' && s.cardio.goalSince && today >= addDays(s.cardio.goalSince, BUILD_WEEKS * 7)) notes.push(`${BUILD_WEEKS} weeks of building are done. Switch the goal back to Hold in Settings when you want more room for lifting.`);
  if (st.avg7 !== null && st.prev7 !== null && st.avg7 < st.prev7 * 0.85) notes.push(`Steps are down ${Math.round((1 - st.avg7 / st.prev7) * 100)}% on the week before (${st.avg7.toLocaleString('en-GB')} a day): add a walk after meals.`);
  else if (st.avg7 !== null && st.goal !== null && s.cardio.steps.dailyGoal !== null && st.avg7 < st.goal) notes.push(`Steps average ${st.avg7.toLocaleString('en-GB')}, under your ${st.goal.toLocaleString('en-GB')} goal.`);

  const open = (c: CardioRow) => {
    const hr = hrOf(workoutOf(c, workouts));
    return { zones: max ? zoneMinutes(hr, max, rest) : null, iv: isHardKind(c.kind) ? watchIntervals(c) : null };
  };
  const detail = sel ? open(sel) : null;

  if (ride) {
    return <Ride ride={ride} onChange={setRide} onDiscard={() => setRide(null)}
      onFinish={(r) => { setRide(null); setForm({ kind: r.kind, ride: r }); }} />;
  }
  return (
    <>
      {err && <p class="note">{err}</p>}
      <section class={'card' + (plan?.today === 'hard' ? ' hero v-train' : '')}>
        <div class="card-head">
          <h2 class="card-title">{plan?.today === 'hard' ? 'Hard ride today' : plan?.today === 'easy' ? 'Easy ride today' : 'This week'}</h2>
          <button class="link" onClick={() => setCfgOpen(true)}>Settings</button>
        </div>
        {plan && <p class="hero-reason" style="margin-top:0">{plan.text}</p>}
        {plan && (
          <>
            <div class="cweek" role="img" aria-label={`Hard rides ${plan.done.hard} of ${plan.goal.hard}, sessions ${plan.done.total} of ${plan.goal.total}`}>
              {[...Array(7).keys()].map((i) => {
                const d = addDays(monday, i);
                const did = log.cardio.filter((c) => c.date === d).map((c) => countsAs(c, max, rest)).filter(Boolean).sort((a) => (a === 'hard' ? -1 : 1))[0] ?? null;
                const p = plan.days.find((x) => x.date === d)?.ride ?? null;
                return <span class={`cday${d === today ? ' now' : ''}${did ? ' did ' + did : p ? ' plan ' + p : ''}`}><small>{WD[i]}</small><b>{did ? '✓' : ''}</b><small>{did ?? p ?? ''}</small></span>;
              })}
            </div>
            <p class="hint">Hard rides {plan.done.hard} of {plan.goal.hard}, sessions {plan.done.total} of {plan.goal.total}. ✓ is done, outlined is planned.</p>
          </>
        )}
        <div class="segmented small-seg">
          <button class={mode === '4x4' ? 'seg on' : 'seg'} onClick={() => setMode('4x4')}>4x4</button>
          <button class={mode === 'short' ? 'seg on' : 'seg'} onClick={() => setMode('short')}>30/15 (to try)</button>
        </div>
        {cur.watts !== null ? (
          <p class="plan-line">
            {mode === '4x4'
              ? <>{fb.intervals} × {fb.hardMin} min at <strong>{cur.watts} W</strong>{fb.hrBand ? `, peak HR ${fb.hrBand.min}-${fb.hrBand.max}` : ''}, {fb.easyMin} min easy between.</>
              : <>{SHORT.sets} sets of {SHORT.reps} × {SHORT.hardSec} s at <strong>{cur.watts} W</strong> with {SHORT.easySec} s easy, {SHORT.restMin} min between sets.</>}
            {' '}About {Math.round(totalSec(steps) / 60)} min with warm-up and cool-down. <span class="muted">{cur.reason}.</span>
          </p>
        ) : <p class="note">Set your start watts in Settings to get a plan.</p>}
        {due && <Switch label="Add the monthly bike check" hint={`6 steady min at ${cw} W in the warm-up, for a VO2max estimate`} checked={withCheck} onChange={setWithCheck} />}
        <div class="row-gap ride-go">
          <button class="primary" disabled={cur.watts === null} onClick={() => setRide(startRide(mode, cur.watts, due && withCheck ? cw : null, steps))}>Start ride</button>
          <button class="secondary" onClick={() => setForm({ kind: plan?.today === 'easy' ? 'easy' : mode })}>Log by hand</button>
        </div>
      </section>

      {found.length > 0 && (
        <section class="card">
          <h2 class="card-title">Was this a 4x4?</h2>
          {found.map(({ c, w }) => (
            <div class="list-row">
              <span><strong>Ride</strong> <span class="muted">{fmtDay(c.date)}</span>
                <small class="muted block">{w.length} intervals, peaks {w.map((x) => x.peak).join('/')}</small>
              </span>
              <button class="primary pill" onClick={() => setForm({ kind: '4x4', row: c, found: w })}>Add watts</button>
            </div>
          ))}
          <p class="hint">Your Watch's heart rate has the shape of a 4x4.</p>
        </section>
      )}

      {notes.length > 0 && <section class="card"><h2 class="card-title">Good to know</h2><ul class="facts-list">{notes.map((r) => <li>{r}</li>)}</ul></section>}

      <Score log={log} workouts={workouts} max={max} rest={rest} sex={sex} monday={monday} plan={plan} />
      <Fitness log={log} fb={fb} v={v} b={b} max={max} rest={rest} sex={sex} onAdd={() => setVo2Open(true)} />
      <Steps log={log} today={today} st={st} hasGoal={s.cardio.steps.dailyGoal !== null} />

      <section class="card">
        <h2 class="card-title">History</h2>
        {[...log.cardio].reverse().slice(0, all ? 200 : 8).map((c) => {
          const cl = clash(c, sessions, fb);
          const eff = !isHardKind(c.kind) && c.kind !== 'sprint' && c.kind !== 'check' && c.hr_avg && max ? effortOf(c.hr_avg, max, rest) : null;
          return (
            <button class="list-row" onClick={() => setSel(c)}>
              <span><strong>{title(c)}</strong> <span class="muted">{fmtDay(c.date)}</span>
                <small class="muted block">{line(c)}</small>
              </span>
              <span class="badges">
                {eff && <span class="badge">{eff}</span>}
                {c.kind === '4x4' && (isClean(c, fb) ? <span class="badge ok">clean</span> : <span class="badge">held</span>)}
                {cl && <span class="badge warn">{cl}</span>}
              </span>
            </button>
          );
        })}
        {!log.cardio.length && <p class="muted">Nothing logged yet.</p>}
        {log.cardio.length > 8 && <button class="link" onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show all'}</button>}
        {sp.enabled && <p class="hint">Sprint finisher after {sp.afterDays.join(' or ')}: {sprintReps(sp)} × {sp.seconds} s. It shows on the session summary.</p>}
      </section>

      {form && <LogSheet s={s} log={log} update={update} spec={form} watts={{ '4x4': nw.watts, short: ns.watts }} onClose={() => setForm(null)} />}
      {sel && detail && (
        <Sheet title={`${title(sel)}, ${fmtDay(sel.date, false)}`} onClose={() => setSel(null)}>
          <p>{line(sel)}</p>
          {detail.zones && <Zones z={detail.zones} max={max!} rest={rest} />}
          {sel.intervals.length > 0 && isHardKind(sel.kind) && (
            <table class="tape-table">
              <thead><tr><th>#</th><th>W</th><th>peak HR</th><th>drop, 1 min</th><th>arm help</th></tr></thead>
              <tbody>{sel.intervals.map((i, k) => <tr><td>{i.n}</td><td>{i.watts ?? sel.hard_watts ?? '–'}</td><td>{i.peak_hr ?? '–'}</td>
                <td>{detail.iv && detail.iv.length === sel.intervals.length && detail.iv[k].drop !== null ? detail.iv[k].drop : '–'}</td><td>{i.arm_help ? 'yes' : ''}</td></tr>)}</tbody>
            </table>
          )}
          {clash(sel, sessions, fb) && <p class="note">{clash(sel, sessions, fb)}: a hard ride here takes from your legs session.</p>}
          {sel.note && sel.source !== 'health' && <p class="note">{sel.note}</p>}
          {sel.source === 'health' && sel.kind === 'easy' && sel.modality === 'bike' && <button class="link" onClick={() => { setForm({ kind: '4x4', row: sel, found: watchIntervals(sel) ?? undefined }); setSel(null); }}>This was a 4x4: add watts</button>}
          <div class="row-gap">
            {sel.kind !== 'check' && <button class="secondary" onClick={() => { setForm({ kind: sel.kind, row: sel }); setSel(null); }}>Edit</button>}
            <button class="secondary danger" onClick={() => { softDelete('cardio_sessions', sel.id); update({ ...log, cardio: log.cardio.filter((x) => x.id !== sel.id) }); setSel(null); }}>Delete</button>
          </div>
        </Sheet>
      )}
      {vo2Open && <Vo2Sheet log={log} update={update} onClose={() => setVo2Open(false)} />}
      {cfgOpen && <CfgSheet s={s} max={max} hasHistory={!!last} onSave={onCfg} onClose={() => setCfgOpen(false)} />}
    </>
  );
}

const MOD: Record<string, string> = { walk: 'Walk', run: 'Run', bike: 'Ride', row: 'Row', swim: 'Swim', elliptical: 'Elliptical', stairs: 'Stairs' };
const title = (c: CardioRow) => (c.kind === 'easy' && c.modality ? MOD[c.modality] ?? 'Cardio' : KIND[c.kind] ?? c.kind);

function line(c: CardioRow): string {
  const parts: string[] = [];
  if ((isHardKind(c.kind) || c.kind === 'check') && c.hard_watts !== null) parts.push(`${c.hard_watts} W`);
  if (isHardKind(c.kind) && c.intervals.some((i) => i.peak_hr)) parts.push('peaks ' + c.intervals.map((i) => i.peak_hr ?? '–').join('/'));
  if (c.kind === 'sprint' && c.intervals.length) parts.push(`${c.intervals.length} sprints`);
  if (c.minutes) parts.push(`${Math.round(c.minutes)} min`);
  if (c.hr_avg) parts.push(c.kind === 'check' ? `heart rate ${c.hr_avg}` : `avg HR ${c.hr_avg}`);
  if (c.kind === 'check' && !c.hr_avg) parts.push('heart rate comes with the next Watch sync');
  if (c.source === 'health' || c.health_ref?.startsWith('hae:')) parts.push('from your Watch');
  return parts.join(', ');
}

type Z = { easy: number; moderate: number; hard: number };
function Zones({ z, max, rest }: { z: Z; max: number; rest: number }) {
  const e = zoneEdges(max, rest), sum = z.easy + z.moderate + z.hard || 1;
  return (
    <div class="zones">
      <div class="zbar" role="img" aria-label={`Easy ${Math.round(z.easy)}, moderate ${Math.round(z.moderate)}, hard ${Math.round(z.hard)} minutes`}>
        {(['easy', 'moderate', 'hard'] as const).map((k) => z[k] > 0 && <i class={k} style={{ width: `${(z[k] / sum) * 100}%` }} />)}
      </div>
      <div class="zkey"><span><i class="easy" />Easy {Math.round(z.easy)} min</span><span><i class="moderate" />Moderate {Math.round(z.moderate)}</span><span><i class="hard" />Hard {Math.round(z.hard)}</span></div>
      <p class="hint">Moderate starts at {e.moderate} bpm, hard at {e.hard} (resting {Math.round(rest)}, max {max}).</p>
    </div>
  );
}

/** This week's points against your usual, the easy/moderate/hard minutes, and what is still missing. */
function Score({ log, workouts, max, rest, sex, monday, plan }: { log: BodyLog; workouts: Workout[]; max: number | null; rest: number; sex: 'male' | 'female'; monday: string; plan: ReturnType<typeof cardioPlanFor> }) {
  const rows = useMemo(() => (!max ? [] : log.cardio.filter((c) => c.date >= addDays(monday, -28)).map((c) => {
    const hr = c.kind === 'check' ? [] : hrOf(workoutOf(c, workouts));
    const e = c.hr_avg ? effortOf(c.hr_avg, max, rest) : isHardKind(c.kind) || c.kind === 'sprint' ? 'hard' : 'easy';
    const z = c.kind === 'check' ? null : zoneMinutes(hr, max, rest) ?? { easy: 0, moderate: 0, hard: 0, [e]: c.minutes ?? 0 };
    return { date: c.date, points: sessionPoints(c, hr, max, rest, sex), z };
  })), [log.cardio, workouts, max, rest, sex, monday]);
  const weeks = [...Array(8).keys()].map((i) => addDays(monday, -7 * (7 - i)));
  const inWeek = (d: string, w: string) => d >= w && d <= addDays(w, 6);
  const bars = weeks.map((w) => ({ date: w, y: log.cardio.filter((c) => inWeek(c.date, w)).reduce((n, c) => n + (c.minutes ?? 0), 0),
    cls: (log.cardio.some((c) => isHardKind(c.kind) && inWeek(c.date, w)) ? 'good' : 'neutral') as 'good' | 'neutral', note: `week of ${fmtDay(w, false)}` }));
  const sc = weekScore(rows, monday);
  const z = rows.filter((r) => r.date >= monday && r.z).reduce((a, r) => ({ easy: a.easy + r.z!.easy, moderate: a.moderate + r.z!.moderate, hard: a.hard + r.z!.hard }), { easy: 0, moderate: 0, hard: 0 });
  const missing = !plan ? '' : plan.done.hard < plan.goal.hard ? 'Still missing: a hard ride.' : plan.done.total < plan.goal.total ? 'Still missing: one more session, easy is fine.' : 'You have what your goal asks for.';
  return (
    <section class="card">
      <h2 class="card-title">Weekly score</h2>
      {max ? (
        <>
          <div class="facts">
            <div class="fact"><span>This week</span><strong>{sc.now}</strong><small>points so far</small></div>
            <div class="fact"><span>Your usual week</span><strong>{sc.usual ?? '–'}</strong><small>{sc.usual === null ? 'after 2 weeks of cardio' : 'average of the last 4'}</small></div>
          </div>
          {z.easy + z.moderate + z.hard > 0 && <Zones z={z} max={max} rest={rest} />}
          <p class="note">{missing}</p>
        </>
      ) : <p class="note">Add your birth year in Settings › Your numbers › About you to get points and zones.</p>}
      <BarChart label="Cardio minutes per week" unit="min" bars={bars} />
      <p class="hint">Points come from minutes and heart rate, and hard minutes count far more. Green weeks had a hard ride.</p>
    </section>
  );
}

type View = 'watts' | 'beat' | 'check' | 'vo2';
function Fitness({ log, fb, v, b, max, rest, sex, onAdd }: { log: BodyLog; fb: Cfg['fourByFour']; v: ReturnType<typeof vo2Trend>; b: BodyData | null; max: number | null; rest: number; sex: 'male' | 'female'; onAdd: () => void }) {
  const [view, setView] = useState<View>('watts');
  const eff = useMemo(() => wattsPerBeat(log.cardio), [log.cardio]);
  const tr = efficiencyTrend(eff);
  const e = eff[eff.length - 1];
  const checks = log.cardio.filter((c) => c.kind === 'check' && c.hard_watts).map((c) => {
    const kg = weightOn(b, c.date);
    return { c, vo2: c.hr_avg && kg && max ? checkVo2max(c.hard_watts!, c.hr_avg, kg, max, rest, sex) : null };
  });
  const lastCheck = checks[checks.length - 1];
  return (
    <section class="card fit">
      <h2 class="card-title">Getting fitter?</h2>
      <div class="segmented small-seg">
        {([['watts', 'Watts'], ['beat', 'Per beat'], ['check', 'Bike check'], ['vo2', 'VO2max']] as [View, string][]).map(([k, l]) => <button class={view === k ? 'seg on' : 'seg'} onClick={() => setView(k)}>{l}</button>)}
      </div>
      {view === 'watts' && (
        <>
          <LineChart label="4x4 hard watts" unit="W" fmt={(x) => String(Math.round(x))}
            dots={log.cardio.filter((c) => c.kind === '4x4' && c.hard_watts !== null).map((c) => ({ date: c.date, y: c.hard_watts!, hollow: !isClean(c, fb), note: isClean(c, fb) ? 'clean' : 'not clean' }))} />
          <p class="hint">Hollow dots: not clean (arm help or an interval short).</p>
        </>
      )}
      {view === 'beat' && (
        <>
          {e ? (
            <div class="facts">
              <div class="fact"><span>Watts per heartbeat</span><strong>{e.wpb.toFixed(2)}</strong><small>{fmtDay(e.date, false)}</small></div>
              <div class="fact"><span>Climb, first to last</span><strong>{e.climb > 0 ? '+' : ''}{e.climb}</strong><small>bpm, lower is better</small></div>
            </div>
          ) : <p class="muted">Needs a 4x4 with a peak heart rate on every interval.</p>}
          <LineChart label="Watts per heartbeat" unit="W per bpm" fmt={(x) => x.toFixed(2)} trend={eff.length >= 4} summary={false} dots={eff.map((x) => ({ date: x.date, y: x.wpb }))} />
          <p class="note">{'need' in tr ? `A trend shows after ${tr.need} more 4x4${tr.need === 1 ? '' : 's'}.` : tr.dir === 'flat' ? `No clear change (${tr.pct > 0 ? '+' : ''}${tr.pct}%).` : `${tr.dir === 'up' ? 'Fitter' : 'Lower'}: ${tr.pct > 0 ? '+' : ''}${tr.pct}% against your earlier rides.`}</p>
          <p class="hint">Hard watts ÷ average peak heart rate. Heart rate varies about 3% from day to day, so smaller changes don't count.</p>
        </>
      )}
      {view === 'check' && (
        <>
          {lastCheck ? (
            <div class="facts">
              <div class="fact"><span>VO2max estimate</span><strong>{lastCheck.vo2 ?? '–'}</strong><small>{fmtDay(lastCheck.c.date, false)}</small></div>
              <div class="fact"><span>Heart rate at {lastCheck.c.hard_watts} W</span><strong>{lastCheck.c.hr_avg ?? '–'}</strong><small>lower next time = fitter</small></div>
            </div>
          ) : <p class="note">No check yet. Switch it on above before a ride: it adds 6 steady minutes to the warm-up.</p>}
          {lastCheck && lastCheck.c.hr_avg && lastCheck.vo2 === null && <p class="note">No estimate: heart rate was too low or too high for this formula, or a weigh-in is missing.</p>}
          <LineChart label="Bike check VO2max" unit="mL/kg/min" dots={checks.filter((x) => x.vo2 !== null).map((x) => ({ date: x.c.date, y: x.vo2! }))} />
          <p class="hint">It can be about 4 points off, more if your real max heart rate differs. The direction over months is what counts.</p>
        </>
      )}
      {view === 'vo2' && (
        <>
          {v.latest ? (
            <div class="facts">
              <div class="fact"><span>Latest, {fmtDay(v.latest.date, false)}</span><strong>{v.latest.value}</strong><small>mL/kg/min</small></div>
              <div class="fact"><span>Change</span><strong>{v.change === null ? '–' : (v.change > 0 ? '+' : '') + v.change}</strong><small>{v.since ? `since ${fmtDay(v.since, false)}` : ''}</small></div>
            </div>
          ) : <p class="muted">No readings yet.</p>}
          <LineChart label="VO2max" unit="mL/kg/min" dots={log.vo2.map((x) => ({ date: x.date, y: x.value, hollow: !x.exact, note: x.exact ? undefined : 'read off a chart' }))} />
          <p class="hint">From the Watch. It moves slowly: look at months, not weeks. <button class="link" onClick={onAdd}>Add reading</button></p>
        </>
      )}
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

function CfgSheet({ s, max, hasHistory, onSave, onClose }: { s: Settings; max: number | null; hasHistory: boolean; onSave: (c: Cfg, hrMax: number | null) => void; onClose: () => void }) {
  const cfg = s.cardio, fb = cfg.fourByFour, sp = cfg.sprint, age = ageOf(s);
  const [goal, setGoal] = useState<Goal>(cfg.goal);
  const [start, setStart] = useState(str(fb.startWatts));
  const [step, setStep] = useState(str(fb.wattsStep));
  const [lo, setLo] = useState(str(fb.hrBand?.min));
  const [hi, setHi] = useState(str(fb.hrBand?.max));
  const [hm, setHm] = useState(str(s.profile.hrMax));
  const [on, setOn] = useState(sp.enabled);
  const [stepsGoal, setStepsGoal] = useState(str(cfg.steps.dailyGoal));
  const [err, setErr] = useState('');
  async function submit() {
    const band = num(lo) && num(hi) ? { min: num(lo)!, max: num(hi)! } : null;
    const g = num(stepsGoal) ? Math.round(num(stepsGoal)!) : null;
    const hrMax = num(hm) ? Math.round(num(hm)!) : null;
    if (hrMax !== null && (hrMax < 120 || hrMax > 230)) return setErr('Max heart rate should be between 120 and 230.');
    const goalSince = goal === cfg.goal ? cfg.goalSince : localDate();
    const next: Cfg = { goal, goalSince, fourByFour: { ...fb, startWatts: num(start), wattsStep: num(step) ?? fb.wattsStep, hrBand: band }, sprint: { ...sp, enabled: on }, steps: { dailyGoal: g } };
    try {
      await saveSettings({ profile: { hrMax }, cardio: { goal, goalSince, fourByFour: { startWatts: next.fourByFour.startWatts, wattsStep: next.fourByFour.wattsStep, hrBand: band }, sprint: { enabled: on }, steps: { dailyGoal: g } } });
      onSave(next, hrMax);
      onClose();
    } catch (e) { setErr(navigator.onLine ? (e as Error).message : 'Needs a connection.'); }
  }
  const val = (set: (v: string) => void) => (e: Event) => set((e.target as HTMLInputElement).value);
  return (
    <Sheet title="Cardio settings" onClose={onClose} closeLabel="Cancel">
      <div class="form">
        <div class="segmented small-seg">
          {(['hold', 'build'] as Goal[]).map((g) => <button class={goal === g ? 'seg on' : 'seg'} onClick={() => setGoal(g)}>{g === 'hold' ? 'Hold fitness' : 'Build fitness'}</button>)}
        </div>
        <p class="note">{GOALS[goal].total} sessions a week, {GOALS[goal].hard} of them hard{goal === 'build' ? `, for ${BUILD_WEEKS} weeks` : ''}.</p>
        <div class="row-gap">
          <label>Start watts<input type="text" inputMode="decimal" value={start} onInput={val(setStart)} /></label>
          <label>Step, W<input type="text" inputMode="decimal" value={step} onInput={val(setStep)} /></label>
        </div>
        {hasHistory && <p class="note">Start watts only count before your first 4x4; after that the app goes from your last one.</p>}
        <div class="row-gap">
          <label>Peak HR from<input type="text" inputMode="numeric" value={lo} onInput={val(setLo)} /></label>
          <label>to<input type="text" inputMode="numeric" value={hi} onInput={val(setHi)} /></label>
        </div>
        {max && <p class="note">The 4x4 studies used 90-95% of max heart rate: {Math.round(max * 0.9)}-{Math.round(max * 0.95)} for a max of {max}.</p>}
        <label>Max heart rate, if you have measured it<input type="text" inputMode="numeric" placeholder={age ? `${max ?? hrMaxForAge(age)} from your age and readings` : 'set your birth year'} value={hm} onInput={val(setHm)} /></label>
        <Switch label="Sprint finisher" hint={`after ${sp.afterDays.join(' and ')}, ${sprintReps(sp)} × ${sp.seconds} s`} checked={on} onChange={setOn} />
        <label>Daily steps goal<input type="text" inputMode="numeric" placeholder="none: compare with my 4-week average" value={stepsGoal} onInput={val(setStepsGoal)} /></label>
        {err && <p class="note">{err}</p>}
        <button class="primary" onClick={submit}>Save</button>
      </div>
    </Sheet>
  );
}
