// Stats > Food: calories and protein per day vs band and floor, adherence, maintenance, the 14-day target check
// with one-tap accept, target history with reasons, and what each party day did.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import { useFood, saveTarget, type FoodData } from '../../data/food';
import type { BodyData } from '../../data/body';
import { bodyweightToday, type TrainingData } from '../../data/training';
import { byExercise } from '../../data/stats';
import { saveSettings } from '../../lib/settings';
import { addDays, localDate, fmtDay, uuid } from '../../lib/dates';
import { dayTotals, targetFor, onTarget, type Target } from '../../rules/nutrition';
import { cycledTargetOn } from '../../rules/food5';
import { adherence, openCheck, TOO_FEW, nextCheckFrom, targetCheck, partyEffect, type DayRow, type CheckResult } from '../../rules/target';
import { creatineStart } from '../../rules/links';
import { flagWeighIns, trend } from '../../rules/weight';
import { energyBalance } from '../../rules/balance';
import { stallStatus, type StatSession } from '../../rules/stats';
import { BarChart } from './charts';
import { useBodyLog, waistPair } from '../../data/bodylog';
import { Info, Loading } from '../ui';

const fmt = (x: number) => Math.round(x).toLocaleString('en-GB');
const sgn = (x: number, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(d);

export function NutritionStats({ s, b, t }: { s: Settings; b: BodyData | null; t: TrainingData }) {
  const [d, err, update] = useFood();
  if (!d) return <Loading err={err} />;
  return <View s={s} b={b} t={t} d={d} update={update} />;
}

function View({ s, b, t, d, update }: { s: Settings; b: BodyData | null; t: TrainingData; d: FoodData; update: (d: FoodData) => void }) {
  const today = localDate();
  const [range, setRange] = useState(28);
  const [log] = useBodyLog();
  const [startDate, setStartDate] = useState(s.nutrition.targetCheck.startDate);
  const current = targetFor(today, d.targets);
  const byDate = useMemo(() => new Map(d.days.map((x) => [x.date, x])), [d]);
  const rows: DayRow[] = useMemo(() => {
    const out: DayRow[] = [];
    for (let i = 59; i >= 1; i--) {
      const date = addDays(today, -i);
      out.push({ date, t: dayTotals(date, today, d.entries, byDate.get(date) ?? null, s.nutrition) });
    }
    return out;
  }, [d, s]);
  const shown = rows.slice(-range);
  // Days judged against their own target, with calorie cycling applied when it is on.
  const sessionDates = useMemo(() => t.sessions.map((q) => q.date), [t]);
  const dayTarget = (x: string) => cycledTargetOn(x, d.targets, s.nutrition.cycling, sessionDates);
  const adh = adherence(shown, dayTarget);

  // The first check date is saved once, counted every 14 days from the current target's start.
  useEffect(() => {
    if (startDate || !current) return;
    const first = nextCheckFrom(current.start_date, today, s.nutrition.targetCheck.everyDays);
    setStartDate(first);
    saveSettings({ nutrition: { targetCheck: { startDate: first } } }).catch(() => setStartDate(first));
  }, [current?.id]);

  const c = { ...s.nutrition.targetCheck, startDate };
  const flags = useMemo(() => (b ? flagWeighIns(b.weighIns, b.trips, s.body) : []), [b, s]);
  const sched = openCheck(today, c, d.targets, flags);
  const check = useMemo(() => {
    if (!sched?.open || !current || !b) return null;
    const date = sched.open;
    const fl = flagWeighIns(b.weighIns, b.trips, s.body);
    // A lift counts as stalled for 2 weeks if it was stalled on the check day and 14 days before.
    const per = byExercise(t, s.training.sore);
    const bw = bodyweightToday(t);
    const stalledAt = (sess: StatSession[], ex: TrainingData['exercises'][number], at: string) =>
      stallStatus(ex, sess.filter((x) => x.date < at), s.training.maxRepsForProjection, { windowDays: s.training.e1rmWindowDays, since: s.body.startDate, bw }).stalled;
    const weeks = c.raiseIfStallWeeks * 7;
    const stalled = t.exercises.filter((e) => e.active).filter((ex) => {
      const sess = per.get(ex.id) ?? [];
      return stalledAt(sess, ex, date) && stalledAt(sess, ex, addDays(date, -weeks));
    }).map((e) => e.name);
    return targetCheck(date, fl, rows, current, stalled, c, waistPair(log, date),
      creatineStart(d.days.filter((x) => x.creatine).map((x) => x.date), date, s.tips.creatineWaterDays));
  }, [sched?.open, d, b, t, s, log]);

  /** Moves the check (and every later one) to start from `date`. */
  function moveCheck(date: string) {
    setStartDate(date);
    saveSettings({ nutrition: { targetCheck: { startDate: date } } }).catch(() => {});
  }

  function answer(r: CheckResult, accept: boolean) {
    if (!current || !sched?.open) return;
    const base = accept && r.proposed ? r.proposed : { ...current, maintenance: r.maintenance ?? current.maintenance ?? null };
    const { id: _i, start_date: _s, reason: _r, ...vals } = base as Target;
    const row: Target = { ...vals, id: uuid(), start_date: today, reason: `Check ${fmtDay(sched.open, false)}: ${accept ? r.reasons.join(' ') : `kept by choice. ${r.reasons.join(' ')}`}` };
    update(saveTarget(d, row));
    // After a second try the two weeks count from today.
    if (sched.retry) moveCheck(addDays(today, c.everyDays));
  }

  const parties = d.parties.filter((p) => p.date < today).sort((a, x) => x.date.localeCompare(a.date)).slice(0, 8);
  const fl = useMemo(() => (b ? flagWeighIns(b.weighIns, b.trips, s.body) : []), [b, s]);
  const partyDates = b?.partyDates ?? d.parties.map((p) => p.date);

  const cls = (r: DayRow) => {
    const o = onTarget(r.t, dayTarget(r.date));
    // Adherence-neutral: on target is green, every other day is plain grey (no red or orange days).
    return o === true ? 'good' : 'off';
  };

  return (
    <>
      {check && sched?.open && (
        <section class="card check-card">
          <h2 class="card-title">Target check, {sched.retry ? 'second try' : fmtDay(sched.open, false)}</h2>
          <CheckView r={check} current={current!} />
          <div class="row-gap" style="margin-top:0.6rem">
            {(check.action === 'raise' || check.action === 'lower') && <button class="primary" onClick={() => answer(check, true)}>Accept {check.action === 'raise' ? '+' : '−'}{c.stepKcal} kcal</button>}
            <button class={check.action === 'raise' || check.action === 'lower' ? 'secondary' : 'primary'} onClick={() => answer(check, false)}>{check.action === 'raise' || check.action === 'lower' ? 'Keep the target' : 'OK'}</button>
          </div>
        </section>
      )}
      {sched?.open && !b && <section class="card"><p class="muted">Loading weigh-ins for the target check…</p></section>}

      <section class="card">
        <div class="segmented small-seg" role="group" aria-label="Range">
          {[14, 28, 56].map((n) => <button class={n === range ? 'seg on' : 'seg'} onClick={() => setRange(n)}>{n} days</button>)}
        </div>
        <div class="row-between" style="margin-top:0.5rem">
          <div>
            <div class="big-stat">{adh.pct === null ? '–' : `${Math.round(adh.pct * 100)}%`}<small> on target</small></div>
            <p class="stat-sub">{adh.on} of {adh.n} days inside the calorie band and over the protein minimum</p>
          </div>
        </div>
        <h3 class="sub-title">Calories</h3>
        <BarChart label="Calories per day" unit="kcal" ref={current?.kcal} refLabel={current ? `${fmt(current.kcal)} target` : undefined} fmt={fmt}
          bars={shown.map((r) => ({ date: r.date, y: r.t.status === 'empty' ? null : r.t.kcal, cls: cls(r), note: r.t.status === 'estimated' ? 'estimated' : r.t.status === 'partly' ? 'meals missing' : undefined }))} />
        <h3 class="sub-title">Protein</h3>
        <BarChart label="Protein per day" unit="g" ref={current?.protein_floor} refLabel={current ? `${current.protein_floor} g minimum` : undefined}
          bars={shown.map((r) => ({ date: r.date, y: r.t.status === 'empty' ? null : r.t.protein, cls: r.t.protein >= (targetFor(r.date, d.targets)?.protein_floor ?? 0) ? 'good' : 'off' }))} />
        <p class="hint">Green on target, grey otherwise. Tap a bar for its numbers.</p>
      </section>

      <EnergyBalance rows={rows.slice(-30)} maintenance={current?.maintenance ?? null} perWeek={b ? trend(fl, today, 28)?.perWeek ?? null : null} kcalPerKg={c.kcalPerKg} />
      <section class="card">
        <h2 class="card-title">Target</h2>
        {current ? (
          <p class="small">{fmt(current.kcal)} kcal ({fmt(current.kcal_low)} to {fmt(current.kcal_high)}), protein {current.protein} g (minimum {current.protein_floor}), net carbs {current.net_carbs ?? '–'} g, fat {current.fat ?? '–'} g. Since {fmtDay(current.start_date, false)}.</p>
        ) : <p class="muted">No target yet.</p>}
        {current?.maintenance && <p class="small">Estimated maintenance: <strong>~{fmt(current.maintenance)} kcal</strong> (recomputed at every check).</p>}
        {sched && <p class="muted small">{sched.open ? 'A check is waiting above.' : current?.reason?.includes(TOO_FEW) ? `The last check had too few weigh-ins. It comes back as soon as you have ${c.minCleanPerWeek} usable ones in each of two weeks, at the latest on ${fmtDay(sched.next, false)}.` : `Next check ${fmtDay(sched.next, false)}, then every ${c.everyDays} days.`}</p>}
        {sched && !sched.open && (
          <div class="row-gap" style="margin-top:0.3rem">
            {sched.next <= addDays(today, 2) && <button class="secondary" onClick={() => moveCheck(today)}>Do the check now</button>}
            <button class="secondary" onClick={() => moveCheck(addDays(sched.next, 1))}>Move it a day later</button>
          </div>
        )}
        <h3 class="sub-title">History</h3>
        {[...d.targets].sort((a, x) => x.start_date.localeCompare(a.start_date)).map((x) => (
          <div class="history-row">
            <div class="row-between small"><strong>{fmtDay(x.start_date, false)}</strong><span>{fmt(x.kcal)} kcal, {x.protein} g P</span></div>
            {x.reason && <p class="muted small">{x.reason}</p>}
          </div>
        ))}
      </section>

      {parties.length > 0 && (
        <section class="card">
          <h2 class="card-title">Party days <Info>Weight after a party is mostly water and food in the gut; it usually settles within 3 days.</Info></h2>
          {parties.map((p) => {
            const e = partyEffect(p.date, fl, b?.recovery ?? [], partyDates);
            return (
              <div class="history-row">
                <div class="row-between small"><strong>{fmtDay(p.date, false)}</strong><span>{p.est_kcal ? `${fmt(p.est_kcal)} kcal` : 'kcal unknown'}{p.alcohol_g ? `, ${Math.round(p.alcohol_g)} g alcohol` : ''}</span></div>
                <p class="muted small">Next 3 days: weight {e.weightChange === null ? 'no weigh-ins' : `${sgn(e.weightChange)} kg vs the week before`}, sleep {e.sleepChange === null ? 'no data' : `${sgn(e.sleepChange)} h vs normal`}.</p>
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}

function CheckView({ r, current }: { r: CheckResult; current: Target }) {
  return (
    <>
      <p class={r.action === 'skip' ? 'warn-text' : ''}><strong>{r.reasons.join(' ')}</strong></p>
      <ul class="facts-list small">
        <li>Clean weigh-ins: {r.cleanPerWeek[0]} and {r.cleanPerWeek[1]} in the two weeks.</li>
        {r.trend && <li>Trend: {sgn(r.trend.perWeek, 2)} kg/week, likely {sgn(r.trend.low, 2)} to {sgn(r.trend.high, 2)}.</li>}
        {r.intake && <li>Intake: {fmt(r.intake.kcal)} kcal a day over {r.intake.days} fully logged days.</li>}
        {r.maintenance !== null && <li>Maintenance: about {fmt(r.maintenance)} kcal a day (rough: 7,700 kcal per kg is weak during a recomp).</li>}
        {r.maintenance === null && r.action !== 'skip' && <li>Maintenance: not clear from these two weeks, so the last good number stays{current.maintenance ? ` (${fmt(current.maintenance)} kcal)` : ''}.</li>}
        {r.proposed && r.action !== 'keep' && <li>New target: {fmt(r.proposed.kcal)} kcal ({fmt(r.proposed.kcal_low)} to {fmt(r.proposed.kcal_high)}), net carbs {r.proposed.net_carbs} g (was {current.net_carbs}); protein and fat stay.</li>}
      </ul>
    </>
  );
}

/** Last 30 days: intake against the estimated maintenance, the weight change that predicts, and what the scale did. */
function EnergyBalance({ rows, maintenance, perWeek, kcalPerKg }: { rows: DayRow[]; maintenance: number | null; perWeek: number | null; kcalPerKg: number }) {
  const e = energyBalance(rows, maintenance, perWeek, kcalPerKg);
  if (!e) return null;
  const word = e.balance < -50 ? 'under' : e.balance > 50 ? 'over' : 'about at';
  return (
    <section class="card">
      <h2 class="card-title">Energy balance, last 30 days <Info>A gap between the two is usually water, glycogen or days not fully logged; muscle gain in a recomp also hides fat loss on the scale.</Info></h2>
      <div class="big-stat">{e.balance > 0 ? '+' : e.balance < 0 ? '−' : ''}{fmt(Math.abs(e.balance))}<small> kcal a day</small></div>
      <p class="stat-sub">{fmt(e.intake)} kcal a day over {e.days} logged days, {word} your maintenance of about {fmt(e.maintenance)}.</p>
      <p class="small">That predicts <strong>{sgn(e.expectedPerWeek, 2)} kg/week</strong>{e.actualPerWeek !== null ? <>; the scale trend is <strong>{sgn(e.actualPerWeek, 2)} kg/week</strong>.</> : '.'}</p>
    </section>
  );
}
