import { useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { APP_VERSION } from '../config/app';
import { setFast, switchedOff } from '../lib/guard';
import { exportCsv, exportJson } from '../lib/export';
import { importFile } from '../lib/import';
import { HealthLink, BackupLink } from './HealthLink';
import { loadSettings } from '../lib/settings';
import type { Settings as S } from '../config/defaults';
import { RulesSettings } from './SettingsRules';
import { useEffect } from 'preact/hooks';
import { pushState, enableRestPush, disableRestPush, sendTestPush } from '../lib/restpush';
import { saveSettings } from '../lib/settings';
import { CoachCard } from './Coach';
import { Switch } from './ui';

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
      <RestPushCard s={rules} onSaved={reloadRules} />
      <CoachCard s={rules ?? undefined} onSaved={reloadRules} />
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
      {switchedOff() && (
        <section class="card">
          <h2 class="card-title">Speed-ups are off</h2>
          <p class="muted">The app froze in this version, so it went back to the slower, older way of loading. Everything else works the same.</p>
          <button class="ghost" onClick={() => { setFast(true); location.reload(); }}>Turn them on again</button>
        </section>
      )}
      <p class="version">Version {APP_VERSION}</p>
    </>
  );
}


/** Notifications on the lock screen (web push; needs the app on the Home Screen): rest over, morning, evening. */
function RestPushCard({ s, onSaved }: { s: S | null; onSaved: () => void }) {
  const [state, setState] = useState(pushState());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  async function toggle() {
    setBusy(true); setErr('');
    try { if (state === 'on') await disableRestPush(); else await enableRestPush(); }
    catch (e) { setErr((e as Error).message); }
    setState(pushState()); setBusy(false);
  }
  const n = s?.notify;
  const set = (change: Partial<S['notify']>) => {
    if (!n) return;
    saveSettings({ notify: { ...n, ...change } }).then(onSaved).catch((e) => setErr((e as Error).message));
  };
  async function test() {
    setNote(''); setErr('');
    try { await sendTestPush(); setNote('Sent. It should arrive within a few seconds.'); }
    catch (e) { setErr((e as Error).message); }
  }
  return (
    <section class="card">
      <h2 class="card-title">Notifications</h2>
      <p class="muted small">On the lock screen, even with the app closed: rest over, each cardio interval, a morning summary and a bedtime reminder.</p>
      {state === 'install' && <p class="hint">Works in the app added to the Home Screen (Share › Add to Home Screen), not in Safari.</p>}
      {state === 'unsupported' && <p class="hint">This phone can't get web notifications (needs iOS 16.4 or later).</p>}
      {state === 'denied' && <p class="hint">Notifications are blocked: allow them in iPhone Settings › Notifications › Gym.</p>}
      {(state === 'on' || state === 'off') && (
        <button class={state === 'on' ? 'secondary' : 'primary'} disabled={busy} onClick={toggle} style="margin-top:0.5rem">
          {busy ? 'One moment…' : state === 'on' ? 'Turn off for this phone' : 'Turn on'}
        </button>
      )}
      {state === 'on' && n && (
        <div class="notify-list">
          <div class="switch-row"><span>Rest over<small>When a rest timer ends. Always on with notifications.</small></span><span class="ok-text small">On</span></div>
          <Switch label="Morning summary" hint="Score, today's session, expected strength, calories. Waits for last night's data, up to 2 hours." checked={n.morning.on} onChange={(v) => set({ morning: { ...n.morning, on: v } })} />
          {n.morning.on && <label class="notify-row"><span class="muted small">At</span><input type="time" value={n.morning.time} onChange={(e) => set({ morning: { ...n.morning, time: (e.target as HTMLInputElement).value || '09:00' } })} /></label>}
          <Switch label="Bedtime" hint="30 min before tonight's bedtime target, with your sleep debt." checked={n.evening.on} onChange={(v) => set({ evening: { ...n.evening, on: v } })} />
          <Switch label="Steps behind" hint={`If steps are behind your daily pace at this time. Steps only reach the server when Health Auto Export or the Health Shortcut sends them (with the Shortcut, add a second automation a little before this time).`} checked={!!n.steps?.on} onChange={(v) => set({ steps: { time: n.steps?.time ?? '18:00', on: v } })} />
          {n.steps?.on && <label class="notify-row"><span class="muted small">At</span><input type="time" value={n.steps.time} onChange={(e) => set({ steps: { on: true, time: (e.target as HTMLInputElement).value || '18:00' } })} /></label>}
          <Switch label="No weigh-in yet" hint="Added to the morning one, if you weigh in most days." checked={n.weighIn} onChange={(v) => set({ weighIn: v })} />
          <Switch label="Creatine not ticked" hint="Added to the evening one, if you took it this week." checked={n.creatine} onChange={(v) => set({ creatine: v })} />
          <Switch label="Quiet hours" hint="Nothing in this window; a morning one waits until it ends." checked={n.quiet.on} onChange={(v) => set({ quiet: { ...n.quiet, on: v } })} />
          {n.quiet.on && (
            <label class="notify-row"><span class="muted small">From</span>
              <span class="row-gap">
                <input type="time" value={n.quiet.from} onChange={(e) => set({ quiet: { ...n.quiet, from: (e.target as HTMLInputElement).value || '23:30' } })} />
                <span class="muted small">to</span>
                <input type="time" value={n.quiet.to} onChange={(e) => set({ quiet: { ...n.quiet, to: (e.target as HTMLInputElement).value || '07:00' } })} />
              </span>
            </label>
          )}
          <button class="small-btn" onClick={test}>Send a test</button>
          {note && <p class="ok-text small" style="margin:0">{note}</p>}
        </div>
      )}
      {err && <p class="bad-text small" style="margin:0.4rem 0 0">{err}</p>}
    </section>
  );
}
