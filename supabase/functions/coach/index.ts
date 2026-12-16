// coach: a read-only MCP connector so Claude can look at your gym data and coach you (suggest only: it can't change
// anything). Address: https://<project>.supabase.co/functions/v1/coach/<secret>, made in the app (Settings > Ask a
// coach). Only the secret's SHA-256 is stored (coach_tokens, migration 0020); turning it off in the app stops it.
// Deploy: Supabase Dashboard > Edge Functions > Deploy a new function > Via editor, name "coach", paste this file,
// then switch off "Verify JWT" for it (the secret in the address protects it instead). See docs/COACH.md.
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const days = (a: Record<string, unknown>, def: number, max: number) => Math.max(1, Math.min(max, Number(a.days) || def));

async function sha256(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

type Args = Record<string, unknown>;
interface Tool { name: string; description: string; inputSchema: unknown; run: (uid: string, a: Args) => Promise<unknown> }
const daysArg = (def: number, max: number) => ({ type: 'object', properties: { days: { type: 'number', description: `How many days back (default ${def}, at most ${max}).` } } });

async function rows(q: PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

const TOOLS: Tool[] = [
  {
    name: 'get_overview',
    description: 'Start here. Goals and rules from the app (sleep goal, rotation, goal weight), the current calorie and macro target, the last 7 mornings, the last 5 sessions and the last 14 weigh-ins.',
    inputSchema: { type: 'object', properties: {} },
    run: async (uid) => {
      const [st] = await rows(db.from('user_settings').select('settings').eq('user_id', uid).is('deleted_at', null).limit(1));
      const s = ((st as { settings?: Record<string, any> })?.settings ?? {}) as Record<string, any>;
      return {
        today: day(0),
        goals: { sleepTargetH: s.recovery?.sleepTargetH, rotation: s.training?.rotation, goalWeightKg: s.body?.goalWeightKg, goalBy: s.body?.goalBy, deloadUntil: s.training?.deloadUntil },
        nextSessionAsOfLastAppOpen: s.pushBrief?.next ?? null,
        target: (await rows(db.from('nutrition_targets').select('start_date,kcal,kcal_low,kcal_high,protein,protein_floor,net_carbs,fat,maintenance,reason').eq('user_id', uid).is('deleted_at', null).order('start_date', { ascending: false }).limit(1)))[0] ?? null,
        mornings: await rows(db.from('recovery_days').select('date,sleep_h,hrv_ms,resting_hr,alcohol,illness,soreness,tags').eq('user_id', uid).is('deleted_at', null).gte('date', day(7)).order('date')),
        sessions: await rows(db.from('sessions').select('date,day_type,exclude_reason,readiness').eq('user_id', uid).is('deleted_at', null).order('date', { ascending: false }).limit(5)),
        weighIns: await rows(db.from('weigh_ins').select('date,weight_kg').eq('user_id', uid).is('deleted_at', null).gte('date', day(14)).order('date')),
      };
    },
  },
  {
    name: 'get_training',
    description: 'Lifting sessions with every working set (exercise, weight in kg as loaded, reps). Optional exercise name filter.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'How many days back (default 28, at most 180).' }, exercise: { type: 'string', description: 'Part of an exercise name.' } } },
    run: async (uid, a) => {
      const ex = await rows(db.from('exercises').select('id,name,muscle,loading,rep_min,rep_max,active,note').eq('user_id', uid).is('deleted_at', null));
      const byId = new Map((ex as { id: string; name: string }[]).map((e) => [e.id, e]));
      const sess = await rows(db.from('sessions').select('id,date,day_type,exclude_reason').eq('user_id', uid).is('deleted_at', null).gte('date', day(days(a, 28, 180))).order('date'));
      const ids = (sess as { id: string }[]).map((x) => x.id);
      const sets = ids.length ? await rows(db.from('sets').select('session_id,exercise_id,set_number,weight,reps,pain').eq('user_id', uid).eq('kind', 'working').is('deleted_at', null).in('session_id', ids).order('set_number')) : [];
      const f = typeof a.exercise === 'string' ? a.exercise.toLowerCase() : '';
      return (sess as { id: string; date: string; day_type: string; exclude_reason: string | null }[]).map((x) => {
        const mine = (sets as { session_id: string; exercise_id: string; weight: number; reps: number; pain: boolean }[]).filter((z) => z.session_id === x.id);
        const by: Record<string, string[]> = {};
        for (const z of mine) {
          const name = byId.get(z.exercise_id)?.name ?? 'unknown';
          if (f && !name.toLowerCase().includes(f)) continue;
          (by[name] ??= []).push(`${Number(z.weight)}×${z.reps}${z.pain ? ' (pain)' : ''}`);
        }
        return { date: x.date, day: x.day_type, adjusted: x.exclude_reason, exercises: by };
      }).filter((x) => Object.keys(x.exercises).length);
    },
  },
  {
    name: 'get_program',
    description: 'The active program: each day type with its exercises in order, sets, rep range and muscle.',
    inputSchema: { type: 'object', properties: {} },
    run: async (uid) => {
      const pv = await rows(db.from('program_versions').select('id,name,start_date').eq('user_id', uid).eq('active', true).is('deleted_at', null).order('start_date', { ascending: false }).limit(1));
      const v = pv[0] as { id: string } | undefined;
      if (!v) return { program: null };
      const ex = await rows(db.from('exercises').select('id,name,muscle,rep_min,rep_max,rest_seconds').eq('user_id', uid));
      const byId = new Map((ex as { id: string }[]).map((e) => [e.id, e]));
      const slots = await rows(db.from('template_slots').select('day_type,position,exercise_id,sets,backup_for').eq('program_version_id', v.id).is('deleted_at', null).order('position'));
      return { program: pv[0], slots: (slots as { exercise_id: string; backup_for: string | null }[]).filter((x) => !x.backup_for).map((x) => ({ ...x, exercise: byId.get(x.exercise_id) })) };
    },
  },
  {
    name: 'get_recovery',
    description: 'Mornings: sleep hours, HRV (ms), resting heart rate, alcohol, illness, soreness and day tags; plus daily steps.',
    inputSchema: daysArg(28, 180),
    run: async (uid, a) => ({
      mornings: await rows(db.from('recovery_days').select('date,sleep_h,sleep_start,sleep_end,hrv_ms,resting_hr,alcohol,illness,away,soreness,tags').eq('user_id', uid).is('deleted_at', null).gte('date', day(days(a, 28, 180))).order('date')),
      steps: await rows(db.from('steps').select('date,steps').eq('user_id', uid).is('deleted_at', null).gte('date', day(days(a, 28, 180))).order('date')),
    }),
  },
  {
    name: 'get_nutrition',
    description: 'Daily calories and macros (logged or estimated), creatine, water and caffeine, and the targets over the period. With detail=true, every food entry too.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'How many days back (default 14, at most 90).' }, detail: { type: 'boolean' } } },
    run: async (uid, a) => {
      const since = day(days(a, 14, 90));
      const entries = await rows(db.from('food_entries').select('date,meal,eaten_at,name,grams,kcal,protein,net_carbs,fat,fibre').eq('user_id', uid).is('deleted_at', null).gte('date', since).order('date'));
      const totals: Record<string, { kcal: number; protein: number; carbs: number; fat: number }> = {};
      for (const e of entries as { date: string; kcal: number; protein: number; net_carbs: number; fat: number }[]) {
        const t = (totals[e.date] ??= { kcal: 0, protein: 0, carbs: 0, fat: 0 });
        t.kcal += Number(e.kcal); t.protein += Number(e.protein); t.carbs += Number(e.net_carbs); t.fat += Number(e.fat);
      }
      const r = (x: number) => Math.round(x);
      return {
        days: await rows(db.from('nutrition_days').select('date,status,kcal,protein,carbs,fat,creatine').eq('user_id', uid).is('deleted_at', null).gte('date', since).order('date')),
        fromEntries: Object.entries(totals).map(([date, t]) => ({ date, kcal: r(t.kcal), protein: r(t.protein), carbs: r(t.carbs), fat: r(t.fat) })),
        intake: await rows(db.from('intake_logs').select('date,kind,amount,taken_at').eq('user_id', uid).is('deleted_at', null).gte('date', since).order('taken_at')).catch(() => []),
        targets: await rows(db.from('nutrition_targets').select('start_date,kcal,kcal_low,kcal_high,protein,protein_floor,net_carbs,fat,reason').eq('user_id', uid).is('deleted_at', null).order('start_date')),
        entries: a.detail ? entries : undefined,
      };
    },
  },
  {
    name: 'get_body',
    description: 'Weigh-ins, check-ins (navy body fat) and tape measurements in cm.',
    inputSchema: daysArg(90, 365),
    run: async (uid, a) => ({
      weighIns: await rows(db.from('weigh_ins').select('date,weight_kg').eq('user_id', uid).is('deleted_at', null).gte('date', day(days(a, 90, 365))).order('date')),
      checkins: await rows(db.from('checkins').select('date,navy_bf,weight_kg,skipped').eq('user_id', uid).is('deleted_at', null).gte('date', day(days(a, 90, 365))).order('date')),
      measurements: await rows(db.from('measurements').select('date,site,side,value_cm').eq('user_id', uid).is('deleted_at', null).gte('date', day(days(a, 90, 365))).order('date')),
    }),
  },
  {
    name: 'get_cardio',
    description: 'Cardio sessions: kind (4x4, sprint, easy), minutes, watts, intervals and heart rate.',
    inputSchema: daysArg(28, 180),
    run: async (uid, a) => rows(db.from('cardio_sessions').select('date,kind,modality,minutes,hard_watts,easy_watts,intervals,hr_avg,hr_peak,kcal_active').eq('user_id', uid).is('deleted_at', null).gte('date', day(days(a, 28, 180))).order('date')),
  },
];

const INSTRUCTIONS = 'Read-only data from the user\'s own gym app (training, recovery, food, body, cardio). Act as a coach: '
  + 'look at the data, explain what you see and suggest changes. You cannot change anything; the user applies any change in the app. '
  + 'Start with get_overview. Weights are kg as loaded (per side for plate-loaded machines, added load for bodyweight lifts).';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const secret = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? '';
  if (secret.length < 30) return json({ error: 'not found' }, 404);
  const { data: tok } = await db.from('coach_tokens').select('user_id').eq('token_hash', await sha256(secret)).is('revoked_at', null).maybeSingle();
  if (!tok) return json({ error: 'This link was turned off. Make a new one in the app.' }, 401);
  const uid = tok.user_id as string;
  if (req.method === 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let msg: { jsonrpc: string; id?: number | string; method: string; params?: Record<string, any> } | unknown[];
  try { msg = await req.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }
  const handle = async (m: { id?: number | string; method: string; params?: Record<string, any> }) => {
    const ok = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result });
    const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
    if (m.id === undefined) return null; // notifications (initialized, cancelled): nothing to answer
    switch (m.method) {
      case 'initialize': {
        const want = m.params?.protocolVersion;
        db.from('coach_tokens').update({ last_used_at: new Date().toISOString() }).eq('user_id', uid).is('revoked_at', null).then(() => {}, () => {});
        return ok({ protocolVersion: VERSIONS.includes(want) ? want : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'gym-coach', version: '1.0.0' }, instructions: INSTRUCTIONS });
      }
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })) });
      case 'tools/call': {
        const t = TOOLS.find((x) => x.name === m.params?.name);
        if (!t) return fail(-32602, `Unknown tool ${m.params?.name}`);
        try {
          const out = await t.run(uid, (m.params?.arguments ?? {}) as Args);
          return ok({ content: [{ type: 'text', text: JSON.stringify(out) }] });
        } catch (e) {
          return ok({ content: [{ type: 'text', text: `Could not read: ${(e as Error).message}` }], isError: true });
        }
      }
      default: return fail(-32601, `Method not found: ${m.method}`);
    }
  };
  if (Array.isArray(msg)) {
    const out = (await Promise.all(msg.map((m) => handle(m as any)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202, headers: cors });
  }
  const out = await handle(msg as any);
  return out ? json(out) : new Response(null, { status: 202, headers: cors });
});
