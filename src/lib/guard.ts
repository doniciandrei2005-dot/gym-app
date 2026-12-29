// Freeze guard (0.80.0). A small helper beside the app (a worker) gets a sign of life every second. When the screen
// stops answering for 5 seconds it writes down when, where and for how long, which works even while the app hangs.
// The next time the app opens, the speed-ups of 0.79.0 stay off for this version and the freeze is saved to your settings.
import { APP_VERSION } from '../config/app';

export interface Freeze { at: string; version: string; step: string; secs: number; fast: boolean }

const OFF = 'gym:speed-off';
const DB = 'gym-guard';
/** Signs of life missed (one a second) before it counts as a freeze. */
export const MISSED = 5;

let off = false;
try { off = localStorage.getItem(OFF) === APP_VERSION; } catch { /* private mode */ }
/** Whether the speed-ups are in use: not after a freeze in this version. */
export const fast = () => !off;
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
export function mark(step: string) { worker?.postMessage({ t: 'on', step }); }

/** Starts the guard before the first screen is drawn. Gives back the freeze of last time, if there was one. */
export async function startGuard(): Promise<Freeze | null> {
  const f = await takeFreeze();
  if (f && f.version === APP_VERSION && f.fast) setFast(false);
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
