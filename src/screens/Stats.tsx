import { scoreBand } from './ScoreBar';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { useTraining, bodyweightToday, type TrainingData } from '../data/training';
import { useBody, type BodyData } from '../data/body';
import { byExercise } from '../data/stats';
import { buildModel } from '../data/model';
import { useBodyLog } from '../data/bodylog';
import { weekText } from '../data/week';
import { series, change, stallStatus, sessionE1rm, weeklySets, weekStart, muscleWeights, type Point } from '../rules/stats';
import { flagWeighIns, cleanAverage, trend, clean } from '../rules/weight';
import { verdictFor } from '../rules/recovery';
import { addDays, localDate, fmtDay } from '../lib/dates';
import type { Settings } from '../config/defaults';
import type { Exercise } from '../rules/types';
import { Info, Loading } from './ui';
import { LineChart, BarChart } from './stats/charts';
import { goalRate } from '../rules/links3';
import { goalDate } from '../rules/balance';
import { tagEffects } from '../rules/tags';
import { sleepConsistency } from '../rules/habits5';
import { eveningMinutes, clockMinutes } from '../rules/sleep';
import { MuscleFigure } from './stats/figure';
import { muscleLevel } from '../rules/game';
import { NutritionStats } from './stats/nutrition';
import { WeekScorecard } from './stats/scorecard';
import { Movers, RANGES, Scoreboard, TopicMetrics, savePins } from './stats/metrics';
import { useMetrics, DEFAULT_PINS } from '../data/metrics';
import { go, takeTopic } from '../lib/route';

type Tab = 'overview' | 'Training' | 'Body' | 'Food' | 'Recovery' | 'Cardio';
const TABS: [Tab, string][] = [['overview', 'Overview'], ['Training', 'Training'], ['Body', 'Body'], ['Food', 'Food'], ['Recovery', 'Recovery'], ['Cardio', 'Cardio']];
const pctText = (p: number) => `${p > 0 ? '+' : ''}${(p * 100).toFixed(1)}%`;

export function Stats() {
  const s = useSettings();
  const [t, err] = useTraining();
  const [b] = useBody();
  if (!s || !t) return <Loading err={err} />;
  return <StatsView s={s} t={t} b={b} />;
}

/** Overview: your numbers big, the biggest moves, last week. Then one tab per topic: every
 *  number first, its charts under it. */
function StatsView({ s, t, b }: { s: Settings; t: TrainingData; b: BodyData | null }) {
  const [tab, setTab] = useState<Tab>(() => (takeTopic() as Tab | null) ?? 'overview');
  const [days, setDays] = useState(28);
  const [pins, setP] = useState(s.stats?.pins?.length ? s.stats.pins : DEFAULT_PINS);
  const setPins = (p: string[]) => { setP(p); savePins(p); };
  const ms = useMetrics(s, t, b);
  return (
    <>
      <div class="stats-pick">
        <select aria-label="Topic" value={tab} onChange={(e) => setTab((e.target as HTMLSelectElement).value as Tab)}>
          {TABS.map(([k, l]) => <option value={k}>{l}</option>)}
        </select>
        <select aria-label="Compare with" value={String(days)} onChange={(e) => setDays(Number((e.target as HTMLSelectElement).value))}>
          {RANGES.map(([l, n]) => <option value={String(n)}>Last {l}</option>)}
        </select>
      </div>
      {tab === 'overview' ? (
        <>
          <Scoreboard ms={ms} pins={pins} setPins={setPins} days={days} />
          <Movers ms={ms} />
          <WeekScorecard s={s} b={b} t={t} />
          <section class="card"><div class="row-between"><div><strong>Stats lab</strong><p class="muted small">Compare two numbers, build your own dashboards and see which links hold up.</p></div><button class="primary pill" onClick={() => go('lab')}>Open</button></div></section>
          <CopyWeek t={t} b={b} s={s} />
        </>
      ) : <TopicMetrics key={tab} ms={ms} topic={tab} days={days} pins={pins} setPins={setPins} />}
      {tab === 'Training' && <><Strength t={t} s={s} /><Sets t={t} s={s} /><Predictions t={t} s={s} b={b} /></>}
      {tab === 'Body' && (b ? <Weight b={b} s={s} /> : <Loading />)}
      {tab === 'Food' && <NutritionStats s={s} b={b} t={t} />}
      {tab === 'Recovery' && (b ? <Recovery b={b} s={s} /> : <Loading />)}
      {tab === 'Cardio' && <button class="secondary" onClick={() => go('cardio')}>Workouts, zones and each type</button>}
    </>
  );
}

/** How good "Expected today" is (idea 100): the last sessions, each predicted from the ones before it. */
function Predictions({ t, s, b }: { t: TrainingData; s: Settings; b: BodyData | null }) {
  const [log] = useBodyLog();
  const a = useMemo(() => buildModel(t, b, log?.ready ? log.cardio : [], s, localDate(), Date.now(), []).accuracy, [t, s, b, log]);
  const pc = (v: number) => `${v > 0.05 ? '+' : v < -0.05 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;
  return (
    <section class="card">
      <h2 class="card-title">Strength predictions <Info>"Expected today" on Train guesses how strong you will be from recovery, sleep and rest days. Here each of your last sessions is predicted using only the sessions before it, then compared with what you lifted, both against your average over these sessions. If always guessing "same as usual" does as well, the app stops showing it on Train and in the morning message until it is useful again.</Info></h2>
      {!a ? <p class="muted">Needs about 30 counted sessions to judge.</p> : (
        <>
          <div class="trial-nums">
            <div><span class="stat-label">Off by, on average</span><strong class={'stat-num ' + (a.better ? 'ok-text' : 'warn-text')}>{a.error.toFixed(1)}%</strong></div>
            <div><span class="stat-label">Guessing "as usual"</span><strong class="stat-num">{a.guess.toFixed(1)}%</strong></div>
          </div>
          <p class="small">{a.better ? 'Better than guessing over' : 'No better than guessing, so it is hidden on Train. Based on'} your last {a.rows.length} sessions.</p>
          <LineChart label="Predicted and actual strength" unit="%" fmt={(v) => v.toFixed(1)} summary="Dots: what you did. Line: what was expected." trend={false} lineLabel="expected"
            dots={a.rows.map((r) => ({ date: r.date, y: r.actual }))} line={a.rows.map((r) => ({ date: r.date, y: r.expected }))} />
          <div class="pred-rows">
            <div class="pred-row head"><span /><span>Expected</span><span>You did</span><span>Off by</span></div>
            {[...a.rows].reverse().map((r) => <div class="pred-row"><span>{fmtDay(r.date, false)}</span><span>{pc(r.expected)}</span><strong>{pc(r.actual)}</strong><span class="muted">{Math.abs(r.actual - r.expected).toFixed(1)}</span></div>)}
          </div>
        </>
      )}
    </section>
  );
}

function CopyWeek({ t, b, s }: { t: TrainingData; b: BodyData | null; s: Settings }) {
  const [state, setState] = useState<'' | 'copied' | 'failed'>('');
  const [text, setText] = useState<string | null>(null);
  return (
    <section class="card copy-week">
      <div class="row-between">
        <div>
          <strong>Copy my week</strong>
          <p class="muted small">The last 7 days as text, ready to paste into a chat.</p>
        </div>
        <button class="primary pill" onClick={async () => {
          const txt = weekText(t, b, s, localDate());
          try { await navigator.clipboard.writeText(txt); setState('copied'); setText(null); }
          catch { setState('failed'); setText(txt); }
          setTimeout(() => setState(''), 2000);
        }}>{state === 'copied' ? 'Copied' : 'Copy'}</button>
      </div>
      {text && <textarea class="copy-box" readOnly value={text} rows={10} onFocus={(e) => (e.target as HTMLTextAreaElement).select()} />}
      {state === 'failed' && <p class="muted small">The phone blocked copying. Select the text above and copy it.</p>}
    </section>
  );
}

interface LiftStat { ex: Exercise; pts: Point[]; ch: ReturnType<typeof change>; stall: ReturnType<typeof stallStatus> }

function Strength({ t, s }: { t: TrainingData; s: Settings }) {
  const start = s.body.startDate;
  const [range, setRange] = useState<'start' | 'all'>(start ? 'start' : 'all');
  const from = range === 'start' ? start : null;
  const per = useMemo(() => byExercise(t, s.training.sore), [t]);
  const bw = bodyweightToday(t);
  const today = localDate();
  const weeks = useMemo(() => {
    const out: string[] = [];
    for (let w = weekStart(from ?? addDays(today, -364)); w <= today; w = addDays(w, 7)) out.push(w);
    return out;
  }, [from, today]);
  const [wi, setWi] = useState(weeks.length - 1);
  const [playing, setPlaying] = useState(false);
  useEffect(() => setWi(weeks.length - 1), [weeks.length]);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setWi((i) => { if (i >= weeks.length - 1) { setPlaying(false); return i; } return i + 1; }), 500);
    return () => clearInterval(id);
  }, [playing, weeks.length]);
  const asOf = wi >= weeks.length - 1 ? today : addDays(weeks[wi], 6);

  const lifts: LiftStat[] = useMemo(() => t.exercises.filter((e) => e.active).map((ex) => {
    const sess = per.get(ex.id) ?? [];
    const pts = series(ex, sess, s.training.maxRepsForProjection, bw);
    return { ex, pts, ch: change(pts, from), stall: stallStatus(ex, sess, s.training.maxRepsForProjection, { windowDays: s.training.e1rmWindowDays, since: s.body.startDate, bw }) };
  }).filter((l) => l.pts.length > 0).sort((a, b) => (b.ch?.pct ?? -9) - (a.ch?.pct ?? -9)), [t, s, from]);

  const muscleChange = useMemo(() => {
    // Weighted mean per muscle: main muscle counts 1, other muscles 0.5.
    const acc: Record<string, { sum: number; w: number }> = {};
    for (const l of lifts) {
      const c = change(l.pts, from, asOf);
      if (c) for (const [m, w] of muscleWeights(l.ex)) { const a = (acc[m] ??= { sum: 0, w: 0 }); a.sum += c.pct * w; a.w += w; }
    }
    const out: Record<string, number | null> = {};
    for (const m of Object.keys(s.muscles)) out[m] = acc[m] ? acc[m].sum / acc[m].w : null;
    return out;
  }, [lifts, from, asOf, s]);

  const [sel, setSel] = useState<string | null>(null);
  const picked = lifts.find((l) => l.ex.id === sel) ?? null;
  const stalls = lifts.filter((l) => l.stall.count > 0 || l.stall.deload).sort((a, b) => b.stall.count - a.stall.count);
  const rangeLabel = from ? `since ${fmtDay(from, false)}` : 'over the last year';

  return (
    <>
      {start && (
        <div class="segmented small-seg" role="group" aria-label="Range">
          <button class={range === 'start' ? 'seg on' : 'seg'} onClick={() => setRange('start')}>Since {fmtDay(start, false).replace(/^\w+ /, '')}</button>
          <button class={range === 'all' ? 'seg on' : 'seg'} onClick={() => setRange('all')}>Long-term</button>
        </div>
      )}
      <section class="card">
        <div class="card-head"><h2 class="card-title">Muscles</h2><span class="muted small">{wi >= weeks.length - 1 ? 'Now' : `Week of ${fmtDay(weeks[wi], false)}`}</span></div>
        <MuscleFigure change={muscleChange} labels={s.muscles} />
        <div class="slider-row">
          <button class="small-btn" aria-label={playing ? 'Pause' : 'Play the weeks'} onClick={() => { if (!playing && wi >= weeks.length - 1) setWi(0); setPlaying(!playing); }}>{playing ? 'Pause' : 'Play'}</button>
          <input type="range" min={0} max={weeks.length - 1} value={wi} aria-label="Week" onInput={(e) => { setPlaying(false); setWi(Number((e.target as HTMLInputElement).value)); }} />
        </div>
        <p class="hint"><span class="key lvl-up" /> stronger <span class="key lvl-flat" /> about the same <span class="key lvl-down" /> weaker, {rangeLabel}. The deeper the colour, the bigger the change.</p>
        <div class="muscle-list">
          {Object.entries(muscleChange).filter(([, v]) => v !== null).sort((a, b) => b[1]! - a[1]!).map(([m, v]) => (
            <div class="muscle-row"><span>{s.muscles[m] ?? m}{from && s.game.enabled && <small class="lvl-chip">Lv {muscleLevel(v, s.game.muscleLevelPct)!.level}</small>}</span><strong class={v! > 0.005 ? 'up-text' : v! < -0.005 ? 'down-text' : 'muted'}>{pctText(v!)}</strong></div>
          ))}
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">Strength by lift <Info>Estimated 1-rep max from sets of 10 reps or fewer. Tap a lift for its chart. Dots show sessions without progress, out of 3.</Info></h2>
        {lifts.map((l) => (
          <>
            <button class={'list-row lift' + (sel === l.ex.id ? ' on' : '')} aria-expanded={sel === l.ex.id} onClick={() => setSel(sel === l.ex.id ? null : l.ex.id)}>
              <span class="lift-name">{l.ex.name}
                <small class="muted">{Math.round(l.pts[l.pts.length - 1].value)} kg now{l.ex.loading === 'bodyweight_plus_load' ? ', with bodyweight' : ''} <StallDots n={l.stall.count} deload={l.stall.deload} /></small>
              </span>
              {l.ch ? <span class={'trend ' + (l.ch.pct > 0.005 ? 'up' : l.ch.pct < -0.005 ? 'down' : 'same')}>{pctText(l.ch.pct)}</span> : <span class="muted small">new</span>}
            </button>
            {picked && picked.ex.id === l.ex.id && (
              <div class="lift-chart">
                <LineChart label={`${l.ex.name} estimated 1-rep max`} unit="kg" fmt={(v) => v.toFixed(1)}
                  dots={l.pts.filter((p) => !from || p.date >= from).map((p) => ({ date: p.date, y: p.value, hollow: !p.counted, note: p.counted ? undefined : 'not counted' }))} />
              </div>
            )}
          </>
        ))}
        {!lifts.length && <p class="muted">Log a few sessions and your lifts show up here.</p>}
      </section>

      <section class="card">
        <h2 class="card-title">Stuck lifts <Info>Progress means a new best, a set above the rep range, more reps at the same weight, or holding up after a weight increase. Sessions after illness or short sleep don't count.</Info></h2>
        {stalls.length ? stalls.map((l) => (
          <div class="stall-row">
            <div class="row-between"><strong>{l.ex.name}</strong><StallDots n={l.stall.count} deload={l.stall.deload} /></div>
            <p class="muted small">{l.stall.deload ? 'Deload watch: the last 2 sessions were 5% or more under your best. ' : l.stall.stalled ? 'Stalled: 3 counted sessions without progress. ' : `${l.stall.count} session${l.stall.count === 1 ? '' : 's'} without progress. `}{l.stall.fix ?? 'Keep going; it stalls at 3.'}</p>
          </div>
        )) : <p class="muted">Every lift progressed in its last counted session.</p>}
      </section>
      <Records t={t} s={s} />
    </>
  );
}

function StallDots({ n, deload }: { n: number; deload: boolean }) {
  return (
    <span class={'stall-dots' + (n >= 3 || deload ? ' hot' : '')} aria-label={`${n} of 3 sessions without progress${deload ? ', deload watch' : ''}`}>
      {[0, 1, 2].map((i) => <i class={i < n ? 'on' : ''} />)}
      {deload && <em>deload</em>}
    </span>
  );
}

function Sets({ t, s }: { t: TrainingData; s: Settings }) {
  const thisWeek = weekStart(localDate());
  const [w, setW] = useState(thisWeek);
  const rows = useMemo(() => weeklySets(w, t.sessions, t.sets, t.exercises, t.slots), [t, w]);
  const sessions = t.sessions.filter((x) => x.date >= w && x.date <= addDays(w, 6)).length;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.done, r.planned ?? 0)));
  return (
    <section class="card">
      <h2 class="card-title">Sets per muscle <Info>Working sets per muscle. The outline is the plan for the sessions you did that week; abs follow their own rotation.</Info></h2>
      <div class="week-nav">
        <button class="icon-sm" aria-label="Previous week" onClick={() => setW(addDays(w, -7))}>‹</button>
        <div><strong>{w === thisWeek ? 'This week' : `Week of ${fmtDay(w, false)}`}</strong><span class="muted small"> {sessions} session{sessions === 1 ? '' : 's'}</span></div>
        <button class="icon-sm" aria-label="Next week" disabled={w >= thisWeek} onClick={() => setW(addDays(w, 7))}>›</button>
      </div>
      {rows.map((r) => (
        <div class="set-bar-row">
          <div class="row-between"><span>{s.muscles[r.muscle] ?? r.muscle}</span>
            <span class={r.planned !== null && r.done < r.planned ? 'warn-text small' : 'muted small'}>{r.done}{r.planned !== null ? ` of ${r.planned}` : ''} sets</span></div>
          <div class="set-bar">
            {r.planned !== null && <span class="plan" style={{ width: `${(r.planned / max) * 100}%` }} />}
            <span class="done" style={{ width: `${(r.done / max) * 100}%` }} />
          </div>
        </div>
      ))}
      {!rows.length && <p class="muted">No sessions this week yet.</p>}
    </section>
  );
}

function Weight({ b, s }: { b: BodyData; s: Settings }) {
  const [days, setDays] = useState(90);
  const today = localDate();
  const fl = useMemo(() => flagWeighIns(b.weighIns, b.trips, s.body), [b, s]);
  const from = addDays(today, -(days - 1));
  const shown = fl.filter((w) => w.date >= from);
  const avgLine = [...new Set(shown.map((w) => w.date))].map((d) => ({ date: d, y: cleanAverage(fl, d, s.body).avg })).filter((p): p is { date: string; y: number } => p.y !== null);
  const tr = trend(fl, today);
  const gaps = b.trips.filter((x) => x.end_date >= from);
  return (
    <section class="card">
      <h2 class="card-title">Weigh-ins</h2>
      <div class="segmented small-seg" role="group" aria-label="Range">
        {[30, 90, 365].map((n) => <button class={n === days ? 'seg on' : 'seg'} onClick={() => setDays(n)}>{n === 365 ? '1 year' : `${n} days`}</button>)}
      </div>
      <LineChart label="Weigh-ins and 7-day average" unit="kg"
        dots={shown.map((w) => ({ date: w.date, y: w.weight_kg, hollow: !clean(w), note: clean(w) ? undefined : 'left out' }))} line={avgLine} />
      <p class="hint"><span class="key dot" /> weigh-in <span class="key hollow" /> left out (noise) <span class="key line" /> 7-day average of clean weigh-ins</p>
      {tr && <p class="small" style="margin-top:0.6rem">Trend over 14 days: <strong>{tr.perWeek > 0 ? '+' : ''}{tr.perWeek.toFixed(2)} kg/week</strong>, likely between {tr.low.toFixed(2)} and {tr.high.toFixed(2)}.</p>}
      <GoalLine s={s} fl={fl} tr={tr} today={today} />
      {gaps.length > 0 && <p class="muted small">Trips in this range: {gaps.map((g) => `${g.place ?? 'trip'} ${fmtDay(g.start_date, false)} to ${fmtDay(g.end_date, false)}`).join('; ')}.</p>}
    </section>
  );
}

function Recovery({ b, s }: { b: BodyData; s: Settings }) {
  const today = localDate();
  const from = addDays(today, -29);
  const ctx = { trips: b.trips, partyDates: b.partyDates };
  const rows = useMemo(() => b.recovery.filter((r) => r.date >= from).map((r) => ({ r, v: verdictFor(b.recovery, r.date, ctx, s.recovery) })), [b, s]);
  const centre = s.recovery.scoreCentre;
  const cls = (sc: number | null) => scoreBand(sc, centre);
  // A party day's alcohol shows on the NEXT morning (party_days holds the night out).
  const afterAlcohol = (r: { date: string; alcohol: boolean | null }) => !!r.alcohol || b.partyDates.includes(addDays(r.date, -1));
  const alcohol = rows.filter(({ r }) => afterAlcohol(r)).length;
  const shortN = rows.filter(({ r }) => r.sleep_h !== null && r.sleep_h < s.recovery.shortSleepH).length;
  return (
    <>
      <section class="card">
        <h2 class="card-title">Recovery score, 30 days</h2>
        <BarChart label="Recovery score per morning" unit="" yMax={100} ref={centre} refLabel="your normal"
          bars={rows.map(({ r, v }) => ({ date: r.date, y: v.score, cls: cls(v.score), note: [afterAlcohol(r) ? 'after alcohol' : '', r.away ? 'away' : ''].filter(Boolean).join(', ') || undefined }))} />
        <p class="hint">Green {centre} (your normal) and up, yellow {centre - 15} to {centre - 1}, red under {centre - 15}. {alcohol} morning{alcohol === 1 ? '' : 's'} after alcohol in this range.</p>
      </section>
      <section class="card">
        <h2 class="card-title">Sleep</h2>
        <BarChart label="Hours of sleep per night" unit="" ref={s.recovery.shortSleepH} refLabel={`${s.recovery.shortSleepH} h`} fmt={(v) => `${Math.floor(v)}h${String(Math.round((v % 1) * 60)).padStart(2, '0')}`}
          bars={rows.map(({ r }) => ({ date: r.date, y: r.sleep_h, cls: r.sleep_h !== null && r.sleep_h < s.recovery.shortSleepH ? 'warn' : 'neutral' }))} />
        <p class="hint">{shortN} night{shortN === 1 ? '' : 's'} under {s.recovery.shortSleepH} h.</p>
      </section>
      <section class="card">
        <h2 class="card-title">HRV</h2>
        <LineChart label="HRV per morning" unit="ms" fmt={(v) => String(Math.round(v))}
          dots={rows.filter(({ r }) => r.hrv_ms !== null).map(({ r, v }) => ({ date: r.date, y: r.hrv_ms!, hollow: !v.eligible, note: v.hrvIgnored ? 'ignored' : undefined }))} />
      </section>
      <section class="card">
        <h2 class="card-title">Resting heart rate <Info>Hollow dots are mornings after alcohol or away from home, which don't count toward your normal.</Info></h2>
        <LineChart label="Resting heart rate per morning" unit="bpm" fmt={(v) => String(Math.round(v))}
          dots={rows.filter(({ r }) => r.resting_hr !== null).map(({ r, v }) => ({ date: r.date, y: r.resting_hr!, hollow: !v.eligible }))} />
      </section>
      <Bedtimes b={b} s={s} />
      <TagEffects b={b} s={s} />
    </>
  );
}

/** Records wall: per lift, the best set (highest e1RM) and the heaviest set, with dates. Whole history on the phone. */
function Records({ t, s }: { t: TrainingData; s: Settings }) {
  const rows = useMemo(() => {
    const per = byExercise(t, s.training.sore), bw = bodyweightToday(t);
    return t.exercises.filter((e) => e.active).map((ex) => {
      let best: { e: number; w: number; r: number; date: string } | null = null, heavy: { w: number; r: number; date: string } | null = null;
      for (const q of per.get(ex.id) ?? []) for (const x of q.sets) {
        const e = sessionE1rm(ex, [x], s.training.maxRepsForProjection, bw);
        if (!best || e > best.e + 1e-9) best = { e, w: x.weight, r: x.reps, date: q.date };
        if (!heavy || x.weight > heavy.w || (x.weight === heavy.w && x.reps > heavy.r)) heavy = { w: x.weight, r: x.reps, date: q.date };
      }
      return { ex, best, heavy };
    }).filter((r) => r.best && r.best.e > 0).sort((a, b) => b.best!.date.localeCompare(a.best!.date));
  }, [t, s]);
  if (!rows.length) return null;
  const f = (x: number) => (Math.round(x * 100) / 100).toString();
  return (
    <section class="card">
      <h2 class="card-title">Records <Info>Best set by estimated 1-rep max, and heaviest set, for each lift. Newest records first.</Info></h2>
      {rows.map(({ ex, best, heavy }) => (
        <div class="record-row">
          <strong>{ex.name}</strong>
          <span>Best {f(best!.w)}×{best!.r} <small class="muted">e1RM {Math.round(best!.e)} · {fmtDay(best!.date, false)}</small></span>
          {heavy && (heavy.w !== best!.w || heavy.r !== best!.r) && <span>Heaviest {f(heavy.w)}×{heavy.r} <small class="muted">{fmtDay(heavy.date, false)}</small></span>}
        </div>
      ))}
    </section>
  );
}

/** Goal date: when the goal weight is reached at the 14-day trend, with the likely range. */
function GoalLine({ s, fl, tr, today }: { s: Settings; fl: ReturnType<typeof flagWeighIns>; tr: ReturnType<typeof trend>; today: string }) {
  const goal = s.body.goalWeightKg;
  const now = cleanAverage(fl, today, s.body).avg;
  if (goal === null || goal === undefined) return <p class="hint">Set a goal weight in Settings › Your numbers › Body to see when you'd reach it.</p>;
  if (now === null) return null;
  const g = goalDate(today, now, goal, tr);
  const by = s.body.goalBy ? goalRate(now, goal, today, s.body.goalBy, s.nutrition.targetCheck.kcalPerKg) : null;
  const d = (x: string | null) => (x ? fmtDay(x, false) : 'not within 2 years');
  return (
    <div class="goal-line">
      <span class="muted small">Goal {goal} kg · now {now.toFixed(1)} kg</span>
      {g ? (g.reached ? <strong>Goal reached</strong>
        : <><strong>Around {d(g.date)}</strong><span class="muted small"> ({g.weeks} weeks at the trend; likely {d(g.earliest)} to {d(g.latest)})</span></>)
        : <strong class="small">The trend isn't heading to the goal yet.</strong>}
      {by && !g?.reached && (
        <span class={'small' + (Math.abs(by.pct) > 1 ? ' warn-text' : ' muted')} style="display:block">
          By {fmtDay(s.body.goalBy!, false)}: {by.perWeek > 0 ? '+' : ''}{by.perWeek} kg a week ({by.pct > 0 ? '+' : ''}{by.pct}% of body weight), about {by.kcalPerDay > 0 ? '+' : ''}{by.kcalPerDay} kcal a day against maintenance.
          {Math.abs(by.pct) > 1 ? ' Faster than 1% a week costs muscle: a later date is safer.' : ''}
        </span>
      )}
    </div>
  );
}

/** Your day tags (tapped on Today): mornings after each one against the other mornings of the last 90 days. */
function TagEffects({ b, s }: { b: BodyData; s: Settings }) {
  const today = localDate();
  const effects = useMemo(() => {
    const ctx = { trips: b.trips, partyDates: b.partyDates };
    return tagEffects(b.recovery.filter((r) => r.date >= addDays(today, -89)).map((r) => ({ tags: r.tags, sleep_h: r.sleep_h, score: verdictFor(b.recovery, r.date, ctx, s.recovery).score })));
  }, [b, s]);
  const used = b.recovery.some((r) => r.tags?.length);
  return (
    <section class="card">
      <h2 class="card-title">What your tags do <Info>Mornings after a tagged day against your other mornings, last 90 days. Small numbers can be chance.</Info></h2>
      {effects.map((e) => (
        <div class="row-between tag-row">
          <span>{e.tag} <small class="muted">{e.n} mornings</small></span>
          <span class="small">
            {e.scoreDiff !== null && <strong class={e.scoreDiff >= 3 ? 'up-text' : e.scoreDiff <= -3 ? 'down-text' : 'muted'}>{e.scoreDiff > 0 ? '+' : ''}{e.scoreDiff} score</strong>}
            {e.sleepDiffMin !== null && <span class="muted"> · {e.sleepDiffMin > 0 ? '+' : ''}{e.sleepDiffMin} min sleep</span>}
          </span>
        </div>
      ))}
      {!effects.length && <p class="muted small" style="margin:0">{used ? 'Each tag needs 3 mornings before it shows here.' : 'Tap tags like "Late caffeine" in the morning card on Today; after 3 mornings each, this shows what they do to your recovery and sleep.'}</p>}
    </section>
  );
}

/** Bedtime and wake time per night with how regular they are (idea 68). */
function Bedtimes({ b, s }: { b: BodyData; s: Settings }) {
  const today = localDate();
  const ctx = { trips: b.trips, partyDates: b.partyDates };
  const nights = useMemo(() => b.recovery.filter((r) => r.date >= addDays(today, -59)).map((r) => ({
    date: r.date, bed: r.sleep_start ? eveningMinutes(Date.parse(r.sleep_start)) : null, wake: r.sleep_end ? clockMinutes(Date.parse(r.sleep_end)) : null,
    score: verdictFor(b.recovery, r.date, ctx, s.recovery).score })), [b, s]);
  const c = sleepConsistency(nights, today);
  const beds = nights.filter((n) => n.bed !== null && n.date >= addDays(today, -29));
  if (beds.length < 4) return null;
  // Minutes after 18:00 as a clock time.
  const clock = (m: number) => { const x = Math.round(m + 18 * 60) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
  return (
    <section class="card">
      <h2 class="card-title">Bedtime</h2>
      <LineChart label="Bedtime per night" unit="" fmt={clock} tickFmt={clock} flat={10} summary={false} dots={beds.map((n) => ({ date: n.date, y: n.bed! }))} />
      {c && <p class="small" style="margin:0.4rem 0 0">Bedtime varies <strong>±{c.bedSd} min</strong>, wake-up ±{c.wakeSd} min over {c.nights} nights. Usual bedtime {clock(c.usualBed)}{c.bedSd > 45 ? ': a steadier schedule (within 30 min) usually sleeps better.' : '.'}</p>}
      {c?.cost && <p class="muted small" style="margin:0.2rem 0 0">Nights an hour or more off your usual: score {c.cost.diff > 0 ? '+' : ''}{c.cost.diff} the next morning ({c.cost.n} nights).</p>}
    </section>
  );
}
