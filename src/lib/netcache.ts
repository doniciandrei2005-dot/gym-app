// Keeps what the database answered for a few minutes, so changing tabs doesn't download the same rows again (0.79.0):
// one tab change asked for 40 to 120 requests, several of them the same, and up to 3 MB.
// A change you make throws away the answers of that table; coming back to the app and pulling down to refresh, all of them.
import { fast } from './guard';

/** How long an answer is used again while the app stays open. */
export const KEEP_MS = 3 * 60_000;
/** Bigger answers are not kept (the full backup). */
const MAX_CHARS = 3_000_000;
/** Always asked: settings are read, merged and written back, and setup screens wait for a change made elsewhere. */
const NEVER = new Set(['user_settings', 'coach_tokens', 'health_tokens', 'coach_snapshots', 'push_subscriptions']);
/** Writing these changes nothing that is shown from kept answers. */
const QUIET = new Set(['user_settings', 'coach_snapshots', 'push_subscriptions', 'rest_alerts', 'ride_alerts']);

interface Answer { text: string; status: number; statusText: string; headers: [string, string][] }
const kept = new Map<string, { at: number; a: Promise<Answer> }>();

/** Forget every kept answer (also those on their way): the next screen asks the database. With a table: only the answers
 *  that hold rows of it, so logging a food doesn't download all training again. Nothing in the database changes one
 *  table when another is written, except the Health functions, and those drop everything. */
export function dropAnswers(table?: string) {
  if (!table) return kept.clear();
  const has = new RegExp(`\\b${table}\\b`);
  for (const k of kept.keys()) if (has.test(k)) kept.delete(k);
}

let refreshed = 0;
/** The same for a refresh that several parts of a screen ask for at the same moment: they then share one download. */
export function refreshAnswers(now = Date.now()) {
  if (now - refreshed < 1000) return;
  refreshed = now;
  dropAnswers();
}

const reply = (a: Answer) => new Response([101, 204, 205, 304].includes(a.status) ? null : a.text, { status: a.status, statusText: a.statusText, headers: a.headers });

/** fetch for the database client. */
export function keepingFetch(real: typeof fetch = (...a) => fetch(...a)): typeof fetch {
  return async (input, init) => {
    if (!fast()) return real(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const table = /\/rest\/v1\/([a-z_0-9]+)(?:\?|$)/.exec(url)?.[1];
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (method !== 'GET') {
      const matters = /\/rest\/v1\//.test(url) && !(table && QUIET.has(table)) && method !== 'HEAD';
      if (!matters) return real(input, init);
      // Before and after: an answer asked for while the change is on its way may hold the old rows.
      const its = table?.startsWith('health_') ? undefined : table;
      dropAnswers(its);
      try { return await real(input, init); } finally { dropAnswers(its); }
    }
    if (!table || NEVER.has(table) || input instanceof Request) return real(input, init);
    const h = new Headers(init?.headers);
    const key = `${decodeURIComponent(url)} ${h.get('accept') ?? ''} ${h.get('range') ?? ''} ${h.get('prefer') ?? ''}`;
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < KEEP_MS) return reply(await hit.a);
    // Without the caller's signal: another screen may be waiting for the same answer.
    const a = real(input, { ...init, signal: undefined }).then(async (r): Promise<Answer> => ({ text: await r.text(), status: r.status, statusText: r.statusText, headers: [...r.headers].filter(([k]) => !/^content-(encoding|length)$/i.test(k)) }));
    const entry = { at: Date.now(), a };
    const forget = () => { if (kept.get(key) === entry) kept.delete(key); };
    kept.set(key, entry);
    try {
      const x = await a;
      if (x.status < 200 || x.status > 299 || x.text.length > MAX_CHARS) forget();
      return reply(x);
    } catch (e) { forget(); throw e; }
  };
}

// Back in the app: Health, the coach or another device may have added rows. Set up here, before any screen listens,
// so the screens' own reload on coming back finds nothing kept.
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshAnswers(); });
