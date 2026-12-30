import { stepsSummary } from '../rules/cardio';
import { openCheck } from '../rules/target';
import { dayLoad, effortTarget, effortText, unloggedMinutes } from '../rules/effort';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Fragment, type ComponentChildren } from 'preact';
import { movement, fitnessTrend } from '../rules/fitness';
import { daysAhead } from '../data/cardioplan';
import { useSettings } from '../lib/settings';
import { useBody, dayId, runHealthSync, type BodyData, type RecoveryRow } from '../data/body';
import { useTraining, cached as cachedTraining, type TrainingData } from '../data/training';
import { dayTarget } from '../data/cycling';
import { Outlook } from './today/Outlook';
import { useActive } from '../data/session';
import { suggestedDay } from '../data/plan';
import { save } from '../data/outbox';
import { verdictFor, askFeel, nightOff, FEEL_WORD, type Verdict } from '../rules/recovery';
import { flagWeighIns, cleanAverage } from '../rules/weight';
import { minutesPerSet } from '../rules/estimate';
import { addDays, localDate, fmtDay } from '../lib/dates';
import { go, goStats } from '../lib/route';
import type { Settings } from '../config/defaults';
import { ScoreBar, scoreColor } from './ScoreBar';
import { Loading, Sheet } from './ui';
import { saveSettings } from '../lib/settings';
import { todayLayout, moveCard, NEXT_CARDS, TODAY_CARDS, TODAY_LABEL, type TodayCard } from '../rules/todaycards';
import { useFood, saveDay, type FoodData } from '../data/food';
import { dayTotals, creatineStreak } from '../rules/nutrition';
import { useBodyLog, type BodyLog } from '../data/bodylog';
import { useGame } from '../data/game';
import { GameCard, CheckinReveal, setIconBadge } from './Game';
import { currentDue } from '../rules/checkin';
import { EMPTY_WHEN_DONE, nextUp, openTodo, type Todo, type TodoKey } from '../rules/nextup';
import { countsAs } from '../rules/cardioplan';
import { weekStart } from '../rules/stats';
import { PlanWeek } from './today/PlanWeek';
import { cardioPlanFor, maxHrOf, restHr } from '../data/cardioplan';
import { SleepCard } from './today/SleepSteps';
import { AutoTags, DrinksCard, drinksIdle } from './today/Drinks';
import { FoodGap } from './today/FoodGap';
import { useIntake } from '../data/intake';
import { MovementCard } from './today/Movement';
import { WeighCard, weighOpen } from './today/Weigh';
import { rhrRising } from '../rules/links';
import { makeBrief, saveBrief } from '../data/brief';
import { pushState } from '../lib/restpush';
import { job, mark } from '../lib/guard';
import { coachSnapshotSlowly, saveCoachSnapshot, coachLinked, goalCurrents, snapshotDue } from '../data/coachsnap';
import { coachViews } from '../data/coachviews';
import { CoachSuggestions, CoachToday } from './Coach';
import { loadInjuries, loadGoals, phoneInjuries } from '../data/coach';
import { openPain } from '../data/pain';
import { StillSore } from './StillSore';
import { DAY_NAME as DAY_LABEL } from '../lib/days';
import { TestLine, TestQuestion } from './Experiments';
import { useExperiments, type Experiments } from '../data/experiments';

const HEADLINE: Record<Verdict, string> = {
  train: 'Good to train', train_excluded: 'Train normally', reduce: 'Go lighter today', rest: 'Rest today', unknown: 'Waiting for last night',
};
const hm = (h: number) => `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export function Today() {
  const s = useSettings();
  const [d, err, update] = useBody();
  if (!s || !d) return <Loading err={err} />;
  return <TodayView d={d} s={s} err={err} update={update} />;
}

function TodayView({ d, s, err, update }: { d: BodyData; s: Settings; err: string; update: (d: BodyData) => void }) {
  const today = localDate();
  const ctx = { trips: d.trips, partyDates: d.partyDates };
  const v = useMemo(() => verdictFor(d.recovery, today, ctx, s.recovery), [d, s]);
  const row = d.recovery.find((r) => r.date === today) ?? null;
  const [more, setMore] = useState(false);
  const flagged = useMemo(() => flagWeighIns(d.weighIns, d.trips, s.body), [d, s]);
  const avg = cleanAverage(flagged, today, s.body);
  const weighedToday = d.weighIns.some((w) => w.date === today);
  const [t] = useTraining(10 * 60_000);
  const active = useActive();
  const tests = useExperiments(d);
  const testAsk = tests.state?.state === 'running' && !!tests.state.ask;
  const next = t ? suggestedDay(t, s) : null;
  const headline = v.feelOverride === 'up' ? 'Train normally (your call)'
    : v.noNight && v.verdict === 'train' ? 'Go by how you feel'
    : v.verdict === 'train' && v.score !== null && v.score < s.recovery.restScoreBelow ? 'Train, but go easy' : HEADLINE[v.verdict];
  const feelAsk = askFeel(v, row?.sleep_h ?? null, s.recovery);
  const drinkAsk = nightOff(v);
  const doneToday = t ? t.sessions.filter((x) => x.date === today) : [];
  const setsToday = t ? t.sets.filter((x) => doneToday.some((y) => y.id === x.session_id)).length : 0;
  const plannedSets = t && next ? t.slots.filter((x) => x.day_type === next.dayType && !x.backup_for).reduce((n, x) => n + x.sets, 0) : 0;
  const pace = t ? minutesPerSet(t.sessions, t.sets) : null;
  const parties = d.partyDates.filter((x) => x.startsWith(today.slice(0, 7))).length;
  const allowed = s.lifestyle.partyDaysPerMonth;
  const tooMany = next && next.inARow >= s.training.maxSessionsInARow;
  // Loaded once here and shared by the cards below.
  const [f, , updateFood] = useFood();
  const taps = useIntake();
  const [log] = useBodyLog();
  const game = useGame(s, t, d, f, log);
  useEffect(() => { if (!s.game.enabled) setIconBadge(0); }, [s.game.enabled]);
  // The morning and evening notifications' brief (0020), once everything is in and only with notifications on.
  useEffect(() => {
    if (!t || !f || !log || pushState() !== 'on') return;
    const id = setTimeout(() => { mark('today: notification numbers'); try { saveBrief(s, makeBrief(s, t, d, f, log.cardio, Date.now(), log.steps ?? [])); } catch { /* best effort */ } mark('today'); }, 1500);
    return () => clearTimeout(id);
  }, [t, d, f, log, s]);
  // The coach's copy of the app's numbers (coach_snapshots, 0034), only while a coach address is on.
  useEffect(() => {
    if (!t || !f || !log) return;
    const id = setTimeout(() => {
      void coachLinked().then((yes) => (!yes || !snapshotDue() ? undefined : job(async () => {
        mark('today: coach numbers');
        const [inj, goals, views] = await Promise.all([loadInjuries(), loadGoals(), coachViews(s, t, d, f, log, today).catch(() => undefined)]);
        await saveCoachSnapshot(() => coachSnapshotSlowly(s, t, d, f, log, today, Date.now(), inj, goals, views));
        mark('today: coach numbers done');
      }))).catch(() => {});
    }, 2500);
    return () => clearTimeout(id);
  }, [t, d, f, log, s]);
  // Watch exercise minutes today that no logged session or cardio covers (Health Auto Export extras).
  const cardioToday = (log?.cardio ?? []).filter((c) => c.date === today);
  const cardioMinToday = Math.round(cardioToday.reduce((a, c) => a + (c.minutes ?? 0), 0));
  const watchMin = d.daily?.find((x) => x.date === today && x.metric === 'exercise_min')?.value ?? null;
  const extraMin = unloggedMinutes(watchMin, doneToday, cardioMinToday);
  const effort = useMemo(() => {
    const target = effortTarget(v.verdict, v.score, s.recovery.scoreCentre);
    const extra = extraMin ? [{ kind: 'easy', minutes: extraMin }] : [];
    return target === null ? null : { target, load: dayLoad(setsToday, [...cardioToday, ...extra]) };
  }, [v, setsToday, log, s, extraMin]);
  const rhrUp = useMemo(() => rhrRising(d.recovery, today, v.normal.restingHr, s.tips), [d, v, s]);

  const rhrAsk = rhrUp && (v.score ?? 100) < s.recovery.restScoreBelow + 10 ? rhrUp : null;
  // Pick your Today cards (idea 84): your order and hidden cards, kept here so a change shows at once.
  const [layout, setLayout] = useState(() => ({ order: s.today?.order, hidden: s.today?.hidden ?? [], open: !!s.today?.open }));
  const [editing, setEditing] = useState(false);
  const needed: TodayCard[] = (feelAsk && row?.feel == null) || rhrAsk ? ['checkin'] : [];
  const shown = todayLayout(layout.order, layout.hidden, needed);
  const card = (k: TodayCard) => {
    switch (k) {
      case 'game': return game && s.game.enabled ? <GameCard g={game} /> : null;
      case 'weigh': return <WeighCard d={d} s={s} update={update} onSkip={() => setTick((n) => n + 1)} />;
      case 'sleep': return <SleepCard d={d} s={s} />;
      case 'next': return (
          active ? (
          <section class="card next train-card" onClick={() => go('train')}>
            <div>
              <div class="muted small">Session in progress</div>
              <div class="next-day">{DAY_LABEL[active.dayType] ?? active.dayType}</div>
              <div class="muted small">{active.items.filter((i) => i.logged.length >= i.plan.length || i.stoppedForPain).length} of {active.items.length} exercises done</div>
            </div>
            <button class="primary pill">Continue</button>
          </section>
        ) : doneToday.length > 0 ? (
          <section class="card next" onClick={() => go('train')}>
            <div>
              <div class="muted small">Trained today</div>
              <div class="next-day">{doneToday.map((x) => DAY_LABEL[x.day_type] ?? x.day_type).join(' + ')} done</div>
              <div class="muted small">{setsToday} working sets{next ? `. Next: ${DAY_LABEL[next.dayType] ?? next.dayType}` : ''}</div>
            </div>
            <span class="ok-text" aria-hidden="true">✓</span>
          </section>
        ) : next && (
          <section class="card next train-card" onClick={() => go('train')}>
            <div>
              <div class="muted small">{v.verdict === 'rest' ? 'Next session (rest is advised)' : 'Next session'}</div>
              <div class="next-day">{DAY_LABEL[next.dayType] ?? next.dayType}</div>
              <div class="muted small">{pace !== null && plannedSets ? `About ${Math.round(pace * plannedSets)} min` : ''}{tooMany ? `${pace !== null ? '. ' : ''}${next.inARow} days in a row, a rest day is due` : ''}</div>
            </div>
            <button class="primary pill">{v.verdict === 'rest' ? 'Plan' : 'Start'}</button>
          </section>
        ));
      case 'glance': return <Glance checkReady={!!f && !!openCheck(today, s.nutrition.targetCheck, f.targets, flagged)?.open} s={s} f={f} update={updateFood} log={log} weight={avg.avg} weightLow={avg.lowConfidence} weighedToday={weighedToday} parties={parties} allowed={allowed} />;
      case 'outlook': return <Outlook s={s} t={t} b={d} log={log} update={update} />;
      case 'drinks': return <DrinksCard food={f} d={d} s={s} weight={avg.avg}
        trainingMin={(doneToday.length || (next && v.verdict !== 'rest') ? Math.round(pace !== null && plannedSets ? pace * plannedSets : 60) : 0) + cardioMinToday + extraMin} />;
      case 'checkin': return <CheckIn d={d} row={row} update={update} feelAsk={feelAsk} tagList={s.recovery.dayTags ?? []} ask={rhrAsk} normal={v.normal.restingHr} tests={tests} testAsk={testAsk} noNight={!!v.noNight} drinkAsk={drinkAsk} />;
      case 'due': return <CheckinDue s={s} log={log} />;
      case 'movement': return <MovementCard d={d} />;
      case 'cardio': return <CardioCard s={s} log={log} t={t} b={d} />;
    }
  };
  // Next up: the cards that ask something of you share one place. The first open one shows whole, the rest are lines,
  // and what is done shrinks to one line. Hidden cards stay hidden unless they need you.
  const [, setTick] = useState(0);
  const [focus, setFocus] = useState<TodoKey | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const hour = new Date().getHours();
  const on = (k: TodayCard) => shown.includes(k);
  const rides = log?.ready && on('cardio') ? cardioPlanFor(s, t, d, log) : null;
  const rode = (log?.cardio ?? []).some((c) => c.date === today && countsAs(c, maxHrOf(s, log!.cardio), restHr()));
  const due = log?.ready ? currentDue(today, log.checkins, s.body) : null;
  const checkedIn = !!log?.checkins.some((c) => c.date === today && !c.skipped);
  const foodDay = f?.days.find((x) => x.date === today) ?? null;
  const restDay = v.verdict === 'rest' || !!tooMany || (s.training.plannedRest ?? []).includes(today);
  const nextMonday = addDays(weekStart(today), 7);
  const sunday = addDays(nextMonday, -1) === today;
  const morningDone = !!row?.illness && (!feelAsk || row.feel != null) && (!drinkAsk || row.alcohol != null) && !rhrAsk && !testAsk;
  const dayName = (k: string) => DAY_LABEL[k] ?? k;
  const todos = nextUp([
    on('weigh') && (weighedToday ? { key: 'weigh', label: 'Weighed in', state: 'done' } : weighOpen(d, s) && { key: 'weigh', label: 'Weigh in', detail: 'After the toilet, before you eat or drink', state: 'todo' }),
    on('checkin') && { key: 'checkin', label: morningDone ? 'Morning check-in' : 'This morning', detail: testAsk ? 'Illness, soreness and your test' : 'Illness, soreness and last night', state: morningDone ? 'done' : 'todo' },
    on('due') && (checkedIn ? { key: 'due', label: 'Tape and photos', state: 'done' } : due && ['soon', 'today', 'late'].includes(due.state) && { key: 'due', label: 'Tape and photos', detail: due.state === 'late' ? `Was due ${fmtDay(due.date, false)}` : due.state === 'today' ? 'Due today' : `Due ${fmtDay(due.date, false)}`, state: due.state === 'soon' ? 'soft' : 'todo' }),
    on('next') && (active ? { key: 'session', label: `${dayName(active.dayType)} in progress`, state: 'todo' } : doneToday.length ? { key: 'session', label: `${doneToday.map((x) => dayName(x.day_type)).join(' + ')} done`, state: 'done' }
      : next && { key: 'session', label: dayName(next.dayType), detail: restDay ? 'Rest is better today' : pace !== null && plannedSets ? `About ${Math.round(pace * plannedSets)} min` : 'Today\'s session', state: restDay ? 'soft' : 'todo' }),
    on('cardio') && (rode ? { key: 'ride', label: 'Cardio done', state: 'done' } : rides?.today && { key: 'ride', label: rides.today === 'hard' ? 'Hard cardio' : 'Easy cardio', detail: rides.today === 'hard' ? 'Best day for the hard one' : '20 to 45 min, talking pace', state: 'todo' }),
    !!f && !!openCheck(today, s.nutrition.targetCheck, f.targets, flagged)?.open && { key: 'target', label: 'Calorie target check', detail: 'Ready: takes a minute', state: 'todo' },
    sunday && (s.training.weekPlanned === nextMonday ? { key: 'plan', label: 'Next week planned', state: 'done' } : { key: 'plan', label: 'Plan next week', detail: 'Rest days, rides, parties and trips', state: 'todo' }),
    !!f && { key: 'creatine', label: foodDay?.creatine ? 'Creatine' : 'Take creatine', state: foodDay?.creatine ? 'done' : 'todo' },
    !!f && hour >= 20 && f.entries.some((e) => e.date === today) && (foodDay?.status === 'logged' ? { key: 'finish', label: 'Food log finished', state: 'done' } : { key: 'finish', label: 'Finish today\'s food log', detail: 'So today counts in your averages', state: 'todo' }),
  ], { hour, ask: needed.length > 0, running: !!active });
  const CARD_OF: Partial<Record<TodoKey, TodayCard>> = { weigh: 'weigh', checkin: 'checkin', due: 'due', session: 'next', ride: 'cardio' };
  const run = async (k: TodoKey) => {
    if (EMPTY_WHEN_DONE.includes(k) && todos.done.some((x) => x.key === k)) go(k === 'ride' ? 'cardio' : 'body');
    else if (CARD_OF[k]) setFocus(k === focus ? null : k);
    else if (k === 'target') goStats('Food');
    else if (k === 'plan') setPlanOpen(true);
    else if (k === 'finish') go('food');
    else if (k === 'creatine' && f) updateFood(await saveDay(f, today, { creatine: !foodDay?.creatine }));
  };
  const openKey = openTodo(focus, todos), firstCard = (openKey && CARD_OF[openKey]) ?? null;
  const isOpen = (k: TodoKey) => !!firstCard && k === openKey;
  const lines = [todos.first, ...todos.then].filter((x): x is Todo => !!x && !isOpen(x.key));
  // This week's quests sit with the to-dos (idea 163); one that is already a to-do today isn't listed twice.
  const TODO_OF: Partial<Record<string, TodoKey>> = { checkin: 'due', fourByFour: 'ride', weigh: 'weigh', creatine: 'creatine' };
  const openKeys = new Set([todos.first, ...todos.then].map((x) => x?.key));
  const quests = (game && s.game.enabled && on('game') ? game.weeks.at(-1)?.quests ?? [] : []).filter((q) => !q.done && !openKeys.has(TODO_OF[q.key]));
  // A lift that hurt last time (idea 174): asked here too, one at a time, so it doesn't wait for that day's session.
  const inProgram = new Set((t?.slots ?? []).filter((x) => !x.backup_for).map((x) => x.exercise_id));
  const [injuries, setInjuries] = useState(phoneInjuries);
  const hurts = t && !active ? openPain(t, s, injuries, today).filter((x) => inProgram.has(x.exerciseId)).slice(0, 1) : [];
  const nextBlock = (
    <div class="nextup">
      <h2 class="section-title">{todos.first ? 'Next up' : 'Nothing left to do today'}</h2>
      {firstCard && card(firstCard)}
      {(lines.length > 0 || todos.done.length > 0 || quests.length > 0) && (
        <section class="card nextup-list">
          {lines.map((x) => (
            <button class={'nu-row' + (x.state === 'soft' ? ' soft' : '')} onClick={() => run(x.key)}>
              <span class="nu-box" aria-hidden="true" />
              <span>{x.label}{x.detail && <small class="muted">{x.detail}</small>}</span>
              <span class="nu-go" aria-hidden="true">{x.key === 'creatine' ? 'Tap when taken' : '›'}</span>
            </button>
          ))}
          {quests.length > 0 && (
            <button class="nu-week" onClick={() => go('game')} aria-label="This week's quests">
              <span class="muted small">This week</span>
              {quests.map((q) => <span class="nu-quest"><span>{q.label}</span><strong>{Math.min(q.value, q.target)}/{q.target}</strong></span>)}
            </button>
          )}
          {todos.done.length > 0 && <div class="nu-done">{todos.done.map((x) => <button onClick={() => run(x.key)}>✓ {x.label}</button>)}</div>}
        </section>
      )}
      {f && <FoodGap f={f} s={s} update={updateFood} />}
    </div>
  );
  /** Cards with nothing that needs you fold to a line with their number; a tap opens them for the day (idea 163). */
  const folded = (k: TodayCard) => {
    const line = layout.open ? null : k === 'drinks' ? drinksIdle(taps, today) : quietLine(k, { s, d, t, log, today, hour, sleepH: row?.sleep_h ?? null });
    return line ? <Fold k={k} title={TODAY_LABEL[k]} line={line}>{card(k)}</Fold> : card(k);
  };
  // The level card sits above the headline while you have put it first yourself; otherwise it comes after Next up.
  const gameOnTop = !!layout.order && shown[0] === 'game';

  return (
    <>
      {err && <p class="muted small-left">{err}</p>}
      {gameOnTop && card('game')}
      <CheckinReveal s={s} log={log} />
      <section class={'card hero v-' + v.verdict}>
        <div class="hero-top">
          <h2 class="hero-title">{headline}</h2>
          <span class="hero-score" style={{ color: scoreColor(v.score, s.recovery.scoreCentre) }}>{v.score ?? '–'}</span>
        </div>
        <ScoreBar score={v.score} centre={s.recovery.scoreCentre} />
        {v.reasons[0] && <p class="hero-reason">{v.reasons[0]}</p>}
        {v.reasons.length > 1 && (more
          ? v.reasons.slice(1).map((r) => <p class="hero-reason muted">{r}</p>)
          : <button class="link inline" onClick={() => setMore(true)}>{v.reasons.length - 1} more note{v.reasons.length > 2 ? 's' : ''}</button>)}
        {row && (
          <div class="tiles">
            <Tile label="Sleep" value={row.sleep_h !== null ? hm(row.sleep_h) : '–'} hint={`goal ${s.recovery.sleepTargetH}h`} good={row.sleep_h === null ? null : row.sleep_h >= s.recovery.shortSleepH} />
            <Tile label="HRV" value={row.hrv_ms !== null ? `${Math.round(row.hrv_ms)}` : '–'} unit="ms" hint={v.band ? `week ${Math.round(v.band.avg7)} · normal ${Math.round(v.band.lo)}-${Math.round(v.band.hi)}` : v.normal.hrv ? `normal ${Math.round(v.normal.hrv)}` : ''} good={v.band ? v.band.status !== 'low' : row.hrv_ms === null || !v.normal.hrv || v.hrvIgnored ? null : row.hrv_ms >= v.normal.hrv * 0.9} />
            <Tile label="Resting HR" value={row.resting_hr !== null ? `${Math.round(row.resting_hr)}` : '–'} unit="bpm" hint={v.noNight ? 'daytime reading' : v.normal.restingHr ? `normal ${Math.round(v.normal.restingHr)}` : ''} good={v.noNight || row.resting_hr === null || !v.normal.restingHr ? null : row.resting_hr <= v.normal.restingHr + 2} />
          </div>
        )}
        {effort && (
          <div class="effort-line" aria-label={`Today's load ${Math.round(effort.load)} of ${effort.target}`}>
            <span class="muted small">Today's load</span>
            <div class="effort-bar"><span style={{ width: `${Math.min(100, effort.load * 10)}%` }} /><i style={{ left: `${effort.target * 10}%` }} /></div>
            <strong class="small">{Math.round(effort.load)} of {effort.target}</strong>
            <span class="muted small effort-text">{effortText(effort.load, effort.target)}{extraMin >= 10 ? ` Includes ${extraMin} Watch exercise min you didn't log.` : ''}</span>
          </div>
        )}
        {v.verdict === 'unknown' ? (
          <button class="secondary" onClick={() => runHealthSync(s.health)}>Update now</button>
        ) : (
          <div class="hero-foot">
            <span class="muted small">Updated {new Date(d.loadedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
            <button class="small-btn" onClick={() => runHealthSync(s.health)}>Update now</button>
          </div>
        )}
      </section>

      <CoachSuggestions />
      <CoachToday s={s} current={(g) => (t ? goalCurrents([g], s, t, d, f, log ?? null, today)[g.id] ?? null : null)} />
      <TestLine x={tests} b={d} />
      <AutoTags food={f} d={d} s={s} update={update} />
      {t && <StillSore d={t} marks={hurts} injuries={injuries} onFine={() => setTick((n) => n + 1)} onInjury={(i) => setInjuries([...injuries.filter((x) => x.id !== i.id), i])} />}
      {nextBlock}
      {planOpen && t && <PlanWeek s={s} t={t} b={d} log={log} update={update} onClose={() => setPlanOpen(false)} />}
      {shown.filter((k) => !(gameOnTop && k === 'game') && !NEXT_CARDS.includes(k)).map((k) => <Fragment key={k}>{folded(k)}</Fragment>)}
      <button class="link edit-today" onClick={() => setEditing(true)}>Edit Today's cards</button>
      {editing && <EditCards layout={layout} onClose={() => setEditing(false)} onChange={(l) => { setLayout(l); saveSettings({ today: l }).catch(() => {}); }} />}
    </>
  );
}

/** The line a quiet card folds to, or null when it should stand open: a short night, or the evening before bed. */
function quietLine(k: TodayCard, x: { s: Settings; d: BodyData; t: TrainingData | null; log: BodyLog | null; today: string; hour: number; sleepH: number | null }): string | null {
  if (k === 'sleep') return x.sleepH === null || x.sleepH < x.s.recovery.shortSleepH || x.hour >= 20 ? null : `${hm(x.sleepH)}, goal ${x.s.recovery.sleepTargetH} h`;
  if (k === 'movement') {
    const move = movement(x.d.daily ?? [], x.today).filter((m) => m.today !== null).slice(0, 2), fit = fitnessTrend(x.d.daily ?? [], x.today).overall;
    return [...move.map((m) => `${Math.round(m.today!).toLocaleString('en-GB')} ${m.unit || m.label.toLowerCase()}`), fit ? `fitness ${{ better: 'improving', steady: 'steady', worse: 'slipping' }[fit]}` : null].filter(Boolean).join(' · ') || null;
  }
  if (k === 'outlook') {
    // Open on the days you plan: Sunday and Monday.
    if (!x.t || [0, 1].includes(new Date().getDay())) return null;
    const days = daysAhead(x.s, x.t, x.d, 4, (x.s.training.plannedRest ?? []).filter((q) => q >= x.today), x.d.partyDates, null);
    return days.slice(1).map((q) => `${new Date(q.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short' })} ${q.kind === 'train' ? DAY_LABEL[q.day!] ?? q.day : q.kind === 'away' ? 'Away' : 'Rest'}`).join(' · ') || null;
  }
  return null;
}

function Fold({ k, title, line, children }: { k: string; title: string; line: string; children: ComponentChildren }) {
  const key = `gym:unfold:${k}`;
  const [open, setOpen] = useState(() => localStorage.getItem(key) === localDate());
  const set = (on: boolean) => { if (on) localStorage.setItem(key, localDate()); else localStorage.removeItem(key); setOpen(on); };
  if (open) return <>{children}<button class="link fold-less" onClick={() => set(false)}>Fold {title.toLowerCase()}</button></>;
  return (
    <button class="card morning-line" aria-expanded={false} onClick={() => set(true)}>
      <span><strong>{title}</strong> <span class="muted">{line}</span></span><span class="link">Show</span>
    </button>
  );
}

/** Edit sheet (idea 84): move cards up and down and switch them on or off. */
function EditCards({ layout, onChange, onClose }: { layout: { order?: string[]; hidden: string[]; open: boolean }; onChange: (l: { order: string[]; hidden: string[]; open: boolean }) => void; onClose: () => void }) {
  const order = todayLayout(layout.order, []);
  const hidden = new Set(layout.hidden), open = layout.open;
  return (
    <Sheet title="Today's cards" onClose={onClose} closeLabel="Done">
      <p class="hint">The score card stays at the top, then Next up, which holds the to-do cards in the order of the day. Hidden cards still come back while they need you (the morning check-in when the numbers look off).</p>
      <ul class="card-order">
        {order.map((k, i) => (
          <li>
            <label class="card-order-name"><input type="checkbox" checked={!hidden.has(k)}
              onChange={(e) => { const on = (e.target as HTMLInputElement).checked; onChange({ order, hidden: on ? layout.hidden.filter((x) => x !== k) : [...layout.hidden, k], open }); }} />
              {TODAY_LABEL[k]}</label>
            {NEXT_CARDS.includes(k) ? <span class="muted small">in Next up</span> : <><button class="icon-sm" aria-label={`Move ${TODAY_LABEL[k]} up`} disabled={i === 0} onClick={() => onChange({ order: moveCard(order, k, -1), hidden: layout.hidden, open })}>↑</button>
            <button class="icon-sm" aria-label={`Move ${TODAY_LABEL[k]} down`} disabled={i === order.length - 1} onClick={() => onChange({ order: moveCard(order, k, 1), hidden: layout.hidden, open })}>↓</button></>}
          </li>
        ))}
      </ul>
      <label class="card-order-name" style="margin:0.75rem 0"><input type="checkbox" checked={open} onChange={(e) => onChange({ order, hidden: layout.hidden, open: (e.target as HTMLInputElement).checked })} />Keep every card open (off: quiet cards fold to one line)</label>
      <button class="link" onClick={() => onChange({ order: [...TODAY_CARDS], hidden: [], open })}>Back to the default</button>
    </Sheet>
  );
}

function Tile({ label, value, unit, hint, good }: { label: string; value: string; unit?: string; hint: string; good: boolean | null }) {
  return (
    <div class="tile">
      <div class="tile-label">{label}</div>
      <div class="tile-value">{value}{unit && <small> {unit}</small>}</div>
      <div class={'tile-hint ' + (good === null ? '' : good ? 'ok' : 'off')}>{hint}</div>
    </div>
  );
}

const ILL = [['none', 'Fine'], ['cold_above_neck', 'Cold'], ['fever_aches_chest', 'Fever']] as const;

/** One-tap morning check-in: every tap saves straight away. */
function CheckIn({ d, row, update, ask, normal, tagList, feelAsk, tests, testAsk, noNight, drinkAsk }: { noNight: boolean; drinkAsk: boolean; tests: Experiments; testAsk: boolean; d: BodyData; row: RecoveryRow | null; update: (d: BodyData) => void; ask: number[] | null; normal: number | null; tagList: string[]; feelAsk: boolean }) {
  // Once you've said how you feel, the card folds into one line (tap to change).
  const [open, setOpen] = useState(false);
  const answered = !!row?.illness && (!feelAsk || row.feel != null) && (!drinkAsk || row.alcohol != null);
  if (answered && !open && !ask && !testAsk) {
    const bits = [row!.feel != null ? `feeling ${FEEL_WORD[row!.feel].toLowerCase()}` : null, ILL.find(([k]) => k === row!.illness)?.[1] ?? 'Fine', row!.alcohol ? 'drank last night' : null, row!.away ? 'slept away' : null,
      row!.soreness !== null ? `soreness ${row!.soreness}` : null, ...(row!.tags ?? []).map((t) => t.toLowerCase())].filter(Boolean);
    return (
      <button class="card morning-line" onClick={() => setOpen(true)} aria-label="This morning's check-in. Tap to change">
        <span><strong>This morning</strong> <span class="muted">{bits.join(' · ')}</span></span><span class="link">Change</span>
      </button>
    );
  }
  async function set(changes: Partial<RecoveryRow>) {
    const date = localDate();
    const id = row?.id ?? (await dayId(d.userId, date));
    const base: RecoveryRow = row ?? { id, date, sleep_h: null, hrv_ms: null, resting_hr: null, alcohol: null, away: null, illness: null, soreness: null };
    const next = { ...base, ...changes };
    save('recovery_days', { id, date, alcohol: next.alcohol, away: next.away, illness: next.illness, soreness: next.soreness, tags: next.tags ?? [], feel: next.feel ?? null });
    update({ ...d, recovery: [...d.recovery.filter((r) => r.date !== date), next].sort((a, b) => a.date.localeCompare(b.date)) });
  }
  const ill = row?.illness ?? 'none';
  const sore = row?.soreness ?? null;
  return (
    <section class="card">
      <h2 class="card-title">This morning</h2>
      {ask && (!row?.illness || row.illness === 'none') && (
        <p class="note">Resting HR has been high for {ask.length} mornings ({ask.join(', ')} bpm, normal {normal !== null ? Math.round(normal) : '–'}). Feeling ill? Mark it below.</p>
      )}
      <TestQuestion x={tests} />
      {!row?.illness && (
        <button class="primary" style="width:100%;margin-bottom:0.6rem" onClick={() => set({ illness: 'none', alcohol: row?.alcohol ?? (drinkAsk ? null : false), away: row?.away ?? false })}>Nothing special</button>
      )}
      {drinkAsk && row?.alcohol == null && (
        <>
          <p class="note feel-q">Your night looks different from usual. Did you drink alcohol yesterday?</p>
          <div class="segmented" role="group" aria-label="Alcohol yesterday" style="margin-bottom:0.6rem">
            <button class="seg" onClick={() => set({ alcohol: true })}>Yes</button><button class="seg" onClick={() => set({ alcohol: false })}>No</button>
          </div>
        </>
      )}
      <div class="toggles">
        {(!drinkAsk || row?.alcohol != null) && <button class={row?.alcohol ? 'toggle on' : 'toggle'} aria-pressed={!!row?.alcohol} onClick={() => set({ alcohol: !row?.alcohol })}>Drank last night</button>}
        <button class={row?.away ? 'toggle on' : 'toggle'} aria-pressed={!!row?.away} onClick={() => set({ away: !row?.away })}>Slept away</button>
      </div>
      {(feelAsk || row?.feel != null) && (
        <>
          <p class="note feel-q">{noNight ? 'There is no data from last night.' : 'The numbers look off this morning.'} How do you feel? Good or great keeps today's plan normal; low or off makes it lighter.</p>
          <div class="segmented feel" role="group" aria-label="How you feel, off to great">
            {[1, 2, 3, 4, 5].map((n) => <button class={row?.feel === n ? 'seg on' : 'seg'} aria-pressed={row?.feel === n} onClick={() => set({ feel: row?.feel === n ? null : n })}>{FEEL_WORD[n]}</button>)}
          </div>
        </>
      )}
      <div class="segmented" role="group" aria-label="Any illness">
        {ILL.map(([k, l]) => <button class={ill === k ? 'seg on' : 'seg'} aria-pressed={ill === k} onClick={() => set({ illness: k })}>{l}</button>)}
      </div>
      <div class="chips day-tags" role="group" aria-label="Yesterday">
        {tagList.map((t) => {
          const on = (row?.tags ?? []).includes(t);
          return <button class={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => set({ tags: on ? (row?.tags ?? []).filter((x) => x !== t) : [...(row?.tags ?? []), t] })}>{t}</button>;
        })}
      </div>
      <div class="sore">
        <span>Soreness</span>
        <input type="range" min={0} max={10} step={1} value={sore ?? 0} onChange={(e) => set({ soreness: Number((e.target as HTMLInputElement).value) })} aria-label="Soreness from 0 to 10" />
        <strong>{sore === null ? <span class="muted small">not set</span> : sore}</strong>
      </div>
    </section>
  );
}

/** Three headline numbers (idea 3): food left, steps, weight. Each opens its screen; creatine tick below. */
function Glance({ checkReady, s, f, update, log, weight, weightLow, weighedToday, parties, allowed }: {
  checkReady: boolean;
  s: Settings; f: FoodData | null; update: (d: FoodData) => void; log: BodyLog | null;
  weight: number | null; weightLow: boolean; weighedToday: boolean; parties: number; allowed: number;
}) {
  const today = localDate();
  const day = f?.days.find((x) => x.date === today) ?? null;
  const t = f ? dayTotals(today, today, f.entries, day, s.nutrition) : null;
  const target = useMemo(() => (f ? dayTarget(today, f.targets, s, cachedTraining()) : null), [f, s, today]);
  const streak = f ? creatineStreak(today, f.days) : 0;
  const took = !!day?.creatine;
  const kcalLeft = t && target ? target.kcal - t.kcal : null;
  const pLeft = t && target ? Math.max(0, Math.ceil(target.protein_floor - t.protein)) : null;
  const st = log?.steps?.length ? stepsSummary(log.steps, today, s.cardio.steps.dailyGoal) : null;
  const fill = st?.goal ? Math.min(100, ((st.today ?? 0) / st.goal) * 100) : null;
  return (
    <section class="card glance">
      <div class="glance-row">
        <button class="glance-cell area-food" onClick={() => go('food')}>
          <span class="muted tiny">{kcalLeft !== null && kcalLeft < 0 ? 'kcal over' : kcalLeft !== null ? 'kcal left' : 'kcal eaten'}</span>
          <strong>{t ? Math.abs(kcalLeft ?? Math.round(t.kcal)).toLocaleString('en-GB') : '–'}</strong>
          <small class="muted">{pLeft === null ? 'Food' : pLeft > 0 ? `${pLeft} g protein to go` : 'Protein reached'}</small>
        </button>
        <button class="glance-cell area-train" onClick={() => go('cardio')}>
          <span class="muted tiny">steps</span>
          <strong>{st?.today != null ? st.today.toLocaleString('en-GB') : '–'}</strong>
          {fill !== null ? <span class="steps-bar"><span style={{ width: `${fill}%` }} /></span> : <small class="muted">{st?.avg7 != null ? `avg ${st.avg7.toLocaleString('en-GB')}` : 'No sync yet'}</small>}
        </button>
        <button class="glance-cell area-progress" onClick={() => go('body')}>
          <span class="muted tiny">kg, 7-day avg</span>
          <strong class={weightLow ? 'muted' : ''}>{weight !== null ? weight.toFixed(1) : '–'}</strong>
          <small class={parties > allowed ? 'bad' : 'muted'}>{weighedToday ? 'Weighed today' : 'Not weighed yet'} · {parties}/{allowed} party</small>
        </button>
      </div>
      {f && (
        <div class="glance-foot">
          <button class={took ? 'toggle on' : 'toggle'} aria-pressed={took} onClick={async () => update(await saveDay(f, today, { creatine: !took }))}>
            {took ? 'Creatine taken' : 'Creatine'}{streak > 1 ? ` · ${streak} days` : ''}
          </button>
          {checkReady && (
            <button class="link" onClick={() => goStats('Food')}>Target check ready</button>
          )}
        </div>
      )}
    </section>
  );
}

/** Reminder for the 14-day tape and photo check-in: from 2 days before, on the day, and while late. */
function CheckinDue({ s, log }: { s: Settings; log: BodyLog | null }) {
  if (!log?.ready) return null;
  const due = currentDue(localDate(), log.checkins, s.body);
  if (!due || !['soon', 'today', 'late'].includes(due.state)) return null;
  const text = due.state === 'today' ? 'Check-in today' : due.state === 'late' ? `Check-in was due ${fmtDay(due.date, false)}` : `Check-in on ${fmtDay(due.date, false)}`;
  return (
    <section class={'card next' + (due.state === 'late' ? ' warn-card' : '')} onClick={() => go('body')}>
      <div>
        <div class="muted small">Tape and photos</div>
        <div class="next-day">{text}</div>
        <div class="muted small">Morning, fasted, after the toilet{due.state === 'late' ? `. Counts as skipped after ${s.body.checkin.skipAfterDaysLate} days` : ''}</div>
      </div>
      <button class="primary pill">Open</button>
    </section>
  );
}

/** This week's cardio, shown only on a day the plan gives a ride (see rules/cardioplan). */
function CardioCard({ s, log, t, b }: { s: Settings; log: BodyLog | null; t: TrainingData | null; b: BodyData }) {
  const plan = cardioPlanFor(s, t, b, log);
  if (!plan?.today) return null;
  return (
    <section class="card next" onClick={() => go('cardio')}>
      <div>
        <div class="muted small">Cardio</div>
        <div class="next-day">{plan.today === 'hard' ? 'Hard cardio, your pick' : 'Easy cardio, your pick'}</div>
        <div class="muted small">{plan.text}</div>
      </div>
      <button class="primary pill">Open</button>
    </section>
  );
}
