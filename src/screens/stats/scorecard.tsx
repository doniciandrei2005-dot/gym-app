// Stats > Week: the weekly scorecard for the last full Monday-Sunday week, how last week's actions went,
// and this week's actions (the app's own, from the rules, plus up to a few you type).
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { TrainingData } from '../../data/training';
import { bodyweightToday } from '../../data/training';
import type { BodyData } from '../../data/body';
import { useFood } from '../../data/food';
import { useBodyLog, saveAction, type BodyLog, type WeekAction } from '../../data/bodylog';
import { byExercise } from '../../data/stats';
import { addDays, localDate, fmtDay, uuid } from '../../lib/dates';
import { weekStart } from '../../rules/stats';
import { flagWeighIns } from '../../rules/weight';
import { dayTotals, targetFor, type Target } from '../../rules/nutrition';
import { scorecard, ruleActions, actionDone, type Scorecard } from '../../rules/scorecard';
import { Loading } from '../ui';
import { DAY_NAME as DAY } from '../../lib/days';

const sgn = (x: number, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x).toFixed(d);
type Tone = 'ok' | 'warn' | 'bad' | '';

export function WeekScorecard({ s, b, t }: { s: Settings; b: BodyData | null; t: TrainingData }) {
  const [log, err, update] = useBodyLog();
  const [food] = useFood();
  const today = localDate();
  const from = addDays(weekStart(today), -7);
  const card = useMemo(() => {
    const fl = b ? flagWeighIns(b.weighIns, b.trips, s.body) : [];
    const byDate = food ? new Map(food.days.map((x) => [x.date, x])) : null;
    const rows = food && byDate ? [...Array(7).keys()].map((i) => { const d = addDays(from, i); return { date: d, t: dayTotals(d, today, food.entries, byDate.get(d) ?? null, s.nutrition) }; }) : null;
    return scorecard({
      weekStart: from, today, s,
      sessions: t.sessions, exercises: t.exercises, perExercise: byExercise(t, s.training.sore), bodyweight: bodyweightToday(t),
      weighIns: fl, recovery: b?.recovery ?? [], partyDates: b?.partyDates ?? [],
      food: rows, targets: food?.targets ?? [], checkins: log?.checkins ?? [], cardio: log?.cardio ?? [],
    });
  }, [t, b, food, log, s]);
  if (!log) return <Loading err={err} />;
  const protein = food ? targetFor(today, food.targets)?.protein_floor ?? null : null;
  return (
    <>
      {err && <p class="note">{err}</p>}
      <Card c={card} s={s} ready={log.ready} />
      <Actions log={log} update={update} s={s} week={from} title="How last week's actions went" answer />
      <ThisWeek log={log} update={update} s={s} card={card} protein={protein} targets={food?.targets ?? []} />
    </>
  );
}

function Line({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone: Tone }) {
  return (
    <div class="score-line">
      <div><span>{label}</span>{sub && <small>{sub}</small>}</div>
      <strong class={tone ? `badge ${tone}` : 'badge'}>{value}</strong>
    </div>
  );
}

function Card({ c, s, ready }: { c: Scorecard; s: Settings; ready: boolean }) {
  const sess = c.sessions;
  const types = Object.entries(sess.byType).map(([k, n]) => `${DAY[k] ?? k} ${n}`).join(', ');
  const ci = c.checkin;
  const ciText = !ci ? 'None due' : ci.state === 'done' ? `Done ${fmtDay(ci.checkin!.date, false)}` : ci.state === 'skipped' ? 'Skipped' : ci.state === 'late' ? 'Late' : `Due ${fmtDay(ci.date, false)}`;
  const f = c.food;
  return (
    <section class="card">
      <h2 class="card-title">Week {fmtDay(c.from, false)} to {fmtDay(c.to, false)}</h2>
      <Line label="Sessions" value={sess.planned ? `${sess.done} of ${sess.planned}` : String(sess.done)}
        sub={[types, sess.notCounted ? `${sess.notCounted} not counted for progress` : ''].filter(Boolean).join('. ') || undefined}
        tone={sess.planned ? (sess.done >= sess.planned ? 'ok' : sess.done >= sess.planned - 1 ? 'warn' : 'bad') : ''} />
      <Line label="Lifts" value={c.deload.length ? `${c.deload.length} deload watch` : c.stalled.length ? `${c.stalled.length} stalled` : 'No stalls'}
        sub={[...c.deload.map((n) => `${n} (deload watch)`), ...c.stalled].join(', ') || undefined}
        tone={c.deload.length ? 'bad' : c.stalled.length ? 'warn' : 'ok'} />
      <Line label="Weight, 7-day average" value={c.weight.avg !== null ? `${c.weight.avg.toFixed(1)} kg` : '–'}
        sub={[c.weight.vsPrev !== null ? `${sgn(c.weight.vsPrev, 2)} kg vs the week before` : '', c.weight.trend ? `trend ${sgn(c.weight.trend.perWeek, 2)} kg/wk` : '', c.weight.low ? `only ${c.weight.n} clean weigh-in${c.weight.n === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ') || undefined}
        tone={c.weight.low ? 'warn' : ''} />
      {f && <Line label="Food on target" value={f.pct !== null ? `${f.on} of ${f.n} days` : '–'}
        sub={[f.pct !== null ? `${Math.round(f.pct * 100)}%` : '', f.proteinMisses ? `protein under the minimum on ${f.proteinMisses}` : '', f.estimated ? `${f.estimated} estimated` : '', f.missing ? `${f.missing} not fully logged` : ''].filter(Boolean).join(', ') || undefined}
        tone={f.pct !== null && f.pct >= 0.8 ? 'ok' : ''} />}
      <Line label="Party days" value={String(c.party.week)} sub={`${c.party.month} of ${c.party.allowance} this month`}
        tone={c.party.month > c.party.allowance ? 'bad' : c.party.month === c.party.allowance ? 'warn' : 'ok'} />
      <Line label={`Nights under ${s.recovery.shortSleepH} h`} value={`${c.shortSleep} of ${c.sleepNights}`} tone={c.shortSleep === 0 ? 'ok' : c.shortSleep <= 2 ? 'warn' : 'bad'} />
      {ready && <Line label="Check-in" value={ciText} tone={!ci ? '' : ci.state === 'done' ? 'ok' : ci.state === 'skipped' ? 'bad' : 'warn'} />}
      {ready && <Line label="Hard cardio session" value={`${c.cardio.fourByFour} of 1`} sub={c.cardio.sprint ? `${c.cardio.sprint} sprint finisher${c.cardio.sprint === 1 ? '' : 's'}` : undefined} tone={c.cardio.fourByFour ? 'ok' : 'warn'} />}
      {c.targetCheckDue && <Line label="Target check" value={fmtDay(c.targetCheckDue, false)} tone="" />}
      {!s.scorecard.plannedSessionsPerWeek && sess.planned !== null && <p class="note">Planned = your average of the 4 weeks before, rounded.</p>}
    </section>
  );
}

/** Actions of one week. With `answer`, each gets Done / Not done. */
function Actions({ log, update, week, title, answer }: { log: BodyLog; update: (d: BodyLog) => void; s: Settings; week: string; title: string; answer?: boolean }) {
  const list = log.actions.filter((a) => a.week_start === week).sort((a, c) => a.position - c.position);
  if (!list.length) return null;
  const set = (a: WeekAction, done: boolean) => update(saveAction(log, { ...a, done: a.done === done ? null : done }));
  return (
    <section class="card">
      <h2 class="card-title">{title}</h2>
      {list.map((a) => (
        <div class="action-line">
          <p>{a.text}{a.origin === 'rule' && <small class="muted"> · from the rules</small>}</p>
          {answer && <div class="action-btns">
            <button class={a.done === true ? 'pill on' : 'pill'} onClick={() => set(a, true)}>Done</button>
            <button class={a.done === false ? 'pill on' : 'pill'} onClick={() => set(a, false)}>Not done</button>
          </div>}
        </div>
      ))}
    </section>
  );
}

function ThisWeek({ log, update, s, card, protein, targets }: { targets: Target[]; log: BodyLog; update: (d: BodyLog) => void; s: Settings; card: Scorecard; protein: number | null }) {
  const week = addDays(card.to, 1);
  const mine = log.actions.filter((a) => a.week_start === week);
  const typed = mine.filter((a) => a.origin === 'typed');
  const [text, setText] = useState('');

  // The rules' actions for this week are saved once, so next week's scorecard can ask how they went.
  useEffect(() => {
    if (!log.ready || mine.some((a) => a.origin === 'rule')) return;
    let d = log;
    ruleActions(card, s, protein).forEach((t, i) => {
      d = saveAction(d, { id: uuid(), week_start: week, position: 100 + i, text: t, origin: 'rule', done: null });
    });
    if (d !== log) update(d);
  }, [log.ready, week]);

  if (!log.ready) return <section class="card empty">Actions appear once the database update for this step has been run.</section>;
  const add = () => {
    const t = text.trim();
    if (!t || typed.length >= s.scorecard.maxTypedActions) return;
    update(saveAction(log, { id: uuid(), week_start: week, position: typed.length, text: t, origin: 'typed', done: null }));
    setText('');
  };
  const list = [...mine].sort((a, c) => a.position - c.position);
  return (
    <section class="card">
      <h2 class="card-title">This week's actions</h2>
      {list.map((a) => {
        const done = a.done === true || (a.origin === 'rule' && actionDone(a.text, { monday: week, today: localDate(), cardio: log.cardio, checkins: log.checkins, targets, s }) === true);
        return <div class="action-line"><p class={done ? 'muted' : ''}>{done ? '✓ ' : ''}{a.text}{a.origin === 'rule' && <small class="muted"> · {done ? 'done' : 'from the rules'}</small>}</p></div>;
      })}
      {typed.length < s.scorecard.maxTypedActions && (
        <form class="action-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input type="text" placeholder="Add your own" value={text} onInput={(e) => setText((e.target as HTMLInputElement).value)} maxLength={160} />
          <button class="primary pill" type="submit" disabled={!text.trim()}>Add</button>
        </form>
      )}
      <p class="note">Up to {s.scorecard.maxTypedActions} of your own. Next week's scorecard asks how each one went.</p>
    </section>
  );
}
