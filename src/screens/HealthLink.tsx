import { useEffect, useState } from 'preact/hooks';
import { supabase, healthEndpoint, backupEndpoint, publishableKey } from '../lib/supabase';
import { useSettings } from '../lib/settings';
import { runHealthSync } from '../data/body';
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

type Scope = 'health' | 'backup';

/** Keys for iPhone Shortcuts: list, revoke, create (shown once). Only the key's SHA-256 is stored. */
function useKeys(scope: Scope) {
  const [tokens, setTokens] = useState<(Token & { scope?: string })[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [err, setErr] = useState('');
  async function load() {
    const { data, error } = await supabase!.from('health_tokens')
      .select('*').is('revoked_at', null).is('deleted_at', null).order('created_at');
    if (error) setErr(error.message);
    else setTokens((data as (Token & { scope?: string })[]).filter((t) => (t.scope ?? 'health') === scope));
  }
  useEffect(() => { load(); }, []);
  async function create(label: string) {
    setErr('');
    const t = newToken();
    const row: { token_hash: string; label: string; scope?: Scope } = { token_hash: await sha256Hex(t), label };
    if (scope !== 'health') row.scope = scope;
    const { error } = await supabase!.from('health_tokens').insert(row);
    if (error) {
      setErr(/scope/.test(error.message) ? 'Run 0006_backup.sql in the Supabase SQL Editor first, then try again.' : error.message);
      return;
    }
    setFresh(t);
    load();
  }
  async function revoke(id: string) {
    const { error } = await supabase!.from('health_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', id);
    if (error) setErr(error.message); else load();
  }
  return { tokens, fresh, setFresh, err, create, revoke };
}

function KeyList({ k, used }: { k: ReturnType<typeof useKeys>; used: string }) {
  return <>{k.tokens?.map((t) => (
    <div class="token-row">
      <span>{t.label ?? 'Key'}<span class="muted small" style="display:block">{used} {day(t.last_used_at)}</span></span>
      <button class="small-btn danger-text" onClick={() => k.revoke(t.id)}>Revoke</button>
    </div>
  ))}</>;
}

export function HealthLink() {
  const s = useSettings() ?? DEFAULTS;
  const k = useKeys('health');
  return (
    <section class="card">
      <h2 class="card-title">Apple Health</h2>
      <p class="muted small">Every morning an iPhone Shortcut sends sleep, HRV, resting heart rate, steps and weight here, using its own key. You can revoke the key any time.</p>
      <div style="height:0.5rem" />
      <button class="primary" onClick={() => runHealthSync(s.health.shortcutName)}>Update now</button>
      <KeyList k={k} used="Last sync" />
      {k.fresh ? (
        <div class="callout">
          <p><strong>Copy these into the Shortcut now.</strong> The key is shown only once.</p>
          <CopyRow label="Address" value={healthEndpoint} />
          <CopyRow label="apikey (public app key)" value={publishableKey} />
          <CopyRow label="Health key (secret)" value={k.fresh} />
          <button class="primary" onClick={() => k.setFresh(null)}>Done</button>
        </div>
      ) : (
        <button class="secondary" onClick={() => k.create('iPhone')}>{k.tokens?.length ? 'Link another iPhone' : 'Link iPhone'}</button>
      )}
      {k.err && <p class="error small">{k.err}</p>}
    </section>
  );
}

/** Weekly backup: a Shortcut downloads everything as one JSON file into iCloud Drive. */
export function BackupLink() {
  const k = useKeys('backup');
  return (
    <div class="backup-link">
      <strong>Weekly backup to iCloud Drive</strong>
      <p class="muted small">A Shortcut saves a full JSON backup every week, using its own read-only key. The setup guide is in the project files.</p>
      <KeyList k={k} used="Last backup" />
      {k.fresh ? (
        <div class="callout">
          <p><strong>Copy these into the backup Shortcut now.</strong> The key is shown only once.</p>
          <CopyRow label="Address" value={backupEndpoint} />
          <CopyRow label="apikey (public app key)" value={publishableKey} />
          <CopyRow label="Backup key (secret)" value={k.fresh} />
          <button class="primary" onClick={() => k.setFresh(null)}>Done</button>
        </div>
      ) : (
        <button class="secondary" onClick={() => k.create('iPhone backup')}>{k.tokens?.length ? 'New backup key' : 'Set up weekly backup'}</button>
      )}
      {k.err && <p class="error small">{k.err}</p>}
    </div>
  );
}
