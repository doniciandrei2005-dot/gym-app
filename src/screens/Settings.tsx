import { useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { APP_VERSION } from '../config/app';
import { exportCsv, exportJson } from '../lib/export';
import { importFile } from '../lib/import';
import { HealthLink } from './HealthLink';

export function Settings({ email }: { email: string }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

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
      <section class="card">
        <h2>Backup</h2>
        <p class="muted">Everything you have logged, as one JSON file (complete, re-importable) or one CSV per table.</p>
        <button class="primary" disabled={!!busy} onClick={() => run('JSON export', exportJson)}>
          {busy === 'JSON export' ? 'Exporting…' : 'Export JSON'}
        </button>
        <button class="secondary" disabled={!!busy} onClick={() => run('CSV export', exportCsv)}>
          {busy === 'CSV export' ? 'Exporting…' : 'Export CSV'}
        </button>
      </section>
      <section class="card">
        <h2>Import</h2>
        <p class="muted">Load an import or backup file. Rows that already exist are skipped, so loading the same file twice is safe.</p>
        <label class="file-btn">
          {busy === 'Import' ? 'Importing…' : 'Choose file'}
          <input type="file" accept=".json,application/json" disabled={!!busy} onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            (e.target as HTMLInputElement).value = '';
            if (f) run('Import', async () => {
              const res = await importFile(f, setMsg);
              setMsg(res.map((r) => `${r.table} ${r.rows}`).join(', '));
            });
          }} />
        </label>
      </section>
      <HealthLink />
      <section class="card">
        <h2>Account</h2>
        <p>{email}</p>
        <button class="secondary" onClick={() => supabase!.auth.signOut()}>Sign out</button>
      </section>
      {msg && <p class="card muted">{msg}</p>}
      <p class="muted small">Version {APP_VERSION}</p>
    </>
  );
}
