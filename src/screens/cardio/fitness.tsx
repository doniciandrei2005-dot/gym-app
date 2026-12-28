// Cardio's numbers: four big tiles, the "Getting fitter?" charts behind them, the weekly score, records and totals,
// and whether hard rides cost you anything in the gym.
import { useMemo, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Settings } from '../../config/defaults';
import type { BodyData } from '../../data/body';
import type { BodyLog, Cardio as CardioRow } from '../../data/bodylog';
import type { TrainingData } from '../../data/training';
import type { Workout } from '../../data/strain';
import { byExercise } from '../../data/stats';
import { CARDIO_WEEKS, hrOf, weightOn, workoutOf, type cardioPlanFor } from '../../data/cardioplan';
import { isClean, isHardKind, isMaxTest, vo2Trend } from '../../rules/cardio';
import { checkVo2max, effortOf, efficiencyTrend, rideVo2max, sessionPoints, wattsPerBeat, weekScore, zoneEdges, zoneMinutes } from '../../rules/cardiofit';
import { afterHardRides, AFTER_RIDES, AFTER_SESSIONS, cardioRecords, cardioTotals, dropOf, last4, minutesAbove } from '../../rules/cardiostats';
import { countsAs } from '../../rules/cardioplan';
import { formBySession } from '../../rules/model';
import { addDays, fmtDay } from '../../lib/dates';
import { Info, Sheet } from '../ui';
import { BarChart, LineChart, MultiLine } from '../stats/charts';

type FB = Settings['cardio']['fourByFour'];
type Sex = 'male' | 'female';
export type View = 'vo2' | 'watts' | 'beat' | 'drop' | 'near' | 'climb';
const VIEWS: [View, string][] = [['vo2', 'VO2max'], ['watts', 'Watts'], ['beat', 'Per beat'], ['drop', 'Recovery'], ['near', 'Near max'], ['climb', 'Climb']];
const plus = (n: number, f = (v: number) => String(v)) => (n > 0 ? '+' : n < 0 ? '−' : '±') + f(Math.abs(n));

/** Says what a number still waits for, with a bar, in place of "not enough data". */
export function Need({ have, of, one, many, then }: { have: number; of: number; one: string; many: string; then: string }) {
  const left = Math.max(1, of - have);
  return (
    <div class="need">
      <p><strong>{left} more {left === 1 ? one : many}</strong> {then}</p>
      <div class="xp-bar" role="img" aria-label={`${Math.min(have, of)} of ${of}`}><span style={{ width: `${Math.max(4, (Math.min(have, of) / of) * 100)}%` }} /></div>
      <small class="muted">{Math.min(have, of)} of {of}</small>
    </div>
  );
}
const Fact = ({ l, v, d }: { l: string; v: ComponentChildren; d?: string }) => <div class="fact"><span>{l}</span><strong>{v}</strong><small>{d}</small></div>;

export type Numbers = ReturnType<typeof cardioNumbers>;
/** Every fitness series, worked out once for the tiles and the charts. */
export function cardioNumbers({ log, b, workouts, max, rest, sex, fb }: { log: BodyLog; b: BodyData | null; workouts: Workout[]; max: number | null; rest: number; sex: Sex; fb: FB }) {
  const by4 = log.cardio.filter((c) => c.kind === '4x4' && c.hard_watts !== null);
  const est = by4.flatMap((c) => { const y = rideVo2max(c, weightOn(b, c.date), max, rest, sex); return y === null ? [] : [{ date: c.date, y, hollow: !isClean(c, fb) }]; });
  const checks = log.cardio.filter((c) => c.kind === 'check' && c.hard_watts).map((c) => {
    const kg = weightOn(b, c.date);
    return { c, vo2: c.hr_avg && kg && max ? checkVo2max(c.hard_watts!, c.hr_avg, kg, max, rest, sex) : null };
  });
  const drops = log.cardio.filter((c) => isHardKind(c.kind)).flatMap((c) => { const y = dropOf(c); return y === null ? [] : [{ date: c.date, y }]; });
  const near = !max ? [] : log.cardio.filter((c) => isHardKind(c.kind) || isMaxTest(c)).flatMap((c) => {
    const hr = hrOf(workoutOf(c, workouts)), m85 = minutesAbove(hr, 0.85 * max), m90 = minutesAbove(hr, 0.9 * max);
    return m85 === null || m90 === null ? [] : [{ date: c.date, m85, m90 }];
  });
  return { /** Not clean: drawn hollow. */ unclean: (c: CardioRow) => !isClean(c, fb), by4, est, checks, drops, drop4: last4(drops), near, eff: wattsPerBeat(log.cardio, rest), v: vo2Trend(log.vo2), watch: log.vo2 };
}

/** The four numbers on top. Tap one for its chart. */
export function Tiles({ n, score, onOpen }: { n: Numbers; score: ReturnType<typeof weekScore> | null; onOpen: (v: View | 'score') => void }) {
  const w = n.by4[n.by4.length - 1], w0 = n.by4[n.by4.length - 2];
  const est = n.est[n.est.length - 1], d = n.drop4[n.drop4.length - 1], d0 = n.drop4[n.drop4.length - 5];
  const T = ({ k, l, v, u, c, tone = '' }: { k: View | 'score'; l: string; v: string; u: string; c: string; tone?: string }) => (
    <button class="stat-tile" onClick={() => onOpen(k)} aria-label={`${l}: ${v} ${u}. ${c}. Open chart`}>
      <span class="stat-label">{l}</span><strong class="stat-num">{v}{v !== '–' && u && <small> {u}</small>}</strong><span class={'stat-change ' + (tone || 'muted')}>{c}</span>
    </button>
  );
  const ch = n.v.change;
  return (
    <div class="stat-tiles">
      {n.v.latest ? <T k="vo2" l="VO2max, Watch" v={String(n.v.latest.value)} u="" c={ch === null ? fmtDay(n.v.latest.date, false) : `${plus(ch)} since ${fmtDay(n.v.since!, false)}`} tone={ch !== null && ch >= 1 ? 'ok-text' : ch !== null && ch <= -1 ? 'warn-text' : ''} />
        : <T k="vo2" l="VO2max, from rides" v={est ? String(est.y) : '–'} u="" c={est ? fmtDay(est.date, false) : 'after a 4x4'} />}
      <T k="watts" l="Bike 4x4 watts" v={w ? String(w.hard_watts) : '–'} u="W" c={!w ? 'after your first 4x4' : w0 ? `${plus(w.hard_watts! - w0.hard_watts!)} on the one before` : fmtDay(w.date, false)} tone={w && w0 && w.hard_watts! > w0.hard_watts! ? 'ok-text' : ''} />
      <T k="score" l="Points this week" v={score ? String(score.now) : '–'} u="" c={!score ? 'needs your birth year' : score.sameDays === null ? 'usual after 2 weeks' : `usual by now: ${score.sameDays}`} tone={score?.sameDays != null && score.now >= score.sameDays && score.now > 0 ? 'ok-text' : ''} />
      <T k="drop" l="Recovery drop" v={d ? String(Math.round(d.y)) : '–'} u="bpm" c={!d ? 'after your next 4x4' : d0 ? `${plus(Math.round(d.y - d0.y))} on 4 rides before` : `${Math.min(4, n.drops.length)} of 4 rides`} tone={d && d0 && d.y > d0.y ? 'ok-text' : ''} />
    </div>
  );
}

const HELP: Record<View, string> = {
  vo2: 'How much oxygen you can use, the main fitness number. Three sources on one chart: the Watch (outdoor walks and runs), each 4x4 and the bike check (both from watts, weight and heart rate). The levels differ, so compare each line with itself. The 4x4 and check lean on your real max heart rate.',
  watts: 'Power in the hard intervals of each 4x4. Hollow dots were not clean (arm help or an interval short).',
  beat: 'Hard watts for each beat above your resting heart rate. More means your heart does the same work with less effort. It varies from day to day, so changes under 5% don\'t count.',
  drop: 'How far your heart rate falls in the first easy minute after an interval, average per ride. One reading varies by about 25%, so the line is the average of your last 4 rides. Higher is better.',
  near: 'Minutes per hard session above 85% and 90% of your max heart rate. A number to watch, not a goal: in a study of 22 cyclists, time at 90% of max heart rate did not predict who improved.',
  climb: 'Last interval\'s peak minus the first one\'s. A smaller climb at the same watts means you hold the effort better.',
};

function FitView({ view, n, onAdd, big }: { view: View; n: Numbers; onAdd: () => void; big?: boolean }) {
  const h = big ? 260 : 180;
  if (view === 'vo2') {
    const est = n.est[n.est.length - 1], ck = n.checks[n.checks.length - 1], w = n.v.latest;
    const count = n.watch.length + n.est.length + n.checks.filter((x) => x.vo2 !== null).length;
    return (
      <>
        <div class="facts">
          <Fact l="Watch" v={w?.value ?? '–'} d={w ? `${n.v.change === null ? '' : `${plus(n.v.change)}, `}${fmtDay(w.date, false)}` : 'no readings yet'} />
          <Fact l="From your last 4x4" v={est?.y ?? '–'} d={est ? fmtDay(est.date, false) : 'needs peaks and a weigh-in'} />
          {ck && <Fact l="Bike check" v={ck.vo2 ?? '–'} d={ck.c.hr_avg ? `heart rate ${ck.c.hr_avg} at ${ck.c.hard_watts} W` : 'waits for your Watch'} />}
        </div>
        {ck && ck.c.hr_avg && ck.vo2 === null && <p class="note">No estimate from the check: heart rate was too low or too high for this formula, or a weigh-in is missing.</p>}
        {count < 2 ? <Need have={count} of={2} one="reading" many="readings" then="for a chart" />
          : <MultiLine label="VO2max by source" unit="mL/kg/min" height={h} series={[
            { name: 'Watch', cls: 'a', pts: n.watch.map((x) => ({ date: x.date, y: x.value, hollow: !x.exact })) },
            { name: '4x4', cls: 'b', pts: n.est }, { name: 'Bike check', cls: 'c', pts: n.checks.filter((x) => x.vo2 !== null).map((x) => ({ date: x.c.date, y: x.vo2! })) }]} />}
        <button class="link" onClick={onAdd}>Add a reading</button>
      </>
    );
  }
  if (view === 'watts') {
    return n.by4.length < 2 ? <Need have={n.by4.length} of={2} one="4x4" many="4x4s" then="for a chart" />
      : <LineChart label="4x4 hard watts" unit="W" height={h} fmt={(x) => String(Math.round(x))} dots={n.by4.map((c) => ({ date: c.date, y: c.hard_watts!, hollow: n.unclean(c), note: n.unclean(c) ? 'not clean' : 'clean' }))} />;
  }
  if (view === 'beat' || view === 'climb') {
    const e = n.eff[n.eff.length - 1], tr = efficiencyTrend(n.eff), beat = view === 'beat';
    if (!e) return <Need have={0} of={1} one="4x4" many="4x4s" then="with a peak heart rate on every interval" />;
    return (
      <>
        <div class="facts">
          {beat ? <Fact l="Watts per beat above resting" v={e.wpb.toFixed(2)} d={fmtDay(e.date, false)} /> : <Fact l="Climb, first to last" v={plus(e.climb)} d={`bpm, ${fmtDay(e.date, false)}`} />}
          {beat && !('need' in tr) && <Fact l={tr.dir === 'flat' ? 'No clear change' : tr.dir === 'up' ? 'Fitter' : 'Lower'} v={`${plus(tr.pct)}%`} d="against your earlier rides" />}
        </div>
        {n.eff.length > 1 && <LineChart label={beat ? 'Watts per beat above resting' : 'Heart rate climb across intervals'} unit={beat ? 'W per bpm' : 'bpm'} height={h} fmt={(x) => (beat ? x.toFixed(2) : String(Math.round(x)))} trend={n.eff.length >= 4} summary={false}
          dots={n.eff.map((x) => ({ date: x.date, y: beat ? x.wpb : x.climb }))} />}
        {n.eff.length < 4 && <Need have={n.eff.length} of={4} one="4x4" many="4x4s" then="for a trend" />}
      </>
    );
  }
  if (view === 'drop') {
    const d = n.drop4[n.drop4.length - 1], x = n.drops[n.drops.length - 1];
    return (
      <>
        {d && <div class="facts"><Fact l="Average of the last 4" v={Math.round(d.y)} d="bpm in the first minute" /><Fact l="Last ride" v={x.y} d={fmtDay(x.date, false)} /></div>}
        {n.drops.length > 1 && <LineChart label="Recovery drop per ride" unit="bpm" height={h} fmt={(v) => String(Math.round(v))} dots={n.drops} line={n.drop4} lineLabel="average of 4" trend={n.drops.length >= 6} />}
        {n.drops.length < 4 && <Need have={n.drops.length} of={4} one="4x4" many="4x4s" then="with your Watch for a steady number" />}
      </>
    );
  }
  const k = n.near[n.near.length - 1];
  return (
    <>
      {k && <div class="facts"><Fact l="Above 85% of max" v={`${Math.round(k.m85)} min`} d={fmtDay(k.date, false)} /><Fact l="Above 90% of max" v={`${Math.round(k.m90)} min`} d={fmtDay(k.date, false)} /></div>}
      {n.near.length > 1 ? <MultiLine label="Minutes near your max per hard ride" unit="min" height={h} fmt={(v) => String(Math.round(v))} series={[{ name: 'Above 85%', cls: 'a', pts: n.near.map((x) => ({ date: x.date, y: x.m85 })) }, { name: 'Above 90%', cls: 'b', pts: n.near.map((x) => ({ date: x.date, y: x.m90 })) }]} />
        : <Need have={n.near.length} of={2} one="hard session" many="hard sessions" then="with your Watch for a chart" />}
      <p class="hint">Covers the last {CARDIO_WEEKS} weeks.</p>
    </>
  );
}

export function Fitness({ n, onAdd }: { n: Numbers; onAdd: () => void }) {
  const [view, setView] = useState<View>('vo2');
  return (
    <section class="card fit">
      <h2 class="card-title">Getting fitter? <Info>{HELP[view]}</Info></h2>
      <div class="segmented small-seg seg-3">{VIEWS.map(([k, l]) => <button class={view === k ? 'seg on' : 'seg'} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}</div>
      <FitView view={view} n={n} onAdd={onAdd} />
    </section>
  );
}
export function FitSheet({ view, n, onAdd, onClose }: { view: View; n: Numbers; onAdd: () => void; onClose: () => void }) {
  return <Sheet full title={VIEWS.find(([k]) => k === view)![1]} onClose={onClose}><div class="fit"><FitView view={view} n={n} onAdd={onAdd} big /><p class="hint">{HELP[view]}</p></div></Sheet>;
}

type Z = { easy: number; moderate: number; hard: number };
export function Zones({ z, max, rest }: { z: Z; max: number; rest: number }) {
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

const inWeek = (d: string, w: string) => d >= w && d <= addDays(w, 6);
/** Points and zones of each session of the last weeks. Everyday walks are kept apart: they would lift every usual week. */
export function useScore(log: BodyLog, workouts: Workout[], max: number | null, rest: number, sex: Sex, monday: string, today: string) {
  return useMemo(() => {
    if (!max) return null;
    const rows = log.cardio.filter((c) => c.kind !== 'check' && c.date >= addDays(monday, -7 * (CARDIO_WEEKS - 1))).map((c) => {
      const hr = hrOf(workoutOf(c, workouts));
      const e = c.hr_avg ? effortOf(c.hr_avg, max, rest) : isHardKind(c.kind) || c.kind === 'sprint' ? 'hard' : 'easy';
      const as = countsAs(c, max, rest);
      return { date: c.date, points: sessionPoints(c, hr, max, rest, sex), minutes: c.minutes ?? 0, hard: as === 'hard', walk: c.modality === 'walk' && as === null,
        z: zoneMinutes(hr, max, rest) ?? { easy: 0, moderate: 0, hard: 0, [e]: c.minutes ?? 0 } };
    });
    const train = rows.filter((r) => !r.walk);
    return { rows, train, walks: rows.filter((r) => r.walk && r.date >= monday), sc: weekScore(train, monday, today) };
  }, [log.cardio, workouts, max, rest, sex, monday, today]);
}

/** This week's points against your usual, the easy/moderate/hard minutes, walks apart, and what is still missing. */
export function Score({ log, data, max, rest, monday, plan, id }: { log: BodyLog; data: ReturnType<typeof useScore>; max: number | null; rest: number; monday: string; plan: ReturnType<typeof cardioPlanFor>; id?: string }) {
  const [by, setBy] = useState<'points' | 'minutes'>('points');
  const weeks = [...Array(CARDIO_WEEKS).keys()].map((i) => addDays(monday, -7 * (CARDIO_WEEKS - 1 - i)));
  const start = log.cardio[0]?.date;
  const shown = weeks.filter((w) => start && addDays(w, 6) >= start);
  const mode = data ? by : 'minutes';
  const bars = shown.map((w) => {
    const rs = data?.train.filter((r) => inWeek(r.date, w)) ?? [];
    const y = mode === 'points' ? rs.reduce((n, r) => n + r.points, 0) : log.cardio.filter((c) => c.kind !== 'check' && inWeek(c.date, w)).reduce((n, c) => n + (c.minutes ?? 0), 0);
    const hard = data ? rs.some((r) => r.hard) : log.cardio.some((c) => isHardKind(c.kind) && inWeek(c.date, w));
    return { date: w, y, cls: hard ? 'good' : 'neutral', note: `week of ${fmtDay(w, false)}` };
  });
  const sc = data?.sc, z = (data?.train ?? []).filter((r) => r.date >= monday).reduce((a, r) => ({ easy: a.easy + r.z.easy, moderate: a.moderate + r.z.moderate, hard: a.hard + r.z.hard }), { easy: 0, moderate: 0, hard: 0 });
  const missing = !plan ? '' : plan.done.hard < plan.goal.hard ? 'Still missing: a hard session.' : plan.done.total < plan.goal.total ? 'Still missing: one more session, easy is fine.' : 'You have what your goal asks for.';
  const walkMin = Math.round((data?.walks ?? []).reduce((n, r) => n + r.minutes, 0));
  return (
    <section class="card" id={id}>
      <h2 class="card-title">Weekly score <Info>Points come from minutes and heart rate, and hard minutes count far more. "By now" is your usual week up to the same weekday, from the 4 weeks before. Everyday walks are counted apart. Green weeks had a hard session; the shaded band is the range of your last 4 weeks.</Info></h2>
      {sc ? (
        <>
          <div class="facts">
            <Fact l="This week" v={sc.now} d="points so far" />
            {sc.usual === null ? <Fact l="Your usual week" v="–" d="after 2 weeks of cardio" /> : <Fact l="Usual by now" v={sc.sameDays} d={`whole week: ${sc.usual}`} />}
          </div>
          {z.easy + z.moderate + z.hard > 0 && <Zones z={z} max={max!} rest={rest} />}
          <p class="note">{missing}{walkMin > 0 ? ` Walks this week: ${data!.walks.length}, ${walkMin} min, on top of the score.` : ''}</p>
          <div class="segmented small-seg">{([['points', 'Points'], ['minutes', 'Minutes']] as const).map(([k, l]) => <button class={by === k ? 'seg on' : 'seg'} aria-pressed={by === k} onClick={() => setBy(k)}>{l}</button>)}</div>
        </>
      ) : <p class="note">Add your birth year in Settings › Your numbers › About you to get points and zones.</p>}
      {shown.length < 2 ? <Need have={shown.length} of={2} one="week" many="weeks" then="of cardio for a chart" />
        : <BarChart label={mode === 'points' ? 'Cardio points per week' : 'Cardio minutes per week, walks included'} unit={mode === 'points' ? 'points' : 'min'} bars={bars} summary={false} height={150} band={mode === 'points' ? sc?.range ?? undefined : undefined} />}
    </section>
  );
}

/** Best efforts, and this month and year added up. */
export function Records({ log, fb, b, today }: { log: BodyLog; fb: FB; b: BodyData | null; today: string }) {
  const recs = cardioRecords(log.cardio, fb, (d) => weightOn(b, d));
  if (!log.cardio.length) return null;
  const t = [['This month', cardioTotals(log.cardio, today.slice(0, 8) + '01')], ['This year', cardioTotals(log.cardio, today.slice(0, 5) + '01-01')]] as const;
  return (
    <section class="card">
      <h2 class="card-title">Records and totals <Info>Watt records count clean bike 4x4s only. Calories are the Watch's active calories, for sessions that have them; watches misjudge calories, so compare with yourself.</Info></h2>
      {recs.length > 0 && <div class="facts">{recs.map((r) => <Fact l={r.label} v={r.value} d={fmtDay(r.date, false)} />)}</div>}
      <table class="tape-table totals"><thead><tr><th /><th>sessions</th><th>hours</th><th>kcal</th></tr></thead>
        <tbody>{t.map(([l, x]) => <tr><td>{l}</td><td>{x.sessions}</td><td>{x.hours}</td><td>{x.kcal ? x.kcal.toLocaleString('en-GB') : '–'}</td></tr>)}</tbody></table>
    </section>
  );
}

/** Your lifting in the 2 days after a hard ride against your other sessions. */
export function AfterHardCard({ s, t, log, max, rest }: { s: Settings; t: TrainingData | null; log: BodyLog; max: number | null; rest: number }) {
  const r = useMemo(() => {
    const hard = log.cardio.filter((c) => countsAs(c, max, rest) === 'hard').map((c) => c.date);
    if (!t || !hard.length) return null;
    const form = formBySession(byExercise(t, s.training.sore), t.exercises, s.training.maxRepsForProjection, null);
    return afterHardRides(t.sessions.flatMap((x) => { const f = form.get(x.id); return f === undefined || x.exclude_reason ? [] : [{ date: x.date, pct: (f - 1) * 100 }]; }), hard);
  }, [s, t, log.cardio, max, rest]);
  return (
    <section class="card">
      <h2 class="card-title">Does hard cardio cost you lifting? <Info>Compares your strength in sessions 1 and 2 days after a hard cardio session with your other sessions. 0% is your own level around that date.</Info></h2>
      {!r || 'need' in r ? (r && r.rides >= AFTER_RIDES ? <Need have={r.sessions} of={AFTER_SESSIONS} one="lifting session" many="lifting sessions" then="to compare" />
        : <Need have={r?.rides ?? 0} of={AFTER_RIDES} one="hard session" many="hard sessions" then="before this can say anything" />) : (
        <>
          <div class="facts"><Fact l="After hard cardio" v={`${plus(r.after)}%`} d={`${r.n} sessions`} /><Fact l="Other sessions" v={`${plus(r.other)}%`} d="same weeks" /></div>
          <p class="note">{!r.clear ? 'No clear difference: hard cardio is not costing you strength that shows.' : r.diff < 0 ? `You are ${Math.abs(r.diff)}% weaker in the 2 days after hard cardio. Keep it further from the sessions that matter most.` : `You are ${r.diff}% stronger after hard cardio, so it is not in the way.`}</p>
        </>
      )}
    </section>
  );
}
