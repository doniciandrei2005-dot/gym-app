// Round 3 (0044, app 0.78): the coach sees everything. get_records reads any of the user's tables, every column
// (minus key hashes), by date and page; get_app_views gives what the app's other screens work out (Progress, stats lab,
// game, vitamins and minerals, cardio cost per muscle, session strain, last night's sleep stages, program lab, year).
// Both only read.
import { db, rows, localDay, isDate, snapAge, type Args, type Tool } from './lib.ts';

/** Each table the coach may read, and the column a date range filters on (null: no dates, all rows). */
export const TABLES: Record<string, { date: string | null; what: string; order?: string }> = {
  user_settings: { date: null, what: 'Only the settings the user changed (get_rules has them all).' },
  exercises: { date: null, what: 'Every exercise, active or not: muscle, secondary muscles, movement, rep range, weight step, loading, bar weight, max weight, rest, note.' },
  exercise_aliases: { date: null, what: 'Other names an exercise has in imports (Caliber, Health).' },
  program_versions: { date: 'start_date', what: 'Every program version (name, start, active, when to revert).' },
  template_slots: { date: null, what: 'The slots of every program version: day, position, exercise, sets, backups, abs rotation, start weight.' },
  sessions: { date: 'date', what: 'Lifting sessions: times, gym, readiness, RPE, feedback per exercise, stop reason, stall exclusion, notes.' },
  sets: { date: 'date', what: 'Every set (warm-up and working): weight, reps, body weight, the recommended weight and reps, pain, note, time. Dates filter by the session date (150 sessions a call at most).' },
  e1rm_points: { date: 'date', what: 'Saved e1RM points (carried over from old programs or imports).' },
  weigh_ins: { date: 'date', what: 'Weigh-ins with time, body fat %, fasted or not, source.' },
  recovery_days: { date: 'date', what: 'Mornings: sleep (hours, start, end), HRV and resting HR with sample counts, alcohol, illness, away, soreness, feel, tags, note.' },
  steps: { date: 'date', what: 'Steps per day.' },
  trips: { date: 'end_date', what: 'Trips.' },
  party_days: { date: 'date', what: 'Party days with alcohol and estimated calories.' },
  foods: { date: null, what: 'The food list: foods and own recipes with nutrition per 100 g, servings, barcode, source, favourites, kitchen prep.' },
  recipe_items: { date: null, what: 'Ingredients of the own recipes (grams per food).' },
  recipe_batches: { date: 'cooked_on', what: 'Cooked batches of recipes: weight cooked, nutrition per 100 g, when finished.' },
  food_entries: { date: 'date', what: 'Everything logged: meal, time, grams, servings, kcal, protein, net carbs, fat, fibre, sugar, salt, saturated fat, alcohol, extras (vitamins, minerals, oils), note.' },
  nutrition_days: { date: 'date', what: 'Days logged as totals or marked (status, kcal, macros, creatine).' },
  nutrition_targets: { date: 'start_date', what: 'Every calorie and macro target with its range and reason.' },
  intake_logs: { date: 'date', what: 'Water, caffeine, creatine and other drinks and supplements, with times.' },
  week_plans: { date: 'start_date', what: 'Week kitchen meal plans: days, cooking day and the plan.' },
  checkins: { date: 'date', what: 'Body check-ins: tape, photos, fasted, height, Navy body fat, weight, skipped.' },
  measurements: { date: 'date', what: 'Tape measurements per site and side.' },
  photos: { date: 'date', what: 'Progress photo records (pose, size). get_photos looks at them when allowed.' },
  cardio_sessions: { date: 'date', what: 'Cardio: modality, kind, times, minutes, watts, intervals, heart rate and zone minutes, kcal, details, note.' },
  vo2max: { date: 'date', what: 'VO2max values (exact or estimated) and their source.' },
  week_actions: { date: 'week_start', what: 'The actions planned for each week and whether they were done.' },
  experiments: { date: 'start_date', what: 'Experiments with their draw, nights, marks and result. While one runs, do not compare its versions.' },
  health_daily: { date: 'date', what: 'Daily Health numbers (active kcal, exercise minutes, flights, daylight, walking HR, breathing rate, wrist temperature, SpO2 and more), one row per metric.', order: 'metric' },
  health_workouts: { date: 'local_date', what: 'Watch workouts with heart rate (series as [unix s, bpm]) and HR recovery.' },
  health_samples: { date: 'local_start', what: 'Raw Health samples (sleep stages, heart rate, HRV, resting HR...). Large: give kind.' },
  injuries: { date: 'started_on', what: 'Injuries, healed ones too, with pain checks and the steps back.' },
  coach_goals: { date: 'start_date', what: 'Goals with a date, all states.' },
  coach_messages: { date: 'created_at', what: 'Notes and debriefs you left in the app, and whether they were read.' },
  coach_notes: { date: 'created_at', what: 'Your notes from earlier chats.' },
  coach_proposals: { date: 'created_at', what: 'Every suggested change with its payload and what happened to it.' },
  coach_temp_plans: { date: 'starts_on', what: 'Temporary plans and what they restore.' },
  coach_log: { date: 'at', what: 'Everything the coach did, and what was undone.' },
  edit_history: { date: 'changed_at', what: 'Every edit and delete in the app (table, old row, new row).' },
};
const HIDE = ['user_id', 'token_hash'];
const clean = (r: Args) => { const o: Args = {}; for (const [k, v] of Object.entries(r)) if (!HIDE.includes(k)) o[k] = v; return o; };

export const READ_TOOLS: Tool[] = [
  {
    name: 'get_records', title: 'Read any table',
    description: 'Every row and column of one of the user\'s tables, for what the other tools leave out (all sets with recommended weights, foods and recipes, meal plans, Health daily numbers and samples, Watch workouts, week actions, VO2max, e1RM points, program history, edits...). '
      + 'Rows come newest first, by date range or days back, in pages (limit, offset; more says if there are others). Call without table for the list. Deleted rows are left out unless deleted is true.',
    inputSchema: { type: 'object', properties: {
      table: { type: 'string', enum: Object.keys(TABLES) }, days: { type: 'number', description: 'Days back (default 30; ignored with from).' },
      from: { type: 'string', description: 'YYYY-MM-DD' }, to: { type: 'string', description: 'YYYY-MM-DD' },
      kind: { type: 'string', description: 'health_samples: the kind (sleep, hr, hrv, rhr, ...). health_daily: the metric.' },
      columns: { type: 'array', items: { type: 'string' }, description: 'Only these columns (default all).' },
      limit: { type: 'number', description: 'Rows a page (default 200, at most 999).' }, offset: { type: 'number' }, deleted: { type: 'boolean' },
    } },
    run: async (c, a) => {
      if (!a.table) return { tables: Object.fromEntries(Object.entries(TABLES).map(([k, v]) => [k, v.what])) };
      const t = TABLES[a.table];
      if (!t) throw new Error(`No table ${a.table}. Tables: ${Object.keys(TABLES).join(', ')}.`);
      const limit = Math.max(1, Math.min(999, Number(a.limit) || 200)), offset = Math.max(0, Number(a.offset) || 0);
      const from = isDate(a.from) ? a.from : localDay(c.tz, Math.max(1, Math.min(3650, Number(a.days) || 30)));
      const to = isDate(a.to) ? a.to : null;
      const cols = Array.isArray(a.columns) && a.columns.length ? a.columns.filter((x: unknown) => typeof x === 'string' && /^[a-z_0-9]+$/.test(x) && !HIDE.includes(x)).join(',') : '*';
      const end = (d: string) => (t.date === 'created_at' || t.date === 'at' || t.date === 'changed_at' ? `${d}T23:59:59.999Z` : t.date === 'local_start' ? `${d}T23:59:59` : d);
      let sessionDates: Map<string, string> | null = null;
      let q;
      if (a.table === 'sets') {
        // Sets carry no date: the sessions in the range give them.
        let sq = db.from('sessions').select('id,date').eq('user_id', c.uid).gte('date', from).order('date', { ascending: false }).limit(150);
        if (to) sq = sq.lte('date', to);
        const ss = await rows(sq);
        sessionDates = new Map(ss.map((x) => [x.id, x.date]));
        if (!ss.length) return { table: a.table, from, to, rows: [], more: false };
        q = db.from('sets').select(cols).eq('user_id', c.uid).in('session_id', ss.map((x) => x.id)).order('session_id').order('set_number');
      } else {
        q = db.from(a.table).select(cols).eq('user_id', c.uid);
        if (t.date) {
          q = q.gte(t.date, from);
          if (to) q = q.lte(t.date, end(to));
          q = q.order(t.date, { ascending: false });
        }
        if (t.order) q = q.order(t.order);
      }
      if (typeof a.kind === 'string' && a.kind) {
        if (a.table === 'health_samples') q = q.eq('kind', a.kind);
        if (a.table === 'health_daily') q = q.eq('metric', a.kind);
      }
      const soft = !['coach_log', 'coach_snapshots', 'health_daily', 'edit_history'].includes(a.table) && a.deleted !== true;
      if (soft) q = q.is('deleted_at', null);
      if (a.table === 'edit_history') q = q.not('table_name', 'in', '(health_tokens,coach_tokens)');
      let got: Args[];
      try { got = await rows(q.range(offset, offset + limit)); } catch (e) {
        const m = (e as Error).message;
        throw new Error(/permission|denied/i.test(m) ? `The coach can't read ${a.table} yet: run migration 0044 (docs/COACH.md).` : m);
      }
      const more = got.length > limit;
      const list = got.slice(0, limit).map(clean).map((r) => (sessionDates ? { date: sessionDates.get(r.session_id) ?? null, ...r } : r));
      return { table: a.table, about: t.what, from: t.date ? from : null, to, offset, rows: list, more, next: more ? offset + limit : null };
    },
  },
  {
    name: 'get_app_views', title: "What the app's screens work out",
    description: 'What the app works out on its other screens (saved by the app with its numbers): progress (every Stats number with its latest value, 4-week change and points), statsLab (links that held up, your dashboards\' comparisons), '
      + 'game (level, XP, streak, quests, badges), micros (vitamins, minerals and oils vs reference), cardio (cost per muscle learned from the lifts, this week\'s cardio plan), sessionStrain, lastNight (sleep stages), programLab (pace, minutes a set, recovery speed per muscle, lagging, stuck, hurting) and year.',
    inputSchema: { type: 'object', properties: { part: { type: 'string', enum: ['all', 'progress', 'statsLab', 'game', 'micros', 'cardio', 'sessionStrain', 'lastNight', 'programLab', 'year'], description: 'One part (default all; all is large).' },
      metric: { type: 'string', description: 'progress: only this metric key or label.' } } },
    run: async (c, a) => {
      const v = (c.snap as Args | null)?.views as Args | undefined;
      if (!v) return { note: c.snap ? 'Update the app (0.78 or newer) and open Today once: this needs its new numbers.' : snapAge(c) };
      const p = typeof a.part === 'string' && a.part !== 'all' ? a.part : null;
      let val: unknown = p ? v[p] ?? null : v;
      if (p === 'progress' && a.metric && Array.isArray(val)) {
        const k = String(a.metric).toLowerCase();
        val = (val as Args[]).filter((m) => m.key === a.metric || String(m.label).toLowerCase().includes(k));
      } else if (!p && Array.isArray(v.progress)) {
        // All at once: the points stay out of progress (ask for part progress to get them).
        val = { ...v, progress: (v.progress as Args[]).map(({ points: _p, ...m }) => m) };
      }
      return { saved: snapAge(c), worked: v.madeAt, ...(p ? { [p]: val } : (val as Args)) };
    },
  },
];
