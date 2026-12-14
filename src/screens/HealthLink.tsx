import { useEffect, useState } from 'preact/hooks';
import { supabase, healthEndpoint, publishableKey } from '../lib/supabase';
import { useSettings } from '../lib/settings';
import { DEFAULTS } from '../config/defaults';

interface Token { id: string; label: string | null; created_at: string; last_used_at: string | null }

/** 32 random bytes as hex: the secret the iPhone Shortcut sends. Only its SHA-256 is stored. */
function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
async function sha256Hex(t: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, '0')).join('');
}
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'never');

function CopyRow({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div class="copy-row">
      <div class="small muted">{label}</div>
      <code>{value}</code>
      <button class="secondary" onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}>{done ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

export function HealthLink() {
  const s = useSettings() ?? DEFAULTS;
  const [tokens, setTokens] = useState<Token[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [err, setErr] = useState('');

  async function load() {
    const { data, error } = await supabase!.from('health_tokens')
      .select('id,label,created_at,last_used_at').is('revoked_at', null).is('deleted_at', null).order('created_at');
    if (error) setErr(error.message); else setTokens(data as Token[]);
  }
  useEffect(() => { load(); }, []);

  async function create() {
    setErr('');
    const t = newToken();
    const { error } = await supabase!.from('health_tokens').insert({ token_hash: await sha256Hex(t), label: 'iPhone' });
    if (error) { setErr(error.message); return; }
    setFresh(t);
    load();
  }
  async function revoke(id: string) {
    const { error } = await supabase!.from('health_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', id);
    if (error) setErr(error.message); else load();
  }

  return (
    <section class="card">
      <h2 class="card-title">Apple Health</h2>
      <p class="muted small">Every morning an iPhone Shortcut sends sleep, HRV, resting heart rate, steps and weight here, using its own key. You can revoke the key any time.</p>
      <div style="height:0.5rem" />
      <button class="primary" onClick={() => {
        location.href = 'shortcuts://run-shortcut?name=' + encodeURIComponent(s.health.shortcutName);
      }}>Sync Health now</button>
      {tokens?.map((t) => (
        <div class="token-row">
          <span>{t.label ?? 'Link'}<span class="muted small" style="display:block">Last sync {day(t.last_used_at)}</span></span>
          <button class="small-btn danger-text" onClick={() => revoke(t.id)}>Revoke</button>
        </div>
      ))}
      {fresh ? (
        <div class="callout">
          <p><strong>Copy these into the Shortcut now.</strong> The key is shown only once.</p>
          <CopyRow label="Address" value={healthEndpoint} />
          <CopyRow label="apikey (public app key)" value={publishableKey} />
          <CopyRow label="Health key (secret)" value={fresh} />
          <button class="primary" onClick={() => setFresh(null)}>Done</button>
        </div>
      ) : (
        <button class="secondary" onClick={create}>{tokens?.length ? 'Link another iPhone' : 'Link iPhone'}</button>
      )}
      {err && <p class="error small">{err}</p>}
    </section>
  );
}
