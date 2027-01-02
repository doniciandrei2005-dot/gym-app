import { estimateMinutes, minutesPerSet, setsLeft, finishAt } from '../rules/estimate';
import { ExerciseSheet } from './ExerciseSheet';
import { MuscleFigure, ExerciseFigure } from './stats/figure';
import { sessionMuscles } from '../rules/synergists';
import { muscleWeights } from '../rules/stats';
import { shareData, shareCard } from '../lib/sharecard';
import { setRestAlert } from '../lib/restpush';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useSettings, saveSettings } from '../lib/settings';
import type { Settings } from '../config/defaults';
import { cached, useTraining, historyFor, storeCache, dropSessionFromCache, type TrainingData, type HistSet } from '../data/training';
import { absPlan, buildSession, planItem, soreSwap, suggestedDay, todayAdjust } from '../data/plan';
import { go } from '../lib/route';
import { useActive, setActive, saveSessionRow, saveSetRow, currentItemKey, type ActiveSession, type SessionItem, type LoggedSet } from '../data/session';
import { usePending, softDelete, save } from '../data/outbox';
import { supabase } from '../lib/supabase';
import { e1rm } from '../rules/brzycki';
import { adjustAfterSet, effectiveLoad, followWeight } from '../rules/recommend';
import { warmupPlan, type WarmupSet } from '../rules/warmup';
import { gateVerdict, goHome } from '../rules/gate';
import { platesPerSide } from '../rules/plates';
import { BAR_LOADINGS, type Exercise } from '../rules/types';
import { ExerciseForm } from './Program';
import { libraryFor, searchLibrary, fromLibrary, swapOptions, MOVEMENTS, type LibraryExercise } from '../data/library';
import { uuid, fmtDay } from '../lib/dates';
import { Info, Sheet, Switch, Loading } from './ui';
import { soreNow } from './sore';
import { useBody } from '../data/body';
import { verdictFor, GATE_SHORT_REASON } from '../rules/recovery';
import { travelPick, onTrip, KIT_LABEL, type Kit } from '../rules/travel';
import { LIBRARY } from '../data/library';
import { buildModel, freshOf, type Model } from '../data/model';
import { useStrains } from '../data/strain';
import { planForToday, STRENGTH_LABEL, type StrengthKey } from '../rules/model';
import { localDate, addDays } from '../lib/dates';
import { parseSpoken } from '../rules/voice';
import { sessionStory } from '../rules/story';
import { PUMP_WORD, feedbackOf, sessionFelt, type ExFeedback, type SessionFeedback } from '../rules/feedback';
import { cachedBody } from '../data/body';
import { balanceAt, tapesOf } from '../data/strengthbalance';
import { trimToTime, rampBack, scaleSets, missedDays, tripDates, restAdvisedDates } from '../rules/plan5';
import { useWakeLock } from '../lib/wakelock';
import { beep, unlockAudio } from '../lib/beep';
import { adaptiveRest, restPairs, usualKept } from '../rules/rest';
import { useBodyLog, type Cardio as CardioRow } from '../data/bodylog';
import { sprintDue, sprintReps } from '../rules/cardio';
import { gameFrom } from '../data/game';
import { cachedFood } from '../data/food';
import { cachedBodyLog } from '../data/bodylog';
import { levelFrom, planBeatsBest, type Level, type XpItem } from '../rules/game';
import { XpBar } from './Game';
import { PainSheet } from './PainSheet';
import { openPain } from '../data/pain';
import { StillSore } from './StillSore';
import { loadInjuries, loadSessionPlan, markSessionPlanUsed } from '../data/coach';
import { coachLinked } from '../data/coachsnap';
import { SessionDebrief } from './Coach';
import { avoidInjured, injuredBy, applySessionPlan, type Injury, type SessionPlan } from '../data/coachday';
import { DAY_NAME as DAY_LABEL } from '../lib/days';

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
/** One line for a planned exercise, e.g. "3 × 55 kg · 9/7/7" (reps per set; "+" = at least). */
export function planLine(plan: { weight: number; reps: number; min?: boolean }[]): string {
  if (!plan.length) return '';
  const sameW = plan.every((p) => p.weight === plan[0].weight);
  const reps = plan.map((p) => `${p.reps}${p.min ? '+' : ''}`).join('/');
  return sameW ? `${plan.length} × ${fmt(plan[0].weight)} kg · ${reps}` : plan.map((p) => `${fmt(p.weight)}×${p.reps}${p.min ? '+' : ''}`).join('  ');
}

export function Train() {
  const settings = useSettings();
  const [data, err, reload, setData] = useTraining();
  const active = useActive();
  const [summary, setSummary] = useState<{ s: ActiveSession; d: TrainingData } | null>(null);
  useWakeLock(!!active);

  if (!settings || !data) return <Loading err={err} />;
  if (summary) return <Summary s={summary.s} d={summary.d} onClose={() => { setSummary(null); reload(); }} />;
  if (!active) return <Start d={data} s={settings} err={err} onChange={setData} />;
  return <SessionView a={active} d={data} s={settings} onFinish={(s) => setSummary({ s, d: data })} />;
}

/** Soft-deletes a session and its sets (kept in the database with history, hidden everywhere). */
function deleteSession(d: TrainingData, sessionId: string, extraSetIds: string[] = []) {
  const ids = new Set([...d.sets.filter((x) => x.session_id === sessionId && x.id).map((x) => x.id!), ...extraSetIds]);
  ids.forEach((id) => softDelete('sets', id));
  softDelete('sessions', sessionId);
  return dropSessionFromCache(sessionId);
}

/** Minutes per working set at your pace (or from the settings before there is enough history). */
function perSetOf(d: TrainingData, s: Settings): number {
  return minutesPerSet(d.sessions, d.sets) ?? (s.training.setSeconds + s.training.restSeconds) / 60;
}

/** "a set off Rows, Curls left out" from trimToTime's cut list. */
function cutText(cut: string[], name: (id: string) => string): string {
  const sets = new Map<string, number>(), drop: string[] = [];
  for (const c of cut) { const [k, id] = c.split(':'); if (k === 'drop') drop.push(id); else sets.set(id, (sets.get(id) ?? 0) + 1); }
  const parts = [...sets].filter(([id]) => !drop.includes(id)).map(([id, n]) => `${n === 1 ? 'a set' : `${n} sets`} off ${name(id)}`);
  if (drop.length) parts.push(`${drop.map(name).join(', ')} left out`);
  return parts.join(', ');
}

function Start({ d, s, err, onChange }: { d: TrainingData; s: Settings; err: string; onChange: (d: TrainingData) => void }) {
  const sug = suggestedDay(d, s);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState<string | null>(null);
  const recent = [...d.sessions].sort((a, b) => b.date.localeCompare(a.date) || (b.started_at ?? '').localeCompare(a.started_at ?? '')).slice(0, more ? 30 : 6);
  const countSets = (id: string) => d.sets.filter((x) => x.session_id === id).length;
  const [day, setDay] = useState(sug.dayType);
  useEffect(() => setDay(sug.dayType), [sug.dayType]);
  const ab = useMemo(() => absPlan(d, s), [d, s]);
  const [absOn, setAbsOn] = useState(!!ab.suggested);
  useEffect(() => setAbsOn(!!ab.suggested), [ab.suggested]);
  const [body] = useBody();
  const adj = useMemo(() => {
    return todayAdjust(d, body ?? null, s, localDate());
  }, [body, s, d]);
  const [adjOn, setAdjOn] = useState(true);
  const away = !!body && onTrip(localDate(), body.trips);
  const [kit, setKit] = useState<Kit>('gym');
  const [kitOpen, setKitOpen] = useState(false);
  const effective = !adj ? undefined : adjOn ? adj : { mode: 'normal' as const, exclude: adj.exclude };
  const base = useMemo(() => buildSession(d, s, day, absOn, effective), [d, s, day, absOn, adj, adjOn]);
  /** With a travel kit: each item swapped (or left out) for one the gym has. Library picks become your exercises on Start. */
  const picks = useMemo(() => kit === 'gym' ? null : base.items.map((it) => {
    const ex = d.exercises.find((e) => e.id === it.exerciseId)!;
    return { it, pick: travelPick(ex, d.exercises, LIBRARY, kit) };
  }), [base, kit, d]);
  const swapped = useMemo(() => {
    if (!picks) return base;
    const bw = base.bodyweight;
    const items = picks.filter((p) => !('none' in p.pick)).map(({ it, pick }, i) => {
      if ('keep' in pick) return { ...it, position: i };
      if ('none' in pick) return it;
      const id = 'mine' in pick ? pick.mine.id : `lib:${pick.lib.key}`;
      if ('lib' in pick) return { ...it, exerciseId: id, position: i };
      const ni = planItem(d, s, day, id, { id: it.slotId ?? '', sets: it.plan.length, position: i, start_weight: null }, bw, i, it.isAbs);
      ni.slotId = it.slotId;
      return ni;
    });
    return { ...base, items };
  }, [base, picks]);
  // Round 3: muscle recovery (with cardio and your own speeds) and expected strength shape today's plan.
  const [log] = useBodyLog();
  const strains = useStrains(d, s.profile.birthYear, s.profile.sex);
  const model = useMemo(() => buildModel(d, body ?? null, log?.ready ? log.cardio : [], s, localDate(), Date.now(),
    swapped.items.map((it) => it.exerciseId).filter((x) => !x.startsWith('lib:')), strains), [d, body, log, s, swapped, strains]);
  const [fitOn, setFitOn] = useState(true);
  const muscleOf = (id: string) => d.exercises.find((e) => e.id === id)?.muscle ?? null;
  const fitted = useMemo(() => planForToday(swapped.items, muscleOf, model.fresh, model.expected?.pct ?? null), [swapped, model]);
  const preview0 = useMemo(() => fitOn && (fitted.tired.length || fitted.low) ? { ...swapped, items: fitted.items } : swapped, [swapped, fitted, fitOn]);
  // Round 5: back after illness or a break (61), a missed day (62), short on time (57).
  const today = localDate();
  const ill = useMemo(() => (body?.recovery ?? []).filter((r) => r.illness && r.illness !== 'none').map((r) => r.date), [body]);
  const ramp = useMemo(() => (adj && adj.mode !== 'normal') ? null : rampBack(d.sessions.map((x) => x.date), ill, today, s.tips.breakDays), [d, ill, adj, s]);
  const [rampOn, setRampOn] = useState(true);
  // Not missed: ill, away, a day you marked as rest, or a day recovery said rest.
  const excused = useMemo(() => [...ill, ...(body ? tripDates(body.trips, addDays(today, -14), today) : []), ...(s.training.plannedRest ?? []),
    ...(body ? restAdvisedDates(addDays(today, -14), addDays(today, -1),
      (dt) => verdictFor(body.recovery, dt, { trips: body.trips, partyDates: body.partyDates }, s.recovery).verdict === 'rest') : [])], [ill, body, s]);
  const missed = useMemo(() => missedDays(d.sessions.map((x) => x.date), today, excused, s.training.maxSessionsInARow), [d, excused, s]);
  const [missedPick, setMissedPick] = useState<'plan' | 'skip' | null>(null);
  const nextType = s.training.rotation[(s.training.rotation.indexOf(sug.dayType) + 1) % s.training.rotation.length];
  const perSetMin = perSetOf(d, s);
  const [timeCap, setTimeCap] = useState<number | null>(null);
  // Short on time focuses on the session's weakest muscles (18 Dec): from the muscle balance (strength levels and tape).
  const balance = useMemo(() => timeCap ? balanceAt(d, s, today, preview0.bodyweight ?? null, tapesOf(log ?? null)) : null, [timeCap, d, s, today, preview0.bodyweight, log]);
  const focus = useMemo(() => {
    if (!balance) return undefined;
    const z = new Map(balance.muscles.map((m) => [m.muscle, m.z - balance.median]));
    const lag = new Set(balance.lagging.map((m) => m.muscle));
    const prim = (id: string) => id.startsWith('lib:') ? [LIBRARY.find((l) => `lib:${l.key}` === id)?.muscle ?? ''] : muscleWeights(d.exercises.find((e) => e.id === id)).filter(([, w]) => w === 1).map(([m]) => m);
    return {
      rank: (it: { exerciseId: string }) => { const v = prim(it.exerciseId).map((m) => z.get(m)).filter((x): x is number => x !== undefined); return v.length ? Math.min(...v) : 0; },
      keep: (it: { exerciseId: string }) => prim(it.exerciseId).some((m) => lag.has(m)),
      muscles: (id: string) => prim(id).filter((m) => lag.has(m)),
    };
  }, [balance, d]);
  const shaped = useMemo(() => {
    let items = preview0.items;
    if (ramp && rampOn) items = scaleSets(items, ramp.frac);
    // Skipped day: its first 2 main lifts join today's session, 2 sets each, unless already in it.
    if (missedPick === 'skip' && day === nextType) {
      const extra = buildSession(d, s, sug.dayType, false, effective).items.filter((it) => !it.isAbs && !items.some((x) => x.exerciseId === it.exerciseId)).slice(0, 2)
        .map((it) => ({ ...it, plan: it.plan.slice(0, 2) }));
      const k = items.findIndex((it) => it.isAbs);
      items = k < 0 ? [...items, ...extra] : [...items.slice(0, k), ...extra, ...items.slice(k)];
    }
    let cut: string[] = [], kept: string[] = [];
    if (timeCap) {
      const ex = new Map(items.map((it) => [it.key, it.exerciseId]));
      const t = trimToTime(items, timeCap, perSetMin, 2, focus); items = t.items;
      cut = t.cut.map((c) => { const [k, key] = c.split(':'); return `${k}:${ex.get(key) ?? key}`; });
      // Weak muscles whose accessories were cut last (only worth saying when something was cut).
      if (focus) kept = [...new Set(t.kept.flatMap((key) => focus.muscles(ex.get(key) ?? '')))];
    }
    return { items: items.map((it, i) => ({ ...it, position: i })), cut, kept };
  }, [preview0, ramp, rampOn, missedPick, day, nextType, timeCap, perSetMin, d, s, effective, sug.dayType, focus]);
  // Coach round 2: injuries keep their movements out (idea 18); today's session as edited in the Claude chat (idea 12).
  const [injuries, setInjuries] = useState<Injury[]>([]);
  const [coachPlan, setCoachPlan] = useState<(SessionPlan & { proposalId: string; status: string; summary: string }) | null>(null);
  const [coachOn, setCoachOn] = useState(true);
  useEffect(() => {
    let live = true;
    void coachLinked().then(async (yes) => {
      const [i, p] = await Promise.all([loadInjuries(), yes ? loadSessionPlan(localDate()) : null]);
      if (live) { setInjuries(i); setCoachPlan(p); setCoachOn(p?.status === 'approved'); }
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const hurt = useMemo(() => avoidInjured(shaped.items, d.exercises, injuries), [shaped, d, injuries]);
  const planHere = coachPlan && coachPlan.day === day ? coachPlan : null;
  const fromChat = useMemo(() => planHere && coachOn ? applySessionPlan(hurt.items, planHere, (id, i) => {
    if (!d.exercises.some((e) => e.id === id)) return null;
    return planItem(d, s, day, id, { id: '', sets: 3, position: i, start_weight: null }, preview0.bodyweight, i);
  }) : null, [planHere, coachOn, hurt, d, s, day, preview0.bodyweight]);
  const preview = useMemo(() => ({ ...preview0, items: fromChat?.items ?? hurt.items }), [preview0, hurt, fromChat]);
  /** Day types whose main muscles are clearly fresher than the suggested one (idea 35). */
  const fresher = useMemo(() => {
    const score = (t: string) => freshOf(model.fresh, d.slots.filter((x) => x.day_type === t && !x.backup_for && !x.abs_rotation).map((x) => d.exercises.find((e) => e.id === x.exercise_id)));
    const mine = score(sug.dayType);
    if (mine === null || mine >= 75) return null;
    const best = s.training.rotation.filter((t) => t !== sug.dayType).map((t) => ({ t, v: score(t) })).filter((x) => x.v !== null && x.v >= 90).sort((a, b) => b.v! - a.v!)[0];
    return best ? { day: best.t, mine: Math.round(mine) } : null;
  }, [model, d, s, sug.dayType]);
  const name = (id: string) => id.startsWith('lib:') ? LIBRARY.find((l) => `lib:${l.key}` === id)?.name ?? '?' : d.exercises.find((e) => e.id === id)?.name ?? '?';
  function startSession() {
    unlockAudio();
    if (fromChat && planHere) void markSessionPlanUsed(planHere.proposalId);
    if (!picks) { setActive({ ...preview, id: uuid(), date: localDate(), startedAt: new Date().toISOString() }); return; }
    // Library picks become (inactive) exercises of yours, so their history builds up for the next trip.
    const items = preview.items.map((it, i) => {
      if (!it.exerciseId.startsWith('lib:')) return it;
      const l = LIBRARY.find((x) => `lib:${x.key}` === it.exerciseId)!;
      const ex = fromLibrary(l, false);
      save('exercises', { ...ex }); d.exercises.push(ex); storeCache(d);
      const ni = planItem(d, s, day, ex.id, { id: it.slotId ?? '', sets: it.plan.length, position: i, start_weight: null }, preview.bodyweight, i, it.isAbs);
      ni.slotId = it.slotId;
      return ni;
    });
    setActive({ ...preview, id: uuid(), date: localDate(), startedAt: new Date().toISOString(), items });
  }
  const soreHere = [...new Set(d.slots.filter((x) => (x.day_type === day && !x.backup_for) || x.abs_rotation).map((x) => x.exercise_id))]
    .flatMap((id) => { const n = soreNow(d, s, id); return n ? [{ id, ...n }] : []; });
  // A lift marked painful last time, with no plan for it yet (idea 148).
  const [, setPainTick] = useState(0);
  const stillSore = openPain(d, s, injuries, today).filter((x) => preview.items.some((it) => it.exerciseId === x.exerciseId));
  const plannedSets = preview.items.reduce((n, it) => n + it.plan.length, 0);
  const fullSets = preview0.items.reduce((n, it) => n + it.plan.length, 0);
  const perSet = useMemo(() => minutesPerSet(d.sessions, d.sets), [d]);
  const minutes = perSet !== null ? Math.round(perSet * plannedSets) : estimateMinutes(preview.items.map((it, i) => ({
    sets: it.plan.length,
    warmups: it.plan[0] ? (i < s.training.warmupFirstExercises.count ? s.training.warmupFirstExercises.sets.length : s.training.warmupOtherExercises.length) : 0,
  })), s.training);
  if (!d.slots.length) return <section class="card empty">No program yet. Import your data in Settings, or <button class="link inline" onClick={() => go('program')}>build one</button>.</section>;
  const sel = confirm ? d.sessions.find((x) => x.id === confirm) : null;
  return (
    <>
      {err && <p class="note">{err}</p>}
      <div class="segmented" role="group" aria-label="Session">
        {s.training.rotation.map((t) => (
          <button class={t === day ? 'seg on' : 'seg'} aria-pressed={t === day} onClick={() => setDay(t)}>
            {DAY_LABEL[t] ?? t}{t === sug.dayType && <small>next</small>}
          </button>
        ))}
      </div>
      {sug.inARow >= s.training.maxSessionsInARow && (
        <div class="banner warn">{sug.inARow} sessions in a row. A rest day is due.</div>
      )}
      {adj && adj.reason && (
        <section class={'card adjust' + (adj.rest ? ' rest' : '')}>
          <p>{adj.reason}</p>
          <Switch label={adj.mode === 'reduced' ? `Fewer sets (${s.training.reducedSessionSets} per exercise)` : 'Stop 2 reps short'}
            hint={adjOn ? 'On. The plan below already includes it' : 'Off. Full session as planned'} checked={adjOn} onChange={setAdjOn} />
          {s.training.deloadUntil && localDate() <= s.training.deloadUntil && (
            <button class="link" onClick={() => saveSettings({ training: { deloadUntil: null } }).catch(() => {})}>End the deload week now</button>
          )}
        </section>
      )}
      {hurt.skipped.length > 0 && (
        <section class="card adjust">
          <p>Left out for your injury: {hurt.skipped.map(name).join(', ')}.</p>
        </section>
      )}
      <StillSore d={d} marks={stillSore} injuries={injuries} onFine={() => setPainTick((n) => n + 1)} onInjury={(i) => setInjuries([...injuries.filter((x) => x.id !== i.id), i])} />
      {planHere && (
        <section class="card adjust">
          <p>Your coach's plan for today: {planHere.summary}{planHere.note ? `. ${planHere.note}` : ''}</p>
          <Switch label="Use the coach's plan" hint={coachOn ? 'On. The plan below is the one from the chat' : 'Off. The app\'s own plan'} checked={coachOn} onChange={setCoachOn} />
        </section>
      )}
      {ramp && (
        <section class="card adjust">
          <p>{ramp.reason} Same weights; the sets come back next time.</p>
          <Switch label="Ease back in" hint={rampOn ? 'On. The plan below already has fewer sets' : 'Off. Full session as planned'} checked={rampOn} onChange={setRampOn} />
        </section>
      )}
      {missed > 0 && day === (missedPick === 'skip' ? nextType : sug.dayType) && missedPick !== 'plan' && (
        <section class="card missed-card">
          <p><strong>{missed === 1 ? 'Missed a session' : `${missed} sessions missed`}</strong> <span class="muted small">since your last workout</span></p>
          {missedPick === 'skip'
            ? <p class="small">Skipped {DAY_LABEL[sug.dayType] ?? sug.dayType}: its 2 main lifts are added to {DAY_LABEL[nextType] ?? nextType} (2 sets each). <button class="link inline" onClick={() => { setMissedPick(null); setDay(sug.dayType); }}>Undo</button></p>
            : <>
              <p class="small muted">Nothing is lost: the rotation waits for you. Pick one:</p>
              <div class="chips">
                <button class="chip" onClick={() => setMissedPick('plan')}>Train {DAY_LABEL[sug.dayType] ?? sug.dayType} as planned</button>
                <button class="chip" onClick={() => { setMissedPick('skip'); setDay(nextType); }}>Move on to {DAY_LABEL[nextType] ?? nextType}, keep the main lifts</button>
              </div>
            </>}
        </section>
      )}
      {(away || kitOpen) ? (
        <section class="card travel">
          <h2 class="card-title">{away ? 'Away: what does this gym have?' : 'Different gym today?'}</h2>
          <div class="chips">
            {(Object.keys(KIT_LABEL) as Kit[]).map((k) => (
              <button class={'chip' + (k === kit ? ' on' : '')} aria-pressed={k === kit} onClick={() => setKit(k)}>{KIT_LABEL[k]}</button>
            ))}
          </div>
          {picks && <p class="hint">Exercises swapped for ones this gym has{picks.some((p) => 'none' in p.pick) ? `; ${picks.filter((p) => 'none' in p.pick).length} with no match left out` : ''}. Your program stays the same.</p>}
        </section>
      ) : <button class="link center-link" onClick={() => setKitOpen(true)}>Training at a different gym?</button>}
      {fresher && day === sug.dayType && (
        <div class="banner info">{DAY_LABEL[sug.dayType] ?? sug.dayType} muscles are only {fresher.mine}% recovered; {DAY_LABEL[fresher.day] ?? fresher.day} muscles are fresh. <button class="link inline" onClick={() => setDay(fresher.day)}>Train {DAY_LABEL[fresher.day] ?? fresher.day} today</button></div>
      )}
      {(model.expected || fitted.tired.length > 0) && (
        <section class="card expect-card">
          {model.expected && (
            <p class="expect-line"><strong>Expected today: {model.expected.pct > 0 ? '+' : ''}{model.expected.pct}%</strong> <span class="muted small">(± {model.expected.sd}%, from {model.expected.n} sessions)</span>
              {model.expected.reasons.length > 0 && <span class="muted small" style="display:block">Mostly {model.expected.reasons.map((r) => `${STRENGTH_LABEL[r.key as StrengthKey]} (${r.value > 0 ? '+' : ''}${Math.round(r.value * 10) / 10}%)`).join(' and ')}.</span>}
            </p>
          )}
          {(fitted.tired.length > 0 || fitted.low) && (
            <Switch label="Plan for it: a rep fewer" checked={fitOn} onChange={setFitOn}
              hint={[fitted.tired.length ? `${fitted.tired.map((m) => s.muscles[m] ?? m).join(', ')} under 70% recovered` : '', fitted.low ? 'expected strength low' : ''].filter(Boolean).join('; ')} />
          )}
        </section>
      )}
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">{preview.items.length} exercises</h2>
          <span class="muted small">About {minutes} min{perSet !== null && <Info>From your own pace: {perSet.toFixed(1)} min per working set.</Info>}</span>
        </div>
        <div class="chips time-chips" role="group" aria-label="Time you have">
          <span class="muted small">Short on time?</span>
          {[30, 45, 60].filter((m) => m < Math.round(perSetMin * fullSets) || timeCap === m).map((m) => (
            <button class={'chip' + (timeCap === m ? ' on' : '')} aria-pressed={timeCap === m} onClick={() => setTimeCap(timeCap === m ? null : m)}>{m} min</button>
          ))}
        </div>
        {timeCap && <p class="hint">{shaped.cut.length ? `Fits ${timeCap} min: ${cutText(shaped.cut, name)}.` : `Fits ${timeCap} min as it is.`}
          {shaped.cut.length > 0 && (shaped.kept.length
            ? ` ${shaped.kept.map((m) => s.muscles[m] ?? m).join(' and ')} cut last: behind your other muscles.`
            : focus ? ' Sets come off the muscles furthest ahead first.' : '')}</p>}
        <ol class="plan-list">
          {preview.items.map((it) => (
            <li>
              <button class="plan-row" onClick={() => !it.exerciseId.startsWith('lib:') && setPage(it.exerciseId)} aria-label={`${name(it.exerciseId)}: records and history`}>
                <span class="plan-name">{name(it.exerciseId)}</span>
                <span class="plan-detail">{it.exerciseId.startsWith('lib:') || it.plan.every((p) => !p.weight) && kit !== 'gym' ? `${it.plan.length} sets · new, pick a weight` : planLine(it.plan)}</span>
              </button>
            </li>
          ))}
        </ol>
        {soreHere.map(({ id, e, st }) => (
          <button class="plan-row sore-row" onClick={() => setPage(id)}>
            <span class="plan-name">🩹 {name(id)}</span>
            <span class="plan-detail">{st.kind === 'back' ? `coming back at ${Math.round(st.frac * 100)}%` : soreSwap(d, s, id, []) ? `sore: ${name(e.swapTo!)} instead` : 'sore: left out'}{st.kind === 'out' && st.long ? '. 3 weeks: have it looked at' : ''}</span>
          </button>
        ))}
        {ab.next && (
          <Switch label="Abs today" checked={absOn} onChange={setAbsOn}
            hint={ab.suggested ? 'Due this session' : 'Not due, done last session'} />
        )}
      </section>
      <Freshness d={d} s={s} model={model} planned={preview.items.map((it) => it.exerciseId).filter((x) => !x.startsWith('lib:'))} />
      <button class="link center-link" onClick={() => go('program')}>Edit program and exercises</button>
      <section class="card">
        <h2 class="card-title">Recent sessions <Info>Tap a session to see its sets.{strains.size > 0 ? ' ♥ is heart-rate strain from your Watch (Banister: minutes weighted by how close to your max you were); a hard one slows muscle recovery a little.' : ''}</Info></h2>
        {recent.map((x) => (
          <button class="list-row" onClick={() => setConfirm(x.id)}>
            <span><strong>{DAY_LABEL[x.day_type] ?? x.day_type}</strong> <span class="muted">{fmtDay(x.date)}</span></span>
            <span class="muted">{strains.get(x.id) && <span class={'strain-pill' + (strains.get(x.id)!.factor >= 1.08 ? ' hi' : strains.get(x.id)!.factor <= 0.94 ? ' lo' : '')} title="Heart-rate strain">♥ {strains.get(x.id)!.strain}</span>} {countSets(x.id)} sets <span class="chev">›</span></span>
          </button>
        ))}
        {!recent.length && <p class="muted">Your sessions show up here.</p>}
        {d.sessions.length > 6 && <button class="link center-link" onClick={() => setMore(!more)}>{more ? 'Show fewer' : 'Show older sessions'}</button>}
      </section>
      <div class="start-bar"><button class="primary big" onClick={startSession}>Start {DAY_LABEL[day] ?? day}<small>{preview.items.length} exercises, about {minutes} min</small></button></div>
      {page && <ExerciseSheet d={d} s={s} exerciseId={page} bw={null} onClose={() => setPage(null)} />}
      {sel && (
        <Sheet title={`${DAY_LABEL[sel.day_type] ?? sel.day_type}, ${fmtDay(sel.date, false)}`} onClose={() => setConfirm(null)}>
          <SessionSets d={d} sessionId={sel.id} onChange={onChange} />
          <SessionDebrief sessionId={sel.id} />
          <p class="hint">Deleting removes the session from the app and all stats. The database keeps a copy you can recover.</p>
          <button class="secondary danger" onClick={() => { const c = deleteSession(d, sel.id); setConfirm(null); if (c) onChange(c); }}>Delete session</button>
        </Sheet>
      )}
    </>
  );
}

/** Fixes a logged set of a past session (weight, reps) everywhere: database and the phone's copy. */
function editPastSet(d: TrainingData, x: HistSet, weight: number, reps: number): TrainingData {
  save('sets', { id: x.id, session_id: x.session_id, exercise_id: x.exercise_id, set_number: x.set_number, kind: 'working', weight, reps, bodyweight: x.bodyweight });
  const next = { ...d, sets: d.sets.map((s) => (s === x ? { ...s, weight, reps } : s)) };
  storeCache(next);
  return next;
}

/** Removes a set logged by mistake (soft delete) and renumbers the rest of that exercise's sets. */
function deletePastSet(d: TrainingData, x: HistSet): TrainingData {
  if (x.id) softDelete('sets', x.id);
  let sets = d.sets.filter((s) => s !== x);
  const same = sets.filter((s) => s.session_id === x.session_id && s.exercise_id === x.exercise_id).sort((a, b) => a.set_number - b.set_number);
  same.forEach((s, i) => {
    if (s.set_number !== i + 1) {
      const upd = { ...s, set_number: i + 1 };
      if (s.id) save('sets', { id: s.id, session_id: s.session_id, exercise_id: s.exercise_id, set_number: i + 1, kind: 'working', weight: s.weight, reps: s.reps, bodyweight: s.bodyweight });
      sets = sets.map((y) => (y === s ? upd : y));
    }
  });
  const next = { ...d, sets };
  storeCache(next);
  return next;
}

function PastSetEdit({ set, ex, onSave, onDelete, onCancel }: { set: HistSet; ex?: Exercise; onSave: (w: number, r: number) => void; onDelete: () => void; onCancel: () => void }) {
  const [w, setW] = useState(set.weight);
  const [r, setR] = useState(set.reps);
  const [sure, setSure] = useState(false);
  return (
    <div class="past-edit">
      <div class="set-row">
        <span class="set-num">{set.set_number}</span>
        <Stepper value={w} step={ex?.weight_step ?? 2.5} onChange={setW} suffix=" kg" />
        <Stepper value={r} step={1} onChange={setR} suffix="" />
        <button class="done-btn" aria-label="Save set" onClick={() => onSave(w, r)}>✓</button>
      </div>
      <div class="row-between">
        <button class="link" onClick={onCancel}>Cancel</button>
        {sure ? <button class="link bad-text" onClick={onDelete}>Yes, delete this set</button>
          : <button class="link muted" onClick={() => setSure(true)}>Delete set</button>}
      </div>
    </div>
  );
}

/** Every working set of a past session, grouped by exercise in the order they were done. */
function SessionSets({ d, sessionId, onChange }: { d: TrainingData; sessionId: string; onChange: (d: TrainingData) => void }) {
  const sess = d.sessions.find((x) => x.id === sessionId);
  const [editing, setEditing] = useState<HistSet | null>(null);
  // Warm-ups aren't in the phone's copy (nothing counts them): asked for when the session is opened.
  const [warm, setWarm] = useState<{ exercise_id: string; weight: number; reps: number }[]>([]);
  useEffect(() => {
    let on = true;
    void supabase?.from('sets').select('exercise_id,weight,reps').eq('session_id', sessionId).eq('kind', 'warmup').is('deleted_at', null).order('logged_at')
      .then(({ data }) => { if (on && data) setWarm(data); });
    return () => { on = false; };
  }, [sessionId]);
  const groups = new Map<string, HistSet[]>();
  for (const x of d.sets) if (x.session_id === sessionId) {
    if (!groups.has(x.exercise_id)) groups.set(x.exercise_id, []);
    groups.get(x.exercise_id)!.push(x);
  }
  const mins = sess?.started_at && sess?.ended_at ? Math.round((Date.parse(sess.ended_at) - Date.parse(sess.started_at)) / 60000) : null;
  const total = [...groups.values()].reduce((n, g) => n + g.length, 0);
  return (
    <div class="past">
      <p class="muted small">{total} working sets{mins && mins > 0 && mins < 400 ? `, ${mins} min` : ''}{sess?.rpe != null ? `, effort ${sess.rpe}/10` : ''}{sess?.exclude_reason ? `. Doesn't count against progress (${sess.exclude_reason.toLowerCase()})` : ''}</p>
      {[...groups.entries()].map(([exId, sets]) => (
        <div class="past-ex">
          <div class="past-name">{d.exercises.find((e) => e.id === exId)?.name ?? 'Exercise'}</div>
          <div class="past-sets">{[...sets].sort((a, b) => a.set_number - b.set_number).map((x) => (
            <button class={'past-set' + (editing === x ? ' on' : '')} disabled={!x.id} aria-label={`${fmt(x.weight)} kg for ${x.reps} reps. Tap to edit`}
              onClick={() => setEditing(editing === x ? null : x)}>{fmt(x.weight)} kg × {x.reps}</button>
          ))}</div>
          {warm.some((x) => x.exercise_id === exId) && <p class="muted tiny">Warm-up: {warm.filter((x) => x.exercise_id === exId).map((x) => `${fmt(x.weight)}×${x.reps}`).join('   ')}</p>}
          {editing && editing.exercise_id === exId && (
            <PastSetEdit set={editing} ex={d.exercises.find((e) => e.id === exId)} onCancel={() => setEditing(null)}
              onSave={(w, r) => { onChange(editPastSet(d, editing, w, r)); setEditing(null); }}
              onDelete={() => { onChange(deletePastSet(d, editing)); setEditing(null); }} />
          )}
        </div>
      ))}
      {groups.size > 0 && <p class="hint">Tap a set to fix its weight or reps. Stats and the next plan use the fixed numbers.</p>}
      {!groups.size && <p class="muted">No sets logged in this session.</p>}
    </div>
  );
}

function SessionView({ a, d, s, onFinish }: { a: ActiveSession; d: TrainingData; s: Settings; onFinish: (s: ActiveSession) => void }) {
  const pending = usePending();
  const [sheet, setSheet] = useState<null | 'stop' | 'discard' | 'add' | 'new' | { swap: string } | { pain: string }>(null);
  const [injuries, setInjuries] = useState<Injury[]>([]);
  useEffect(() => { void loadInjuries().then(setInjuries).catch(() => {}); }, []);
  const [addSets, setAddSets] = useState(3);
  const [addKeep, setAddKeep] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [draft, setDraft] = useState<Exercise | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ prev: ActiveSession; /** Null: an exercise was left out, no set to take back. */ setId: string | null; label: string } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 5000); return () => clearTimeout(t); }, [undo]);
  const restFor = (exerciseId: string | undefined) => (exerciseId && exOf(exerciseId)?.rest_seconds) || s.training.restSeconds;
  const exOf = (id: string) => d.exercises.find((e) => e.id === id)!;
  const needsBw = a.items.some((i) => ['bodyweight_plus_load', 'assisted'].includes(exOf(i.exerciseId).loading)) && a.bodyweight === null;
  const anyLogged = a.items.some((i) => i.logged.length);
  const warmPlan = (i: SessionItem, items = a.items) => warmupPlan(items, i.key, exOf(i.exerciseId), s.training.warmupFirstExercises, s.training.warmupOtherExercises);
  /** The warm-up set coming up, null once the working sets are on. */
  const nextWarm = (i: SessionItem): WarmupSet | null => (i.logged.length ? null : warmPlan(i)[i.warm?.length ?? 0] ?? null);
  const warmIds = (items: SessionItem[]) => items.flatMap((i) => (i.warm ?? []).map((x) => x.id));

  function update(next: ActiveSession) { setActive(next); }

  /** Logs a warm-up set: saved as a warm-up, so it never touches targets, records or counts. */
  function logWarm(item: SessionItem, weight: number, reps: number) {
    unlockAudio();
    const done = item.warm ?? [], p = nextWarm(item);
    const set: LoggedSet = { id: uuid(), set_number: done.length + 1, weight, reps, recommended_weight: p?.weight ?? null, recommended_reps: p?.reps ?? null,
      pain: false, logged_at: new Date().toISOString() };
    // A short rest between warm-ups, a full one before the first working set.
    const rest = done.length + 1 < warmPlan(item).length ? s.training.warmupRestSeconds : restFor(item.exerciseId);
    const next: ActiveSession = { ...a, restEndsAt: s.training.autoRestTimer ? Date.now() + rest * 1000 : a.restEndsAt, restTotal: rest, restNote: null,
      items: a.items.map((i) => (i.key === item.key ? { ...i, warm: [...done, set] } : i)) };
    // The set needs its session in the database first.
    if (!anyLogged && !warmIds(a.items).length) saveSessionRow(next);
    saveSetRow(next, item, set, { kind: 'warmup' });
    update(next);
    setUndo({ prev: a, setId: set.id, label: `Warm-up ${fmt(weight)} kg × ${reps}` });
  }

  function editWarm(item: SessionItem, set: LoggedSet, weight: number, reps: number) {
    const upd = { ...set, weight, reps };
    saveSetRow(a, item, upd, { kind: 'warmup' });
    update({ ...a, items: a.items.map((i) => (i.key === item.key ? { ...i, warm: i.warm?.map((x) => (x.id === set.id ? upd : x)) } : i)) });
  }

  /** Changes how many warm-ups this exercise gets today: none further, or one more. */
  function warmTo(item: SessionItem, target: number) {
    update({ ...a, items: a.items.map((i) => (i.key === item.key ? { ...i, warmTarget: target } : i)) });
  }

  /** Leaves an exercise out of today's session. The program keeps it. */
  function skipToday(item: SessionItem) {
    warmIds([item]).forEach((id) => softDelete('sets', id));
    const items = a.items.filter((i) => i.key !== item.key);
    const i = a.items.indexOf(item);
    update({ ...a, items: items.map((x, k) => ({ ...x, position: k, superset: k === i - 1 || k === items.length - 1 ? false : x.superset })) });
    setUndo({ prev: a, setId: null, label: `Skipped ${exOf(item.exerciseId).name}` });
  }

  function log(item: SessionItem, weight: number, reps: number) {
    unlockAudio();
    const ex = exOf(item.exerciseId);
    const n = item.logged.length;
    const planned = item.plan[n];
    const load = effectiveLoad(ex, { weight, bodyweight: a.bodyweight }, a.bodyweight);
    const hist = historyFor(d, ex.id).flatMap((h) => h.sets.map((x) => e1rm(effectiveLoad(ex, x, a.bodyweight), x.reps)));
    const todayBest = Math.max(0, ...item.logged.map((x) => e1rm(effectiveLoad(ex, { weight: x.weight, bodyweight: a.bodyweight }, a.bodyweight), x.reps)));
    const val = e1rm(load, reps);
    const set: LoggedSet = {
      id: uuid(), set_number: n + 1, weight, reps, recommended_weight: planned?.weight ?? null, recommended_reps: planned?.reps ?? null,
      pain: false, logged_at: new Date().toISOString(), newBest: hist.length > 0 && val > Math.max(...hist) && val > todayBest,
    };
    const plan = [...item.plan.slice(0, n + 1), ...followWeight(ex, planned, { weight, reps }, item.plan.slice(n + 1), a.bodyweight)];
    if (plan[n + 1]) plan[n + 1] = adjustAfterSet(ex, { weight, reps }, plan[n + 1], item.E, a.bodyweight, s.training.dropStepBelowReps);
    // Rest timer: starts by itself unless switched off in Settings (then the Rest button starts it).
    // Superset: no rest between the first exercise and its partner; rest after the partner's set.
    const idx = a.items.findIndex((i) => i.key === item.key);
    const partner = a.items[idx + 1];
    const skipRest = !!item.superset && !!partner && partner.logged.length < partner.plan.length && !partner.stoppedForPain;
    // Adaptive rest: longer when the muscle tired more than usual (set 1: reps under plan; set 2 on: reps lost vs your usual).
    const ar = s.training.adaptiveRest;
    let rest = restFor(ex.id), restNote: string | null = null;
    if (ar?.enabled) {
      const prevSet = item.logged[n - 1];
      const loadOf = (w: number) => effectiveLoad(ex, { weight: w, bodyweight: a.bodyweight }, a.bodyweight);
      const r = adaptiveRest(rest, n + 1, { weight, reps, planned: planned?.reps ?? null, e1rm: val },
        prevSet ? { weight: prevSet.weight, reps: prevSet.reps, e1rm: e1rm(loadOf(prevSet.weight), prevSet.reps) } : null,
        usualKept(restPairs(d.sets, ex.id), rest), ar);
      rest = r.seconds; restNote = r.note;
    }
    let next: ActiveSession = { ...a, restEndsAt: skipRest ? null : s.training.autoRestTimer ? Date.now() + rest * 1000 : a.restEndsAt, restTotal: skipRest ? a.restTotal : rest,
      restNote: skipRest ? a.restNote ?? null : restNote,
      items: a.items.map((i) => (i.key === item.key ? { ...i, plan, logged: [...i.logged, set] } : i)) };
    // Readiness gate and go-home check on set 1.
    const rule = s.training.gates[a.dayType];
    if (rule && n === 0) {
      const target = planned?.reps ?? reps;
      if (ex.name.toLowerCase() === rule.exercise.toLowerCase() && !a.readiness) {
        const v = gateVerdict(rule, reps, target);
        next = { ...next, readiness: v };
        if (v === 'reduced') {
          next.items = next.items.map((i) => ({ ...i, plan: i.plan.slice(0, Math.max(i.logged.length, s.training.reducedSessionSets)) }));
        }
        if (v === 'all_sets_2_short') {
          // First set says stop 2 short: every set still to do drops 2 reps; weights stay the same.
          next.items = next.items.map((i) => ({ ...i, plan: i.plan.map((p, k) => (k < i.logged.length ? p : { ...p, reps: Math.max(1, p.reps - 2), min: false })) }));
          if (!next.excludedReason) next.excludedReason = GATE_SHORT_REASON;
        }
      }
      if (rule.goHome && ex.name.toLowerCase() === rule.goHome.exercise.toLowerCase() && goHome(rule.goHome, reps, target)) {
        next = { ...next, goHome: true };
      }
    }
    // Last set of the whole session: no rest timer, it's time to finish.
    if (next.items.every((i) => i.logged.length >= i.plan.length || i.stoppedForPain)) next = { ...next, restEndsAt: null };
    if (!anyLogged || next.readiness !== a.readiness || next.goHome !== a.goHome) saveSessionRow(next);
    saveSetRow(next, item, set);
    update(next);
    setUndo({ prev: a, setId: set.id, label: `Logged ${fmt(weight)} kg × ${reps}` });
  }

  /** Takes back the last logged set (a mistap): the set is removed and the session goes back to how it was. */
  function undoLast() {
    if (!undo) return;
    const back = { ...undo.prev, restEndsAt: undo.setId ? null : a.restEndsAt };
    if (undo.setId) softDelete('sets', undo.setId);
    // A skipped exercise comes back with the warm-ups it had.
    else for (const i of back.items) if (!a.items.some((x) => x.key === i.key)) for (const x of i.warm ?? []) saveSetRow(back, i, x, { kind: 'warmup', deleted_at: null });
    if (back.readiness !== a.readiness || back.goHome !== a.goHome) saveSessionRow(back);
    update(back);
    setUndo(null);
  }

  /** Moves an exercise one place up or down in today's session (not the program). */
  function move(item: SessionItem, dir: -1 | 1) {
    const i = a.items.findIndex((x) => x.key === item.key); const j = i + dir;
    if (j < 0 || j >= a.items.length) return;
    const items = [...a.items]; [items[i], items[j]] = [items[j], items[i]];
    update({ ...a, items: items.map((x, k) => ({ ...x, position: k, superset: k < items.length - 1 ? x.superset : false })) });
  }

  function toggleSuperset(item: SessionItem) {
    update({ ...a, items: a.items.map((x) => (x.key === item.key ? { ...x, superset: !x.superset } : x)) });
  }

  function edit(item: SessionItem, set: LoggedSet, weight: number, reps: number) {
    const upd = { ...set, weight, reps };
    // Fixing the weight of the last set moves the sets still to do as well.
    const n = item.logged.length, last = item.logged[n - 1]?.id === set.id;
    const plan = last ? [...item.plan.slice(0, n), ...followWeight(exOf(item.exerciseId), set, upd, item.plan.slice(n), a.bodyweight)] : item.plan;
    const next = { ...a, items: a.items.map((i) => (i.key === item.key ? { ...i, plan, logged: i.logged.map((x) => (x.id === set.id ? upd : x)) } : i)) };
    saveSetRow(next, item, upd);
    update(next);
  }

  function pain(item: SessionItem) {
    const last = item.logged[item.logged.length - 1];
    const lastWarm = last ? undefined : item.warm?.[item.warm.length - 1];
    const next = { ...a, items: a.items.map((i) => (i.key === item.key ? { ...i, stoppedForPain: true,
      warm: i.warm?.map((x) => (x === lastWarm ? { ...x, pain: true } : x)),
      logged: i.logged.map((x) => (x === last ? { ...x, pain: true } : x)) } : i)) };
    if (last) saveSetRow(next, item, { ...last, pain: true });
    if (lastWarm) saveSetRow(next, item, { ...lastWarm, pain: true }, { kind: 'warmup' });
    update(next);
    setSheet({ pain: item.exerciseId });
  }

  function swap(item: SessionItem, exerciseId: string) {
    const slot = d.slots.find((x) => x.id === item.slotId) ?? null;
    const ni = planItem(d, s, a.dayType, exerciseId, { id: slot?.id ?? '', sets: item.plan.length, position: item.position,
      // The slot's start weight belongs to its own exercise; another one starts empty (or at the bar).
      start_weight: slot && slot.exercise_id === exerciseId ? slot.start_weight : BAR_LOADINGS.includes(exOf(exerciseId).loading) ? exOf(exerciseId).bar_weight ?? null : null }, a.bodyweight, item.position, item.isAbs);
    ni.slotId = slot?.id ?? null;
    // Today's adjustments carry over to the new exercise: fewer sets (kept by the set count above) or every set 2 short.
    if (a.readiness === 'all_sets_2_short') ni.plan = ni.plan.map((p) => ({ ...p, reps: Math.max(1, p.reps - 2), min: false }));
    // Warm-ups done on the old one go with it.
    warmIds([item]).forEach((id) => softDelete('sets', id));
    update({ ...a, items: a.items.map((i) => (i.key === item.key ? ni : i)) });
    setSheet(null);
  }

  /** Adds an exercise to today's session, right after the one in progress; with keep, also to the program for this day. */
  function addExercise(ex: Exercise, sets: number, keep: boolean) {
    if (!d.exercises.some((e) => e.id === ex.id)) d.exercises.push(ex);
    const cur = a.items.findIndex((i) => i.key === currentKey);
    const at = cur >= 0 ? cur + 1 : a.items.length;
    let slotId: string | null = null;
    if (keep && d.programVersionId) {
      if (!ex.active) { ex.active = true; save('exercises', { ...ex }); }
      const main = d.slots.filter((x) => x.day_type === a.dayType && !x.backup_for).sort((x, y) => x.position - y.position);
      const before = a.items.slice(0, at).map((i) => d.slots.find((x) => x.id === i.slotId)).filter((x) => x && !x.backup_for && x.day_type === a.dayType);
      const pos = before.length ? Math.max(...before.map((x) => x!.position)) + 1 : 1;
      for (const x of main) if (x.position >= pos) { x.position += 1; save('template_slots', { ...x, program_version_id: d.programVersionId }); }
      const slot = { id: uuid(), day_type: a.dayType, position: pos, label: null, exercise_id: ex.id, sets, start_weight: BAR_LOADINGS.includes(ex.loading) ? ex.bar_weight ?? null : null, backup_for: null, abs_rotation: false };
      save('template_slots', { ...slot, program_version_id: d.programVersionId });
      d.slots.push(slot);
      slotId = slot.id;
    }
    storeCache(d);
    const it = planItem(d, s, a.dayType, ex.id, { id: slotId ?? '', sets, start_weight: BAR_LOADINGS.includes(ex.loading) ? ex.bar_weight ?? null : null, position: at }, a.bodyweight, at);
    it.slotId = slotId;
    // Today's adjustments apply to it too: fewer sets, or every set 2 short.
    if (a.readiness === 'reduced' || a.recoveryMode === 'reduced') it.plan = it.plan.slice(0, s.training.reducedSessionSets);
    if (a.readiness === 'all_sets_2_short') it.plan = it.plan.map((p) => ({ ...p, reps: Math.max(1, p.reps - 2), min: false }));
    const items = [...a.items.slice(0, at), it, ...a.items.slice(at)].map((i, k) => ({ ...i, position: k }));
    update({ ...a, items });
    setSheet(null); setAddQuery(''); setAddSets(3); setAddKeep(false);
  }

  function finish(stopped = false) {
    const done: ActiveSession = { ...a, stopped: stopped || a.stopped, stopReason: stopped ? 'Stop rule: symptoms' : a.stopReason, finishedAt: new Date().toISOString(), restEndsAt: null };
    if (anyLogged) {
      saveSessionRow(done);
      // Keep the phone's copy current so the next plan works offline.
      const c = cached();
      if (c) {
        // The copy may already hold this session (a reload during it, or unsent rows laid on top): replace, don't add twice.
        c.sessions = c.sessions.filter((x) => x.id !== done.id);
        c.sets = c.sets.filter((x) => x.session_id !== done.id);
        c.sessions.push({ id: done.id, date: done.date, day_type: done.dayType, started_at: done.startedAt, ended_at: done.finishedAt ?? null, exclude_reason: done.stopped ? 'Stop rule' : done.excludedReason, readiness: done.readiness, feedback: feedbackOf(done.items) });
        for (const i of done.items) for (const x of i.logged) c.sets.push({ id: x.id, session_id: done.id, exercise_id: i.exerciseId, set_number: x.set_number, weight: x.weight, reps: x.reps, bodyweight: done.bodyweight });
        storeCache(c);
      }
    }
    // Nothing logged (e.g. the only set was undone): the session row saved with the first set must not stay behind,
    // or it would count as a session for the rotation, the days in a row and the week.
    else deleteSession(d, a.id, warmIds(a.items));
    setActive(null);
    setRestAlert(null);
    if (anyLogged) onFinish(done);
  }

  const live = useSessionXp(a, d);
  const perSetMin = useMemo(() => minutesPerSet(d.sessions, d.sets) ?? (s.training.setSeconds + s.training.restSeconds) / 60, [d, s]);
  const bestOnPlan = useMemo(() => new Set(a.items.filter((it) => {
    const ex = exOf(it.exerciseId);
    if (!ex || it.logged.length) return false;
    const past = historyFor(d, ex.id).map((h) => ({ sets: h.sets.map((x) => ({ ...x, bodyweight: x.bodyweight ?? null })) }));
    return planBeatsBest(ex, it.plan, past, s.training.maxRepsForProjection, a.bodyweight);
  }).map((it) => it.key)), [a.items.map((i) => i.key + i.logged.length + i.exerciseId).join(), d]);
  /** What you did on this exercise last time, shown on its card: "Mon 14 Dec: 60×8  60×7". */
  const lastTime = (exerciseId: string) => {
    const h = [...historyFor(d, exerciseId)].reverse().find((x) => x.date < a.date && x.sets.length);
    return h ? `${fmtDay(h.date)}: ${h.sets.map((x) => `${fmt(x.weight)}×${x.reps}`).join('  ')}` : null;
  };
  // Lock-screen alert when rest ends (if switched on in Settings): the server gets the end time, or null on Skip.
  useEffect(() => {
    const cur = a.items.find((i) => i.key === currentKey);
    const ex = cur ? exOf(cur.exerciseId) : undefined;
    setRestAlert(a.restEndsAt, ex && cur ? `${ex.name}, ${nextWarm(cur) ? `warm-up ${(cur.warm?.length ?? 0) + 1}` : `set ${cur.logged.length + 1}`}` : undefined);
  }, [a.restEndsAt]);
  const doneCount = a.items.filter((i) => i.logged.length >= i.plan.length || i.stoppedForPain).length;
  const currentKey = currentItemKey(a.items);
  // The set coming up, for the rest bar: with its exercise's name when that changes.
  const nextLine = (() => {
    const it = a.items.find((i) => i.key === currentKey), p = it?.plan[it.logged.length], w = it && nextWarm(it);
    if (it && w) return `${it.warm?.length ? '' : `${exOf(it.exerciseId).name}, `}warm-up ${fmt(w.weight)} kg × ${w.reps}`;
    return it && p ? `${it.logged.length ? '' : `${exOf(it.exerciseId).name}, `}${fmt(p.weight)} kg × ${p.reps}${p.min ? '+' : ''}` : null;
  })();
  // Open at the top of the session; when an exercise is finished, bring the next one into view.
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    // Everything done: bring the Finish button into view.
    if (!currentKey) { document.getElementById('finish-session')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    document.getElementById(`ex-${currentKey}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [currentKey]);
  return (
    <>
      <div class="session-bar">
        <div>
          <strong>{DAY_LABEL[a.dayType] ?? a.dayType}</strong> <span class="muted small">{doneCount} of {a.items.length} done</span>
          <SessionClock startedAt={a.startedAt} left={setsLeft(a.items)} perSet={perSetMin} />
          <div class="progress"><span style={{ width: `${(doneCount / Math.max(1, a.items.length)) * 100}%` }} /></div>
        </div>
        <span class="bar-right">
          {currentKey && <VoiceLog onHeard={(h) => {
            const item = a.items.find((i) => i.key === currentKey);
            if (!h) return 'Didn\'t catch a weight or reps. Try "100 for 8".';
            if (h.undo) { if (!undo) return 'Nothing to undo.'; undoLast(); return 'Undone.'; }
            if (!item) return 'All done.';
            const wu = nextWarm(item);
            const p = wu ?? item.plan[item.logged.length] ?? item.plan[item.plan.length - 1];
            const w = h.weight ?? p?.weight ?? 0, r = h.reps ?? p?.reps ?? 0;
            if (!r) return 'Say the reps too, e.g. "8 reps".';
            if (wu) logWarm(item, w, r); else log(item, w, r);
            return null;
          }} />}
          <span class={pending ? 'sync off' : 'sync'}>{pending ? `${pending} waiting for signal` : 'Saved'}</span>
          {!a.restEndsAt && doneCount < a.items.length && (() => {
            const r = restFor(a.items.find((i) => i.key === currentKey)?.exerciseId);
            return (
              <button class="rest-start" aria-label={`Start the ${r} second rest timer`}
                onClick={() => { unlockAudio(); update({ ...a, restEndsAt: Date.now() + r * 1000, restTotal: r }); }}>
                ⏱ Rest {Math.floor(r / 60)}:{String(r % 60).padStart(2, '0')}
              </button>
            );
          })()}
        </span>
        {live && s.game.enabled && <LiveXp x={live} />}
      </div>
      {undo && !a.restEndsAt && (
        <div class="undo-bar" role="status">
          <span>{undo.label}</span>
          <button class="link" onClick={undoLast}>Undo</button>
        </div>
      )}
      {a.restEndsAt && (
        <RestBar endsAt={a.restEndsAt} total={a.restTotal ?? s.training.restSeconds} note={a.restNote ?? null} next={nextLine} undo={undo ? { label: undo.label, onUndo: undoLast } : null} onDone={() => update({ ...a, restEndsAt: null })} onAdd={() => update({ ...a, restEndsAt: a.restEndsAt! + 30_000 })} />
      )}
      {a.recoveryMode === 'reduced' && a.readiness !== 'reduced' && <div class="banner warn">Recovery: {s.training.reducedSessionSets} sets per exercise today.</div>}
      {a.readiness === 'reduced' && <div class="banner warn">Reduced session: {s.training.reducedSessionSets} sets per exercise.</div>}
      {a.readiness === 'all_sets_2_short' && <div class="banner warn">First set was short: every set stops 2 reps short today. Targets are lowered, weights stay the same.</div>}
      {a.readiness === 'full' && <div class="banner ok">Readiness check passed. Full session.</div>}
      {a.goHome && <div class="banner bad">Going home is the better call today. <button class="link" onClick={() => finish()}>End session</button></div>}
      {needsBw && (
        <section class="card">
          <label>Your bodyweight today in kg, for pull-ups
            <input type="number" inputMode="decimal" step="0.1" onChange={(e) => {
              const v = parseFloat((e.target as HTMLInputElement).value);
              if (v > 30) update({ ...a, bodyweight: v });
            }} />
          </label>
        </section>
      )}
      {a.items.map((it, idx) => (
        <ExerciseCard key={it.key} item={it} ex={exOf(it.exerciseId)} idx={idx} s={s} bw={a.bodyweight} current={it.key === currentKey} bestOnPlan={s.game.enabled && bestOnPlan.has(it.key)} last={lastTime(it.exerciseId)}
          warm={warmPlan(it)} onWarm={(w, r) => logWarm(it, w, r)} onWarmEdit={(set, w, r) => editWarm(it, set, w, r)} onWarmTo={(n) => warmTo(it, n)} onSkip={a.items.length > 1 ? () => skipToday(it) : undefined}
          onLog={(w, r) => log(it, w, r)} onEdit={(set, w, r) => edit(it, set, w, r)} onPain={() => pain(it)} onSwap={() => setSheet({ swap: it.key })}
          onHistory={() => setHistoryOf(it.exerciseId)} onMove={(dir) => move(it, dir)} first={idx === 0} lastItem={idx === a.items.length - 1}
          pairedAbove={!!a.items[idx - 1]?.superset} onSuperset={() => toggleSuperset(it)}
          onNote={(note) => { const ex = exOf(it.exerciseId); ex.note = note; save('exercises', { ...ex }); storeCache(d); update({ ...a }); }} />
      ))}
      <button class="secondary add-ex-btn" onClick={() => setSheet('add')}>+ Add exercise</button>
      <button id="finish-session" class="primary big" onClick={() => finish()}>{anyLogged ? (currentKey ? 'Finish session' : 'All done: finish session') : 'Cancel session'}</button>
      <button class="danger-link" onClick={() => setSheet('stop')}>I feel unwell</button>
      {anyLogged && <button class="danger-link muted" onClick={() => setSheet('discard')}>Discard this session</button>}
      <div class="rest-space" aria-hidden="true" />
      {sheet === 'discard' && (
        <Sheet title="Discard this session?" onClose={() => setSheet(null)} closeLabel="Keep it">
          <p class="muted">All sets logged in it are removed from the app and the stats.</p>
          <button class="secondary danger" onClick={() => {
            deleteSession(d, a.id, [...a.items.flatMap((i) => i.logged.map((x) => x.id)), ...warmIds(a.items)]);
            setSheet(null); setActive(null);
          }}>Discard session</button>
        </Sheet>
      )}

      {sheet === 'stop' && (
        <Sheet title="Stop now?" onClose={() => setSheet(null)} closeLabel="Keep training">
          <p>If you feel lightheaded or dizzy, or have chest pain, palpitations or blurred vision: stop, sit down, drink and eat something.</p>
          <p class="muted">The session is saved as stopped and won't count against your progress.</p>
          <button class="primary danger" onClick={() => { setSheet(null); finish(true); }}>Stop session</button>
        </Sheet>
      )}
      {historyOf && <ExerciseSheet d={d} s={s} exerciseId={historyOf} bw={a.bodyweight} onClose={() => setHistoryOf(null)} />}
      {(sheet === 'add' || sheet === 'new') && (() => {
        const opts = (
          <>
            <div class="row-between">
              <span>Sets</span>
              <span class="mini-stepper">
                <button aria-label="One set fewer" onClick={() => setAddSets(Math.max(1, addSets - 1))}>−</button>{addSets} sets<button aria-label="One set more" onClick={() => setAddSets(Math.min(8, addSets + 1))}>+</button>
              </span>
            </div>
            <Switch label="Keep it in the program" hint={`Also add it to ${DAY_LABEL[a.dayType] ?? a.dayType} from the next session`} checked={addKeep} onChange={setAddKeep} />
          </>
        );
        if (sheet === 'new') return (
          <Sheet title="New exercise" onClose={() => setSheet('add')} closeLabel="Back">
            <ExerciseForm ex={draft ?? { id: uuid(), name: addQuery.trim(), muscle: null, secondary_muscles: [], day_type: a.dayType, rep_min: 8, rep_max: 12, weight_step: 2.5, loading: 'stack', bar_weight: null, active: addKeep }}
              muscles={s.muscles} extra={opts} taken={d.exercises} onCancel={() => setSheet('add')}
              onSave={(e) => { const ex = { ...e, active: addKeep || e.active }; save('exercises', { ...ex }); addExercise(ex, addSets, addKeep); }} />
          </Sheet>
        );
        const inSession = new Set(a.items.map((i) => i.exerciseId));
        const q = addQuery.trim().toLowerCase();
        const list = d.exercises.filter((e) => !inSession.has(e.id) && (!q || e.name.toLowerCase().includes(q) || (s.muscles[e.muscle ?? ''] ?? '').toLowerCase().includes(q)))
          .sort((x, y) => Number(y.day_type === a.dayType) - Number(x.day_type === a.dayType) || Number(y.active) - Number(x.active) || x.name.localeCompare(y.name));
        const lib = searchLibrary(libraryFor(d.exercises), q, s.muscles, a.dayType);
        return (
          <Sheet title="Add exercise" onClose={() => setSheet(null)}>
            {opts}
            <input type="search" placeholder="Search name or muscle" value={addQuery} onInput={(e) => setAddQuery((e.target as HTMLInputElement).value)} style="margin:0.5rem 0" />
            <button class="secondary" onClick={() => { setDraft(null); setSheet('new'); }}>Create a new exercise{q ? ` "${addQuery.trim()}"` : ''}</button>
            {list.length > 0 && <p class="list-head">Your exercises</p>}
            {list.map((e) => (
              <button class="list-btn" onClick={() => addExercise(e, addSets, addKeep)}>
                {e.name}<span class="muted">{e.muscle ? ` · ${s.muscles[e.muscle] ?? e.muscle}` : ''}{e.active ? '' : ' (not in program)'}</span>
              </button>
            ))}
            {lib.length > 0 && <p class="list-head">Library <span class="muted">(tap to check and save)</span></p>}
            {lib.map((l) => (
              <button class="list-btn" onClick={() => { setDraft(fromLibrary(l, addKeep)); setSheet('new'); }}>
                {l.name}<span class="muted"> · {s.muscles[l.muscle ?? ''] ?? l.muscle}</span>
              </button>
            ))}
            {!list.length && !lib.length && <p class="muted">No match. Create it as a new exercise.</p>}
          </Sheet>
        );
      })()}
      {sheet && typeof sheet === 'object' && 'pain' in sheet && (
        <PainSheet d={d} exerciseId={sheet.pain} injuries={injuries} onClose={() => setSheet(null)} onSaved={(i) => {
          setInjuries([...injuries.filter((x) => x.id !== i.id), i]);
          // The rest of today leaves them out too; lifts with sets already logged stay.
          const stays = (it: SessionItem) => it.logged.length > 0 || !!it.warm?.length || !injuredBy(exOf(it.exerciseId), [i]);
          update({ ...a, items: a.items.filter(stays).map((it, k) => ({ ...it, position: k })) });
          setSheet(null);
        }} />
      )}
      {sheet && typeof sheet === 'object' && 'swap' in sheet && (() => {
        const it = a.items.find((i) => i.key === sheet.swap)!;
        const cur = exOf(it.exerciseId);
        const sw = swapOptions(cur, d.exercises.filter((e) => !a.items.some((i) => i.exerciseId === e.id)), libraryFor(d.exercises));
        const mine = (e: Exercise) => (
          <button class="list-btn" onClick={() => swap(it, e.id)}>{e.name}<span class="muted">{e.active ? '' : ' (not in program)'}</span></button>
        );
        const fromLib = (l: LibraryExercise) => (
          <button class="list-btn" onClick={() => { const ex = fromLibrary(l, false); save('exercises', { ...ex }); d.exercises.push(ex); storeCache(d); swap(it, ex.id); }}>
            {l.name}<span class="muted"> · new from the library</span>
          </button>
        );
        return (
          <Sheet title={`Swap ${cur.name}`} onClose={() => setSheet(null)}>
            {sw.movement && <p class="list-head">Same movement: {MOVEMENTS[sw.movement] ?? sw.movement}</p>}
            {sw.sameMine.map(mine)}
            {sw.sameLib.map(fromLib)}
            {sw.muscleMine.length > 0 && <p class="list-head">Same muscle, other movement</p>}
            {sw.muscleMine.map(mine)}
            {!sw.sameMine.length && !sw.sameLib.length && !sw.muscleMine.length && <p class="muted">Nothing similar yet. Use + Add exercise to pick any exercise.</p>}
            {!sw.movement && <p class="muted tiny">Set this exercise's movement in Edit program to get better swaps.</p>}
          </Sheet>
        );
      })()}
    </>
  );
}

const UNIT: Partial<Record<Exercise['loading'], string>> = {
  plates_per_side: 'kg per side', bodyweight_plus_load: 'kg added', assisted: 'kg of help', dumbbell: 'kg per hand',
  barbell: 'kg with the bar', smith: 'kg with the bar',
};

function ExerciseCard({ item, ex, idx, s, bw, current, bestOnPlan, last, warm, onWarm, onWarmEdit, onWarmTo, onSkip, onLog, onEdit, onPain, onSwap, onHistory, onMove, first, lastItem, pairedAbove, onSuperset, onNote }: {
  item: SessionItem; ex: Exercise; idx: number; s: Settings; bw: number | null; current: boolean; bestOnPlan?: boolean; last?: string | null;
  onLog: (w: number, r: number) => void; onEdit: (set: LoggedSet, w: number, r: number) => void; onPain: () => void; onSwap: () => void;
  onHistory: () => void; onMove: (dir: -1 | 1) => void; first: boolean; lastItem: boolean; pairedAbove: boolean; onSuperset: () => void;
  onNote: (note: string | null) => void;
  /** Today's warm-up sets, done ones included. */ warm: WarmupSet[]; onWarm: (w: number, r: number) => void; onWarmEdit: (set: LoggedSet, w: number, r: number) => void;
  onWarmTo: (target: number) => void; onSkip?: () => void;
}) {
  const n = item.logged.length;
  const done = n >= item.plan.length || item.stoppedForPain;
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const warmed = item.warm ?? [];
  // Warm-ups still to do; the first working set ends them.
  const warmLeft = n === 0 && !done ? warm.slice(warmed.length) : [];
  const unit = UNIT[ex.loading] ?? 'kg';
  if (!done && !current && n === 0 && !warmed.length && !open) return (
    <section class="card ex later" id={`ex-${item.key}`}>
      <button class="ex-done-line" onClick={() => setOpen(true)} aria-label={`${ex.name}, coming up. Tap to open`}>
        <span class="tick later-num" aria-hidden="true">{idx + 1}</span>
        <span style="flex:1;min-width:0">
          <span class="ex-name" style="display:block">{ex.name}</span>
          <span class="summary">{planLine(item.plan)}{item.superset ? '   ⇄ superset with next' : pairedAbove ? '   ⇄ superset' : ''}</span>
          {bestOnPlan && <span class="chip best plan-best">New best on plan</span>}
        </span>
        <span class="chev muted">›</span>
      </button>
    </section>
  );
  if (done && !open) return (
    <section class="card ex done">
      <button class="ex-done-line" onClick={() => setOpen(true)} aria-label={`${ex.name}, done. Tap to edit sets`}>
        <span class="tick" aria-hidden="true">✓</span>
        <span style="flex:1;min-width:0">
          <span class="ex-name" style="display:block">{ex.name}</span>
          <span class="summary">{item.logged.map((x) => `${fmt(x.weight)}×${x.reps}`).join('   ')}{item.stoppedForPain ? '   stopped: pain' : ''}</span>
          {(item.pump !== undefined || item.joints !== undefined) && <span class="summary muted">{[item.pump !== undefined ? `pump ${PUMP_WORD[item.pump].toLowerCase()}` : '', item.joints ? `joints ${item.joints === 'ok' ? 'fine' : 'achy'}` : ''].filter(Boolean).join(' · ')}</span>}
        </span>
        <span class="chev muted">›</span>
      </button>
    </section>
  );
  return (
    <section class={'card ex' + (current ? ' current' : '')} id={`ex-${item.key}`}>
      <div class="ex-head">
        <div>
          <h2 class="ex-name"><button class="ex-name-btn" onClick={onHistory} aria-label={`${ex.name}: see your history`}>{ex.name} <span class="muted small">›</span></button></h2>
          <p class="tiny">{ex.rep_min} to {ex.rep_max} reps, {unit}{(ex.loading === 'bodyweight_plus_load' || ex.loading === 'assisted') && bw ? `, bodyweight ${fmt(bw)}` : ''}</p>
          {bestOnPlan && <span class="chip best plan-best" title="Doing today's plan as written sets a new best e1RM">New best on plan</span>}
        </div>
        <span class="ex-actions">
          {!done && <button class={'icon-sm more' + (menu ? ' on' : '')} aria-label="More: swap, move, superset" aria-expanded={menu} onClick={() => setMenu(!menu)}>⋯</button>}
          {(done || (!current && n === 0)) && <button class="small-btn" onClick={() => setOpen(false)}>{done ? 'Done' : 'Close'}</button>}
        </span>
      </div>
      {!done && menu && (
        <div class="ex-menu" role="menu">
          {n === 0 && <button role="menuitem" onClick={() => { setMenu(false); onSwap(); }}>⇆ Swap for another exercise</button>}
          {n === 0 && onSkip && <button role="menuitem" onClick={() => { setMenu(false); onSkip(); }}>⊘ Skip today</button>}
          {n === 0 && <button role="menuitem" onClick={() => { setMenu(false); onWarmTo(Math.max(warm.length, warmed.length) + 1); }}>+ Add a warm-up set</button>}
          {!first && <button role="menuitem" onClick={() => { setMenu(false); onMove(-1); }}>↑ Move up</button>}
          {!lastItem && <button role="menuitem" onClick={() => { setMenu(false); onMove(1); }}>↓ Move down</button>}
          {!lastItem && <button role="menuitem" onClick={() => { setMenu(false); onSuperset(); }}>⇄ {item.superset ? 'Stop the superset' : 'Superset with the next exercise'}</button>}
          <button role="menuitem" onClick={() => { setMenu(false); onHistory(); }}>◷ Records and history</button>
          <button role="menuitem" onClick={() => { setMenu(false); setNoteDraft(ex.note ?? ''); }}>📝 {ex.note ? 'Edit note' : 'Add a note'}</button>
        </div>
      )}
      {noteDraft !== null ? (
        <div class="add-row note-edit">
          <input type="text" maxLength={500} autoFocus placeholder="Seat 4, grip, pin…" aria-label="Note for this exercise" value={noteDraft}
            onInput={(e) => setNoteDraft((e.target as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter') { onNote(noteDraft.trim() || null); setNoteDraft(null); } }} />
          <button class="primary" onClick={() => { onNote(noteDraft.trim() || null); setNoteDraft(null); }}>Save</button>
        </div>
      ) : !done && ex.note && <p class="tiny ex-note">📝 {ex.note}</p>}
      {!done && last && <p class="tiny last-time">Last time {last}</p>}
      {!done && item.bwNote && <p class="tiny">{item.bwNote}</p>}
      {!done && item.maxed && n === 0 && (
        <div class="banner warn maxed">At this machine's max: today adds reps. <button class="link" onClick={onSwap}>Swap to something heavier</button></div>
      )}
      {!done && !lastItem && item.superset && <p class="tiny superset-on">⇄ Superset with the next exercise: alternate sets, no rest in between.</p>}
      {pairedAbove && !done && <p class="tiny muted">⇄ Superset with the exercise above: alternate sets, rest after this one.</p>}
      {n > 0 && warmed.length > 0 && <div class="warmup">Warm-up: {warmed.map((x) => `${fmt(x.weight)}×${x.reps}`).join('   ')}</div>}
      {n === 0 && (warmed.length > 0 || warmLeft.length > 0) && (
        <div class="warm-sets">
          <div class="warm-head"><span>Warm-up</span>{warmLeft.length > 0 && <button class="link" onClick={() => onWarmTo(warmed.length)}>{warmed.length ? 'Skip the rest' : 'Skip warm-up'}</button>}</div>
          {warmed.map((set) => <LoggedRow key={set.id} set={set} ex={ex} warm onSave={(w, r) => onWarmEdit(set, w, r)} />)}
          {warmLeft.map((p, i) => i === 0
            ? <ActiveRow key={`${item.key}-w${warmed.length}`} num={warmed.length + 1} warm plan={{ ...p, min: false }} ex={ex} plates={s.training.plates} onLog={onWarm} />
            : <div class="set-row upcoming"><span class="set-num">W{warmed.length + i + 1}</span><span>{fmt(p.weight)} kg × {p.reps}</span></div>)}
        </div>
      )}
      {item.logged.map((set) => <LoggedRow set={set} ex={ex} onSave={(w, r) => onEdit(set, w, r)} />)}
      {!done && item.plan.slice(n).map((p, i) => i === 0 && !warmLeft.length
        ? <ActiveRow key={`${item.key}-${n}-${p.weight}x${p.reps}`} num={n + 1} plan={p} ex={ex} plates={s.training.plates} onLog={onLog} />
        : <div class="set-row upcoming"><span class="set-num">{n + i + 1}</span><span>{fmt(p.weight)} kg × {p.reps}{p.min ? '+' : ''}</span></div>)}
      {item.stoppedForPain && <p class="bad-text small">Stopped for pain. If it was joint or sharp pain, see a physio before training it again. <button class="link inline" onClick={onHistory}>Work around it next time</button></p>}
      {!done && (n > 0 || warmed.length > 0) && <button class="pain-link" onClick={onPain}>Joint or sharp pain? Stop this exercise</button>}
    </section>
  );
}

/** Parses a typed number; accepts a decimal comma. null when it is not a usable number. */
export function parseTyped(t: string, whole: boolean): number | null {
  const v = parseFloat(t.replace(',', '.').trim());
  if (!Number.isFinite(v) || v < 0 || v > 1000) return null;
  return whole ? Math.round(v) : Math.round(v * 100) / 100;
}

function Stepper({ value, step, onChange, suffix }: { value: number; step: number; onChange: (v: number) => void; suffix: string }) {
  const what = suffix.includes('kg') ? 'weight' : 'reps';
  const [typing, setTyping] = useState(false);
  const commit = (el: HTMLInputElement) => {
    const v = parseTyped(el.value, what === 'reps');
    if (v !== null) onChange(v);
    setTyping(false);
  };
  return (
    <div class="stepper">
      <button aria-label={`Less ${what}`} onClick={() => onChange(Math.max(0, Math.round((value - step) * 100) / 100))}>−</button>
      {typing
        ? <input class="stepper-input" type="text" inputMode={what === 'reps' ? 'numeric' : 'decimal'} aria-label={`Type ${what}`}
            defaultValue={fmt(value)} autoFocus onFocus={(e) => (e.target as HTMLInputElement).select()}
            onBlur={(e) => commit(e.target as HTMLInputElement)}
            onKeyDown={(e) => { if (e.key === 'Enter') commit(e.target as HTMLInputElement); if (e.key === 'Escape') setTyping(false); }} />
        : <button class="stepper-val" aria-label={`${fmt(value)} ${what}. Tap to type`} onClick={() => setTyping(true)}>{fmt(value)}<small>{suffix}</small></button>}
      <button aria-label={`More ${what}`} onClick={() => onChange(Math.round((value + step) * 100) / 100)}>+</button>
    </div>
  );
}

function PlateHint({ ex, w, plates }: { ex: Exercise; w: number; plates: number[] }) {
  const bar = BAR_LOADINGS.includes(ex.loading) ? ex.bar_weight ?? 20 : 0;
  if (ex.loading !== 'plates_per_side' && ex.loading !== 'plates_total' && !bar) return null;
  if (bar && w < bar) return <p class="muted tiny">Less than the {fmt(bar)} kg bar</p>;
  const side = ex.loading === 'plates_per_side' ? w : (w - bar) / 2;
  const p = platesPerSide(side, plates);
  return (
    <div class="plate-hint">
      {p && p.length > 0 && <PlatePicture plates={p} />}
      <p class="muted tiny">Per side: {p ? (p.length ? p.join(' + ') : 'none') : 'not exact with your plates'}</p>
    </div>
  );
}

/** Plate heights by weight, as on a real bar: bigger plates are taller. */
const PLATE_H: Record<string, number> = { '25': 100, '20': 100, '15': 86, '10': 72, '5': 54, '2.5': 42, '1.25': 34 };
/** The plates on one side of the bar, from the collar outwards, drawn to scale. */
export function PlatePicture({ plates }: { plates: number[] }) {
  return (
    <div class="plate-pic" role="img" aria-label={`Plates on each side: ${plates.join(', ')} kg`}>
      <span class="sleeve-in" />
      {plates.map((x) => <span class={`plate p${String(x).replace('.', '-')}`} style={{ height: `${PLATE_H[String(x)] ?? 40}%` }}><small>{x}</small></span>)}
      <span class="sleeve" />
    </div>
  );
}

function ActiveRow({ num, warm, plan, ex, plates, onLog }: { num: number; warm?: boolean; plan: { weight: number; reps: number; min: boolean }; ex: Exercise; plates: number[]; onLog: (w: number, r: number) => void }) {
  const [w, setW] = useState(plan.weight);
  const [r, setR] = useState(plan.reps);
  return (
    <div class="active-set">
      <div class="set-row">
        <span class="set-num">{warm ? `W${num}` : num}</span>
        <Stepper value={w} step={ex.weight_step} onChange={setW} suffix=" kg" />
        <Stepper value={r} step={1} onChange={setR} suffix={plan.min && r === plan.reps ? '+' : ''} />
        <button class="done-btn" aria-label={warm ? 'Log warm-up set' : 'Log set'} onClick={() => onLog(w, r)}>✓</button>
      </div>
      <PlateHint ex={ex} w={w} plates={plates} />
    </div>
  );
}

function LoggedRow({ set, ex, warm, onSave }: { set: LoggedSet; warm?: boolean; ex: Exercise; onSave: (w: number, r: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [w, setW] = useState(set.weight);
  const [r, setR] = useState(set.reps);
  if (editing) return (
    <div class="set-row">
      <span class="set-num">{warm ? `W${set.set_number}` : set.set_number}</span>
      <Stepper value={w} step={ex.weight_step} onChange={setW} suffix=" kg" />
      <Stepper value={r} step={1} onChange={setR} suffix="" />
      <button class="done-btn" onClick={() => { onSave(w, r); setEditing(false); }}>✓</button>
    </div>
  );
  const hit = set.recommended_reps === null || set.reps >= set.recommended_reps;
  return (
    <button class="set-row logged" onClick={() => setEditing(true)} aria-label={`${warm ? 'Warm-up' : 'Set'} ${set.set_number}: ${fmt(set.weight)} kg for ${set.reps} reps. Tap to edit`}>
      <span class="set-num">{warm ? `W${set.set_number}` : set.set_number}</span>
      <span class="set-main">{fmt(set.weight)} kg × {set.reps}</span>
      <span class={'set-tag ' + (set.newBest ? 'best' : hit && !warm ? 'ok-text' : 'muted')}>{warm ? 'Done' : set.newBest ? 'New best' : hit ? 'Hit' : `Target was ${set.recommended_reps}`}{set.pain ? ', pain' : ''}</span>
    </button>
  );
}

function RestBar({ endsAt, total, note, next, undo, onDone, onAdd }: { /** The set coming up, so the bar never hides it (idea 155). */ next: string | null; undo: { label: string; onUndo: () => void } | null; endsAt: number; total: number; note: string | null; onDone: () => void; onAdd: () => void }) {
  const [now, setNow] = useState(Date.now());
  const [beeped, setBeeped] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  useEffect(() => { if (left === 0 && !beeped) { beep(); setBeeped(true); } }, [left, beeped]);
  const frac = Math.min(1, left / Math.max(1, total));
  return (
    <div class={left === 0 ? 'rest-bar over' : 'rest-bar'} role="timer" aria-live="off">
      <span class="rest-fill" style={{ width: `${frac * 100}%` }} />
      <div>
        <span class="rest-label">{left === 0 ? 'Rest done' : 'Rest'}</span>
        <span class="rest-time">{left === 0 ? 'Go' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}</span>
        <span class="rest-next">{undo ? undo.label : next ? `Next: ${next}` : null}{note && left > 0 && !undo && <span class="rest-note">{note}</span>}</span>
      </div>
      <span class="rest-acts">
        {undo && <button class="link" onClick={undo.onUndo}>Undo</button>}
        {left > 0 && !undo && <button class="link" onClick={onAdd}>+30 s</button>}
        <button class="link" onClick={onDone}>{left === 0 ? 'Close' : 'Skip'}</button>
      </span>
    </div>
  );
}

function Summary({ s, d, onClose }: { s: ActiveSession; d: TrainingData; onClose: () => void }) {
  const rows = s.items.filter((i) => i.logged.length).map((i) => {
    const ex = d.exercises.find((e) => e.id === i.exerciseId)!;
    const prev = [...historyFor(d, ex.id)].reverse().find((h) => h.day_type === s.dayType && h.date < s.date);
    const best = (sets: { weight: number; reps: number }[]) => Math.max(0, ...sets.map((x) => e1rm(effectiveLoad(ex, { weight: x.weight, bodyweight: s.bodyweight }, s.bodyweight), x.reps)));
    const now = best(i.logged);
    const before = prev ? best(prev.sets) : 0;
    const trend = !prev ? '' : now > before * 1.005 ? '↑' : now < before * 0.995 ? '↓' : '=';
    return { ex, i, prev, trend };
  });
  const ups = rows.filter((r) => r.trend === '↑').length;
  const xp = useSessionXp(s, d);
  const st = useSettings();
  // Session story (idea 74): a few plain lines on what stood out.
  const story = useMemo(() => {
    const bestOf = (ex: Exercise, sets: { weight: number; reps: number }[]) => Math.max(0, ...sets.map((x) => e1rm(effectiveLoad(ex, { weight: x.weight, bodyweight: s.bodyweight }, s.bodyweight), x.reps)));
    const prevSame = [...d.sessions].reverse().find((x) => x.day_type === s.dayType && x.date < s.date && x.id !== s.id);
    const prevReps = prevSame ? d.sets.filter((x) => x.session_id === prevSame.id).reduce((n, x) => n + x.reps, 0) : null;
    const nSets = rows.reduce((n, r) => n + r.i.logged.length, 0);
    const pace = minutesPerSet(d.sessions, d.sets);
    const mins = s.finishedAt ? Math.round((Date.parse(s.finishedAt) - Date.parse(s.startedAt)) / 60000) : null;
    const b = cachedBody();
    const score = b && st ? verdictFor(b.recovery, s.date, { trips: b.trips, partyDates: b.partyDates }, st.recovery).score : null;
    return sessionStory({
      date: s.date, dayLabel: DAY_LABEL[s.dayType] ?? s.dayType,
      exercises: rows.map(({ ex, i }) => ({ name: ex.name, now: bestOf(ex, i.logged), before: historyFor(d, ex.id).filter((h) => h.date < s.date).map((h) => ({ date: h.date, best: bestOf(ex, h.sets) })) })),
      reps: rows.reduce((n, r) => n + r.i.logged.reduce((m, x) => m + x.reps, 0), 0), prevReps: prevReps || null,
      minutes: mins !== null && mins > 0 && mins < 400 ? mins : null, usualMinutes: pace !== null ? Math.round(pace * nSets) : null,
      score, lowScore: st?.recovery.restScoreBelow ?? 40,
    });
  }, [s, d, st]);
  // Both questions below save the session's row: each save carries the other's answer, so neither overwrites it.
  const answers = useRef<Record<string, unknown>>({});
  const saveRow = (x: Record<string, unknown>) => { answers.current = { ...answers.current, ...x }; saveSessionRow(s, answers.current); };
  const [shared, setShared] = useState<string | null>(null);
  // Open at the top, so the exercise bars fill as you scroll down to them.
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <>
      <section class="card summary-hero">
        <div class="big" aria-hidden="true">{s.stopped ? '■' : '✓'}</div>
        <h2 class="hero-title" style="margin-top:0.5rem">{s.stopped ? 'Session saved as stopped' : 'Session saved'}</h2>
        <p class="muted">{ups ? `Stronger than your last ${DAY_LABEL[s.dayType] ?? s.dayType} session on ${ups} of ${rows.length} exercises.` : `Compared with your last ${DAY_LABEL[s.dayType] ?? s.dayType} session.`}</p>
        {story.length > 0 && <ul class="story">{story.map((l) => <li>{l}</li>)}</ul>}
      </section>
      {xp && xp.on && (
        <section class="card">
          <div class="card-head"><h2 class="card-title">+{xp.gained.toLocaleString('en-GB')} XP</h2><span class="muted small">{xp.sessionLabel}</span></div>
          <XpBar from={xp.from} to={xp.to} />
          <p class="game-sub"><span>Level {xp.to.level}</span><span>{(xp.to.need - xp.to.into).toLocaleString('en-GB')} XP to level {xp.to.level + 1}</span></p>
        </section>
      )}
      <section class="card">
        <h2 class="card-title">Exercises</h2>
        {rows.map(({ ex, i, prev, trend }) => (
          <SummaryRow name={ex.name} trend={trend} sets={i.logged.map((x) => `${fmt(x.weight)}×${x.reps}`).join('   ')}
            prev={prev ? prev.sets.map((x) => `${fmt(x.weight)}×${x.reps}`).join('   ') : null}
            xp={xp?.on ? xp.ex.get(ex.id) ?? null : null} />
        ))}
        <p class="hint">Tap an exercise for its sets and XP.</p>
      </section>
      {st && <MusclesWorked done={rows.map(({ ex, i }) => ({ ex, sets: i.logged.length }))} labels={st.muscles} />}
      <FeltCard s={s} saveRow={saveRow} rows={rows.map(({ ex, i }) => ({ id: ex.id, name: ex.name, pain: !!i.stoppedForPain }))} />
      <RpeCard s={s} saveRow={saveRow} />
      <SprintFinisher a={s} />
      <button class="secondary share-btn" onClick={async () => {
        const r = await shareCard(shareData({ title: DAY_LABEL[s.dayType] ?? s.dayType, date: fmtDay(s.date, false), startedAt: s.startedAt, finishedAt: s.finishedAt,
          xp: xp?.on ? xp.gained : null, story: story[0] ?? null, items: rows.map(({ ex, i, trend }) => ({ name: ex.name, logged: i.logged, trend })) }));
        setShared(r);
      }}>{shared === 'saved' ? 'Picture saved' : 'Share a picture of this session'}</button>
      <button class="primary big" onClick={onClose}>Done</button>
    </>
  );
}

/** Session summary: what each muscle got, aimed at it and through other exercises (secondary work, rules/synergists). */
function MusclesWorked({ done, labels }: { done: { ex: Exercise; sets: number }[]; labels: Record<string, string> }) {
  const rows = useMemo(() => sessionMuscles(done), [done]);
  if (!rows.length) return null;
  const n = (x: number) => (Math.round(x * 10) / 10).toString();
  const primary = rows.filter((r) => r.direct > 0).map((r) => r.muscle);
  const secondary = rows.filter((r) => !r.direct && r.extra > 0).map((r) => [r.muscle, Math.min(1, r.extra / 3)] as [string, number]);
  const extraTotal = rows.reduce((a, r) => a + r.extra, 0);
  return (
    <section class="card">
      <h2 class="card-title">Muscles worked <Info>Secondary work added {n(extraTotal)} sets' worth across your muscles. It counts in this week's sets and in each muscle's recovery.</Info></h2>
      <ExerciseFigure primary={primary} secondary={secondary} labels={labels} />
      <div class="muscle-rows">
        {rows.map((r) => (
          <div class="muscle-row">
            <span>{labels[r.muscle] ?? r.muscle}</span>
            <span class="muted small">{r.direct ? `${r.direct} sets` : ''}{r.direct && r.extra ? ' + ' : ''}{r.extra ? <span class="extra">{n(r.extra)} from {r.from.join(', ')}</span> : ''}</span>
            <strong>{n(r.direct + r.extra)}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * One question for the whole session (idea 149): only the lifts that felt odd need a tap; the rest count as an OK pump
 * and fine joints. Every tap saves the whole answer.
 */
function FeltCard({ s, saveRow, rows }: { saveRow: (x: Record<string, unknown>) => void; s: ActiveSession; rows: { id: string; name: string; pain: boolean }[] }) {
  const [odd, setOdd] = useState<SessionFeedback>({});
  const [state, setState] = useState<'ask' | 'odd' | 'normal'>('ask');
  if (!rows.length) return null;
  const store = (o: SessionFeedback) => {
    const feedback = sessionFelt(rows, o);
    saveRow({ feedback });
    const c = cached();
    const row = c?.sessions.find((x) => x.id === s.id);
    if (c && row) { row.feedback = feedback; storeCache(c); }
  };
  const tap = (id: string, f: ExFeedback) => {
    const now = odd[id] ?? {};
    const k = 'pump' in f ? 'pump' : 'joints';
    const next = { ...now, ...f };
    if (now[k] === f[k]) delete next[k];
    const o = { ...odd, [id]: next };
    setOdd(o); store(o);
  };
  const chip = (id: string, label: string, f: ExFeedback) => {
    const on = 'pump' in f ? odd[id]?.pump === f.pump : odd[id]?.joints === f.joints;
    return <button class={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => tap(id, f)}>{label}</button>;
  };
  return (
    <section class="card">
      <h2 class="card-title">Anything unusual?</h2>
      {state === 'normal' ? <p class="hint">All normal. Saved. <button class="link inline" onClick={() => setState('odd')}>Change</button></p> : state === 'ask' ? (
        <div class="row-gap">
          <button class="secondary" onClick={() => { setState('normal'); store({}); }}>All normal</button>
          <button class="secondary" onClick={() => { setState('odd'); store(odd); }}>Something was off</button>
        </div>
      ) : (
        <>
          <p class="hint">Tap only what stood out. The rest counts as normal.</p>
          {rows.map((r) => (
            <div class="felt-row"><span>{r.name}</span>
              <span class="chips" role="group" aria-label={`How ${r.name} felt`}>{chip(r.id, 'Weak pump', { pump: 0 })}{chip(r.id, 'Great pump', { pump: 2 })}{!r.pain && chip(r.id, 'Achy joints', { joints: 'achy' })}</span></div>
          ))}
        </>
      )}
    </section>
  );
}

const RPE_WORDS = ['Rest', 'Very easy', 'Easy', 'Moderate', 'Somewhat hard', 'Hard', 'Hard', 'Very hard', 'Very hard', 'Very hard', 'Max'];
/** How hard the whole session felt, 0-10 (Foster's CR-10 scale). × minutes = session load (Foster 2001). */
function RpeCard({ s, saveRow }: { s: ActiveSession; saveRow: (x: Record<string, unknown>) => void }) {
  const [rpe, setRpe] = useState<number | null>(null);
  const pick = (n: number) => {
    setRpe(n);
    saveRow({ rpe: n });
    const c = cached();
    const row = c?.sessions.find((x) => x.id === s.id);
    if (c && row) { row.rpe = n; storeCache(c); }
  };
  return (
    <section class="card">
      <h2 class="card-title">How hard was it overall?</h2>
      <div class="rpe-row" role="group" aria-label="Session effort 0 to 10">
        {[...Array(11).keys()].map((n) => <button class={'rpe-btn' + (rpe === n ? ' on' : '')} aria-pressed={rpe === n} onClick={() => pick(n)}>{n}</button>)}
      </div>
      <p class="hint">{rpe === null ? '0 = rest, 10 = all you had. One tap; it goes into your weekly training load.' : `${rpe}: ${RPE_WORDS[rpe]}. Saved.`}</p>
    </section>
  );
}

/** One exercise on the session summary: a line with its trend; tap for the sets, last time and XP. */
function SummaryRow({ name, trend, sets, prev, xp }: { name: string; trend: string | null | undefined; sets: string; prev: string | null;
  xp: Parameters<typeof ExerciseXp>[0]['x'] | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div class="sum-row">
      <button class="list-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><strong>{name}</strong><small class="muted block sets-line">{sets}</small></span>
        <span class="badges">
          {xp?.parts.some((p) => p.key === 'best') && <span class="badge best">New best</span>}
          {xp && <span class="badge xp">+{xp.xp} XP</span>}
          {trend && <span class={'trend ' + (trend === '↑' ? 'up' : trend === '↓' ? 'down' : 'same')}>{trend === '↑' ? 'Up' : trend === '↓' ? 'Down' : 'Same'}</span>}
        </span>
      </button>
      {open && (
        <div class="sum-detail">
          {prev && <p class="tiny sets-line">Last time: {prev}</p>}
          {xp && <ExerciseXp x={xp} name={name} />}
        </div>
      )}
    </div>
  );
}

/** XP this session earned: the overall level bar and one bar per exercise (filling up from where it was). */
function useSessionXp(a: ActiveSession, d: TrainingData) {
  const st = useSettings();
  const [b] = useBody();
  return useMemo(() => {
    if (!st) return null;
    const f = cachedFood(), log = cachedBodyLog();
    const base = { ...d, sessions: d.sessions.filter((x) => x.id !== a.id), sets: d.sets.filter((x) => x.session_id !== a.id) };
    const sess = { id: a.id, date: a.date, day_type: a.dayType, exclude_reason: a.stopped ? 'Stop rule' : a.excludedReason, readiness: a.readiness };
    const sets = a.items.flatMap((i) => i.logged.map((x) => ({ session_id: a.id, exercise_id: i.exerciseId, set_number: x.set_number, weight: x.weight, reps: x.reps, bodyweight: a.bodyweight })));
    const before = gameFrom(st, base, b, f, log);
    const after = gameFrom(st, base, b, f, log, { sessions: [sess], sets });
    const e = st.game.exercise;
    const ex = new Map<string, { from: Level; to: Level; xp: number; parts: XpItem[] }>();
    for (const [id, list] of after.exercise) {
      const row = list.find((r) => r.sessionId === a.id);
      if (row) ex.set(id, { from: levelFrom(row.total - row.xp, e.levelFirst, e.levelStep), to: levelFrom(row.total, e.levelFirst, e.levelStep), xp: row.xp, parts: row.parts });
    }
    const item = after.days.find((x) => x.date === a.date)?.items.find((i) => i.key === 'session');
    return { on: st.game.enabled, from: before.level, to: after.level, gained: after.total - before.total, ex, sessionLabel: item ? (item.xp ? item.label : item.label + ': no XP') : '' };
  }, [st, b, d, a.items.reduce((n, i) => n + i.logged.length, 0), a.items.map((i) => i.exerciseId).join()]);
}

/** During the session: XP earned so far, on the level bar, filling with each set. */
function LiveXp({ x }: { x: { from: Level; to: Level; gained: number } }) {
  const prev = useRef<Level | null>(null);
  const from = prev.current ?? x.to;
  useEffect(() => { prev.current = x.to; }, [x.to.total]);
  return (
    <div class="live-xp">
      <XpBar from={from} to={x.to} small label={`Level ${x.to.level}`} />
      <span class={x.gained ? 'xp-gain' : 'muted'}>+{x.gained} XP</span>
    </div>
  );
}

function ExerciseXp({ x, name }: { x: { from: Level; to: Level; xp: number; parts: XpItem[] }; name: string }) {
  const best = x.parts.some((p) => p.key === 'best');
  return (
    <div class="ex-xp">
      <XpBar from={x.from} to={x.to} small label={`${name} level ${x.to.level}`} />
      <p class="tiny">
        <strong class={x.xp ? 'xp-gain' : 'muted'}>+{x.xp} XP</strong>
        {x.parts.filter((p) => p.key !== 'done' || p.label !== 'Sets done').map((p) => <span class={p.key === 'best' ? 'chip best' : 'chip'}>{p.label}</span>)}
        {x.to.level > x.from.level && <span class="chip best">Level {x.to.level}!</span>}
        {!best && !x.xp && <span class="muted"> no XP today</span>}
      </p>
    </div>
  );
}

/** After push or pull: the sprint finisher, with a sprint/rest timer, Done or Skip. Blocked on rest and go-lighter days. */
function SprintFinisher({ a }: { a: ActiveSession }) {
  const st = useSettings();
  const [b] = useBody();
  const [log, , update] = useBodyLog();
  const [state, setState] = useState<'idle' | 'saved' | 'skipped'>('idle');
  const [timer, setTimer] = useState<{ rep: number; phase: 'go' | 'rest'; left: number } | null>(null);
  const today = localDate();
  const sp = st?.cardio.sprint;
  const reps = sp && log ? sprintReps(sp) : 0;
  const [done, setDone] = useState<number | null>(null);
  useEffect(() => {
    if (!timer || !sp) return;
    const id = setTimeout(() => {
      if (timer.left > 1) return setTimer({ ...timer, left: timer.left - 1 });
      beep();
      if (timer.phase === 'go' && timer.rep < reps) setTimer({ rep: timer.rep, phase: 'rest', left: sp.restSeconds });
      else if (timer.phase === 'rest') setTimer({ rep: timer.rep + 1, phase: 'go', left: sp.seconds });
      else { setTimer(null); setDone(reps); }
    }, 1000);
    return () => clearTimeout(id);
  }, [timer]);
  if (!st || !sp || !b || !log?.ready || a.stopped) return null;
  const verdict = verdictFor(b.recovery, today, { trips: b.trips, partyDates: b.partyDates }, st.recovery).verdict;
  if (state === 'idle' && !sprintDue({ dayType: a.dayType, verdict, today, cardio: log.cardio, sp })) return null;
  if (state !== 'idle') return <section class="card"><p class="muted" style="margin:0">{state === 'saved' ? 'Sprint finisher saved.' : 'Sprint finisher skipped.'}</p></section>;
  const n = done ?? reps;
  function saveIt() {
    const row = { id: uuid(), date: today, kind: 'sprint', minutes: Math.round(((n * sp!.seconds + Math.max(0, n - 1) * sp!.restSeconds) / 60) * 10) / 10,
      hard_watts: null, easy_watts: null, intervals: [...Array(n).keys()].map((i) => ({ n: i + 1, watts: null, peak_hr: null, arm_help: false })),
      hr_avg: null, hr_peak: null, started_at: null, session_id: a.id, source: 'app', note: null };
    save('cardio_sessions', row);
    update({ ...log!, cardio: [...log!.cardio, row as CardioRow] });
    setState('saved');
  }
  return (
    <section class="card">
      <h2 class="card-title">Sprint finisher</h2>
      <p class="plan-line" style="margin-top:0">{reps} × {sp.seconds} s all out on the bike, {sp.restSeconds / 60} min easy between.</p>
      {timer ? (
        <div class="sprint-timer">
          <div class="muted small">{timer.phase === 'go' ? `Sprint ${timer.rep} of ${reps}` : `Easy, then sprint ${timer.rep + 1}`}</div>
          <div class={'big-stat' + (timer.phase === 'go' ? ' go' : '')}>{timer.left}<small> s</small></div>
          <button class="secondary" onClick={() => { setTimer(null); setDone(timer.phase === 'go' ? timer.rep - 1 : timer.rep); }}>Stop</button>
        </div>
      ) : (
        <>
          <div class="row-gap">
            <button class="secondary" onClick={() => { unlockAudio(); setTimer({ rep: 1, phase: 'go', left: sp.seconds }); }}>Start timer</button>
          </div>
          <div class="sore" style="margin:0.6rem 0">
            <span>Sprints done</span>
            <input type="range" min={0} max={Math.max(6, sp.startReps)} step={1} value={n} onInput={(e) => setDone(Number((e.target as HTMLInputElement).value))} aria-label="Sprints done" />
            <strong>{n}</strong>
          </div>
          <div class="row-gap">
            <button class="primary" disabled={!n} onClick={saveIt}>Done</button>
            <button class="secondary" onClick={() => setState('skipped')}>Skip</button>
          </div>
        </>
      )}
    </section>
  );
}

/** In the session bar: time since the start and when you should be done at your usual pace. */
function SessionClock({ startedAt, left, perSet }: { startedAt: string; left: number; perSet: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t); }, []);
  const mins = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 60000));
  if (!Number.isFinite(mins)) return null;
  const end = new Date(finishAt(now, left, perSet)).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return <span class="session-clock muted small">⏱ {mins >= 60 ? `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}` : `${mins} min`}{left > 0 ? ` · done around ${end}` : ''}</span>;
}

/** Before starting: how recovered each muscle is from the last few days, with today's muscles first. */
function Freshness({ d, s, planned, model }: { d: TrainingData; s: Settings; planned: string[]; model: Model }) {
  const [map, setMap] = useState(false);
  const fresh = model.fresh;
  const learned = model.learned;
  const todays = new Set(planned.flatMap((id) => muscleWeights(d.exercises.find((e) => e.id === id)).filter(([, w]) => w === 1).map(([m]) => m)));
  const tired = Object.entries(fresh).filter(([, v]) => v < 90).sort((a, b) => Number(todays.has(b[0])) - Number(todays.has(a[0])) || a[1] - b[1]);
  const worst = tired.filter(([m, v]) => todays.has(m) && v < 50);
  const label = (m: string) => s.muscles[m] ?? m;
  const all: Record<string, number | null> = {};
  for (const m of Object.keys(s.muscles)) all[m] = fresh[m] !== undefined && fresh[m] < 90 ? fresh[m] : null; // fresh muscles stay uncoloured
  return (
    <section class="card fresh-card">
      <div class="card-head"><h2 class="card-title">Muscle recovery <Info>From your sets and cardio of the last 5 days: legs take longer than arms, more sets take longer, easier days count less. Cardio counts by minutes, heart rate and the muscles the machine uses. Shown at 90% or under.</Info></h2><button class="link" onClick={() => setMap(!map)}>{map ? 'Hide body' : 'Show on body'}</button></div>
      {tired.length ? (
        <div class="chips" style="margin:0.2rem 0 0">
          {tired.map(([m, v]) => <span class={'chip fresh ' + (v < 50 ? 'low' : 'mid') + (todays.has(m) ? ' today' : '')}>{label(m)} {v}%</span>)}
        </div>
      ) : <p class="muted small" style="margin:0">Every muscle is fully recovered.</p>}
      {worst.length > 0 && <p class="small warn-text" style="margin:0.4rem 0 0">{worst.map(([m]) => label(m)).join(' and ')} {worst.length === 1 ? 'is' : 'are'} still under half recovered: expect a few reps fewer today.</p>}
      {map && (
        <MuscleFigure change={all} labels={s.muscles}
          levelOf={(v) => (v === null || v === undefined ? 'none' : v >= 50 ? 'flat' : 'down')}
          depthOf={(v) => Math.round(40 + (100 - v) * 0.6)}
          textOf={(v) => (v === null || v === undefined ? 'fully recovered' : `${Math.round(v)}% recovered`)} />
      )}
      {model.cardio.some((c) => Math.abs(c.factor - 1) >= 0.05) && (
        <p class="hint">Cardio costs you: {model.cardio.filter((c) => Math.abs(c.factor - 1) >= 0.05).map((c) => `${label(c.muscle)} ${c.factor.toFixed(1)}×`).join(', ')} what it does in the studies.</p>
      )}
      {learned.length > 0 && (
        <p class="hint">Learned from your lifts: {learned.map(([m, v]) => `${label(m)} ${v.scale < 1 ? 'faster' : 'slower'} (${Math.round(Math.abs(1 - v.scale) * 100)}%)`).join(', ')}.</p>
      )}
    </section>
  );
}

/** Voice logging (idea 63): tap, say "100 for 8", "8 reps", "same" or "undo"; logs the current exercise's next set. */
function VoiceLog({ onHeard }: { onHeard: (h: ReturnType<typeof parseSpoken>) => string | null }) {
  const W = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  const Rec = W.SpeechRecognition ?? W.webkitSpeechRecognition;
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 3500); return () => clearTimeout(t); }, [msg]);
  if (!Rec) return null;
  function listen() {
    const r = new Rec!();
    r.lang = navigator.language || 'en-GB'; r.interimResults = false; r.maxAlternatives = 3;
    r.onresult = (e) => {
      const alts = [...Array(e.results[0].length).keys()].map((i) => e.results[0][i].transcript);
      const h = alts.map(parseSpoken).find(Boolean) ?? null;
      setMsg(onHeard(h) ?? `Heard "${alts[0]}"`);
    };
    r.onerror = (e) => setMsg(e.error === 'not-allowed' ? 'Microphone not allowed. Turn it on for this app in Settings.' : 'Didn\'t hear anything.');
    r.onend = () => setOn(false);
    setOn(true); r.start();
  }
  return (
    <>
      <button class={'mic-btn' + (on ? ' on' : '')} aria-label={on ? 'Listening' : 'Log a set by voice'} onClick={listen} disabled={on}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2z"/></svg>
      </button>
      {msg && <span class="voice-msg" role="status">{msg}</span>}
    </>
  );
}
interface SpeechRec {
  lang: string; interimResults: boolean; maxAlternatives: number; start: () => void;
  onresult: (e: { results: { length: number; [i: number]: { transcript: string } }[] & { 0: { length: number; [i: number]: { transcript: string } } } }) => void;
  onerror: (e: { error: string }) => void; onend: () => void;
}
