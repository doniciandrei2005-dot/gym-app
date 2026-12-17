import { useEffect, useState } from 'preact/hooks';
import { supabase, healthEndpoint, haeEndpoint, backupEndpoint, publishableKey } from '../lib/supabase';
import { useSettings, saveSettings } from '../lib/settings';
import { runHealthSync, haeSetupLink } from '../data/body';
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
  const [picked, setPicked] = useState<'shortcut' | 'autoexport' | null>(null);
  const via = picked ?? s.health.via ?? 'shortcut';
  const [saveErr, setSaveErr] = useState('');
  const choose = (v: 'shortcut' | 'autoexport') => {
    setPicked(v);
    saveSettings({ health: { via: v } }).then(() => setSaveErr('')).catch((e) => setSaveErr(e.message));
  };
  return (
    <section class="card">
      <h2 class="card-title">Apple Health</h2>
      <p class="muted small">
        {via === 'autoexport'
          ? 'The Health Auto Export app sends sleep, HRV, resting heart rate, heart rate, steps, VO2max, weight and Watch workouts here by itself, every time your phone is unlocked and at most every 15 minutes. The app shows the newest data when you open it or pull down.'
          : 'Every morning an iPhone Shortcut sends sleep, HRV, resting heart rate, steps and weight here, using its own key.'}
        {' '}You can revoke a key any time.
      </p>
      <div class="segmented" role="tablist" aria-label="What sends Health data">
        <button role="tab" class={via === 'autoexport' ? 'seg on' : 'seg'} aria-selected={via === 'autoexport'} onClick={() => choose('autoexport')}>Health Auto Export</button>
        <button role="tab" class={via === 'shortcut' ? 'seg on' : 'seg'} aria-selected={via === 'shortcut'} onClick={() => choose('shortcut')}>Shortcut</button>
      </div>
      <div style="height:0.5rem" />
      <button class="primary" onClick={() => runHealthSync({ ...s.health, via })}>{via === 'autoexport' ? 'Open Health Auto Export' : 'Update now'}</button>
      <KeyList k={k} used="Last sync" />
      {k.fresh ? (
        via === 'autoexport' ? (
          <div class="callout">
            <p><strong>Set up the automation now.</strong> The key is shown only once.</p>
            <p class="muted small">Separate automations keep each upload small. Tap each, and in each one pick its metrics, keep Date Range Default, and save.</p>
            <a class="primary" href={haeSetupLink(haeEndpoint, publishableKey, k.fresh, 'summary')}>1. Heart, steps and weight</a>
            <p class="muted small">Pick Heart Rate Variability, Resting Heart Rate, Heart Rate, Step Count, VO2 Max and Weight &amp; Body Mass. Summarize Data on, Time Grouping Minutes.</p>
            <a class="primary" href={haeSetupLink(haeEndpoint, publishableKey, k.fresh, 'sleep')}>2. Sleep</a>
            <p class="muted small">Pick only Sleep Analysis. Summarize Data off.</p>
            <a class="primary" href={haeSetupLink(haeEndpoint, publishableKey, k.fresh, 'extras')}>3. Extras (once a day)</a>
            <p class="muted small">Pick Active Energy, Resting Energy, Exercise Minutes, Stand Hours, Stand Minutes, Flights Climbed, Walking + Running Distance, Respiratory Rate, Blood Oxygen, Sleeping Wrist Temperature, Walking Heart Rate Average, Cardio Recovery, Breathing Disturbances, Time in Daylight, Body Fat Percentage and Lean Body Mass. Summarize Data on, Time Grouping Day.</p>
            <a class="primary" href={haeSetupLink(haeEndpoint, publishableKey, k.fresh, 'workouts')}>4. Workouts</a>
            <p class="muted small">Data type Workouts, Export Version 2, Include Workout Metrics off, Include Route Data off. Start a Watch workout when you lift or do cardio: its heart rate gives the session strain, and cardio workouts show up in Cardio by themselves.</p>
            <p class="muted small">If a button does nothing, make the REST API automations by hand (JSON) with these:</p>
            <CopyRow label="URL" value={haeEndpoint} />
            <CopyRow label="Header apikey" value={publishableKey} />
            <CopyRow label="Header x-health-token" value={k.fresh} />
            <button class="secondary" onClick={() => k.setFresh(null)}>Done</button>
          </div>
        ) : (
          <div class="callout">
            <p><strong>Copy these into the Shortcut now.</strong> The key is shown only once.</p>
            <CopyRow label="Address" value={healthEndpoint} />
            <CopyRow label="apikey (public app key)" value={publishableKey} />
            <CopyRow label="Health key (secret)" value={k.fresh} />
            <button class="primary" onClick={() => k.setFresh(null)}>Done</button>
          </div>
        )
      ) : (
        <button class="secondary" onClick={() => k.create(via === 'autoexport' ? 'Health Auto Export' : 'iPhone')}>
          {via === 'autoexport' ? 'Link Health Auto Export' : k.tokens?.length ? 'Link another iPhone' : 'Link iPhone'}
        </button>
      )}
      {(k.err || saveErr) && <p class="error small">{k.err || saveErr}</p>}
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
