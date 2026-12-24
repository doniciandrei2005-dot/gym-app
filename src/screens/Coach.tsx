// Ask a coach: a connector address for Claude. The app makes a secret, stores only its SHA-256 (coach_tokens,
// migrations 0020 and 0034) and shows the address once. A read-only address lets Claude look; a coach address also
// lets it suggest changes (you Apply them here), log weigh-ins, food, drinks and the check-in, and keep notes.
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { coachLinked } from '../data/coachsnap';
import { applyProposal, canUndo, deleteNote, dismissProposal, loadCoachLog, loadNotes, loadProposals, onPending, undoCoachLog, type CoachLogRow, type CoachNote,
  applyApproved, endDueTempPlans, ensureCoachThumbs, loadInjuries, loadGoals, loadMessages, loadTempPlans, markRead, savePainCheck, markStepDone, markHealed,
  setGoalStatus, endTempPlan, type TempPlan } from '../data/coach';
import type { Proposal } from '../data/coachplan';
import { comeBack, askLink, goalProgress, nextStep, painTrend, showMessages, type CoachMessage, type Goal, type Injury } from '../data/coachday';
import { MOVEMENTS } from '../data/library';
import { saveSettings, saveSettingsLive } from '../lib/settings';
import { cached as cachedTraining } from '../data/training';
import { localDate } from '../lib/dates';
import type { Settings } from '../config/defaults';
import { Switch } from './ui';

export function newSecret(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function sha256Hex(s: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export const coachUrl = (secret: string) => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/coach/${secret}`;

type Scope = 'read' | 'coach';
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function CoachCard({ s, onSaved }: { s?: Settings; onSaved?: () => void }) {
  const [linked, setLinked] = useState<{ created_at: string; last_used_at: string | null; scope?: Scope } | null | undefined>(undefined);
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const load = () => {
    supabase?.from('coach_tokens').select('created_at,last_used_at,scope').is('revoked_at', null).order('created_at', { ascending: false }).limit(1)
      .then(async ({ data, error }) => {
        if (!error) { setLinked((data?.[0] as typeof linked) ?? null); return; }
        // Before 0034 there is no scope column: every address is read only.
        const r = await supabase!.from('coach_tokens').select('created_at,last_used_at').is('revoked_at', null).order('created_at', { ascending: false }).limit(1);
        setLinked(r.error ? null : r.data?.[0] ? { ...r.data[0], scope: 'read' } : null);
      });
  };
  useEffect(load, []);
  async function make(scope: Scope) {
    setErr(''); setCopied(false);
    try {
      const secret = newSecret();
      // One address at a time: a new one turns the old one off.
      await supabase!.from('coach_tokens').update({ revoked_at: new Date().toISOString() }).is('revoked_at', null);
      const { error } = await supabase!.from('coach_tokens').insert({ token_hash: await sha256Hex(secret), label: 'Claude', scope });
      if (error) throw new Error(error.message.includes('scope') ? 'Run migration 0034 first.' : error.message.includes('coach_tokens') ? 'Run migration 0020 first.' : error.message);
      setUrl(coachUrl(secret)); load(); void coachLinked(true);
    } catch (e) { setErr((e as Error).message); }
  }
  async function off() {
    await supabase!.from('coach_tokens').update({ revoked_at: new Date().toISOString() }).is('revoked_at', null);
    setUrl(''); load(); void coachLinked(true);
  }
  const scopeText = (s?: Scope) => (s === 'coach' ? 'Coach address: can suggest changes, log and keep notes' : 'Read-only address');
  return (
    <>
      <section class="card">
        <h2 class="card-title">Ask a coach (Claude)</h2>
        <p class="muted small">Lets Claude read your training, recovery, food and body data, with the app's own numbers, and coach you.
          A coach address can also suggest changes (you apply them here), log weigh-ins, food and drinks, and keep notes between chats.</p>
        {url ? (
          <>
            <p class="small" style="margin:0.5rem 0 0.3rem">Your connector address (shown once, keep it private):</p>
            <code class="coach-url">{url}</code>
            <div class="row-gap" style="margin-top:0.4rem">
              <button class="small-btn" onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</button>
            </div>
            <p class="hint">In Claude: Settings › Connectors › Add custom connector, name it Gym, paste the address. Then try the Gym prompts in Claude's + menu (Weekly review, Should I train today?), or ask anything.</p>
          </>
        ) : linked ? (
          <p class="ok-text small" style="margin:0.4rem 0 0">{scopeText(linked.scope)}. Linked since {linked.created_at.slice(0, 10)}{linked.last_used_at ? `, last used ${linked.last_used_at.slice(0, 10)}` : ''}.</p>
        ) : null}
        {linked ? (
          <div class="row-gap" style="margin-top:0.6rem; flex-wrap:wrap; align-items:center">
            <button class="small-btn" onClick={() => make('coach')}>New coach address</button>
            <button class="small-btn" onClick={() => make('read')}>New read-only address</button>
            <button class="link danger-text" onClick={off}>Turn off</button>
          </div>
        ) : (
          <>
            <button class="primary" style="margin-top:0.5rem" onClick={() => make('coach')}>Make a coach address</button>
            <button class="link" style="margin-top:0.4rem" onClick={() => make('read')}>Make a read-only address instead</button>
          </>
        )}
        {err && <p class="bad-text small" style="margin:0.4rem 0 0">{err}</p>}
        {linked && s && (
          <div style="margin-top:0.6rem">
            <Switch label="Ask the coach buttons" hint="Small links on Today that open a Claude chat with the question typed in."
              checked={s.coach?.askButtons ?? true} onChange={(v) => saveSettings({ coach: { photos: s.coach?.photos ?? false, askButtons: v } }).then(() => onSaved?.()).catch(() => {})} />
            <Switch label="Let the coach see my progress photos" hint="Off by default. When on, the app keeps small copies (512 px) of your last two photo days for the coach to look at, only when you ask it to."
              checked={s.coach?.photos ?? false} onChange={(v) => saveSettings({ coach: { askButtons: s.coach?.askButtons ?? true, photos: v } }).then(() => onSaved?.()).catch(() => {})} />
          </div>
        )}
      </section>
      {linked && <CoachSuggestions always />}
      {linked && <CoachNotes />}
      {linked && <CoachLog />}
    </>
  );
}

/** Suggestions waiting for Apply or Dismiss. On Today it shows only when there are some. */
export function CoachSuggestions({ always = false }: { always?: boolean }) {
  const [list, setList] = useState<Proposal[] | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<Record<string, string>>({});
  const reload = () => loadProposals().then(setList);
  useEffect(() => { void reload(); return onPending(() => { void loadProposals().then(setList); }); }, []);
  if (!list || (!list.length && !always)) return null;
  async function act(p: Proposal, apply: boolean) {
    setBusy(p.id);
    try {
      if (apply) await applyProposal(p); else await dismissProposal(p);
      setMsg((m) => ({ ...m, [p.id]: '' }));
    } catch (e) { setMsg((m) => ({ ...m, [p.id]: (e as Error).message })); }
    setBusy(''); void reload();
  }
  return (
    <section class="card coach-sugg">
      <h2 class="card-title">Coach suggestions</h2>
      {!list.length && <p class="muted small">Nothing waiting. When Claude suggests a change, it shows here and on Today.</p>}
      {list.map((p) => (
        <div class="coach-item" key={p.id}>
          <strong class="small">{p.summary}{p.kind === 'temp_plan' && p.payload?.ends_on ? <span class="muted"> (until {p.payload.ends_on})</span> : null}</strong>
          {p.reason && <p class="muted small" style="margin:0.2rem 0 0">{p.reason}</p>}
          <div class="row-gap" style="margin-top:0.4rem">
            <button class="small-btn" disabled={busy === p.id} onClick={() => act(p, true)}>{p.kind === 'session_plan' ? 'Use today' : 'Apply'}</button>
            <button class="link" disabled={busy === p.id} onClick={() => act(p, false)}>Dismiss</button>
            <span class="muted small">{when(p.created_at)}</span>
          </div>
          {msg[p.id] && <p class="bad-text small" style="margin:0.3rem 0 0">{msg[p.id]}</p>}
        </div>
      ))}
    </section>
  );
}

function CoachNotes() {
  const [notes, setNotes] = useState<CoachNote[] | null>(null);
  useEffect(() => { void loadNotes().then(setNotes); }, []);
  if (!notes) return null;
  return (
    <section class="card">
      <h2 class="card-title">Coach notes</h2>
      <p class="muted small">What Claude remembers between chats. Delete anything that is wrong or old.</p>
      {!notes.length && <p class="muted small">No notes yet.</p>}
      {notes.map((n) => (
        <div class="list-row" key={n.id}>
          <span class="small">{n.topic ? <span class="muted">{n.topic}: </span> : null}{n.text} <span class="muted">({n.created_at.slice(0, 10)})</span></span>
          <button class="ghost danger-text" aria-label="Delete note" onClick={() => deleteNote(n.id).then(() => setNotes(notes.filter((x) => x.id !== n.id))).catch(() => {})}>×</button>
        </div>
      ))}
    </section>
  );
}

function CoachLog() {
  const [rows, setRows] = useState<CoachLogRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const reload = () => loadCoachLog().then(setRows);
  useEffect(() => { void reload(); }, []);
  if (!rows) return null;
  const shown = open ? rows : rows.slice(0, 5);
  return (
    <section class="card">
      <h2 class="card-title">What the coach did</h2>
      {!rows.length && <p class="muted small">Nothing yet.</p>}
      {shown.map((r) => (
        <div class="list-row" key={r.id}>
          <span class="small"><span class="muted">{when(r.at)} · </span>{r.summary}{r.undone_at ? <span class="muted"> (undone)</span> : null}</span>
          {canUndo(r) && <button class="small-btn" onClick={() => undoCoachLog(r).then(reload).catch(() => {})}>Undo</button>}
        </div>
      ))}
      {rows.length > 5 && <button class="link" onClick={() => setOpen(!open)}>{open ? 'Show less' : `Show all ${rows.length}`}</button>}
    </section>
  );
}

// ------------------------------------------------------------------ Today: the coach's card (round 2)
const daysSince = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);
const fmtGoal = (g: Goal, v: number | null) => v === null ? 'not known yet' : g.kind === 'habit' ? `${v}/${g.target_value} this week` : `${v}${g.kind === 'lift' || g.kind === 'weight' ? ' kg' : ' cm'}`;

/**
 * On Today while a coach address is on: notes from the coach, injuries (pain check and the next step back), goals with
 * a date, temporary plans, and the suggestions you approved in the Claude chat (applied here, since only the app can
 * check them against your program). current(goal) gives a goal's value now.
 */
export function CoachToday({ s, current, onChange }: { s: Settings; current: (g: Goal) => number | null; onChange?: () => void }) {
  const today = localDate();
  const [on, setOn] = useState(false);
  const [msgs, setMsgs] = useState<CoachMessage[]>([]);
  const [inj, setInj] = useState<Injury[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [temps, setTemps] = useState<TempPlan[]>([]);
  const [done, setDone] = useState<{ applied: string[]; failed: string[]; ended: string[] } | null>(null);
  const [err, setErr] = useState('');
  const reload = () => Promise.all([loadMessages(), loadInjuries(), loadGoals(), loadTempPlans()])
    .then(([m, i, g, t]) => { setMsgs(m); setInj(i); setGoals(g); setTemps(t); });
  useEffect(() => {
    let live = true;
    void coachLinked().then(async (yes) => {
      if (!live) return;
      // Injuries show without a coach address too (idea 148).
      if (!yes) { setInj(await loadInjuries()); return; }
      setOn(true);
      const [a, ended] = await Promise.all([applyApproved().catch(() => ({ applied: [], failed: [] })), endDueTempPlans(today).catch(() => [])]);
      if (live && (a.applied.length || a.failed.length || ended.length)) { setDone({ ...a, ended }); onChange?.(); }
      if (s.coach?.photos) void ensureCoachThumbs().catch(() => {});
      if (live) await reload();
    });
    return () => { live = false; };
  }, []);
  if (!on && !inj.length) return null;
  /** Healed: its lifts come back at 60%, then 80%, then as usual. */
  const heal = async (i: Injury) => {
    const t = cachedTraining();
    if (t) {
      const program = [...new Set(t.slots.map((x) => x.exercise_id))].flatMap((id) => t.exercises.find((e) => e.id === id) ?? []);
      await saveSettingsLive({ training: { sore: comeBack(i, inj, program, s.training.sore ?? [], today) } });
    }
    await markHealed(i);
  };
  const shown = showMessages(msgs, today);
  const act = (f: () => Promise<unknown>) => { setErr(''); f().then(reload).then(() => onChange?.()).catch((e) => setErr((e as Error).message)); };
  const ask = on && (s.coach?.askButtons ?? true);
  if (!shown.length && !inj.length && !goals.length && !temps.length && !done && !ask) return null;
  return (
    <section class="card coach-today">
      <h2 class="card-title">{on ? 'Coach' : 'Injury'}</h2>
      {done && (
        <p class="small" style="margin:0 0 0.4rem">
          {done.applied.length > 0 && <>Applied from the chat: {done.applied.join('; ')}. </>}
          {done.failed.length > 0 && <span class="bad-text">No longer fitted: {done.failed.join('; ')}. </span>}
          {done.ended.length > 0 && <>Back to your usual program after {done.ended.join(', ')}.</>}
        </p>
      )}
      {shown.map((m) => (
        <div class="coach-item" key={m.id}>
          <p class="small" style="margin:0">{m.text}</p>
          <div class="coach-acts"><button class="link inline" onClick={() => act(() => markRead(m))}>Got it</button><span class="muted small">{when(m.created_at)}</span></div>
        </div>
      ))}
      {inj.map((i) => {
        const step = nextStep(i); const pain = painTrend(i, today);
        return (
          <div class="coach-item" key={i.id}>
            <strong class="small">Injury: {i.area}{i.side && i.side !== 'both' ? ` (${i.side})` : ''}, day {daysSince(i.started_on, today) + 1}</strong>
            {(i.avoid_movements.length > 0 || i.avoid_exercises.length > 0) && (
              <p class="muted small" style="margin:0.2rem 0 0">Left out of your plan: {[...i.avoid_movements.map((m) => MOVEMENTS[m] ?? m), ...(i.avoid_exercises.length ? [`${i.avoid_exercises.length} exercise${i.avoid_exercises.length > 1 ? 's' : ''}`] : [])].join(', ')}.</p>
            )}
            {step && (
              <p class="small" style="margin:0.3rem 0 0">Next step {step.step}: {step.text} <button class="link inline" onClick={() => act(() => markStepDone(i, step.step))}>Done</button></p>
            )}
            {i.see_doctor_by && today >= i.see_doctor_by && <p class="bad-text small" style="margin:0.3rem 0 0">Still there: time to see a physio or doctor.</p>}
            <div style="margin-top:0.35rem">
              <span class="muted small">{pain.checkedToday ? `Pain today ${pain.last}/10` : 'Pain today (0 none, 10 worst)'}{pain.change7 !== null ? `, ${pain.change7 > 0 ? '+' : ''}${pain.change7} in a week` : ''}</span>
              {!pain.checkedToday && (
                <div class="pain-row" role="group" aria-label="Pain today">
                  {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => <button class="pain-btn" onClick={() => act(() => savePainCheck(i, n))}>{n}</button>)}
                </div>
              )}
            </div>
            <div class="coach-acts"><button class="link inline" onClick={() => act(() => heal(i))}>It's healed</button></div>
          </div>
        );
      })}
      {goals.map((g) => {
        const pr = goalProgress(g, current(g), today);
        return (
          <div class="coach-item" key={g.id}>
            <strong class="small">{g.title}</strong>
            <div class="goal-bar" aria-label={`${Math.round((pr.pct ?? 0) * 100)}% done`}>
              <span style={{ width: `${Math.round((pr.pct ?? 0) * 100)}%` }} />
              {g.kind !== 'habit' && <i style={{ left: `${Math.round(pr.expectedPct * 100)}%` }} title="Where you'd be on a straight line" />}
            </div>
            <p class="muted small" style="margin:0.2rem 0 0">
              Now {fmtGoal(g, pr.current)}{g.kind !== 'habit' ? `, goal ${g.target_value}${g.kind === 'waist' ? ' cm' : ' kg'}` : ''} by {g.by_date} ({pr.daysLeft} days left)
              {pr.onTrack === true ? ', on track.' : pr.onTrack === false ? ', behind.' : '.'}
            </p>
            <div class="coach-acts">
              <button class="link inline" onClick={() => act(() => setGoalStatus(g, 'done'))}>Reached</button>
              <button class="link inline" onClick={() => act(() => setGoalStatus(g, 'dropped'))}>Drop</button>
            </div>
          </div>
        );
      })}
      {temps.map((tp) => (
        <div class="coach-item" key={tp.id}>
          <strong class="small">{tp.name}</strong>
          <p class="muted small" style="margin:0.2rem 0 0">Temporary plan until {tp.ends_on}; your usual program comes back after it by itself.</p>
          <div class="coach-acts"><button class="link inline" onClick={() => act(() => endTempPlan(tp))}>End it now</button></div>
        </div>
      ))}
      {err && <p class="bad-text small">{err}</p>}
      {ask && (
        <div class="ask-row">
          <span class="muted small">Ask the coach:</span>
          <a class="link" href={askLink('Should I train today, and how?')} target="_blank" rel="noopener">Train today?</a>
          <a class="link" href={askLink('Do my weekly review.')} target="_blank" rel="noopener">Weekly review</a>
          <a class="link" href={askLink('Show my food plate: how do I close today\'s calorie and protein gap with foods I usually eat?')} target="_blank" rel="noopener">Close today's food gap</a>
        </div>
      )}
    </section>
  );
}

/** A debrief the coach wrote about a session, shown on that session. */
export function SessionDebrief({ sessionId }: { sessionId: string }) {
  const [m, setM] = useState<CoachMessage | null>(null);
  useEffect(() => { void loadMessages().then((all) => setM(all.find((x) => x.kind === 'debrief' && x.session_id === sessionId) ?? null)); }, [sessionId]);
  if (!m) return null;
  return (
    <div class="coach-debrief">
      <strong class="small">Coach's debrief</strong>
      <p class="small" style="margin:0.2rem 0 0; white-space:pre-line">{m.text}</p>
    </div>
  );
}
