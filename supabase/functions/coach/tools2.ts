// Coach tools added in round 2 (24 Dec, ideas 11-25): in-chat screens, injuries, goals, messages, debriefs,
// today's session from the chat, Apply in the chat, the food plate, what-if and photo review. Tables from 0039.
import {
  db, rows, soft, localDay, isDate, num, pick, lower, myExercises, log, snapAge, screen, DAYS,
  type Tool, type Ctx, type Args, type Extra,
} from './lib.ts';
import { UI_APP, UI_MUSCLES } from './ui.ts';

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const needSnap = (c: Ctx) => { if (!c.snap) throw new Error(snapAge(c)); return c.snap; };
const oldApp = 'Update the app (0.69 or newer) and open Today once: this needs its new numbers.';
const r1 = (x: number) => Math.round(x * 10) / 10;

/** A form for the client to show (elicitation, 2026-07-28). Only used when the client said it can show one. */
export const form = (key: string, message: string, properties: Args, required: string[] = []) =>
  ({ __input: { [key]: { method: 'elicitation/create', params: { mode: 'form', message, requestedSchema: { type: 'object', properties, required } } } } });
/** The user's answer to a form, if this call carries one. */
const answer = (x: Extra, key: string) => x.input?.[key] ?? null;

// ------------------------------------------------------------------ screens (ideas 11-15, 17)
export const SCREEN_TOOLS: Tool[] = [
  {
    name: 'show_chart', title: 'Show a chart', ui: UI_APP,
    description: 'Draw a chart in the chat: e1RM of one lift, the recovery score, the weight 7-day average, or daily calories and protein. Use it whenever you talk about a trend. Also returns the numbers.',
    inputSchema: { type: 'object', required: ['metric'], properties: {
      metric: { type: 'string', enum: ['lift', 'recovery', 'weight', 'food'] }, exercise: { type: 'string', description: 'For lift: the exercise name.' },
      days: { type: 'number', description: 'How many days back (default 90 for lift and weight, 30 for recovery and food; at most 120).' } } },
    run: async (c, a) => {
      const s = needSnap(c); if (!s.series) throw new Error(oldApp);
      const days = Math.max(7, Math.min(120, Number(a.days) || (a.metric === 'lift' || a.metric === 'weight' ? 90 : 30)));
      const from = addDays(s.today ?? localDay(c.tz), -days);
      const since = <T extends { d: string }>(xs: T[]) => xs.filter((p) => p.d >= from);
      let series: Args[]; let title: string;
      switch (a.metric) {
        case 'lift': {
          const name = pick(Object.keys(s.series.lifts).map((n) => ({ name: n })), a.exercise).name;
          series = [{ label: `${name} e1RM`, unit: 'kg', pts: since(s.series.lifts[name]) }]; title = name; break;
        }
        case 'recovery': series = [{ label: 'Recovery score', unit: '', pts: since(s.series.score), target: c.snap?.rules?.recovery?.restScoreBelow ?? null }]; title = 'Recovery'; break;
        case 'weight': series = [{ label: 'Weight, 7-day average', unit: 'kg', pts: since(s.series.weight), target: c.snap?.rules?.body?.goalWeightKg ?? null }]; title = 'Weight'; break;
        case 'food': {
          const f = since(s.series.food);
          const tg = (await soft(rows(db.from('nutrition_targets').select('kcal,protein').eq('user_id', c.uid).is('deleted_at', null).order('start_date', { ascending: false }).limit(1)), []))[0];
          series = [{ label: 'Calories', unit: 'kcal', bars: true, pts: f.map((x) => ({ d: x.d, v: x.kcal })), target: tg?.kcal ?? null },
            { label: 'Protein', unit: 'g', bars: true, pts: f.map((x) => ({ d: x.d, v: x.protein })), target: tg?.protein ?? null }];
          title = 'Food'; break;
        }
        default: throw new Error('metric: lift, recovery, weight or food.');
      }
      const text = series.map((x) => {
        const p = (x.pts as { d: string; v: number | null }[]).filter((q) => q.v !== null);
        return p.length ? `${x.label}: ${p[0].v} (${p[0].d}) → ${p.at(-1)!.v} (${p.at(-1)!.d}), ${p.length} points${x.target ? `, target ${x.target}` : ''}. Points: ${p.map((q) => `${q.d.slice(5)} ${q.v}`).join(', ')}`
          : `${x.label}: no data in this period.`;
      }).join('\n');
      return screen(`${text}\n(The user sees this as a chart.)`, { view: 'chart', title, series });
    },
  },
  {
    name: 'show_session', title: "Today's session card", ui: UI_APP,
    description: "Show the next session the app will give (weights × reps per set) as a card the user can edit in the chat: change weights, reps and sets, skip or reorder exercises, swap for one with the same movement, then Send to the app. Also returns the plan as text.",
    inputSchema: { type: 'object', properties: {} },
    run: async (c) => {
      const s = needSnap(c); const n = s.nextSession as Args | null;
      if (!n) return { note: 'No next session: the program is empty.' };
      if (!n.dayType || !n.exercises?.[0]?.id) throw new Error(oldApp);
      const mine = (s.mine ?? []).filter((m) => m.active);
      const ids = s.ids ?? {};
      const exercises = (n.exercises as Args[]).map((e) => {
        const me = mine.find((m) => m.name === e.name);
        const swaps = me?.movement ? mine.filter((m) => m.name !== e.name && m.movement === me.movement && ids[m.name]).map((m) => ({ id: ids[m.name], name: m.name })) : [];
        return { id: e.id, name: e.name, why: e.why, plan: e.plan, swaps };
      });
      const text = `${n.day} session${n.adjust ? ` (${n.adjust})` : ''}${n.skippedForInjury?.length ? `; left out for an injury: ${n.skippedForInjury.join(', ')}` : ''}:\n`
        + exercises.map((e) => `- ${e.name}: ${(e.plan as { w: number; r: number }[]).map((p) => `${p.w}×${p.r}`).join(', ')}${e.why ? ` (${e.why})` : ''}${e.swaps.length ? ` [swaps: ${e.swaps.map((x) => x.name).join(', ')}]` : ''}`).join('\n')
        + '\n(The user sees an editable card with a Send to the app button. You can also send an edited plan yourself with send_session.)';
      return screen(text, { view: 'session', day: n.day, dayType: n.dayType, date: s.today ?? localDay(c.tz), adjust: n.adjust ?? null, skipped: n.skippedForInjury ?? [], exercises });
    },
  },
  {
    name: 'show_suggestions', title: 'Suggestions with Apply', ui: UI_APP,
    description: 'Show the suggested changes waiting for the user, with Apply and Dismiss buttons right in the chat (and the ones decided in the last 7 days). Apply approves it; the app checks and applies it the next time it opens.',
    inputSchema: { type: 'object', properties: {} },
    run: async (c) => {
      const since = new Date(Date.now() - 7 * 864e5).toISOString();
      const all = await rows(db.from('coach_proposals').select('id,created_at,kind,summary,reason,status,fail_reason,decided_at').eq('user_id', c.uid).is('deleted_at', null).order('created_at', { ascending: false }).limit(40));
      const items = all.filter((p) => p.status === 'pending' || (p.decided_at ?? p.created_at) >= since).slice(0, 15);
      const text = items.length ? items.map((p) => `- [${p.status}] ${p.summary}${p.fail_reason ? ` (failed: ${p.fail_reason})` : ''}`).join('\n') : 'No suggestions.';
      return screen(text, { view: 'suggestions', items });
    },
  },
  {
    name: 'show_muscles', title: 'Muscle map', ui: UI_MUSCLES,
    description: "Show the app's body chart (front and back) coloured by muscle recovery now, this week's sets per muscle, or 4-week strength change per muscle. Also returns the numbers.",
    inputSchema: { type: 'object', properties: { view: { type: 'string', enum: ['recovery', 'sets', 'strength'], description: 'Default recovery.' } } },
    run: async (c, a) => {
      const s = needSnap(c); const mode = ['sets', 'strength'].includes(a.view) ? a.view : 'recovery';
      let values: Record<string, number | null> = {};
      if (mode === 'recovery') values = (s.muscleRecoveryPct as Record<string, number>) ?? {};
      else if (mode === 'sets') { if (!s.weekSets) throw new Error(oldApp); values = s.weekSets; }
      else {
        const by: Record<string, number[]> = {};
        for (const l of (s.lifts as Args[] | undefined) ?? []) if (l.muscle && l.change4wPct !== null) (by[l.muscle] ??= []).push(l.change4wPct / 100);
        values = Object.fromEntries(Object.entries(by).map(([m, v]) => [m, v.reduce((x, y) => x + y, 0) / v.length]));
      }
      const labels = s.muscles ?? {};
      const title = mode === 'recovery' ? 'Muscle recovery now' : mode === 'sets' ? 'Sets this week' : 'Strength change, 4 weeks';
      const fmt = (v: number) => mode === 'recovery' ? `${Math.round(v)}%` : mode === 'sets' ? `${r1(v)} sets` : `${v > 0 ? '+' : ''}${r1(v * 100)}%`;
      if (!Object.values(values).some((v) => v !== null && v !== undefined)) return { note: `${title}: no data yet. ${snapAge(c)}` };
      const text = `${title}: ` + Object.entries(values).filter(([, v]) => v !== null).sort((x, y) => (x[1] as number) - (y[1] as number)).map(([m, v]) => `${labels[m] ?? m} ${fmt(v as number)}`).join(', ');
      return screen(text, { view: 'muscles', mode, title, values, labels });
    },
  },
  {
    name: 'food_plate', title: "Close today's food gap", ui: UI_APP,
    description: "What to eat for the rest of today to reach the calorie and protein target, built from foods the user logged often in the last 30 days (their usual portions), protein first. The user can log each food with one tap in the chat.",
    inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD, default today.' } } },
    run: async (c, a) => {
      const date = isDate(a.date) ? a.date : localDay(c.tz);
      const tg = (await rows(db.from('nutrition_targets').select('start_date,kcal,protein').eq('user_id', c.uid).is('deleted_at', null).lte('start_date', date).order('start_date', { ascending: false }).limit(1)))[0];
      if (!tg) throw new Error('No calorie target set in the app.');
      const recent = await rows(db.from('food_entries').select('date,meal,name,grams,kcal,protein,net_carbs,fat').eq('user_id', c.uid).is('deleted_at', null).gte('date', addDays(date, -30)).lte('date', date));
      const today = recent.filter((e) => e.date === date);
      const eaten = today.reduce((t, e) => ({ kcal: t.kcal + Number(e.kcal), protein: t.protein + Number(e.protein) }), { kcal: 0, protein: 0 });
      const gap = { kcal: Number(tg.kcal) - eaten.kcal, protein: Number(tg.protein) - eaten.protein };
      const plan = plate(recent.filter((e) => e.date !== date), gap, mealNow(c));
      const text = `Target ${tg.kcal} kcal and ${tg.protein} g protein; eaten ${Math.round(eaten.kcal)} kcal and ${Math.round(eaten.protein)} g. Left: ${Math.round(gap.kcal)} kcal, ${Math.round(gap.protein)} g protein.\n`
        + (plan.items.length ? `Plate from usual foods: ${plan.items.map((f) => `${f.name} ${f.grams} g (${Math.round(f.kcal)} kcal, ${r1(f.protein)} g protein)`).join('; ')}. Total ${Math.round(plan.total.kcal)} kcal, ${Math.round(plan.total.protein)} g protein.` : plan.note)
        + '\n(The user sees a card with Log buttons. Don\'t log these yourself unless asked.)';
      return screen(text, { view: 'plate', gap, total: plan.total, items: plan.items, note: plan.note });
    },
  },
  {
    name: 'what_if', title: 'What if…', ui: UI_APP,
    description: "Sliders for 'what if': sleep, recovery score, sleep debt, days off and alcohol against the user's own fitted strength model (how strong a session is likely to be, in % vs usual), and calories per day for a number of weeks against the weight change (kcal per kg from the app). Also answers one scenario in text if you pass values.",
    inputSchema: { type: 'object', properties: {
      sleep_h: { type: 'number' }, score: { type: 'number' }, debt_h: { type: 'number' }, days_off: { type: 'number' }, alcohol: { type: 'boolean' },
      kcal_change: { type: 'number', description: 'Calories per day vs the current target, e.g. -300.' }, weeks: { type: 'number' } } },
    run: async (c, a) => {
      const s = needSnap(c); if (s.model === undefined || s.energy === undefined) throw new Error(oldApp);
      const goal = Number(c.snap?.rules?.recovery?.sleepTargetH ?? 8);
      const last = (s.mornings as Args[] | null)?.at(-1) ?? null;
      const now = { sleep: num(a.sleep_h) ?? last?.sleepH ?? goal, score: num(a.score) ?? last?.score ?? 70, debt: num(a.debt_h) ?? num(s.sleepDebtH) ?? 0,
        off: Math.min(4, Math.max(1, num(a.days_off) ?? 2)), alcohol: a.alcohol ? 1 : 0, kcal: num(a.kcal_change) ?? 0, weeks: Math.max(1, Math.min(52, num(a.weeks) ?? 8)) };
      const m = s.model; const e = s.energy;
      const weightKg = (s.weight as Args | null)?.avg7 ?? null;
      let text = '';
      if (m) {
        const x: Record<string, number | null> = { score: now.score, sleep: now.sleep - goal, debt: now.debt, alcohol: now.alcohol, off: now.off, fresh: m.coef.fresh?.mean ?? null };
        let tot = 0; for (const [k, cf] of Object.entries(m.coef)) if (x[k] !== null && x[k] !== undefined) tot += cf.b * ((x[k] as number) - cf.mean);
        text += `Strength model (${m.n} sessions, typical miss ±${r1(m.sd)}%): with ${now.sleep} h sleep, score ${now.score}, ${now.debt} h debt, ${now.off} days off${now.alcohol ? ', alcohol' : ''}: ${tot >= 0 ? '+' : ''}${r1(tot)}% vs a usual session. Coefficients per unit: ${Object.entries(m.coef).map(([k, cf]) => `${k} ${r1(cf.b * 100) / 100}`).join(', ')}.\n`;
      } else text += 'Not enough sessions yet for the strength model.\n';
      if (e) { const kg = now.kcal * 7 * now.weeks / e.kcalPerKg; text += `Energy: ${now.kcal > 0 ? '+' : ''}${now.kcal} kcal a day for ${now.weeks} weeks ≈ ${kg >= 0 ? '+' : ''}${r1(kg)} kg (${e.kcalPerKg} kcal per kg)${weightKg ? `, from ${weightKg} kg` : ''}. Maintenance ${e.maintenance ?? '?'}, target ${e.targetKcal ?? '?'} kcal.`; }
      return screen(text + '\n(The user sees sliders to try other values.)', { view: 'whatif', model: m, energy: e ? { ...e, weightKg } : null, sleepGoal: goal, now,
        note: 'An estimate from your own history: real days vary. Weight uses the app\'s kcal per kg; water and glycogen add noise in the first weeks.' });
    },
  },
  {
    name: 'send_session', write: true, title: "Send today's session to the app",
    description: "Send today's session as edited in the chat to the app: exercises in order, each with its sets (kg as loaded × reps). It shows on Train with a switch to use it. from_screen is set by the session card when the user taps Send (then it is ready to use); if you call it yourself it waits for the user to tap Use today in the app.",
    inputSchema: { type: 'object', required: ['day', 'exercises'], properties: {
      day: { type: 'string', enum: DAYS }, date: { type: 'string' }, note: { type: 'string' }, from_screen: { type: 'boolean' },
      exercises: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' },
        sets: { type: 'array', items: { type: 'object', properties: { w: { type: 'number' }, r: { type: 'number' } }, required: ['w', 'r'] } } }, required: ['sets'] } } } },
    run: async (c, a) => {
      if (!DAYS.includes(a.day)) throw new Error('day: push, pull, legs, upper, lower or abs.');
      const date = isDate(a.date) ? a.date : localDay(c.tz);
      if (date !== localDay(c.tz)) throw new Error('Only today\'s session can be sent.');
      const ex = await myExercises(c.uid);
      if (!Array.isArray(a.exercises) || !a.exercises.length || a.exercises.length > 15) throw new Error('Give 1 to 15 exercises.');
      const list = a.exercises.map((x: Args) => {
        const e = x.id ? ex.find((y) => y.id === x.id) : pick(ex, x.name);
        if (!e) throw new Error(`Unknown exercise ${x.id ?? x.name}.`);
        const sets = (Array.isArray(x.sets) ? x.sets : []).map((s: Args) => ({ w: Math.round(Number(s.w) * 100) / 100, r: Math.round(Number(s.r)) }))
          .filter((s: { w: number; r: number }) => s.w >= 0 && s.w < 1000 && s.r >= 1 && s.r <= 50).slice(0, 10);
        if (!sets.length) throw new Error(`${e.name}: give at least one set.`);
        return { id: e.id, name: e.name, sets };
      });
      const nSets = list.reduce((n: number, x: { sets: unknown[] }) => n + x.sets.length, 0);
      const summary = `${a.day[0].toUpperCase() + a.day.slice(1)} session today: ${list.length} exercises, ${nSets} sets`;
      // One plan per day: an older one still waiting is replaced.
      await db.from('coach_proposals').update({ status: 'dismissed', decided_at: new Date().toISOString() }).eq('user_id', c.uid).eq('kind', 'session_plan').in('status', ['pending', 'approved']).contains('payload', { date });
      const status = a.from_screen ? 'approved' : 'pending';
      const { data, error } = await db.from('coach_proposals').insert({ user_id: c.uid, kind: 'session_plan', summary, reason: String(a.note ?? 'Edited in the chat').slice(0, 1000), status,
        decided_at: status === 'approved' ? new Date().toISOString() : null,
        payload: { date, day: a.day, note: typeof a.note === 'string' ? a.note.slice(0, 300) : null, exercises: list.map((x: Args) => ({ id: x.id, sets: x.sets })) } }).select('id').single();
      if (error) throw new Error(error.message);
      await log(c, 'send_session', summary, a, { table: 'coach_proposals', id: data.id });
      return { sent: summary, plan: list.map((x: Args) => `${x.name} ${x.sets.map((s: Args) => `${s.w}×${s.r}`).join(', ')}`), status: status === 'approved' ? 'Ready on Train (switch on).' : 'On Train with a switch; the user turns it on.' };
    },
  },
  {
    name: 'decide_suggestion', write: true, title: 'Apply or dismiss a suggestion',
    description: "Approve (apply) or dismiss a pending suggestion, for when the user says so in the chat or taps the button on the suggestions card. Approved suggestions are checked and applied by the app the next time it opens; if one no longer fits it is marked failed with the reason. Only when the user clearly decided.",
    inputSchema: { type: 'object', required: ['id', 'action'], properties: { id: { type: 'string' }, action: { type: 'string', enum: ['apply', 'dismiss'] } } },
    run: async (c, a) => {
      const status = a.action === 'apply' ? 'approved' : a.action === 'dismiss' ? 'dismissed' : null;
      if (!status) throw new Error('action: apply or dismiss.');
      const { data, error } = await db.from('coach_proposals').update({ status, decided_at: new Date().toISOString() }).eq('id', a.id).eq('user_id', c.uid).eq('status', 'pending').is('deleted_at', null).select('summary');
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error('No pending suggestion with that id (already decided?).');
      await log(c, 'decide_suggestion', `${status === 'approved' ? 'Approved' : 'Dismissed'}: ${data[0].summary}`, a, { table: 'coach_proposals', id: a.id });
      return { [status]: data[0].summary, next: status === 'approved' ? 'The app applies it the next time it opens (Today).' : undefined };
    },
  },
];

/** The meal for "now" in the user's time zone. */
function mealNow(c: Ctx) {
  let h = 12;
  try { h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: c.tz, hour: '2-digit', hour12: false }).format(new Date())); } catch { /* default noon */ }
  return h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 21 ? 'dinner' : 'snacks';
}

/**
 * The food plate (idea 15): the user's usual foods (logged at least twice in 30 days, with grams), protein-dense ones
 * first while protein is short, then the most usual other food for the calories left. Portions are the usual
 * portion, cut to fit the calories left. At most 4 foods.
 */
export function plate(entries: Args[], gap: { kcal: number; protein: number }, meal: string) {
  const by = new Map<string, { name: string; n: number; g: number; kcal: number; protein: number; carbs: number; fat: number }>();
  for (const e of entries) {
    const g = Number(e.grams); if (!(g > 0)) continue;
    const k = lower(e.name); const x = by.get(k) ?? { name: e.name, n: 0, g: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
    x.n++; x.g += g; x.kcal += Number(e.kcal); x.protein += Number(e.protein); x.carbs += Number(e.net_carbs); x.fat += Number(e.fat);
    by.set(k, x);
  }
  const foods = [...by.values()].filter((x) => x.n >= 2 && x.kcal > 0).map((x) => ({ name: x.name, n: x.n, portion: x.g / x.n,
    per: { kcal: x.kcal / x.g, protein: x.protein / x.g, carbs: x.carbs / x.g, fat: x.fat / x.g } }));
  const items: Args[] = []; const total = { kcal: 0, protein: 0 };
  if (gap.kcal < 100 && gap.protein < 10) return { items, total, note: 'Target reached for today.' };
  if (!foods.length) return { items, total, note: 'Not enough logged foods with grams in the last 30 days to build a plate.' };
  const add = (f: typeof foods[number], grams: number) => {
    const g = Math.max(10, Math.round(grams / 5) * 5);
    const it = { name: f.name, grams: g, kcal: Math.round(f.per.kcal * g), protein: r1(f.per.protein * g), net_carbs: r1(f.per.carbs * g), fat: r1(f.per.fat * g), meal };
    items.push(it); total.kcal += it.kcal; total.protein += it.protein;
  };
  const used = new Set<string>();
  const dense = [...foods].sort((x, y) => y.per.protein / y.per.kcal - x.per.protein / x.per.kcal || y.n - x.n);
  for (const f of dense) {
    if (items.length >= 3 || gap.protein - total.protein < 8 || gap.kcal - total.kcal < 80) break;
    if (f.per.protein / f.per.kcal < 0.06) break; // under 6 g protein per 100 kcal: not a protein food
    const room = gap.kcal - total.kcal;
    const needG = (gap.protein - total.protein) / f.per.protein;
    add(f, Math.min(f.portion * 1.5, needG, room / f.per.kcal)); used.add(f.name);
  }
  const left = gap.kcal - total.kcal;
  if (left > 150 && items.length < 4) {
    const filler = [...foods].filter((f) => !used.has(f.name)).sort((x, y) => y.n - x.n)[0];
    if (filler) add(filler, Math.min(filler.portion * 1.5, left / filler.per.kcal));
  }
  total.kcal = Math.round(total.kcal); total.protein = r1(total.protein);
  const notes = [];
  if (total.protein + 8 < gap.protein) notes.push(`Protein is still ${Math.round(gap.protein - total.protein)} g short: a shake or another protein food would close it.`);
  if (total.kcal + 200 < gap.kcal) notes.push(`About ${Math.round((gap.kcal - total.kcal) / 50) * 50} kcal are left after this plate: a normal meal fits.`);
  return { items, total, note: notes.join(' ') };
}

// ------------------------------------------------------------------ injuries (idea 18)
const INJ = 'id,area,side,started_on,status,healed_on,avoid_movements,avoid_exercises,ladder,checks,note,see_doctor_by';
async function injuryOf(c: Ctx, id: unknown) {
  const [i] = await rows(db.from('injuries').select(INJ).eq('user_id', c.uid).eq('id', String(id ?? '')).is('deleted_at', null).limit(1));
  if (!i) throw new Error('No injury with that id (see get_injuries).');
  return i;
}
async function avoidIds(c: Ctx, names: unknown) {
  if (!Array.isArray(names)) return undefined;
  const ex = await myExercises(c.uid);
  return names.slice(0, 20).map((n) => pick(ex, n).id);
}
function avoidMoves(c: Ctx, keys: unknown) {
  if (!Array.isArray(keys)) return undefined;
  const known = c.snap?.movements ?? {};
  const bad = keys.filter((k) => typeof k !== 'string' || (Object.keys(known).length && !(k in known)));
  if (bad.length) throw new Error(`Unknown movement ${bad.join(', ')}. Movements: ${Object.keys(known).join(', ')}.`);
  return keys.slice(0, 20) as string[];
}
const ladderOf = (xs: unknown, from = 1) => Array.isArray(xs) ? xs.slice(0, 8).map((t, i) => ({ step: from + i, text: String(t).slice(0, 200), done_on: null })) : undefined;
const painSchema = { pain: { type: 'integer', title: 'Pain now', description: '0 = none, 10 = worst', minimum: 0, maximum: 10 }, note: { type: 'string', title: 'Anything to add', maxLength: 200 } };

export const INJURY_TOOLS: Tool[] = [
  {
    name: 'get_injuries', title: 'Injuries',
    description: 'Active injuries (and healed ones with all=true): area, side, since, what the plan leaves out, the return ladder with steps done, daily pain checks (0-10) and the see-a-doctor date.',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean' } } },
    run: async (c, a) => {
      let q = db.from('injuries').select(INJ).eq('user_id', c.uid).is('deleted_at', null).order('started_on', { ascending: false }).limit(20);
      if (!a.all) q = q.eq('status', 'active');
      const ex = await myExercises(c.uid);
      return (await rows(q)).map((i) => ({ ...i, avoid_exercises: (i.avoid_exercises ?? []).map((id: string) => ex.find((e) => e.id === id)?.name ?? id),
        avoid_movements: (i.avoid_movements ?? []).map((m: string) => c.snap?.movements?.[m] ? `${m} (${c.snap.movements[m]})` : m) }));
    },
  },
  {
    name: 'log_injury', write: true, title: 'Log an injury',
    description: "Record an injury so the app works around it: area (e.g. 'front shoulder'), side, since when, movements to leave out (keys from find_exercises' movements, e.g. horizontal_press) and/or exercise names, a return ladder of 3-5 small steps (e.g. 'Machine chest press, empty, 2×15, no pain'), and a date to see a physio if it is not gone. The app then leaves those exercises out, asks for a 0-10 pain check each morning and shows the next step on Today.",
    inputSchema: { type: 'object', required: ['area'], properties: {
      area: { type: 'string' }, side: { type: 'string', enum: ['left', 'right', 'both'] }, started_on: { type: 'string', description: 'YYYY-MM-DD, default today.' },
      avoid_movements: { type: 'array', items: { type: 'string' } }, avoid_exercises: { type: 'array', items: { type: 'string' } },
      ladder: { type: 'array', items: { type: 'string' } }, note: { type: 'string' }, see_doctor_by: { type: 'string', description: 'YYYY-MM-DD; default 3 weeks from the start.' },
      pain: { type: 'number', description: 'Pain now 0-10, if the user said.' } } },
    run: async (c, a) => {
      const area = String(a.area ?? '').trim().slice(0, 60); if (!area) throw new Error('Give the area.');
      const started = isDate(a.started_on) ? a.started_on : localDay(c.tz);
      const row: Args = { user_id: c.uid, area, side: ['left', 'right', 'both'].includes(a.side) ? a.side : null, started_on: started,
        avoid_movements: avoidMoves(c, a.avoid_movements) ?? [], avoid_exercises: await avoidIds(c, a.avoid_exercises) ?? [], ladder: ladderOf(a.ladder) ?? [],
        checks: a.pain !== undefined ? [{ date: localDay(c.tz), pain: Math.max(0, Math.min(10, Math.round(Number(a.pain)))), note: null }] : [],
        note: typeof a.note === 'string' ? a.note.slice(0, 1000) : null, see_doctor_by: isDate(a.see_doctor_by) ? a.see_doctor_by : addDays(started, 21) };
      const { data, error } = await db.from('injuries').insert(row).select('id').single();
      if (error) throw new Error(error.message);
      await log(c, 'log_injury', `Injury: ${area}${row.side ? ` (${row.side})` : ''} since ${started}`, a, { table: 'injuries', id: data.id });
      return { saved: data.id, leftOut: { movements: row.avoid_movements, exercises: row.avoid_exercises.length }, ladder: row.ladder.length, seeDoctorBy: row.see_doctor_by,
        next: 'The app leaves these out of the plan from the next time Train opens.' };
    },
  },
  {
    name: 'update_injury', write: true, title: 'Update an injury',
    description: "Update an injury: today's pain (0-10), a ladder step done, more steps, what to leave out, the doctor date, or healed. With no changes and a chat that can show forms, it asks the user for today's pain.",
    inputSchema: { type: 'object', required: ['id'], properties: {
      id: { type: 'string' }, pain: { type: 'number' }, step_done: { type: 'number' }, add_steps: { type: 'array', items: { type: 'string' } },
      avoid_movements: { type: 'array', items: { type: 'string' } }, avoid_exercises: { type: 'array', items: { type: 'string' } },
      see_doctor_by: { type: 'string' }, healed: { type: 'boolean' }, note: { type: 'string' } } },
    run: async (c, a, x) => {
      const i = await injuryOf(c, a.id);
      const reply = answer(x, 'pain');
      if (reply) {
        if (reply.action !== 'accept') return { cancelled: 'The user did not fill in the pain check.' };
        a = { ...a, pain: reply.content?.pain, note: reply.content?.note ?? a.note };
      }
      const changes = ['pain', 'step_done', 'add_steps', 'avoid_movements', 'avoid_exercises', 'see_doctor_by', 'healed', 'note'].filter((k) => a[k] !== undefined);
      if (!changes.length) {
        if (x.canElicit) return form('pain', `Pain check: ${i.area}`, painSchema, ['pain']);
        throw new Error('Nothing to change. Ask the user for today\'s pain (0-10).');
      }
      const today = localDay(c.tz);
      const up: Args = { updated_at: new Date().toISOString() };
      if (a.pain !== undefined) {
        const p = Math.max(0, Math.min(10, Math.round(Number(a.pain)))); if (!Number.isFinite(p)) throw new Error('Pain 0-10.');
        up.checks = [...(i.checks ?? []).filter((x: Args) => x.date !== today), { date: today, pain: p, note: typeof a.note === 'string' ? a.note.slice(0, 200) : null }].slice(-120);
      } else if (typeof a.note === 'string') up.note = a.note.slice(0, 1000);
      if (a.step_done !== undefined) up.ladder = (i.ladder ?? []).map((s: Args) => s.step === Number(a.step_done) ? { ...s, done_on: today } : s);
      if (a.add_steps !== undefined) { const base = up.ladder ?? i.ladder ?? []; up.ladder = [...base, ...(ladderOf(a.add_steps, base.length + 1) ?? [])].slice(0, 12); }
      if (a.avoid_movements !== undefined) up.avoid_movements = avoidMoves(c, a.avoid_movements);
      if (a.avoid_exercises !== undefined) up.avoid_exercises = await avoidIds(c, a.avoid_exercises);
      if (isDate(a.see_doctor_by)) up.see_doctor_by = a.see_doctor_by;
      if (a.healed === true) { up.status = 'healed'; up.healed_on = today; }
      const { error } = await db.from('injuries').update(up).eq('id', i.id).eq('user_id', c.uid);
      if (error) throw new Error(error.message);
      await log(c, 'update_injury', `${i.area}: ${changes.map((k) => k === 'pain' ? `pain ${up.checks.at(-1).pain}` : k.replace('_', ' ')).join(', ')}`, a, { table: 'injuries', id: i.id });
      const checks = (up.checks ?? i.checks ?? []) as Args[];
      return { updated: changes, painTrend: checks.slice(-7).map((x) => `${x.date.slice(5)} ${x.pain}`).join(', '), status: up.status ?? i.status };
    },
  },
];

// ------------------------------------------------------------------ goals (idea 20)
const GOAL = 'id,kind,title,exercise_id,habit,start_value,target_value,start_date,by_date,status,note';
const HABITS = ['sessions_per_week', 'protein_days', 'sleep_7h', 'steps_days'];
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** Same maths as the app (coachday.ts goalProgress). */
export function progress(g: Args, current: number | null, today: string) {
  const total = Math.max(1, days(g.start_date, g.by_date));
  const expected = Math.max(0, Math.min(1, days(g.start_date, today) / total));
  if (current === null) return { current, pct: null, expected, onTrack: null, daysLeft: Math.max(0, days(today, g.by_date)) };
  if (g.kind === 'habit') return { current, pct: Math.min(1, current / Number(g.target_value)), expected, onTrack: current >= Number(g.target_value) ? true : null, daysLeft: Math.max(0, days(today, g.by_date)) };
  const start = g.start_value === null ? current : Number(g.start_value);
  const span = Number(g.target_value) - start;
  const pct = span === 0 ? 1 : Math.max(0, Math.min(1, (current - start) / span));
  return { current, pct: r1(pct * 100) / 100, expected: r1(expected * 100) / 100, onTrack: pct + 0.1 >= expected, daysLeft: Math.max(0, days(today, g.by_date)) };
}

export const GOAL_TOOLS: Tool[] = [
  {
    name: 'get_goals', title: 'Goals',
    description: 'Goals with a date and how far along each is (value now from the app, % done vs % of time gone, on track or behind). all=true also shows done and dropped ones.',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean' } } },
    run: async (c, a) => {
      let q = db.from('coach_goals').select(GOAL).eq('user_id', c.uid).is('deleted_at', null).order('by_date');
      if (!a.all) q = q.eq('status', 'active');
      const today = localDay(c.tz);
      return (await rows(q)).map((g) => ({ ...g, progress: g.status === 'active' ? progress(g, c.snap?.goals?.[g.id] ?? null, today) : undefined,
        note: g.note ?? undefined, ...(c.snap?.goals && !(g.id in c.snap.goals) && g.status === 'active' ? { valueNow: 'Shows after the app is opened once.' } : {}) }));
    },
  },
  {
    name: 'set_goal', write: true, title: 'Set a goal',
    description: "Add a goal with a date, tracked on Today: weight (kg, 7-day average), lift (e1RM kg of one exercise), waist (cm), or a weekly habit (sessions_per_week, protein_days, sleep_7h, steps_days: target = days or sessions per week). The start value is taken from the app's numbers when not given. If the target or date is missing and the chat can show forms, the user is asked.",
    inputSchema: { type: 'object', required: ['kind'], properties: {
      kind: { type: 'string', enum: ['weight', 'lift', 'waist', 'habit'] }, title: { type: 'string' }, target: { type: 'number' }, by_date: { type: 'string', description: 'YYYY-MM-DD' },
      exercise: { type: 'string' }, habit: { type: 'string', enum: HABITS }, start_value: { type: 'number' }, note: { type: 'string' } } },
    run: async (c, a, x) => {
      const reply = answer(x, 'goal');
      if (reply) {
        if (reply.action !== 'accept') return { cancelled: 'The user did not set the goal.' };
        a = { ...a, target: reply.content?.target ?? a.target, by_date: reply.content?.by_date ?? a.by_date };
      }
      if (!['weight', 'lift', 'waist', 'habit'].includes(a.kind)) throw new Error('kind: weight, lift, waist or habit.');
      if ((a.target === undefined || !isDate(a.by_date)) && x.canElicit) {
        return form('goal', 'New goal', {
          target: { type: 'number', title: a.kind === 'habit' ? 'Times per week' : `Target (${a.kind === 'waist' ? 'cm' : 'kg'})` },
          by_date: { type: 'string', format: 'date', title: 'By when' } }, ['target', 'by_date']);
      }
      const target = Number(a.target); if (!Number.isFinite(target)) throw new Error('Give the target.');
      if (!isDate(a.by_date)) throw new Error('Give by_date (YYYY-MM-DD).');
      const today = localDay(c.tz);
      if (a.by_date <= today) throw new Error('by_date must be in the future.');
      let exercise_id: string | null = null; let start = num(a.start_value); let title = typeof a.title === 'string' ? a.title.slice(0, 120) : '';
      if (a.kind === 'lift') {
        const e = pick(await myExercises(c.uid), a.exercise); exercise_id = e.id;
        start ??= ((c.snap?.lifts as Args[] | undefined) ?? []).find((l) => l.name === e.name)?.e1rm ?? null;
        title ||= `${e.name} e1RM ${target} kg`;
      } else if (a.kind === 'weight') { start ??= (c.snap?.weight as Args | null)?.avg7 ?? null; title ||= `Weight ${target} kg`; }
      else if (a.kind === 'waist') {
        start ??= (await soft(rows(db.from('measurements').select('date,value_cm').eq('user_id', c.uid).eq('site', 'waist').is('deleted_at', null).order('date', { ascending: false }).limit(1)), []))[0]?.value_cm ?? null;
        title ||= `Waist ${target} cm`;
      } else {
        if (!HABITS.includes(a.habit)) throw new Error(`habit: ${HABITS.join(', ')}.`);
        if (!(target >= 1 && target <= 7)) throw new Error('A habit target is 1 to 7 per week.');
        title ||= { sessions_per_week: `${target} sessions a week`, protein_days: `Protein on ${target} days a week`, sleep_7h: `7 h sleep on ${target} nights a week`, steps_days: `Step goal on ${target} days a week` }[a.habit as string]!;
      }
      const { data, error } = await db.from('coach_goals').insert({ user_id: c.uid, kind: a.kind, title, exercise_id, habit: a.kind === 'habit' ? a.habit : null,
        start_value: start, target_value: target, start_date: today, by_date: a.by_date, note: typeof a.note === 'string' ? a.note.slice(0, 500) : null }).select('id').single();
      if (error) throw new Error(error.message);
      await log(c, 'set_goal', `Goal: ${title} by ${a.by_date}`, a, { table: 'coach_goals', id: data.id });
      return { saved: data.id, title, start, target, by: a.by_date };
    },
  },
  {
    name: 'update_goal', write: true, title: 'Update a goal',
    description: 'Change a goal: mark it done or dropped, or move its target or date.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string' }, status: { type: 'string', enum: ['active', 'done', 'dropped'] }, target: { type: 'number' }, by_date: { type: 'string' }, note: { type: 'string' } } },
    run: async (c, a) => {
      const up: Args = { updated_at: new Date().toISOString() };
      if (['active', 'done', 'dropped'].includes(a.status)) up.status = a.status;
      if (a.target !== undefined) { const t = Number(a.target); if (!Number.isFinite(t)) throw new Error('target must be a number.'); up.target_value = t; }
      if (isDate(a.by_date)) up.by_date = a.by_date;
      if (typeof a.note === 'string') up.note = a.note.slice(0, 500);
      if (Object.keys(up).length < 2) throw new Error('Nothing to change.');
      const { data, error } = await db.from('coach_goals').update(up).eq('id', a.id).eq('user_id', c.uid).is('deleted_at', null).select('title');
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error('No goal with that id.');
      await log(c, 'update_goal', `Goal ${data[0].title}: ${Object.keys(up).filter((k) => k !== 'updated_at').join(', ')}`, a, { table: 'coach_goals', id: a.id });
      return { updated: data[0].title };
    },
  },
];

// ------------------------------------------------------------------ messages and debriefs (ideas 19, 23), photos (25)
export const MESSAGE_TOOLS: Tool[] = [
  {
    name: 'send_message', write: true, title: 'Note to the app',
    description: 'Leave a short note for the user in the app (Today, coach card) until they tap Got it, or until it expires: a reminder, a focus for the week, a heads-up. At most 400 characters; plain words.',
    inputSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string' }, days: { type: 'number', description: 'Show for this many days (default 7, at most 30).' } } },
    run: async (c, a) => {
      const text = String(a.text ?? '').trim().slice(0, 400); if (!text) throw new Error('Empty message.');
      const until = addDays(localDay(c.tz), Math.max(1, Math.min(30, Number(a.days) || 7)));
      const { data, error } = await db.from('coach_messages').insert({ user_id: c.uid, kind: 'message', text, show_until: until }).select('id').single();
      if (error) throw new Error(error.message);
      await log(c, 'send_message', `Message: ${text}`, a, { table: 'coach_messages', id: data.id });
      return { sent: true, showsUntil: until };
    },
  },
  {
    name: 'post_debrief', write: true, title: 'Session debrief',
    description: "Write a debrief of one lifting session (3-5 short lines: what went up, what held back, one thing for next time). It shows on that session in the app's history. Default: the latest session. Replaces an earlier debrief of the same session.",
    inputSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string' }, date: { type: 'string', description: 'The session date, YYYY-MM-DD (default the latest session).' } } },
    run: async (c, a) => {
      const text = String(a.text ?? '').trim().slice(0, 1200); if (!text) throw new Error('Empty debrief.');
      let q = db.from('sessions').select('id,date,day_type').eq('user_id', c.uid).is('deleted_at', null).order('date', { ascending: false }).order('started_at', { ascending: false }).limit(1);
      if (isDate(a.date)) q = q.eq('date', a.date);
      const [s] = await rows(q);
      if (!s) throw new Error(isDate(a.date) ? `No session on ${a.date}.` : 'No sessions yet.');
      await db.from('coach_messages').update({ deleted_at: new Date().toISOString() }).eq('user_id', c.uid).eq('kind', 'debrief').eq('session_id', s.id).is('deleted_at', null);
      const { data, error } = await db.from('coach_messages').insert({ user_id: c.uid, kind: 'debrief', text, session_id: s.id }).select('id').single();
      if (error) throw new Error(error.message);
      await log(c, 'post_debrief', `Debrief of ${s.day_type} ${s.date}`, a, { table: 'coach_messages', id: data.id });
      return { saved: `${s.day_type} session on ${s.date}` };
    },
  },
  {
    name: 'get_photos', title: 'Progress photos',
    description: "Look at the user's latest progress photos (small copies), or the ones of one check-in date. Only works when the user turned on 'Let the coach see my progress photos' in the app. Comment on change between dates, posture and lighting, kindly and factually.",
    inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD; default the latest photo day.' }, compare: { type: 'boolean', description: 'Also the photo day before it.' } } },
    run: async (c, a) => {
      if (c.settings.coach?.photos !== true) return { off: "Photo review is off. The user can turn it on in the app: Settings > Ask a coach > Let the coach see my progress photos." };
      let q = db.from('photos').select('id,date,pose').eq('user_id', c.uid).is('deleted_at', null).order('date', { ascending: false }).limit(40);
      if (isDate(a.date)) q = q.lte('date', a.date);
      const all = await rows(q);
      const dates = [...new Set(all.map((p) => p.date))].slice(0, a.compare ? 2 : 1);
      if (!dates.length) return { note: 'No progress photos yet.' };
      const pick6 = all.filter((p) => dates.includes(p.date)).slice(0, 6);
      const content: Args[] = [{ type: 'text', text: `Progress photos: ${pick6.map((p) => `${p.date} ${p.pose}`).join(', ')}.` }];
      let missing = 0;
      for (const p of pick6) {
        const { data } = await db.storage.from('photos').download(`${c.uid}/coach/${p.id}.jpg`);
        if (!data) { missing++; continue; }
        const b = new Uint8Array(await data.arrayBuffer());
        let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
        content.push({ type: 'text', text: `${p.date}, ${p.pose}:` }, { type: 'image', data: btoa(bin), mimeType: 'image/jpeg' });
      }
      if (missing) content.push({ type: 'text', text: `${missing} photo(s) have no small copy yet: the app makes them when Today opens.` });
      await log(c, 'get_photos', `Looked at photos of ${dates.join(' and ')}`, a);
      return { __result: { content } };
    },
  },
];
