// Freeze guard (0.80.0). A small helper beside the app (a worker) gets a sign of life every second. When the screen
// stops answering for 5 seconds it writes down when, where and for how long, which works even while the app hangs.
// The next time the app opens, the speed-ups of 0.79.0 stay off for this version and the freeze is saved to your settings.
import { APP_VERSION } from '../config/app';

export interface Freeze { at: string; version: string; step: string; secs: number; fast: boolean; /** The page ended without a goodbye: iOS stopped it, or it was closed while it hung. */ ended?: boolean }

/** The speed-ups of 0.79.0. Off since 0.80.1: both versions that froze on the iPhone had them on. */
const SPEED_UPS = false;

const OFF = 'gym:speed-off';
const DB = 'gym-guard';
/** Signs of life missed (one a second) before it counts as a freeze. */
export const MISSED = 5;

let off = false;
try { off = localStorage.getItem(OFF) === APP_VERSION; } catch { /* private mode */ }
/** Whether the speed-ups are in use: not after a freeze in this version. */
export const fast = () => SPEED_UPS && !off;
/** Switched off by the guard, while this version has them. */
export const switchedOff = () => SPEED_UPS && off;
/** Switches them off for this version, or on again (Settings). */
export function setFast(on: boolean) {
  off = !on;
  try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, APP_VERSION); } catch { /* private mode */ }
}

/** Counts the helper's own seconds without a sign of life. While the phone has the app asleep the helper sleeps too,
 *  so waking up is no freeze. Written without outside names: its text runs inside the worker. */
export function watcher(missed: number, save: (secs: number, step: string) => void) {
  let quiet = 0, paused = true, step = '';
  return {
    hear(m: { t: string; step?: string }) { quiet = 0; if (m.t === 'pause') paused = true; else { paused = false; if (m.step) step = m.step; } },
    tick() { if (!paused && ++quiet >= missed && quiet <= 120) save(quiet, step); },
  };
}

const workerText = () => `
const watcher = ${watcher.toString()};
let db; const q = indexedDB.open('${DB}', 1);
q.onupgradeneeded = () => q.result.createObjectStore('f');
q.onsuccess = () => { db = q.result; };
let info = {}, at = '';
const w = watcher(${MISSED}, (secs, step) => {
  if (secs === ${MISSED}) at = new Date(Date.now() - secs * 1000).toISOString();
  if (db) db.transaction('f', 'readwrite').objectStore('f').put({ at, step, secs, ...info }, 'last');
});
onmessage = (e) => { if (e.data.info) info = e.data.info; w.hear(e.data); };
setInterval(() => w.tick(), 1000);`;

/** The freeze written down last time, if any; it is taken out. Never holds the app up for more than 300 ms. */
function takeFreeze(): Promise<Freeze | null> {
  const read = new Promise<Freeze | null>((done) => {
    try {
      const q = indexedDB.open(DB, 1);
      q.onupgradeneeded = () => { q.result.createObjectStore('f'); };
      q.onerror = () => done(null);
      q.onsuccess = () => {
        const s = q.result.transaction('f', 'readwrite').objectStore('f'), g = s.get('last');
        g.onsuccess = () => { if (g.result) s.delete('last'); q.result.close(); done(g.result ?? null); };
        g.onerror = () => { q.result.close(); done(null); };
      };
    } catch { done(null); }
  });
  return Promise.race([read, new Promise<null>((r) => { setTimeout(() => r(null), 300); })]);
}

let worker: Worker | null = null;
/** Notes what the app is doing, so a freeze says where it happened. */
export function mark(step: string) { now = step; note(); worker?.postMessage({ t: 'on', step }); }

// A page that iOS stops takes its worker along. So the app also keeps a note on the phone while it is open, and takes it
// away when you leave. A note still there at the next start says the page ended abruptly, and at which step.
const OPEN = 'gym:open';
let now = 'start', watching = false;
const get = (k: string): Record<string, unknown> | null => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const put = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full: only a note */ } };
function note() { if (watching && !document.hidden) put(OPEN, { at: new Date().toISOString(), version: APP_VERSION, step: now, fast: fast() }); }
function leave() { put(OPEN, null); const j = get(JOB); if (j && !j.skip) put(JOB, null); }
function takeEnd(): Freeze | null {
  const o = get(OPEN); put(OPEN, null);
  return o ? { ...(o as unknown as Freeze), secs: 0, ended: true } : null;
}

const JOB = 'gym:job';
const REST_MS = 24 * 3600_000;
/** Whether heavy background work may run: not for a day after it was started and never finished (the page froze or was stopped). */
export function jobAllowed(at = Date.now()): boolean {
  const j = get(JOB);
  if (!j) return true;
  if (!j.skip) { put(JOB, { skip: at }); return false; }
  return at - Number(j.skip) > REST_MS;
}
let running = false;
/** Runs heavy background work, noted on the phone from start to end. */
export async function job(f: () => Promise<void>): Promise<void> {
  if (running || !jobAllowed()) return;
  running = true;
  put(JOB, { on: Date.now() });
  try { await f(); } finally { running = false; put(JOB, null); }
}

/** Starts the guard before the first screen is drawn. Gives back the freeze of last time, if there was one. */
export async function startGuard(): Promise<Freeze | null> {
  const end = takeEnd(), f = (await takeFreeze()) ?? end;
  if (f && !f.ended && f.version === APP_VERSION && f.fast) setFast(false);
  watching = true; note();
  setInterval(note, 2000);
  document.addEventListener('visibilitychange', () => (document.hidden ? leave() : note()));
  addEventListener('pagehide', leave);
  try {
    const url = URL.createObjectURL(new Blob([workerText()], { type: 'text/javascript' }));
    worker = new Worker(url);
    const info = { version: APP_VERSION, fast: fast() };
    const beat = () => worker!.postMessage({ t: document.hidden ? 'pause' : 'on', info });
    worker.postMessage({ t: document.hidden ? 'pause' : 'on', info, step: 'start' });
    setInterval(beat, 1000);
    document.addEventListener('visibilitychange', beat);
    addEventListener('pagehide', () => worker?.postMessage({ t: 'pause' }));
  } catch { worker = null; /* no worker: the app runs without the guard */ }
  return f;
}
