// Shared helpers of the coach connector: database client, types, small helpers. See index.ts.
import { createClient } from 'npm:@supabase/supabase-js@2';

export const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id, mcp-method, mcp-name',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
/** Protocol versions this server speaks, newest first. 2026-07-28 is stateless (server/discover, no initialize needed). */
export const VERSIONS = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export type Args = Record<string, any>;
export type Scope = 'read' | 'coach';
export interface Ctx { uid: string; scope: Scope; tz: string; settings: Record<string, any>; snap: Snapshot | null; snapAt: string | null }
export interface Snapshot {
  today?: string; appVersion?: string; mornings?: unknown; normal?: unknown; weight?: unknown; lifts?: unknown; nextSession?: unknown;
  muscleRecoveryPct?: unknown; sleepDebtH?: unknown; tips?: unknown; week?: string | null; month?: unknown; balance?: unknown;
  rules?: Record<string, any>; muscles?: Record<string, string>; movements?: Record<string, string>;
  mine?: { name: string; muscle: string | null; movement: string | null; loading: string; rep_min: number; rep_max: number; rest_seconds: number | null; active: boolean }[];
  library?: { key: string; name: string; muscle: string | null; movement: string | null; loading: string; rep_min: number; rep_max: number; day: string | null }[];
  // Round 2 (app 0.69.0)
  series?: { lifts: Record<string, { d: string; v: number }[]>; score: { d: string; v: number | null }[]; weight: { d: string; v: number }[]; food: { d: string; kcal: number; protein: number }[] } | null;
  weekSets?: Record<string, number> | null;
  model?: { coef: Record<string, { b: number; mean: number }>; n: number; sd: number } | null;
  energy?: { kcalPerKg: number; maintenance: number | null; targetKcal: number | null } | null;
  ids?: Record<string, string>;
  goals?: Record<string, number | null> | null;
  // Round 3 (app 0.78.0): what the other screens work out (src/data/coachviews.ts)
  views?: Record<string, unknown> & { madeAt?: string };
}
/**
 * What a tool call brings besides its arguments (protocol 2026-07-28): whether the client can show a form
 * (elicitation), the answers to a form it showed, and the request state echoed back.
 */
export interface Extra { canElicit: boolean; input: Record<string, { action: 'accept' | 'decline' | 'cancel'; content?: Args }> | null; state: string | null }
/** A tool's answer: plain data (sent as JSON text), a full result (screens), or a form to show first. */
export type Out = unknown | { __result: Args } | { __input: Record<string, Args> };
export interface Tool {
  name: string; title?: string; description: string; inputSchema: unknown; write?: boolean;
  /** The in-chat screen it shows (MCP Apps): a ui:// resource. */
  ui?: string;
  run: (c: Ctx, a: Args, x: Extra) => Promise<Out>;
}
/** A result with a screen: text for Claude, structured data for the screen. */
export const screen = (text: string, data: Args): Out => ({ __result: { content: [{ type: 'text', text }], structuredContent: data } });

// ------------------------------------------------------------------ helpers
/** The date in your time zone (from the app), n days back. */
export function localDay(tz: string, back = 0) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - back * 864e5)); }
  catch { return new Date(Date.now() - back * 864e5).toISOString().slice(0, 10); }
}
export const daysArg = (a: Args, def: number, max: number) => Math.max(1, Math.min(max, Number(a.days) || def));
export const isDate = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
export const num = (x: unknown) => (x === null || x === undefined || x === '' ? null : Number(x));

export async function sha256(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
/** Same id as the app and the Health sync use for a morning row (day_id, migration 0004). */
export async function dayId(uid: string, date: string) {
  return (await sha256(`${uid}:${date}`)).slice(0, 32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
}

export async function rows(q: PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as any[];
}
export const soft = <T>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

export const DAYS = ['push', 'pull', 'legs', 'upper', 'lower', 'abs']; // the program has push/pull/legs or upper/lower
export const DAY_ENUM = { type: 'string', enum: DAYS };
export const lower = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** One exercise by name: exact (ignoring case and punctuation), else the only one containing the words. */
export function pick<T extends { name: string }>(list: T[], name: unknown, what = 'exercise'): T {
  if (typeof name !== 'string' || !name.trim()) throw new Error(`Give the ${what} name.`);
  const k = lower(name);
  const exact = list.filter((x) => lower(x.name) === k);
  if (exact.length) return exact[0];
  const part = list.filter((x) => lower(x.name).includes(k));
  if (part.length === 1) return part[0];
  if (part.length > 1) throw new Error(`"${name}" matches ${part.map((x) => x.name).join(', ')}. Use the full name.`);
  throw new Error(`No ${what} called "${name}".`);
}

export async function myExercises(uid: string) {
  return rows(db.from('exercises').select('id,name,muscle,day_type,rep_min,rep_max,rest_seconds,loading,movement,active,note').eq('user_id', uid).is('deleted_at', null));
}
export async function activeProgram(uid: string) {
  const pv = await rows(db.from('program_versions').select('id,name,start_date').eq('user_id', uid).eq('active', true).is('deleted_at', null).order('start_date', { ascending: false }).limit(1));
  if (!pv[0]) return { program: null, slots: [] as any[] };
  const slots = await rows(db.from('template_slots').select('id,day_type,position,exercise_id,sets,backup_for').eq('program_version_id', pv[0].id).eq('user_id', uid).is('deleted_at', null).order('position'));
  return { program: pv[0], slots };
}

export async function log(c: Ctx, tool: string, summary: string, args: Args, target?: { table: string; id: string }) {
  await db.from('coach_log').insert({ user_id: c.uid, tool, summary: summary.slice(0, 300), args, target_table: target?.table ?? null, target_id: target?.id ?? null });
}

export const snapAge = (c: Ctx) => {
  if (!c.snapAt) return 'The app has not saved its numbers yet: ask the user to open the app (Today) once, with this address on.';
  const h = (Date.now() - Date.parse(c.snapAt)) / 36e5;
  return h < 1 ? `Saved by the app ${Math.round(h * 60)} min ago.` : `Saved by the app ${h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' days'} ago${h > 12 ? ' (old: newer logs are in the other tools; ask the user to open the app to refresh)' : ''}.`;
};
