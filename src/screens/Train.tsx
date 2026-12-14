import { estimateMinutes, minutesPerSet } from '../rules/estimate';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import type { Settings } from '../config/defaults';
import { cached, loadTraining, historyFor, storeCache, dropSessionFromCache, type TrainingData } from '../data/training';
import { absPlan, buildSession, planItem, suggestedDay } from '../data/plan';
import { go } from '../lib/route';
import { useActive, setActive, saveSessionRow, saveSetRow, type ActiveSession, type SessionItem, type LoggedSet } from '../data/session';
import { usePending, softDelete } from '../data/outbox';
import { e1rm } from '../rules/brzycki';
import { adjustAfterSet, effectiveLoad } from '../rules/recommend';
import { warmups } from '../rules/warmup';
import { gateVerdict, goHome } from '../rules/gate';
import { platesPerSide } from '../rules/plates';
import type { Exercise } from '../rules/types';
import { uuid } from '../lib/dates';
import { useWakeLock } from '../lib/wakelock';
import { beep, unlockAudio } from '../lib/beep';

const DAY_LABEL: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };
const fmt = (n: number) => (Math.round(n * 100) / 100).toString();

function useTraining(): [TrainingData | null, string, () => void, (d: TrainingData) => void] {
  const [d, setD] = useState<TrainingData | null>(cached());
  const [err, setErr] = useState('');
  const reload = () => { loadTraining().then((x) => { setD(x); setErr(''); }).catch((e) => setErr(navigator.onLine ? e.message : 'Offline: using the copy on this phone.')); };
  useEffect(reload, []);
  return [d, err, reload, setD];
}

export function Train() {
  const settings = useSettings();
  const [data, err, reload, setData] = useTraining();
  const active = useActive();
  const [summary, setSummary] = useState<{ s: ActiveSession; d: TrainingData } | null>(null);
  useWakeLock(!!active);

  if (!settings || !data) return <section class="card muted">{err || 'Loading…'}</section>;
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

function Start({ d, s, err, onChange }: { d: TrainingData; s: Settings; err: string; onChange: (d: TrainingData) => void }) {
  const sug = suggestedDay(d, s);
  const [confirm, setConfirm] = useState<string | null>(null);
  const recent = [...d.sessions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const countSets = (id: string) => d.sets.filter((x) => x.session_id === id).length;
  const [day, setDay] = useState(sug.dayType);
  useEffect(() => setDay(sug.dayType), [sug.dayType]);
  const ab = useMemo(() => absPlan(d, s, day), [d, s, day]);
  const [absOn, setAbsOn] = useState(!!ab.suggested);
  useEffect(() => setAbsOn(!!ab.suggested), [ab.suggested]);
  const preview = useMemo(() => buildSession(d, s, day, absOn), [d, s, day, absOn]);
  const name = (id: string) => d.exercises.find((e) => e.id === id)?.name ?? '?';
  const plannedSets = preview.items.reduce((n, it) => n + it.plan.length, 0);
  const perSet = useMemo(() => minutesPerSet(d.sessions, d.sets), [d]);
  const minutes = perSet !== null ? Math.round(perSet * plannedSets) : estimateMinutes(preview.items.map((it, i) => ({
    sets: it.plan.length,
    warmups: it.plan[0] ? (i < s.training.warmupFirstExercises.count ? s.training.warmupFirstExercises.sets.length : s.training.warmupOtherExercises.length) : 0,
  })), s.training);
  if (!d.slots.length) return <section class="card"><p class="muted">No program found. Import your data in Settings first.</p></section>;
  return (
    <>
      {err && <p class="muted small-left">{err}</p>}
      {sug.inARow >= s.training.maxSessionsInARow && (
        <section class="card warn">{sug.inARow} sessions in a row: rest day recommended.</section>
      )}
      <div class="chips">
        {s.training.rotation.map((t) => (
          <button class={t === day ? 'chip active' : 'chip'} onClick={() => setDay(t)}>
            {DAY_LABEL[t] ?? t}{t === sug.dayType ? ' · next' : ''}
          </button>
        ))}
      </div>
      <section class="card">
        {preview.items.map((it) => (
          <div class="row-between">
            <span>{name(it.exerciseId)}</span>
            <span class="muted">{it.plan.length} × {fmt(it.plan[0].weight)} kg · {it.plan[0].reps}{it.plan[0].min ? '+' : ''}</span>
          </div>
        ))}
        <p class="muted" style="margin:0.5rem 0 0">About {minutes} min{perSet !== null ? ` (your last sessions: ${perSet.toFixed(1)} min per working set)` : ''}</p>
      </section>
      {ab.next && (
        <label class="check abs-toggle">
          <input type="checkbox" checked={absOn} onChange={(e) => setAbsOn((e.target as HTMLInputElement).checked)} />
          Abs today{ab.suggested ? ' (due)' : day === 'legs' ? ' (off on leg days)' : ' (not due: done last session)'}
        </label>
      )}
      <button class="primary" onClick={() => { unlockAudio(); setActive(buildSession(d, s, day, absOn)); }}>Start {DAY_LABEL[day] ?? day}</button>
      <button class="link" style="display:block;margin:0.5rem auto" onClick={() => go('program')}>Edit program and exercises</button>
      <section class="card" style="margin-top:1rem">
        <h2>Recent sessions</h2>
        {recent.map((x) => (
          <div class="row-between">
            <span>{x.date} · {DAY_LABEL[x.day_type] ?? x.day_type} <span class="muted">· {countSets(x.id)} sets</span></span>
            <button class="link danger-text" onClick={() => setConfirm(x.id)}>Delete</button>
          </div>
        ))}
      </section>
      {confirm && (
        <Sheet onClose={() => setConfirm(null)}>
          <h2>Delete this session?</h2>
          <p class="muted">It disappears from the app and from all stats. It stays recoverable in the database history.</p>
          <button class="primary danger" onClick={() => { const c = deleteSession(d, confirm); setConfirm(null); if (c) onChange(c); }}>Delete session</button>
        </Sheet>
      )}
    </>
  );
}

function SessionView({ a, d, s, onFinish }: { a: ActiveSession; d: TrainingData; s: Settings; onFinish: (s: ActiveSession) => void }) {
  const pending = usePending();
  const [sheet, setSheet] = useState<null | 'stop' | 'discard' | { swap: string }>(null);
  const exOf = (id: string) => d.exercises.find((e) => e.id === id)!;
  const needsBw = a.items.some((i) => exOf(i.exerciseId).loading === 'bodyweight_plus_load') && a.bodyweight === null;
  const anyLogged = a.items.some((i) => i.logged.length);

  function update(next: ActiveSession) { setActive(next); }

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
    const plan = [...item.plan];
    if (plan[n + 1]) plan[n + 1] = adjustAfterSet(ex, { weight, reps }, plan[n + 1], item.E, a.bodyweight, s.training.dropStepBelowReps);
    let next: ActiveSession = { ...a, restEndsAt: Date.now() + s.training.restSeconds * 1000,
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
      }
      if (rule.goHome && ex.name.toLowerCase() === rule.goHome.exercise.toLowerCase() && goHome(rule.goHome, reps, target)) {
        next = { ...next, goHome: true };
      }
    }
    if (!anyLogged || next.readiness !== a.readiness || next.goHome !== a.goHome) saveSessionRow(next);
    saveSetRow(next, item, set);
    update(next);
  }

  function edit(item: SessionItem, set: LoggedSet, weight: number, reps: number) {
    const upd = { ...set, weight, reps };
    const next = { ...a, items: a.items.map((i) => (i.key === item.key ? { ...i, logged: i.logged.map((x) => (x.id === set.id ? upd : x)) } : i)) };
    saveSetRow(next, item, upd);
    update(next);
  }

  function pain(item: SessionItem) {
    const last = item.logged[item.logged.length - 1];
    const next = { ...a, items: a.items.map((i) => (i.key === item.key ? { ...i, stoppedForPain: true,
      logged: i.logged.map((x) => (x === last ? { ...x, pain: true } : x)) } : i)) };
    if (last) saveSetRow(next, item, { ...last, pain: true });
    update(next);
  }

  function swap(item: SessionItem, exerciseId: string) {
    const slot = d.slots.find((x) => x.id === item.slotId) ?? null;
    const ni = planItem(d, s, a.dayType, exerciseId, slot ? { ...slot, sets: item.plan.length } : null, a.bodyweight, item.position, item.isAbs);
    update({ ...a, items: a.items.map((i) => (i.key === item.key ? ni : i)) });
    setSheet(null);
  }

  function finish(stopped = false) {
    const done: ActiveSession = { ...a, stopped: stopped || a.stopped, stopReason: stopped ? 'Stop rule: symptoms' : a.stopReason, finishedAt: new Date().toISOString(), restEndsAt: null };
    if (anyLogged) {
      saveSessionRow(done);
      // Keep the phone's copy current so the next plan works offline.
      const c = cached();
      if (c) {
        c.sessions.push({ id: done.id, date: done.date, day_type: done.dayType, started_at: done.startedAt, ended_at: done.finishedAt ?? null });
        for (const i of done.items) for (const x of i.logged) c.sets.push({ session_id: done.id, exercise_id: i.exerciseId, set_number: x.set_number, weight: x.weight, reps: x.reps, bodyweight: done.bodyweight });
        storeCache(c);
      }
    }
    setActive(null);
    if (anyLogged) onFinish(done);
  }

  return (
    <>
      {a.restEndsAt && <RestBar endsAt={a.restEndsAt} onDone={() => update({ ...a, restEndsAt: null })} onAdd={() => update({ ...a, restEndsAt: a.restEndsAt! + 30_000 })} />}
      <div class="row-between session-head">
        <strong>{DAY_LABEL[a.dayType] ?? a.dayType}</strong>
        <span class="muted">{pending ? `${pending} not synced` : 'Synced'}</span>
      </div>
      {a.readiness === 'reduced' && <section class="card warn">Reduced session: {s.training.reducedSessionSets} sets per exercise.</section>}
      {a.readiness === 'all_sets_2_short' && <section class="card warn">All sets: stop 2 reps short.</section>}
      {a.readiness === 'full' && <section class="card ok">Gate passed: full session.</section>}
      {a.goHome && <section class="card bad">Go home recommended. <button class="link" onClick={() => finish()}>End session</button></section>}
      {needsBw && (
        <section class="card">
          <label>Bodyweight today (kg), for pull-ups
            <input type="number" inputMode="decimal" step="0.1" onChange={(e) => {
              const v = parseFloat((e.target as HTMLInputElement).value);
              if (v > 30) update({ ...a, bodyweight: v });
            }} />
          </label>
        </section>
      )}
      {a.items.map((it, idx) => (
        <ExerciseCard key={it.key} item={it} ex={exOf(it.exerciseId)} idx={idx} s={s} bw={a.bodyweight}
          onLog={(w, r) => log(it, w, r)} onEdit={(set, w, r) => edit(it, set, w, r)} onPain={() => pain(it)} onSwap={() => setSheet({ swap: it.key })} />
      ))}
      <button class="primary" onClick={() => finish()}>{anyLogged ? 'Finish session' : 'Cancel session'}</button>
      <button class="danger-link" onClick={() => setSheet('stop')}>Stop rule: I feel unwell</button>
      {anyLogged && <button class="danger-link muted" onClick={() => setSheet('discard')}>Discard this session</button>}
      {sheet === 'discard' && (
        <Sheet onClose={() => setSheet(null)}>
          <h2>Discard this session?</h2>
          <p class="muted">All sets logged in it are removed from the app and the stats.</p>
          <button class="primary danger" onClick={() => {
            deleteSession(d, a.id, a.items.flatMap((i) => i.logged.map((x) => x.id)));
            setSheet(null); setActive(null);
          }}>Discard session</button>
        </Sheet>
      )}

      {sheet === 'stop' && (
        <Sheet onClose={() => setSheet(null)}>
          <h2>Stop now?</h2>
          <p>Lightheaded, dizzy, chest pain, palpitations or blurred vision: stop, sit down, drink and eat something.</p>
          <p class="muted">The session is saved as stopped and left out of the stall rule.</p>
          <button class="primary danger" onClick={() => { setSheet(null); finish(true); }}>Stop session</button>
        </Sheet>
      )}
      {sheet && typeof sheet === 'object' && (() => {
        const it = a.items.find((i) => i.key === sheet.swap)!;
        const cur = exOf(it.exerciseId);
        const opts = d.exercises.filter((e) => e.id !== cur.id && e.muscle === cur.muscle)
          .sort((x, y) => Number(y.active) - Number(x.active) || x.name.localeCompare(y.name));
        return (
          <Sheet onClose={() => setSheet(null)}>
            <h2>Swap {cur.name}</h2>
            {opts.length ? opts.map((e) => <button class="list-btn" onClick={() => swap(it, e.id)}>{e.name}{e.active ? '' : ' (old)'}</button>)
              : <p class="muted">No other exercise for this muscle.</p>}
          </Sheet>
        );
      })()}
    </>
  );
}

function ExerciseCard({ item, ex, idx, s, bw, onLog, onEdit, onPain, onSwap }: {
  item: SessionItem; ex: Exercise; idx: number; s: Settings; bw: number | null;
  onLog: (w: number, r: number) => void; onEdit: (set: LoggedSet, w: number, r: number) => void; onPain: () => void; onSwap: () => void;
}) {
  const n = item.logged.length;
  const done = n >= item.plan.length || item.stoppedForPain;
  const wu = n === 0 && item.plan[0] ? warmups(idx, item.plan[0].weight, ex.weight_step, s.training.warmupFirstExercises, s.training.warmupOtherExercises) : [];
  const unit = ex.loading === 'plates_per_side' ? 'kg/side' : ex.loading === 'bodyweight_plus_load' ? 'kg added' : 'kg';
  return (
    <section class={done ? 'card ex done' : 'card ex'}>
      <div class="row-between">
        <h2>{ex.name}</h2>
        {!done && <button class="link" onClick={onSwap}>Swap</button>}
      </div>
      <p class="muted tiny">{ex.rep_min}-{ex.rep_max} reps · {unit}{ex.loading === 'bodyweight_plus_load' && bw ? ` · bw ${fmt(bw)}` : ''}</p>
      {!done && wu.length > 0 && ex.loading !== 'bodyweight_plus_load' && (
        <p class="muted tiny">Warm-up: {wu.map((w) => `${w.reps} × ${fmt(w.weight)}`).join(', ')}</p>
      )}
      {item.logged.map((set) => <LoggedRow set={set} ex={ex} onSave={(w, r) => onEdit(set, w, r)} />)}
      {!done && item.plan.slice(n).map((p, i) => i === 0
        ? <ActiveRow key={`${item.key}-${n}`} num={n + 1} plan={p} ex={ex} plates={s.training.plates} onLog={onLog} />
        : <div class="set-row muted"><span class="set-num">{n + i + 1}</span><span>{fmt(p.weight)} × {p.reps}{p.min ? '+' : ''}</span></div>)}
      {item.stoppedForPain && <p class="bad-text">Stopped for pain. If it was joint or sharp pain, see a physio before training it again.</p>}
      {!done && n > 0 && <button class="link danger-text" onClick={onPain}>Joint or sharp pain: stop this exercise</button>}
    </section>
  );
}

function Stepper({ value, step, onChange, suffix }: { value: number; step: number; onChange: (v: number) => void; suffix: string }) {
  return (
    <div class="stepper">
      <button onClick={() => onChange(Math.max(0, Math.round((value - step) * 100) / 100))}>−</button>
      <span>{fmt(value)}<small>{suffix}</small></span>
      <button onClick={() => onChange(Math.round((value + step) * 100) / 100)}>+</button>
    </div>
  );
}

function PlateHint({ ex, w, plates }: { ex: Exercise; w: number; plates: number[] }) {
  if (ex.loading !== 'plates_per_side' && ex.loading !== 'plates_total') return null;
  const side = ex.loading === 'plates_total' ? w / 2 : w;
  const p = platesPerSide(side, plates);
  return <p class="muted tiny">Per side: {p ? (p.length ? p.join(' + ') : 'none') : 'not exact with your plates'}</p>;
}

function ActiveRow({ num, plan, ex, plates, onLog }: { num: number; plan: { weight: number; reps: number; min: boolean }; ex: Exercise; plates: number[]; onLog: (w: number, r: number) => void }) {
  const [w, setW] = useState(plan.weight);
  const [r, setR] = useState(plan.reps);
  return (
    <div class="active-set">
      <div class="set-row">
        <span class="set-num">{num}</span>
        <Stepper value={w} step={ex.weight_step} onChange={setW} suffix=" kg" />
        <Stepper value={r} step={1} onChange={setR} suffix={plan.min && r === plan.reps ? '+' : ''} />
        <button class="done-btn" aria-label="Log set" onClick={() => onLog(w, r)}>✓</button>
      </div>
      <PlateHint ex={ex} w={w} plates={plates} />
    </div>
  );
}

function LoggedRow({ set, ex, onSave }: { set: LoggedSet; ex: Exercise; onSave: (w: number, r: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [w, setW] = useState(set.weight);
  const [r, setR] = useState(set.reps);
  if (editing) return (
    <div class="set-row">
      <span class="set-num">{set.set_number}</span>
      <Stepper value={w} step={ex.weight_step} onChange={setW} suffix=" kg" />
      <Stepper value={r} step={1} onChange={setR} suffix="" />
      <button class="done-btn" onClick={() => { onSave(w, r); setEditing(false); }}>✓</button>
    </div>
  );
  const hit = set.recommended_reps === null || set.reps >= set.recommended_reps;
  return (
    <button class="set-row logged" onClick={() => setEditing(true)}>
      <span class="set-num">{set.set_number}</span>
      <span>{fmt(set.weight)} × {set.reps}</span>
      <span class={hit ? 'ok-text' : 'muted'}>{set.newBest ? 'New best' : hit ? '✓' : `target ${set.recommended_reps}`}{set.pain ? ' · pain' : ''}</span>
    </button>
  );
}

function RestBar({ endsAt, onDone, onAdd }: { endsAt: number; onDone: () => void; onAdd: () => void }) {
  const [now, setNow] = useState(Date.now());
  const [beeped, setBeeped] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(t); }, []);
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  useEffect(() => { if (left === 0 && !beeped) { beep(); setBeeped(true); } }, [left, beeped]);
  return (
    <div class={left === 0 ? 'rest-bar over' : 'rest-bar'}>
      <span>{left === 0 ? 'Rest done' : `Rest ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`}</span>
      <span>
        <button class="link" onClick={onAdd}>+30 s</button>
        <button class="link" onClick={onDone}>{left === 0 ? 'Close' : 'Skip'}</button>
      </span>
    </div>
  );
}

function Sheet({ children, onClose }: { children: preact.ComponentChildren; onClose: () => void }) {
  return (
    <div class="sheet-bg" onClick={onClose}>
      <div class="sheet" onClick={(e) => e.stopPropagation()}>
        {children}
        <button class="secondary" onClick={onClose}>Close</button>
      </div>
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
  return (
    <>
      <section class="card">
        <h2>Session saved{s.stopped ? ' (stopped)' : ''}</h2>
        <p class="muted">Best e1RM vs the last {DAY_LABEL[s.dayType] ?? s.dayType} session.</p>
      </section>
      {rows.map(({ ex, i, prev, trend }) => (
        <section class="card">
          <div class="row-between"><strong>{ex.name}</strong><span class="trend">{trend}</span></div>
          <p>{i.logged.map((x) => `${fmt(x.weight)}×${x.reps}`).join('  ')}</p>
          {prev && <p class="muted tiny">Last: {prev.sets.map((x) => `${fmt(x.weight)}×${x.reps}`).join('  ')}</p>}
        </section>
      ))}
      <button class="primary" onClick={onClose}>Done</button>
    </>
  );
}
