// coach: an MCP connector so Claude can coach you from your own gym data. Address:
// https://<project>.supabase.co/functions/v1/coach/<secret>, made in the app (Settings > Ask a coach). Only the
// secret's SHA-256 is stored (coach_tokens, migrations 0020 and 0034); turning it off in the app stops it at once.
// Two kinds of address (0034): "read" can only look; "coach" can also suggest changes (you Apply them in the app or
// in the chat), log weigh-ins, food, drinks and the morning check-in, keep notes, injuries, goals and messages.
// Everything it does is logged. The app saves its own numbers in coach_snapshots when Today opens.
// Round 2 (0039, app 0.69): in-chat screens (MCP Apps: ui.ts), a coach skill (skill.ts), small forms (elicitation),
// protocol 2026-07-28 (server/discover, stateless) next to the older initialize handshake.
// Round 3 (0044, app 0.78): sees everything: get_records (any table, every column) and get_app_views (tools3.ts).
// Several files now: deploy with the Supabase CLI (docs/COACH.md):
//   supabase functions deploy coach --no-verify-jwt --project-ref <ref>
import {
  db, cors, json, VERSIONS, localDay, daysArg, isDate, num, sha256, dayId, rows, soft, DAYS, DAY_ENUM, lower, pick, myExercises, activeProgram,
  log, snapAge, type Args, type Scope, type Ctx, type Snapshot, type Tool, type Extra,
} from './lib.ts';
import { SCREEN_TOOLS, INJURY_TOOLS, GOAL_TOOLS, MESSAGE_TOOLS, form } from './tools2.ts';
import { READ_TOOLS } from './tools3.ts';
import { APP_HTML, MUSCLES_HTML, UI_APP, UI_MUSCLES, UI_MIME } from './ui.ts';
import { SKILL_MD, SKILL_NAME, SKILL_DESCRIPTION } from './skill.ts';

/** The newest target, with a maintenance that can't be real (24 Dec: 335 kcal was saved) replaced by the last good one. */
async function goodTarget(q: Promise<Record<string, unknown>[]>) {
  const xs = await q;
  const ok = (x: unknown) => typeof x === 'number' && x >= 1200 && x <= 6000;
  return xs[0] ? { ...xs[0], maintenance: xs[0].maintenance === null ? null : xs.map((x) => x.maintenance).find(ok) ?? null } : null;
}

// ------------------------------------------------------------------ how the app's rules work (idea 2)
const RULES_TEXT = `How the user's app works (coach within this system, don't replace it):
- Training: a push/pull/legs or upper/lower rotation (settings.training.rotation), abs every other session (leg days included). Each exercise has a rep range; double progression: when every set reaches the top of the range, weight goes up by its step; reps progress +1 from the last ACHIEVED reps.
- Recommended weights come from e1RM (Brzycki, sets up to maxRepsForProjection reps) over the last e1rmWindowDays days.
- Stall: 3 counted sessions without a new best e1RM; deload watch when e1RM falls about 5% under the best. A deload is only for lifts with NO progress. Sessions adjusted for recovery don't count for stalls.
- Push gate: the first set decides whether to stop 2 reps short on the rest of the sets ("2 short (first set)").
- Recovery score 0-100 each morning from HRV and resting HR (sleep HR) vs the user's own 30-day baseline; verdict train / reduce / rest. Recovery changes the number of sets or stops 2 short; it NEVER changes weights. Sleep under 5 h means rest.
- Weight: 7-day clean average (post-trip, second-reading and off-trend weigh-ins flagged); targets checked every 14 days; ±150 kcal steps go to carbs.
- Food: protein floor per kg; party days have a monthly allowance.
- The app's own numbers (score, verdict, e1RM, stalls, next session, tips) are in get_app_numbers; the exact settings in get_rules.`;


const KINDS = ['swap_exercise', 'set_sets', 'set_reps', 'set_rest', 'add_exercise', 'remove_exercise', 'reorder_day', 'deload', 'set_target'];

/** One change's payload (what the app's coachplan.ts applies) and its one-line summary. */
function buildChange(c: Ctx, a: Args, ex: any[], program: unknown, slots: any[]): { payload: Args; summary: string } {
  const onDay = (day: string) => slots.filter((x) => x.day_type === day && !x.backup_for).map((x) => ({ slot: x, ex: ex.find((e) => e.id === x.exercise_id) })).filter((x) => x.ex);
  const needDay = () => { const have = [...new Set([...slots.map((x) => x.day_type), 'abs'])]; if (!have.includes(a.day)) throw new Error(`Give day: ${have.join(', ')}.`); return a.day as string; };
  const target = (name: unknown) => {
    try { const e = pick(ex, name); return { to_id: e.id, to_name: e.name }; } catch { /* not yours: library */ }
    const lib = pick(c.snap?.library ?? [], name, 'exercise (yours or in the library)');
    return { to_key: lib.key, to_name: lib.name };
  };
  let payload: Args; let summary: string;
  switch (a.kind) {
    case 'swap_exercise': {
      const day = needDay(); const from = pick(onDay(day).map((x) => x.ex), a.exercise, `exercise on ${day} day`);
      const to = target(a.to);
      payload = { day, from_id: from.id, from_name: from.name, ...to }; summary = `${day[0].toUpperCase() + day.slice(1)}: swap ${from.name} for ${to.to_name}`; break;
    }
    case 'set_sets': {
      const day = needDay(); const e = pick(onDay(day).map((x) => x.ex), a.exercise, `exercise on ${day} day`);
      const n = Math.round(Number(a.sets)); if (!(n >= 1 && n <= 8)) throw new Error('Sets must be 1 to 8.');
      const cur = onDay(day).find((x) => x.ex.id === e.id)?.slot.sets;
      payload = { day, exercise_id: e.id, name: e.name, sets: n }; summary = `${e.name}: ${cur ?? '?'} → ${n} sets`; break;
    }
    case 'set_reps': {
      const e = pick(ex, a.exercise); const lo = Math.round(Number(a.rep_min)), hi = Math.round(Number(a.rep_max));
      if (!(lo >= 1 && hi <= 30 && lo < hi)) throw new Error('Rep range must be like 6-10 (1 to 30).');
      payload = { exercise_id: e.id, name: e.name, rep_min: lo, rep_max: hi }; summary = `${e.name}: reps ${e.rep_min}-${e.rep_max} → ${lo}-${hi}`; break;
    }
    case 'set_rest': {
      const e = pick(ex, a.exercise); const sec = Math.round(Number(a.seconds));
      if (!(sec >= 30 && sec <= 600)) throw new Error('Rest must be 30 to 600 seconds.');
      payload = { exercise_id: e.id, name: e.name, seconds: sec }; summary = `${e.name}: rest ${e.rest_seconds ?? 'default'} → ${sec} s`; break;
    }
    case 'add_exercise': {
      const day = needDay(); if (!program) throw new Error('No active program.');
      const to = target(a.to ?? a.exercise); const n = Math.round(Number(a.sets ?? 3));
      if (!(n >= 1 && n <= 8)) throw new Error('Sets must be 1 to 8.');
      const after = a.after ? pick(onDay(day).map((x) => x.ex), a.after, `exercise on ${day} day`) : null;
      payload = { day, ...to, sets: n, after_id: after?.id ?? null }; summary = `${day[0].toUpperCase() + day.slice(1)}: add ${to.to_name}, ${n} sets${after ? ` after ${after.name}` : ''}`; break;
    }
    case 'remove_exercise': {
      const day = needDay(); const e = pick(onDay(day).map((x) => x.ex), a.exercise, `exercise on ${day} day`);
      payload = { day, exercise_id: e.id, name: e.name }; summary = `${day[0].toUpperCase() + day.slice(1)}: remove ${e.name}`; break;
    }
    case 'reorder_day': {
      const day = needDay(); const list = onDay(day).map((x) => x.ex);
      if (!Array.isArray(a.order) || a.order.length !== list.length) throw new Error(`Give all ${list.length} exercises of ${day} day in the new order: ${list.map((e) => e.name).join(', ')}.`);
      const order = a.order.map((n: string) => pick(list, n));
      if (new Set(order.map((e: any) => e.id)).size !== list.length) throw new Error('Each exercise once.');
      payload = { day, order: order.map((e: any) => e.id) }; summary = `${day[0].toUpperCase() + day.slice(1)} order: ${order.map((e: any) => e.name).join(', ')}`; break;
    }
    case 'deload': {
      const n = Math.max(3, Math.min(14, Math.round(Number(a.days) || 7)));
      const until = localDay(c.tz, -(n - 1));
      payload = { until }; summary = `Deload week until ${until}`; break;
    }
    case 'set_target': {
      const kcal = Math.round(Number(a.kcal)), protein = Math.round(Number(a.protein));
      if (!(kcal >= 1200 && kcal <= 5000)) throw new Error('Calories must be 1200 to 5000.');
      if (!(protein >= 50 && protein <= 350)) throw new Error('Protein must be 50 to 350 g.');
      payload = { kcal, protein, net_carbs: num(a.net_carbs), fat: num(a.fat) };
      summary = `Target: ${kcal} kcal, ${protein} g protein${a.net_carbs ? `, ${Math.round(a.net_carbs)} g carbs` : ''}${a.fat ? `, ${Math.round(a.fat)} g fat` : ''}`; break;
    }
    default: throw new Error('Unknown kind.');
  }
  return { payload, summary };
}

// ------------------------------------------------------------------ tools
const TOOLS: Tool[] = [
  {
    name: 'get_overview',
    description: 'Start here. Goals, the current calorie and macro target, the last 7 mornings, the last 5 sessions, the last 14 weigh-ins, pending suggestions, active injuries, goals with a date, temporary plans, and your coach notes.',
    inputSchema: { type: 'object', properties: {} },
    run: async (c) => {
      // user_settings holds only what the user changed: the snapshot's rules are the full settings.
      const s = c.snap?.rules ?? c.settings;
      const today = localDay(c.tz);
      return {
        today, access: c.scope === 'coach' ? 'coach (can suggest changes, log and keep notes)' : 'read only',
        goals: { sleepTargetH: s.recovery?.sleepTargetH, rotation: s.training?.rotation, goalWeightKg: s.body?.goalWeightKg, goalBy: s.body?.goalBy, deloadUntil: s.training?.deloadUntil },
        injuries: await soft(rows(db.from('injuries').select('id,area,side,started_on,avoid_movements,checks,see_doctor_by').eq('user_id', c.uid).eq('status', 'active').is('deleted_at', null)), [])
          .then((xs) => xs.map((i) => ({ ...i, checks: undefined, lastPain: (i.checks ?? []).at(-1) ?? null }))),
        datedGoals: await soft(rows(db.from('coach_goals').select('id,kind,title,target_value,by_date').eq('user_id', c.uid).eq('status', 'active').is('deleted_at', null).order('by_date')), [])
          .then((xs) => xs.map((g) => ({ ...g, valueNow: c.snap?.goals?.[g.id] ?? null }))),
        temporaryPlans: await soft(rows(db.from('coach_temp_plans').select('name,starts_on,ends_on').eq('user_id', c.uid).eq('status', 'active').is('deleted_at', null)), []),
        unreadMessages: (await soft(rows(db.from('coach_messages').select('id').eq('user_id', c.uid).eq('kind', 'message').is('read_at', null).is('deleted_at', null).gte('show_until', today)), [])).length,
        appNumbers: snapAge(c),
        nextSession: (c.snap?.nextSession as unknown) ?? s.pushBrief?.next ?? null,
        target: await goodTarget(rows(db.from('nutrition_targets').select('start_date,kcal,kcal_low,kcal_high,protein,protein_floor,net_carbs,fat,maintenance,reason').eq('user_id', c.uid).is('deleted_at', null).order('start_date', { ascending: false }).limit(20))),
        mornings: (c.snap?.mornings as unknown[] | undefined)?.slice(-7) ?? await rows(db.from('recovery_days').select('date,sleep_h,hrv_ms,resting_hr,alcohol,illness,soreness,tags').eq('user_id', c.uid).is('deleted_at', null).gte('date', localDay(c.tz, 7)).order('date')),
        sessions: await rows(db.from('sessions').select('date,day_type,exclude_reason,readiness,rpe').eq('user_id', c.uid).is('deleted_at', null).order('date', { ascending: false }).limit(5)),
        weighIns: await rows(db.from('weigh_ins').select('date,weight_kg').eq('user_id', c.uid).is('deleted_at', null).gte('date', localDay(c.tz, 14)).order('date')),
        pendingSuggestions: await soft(rows(db.from('coach_proposals').select('id,created_at,summary,status,fail_reason').eq('user_id', c.uid).in('status', ['pending', 'approved', 'failed']).is('deleted_at', null).gte('created_at', new Date(Date.now() - 14 * 864e5).toISOString())), []),
        notes: await soft(rows(db.from('coach_notes').select('id,created_at,topic,text').eq('user_id', c.uid).is('deleted_at', null).order('created_at', { ascending: false }).limit(30)), []),
      };
    },
  },
  {
    name: 'get_app_numbers',
    description: "The app's own numbers, as the user sees them: recovery score and verdict for the last 14 mornings (with reasons), normal HRV and resting HR, weight 7-day average and trend, e1RM per lift with 4-week change, best set and stall/deload status, the next session the app will give (weights × reps per set), muscle recovery %, sleep debt and strength balance.",
    inputSchema: { type: 'object', properties: { part: { type: 'string', enum: ['all', 'recovery', 'lifts', 'next_session', 'muscles', 'weight', 'balance'], description: 'Only one part (default all).' } } },
    run: async (c, a) => {
      const s = c.snap;
      if (!s) return { note: snapAge(c) };
      const parts: Record<string, unknown> = {
        recovery: { mornings: s.mornings, normal: s.normal, sleepDebtH: s.sleepDebtH }, lifts: s.lifts, next_session: s.nextSession,
        muscles: s.muscleRecoveryPct, weight: s.weight, balance: s.balance,
      };
      const p = typeof a.part === 'string' && a.part !== 'all' ? a.part : null;
      return { asOf: s.today, saved: snapAge(c), ...(p ? { [p]: parts[p] ?? null } : parts) };
    },
  },
  {
    name: 'get_tips',
    description: "The tips the app shows the user right now (Tips tab), with the numbers behind each. Use them: don't contradict them without saying why.",
    inputSchema: { type: 'object', properties: {} },
    run: async (c) => ({ saved: snapAge(c), tips: c.snap?.tips ?? null }),
  },
  {
    name: 'get_summary',
    description: 'Week: the "Copy my week" text (last 7 days of training, weight, recovery, food, flags). Month: this month\'s report figures (sessions, lift changes, weight, waist, food, sleep, cardio, what helped and held back).',
    inputSchema: { type: 'object', properties: { period: { type: 'string', enum: ['week', 'month'] } }, required: ['period'] },
    run: async (c, a) => ({ saved: snapAge(c), [a.period === 'month' ? 'month' : 'week']: a.period === 'month' ? c.snap?.month ?? null : c.snap?.week ?? null }),
  },
  {
    name: 'get_rules',
    description: "The user's rules and numbers from the app (rotation, rep and e1RM settings, push gate, recovery thresholds, food and body rules), with how the app uses them.",
    inputSchema: { type: 'object', properties: {} },
    run: async (c) => ({ howItWorks: RULES_TEXT, settings: c.snap?.rules ?? c.settings, muscles: c.snap?.muscles ?? null }),
  },
  {
    name: 'find_exercises',
    description: "Search the user's exercises and the app's built-in library (about 130 gym exercises). With swap_for: exercises with the same movement (then the same main muscle) that could replace that one.",
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Part of a name or a muscle.' }, swap_for: { type: 'string', description: "One of the user's exercise names." }, movement: { type: 'string' } } },
    run: async (c, a) => {
      const mine = c.snap?.mine ?? (await myExercises(c.uid)).map((e) => ({ ...e, rest_seconds: e.rest_seconds ?? null }));
      const have = new Set(mine.map((e) => lower(e.name)));
      const lib = (c.snap?.library ?? []).filter((l) => !have.has(lower(l.name)));
      const muscles = c.snap?.muscles ?? {};
      if (a.swap_for) {
        const cur = pick(mine, a.swap_for);
        const mv = cur.movement;
        const same = <T extends { name: string; movement: string | null; muscle: string | null }>(xs: T[]) => xs.filter((x) => x.name !== cur.name && mv && x.movement === mv)
          .sort((x, y) => Number(y.muscle === cur.muscle) - Number(x.muscle === cur.muscle));
        return { exercise: cur, movement: mv ? c.snap?.movements?.[mv] ?? mv : null, yours: same(mine), library: same(lib),
          sameMuscleOtherMovement: mine.filter((x) => x.name !== cur.name && x.muscle === cur.muscle && x.movement !== mv) };
      }
      const q = typeof a.query === 'string' ? a.query.toLowerCase() : '';
      const hit = (x: { name: string; muscle: string | null; movement: string | null }) => (!q || x.name.toLowerCase().includes(q) || (muscles[x.muscle ?? ''] ?? x.muscle ?? '').toLowerCase().includes(q))
        && (!a.movement || x.movement === a.movement);
      return { yours: mine.filter(hit), library: lib.filter(hit).slice(0, 40), movements: c.snap?.movements ?? null, note: c.snap ? undefined : 'Library loads once the app has saved its numbers.' };
    },
  },
  {
    name: 'get_context',
    description: 'Life around the training: trips, party days, day tags and notes per morning (late caffeine, stress, sauna...), exercise notes (seat, grip), progress photo and check-in dates, and experiments (randomised tests on themselves, e.g. late or early dinner). While an experiment runs, never compare its versions or guess the outcome: a peek biases it.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'How many days back (default 60, at most 365).' } } },
    run: async (c, a) => {
      const since = localDay(c.tz, daysArg(a, 60, 365));
      return {
        trips: await soft(rows(db.from('trips').select('start_date,end_date,place,note').eq('user_id', c.uid).is('deleted_at', null).gte('end_date', since).order('start_date')), []),
        partyDays: await soft(rows(db.from('party_days').select('date,alcohol_g,est_kcal,note').eq('user_id', c.uid).is('deleted_at', null).gte('date', since).order('date')), []),
        dayTagsAndNotes: (await soft(rows(db.from('recovery_days').select('date,tags,note,feel').eq('user_id', c.uid).is('deleted_at', null).gte('date', since).order('date')), []))
          .filter((r) => (r.tags?.length ?? 0) > 0 || r.note || r.feel),
        exerciseNotes: (await myExercises(c.uid)).filter((e) => e.note).map((e) => ({ name: e.name, note: e.note })),
        photoDates: [...new Set((await soft(rows(db.from('photos').select('date').eq('user_id', c.uid).is('deleted_at', null).gte('date', since)), [])).map((p) => p.date))].sort(),
        // From migration 0038 on; [] before. All of them: a result from last year still holds.
        experiments: (await soft(rows(db.from('experiments').select('kind,start_date,config,nights,ended_on,end_reason,result').eq('user_id', c.uid).is('deleted_at', null).order('start_date')), []))
          .map(({ config, result, ...e }) => ({ ...e, early: config?.a, late: config?.b, status: !e.ended_on ? 'running' : e.end_reason, result: e.end_reason === 'done' ? result : undefined })),
        checkins: await soft(rows(db.from('checkins').select('date,navy_bf,weight_kg,skipped').eq('user_id', c.uid).is('deleted_at', null).gte('date', since).order('date')), []),
      };
    },
  },
  {
    name: 'get_training',
    description: 'Lifting sessions with every working set (exercise, weight in kg as loaded, reps), how hard it felt (rpe) and pump/joints feedback. Optional exercise name filter.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'How many days back (default 28, at most 180).' }, exercise: { type: 'string', description: 'Part of an exercise name.' } } },
    run: async (c, a) => {
      const ex = await myExercises(c.uid);
      const byId = new Map(ex.map((e) => [e.id, e]));
      const sess = await rows(db.from('sessions').select('id,date,day_type,exclude_reason,rpe,feedback').eq('user_id', c.uid).is('deleted_at', null).gte('date', localDay(c.tz, daysArg(a, 28, 180))).order('date'));
      const ids = sess.map((x) => x.id);
      const sets = ids.length ? await rows(db.from('sets').select('session_id,exercise_id,set_number,weight,reps,pain').eq('user_id', c.uid).eq('kind', 'working').is('deleted_at', null).in('session_id', ids).order('set_number')) : [];
      const f = typeof a.exercise === 'string' ? a.exercise.toLowerCase() : '';
      return sess.map((x) => {
        const by: Record<string, string[]> = {};
        for (const z of sets.filter((z) => z.session_id === x.id)) {
          const name = byId.get(z.exercise_id)?.name ?? 'unknown';
          if (f && !name.toLowerCase().includes(f)) continue;
          (by[name] ??= []).push(`${Number(z.weight)}×${z.reps}${z.pain ? ' (pain)' : ''}`);
        }
        const fb = x.feedback ? Object.fromEntries(Object.entries(x.feedback).map(([id, v]) => [byId.get(id)?.name ?? id, v])) : undefined;
        return { date: x.date, day: x.day_type, adjusted: x.exclude_reason, rpe: x.rpe ?? undefined, feedback: fb, exercises: by };
      }).filter((x) => Object.keys(x.exercises).length);
    },
  },
  {
    name: 'get_program',
    description: 'The active program: each day type with its exercises in order, sets, rep range, rest and muscle.',
    inputSchema: { type: 'object', properties: {} },
    run: async (c) => {
      const { program, slots } = await activeProgram(c.uid);
      if (!program) return { program: null };
      const byId = new Map((await myExercises(c.uid)).map((e) => [e.id, e]));
      const days: Record<string, unknown[]> = {};
      for (const x of slots.filter((x) => !x.backup_for)) {
        const e = byId.get(x.exercise_id);
        (days[x.day_type] ??= []).push({ exercise: e?.name ?? '?', sets: x.sets, reps: e ? `${e.rep_min}-${e.rep_max}` : null, restSeconds: e?.rest_seconds ?? null, muscle: e?.muscle ?? null });
      }
      return { program, days };
    },
  },
  {
    name: 'get_recovery',
    description: 'Mornings: sleep hours and times, HRV (ms), resting heart rate, alcohol, illness, soreness, feel and day tags; plus daily steps.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'How many days back (default 28, at most 180).' } } },
    run: async (c, a) => ({
      mornings: await rows(db.from('recovery_days').select('date,sleep_h,sleep_start,sleep_end,hrv_ms,resting_hr,alcohol,illness,away,soreness,feel,tags').eq('user_id', c.uid).is('deleted_at', null).gte('date', localDay(c.tz, daysArg(a, 28, 180))).order('date')),
      steps: await rows(db.from('steps').select('date,steps').eq('user_id', c.uid).is('deleted_at', null).gte('date', localDay(c.tz, daysArg(a, 28, 180))).order('date')),
    }),
  },
  {
    name: 'get_nutrition',
    description: 'Daily calories and macros (logged or estimated), creatine, water and caffeine, and the targets over the period. With detail=true, every food entry too.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'How many days back (default 14, at most 90).' }, detail: { type: 'boolean' } } },
    run: async (c, a) => {
      const since = localDay(c.tz, daysArg(a, 14, 90));
      const entries = await rows(db.from('food_entries').select('date,meal,eaten_at,name,grams,kcal,protein,net_carbs,fat,fibre').eq('user_id', c.uid).is('deleted_at', null).gte('date', since).order('date'));
      const totals: Record<string, { kcal: number; protein: number; carbs: number; fat: number }> = {};
      for (const e of entries) {
        const t = (totals[e.date] ??= { kcal: 0, protein: 0, carbs: 0, fat: 0 });
        t.kcal += Number(e.kcal); t.protein += Number(e.protein); t.carbs += Number(e.net_carbs); t.fat += Number(e.fat);
      }
      const r = (x: number) => Math.round(x);
      return {
        days: await rows(db.from('nutrition_days').select('date,status,kcal,protein,carbs,fat,creatine').eq('user_id', c.uid).is('deleted_at', null).gte('date', since).order('date')),
        fromEntries: Object.entries(totals).map(([date, t]) => ({ date, kcal: r(t.kcal), protein: r(t.protein), carbs: r(t.carbs), fat: r(t.fat) })),
        intake: await soft(rows(db.from('intake_logs').select('date,kind,amount,taken_at').eq('user_id', c.uid).is('deleted_at', null).gte('date', since).order('taken_at')), []),
        targets: await rows(db.from('nutrition_targets').select('start_date,kcal,kcal_low,kcal_high,protein,protein_floor,net_carbs,fat,reason').eq('user_id', c.uid).is('deleted_at', null).order('start_date')),
        entries: a.detail ? entries : undefined,
      };
    },
  },
  {
    name: 'get_body',
    description: 'Weigh-ins, check-ins (navy body fat) and tape measurements in cm.',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'How many days back (default 90, at most 365).' } } },
    run: async (c, a) => {
      const since = localDay(c.tz, daysArg(a, 90, 365));
      return {
        weighIns: await rows(db.from('weigh_ins').select('date,weight_kg,source').eq('user_id', c.uid).is('deleted_at', null).gte('date', since).order('date')),
        checkins: await rows(db.from('checkins').select('date,navy_bf,weight_kg,skipped').eq('user_id', c.uid).is('deleted_at', null).gte('date', since).order('date')),
        measurements: await rows(db.from('measurements').select('date,site,side,value_cm').eq('user_id', c.uid).is('deleted_at', null).gte('date', since).order('date')),
      };
    },
  },
  {
    name: 'get_cardio',
    description: 'Cardio sessions: modality (bike, run, walk, stairs, elliptical, row, ski, swim, rope), kind (hard: 4x4, one = 1x4 min, ten = 10x1 min, eight = 4x8 min, short = 30/15; sprint, easy, check = 6 steady minutes inside another ride, for a VO2max estimate), minutes, watts, intervals, heart rate and details (km, incline %, machine level, floors, watts; target = the hard number: km/h for run, % incline for walk, level for stairs and elliptical, watts for row and ski).',
    inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'How many days back (default 28, at most 180).' } } },
    run: async (c, a) => rows(db.from('cardio_sessions').select('date,kind,modality,minutes,hard_watts,easy_watts,intervals,hr_avg,hr_peak,kcal_active,details').eq('user_id', c.uid).is('deleted_at', null).gte('date', localDay(c.tz, daysArg(a, 28, 180))).order('date')),
  },
  {
    name: 'get_suggestions',
    description: 'Changes suggested before (by you or earlier chats) and their status: pending, approved (tapped Apply in the chat; the app applies it when it opens), applied, dismissed, or failed (with the reason).',
    inputSchema: { type: 'object', properties: {} },
    run: async (c) => rows(db.from('coach_proposals').select('id,created_at,kind,summary,reason,status,fail_reason,decided_at').eq('user_id', c.uid).is('deleted_at', null).order('created_at', { ascending: false }).limit(30)),
  },

  // ---------------------------------------------------------------- coach address only
  {
    name: 'suggest_change',
    write: true,
    description: 'Propose a change to the program or targets. It appears in the app as a card with Apply and Dismiss (and in the chat with show_suggestions); NOTHING changes until the user applies it. '
      + 'Kinds: swap_exercise (day, exercise, to), set_sets (day, exercise, sets), set_reps (exercise, rep_min, rep_max), set_rest (exercise, seconds), '
      + 'add_exercise (day, to, sets, after?), remove_exercise (day, exercise), reorder_day (day, order: all exercise names in the new order), '
      + 'deload (days, default 7: lighter week for lifts with no progress), set_target (kcal, protein, net_carbs?, fat?), '
      + 'temp_plan (name, weeks 1-8 or ends_on, changes: a list of the kinds above except deload, each with its own fields): a temporary plan the app switches back by itself after ends_on (a trip, an injury block, a cut). '
      + '"to" can be one of the user\'s exercises or a library name from find_exercises. Always give a short reason. Then call show_suggestions so the user can tap Apply in the chat.',
    inputSchema: {
      type: 'object', required: ['kind', 'reason'],
      properties: {
        kind: { type: 'string', enum: [...KINDS, 'temp_plan'] },
        reason: { type: 'string', description: 'Why, in one or two sentences, with the numbers.' },
        day: DAY_ENUM, exercise: { type: 'string' }, to: { type: 'string' }, after: { type: 'string' },
        sets: { type: 'number' }, rep_min: { type: 'number' }, rep_max: { type: 'number' }, seconds: { type: 'number' },
        order: { type: 'array', items: { type: 'string' } }, days: { type: 'number' },
        kcal: { type: 'number' }, protein: { type: 'number' }, net_carbs: { type: 'number' }, fat: { type: 'number' },
        name: { type: 'string', description: 'temp_plan: a short name, e.g. "Shoulder-friendly block".' }, weeks: { type: 'number' }, ends_on: { type: 'string' },
        changes: { type: 'array', description: 'temp_plan: the changes, each {kind, ...fields}.', items: { type: 'object', properties: { kind: { type: 'string', enum: KINDS.filter((k) => k !== 'deload') } }, required: ['kind'] } },
      },
    },
    run: async (c, a) => {
      const reason = String(a.reason ?? '').trim().slice(0, 1000);
      if (!reason) throw new Error('Give a reason.');
      const ex = await myExercises(c.uid);
      const { program, slots } = await activeProgram(c.uid);
      let payload: Args; let summary: string;
      if (a.kind === 'temp_plan') {
        const name = String(a.name ?? '').trim().slice(0, 80); if (!name) throw new Error('Give the plan a name.');
        const ends = isDate(a.ends_on) ? a.ends_on : localDay(c.tz, -(Math.max(1, Math.min(8, Number(a.weeks) || 2)) * 7 - 1));
        if (ends <= localDay(c.tz) || ends > localDay(c.tz, -62)) throw new Error('A temporary plan lasts 1 day to about 8 weeks.');
        if (!Array.isArray(a.changes) || !a.changes.length || a.changes.length > 12) throw new Error('Give 1 to 12 changes.');
        const changes = a.changes.map((ch: Args, i: number) => {
          if (ch.kind === 'deload' || ch.kind === 'temp_plan') throw new Error(`Change ${i + 1}: not allowed in a temporary plan.`);
          try { return { kind: ch.kind, ...buildChange(c, ch, ex, program, slots) }; } catch (e) { throw new Error(`Change ${i + 1}: ${(e as Error).message}`); }
        });
        payload = { name, ends_on: ends, changes: changes.map((x: Args) => ({ kind: x.kind, payload: x.payload, summary: x.summary })) };
        summary = `${name} until ${ends}: ${changes.map((x: Args) => x.summary).join('; ')}`.slice(0, 300);
      } else ({ payload, summary } = buildChange(c, a, ex, program, slots));
      const { data, error } = await db.from('coach_proposals').insert({ user_id: c.uid, kind: a.kind, summary, reason, payload }).select('id').single();
      if (error) throw new Error(error.message.includes('kind_check') ? 'Run migration 0039 for temporary plans.' : error.message);
      await log(c, 'suggest_change', summary, a, { table: 'coach_proposals', id: data.id });
      return { suggested: summary, id: data.id, status: 'Waiting: the user taps Apply or Dismiss in the app (Today), or in the chat (show_suggestions).' };
    },
  },
  {
    name: 'log_weigh_in',
    write: true,
    description: 'Add a weigh-in (kg). The user can undo it in the app (Settings > Ask a coach > What the coach did).',
    inputSchema: { type: 'object', required: ['kg'], properties: { kg: { type: 'number' }, date: { type: 'string', description: 'YYYY-MM-DD, default today.' }, not_fasted: { type: 'boolean' } } },
    run: async (c, a) => {
      const kg = Number(a.kg); if (!(kg >= 30 && kg <= 300)) throw new Error('Weight must be 30 to 300 kg.');
      const date = isDate(a.date) ? a.date : localDay(c.tz);
      const id = crypto.randomUUID();
      const { error } = await db.from('weigh_ins').insert({ id, user_id: c.uid, date, measured_at: new Date().toISOString(), weight_kg: Math.round(kg * 100) / 100, not_fasted: !!a.not_fasted, source: 'coach' });
      if (error) throw new Error(error.message);
      await log(c, 'log_weigh_in', `Weigh-in ${kg} kg on ${date}`, a, { table: 'weigh_ins', id });
      return { logged: `${kg} kg on ${date}` };
    },
  },
  {
    name: 'log_food',
    write: true,
    description: 'Add one food entry with its numbers (estimate them if the user didn\'t give them, and say so). Meal: breakfast, lunch, dinner or snacks. Prefer the app\'s food search for exact values; this is for quick logs from chat.',
    inputSchema: {
      type: 'object', required: ['name', 'kcal', 'protein', 'net_carbs', 'fat'],
      properties: { name: { type: 'string' }, grams: { type: 'number' }, kcal: { type: 'number' }, protein: { type: 'number' }, net_carbs: { type: 'number' }, fat: { type: 'number' }, fibre: { type: 'number' },
        meal: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snacks'] }, date: { type: 'string' } },
    },
    run: async (c, a) => {
      const name = String(a.name ?? '').trim().slice(0, 120); if (!name) throw new Error('Give the food name.');
      const kcal = Number(a.kcal), p = Number(a.protein), cb = Number(a.net_carbs), f = Number(a.fat);
      if (![kcal, p, cb, f].every((x) => x >= 0 && x < 5000)) throw new Error('kcal, protein, net_carbs and fat must be numbers.');
      const date = isDate(a.date) ? a.date : localDay(c.tz);
      const meals = (c.settings.nutrition?.meals as { key: string }[] | undefined)?.map((m) => m.key) ?? ['breakfast', 'lunch', 'dinner', 'snacks'];
      const meal = meals.includes(a.meal) ? a.meal : 'snacks';
      const id = crypto.randomUUID();
      const { error } = await db.from('food_entries').insert({ id, user_id: c.uid, date, meal, eaten_at: new Date().toISOString(), name, grams: num(a.grams),
        kcal: Math.round(kcal), protein: Math.round(p * 10) / 10, net_carbs: Math.round(cb * 10) / 10, fat: Math.round(f * 10) / 10, fibre: num(a.fibre), note: 'Added by coach' });
      if (error) throw new Error(error.message);
      await log(c, 'log_food', `${name}${a.grams ? ` ${a.grams} g` : ''}: ${Math.round(kcal)} kcal, ${p} g protein (${meal}, ${date})`, a, { table: 'food_entries', id });
      return { logged: `${name} in ${meal} on ${date}` };
    },
  },
  {
    name: 'log_drink',
    write: true,
    description: 'Add water (ml) or caffeine (mg) taken now.',
    inputSchema: { type: 'object', required: ['kind', 'amount'], properties: { kind: { type: 'string', enum: ['water', 'caffeine'] }, amount: { type: 'number', description: 'ml of water or mg of caffeine.' } } },
    run: async (c, a) => {
      const kind = a.kind === 'caffeine' ? 'caffeine' : 'water';
      const amount = Number(a.amount); if (!(amount > 0 && amount <= 5000)) throw new Error('Amount must be 1 to 5000.');
      const id = crypto.randomUUID();
      const { error } = await db.from('intake_logs').insert({ id, user_id: c.uid, kind, amount, taken_at: new Date().toISOString(), date: localDay(c.tz), source: 'coach' });
      if (error) throw new Error(error.message);
      await log(c, 'log_drink', `${kind === 'water' ? 'Water' : 'Caffeine'} ${amount} ${kind === 'water' ? 'ml' : 'mg'}`, a, { table: 'intake_logs', id });
      return { logged: `${kind} ${amount}` };
    },
  },
  {
    name: 'log_morning',
    write: true,
    description: "Fill in this morning's check-in: alcohol last night, illness (none, cold_above_neck, fever_aches_chest), soreness 0-10, feel 1-5 (off to great), day tags. Only the fields given change. With no fields and a chat that can show forms, the user gets a small check-in form.",
    inputSchema: { type: 'object', properties: { date: { type: 'string' }, alcohol: { type: 'boolean' }, illness: { type: 'string', enum: ['none', 'cold_above_neck', 'fever_aches_chest'] },
      soreness: { type: 'number' }, feel: { type: 'number' }, tags: { type: 'array', items: { type: 'string' } } } },
    run: async (c, a, x) => {
      const date = isDate(a.date) ? a.date : localDay(c.tz);
      const reply = x.input?.checkin;
      if (reply) {
        if (reply.action !== 'accept') return { cancelled: 'The user closed the check-in form.' };
        const v = reply.content ?? {};
        a = { ...a, alcohol: v.alcohol, illness: v.illness, soreness: v.soreness, feel: v.feel };
      } else if (x.canElicit && ['alcohol', 'illness', 'soreness', 'feel', 'tags'].every((k) => a[k] === undefined)) {
        return form('checkin', `Morning check-in for ${date}`, {
          alcohol: { type: 'boolean', title: 'Alcohol last night', default: false },
          illness: { type: 'string', title: 'Feeling ill', oneOf: [{ const: 'none', title: 'No' }, { const: 'cold_above_neck', title: 'A cold (above the neck)' }, { const: 'fever_aches_chest', title: 'Fever, aches or chest' }], default: 'none' },
          soreness: { type: 'integer', title: 'Soreness', description: '0 none, 10 very sore', minimum: 0, maximum: 10 },
          feel: { type: 'integer', title: 'How you feel', description: '1 off, 5 great', minimum: 1, maximum: 5 },
        }, ['soreness', 'feel']);
      }
      const ch: Args = {};
      if (typeof a.alcohol === 'boolean') ch.alcohol = a.alcohol;
      if (['none', 'cold_above_neck', 'fever_aches_chest'].includes(a.illness)) ch.illness = a.illness;
      if (a.soreness !== undefined) { const s = Number(a.soreness); if (!(s >= 0 && s <= 10)) throw new Error('Soreness 0-10.'); ch.soreness = s; }
      if (a.feel !== undefined) { const f = Math.round(Number(a.feel)); if (!(f >= 1 && f <= 5)) throw new Error('Feel 1-5.'); ch.feel = f; }
      if (Array.isArray(a.tags)) ch.tags = a.tags.map(String).slice(0, 10);
      if (!Object.keys(ch).length) throw new Error('Nothing to change.');
      const id = await dayId(c.uid, date);
      const { error } = await db.from('recovery_days').upsert({ id, user_id: c.uid, date, ...ch }, { onConflict: 'id' });
      if (error) throw new Error(error.message);
      await log(c, 'log_morning', `Check-in ${date}: ${Object.entries(ch).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join('/') : v}`).join(', ')}`, a);
      return { logged: ch, date };
    },
  },
  {
    name: 'save_note',
    write: true,
    description: 'Keep a short note for future chats (an agreement, an injury, a preference, a plan). Notes come back in every new chat; the user can see and delete them in the app.',
    inputSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string', description: 'At most 500 characters.' }, topic: { type: 'string', description: 'One word: training, food, sleep, injury, goal...' } } },
    run: async (c, a) => {
      const text = String(a.text ?? '').trim().slice(0, 500); if (!text) throw new Error('Empty note.');
      const { data, error } = await db.from('coach_notes').insert({ user_id: c.uid, text, topic: typeof a.topic === 'string' ? a.topic.slice(0, 40) : null }).select('id').single();
      if (error) throw new Error(error.message);
      await log(c, 'save_note', `Note: ${text}`, a, { table: 'coach_notes', id: data.id });
      return { saved: data.id };
    },
  },
  {
    name: 'delete_note',
    write: true,
    description: 'Remove one of your notes that is no longer true (id from get_overview).',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    run: async (c, a) => {
      const { data, error } = await db.from('coach_notes').update({ deleted_at: new Date().toISOString() }).eq('id', a.id).eq('user_id', c.uid).is('deleted_at', null).select('text');
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error('No such note.');
      await log(c, 'delete_note', `Removed note: ${data[0].text}`, a);
      return { deleted: true };
    },
  },
  ...SCREEN_TOOLS, ...INJURY_TOOLS, ...GOAL_TOOLS, ...MESSAGE_TOOLS, ...READ_TOOLS,
];

// ------------------------------------------------------------------ ready-made prompts (idea 9)
interface Prompt { name: string; title: string; description: string; arguments?: { name: string; description: string; required?: boolean }[]; text: (a: Args) => string }
const PROMPTS: Prompt[] = [
  { name: 'weekly_review', title: 'Weekly review', description: 'How did my week go and what should I change?',
    text: () => 'Do my weekly review. Use get_overview, get_summary (week), get_app_numbers and get_tips. Tell me in short: what went well, what held me back (with numbers), and at most 3 changes for next week. If a change belongs in the program or targets, suggest it with suggest_change (if you can), otherwise tell me where to change it in the app.' },
  { name: 'plan_my_week', title: 'Plan my week', description: 'Which days to train, rest and do cardio this week.',
    text: () => 'Plan my next 7 days. Use get_overview, get_app_numbers (recovery, next_session, muscles), get_context (trips, party days) and get_cardio. Give a day-by-day plan (lift day, cardio or rest) that follows my rotation and recovery rules, and the calories for each day.' },
  { name: 'stuck_lift', title: 'Why is this lift stuck?', description: 'Look at one lift that is not going up.', arguments: [{ name: 'exercise', description: 'The exercise name', required: true }],
    text: (a) => `My ${a.exercise ?? 'lift'} is stuck. Use get_app_numbers (lifts), get_training with exercise "${a.exercise ?? ''}" for 90 days, get_recovery and get_nutrition. Find what differs between sessions where it went up and where it didn't (sleep, score, food, rest days, order in the session), then give me the most likely cause and one or two fixes. Use find_exercises with swap_for if a swap makes sense.` },
  { name: 'fix_my_food', title: 'Fix my food this week', description: 'Hit calories and protein better.',
    text: () => 'Look at my food. Use get_nutrition (14 days, detail) and get_overview for the target and weight trend. Tell me where I miss the target (which meals, which days), and give 3 concrete changes using foods I already eat. If the target itself looks wrong for my weight trend, say so and suggest a new one with suggest_change.' },
  { name: 'train_today', title: 'Should I train today?', description: 'Today\'s recovery, plan and what to adjust.',
    text: () => "Should I train today, and how? Use get_app_numbers (recovery, next_session, muscles) and get_context. Give me the app's verdict, whether you agree and why, and the session with any adjustments (the app never changes weights for recovery: only sets or stopping 2 short)." },
  { name: 'monthly_review', title: 'Monthly review', description: 'This month\'s progress and next month\'s focus.',
    text: () => 'Do my monthly review. Use get_summary (month), get_app_numbers (lifts, balance, weight) and get_body. Summarise strength, body and habits in a few lines, then pick one focus for next month and how to measure it. Save the focus with save_note if you can.' },
  { name: 'it_hurts', title: 'Something hurts', description: 'Work around a pain or injury and plan the way back.', arguments: [{ name: 'where', description: 'Where it hurts', required: true }],
    text: (a) => `My ${a.where ?? 'body'} hurts. Ask me 2-3 short questions first (when it started, what makes it worse, how bad 0-10). Then use get_training (28 days) and find_exercises to see which exercises load it, and log it with log_injury: what to leave out (movements or exercises), a return ladder of 3-5 small steps, and a date to see a physio. Tell me plainly when it needs a doctor instead.` },
  { name: 'trip_plan', title: 'Plan around a trip or a busy block', description: 'A temporary program that switches back by itself.', arguments: [{ name: 'what', description: 'The trip or block, and how long', required: true }],
    text: (a) => `I have this coming up: ${a.what ?? ''}. Use get_overview, get_program and get_context. Suggest a temporary plan with suggest_change kind temp_plan (fewer sets, fewer days, swaps for what I'll have), ending when it ends, then show_suggestions so I can apply it here.` },
  { name: 'set_goal', title: 'Set a goal', description: 'A goal with a date, tracked in the app.',
    text: () => 'Help me set one goal with a date. Use get_overview and get_app_numbers to see where I am, suggest a realistic target and date (say how fast that is per week), and when I agree, save it with set_goal. Then show_chart for it.' },
  { name: 'debrief', title: 'Debrief my last session', description: 'What went up, what held back, one thing for next time.',
    text: () => 'Debrief my last lifting session. Use get_training (14 days), get_app_numbers (lifts, recovery) and get_context. Then save 3-5 short lines with post_debrief so they show on the session in the app, and tell me the one thing for next time.' },
];

// ------------------------------------------------------------------ instructions (ideas 2 and 8)
function instructions(c: Ctx, notes: { created_at: string; topic: string | null; text: string }[]) {
  const parts = [
    "You are the user's coach, working from their own gym app (training, recovery, food, body, cardio). Look at the data, explain what you see in plain words with numbers, and suggest changes.",
    c.scope === 'coach'
      ? 'You can suggest changes with suggest_change (nothing changes until the user applies it, in the app or with the Apply button of show_suggestions), log weigh-ins, food, drinks and the morning check-in, keep notes with save_note, record injuries, set goals with a date, leave notes in the app and write session debriefs. Ask before logging anything the user did not clearly ask for. Save a note when you agree on something that should carry over to future chats.'
      : 'This address is read only: you cannot change or log anything; tell the user what to change in the app.',
    'Start with get_overview. Weights are kg as loaded (per side for plate-loaded machines, added load for bodyweight lifts). Show trends with show_chart, today\'s plan with show_session and the body with show_muscles when the chat can show screens. The gym-coach skill has the full coaching method. You can see everything the app holds and works out: get_app_views has what its other screens work out (Stats, stats lab, game, vitamins and minerals, cardio cost per muscle, strain, sleep stages, program lab, year) and get_records reads any of the user\'s tables in full.',
    RULES_TEXT,
    `App numbers: ${snapAge(c)}`,
  ];
  if (notes.length) parts.push('Your notes from earlier chats (newest first):\n' + notes.map((n) => `- ${n.created_at.slice(0, 10)}${n.topic ? ` [${n.topic}]` : ''}: ${n.text}`).join('\n'));
  return parts.join('\n\n');
}

// ------------------------------------------------------------------ resources: screens and the skill (ideas 11-16)
const SKILL_URI = `skill://${SKILL_NAME}/SKILL.md`;
const enc = new TextEncoder();
const SKILL_BYTES = enc.encode(SKILL_MD).length;
let skillDigest: string | null = null;
const skillEntry = async () => {
  skillDigest ??= await sha256(SKILL_MD);
  return { uri: SKILL_URI, frontmatter: { name: SKILL_NAME, description: SKILL_DESCRIPTION }, resources: [{ uri: SKILL_URI, digest: `sha256:${skillDigest}`, size: SKILL_BYTES }] };
};
const RESOURCES = [
  { uri: UI_APP, name: 'coach-screens', title: 'Coach screens', description: 'Charts, the session card, suggestions, the food plate and what-if.', mimeType: UI_MIME },
  { uri: UI_MUSCLES, name: 'coach-muscle-map', title: 'Muscle map', description: "The app's body chart.", mimeType: UI_MIME },
  { uri: SKILL_URI, name: SKILL_NAME, title: 'Gym coach skill', description: SKILL_DESCRIPTION, mimeType: 'text/markdown' },
];
function readResource(uri: string) {
  if (uri === UI_APP || uri === UI_MUSCLES) {
    return { uri, mimeType: UI_MIME, text: uri === UI_APP ? APP_HTML : MUSCLES_HTML, _meta: { ui: { prefersBorder: true } } };
  }
  if (uri === SKILL_URI) return { uri, mimeType: 'text/markdown', text: SKILL_MD };
  return null;
}

// ------------------------------------------------------------------ signed request state for forms (idea 22)
// The 2026-07-28 protocol keeps no session: a form's state travels with the client and comes back with the answer.
// It is signed (HMAC with a key derived from the service key), bound to this user and tool, and expires in 10 minutes.
let stateKey: CryptoKey | null = null;
async function hmacKey() {
  if (stateKey) return stateKey;
  const base = await crypto.subtle.importKey('raw', enc.encode(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const derived = new Uint8Array(await crypto.subtle.sign('HMAC', base, enc.encode('coach-request-state-v1')));
  stateKey = await crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return stateKey;
}
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
export async function signState(uid: string, tool: string, now = Date.now()) {
  const body = b64u(enc.encode(JSON.stringify({ u: uid, t: tool, e: now + 10 * 60_000 })));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(), enc.encode(body)));
  return `${body}.${b64u(sig)}`;
}
export async function checkState(state: unknown, uid: string, tool: string, now = Date.now()) {
  if (typeof state !== 'string' || !state.includes('.')) return false;
  const [body, sig] = state.split('.');
  try {
    if (!await crypto.subtle.verify('HMAC', await hmacKey(), unb64u(sig), enc.encode(body))) return false;
    const x = JSON.parse(new TextDecoder().decode(unb64u(body)));
    return x.u === uid && x.t === tool && typeof x.e === 'number' && x.e > now;
  } catch { return false; }
}

// ------------------------------------------------------------------ server
const SERVER_INFO = { name: 'gym-coach', title: 'Gym coach', version: '3.0.0' };
const EXTENSIONS = { 'io.modelcontextprotocol/skills': {}, 'io.modelcontextprotocol/ui': {} };
const LIST_TTL = { ttlMs: 5 * 60_000, cacheScope: 'private' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const secret = new URL(req.url).pathname.split('/').filter(Boolean).pop() ?? '';
  if (secret.length < 30) return json({ error: 'not found' }, 404);
  const hash = await sha256(secret);
  // scope arrives with 0034; before it, every address is read only.
  let { data: tok, error: tokErr } = await db.from('coach_tokens').select('user_id,scope').eq('token_hash', hash).is('revoked_at', null).maybeSingle();
  if (tokErr) ({ data: tok } = await db.from('coach_tokens').select('user_id').eq('token_hash', hash).is('revoked_at', null).maybeSingle());
  if (!tok) return json({ error: 'This link was turned off. Make a new one in the app.' }, 401);
  if (req.method === 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  let msg: unknown;
  try { msg = await req.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }

  const uid = tok.user_id as string;
  const scope: Scope = (tok as { scope?: string }).scope === 'coach' ? 'coach' : 'read';
  let ctx: Ctx | null = null;
  const context = async (): Promise<Ctx> => {
    if (ctx) return ctx;
    const [st] = await soft(rows(db.from('user_settings').select('settings').eq('user_id', uid).is('deleted_at', null).limit(1)), []);
    const settings = (st?.settings ?? {}) as Record<string, any>;
    const [sn] = await soft(rows(db.from('coach_snapshots').select('made_at,data').eq('user_id', uid).limit(1)), []);
    ctx = { uid, scope, tz: settings.pushBrief?.tz || 'Europe/Bucharest', settings, snap: (sn?.data as Snapshot) ?? null, snapAt: sn?.made_at ?? null };
    return ctx;
  };
  const tools = () => TOOLS.filter((t) => scope === 'coach' || !t.write);
  const touch = () => { db.from('coach_tokens').update({ last_used_at: new Date().toISOString() }).eq('token_hash', hash).then(() => {}, () => {}); };
  const fullInstructions = async () => {
    const notes = await soft(rows(db.from('coach_notes').select('created_at,topic,text').eq('user_id', uid).is('deleted_at', null).order('created_at', { ascending: false }).limit(30)), []);
    return instructions(await context(), notes);
  };

  const handle = async (m: { id?: number | string; method: string; params?: Record<string, any> }) => {
    const ok = (result: Record<string, unknown>) => ({ jsonrpc: '2.0', id: m.id, result: { resultType: 'complete', ...result } });
    const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
    if (m.id === undefined) return null; // notifications (initialized, cancelled): nothing to answer
    const meta = (m.params?._meta ?? {}) as Record<string, any>;
    switch (m.method) {
      // 2026-07-28: no handshake; the client asks what the server is once and caches it.
      case 'server/discover': {
        touch();
        return ok({ supportedVersions: VERSIONS, capabilities: { tools: {}, resources: {}, prompts: {}, extensions: EXTENSIONS },
          _meta: { 'io.modelcontextprotocol/serverInfo': SERVER_INFO }, instructions: await fullInstructions(), ttlMs: 5 * 60_000, cacheScope: 'private' });
      }
      // Older clients: the initialize handshake.
      case 'initialize': {
        const want = m.params?.protocolVersion;
        touch();
        return ok({ protocolVersion: VERSIONS.includes(want) && want !== '2026-07-28' ? want : '2025-06-18',
          capabilities: { tools: {}, prompts: {}, resources: {}, extensions: EXTENSIONS }, serverInfo: SERVER_INFO, instructions: await fullInstructions() });
      }
      case 'ping': return ok({});
      case 'tools/list': return ok({ ...LIST_TTL, tools: tools().map(({ name, title, description, inputSchema, write, ui }) => ({ name, title, description, inputSchema,
        annotations: { title, ...(write ? { readOnlyHint: false, destructiveHint: false, idempotentHint: false } : { readOnlyHint: true }), openWorldHint: false },
        ...(ui ? { _meta: { ui: { resourceUri: ui }, 'ui/resourceUri': ui } } : {}) })) });
      case 'tools/call': {
        const t = tools().find((x) => x.name === m.params?.name);
        if (!t) return fail(-32602, TOOLS.some((x) => x.name === m.params?.name) ? 'This address is read only. Make a coach address in the app to allow changes.' : `Unknown tool ${m.params?.name}`);
        const caps = meta['io.modelcontextprotocol/clientCapabilities'] as Record<string, any> | undefined;
        const input = (m.params?.inputResponses ?? null) as Extra['input'];
        if (input && !await checkState(m.params?.requestState, uid, t.name)) return fail(-32602, 'This form has expired or does not belong to this chat. Ask again.');
        const x: Extra = { canElicit: !!caps?.elicitation, input, state: m.params?.requestState ?? null };
        try {
          const out = await t.run(await context(), (m.params?.arguments ?? {}) as Args, x) as Record<string, any> | null;
          if (out && typeof out === 'object' && '__input' in out) {
            return ok({ resultType: 'input_required', inputRequests: out.__input, requestState: await signState(uid, t.name) });
          }
          if (out && typeof out === 'object' && '__result' in out) return ok(out.__result);
          return ok({ content: [{ type: 'text', text: JSON.stringify(out) }] });
        } catch (e) {
          return ok({ content: [{ type: 'text', text: `${t.write ? 'Could not do it' : 'Could not read'}: ${(e as Error).message}` }], isError: true });
        }
      }
      case 'resources/list': return ok({ ...LIST_TTL, resources: RESOURCES });
      case 'resources/templates/list': return ok({ ...LIST_TTL, resourceTemplates: [] });
      case 'resources/read': {
        const r = readResource(String(m.params?.uri ?? ''));
        return r ? ok({ contents: [r], ttlMs: 60 * 60_000, cacheScope: 'private' }) : fail(-32002, `Resource not found: ${m.params?.uri}`);
      }
      case 'skills/list': return ok({ ...LIST_TTL, skills: [await skillEntry()] });
      case 'skills/get': {
        if (m.params?.uri !== SKILL_URI && m.params?.name !== SKILL_NAME) return fail(-32002, `Skill not found: ${m.params?.uri ?? m.params?.name}`);
        return ok({ ...LIST_TTL, skill: await skillEntry() });
      }
      case 'prompts/list': return ok({ ...LIST_TTL, prompts: PROMPTS.map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args ?? [] })) });
      case 'prompts/get': {
        const p = PROMPTS.find((x) => x.name === m.params?.name);
        if (!p) return fail(-32602, `Unknown prompt ${m.params?.name}`);
        return ok({ description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text(m.params?.arguments ?? {}) } }] });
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
