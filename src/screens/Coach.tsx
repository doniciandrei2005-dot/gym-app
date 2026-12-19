// Ask a coach: a connector address for Claude. The app makes a secret, stores only its SHA-256 (coach_tokens,
// migrations 0020 and 0034) and shows the address once. A read-only address lets Claude look; a coach address also
// lets it suggest changes (you Apply them here), log weigh-ins, food, drinks and the check-in, and keep notes.
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { coachLinked } from '../data/coachsnap';
import { applyProposal, canUndo, deleteNote, dismissProposal, loadCoachLog, loadNotes, loadProposals, onPending, undoCoachLog, type CoachLogRow, type CoachNote } from '../data/coach';
import type { Proposal } from '../data/coachplan';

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

export function CoachCard() {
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
          <strong class="small">{p.summary}</strong>
          {p.reason && <p class="muted small" style="margin:0.2rem 0 0">{p.reason}</p>}
          <div class="row-gap" style="margin-top:0.4rem">
            <button class="small-btn" disabled={busy === p.id} onClick={() => act(p, true)}>Apply</button>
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
