import { useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { APP_VERSION } from '../config/app';
import { exportCsv, exportJson } from '../lib/export';
import { importFile } from '../lib/import';
import { HealthLink, BackupLink } from './HealthLink';
import { loadSettings } from '../lib/settings';
import type { Settings as S } from '../config/defaults';
import { RulesSettings } from './SettingsRules';
import { useEffect } from 'preact/hooks';
import { pushState, enableRestPush, disableRestPush } from '../lib/restpush';

export function Settings({ email }: { email: string }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [rules, setRules] = useState<S | null>(null);
  const reloadRules = () => { loadSettings().then(setRules).catch(() => {}); };
  useEffect(reloadRules, []);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setMsg('');
    try {
      await fn();
      if (label !== 'Import') setMsg(`${label} ready.`);
    } catch (e) {
      setMsg(`${label} failed: ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      {rules && <RulesSettings s={rules} onSaved={reloadRules} />}
      <RestPushCard />
      <HealthLink />
      <section class="card">
        <h2 class="card-title">Backup</h2>
        <p class="muted small">Download everything you have logged. JSON is complete and can be loaded back; CSV gives one sheet per table.</p>
        <div class="row-gap" style="margin-top:0.5rem">
          <button class="secondary" disabled={!!busy} onClick={() => run('JSON export', exportJson)}>
            {busy === 'JSON export' ? 'Exporting…' : 'Export JSON'}
          </button>
          <button class="secondary" disabled={!!busy} onClick={() => run('CSV export', exportCsv)}>
            {busy === 'CSV export' ? 'Exporting…' : 'Export CSV'}
          </button>
        </div>
        <BackupLink />
      </section>
      <section class="card">
        <h2 class="card-title">Import</h2>
        <p class="muted small">Load an import or backup file. Rows you already have are skipped, so loading the same file twice is safe.</p>
        <label class="file-btn">
          {busy === 'Import' ? 'Importing…' : 'Choose a file'}
          <input type="file" accept=".json,application/json" disabled={!!busy} onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            (e.target as HTMLInputElement).value = '';
            if (f) run('Import', async () => {
              const res = await importFile(f, setMsg);
              setMsg('Imported: ' + res.map((r) => `${r.table} ${r.rows}`).join(', '));
            });
          }} />
        </label>
      </section>
      {msg && <div class="banner ok">{msg}</div>}
      <section class="card">
        <h2 class="card-title">Account</h2>
        <p class="muted">Signed in as {email}</p>
        <button class="ghost danger-text" onClick={() => supabase!.auth.signOut()}>Sign out</button>
      </section>
      <p class="version">Version {APP_VERSION}</p>
    </>
  );
}


/** Switch for the rest-over notification on the lock screen (web push; needs the app on the Home Screen). */
function RestPushCard() {
  const [state, setState] = useState(pushState());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function toggle() {
    setBusy(true); setErr('');
    try { if (state === 'on') await disableRestPush(); else await enableRestPush(); }
    catch (e) { setErr((e as Error).message); }
    setState(pushState()); setBusy(false);
  }
  return (
    <section class="card">
      <h2 class="card-title">Rest alert on the lock screen</h2>
      <p class="muted small">A notification when rest is over, even with the phone locked or in another app.</p>
      {state === 'install' && <p class="hint">Works in the app added to the Home Screen (Share › Add to Home Screen), not in Safari.</p>}
      {state === 'unsupported' && <p class="hint">This phone can't get web notifications (needs iOS 16.4 or later).</p>}
      {state === 'denied' && <p class="hint">Notifications are blocked: allow them in iPhone Settings › Notifications › Gym.</p>}
      {(state === 'on' || state === 'off') && (
        <button class={state === 'on' ? 'secondary' : 'primary'} disabled={busy} onClick={toggle} style="margin-top:0.5rem">
          {busy ? 'One moment…' : state === 'on' ? 'Turn off' : 'Turn on'}
        </button>
      )}
      {state === 'on' && <p class="ok-text small" style="margin:0.4rem 0 0">On for this phone.</p>}
      {err && <p class="bad-text small" style="margin:0.4rem 0 0">{err}</p>}
    </section>
  );
}
