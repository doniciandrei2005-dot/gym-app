// The stats lab's numbers: one value per day, morning or session (not averaged over a week like Progress > Numbers),
// over a longer history than the other screens load, because links need months.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import type { BodyData, DailyRow, RecoveryRow } from './body';
import { withNightSigns } from './body';
import type { BodyLog } from './bodylog';
import type { FoodData } from './food';
import { all, bodyweightToday, type TrainingData } from './training';
import { byExercise } from './stats';
import { f0, f1, f2, hm } from './metrics';
import { supabase } from '../lib/supabase';
import { addDays, localDate, uuid } from '../lib/dates';
import { dayTotals, completeDay, type Entry, type NutritionDay } from '../rules/nutrition';
import { flagWeighIns, clean } from '../rules/weight';
import { FULL_NIGHT_READINGS, HRV_MS_RANGE, hadAlcohol, isAway, verdictFor } from '../rules/recovery';
import { eveningMinutes } from '../rules/sleep';
import { formBySession } from '../rules/model';
import { series, sessionE1rm, weekStart } from '../rules/stats';
import type { Metric, P, Topic } from '../rules/metrics';
import { pairUp, type Board, type CompareSetup, type Filter, type LabSeries, type Row, type When } from '../rules/lab';
import { isLiftDay } from '../lib/days';

const HISTORY = 400;
/** What the lab adds to the data the other screens keep on the phone. */
export interface LabHistory { recovery: RecoveryRow[]; daily: DailyRow[]; entries: Entry[]; days: NutritionDay[]; steps: { date: string; steps: number }[]; partyDates: string[]; weighIns: BodyData['weighIns'] }

const DAILY = ['active_kcal', 'exercise_min', 'flights', 'daylight_min', 'walking_hr', 'resp_rate', 'wrist_temp', 'spo2'];
const FOOD_KEYS = ['kcal', 'protein', 'net_carbs', 'fat', 'fibre', 'sugar', 'salt', 'sat_fat', 'alcohol_g'] as const;
const nums = <T extends object>(x: T, keys: readonly string[]): T => { const o = { ...x } as Record<string, unknown>; for (const k of keys) o[k] = o[k] === null || o[k] === undefined ? null : Number(o[k]); return o as T; };

export async function loadLabHistory(): Promise<LabHistory> {
  const sb = supabase!, since = addDays(localDate(), -HISTORY);
  const rows = <T,>(table: string, cols: string, second = 'id') => all<T>((from, to) => sb.from(table).select(cols).is('deleted_at', null).gte('date', since).order('date').order(second).range(from, to) as unknown as PromiseLike<{ data: T[] | null; error: { message: string } | null }>);
  const [recovery, entries, days, steps, party, weighIns, daily] = await Promise.all([
    rows<RecoveryRow>('recovery_days', 'id,date,sleep_h,sleep_start,sleep_end,hrv_ms,hrv_samples,resting_hr,rhr_samples,alcohol,away,illness,soreness,tags,feel'),
    rows<Entry>('food_entries', 'id,date,' + FOOD_KEYS.join(',')),
    rows<NutritionDay>('nutrition_days', 'id,date,status,kcal,protein,carbs,fat,carbs_are_total,vague,creatine,source'),
    rows<{ date: string; steps: number }>('steps', 'date,steps'),
    rows<{ date: string }>('party_days', 'id,date'),
    rows<BodyData['weighIns'][number]>('weigh_ins', 'id,date,measured_at,weight_kg,not_fasted,source'),
    all<DailyRow>((from, to) => sb.from('health_daily').select('date,metric,value').in('metric', DAILY).gte('date', since).order('date').order('metric').range(from, to)).catch(() => [] as DailyRow[]),
  ]);
  const d = daily.map((x) => nums(x, ['value']));
  return {
    recovery: withNightSigns(recovery.map((x) => nums(x, ['sleep_h', 'hrv_ms', 'resting_hr', 'soreness', 'feel'])), d), daily: d,
    entries: entries.map((x) => nums(x, FOOD_KEYS)), days: days.map((x) => nums(x, ['kcal', 'protein', 'carbs', 'fat'])),
    steps: steps.map((x) => nums(x, ['steps'])), partyDates: party.map((x) => x.date), weighIns: weighIns.map((x) => nums(x, ['weight_kg'])),
  };
}

const has = (p: { date: string; y: number | null | undefined }): p is P => p.y !== null && p.y !== undefined && Number.isFinite(p.y);
/** Minutes after 18:00 as a clock time. */
export const bedClock = (m: number) => { const x = Math.round(m + 18 * 60) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const pct = (v: number) => `${v.toFixed(1)}%`;
const yes = (v: number) => (v >= 0.5 ? 'yes' : 'no');

export interface LabInput { s: Settings; t: TrainingData; b: BodyData | null; log: BodyLog | null; f: FoodData | null; h: LabHistory | null; today: string }
export interface LabData {
  series: LabSeries[];
  /** Kinds of session on record, in the order of the rotation. */ types: string[];
  /** Dates of the sessions of these kinds (all kinds when empty). */ sessions: (types: string[]) => string[];
  /** Party days (and the morning after), and days away. */ party: (d: string) => boolean; away: (d: string) => boolean;
}

export function buildLab({ s, t, b, log, f, h, today }: LabInput): LabData {
  const out: LabSeries[] = [];
  const add = (key: string, topic: Topic, label: string, unit: string, fmt: LabSeries['fmt'], when: When, more: string, less: string, fams: string[], pts: { date: string; y: number | null | undefined }[], x: Partial<LabSeries> = {}) => {
    const ps = pts.filter(has).sort((p, q) => p.date.localeCompare(q.date));
    if (ps.length >= 5) out.push({ key, topic, label, unit, fmt, when, more, less, fams, pts: ps, ...x });
  };
  const recovery = h?.recovery ?? b?.recovery ?? [], daily = h?.daily ?? b?.daily ?? [];
  const ctx = { trips: b?.trips ?? [], partyDates: [...new Set([...(h?.partyDates ?? []), ...(b?.partyDates ?? [])])] };
  const recBy = new Map(recovery.map((r) => [r.date, r]));

  // ---------------------------------------------------------------- mornings
  const m = (get: (r: RecoveryRow) => number | null | undefined) => recovery.map((r) => ({ date: r.date, y: get(r) }));
  add('sleep', 'Recovery', 'Sleep (night before)', 'h', hm, 'morning', 'longer sleep', 'shorter sleep', ['sleep'], m((r) => (r.sleep_h ? r.sleep_h : null)));
  add('bed', 'Recovery', 'Bedtime', '', bedClock, 'morning', 'later bedtime', 'earlier bedtime', ['sleep'], m((r) => (r.sleep_start ? eveningMinutes(Date.parse(r.sleep_start)) : null)));
  add('hrv', 'Recovery', 'HRV', 'ms', f0, 'morning', 'higher HRV', 'lower HRV', ['hrv'], m((r) => (r.hrv_ms && r.hrv_ms >= HRV_MS_RANGE[0] && r.hrv_ms <= HRV_MS_RANGE[1] ? r.hrv_ms : null)));
  // Whole nights only: earlier mornings came from another method that reads about 10 bpm higher.
  add('rhr', 'Recovery', 'Resting heart rate', 'bpm', f1, 'morning', 'higher resting heart rate', 'lower resting heart rate', ['rhr'], m((r) => ((r.rhr_samples ?? 0) >= FULL_NIGHT_READINGS ? r.resting_hr : null)));
  add('score', 'Recovery', 'Recovery score', '', f0, 'morning', 'higher recovery score', 'lower recovery score', ['hrv', 'rhr', 'sleep', 'resp', 'wrist'], m((r) => verdictFor(recovery, r.date, ctx, s.recovery).score));
  add('soreness', 'Recovery', 'Soreness', 'of 10', f1, 'morning', 'more soreness', 'less soreness', ['sore'], m((r) => r.soreness));
  add('resp', 'Recovery', 'Breathing rate', '/min', f1, 'morning', 'faster breathing at night', 'slower breathing at night', ['resp'], m((r) => r.resp_rate));
  add('wrist', 'Recovery', 'Wrist temperature', '°C', f2, 'morning', 'warmer wrist at night', 'cooler wrist at night', ['wrist'], m((r) => r.wrist_temp));
  add('spo2', 'Recovery', 'Blood oxygen', '%', f1, 'morning', 'higher blood oxygen', 'lower blood oxygen', ['spo2'], m((r) => r.spo2));
  add('alcohol', 'Recovery', 'Alcohol (evening before)', '', yes, 'morning', 'alcohol the evening before', 'no alcohol', ['alcohol'], recovery.map((r) => ({ date: r.date, y: Number(hadAlcohol(r.date, ctx, r)) })), { yesNo: true });
  const tags = new Map<string, number>();
  for (const r of recovery) for (const g of r.tags ?? []) tags.set(g, (tags.get(g) ?? 0) + 1);
  const firstTag = recovery.filter((r) => r.tags?.length).map((r) => r.date).sort()[0];
  for (const [g, n] of tags) if (n >= 5) add(`tag:${g}`, 'Recovery', `Tag: ${g}`, '', yes, 'morning', g, `no ${g.toLowerCase()}`, ['tag'], recovery.filter((r) => r.date >= firstTag).map((r) => ({ date: r.date, y: Number(!!r.tags?.includes(g)) })), { yesNo: true });
  const wi = h?.weighIns ?? b?.weighIns ?? [];
  const kg = new Map<string, number>();
  for (const w of flagWeighIns(wi, ctx.trips, s.body).filter(clean)) if (!kg.has(w.date)) kg.set(w.date, w.weight_kg);
  add('weight', 'Body', 'Weight, that morning', 'kg', f1, 'morning', 'higher weight', 'lower weight', ['weight'], [...kg].map(([date, y]) => ({ date, y })));

  // ---------------------------------------------------------------- food, whole days only
  if (h || f) {
    const entries = new Map<string, Entry[]>(), days = new Map((h?.days ?? f?.days ?? []).map((d) => [d.date, d]));
    for (const e of h?.entries ?? f?.entries ?? []) (entries.get(e.date) ?? entries.set(e.date, []).get(e.date)!).push(e);
    const ds = [...new Set([...entries.keys(), ...days.keys()])].filter((d) => d < today).sort()
      .map((date) => ({ date, t: dayTotals(date, today, entries.get(date) ?? [], days.get(date) ?? null, s.nutrition) })).filter((r) => completeDay(r.t) && r.t.kcal > 0);
    const food = (key: string, label: string, unit: string, name: string, get: (r: typeof ds[number]) => number | null, fmt = f0) => add(key, 'Food', label, unit, fmt, 'day', `more ${name}`, `${name === 'carbs' ? 'fewer' : 'less'} ${name}`, ['food'], ds.map((r) => ({ date: r.date, y: get(r) })));
    const eaten = (r: typeof ds[number]) => r.t.basis === 'entries';
    add('kcal', 'Food', 'Calories', 'kcal', f0, 'day', 'more calories', 'fewer calories', ['food'], ds.map((r) => ({ date: r.date, y: r.t.kcal })));
    food('protein', 'Protein', 'g', 'protein', (r) => r.t.protein);
    // Imported days hold total carbs, the app's own days net carbs: one kind only.
    food('carbs', 'Carbs', 'g', 'carbs', (r) => (r.t.carbsAreTotal ? null : r.t.carbs));
    food('fat', 'Fat', 'g', 'fat', (r) => r.t.fat);
    food('fibre', 'Fibre', 'g', 'fibre', (r) => (eaten(r) ? r.t.fibre : null));
    food('salt', 'Salt', 'g', 'salt', (r) => (eaten(r) ? r.t.salt : null), f1);
  }

  // ---------------------------------------------------------------- movement and cardio
  const dm = (k: string) => daily.filter((x) => x.metric === k && x.date < today).map((x) => ({ date: x.date, y: x.value }));
  add('steps', 'Cardio', 'Steps', 'steps', f0, 'day', 'more steps', 'fewer steps', ['move'], (h?.steps ?? log?.steps ?? []).filter((x) => x.date < today && x.steps > 0).map((x) => ({ date: x.date, y: x.steps })));
  add('active', 'Cardio', 'Active calories', 'kcal', f0, 'day', 'more active calories', 'fewer active calories', ['move', 'lift'], dm('active_kcal'));
  add('exercise', 'Cardio', 'Exercise minutes', 'min', f0, 'day', 'more exercise minutes', 'fewer exercise minutes', ['move', 'lift'], dm('exercise_min'));
  add('walkhr', 'Cardio', 'Walking heart rate', 'bpm', f0, 'day', 'higher walking heart rate', 'lower walking heart rate', ['walkhr'], dm('walking_hr'));
  add('daylight', 'Recovery', 'Daylight', 'min', f0, 'day', 'more daylight', 'less daylight', ['daylight'], dm('daylight_min'));
  const rides = (log?.cardio ?? []).filter((c) => c.kind !== 'check' && c.modality !== 'walk' && c.date < today);
  if (rides.length >= 5) {
    const first = rides.reduce((a, c) => (c.date < a ? c.date : a), today), min = new Map<string, number>();
    for (const c of rides) min.set(c.date, (min.get(c.date) ?? 0) + (c.minutes ?? 0));
    const ps: P[] = [];
    for (let d = first > addDays(today, -HISTORY) ? first : addDays(today, -HISTORY); d < today; d = addDays(d, 1)) ps.push({ date: d, y: min.get(d) ?? 0 });
    add('cardio', 'Cardio', 'Cardio minutes', 'min', f0, 'day', 'more cardio', 'less cardio', ['move'], ps);
  }

  // ---------------------------------------------------------------- lifting
  const per = byExercise(t, s.training.sore), bw = bodyweightToday(t);
  const form = formBySession(per, t.exercises, s.training.maxRepsForProjection, null);
  const past = t.sessions.filter((x) => x.date <= today), one = { session: true };
  const setsOf = new Map<string, number>();
  for (const z of t.sets) setsOf.set(z.session_id, (setsOf.get(z.session_id) ?? 0) + 1);
  // Sessions the app or you made lighter on purpose say nothing about strength.
  add('form', 'Training', 'Session strength', 'vs usual', (v) => pct(v), 'day', 'stronger session', 'weaker session', ['form'], past.filter((x) => !x.exclude_reason && form.has(x.id)).map((x) => ({ date: x.date, y: (form.get(x.id)! - 1) * 100 })), one);
  add('sets', 'Training', 'Sets in the session', 'sets', f0, 'day', 'more sets', 'fewer sets', ['lift'], past.filter((x) => setsOf.has(x.id)).map((x) => ({ date: x.date, y: setsOf.get(x.id)! })), one);
  add('rpe', 'Training', 'How hard it felt', 'of 10', f1, 'day', 'harder session', 'easier session', ['rpe', 'lift'], past.map((x) => ({ date: x.date, y: x.rpe })), one);
  add('length', 'Training', 'Session length', 'min', f0, 'day', 'longer session', 'shorter session', ['lift'], past.map((x) => { const n = x.started_at && x.ended_at ? (Date.parse(x.ended_at) - Date.parse(x.started_at)) / 60000 : 0; return { date: x.date, y: n >= 15 && n <= 240 ? n : null }; }), one);
  const dates = new Set(past.map((x) => x.date)), first = [...dates].sort()[0];
  if (first) {
    const ps: P[] = [];
    for (let d = first; d < today; d = addDays(d, 1)) ps.push({ date: d, y: Number(dates.has(d)) });
    add('lifted', 'Training', 'Lifting day', '', yes, 'day', 'lifting day', 'rest day', ['lift', 'form', 'rpe', 'move'], ps, { yesNo: true });
  }
  for (const e of t.exercises.filter((x) => x.active)) {
    const ps = (per.get(e.id) ?? []).filter((x) => x.counted).map((x) => ({ date: x.date, y: sessionE1rm(e, x.sets, s.training.maxRepsForProjection, bw) })).filter((p) => p.y > 0);
    if (ps.length >= 8) add(`lift:${e.id}`, 'Training', `${e.name}, estimated max`, 'kg', f1, 'day', `stronger ${e.name}`, `weaker ${e.name}`, ['form'], ps, { ...one, noSearch: true });
  }

  const kinds = [...new Set(t.sessions.map((x) => x.day_type))], order = s.training.rotation;
  const away = (d: string) => isAway(d, ctx, recBy.get(d));
  return {
    series: out, types: [...order.filter((k) => kinds.includes(k)), ...kinds.filter((k) => !order.includes(k))], away,
    sessions: (types) => t.sessions.filter((x) => !types.length || types.includes(x.day_type)).map((x) => x.date),
    party: (d) => ctx.partyDates.includes(d) || hadAlcohol(d, ctx, recBy.get(d)),
  };
}

/** Which dates a filter leaves. */
const keepDate = (lab: LabData, f: Filter) => (d: string) => !(f.noParty && lab.party(d)) && !(f.noTrips && lab.away(d));

/** The rows behind one day-by-day or session-by-session comparison. */
export function labRows(lab: LabData, c: CompareSetup): Row[] {
  const a = lab.series.find((x) => x.key === c.a), b = lab.series.find((x) => x.key === c.b);
  if (!a || !b) return [];
  const keep = keepDate(lab, c.f);
  if (c.unit === 'session') return pairUp(a.pts, b.pts, { unit: 'session', lag: c.lag, keep, sessions: lab.sessions(c.f.types) });
  const rows = pairUp(a.pts, b.pts, { unit: 'day', lag: c.lag, keep });
  if (!c.f.types.length) return rows;
  const on = new Set(lab.sessions(c.f.types));
  return rows.filter((r) => on.has(b.session ? addDays(r.date, c.lag) : r.date));
}

/** Extra numbers for dashboards: strength per kind of session and each lift's estimated max. */
export function boardMetrics(s: Settings, t: TrainingData): Metric[] {
  const per = byExercise(t, s.training.sore), bw = bodyweightToday(t), type = new Map(t.sessions.map((x) => [x.id, x.day_type]));
  const out: Metric[] = [], idx = new Map<string, Map<string, number[]>>();
  const lifts: Metric[] = [];
  // Days of an earlier program keep their number, so a dashboard with it still works after a switch.
  const kinds = new Set([...s.training.rotation, ...t.sessions.map((x) => x.day_type).filter((d) => isLiftDay(d, s.training.rotation))]);
  for (const e of t.exercises.filter((x) => x.active)) {
    const ss = per.get(e.id) ?? [];
    const all1 = series(e, ss, s.training.maxRepsForProjection, bw).filter((p) => p.counted);
    if (all1.length < 4) continue;
    lifts.push({ key: `lift:${e.id}`, topic: 'Training', section: 'Lifts', label: e.name, unit: 'kg', fmt: f1, good: 1, pts: all1.map((p) => ({ date: p.date, y: p.value })), hint: 'Estimated 1-rep max per session, from sets of 10 reps or fewer.' });
    for (const k of kinds) {
      const ps = series(e, ss.filter((x) => type.get(x.id) === k), s.training.maxRepsForProjection, bw).filter((p) => p.counted);
      if (ps.length < 4) continue;
      const base = ps.slice(0, 3).reduce((n, p) => n + p.value, 0) / 3;
      if (!base) continue;
      const m = idx.get(k) ?? idx.set(k, new Map()).get(k)!;
      for (const p of ps) { const w = weekStart(p.date); (m.get(w) ?? m.set(w, []).get(w)!).push((p.value / base) * 100); }
    }
  }
  for (const [k, m] of idx) {
    const pts = [...m].filter(([, v]) => v.length >= 2).map(([date, v]) => ({ date, y: v.reduce((a, x) => a + x, 0) / v.length })).sort((a, c) => a.date.localeCompare(c.date));
    if (pts.length >= 2) out.push({ key: `strength:${k}`, topic: 'Training', section: 'Strength', label: `${typeName(k)} strength`, unit: '', fmt: f1, good: 1, pts, hint: `Average estimated max of the lifts on your ${k} days, each against its own first sessions (100 = where you started).` });
  }
  return [...out, ...lifts.filter((m) => m.pts.length >= 2)];
}
export const typeName = (k: string) => k[0].toUpperCase() + k.slice(1);

/** Three to start from: your pull day, your sleep, and weight with food. */
export function starterBoards(t: TrainingData): Board[] {
  const id = uuid, none = { types: [] as string[] };
  const count = (e: string) => t.sets.filter((z) => z.exercise_id === e).length;
  const top = t.exercises.filter((e) => e.active && e.day_type === 'pull').sort((a, b) => Number(/^pull-?up$/i.test(b.name)) - Number(/^pull-?up$/i.test(a.name)) || count(b.id) - count(a.id))[0];
  return [
    { id: id(), name: 'Pull day', days: 84, cards: [{ id: id(), k: 'num', m: 'strength:pull' }, { id: id(), k: 'num', m: 'weight' }, ...(top ? [{ id: id(), k: 'chart' as const, m: `lift:${top.id}` }] : []),
      { id: id(), k: 'cmp', a: 'sleep', b: 'form', unit: 'day', lag: 0, detrend: true, f: { types: ['pull'] } }] },
    { id: id(), name: 'Sleep', days: 28, cards: [{ id: id(), k: 'num', m: 'sleep' }, { id: id(), k: 'num', m: 'regularity' }, { id: id(), k: 'num', m: 'hrv' }, { id: id(), k: 'num', m: 'rhr' }, { id: id(), k: 'chart', m: 'sleep' },
      { id: id(), k: 'cmp', a: 'bed', b: 'hrv', unit: 'day', lag: 0, detrend: true, f: none }, { id: id(), k: 'cmp', a: 'steps', b: 'sleep', unit: 'day', lag: 1, detrend: true, f: none }] },
    { id: id(), name: 'Bulk', days: 84, cards: [{ id: id(), k: 'num', m: 'weight' }, { id: id(), k: 'num', m: 'kcal' }, { id: id(), k: 'num', m: 'proteinkg' }, { id: id(), k: 'num', m: 'relstrength' }, { id: id(), k: 'chart', m: 'weight' },
      { id: id(), k: 'cmp', a: 'kcal', b: 'form', unit: 'day', lag: 1, detrend: true, f: none }] },
  ];
}

/** The longer history, once per visit; null until it is there (or without signal: the phone's copies are used). */
let kept: { at: number; h: LabHistory } | null = null;
export function useLab(s: Settings, t: TrainingData, b: BodyData | null, log: BodyLog | null, f: FoodData | null): { lab: LabData; state: 'loading' | 'full' | 'short' } {
  const [h, setH] = useState<LabHistory | null>(kept && Date.now() - kept.at < 10 * 60000 ? kept.h : null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { if (!h) loadLabHistory().then((x) => { kept = { at: Date.now(), h: x }; setH(x); }).catch(() => setFailed(true)); }, []);
  const today = localDate();
  const lab = useMemo(() => buildLab({ s, t, b, log: log?.ready ? log : null, f, h, today }), [s, t, b, log, f, h, today]);
  return { lab, state: h ? 'full' : failed ? 'short' : 'loading' };
}
