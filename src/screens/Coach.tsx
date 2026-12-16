// Ask a coach (idea 56): a read-only connector address for Claude. The app makes a secret, stores only its SHA-256
// (coach_tokens, migration 0020) and shows the address once. Claude can then read your data and suggest changes;
// it can't change anything.
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';

export function newSecret(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function sha256Hex(s: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
export const coachUrl = (secret: string) => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/coach/${secret}`;

export function CoachCard() {
  const [linked, setLinked] = useState<{ created_at: string; last_used_at: string | null } | null | undefined>(undefined);
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const load = () => {
    supabase?.from('coach_tokens').select('created_at,last_used_at').is('revoked_at', null).order('created_at', { ascending: false }).limit(1)
      .then(({ data, error }) => { if (error) { setLinked(null); return; } setLinked(data?.[0] ?? null); });
  };
  useEffect(load, []);
  async function make() {
    setErr('');
    try {
      const secret = newSecret();
      // One link at a time: a new one turns the old one off.
      await supabase!.from('coach_tokens').update({ revoked_at: new Date().toISOString() }).is('revoked_at', null);
      const { error } = await supabase!.from('coach_tokens').insert({ token_hash: await sha256Hex(secret), label: 'Claude' });
      if (error) throw new Error(error.message.includes('coach_tokens') ? 'Run migration 0020 first.' : error.message);
      setUrl(coachUrl(secret)); load();
    } catch (e) { setErr((e as Error).message); }
  }
  async function off() {
    await supabase!.from('coach_tokens').update({ revoked_at: new Date().toISOString() }).is('revoked_at', null);
    setUrl(''); load();
  }
  return (
    <section class="card">
      <h2 class="card-title">Ask a coach (Claude)</h2>
      <p class="muted small">Lets Claude read your training, recovery, food and body data to answer questions and suggest changes. Read only: it can't change anything here.</p>
      {url ? (
        <>
          <p class="small" style="margin:0.5rem 0 0.3rem">Your connector address (shown once, keep it private):</p>
          <code class="coach-url">{url}</code>
          <div class="row-gap" style="margin-top:0.4rem">
            <button class="small-btn" onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</button>
          </div>
          <p class="hint">In Claude: Settings › Connectors › Add custom connector, name it Gym, paste the address. Then ask, for example, "Look at my last 4 weeks and tell me what to change".</p>
        </>
      ) : linked ? (
        <p class="ok-text small" style="margin:0.4rem 0 0">Linked since {linked.created_at.slice(0, 10)}{linked.last_used_at ? `, last used ${linked.last_used_at.slice(0, 10)}` : ''}.</p>
      ) : null}
      <div class="row-gap" style="margin-top:0.5rem">
        <button class={linked ? 'secondary' : 'primary'} onClick={make}>{linked ? 'Make a new address' : 'Make a connector address'}</button>
        {linked && <button class="ghost danger-text" onClick={off}>Turn off</button>}
      </div>
      {err && <p class="bad-text small" style="margin:0.4rem 0 0">{err}</p>}
    </section>
  );
}
