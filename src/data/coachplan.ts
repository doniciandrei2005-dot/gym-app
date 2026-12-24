// What a coach suggestion changes (idea 6 of the coach list). Claude proposes a change through the connector; it lands
// in coach_proposals (migration 0034) and nothing changes until you tap Apply. This works out the exact rows to write,
// checked again against your data as it is now, so a suggestion that no longer fits says why instead of half-applying.
import type { Exercise } from '../rules/types';
import type { Slot } from './training';
import type { Target } from '../rules/nutrition';
import { LIBRARY, fromLibrary, nameKey } from './library';
import { uuid } from '../lib/dates';

export type ProposalKind = 'swap_exercise' | 'set_sets' | 'set_reps' | 'set_rest' | 'add_exercise' | 'remove_exercise' | 'reorder_day' | 'deload' | 'set_target'
  | 'temp_plan' | 'session_plan';

export interface Proposal {
  id: string; created_at: string; kind: ProposalKind; summary: string; reason: string | null;
  payload: Record<string, any>; status: 'pending' | 'approved' | 'applied' | 'dismissed' | 'failed'; decided_at?: string | null; fail_reason?: string | null;
}

export interface ApplyPlan {
  ok: true;
  /** Slots to save (changed or new) and slots to soft-delete. */
  slots: Slot[]; removeSlots: string[];
  /** Exercises to save (changed, or new from the library). */
  exercises: Exercise[];
  settings: Record<string, unknown> | null;
  target: Target | null;
}
export type PlanResult = ApplyPlan | { ok: false; error: string };

interface Data { exercises: Exercise[]; slots: Slot[]; programVersionId: string | null }

/** The days of the program you have now, plus abs. */
const isDay = (d: Data, day: string) => day === 'abs' || d.slots.some((s) => s.day_type === day);
const fail = (error: string): PlanResult => ({ ok: false, error });
const int = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : NaN);

/** Your exercise, or a new copy of the library row (re-using yours when you already have one with that name). */
function resolveTarget(d: Data, p: Record<string, any>): { ex: Exercise; isNew: boolean } | null {
  if (p.to_id) { const ex = d.exercises.find((e) => e.id === p.to_id); return ex ? { ex, isNew: false } : null; }
  if (p.to_key) {
    const lib = LIBRARY.find((l) => l.key === p.to_key);
    if (!lib) return null;
    const have = d.exercises.find((e) => nameKey(e.name) === nameKey(lib.name));
    return have ? { ex: have, isNew: false } : { ex: fromLibrary(lib, true), isNew: true };
  }
  return null;
}

const mainSlots = (d: Data, day: string) => d.slots.filter((s) => s.day_type === day && !s.backup_for).sort((a, b) => a.position - b.position);

export function planProposal(p: Pick<Proposal, 'kind' | 'payload' | 'reason'>, d: Data, target: Target | null, today: string): PlanResult {
  const x = p.payload ?? {};
  const empty: ApplyPlan = { ok: true, slots: [], removeSlots: [], exercises: [], settings: null, target: null };
  const exById = (id: string) => d.exercises.find((e) => e.id === id);
  switch (p.kind) {
    case 'swap_exercise': {
      if (!isDay(d, x.day)) return fail('Unknown day.');
      const slots = mainSlots(d, x.day).filter((s) => s.exercise_id === x.from_id);
      if (!slots.length) return fail(`${x.from_name ?? 'That exercise'} is no longer on ${x.day} day.`);
      const to = resolveTarget(d, x);
      if (!to) return fail('The new exercise was not found.');
      if (mainSlots(d, x.day).some((s) => s.exercise_id === to.ex.id)) return fail(`${to.ex.name} is already on ${x.day} day.`);
      const ex = to.isNew || to.ex.active ? to.ex : { ...to.ex, active: true };
      return { ...empty, slots: slots.map((s) => ({ ...s, exercise_id: ex.id, start_weight: null })), exercises: to.isNew || !to.ex.active ? [ex] : [] };
    }
    case 'set_sets': {
      const n = int(x.sets);
      if (!(n >= 1 && n <= 8)) return fail('Sets must be 1 to 8.');
      const slots = mainSlots(d, x.day).filter((s) => s.exercise_id === x.exercise_id);
      if (!slots.length) return fail(`${x.name ?? 'That exercise'} is no longer on ${x.day} day.`);
      return { ...empty, slots: slots.map((s) => ({ ...s, sets: n })) };
    }
    case 'set_reps': {
      const ex = exById(x.exercise_id);
      const lo = int(x.rep_min), hi = int(x.rep_max);
      if (!ex) return fail('Exercise not found.');
      if (!(lo >= 1 && hi <= 30 && lo < hi)) return fail('Rep range must be like 6-10 (1 to 30).');
      return { ...empty, exercises: [{ ...ex, rep_min: lo, rep_max: hi }] };
    }
    case 'set_rest': {
      const ex = exById(x.exercise_id);
      const sec = int(x.seconds);
      if (!ex) return fail('Exercise not found.');
      if (!(sec >= 30 && sec <= 600)) return fail('Rest must be 30 to 600 seconds.');
      return { ...empty, exercises: [{ ...ex, rest_seconds: sec }] };
    }
    case 'add_exercise': {
      if (!isDay(d, x.day)) return fail('Unknown day.');
      if (!d.programVersionId) return fail('No active program.');
      const to = resolveTarget(d, x);
      if (!to) return fail('The exercise was not found.');
      const main = mainSlots(d, x.day);
      if (main.some((s) => s.exercise_id === to.ex.id)) return fail(`${to.ex.name} is already on ${x.day} day.`);
      const n = int(x.sets ?? 3);
      if (!(n >= 1 && n <= 8)) return fail('Sets must be 1 to 8.');
      const after = x.after_id ? main.findIndex((s) => s.exercise_id === x.after_id) : main.length - 1;
      const at = after < 0 ? main.length : after + 1;
      const slot: Slot = { id: uuid(), day_type: x.day, position: at + 1, label: null, exercise_id: to.ex.id, sets: n, start_weight: null, backup_for: null, abs_rotation: x.day === 'abs' };
      const moved = main.slice(at).map((s, i) => ({ ...s, position: at + 2 + i }));
      const ex = to.isNew || to.ex.active ? to.ex : { ...to.ex, active: true };
      return { ...empty, slots: [slot, ...moved], exercises: to.isNew || !to.ex.active ? [ex] : [] };
    }
    case 'remove_exercise': {
      const main = mainSlots(d, x.day);
      const gone = main.filter((s) => s.exercise_id === x.exercise_id);
      if (!gone.length) return fail(`${x.name ?? 'That exercise'} is no longer on ${x.day} day.`);
      if (main.length - gone.length < 1) return fail('A day needs at least one exercise.');
      const ids = new Set(gone.map((s) => s.id));
      const backups = d.slots.filter((s) => s.backup_for && ids.has(s.backup_for)).map((s) => s.id);
      const rest = main.filter((s) => !ids.has(s.id));
      const left = rest.map((s, i) => ({ ...s, position: i + 1 })).filter((s, i) => rest[i].position !== s.position);
      return { ...empty, slots: left, removeSlots: [...ids, ...backups] };
    }
    case 'reorder_day': {
      const main = mainSlots(d, x.day);
      const order: string[] = Array.isArray(x.order) ? x.order : [];
      const have = main.map((s) => s.exercise_id);
      if (order.length !== have.length || !have.every((id) => order.includes(id))) return fail(`${x.day} day has changed since this was suggested.`);
      const slots = order.map((id, i) => ({ ...main.find((s) => s.exercise_id === id)!, position: i + 1 }));
      // Backups follow their main slot.
      const backs = d.slots.filter((s) => s.backup_for).map((b) => { const m = slots.find((s) => s.id === b.backup_for); return m ? { ...b, position: m.position } : null; }).filter((b): b is Slot => !!b);
      return { ...empty, slots: [...slots, ...backs] };
    }
    case 'deload': {
      const until = typeof x.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.until) ? x.until : null;
      if (!until || until < today) return fail('The deload end date has passed.');
      return { ...empty, settings: { training: { deloadUntil: until } } };
    }
    case 'set_target': {
      const kcal = int(x.kcal), protein = int(x.protein);
      if (!(kcal >= 1200 && kcal <= 5000)) return fail('Calories must be 1200 to 5000.');
      if (!(protein >= 50 && protein <= 350)) return fail('Protein must be 50 to 350 g.');
      const cur = target;
      const band = cur ? Math.max(50, cur.kcal - cur.kcal_low) : 100;
      const bandHi = cur ? Math.max(50, cur.kcal_high - cur.kcal) : 100;
      const fat = x.fat !== undefined && x.fat !== null ? int(x.fat) : cur?.fat ?? null;
      const fatShift = fat !== null && cur?.fat !== null && cur?.fat !== undefined ? fat - cur.fat : 0;
      const t: Target = {
        id: uuid(), start_date: today, kcal, kcal_low: kcal - band, kcal_high: kcal + bandHi,
        protein, protein_floor: cur ? Math.round(protein * (cur.protein_floor / cur.protein)) : Math.round(protein * 0.9),
        net_carbs: x.net_carbs !== undefined && x.net_carbs !== null ? int(x.net_carbs) : cur?.net_carbs ?? null,
        fat, fat_low: cur?.fat_low !== null && cur?.fat_low !== undefined ? cur.fat_low + fatShift : null,
        fat_high: cur?.fat_high !== null && cur?.fat_high !== undefined ? cur.fat_high + fatShift : null,
        reason: `Coach: ${p.reason ?? 'suggested change'}`.slice(0, 300), maintenance: cur?.maintenance ?? null,
      };
      return { ...empty, target: t };
    }
    default: return fail('Unknown kind of change.');
  }
}

// ------------------------------------------------------------------ temporary plans (coach round 2, idea 21)
/** What to put back when a temporary plan ends: the rows as they were before it. */
export interface Restore { slots: Slot[]; added: string[]; exercises: Exercise[]; target: Target | null }

/**
 * A temporary plan: several changes applied one after the other (each checked against the program as the earlier
 * ones left it), merged into one set of rows to write, plus the rows to put back when it ends.
 */
export function planTemp(p: Pick<Proposal, 'payload' | 'reason'>, d: Data, target: Target | null, today: string): { plan: PlanResult; restore: Restore | null } {
  const changes: { kind: ProposalKind; payload: Record<string, any> }[] = Array.isArray(p.payload?.changes) ? p.payload.changes : [];
  if (!changes.length) return { plan: fail('The plan has no changes.'), restore: null };
  if (changes.some((c) => c.kind === 'temp_plan' || c.kind === 'session_plan' || c.kind === 'deload')) return { plan: fail('A temporary plan holds program and target changes only.'), restore: null };
  const work: Data = { exercises: [...d.exercises], slots: [...d.slots], programVersionId: d.programVersionId };
  const slots = new Map<string, Slot>(); const removed = new Set<string>(); const exs = new Map<string, Exercise>();
  let newTarget: Target | null = null;
  for (const [i, c] of changes.entries()) {
    const r = planProposal({ kind: c.kind, payload: c.payload, reason: p.reason }, work, newTarget ?? target, today);
    if (!r.ok) return { plan: fail(`Change ${i + 1}: ${r.error}`), restore: null };
    for (const e of r.exercises) { exs.set(e.id, e); const k = work.exercises.findIndex((x) => x.id === e.id); if (k >= 0) work.exercises[k] = e; else work.exercises.push(e); }
    for (const sl of r.slots) { slots.set(sl.id, sl); removed.delete(sl.id); const k = work.slots.findIndex((x) => x.id === sl.id); if (k >= 0) work.slots[k] = sl; else work.slots.push(sl); }
    for (const id of r.removeSlots) { removed.add(id); slots.delete(id); work.slots = work.slots.filter((x) => x.id !== id); }
    if (r.target) newTarget = r.target;
  }
  const before = new Map(d.slots.map((x) => [x.id, x]));
  const touched = [...slots.keys(), ...removed];
  const restore: Restore = {
    slots: touched.filter((id) => before.has(id)).map((id) => before.get(id)!),
    added: [...slots.keys()].filter((id) => !before.has(id)),
    exercises: [...exs.keys()].map((id) => d.exercises.find((e) => e.id === id)).filter((e): e is Exercise => !!e),
    target: newTarget ? target : null,
  };
  return { plan: { ok: true, slots: [...slots.values()], removeSlots: [...removed], exercises: [...exs.values()], settings: null, target: newTarget }, restore };
}

/** Puts a temporary plan's rows back. Slots it removed come back; slots it added go. */
export function planRevert(r: Restore, today: string, name: string): ApplyPlan {
  return {
    ok: true, slots: r.slots.map((s) => ({ ...s })), removeSlots: r.added, exercises: r.exercises.map((e) => ({ ...e })), settings: null,
    target: r.target ? { ...r.target, id: uuid(), start_date: today, reason: `Back after ${name}`.slice(0, 300) } : null,
  };
}
