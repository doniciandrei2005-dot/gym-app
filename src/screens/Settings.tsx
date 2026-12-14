import { useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { APP_VERSION } from '../config/app';
import { exportCsv, exportJson } from '../lib/export';

export function Settings({ email }: { email: string }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setMsg('');
    try {
      await fn();
      setMsg(`${label} ready.`);
    } catch (e) {
      setMsg(`${label} failed: ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      <section class="card">
        <h2>Backup</h2>
        <p class="muted">Everything you have logged, as one JSON file (complete, re-importable) or one CSV per table.</p>
        <button class="primary" disabled={!!busy} onClick={() => run('JSON export', exportJson)}>
          {busy === 'JSON export' ? 'Exporting…' : 'Export JSON'}
        </button>
        <button class="secondary" disabled={!!busy} onClick={() => run('CSV export', exportCsv)}>
          {busy === 'CSV export' ? 'Exporting…' : 'Export CSV'}
        </button>
        {msg && <p class="muted">{msg}</p>}
      </section>
      <section class="card">
        <h2>Account</h2>
        <p>{email}</p>
        <button class="secondary" onClick={() => supabase!.auth.signOut()}>Sign out</button>
      </section>
      <p class="muted small">Version {APP_VERSION}</p>
    </>
  );
}
