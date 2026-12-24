// Program lab: your numbers for the rules (rules/programlab.ts), and making a draft your program. The database keeps
// every program as a version, so the one you leave stays there and one tap brings it back.
import type { Settings } from '../config/defaults';
import type { Exercise } from '../rules/types';
import type { TrainingData, Slot, ProgramVersion } from './training';
import { bodyweightToday, historyFor, loadSlots, storeCache } from './training';
import type { BodyData } from './body';
import type { BodyLog } from './bodylog';
import { save, patch } from './outbox';
import { responses } from './tips';
import { ownScales } from './model';
import { balanceAt, tapesOf } from './strengthbalance';
import { growthOf } from './trials';
import { LIBRARY, fromLibrary, nameKey } from './library';
import { minutesPerSet } from '../rules/estimate';
import { fullWeeks } from '../rules/links';
import { setsByResponse } from '../rules/links3';
import { soreState } from '../rules/sore';
import { weekStart } from '../rules/stats';
import type { Growth } from '../rules/trials';
import type { LabContext, LabProgram } from '../rules/programlab';
import { addDays, localDate, uuid } from '../lib/dates';

/** Weeks the training pace is read from, and days back a painful set still counts. */
const PACE_WEEKS = 8, HURT_DAYS = 28;

export interface LabInputs extends LabContext { /** Names of the lifts that hurt lately. */ hurtLifts: string[]; /** Whether pace and minutes come from your sessions. */ ownPace: boolean }

export function labInputs(t: TrainingData, s: Settings, b: BodyData | null, log: BodyLog | null, today = localDate()): LabInputs {
  const exOf = (id: string) => t.exercises.find((e) => e.id === id);
  const bw = bodyweightToday(t);
  // Weeks with a trip in them say little about your usual pace; weeks before your first session say nothing.
  const first = t.sessions[0]?.date;
  const weeks = first ? fullWeeks(today, PACE_WEEKS, b?.trips ?? [], s.game.streak.pauseDays).filter((w) => w >= weekStart(first)) : [];
  const done = t.sessions.filter((x) => s.training.rotation.includes(x.day_type) && weeks.includes(weekStart(x.date))).length;
  const pace = weeks.length >= 2 && done > 0 ? Math.round((done / weeks.length) * 10) / 10 : null;
  const perSet = minutesPerSet(t.sessions, t.sets);
  const cardio = log?.ready ? log.cardio : [];
  const balance = balanceAt(t, s, today, bw, tapesOf(log));
  const advice = setsByResponse(responses(t, s, cardio, today, bw));

  // What hurts: lifts marked sore, sets marked painful and joints that felt achy in the last 4 weeks.
  const hurt = new Set<string>();
  for (const e of s.training.sore ?? []) if (soreState(e, historyFor(t, e.exerciseId).map((x) => x.date), today).kind !== 'over') hurt.add(e.exerciseId);
  const recent = new Map(t.sessions.filter((x) => x.date >= addDays(today, -HURT_DAYS)).map((x) => [x.id, x]));
  for (const x of t.sets) if (x.pain && recent.has(x.session_id)) hurt.add(x.exercise_id);
  for (const x of recent.values()) for (const [id, f] of Object.entries(x.feedback ?? {})) if (f.joints === 'achy') hurt.add(id);
  const hurting = [...new Set([...hurt].map((id) => exOf(id)?.muscle).filter((m): m is string => !!m))];
  return {
    exOf, perWeek: pace ?? 3, perSetMin: perSet ?? 5, ownPace: pace !== null && perSet !== null,
    scales: Object.fromEntries(Object.entries(ownScales(t, s.training.maxRepsForProjection, s.training.sore)).map(([m, v]) => [m, v.scale])),
    lagging: balance?.lagging.map((m) => m.muscle) ?? [], ahead: balance?.ahead.map((m) => m.muscle) ?? [],
    stuckFresh: advice.filter((a) => a.change > 0).map((a) => a.muscle), stuckTired: advice.filter((a) => a.change < 0).map((a) => a.muscle),
    hurting, hurtLifts: [...hurt].map((id) => exOf(id)?.name).filter((n): n is string => !!n),
  };
}

/** An exercise for a muscle your program has none for: one of yours you did before, else the library's first. */
export function exerciseFor(t: TrainingData, muscle: string): { ex: Exercise; isNew: boolean } | null {
  const mine = t.exercises.filter((e) => e.muscle === muscle);
  if (mine.length) {
    const n = (e: Exercise) => t.sets.reduce((k, x) => k + Number(x.exercise_id === e.id), 0);
    return { ex: [...mine].sort((a, b) => n(b) - n(a) || a.name.localeCompare(b.name))[0], isNew: false };
  }
  const l = LIBRARY.find((x) => x.muscle === muscle && !t.exercises.some((e) => nameKey(e.name) === nameKey(x.name)));
  return l ? { ex: { ...fromLibrary(l, true), id: `lib:${l.key}` }, isNew: true } : null;
}

/** "v2" and "v3 · Evener" give "v4 · …": the next number after the highest one you have. */
export function nextName(versions: ProgramVersion[], title: string): string {
  const n = Math.max(0, versions.length, ...versions.map((v) => Number(/^v(\d+)/.exec(v.name)?.[1] ?? 0)));
  return `v${n + 1} · ${title}`;
}

export interface NewProgram { version: ProgramVersion; slots: Slot[]; exercises: Exercise[]; data: TrainingData }

/** The rows a draft becomes. Abs, backups, start weights and labels carry over from the program you have. */
export function programRows(t: TrainingData, p: LabProgram, title: string, added: Exercise[], today = localDate()): NewProgram {
  const version: ProgramVersion = { id: uuid(), name: nextName(t.versions ?? [], title), start_date: today, active: true };
  const exercises: Exercise[] = [], idOf = new Map<string, string>();
  const slots: Slot[] = [];
  for (const id of new Set(Object.values(p.days).flat().map((x) => x.exerciseId))) {
    const have = t.exercises.find((e) => e.id === id), lib = added.find((e) => e.id === id);
    if (have) { idOf.set(id, id); if (!have.active) exercises.push({ ...have, active: true }); }
    else if (lib) { const ex = { ...lib, id: uuid(), active: true }; idOf.set(id, ex.id); exercises.push(ex); }
  }
  const newId = new Map<string, string>();
  for (const [day, xs] of Object.entries(p.days)) xs.filter((x) => x.sets > 0 && idOf.has(x.exerciseId)).forEach((x, i) => {
    const old = t.slots.find((z) => z.id === x.slotId), id = uuid();
    if (old) newId.set(old.id, id);
    slots.push({ id, day_type: day, position: i + 1, label: old?.label ?? null, exercise_id: idOf.get(x.exerciseId)!, sets: x.sets, start_weight: old?.start_weight ?? null, backup_for: null, abs_rotation: false });
  });
  // Abs stay as they are.
  for (const old of t.slots) if (!old.backup_for && (old.abs_rotation || old.day_type === 'abs')) {
    const id = uuid(); newId.set(old.id, id); slots.push({ ...old, id });
  }
  for (const old of t.slots) if (old.backup_for && newId.has(old.backup_for)) {
    const main = slots.find((z) => z.id === newId.get(old.backup_for!))!;
    slots.push({ ...old, id: uuid(), backup_for: main.id, day_type: main.day_type, position: main.position });
  }
  const versions = [version, ...(t.versions ?? []).map((v) => ({ ...v, active: false }))];
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const list = [...t.exercises.map((e) => byId.get(e.id) ?? e), ...exercises.filter((e) => !t.exercises.some((z) => z.id === e.id))];
  return { version, slots, exercises, data: { ...t, programVersionId: version.id, versions, slots, exercises: list } };
}

/** Makes a draft your program. The old version is switched off, not changed. */
export function applyDraft(t: TrainingData, p: LabProgram, title: string, added: Exercise[]): TrainingData {
  const n = programRows(t, p, title, added);
  for (const e of n.exercises) save('exercises', { ...e });
  save('program_versions', { ...n.version });
  for (const x of n.slots) save('template_slots', { ...x, program_version_id: n.version.id });
  for (const v of t.versions ?? []) if (v.active) patch('program_versions', v.id, { active: false });
  storeCache(n.data);
  return n.data;
}

/** Brings another version back. Needs a connection: its exercises are read from the database. */
export async function switchTo(t: TrainingData, id: string): Promise<TrainingData> {
  const slots = await loadSlots(id);
  if (!slots.length) throw new Error('This program has no exercises.');
  patch('program_versions', id, { active: true });
  for (const v of t.versions ?? []) if (v.active && v.id !== id) patch('program_versions', v.id, { active: false });
  // An exercise you hid since then comes back with its program.
  const used = new Set(slots.map((x) => x.exercise_id));
  const exercises = t.exercises.map((e) => { if (e.active || !used.has(e.id)) return e; const on = { ...e, active: true }; save('exercises', { ...on }); return on; });
  const next = { ...t, exercises, slots, programVersionId: id, versions: (t.versions ?? []).map((v) => ({ ...v, active: v.id === id })) };
  storeCache(next);
  return next;
}

export const CHECK_DAYS = 28;
interface Side { growth: Growth | null; minutes: number | null; setsPerWeek: number }
export interface BeforeAfter { name: string; since: string; /** When there is enough to compare. */ from: string; ready: boolean; before: Side; after: Side }

/** Four weeks before your current program against the (up to eight) weeks since. Null without an earlier program or when you went back to an old one. */
export function beforeAfter(t: TrainingData, s: Settings, today = localDate()): BeforeAfter | null {
  const vs = t.versions ?? [], cur = vs.find((v) => v.active);
  if (!cur || vs.length < 2 || vs.some((v) => v.start_date > cur.start_date) || !t.sessions.some((x) => x.date < cur.start_date)) return null;
  const from = addDays(cur.start_date, CHECK_DAYS), last = addDays(cur.start_date, 2 * CHECK_DAYS - 1);
  const lifts = t.slots.filter((x) => !x.backup_for && !x.abs_rotation).map((x) => x.exercise_id);
  const side = (a: string, b: string): Side => {
    const ss = t.sessions.filter((x) => x.date >= a && x.date <= b && x.day_type !== 'other'), ids = new Set(ss.map((x) => x.id));
    const mins = ss.filter((x) => x.started_at && x.ended_at).map((x) => (Date.parse(x.ended_at!) - Date.parse(x.started_at!)) / 60000).filter((m) => m > 10 && m < 240).sort((p, q) => p - q);
    const days = Math.max(7, (Date.parse(b) - Date.parse(a)) / 864e5 + 1);
    return { growth: growthOf(t, s, lifts, a, b), minutes: mins.length ? Math.round(mins[mins.length >> 1]) : null, setsPerWeek: Math.round(t.sets.filter((x) => ids.has(x.session_id)).length / (days / 7)) };
  };
  const end = today < last ? today : last;
  return { name: cur.name, since: cur.start_date, from, ready: today >= from, before: side(addDays(cur.start_date, -CHECK_DAYS), addDays(cur.start_date, -1)), after: side(cur.start_date, end) };
}
