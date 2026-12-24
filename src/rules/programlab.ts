// Program lab (idea 129): drafts other versions of your program from your own numbers and measures them the same way
// as the one you have. Pure: no database, no clock.
//
// How a draft is made: one set at a time moves (or goes) where it helps most. A muscle's weekly sets count as their
// square root, the shape that fitted best in Pelland et al. 2024 (SportRxiv 460, 67 studies, preprint): every extra
// set helps, each one less than the one before. So a set is worth more on a muscle with 6 a week than on one with 14.
// Your data sets the rest: how often you train, your minutes per set, which muscles are behind or stuck, which hurt.
import type { Exercise } from './types';
import { muscleShares } from './synergists';
import { muscleFreshness, type FreshSession } from './freshness';

export interface LabSlot { /** The slot it came from; null for an exercise a draft adds. */ slotId: string | null; exerciseId: string; sets: number }
export interface LabProgram { rotation: string[]; days: Record<string, LabSlot[]> }
export type ExOf = (id: string) => Exercise | undefined;

export interface LabContext {
  exOf: ExOf;
  /** Lifting sessions a week you really do. */
  perWeek: number;
  /** Your minutes per working set. */
  perSetMin: number;
  /** Your own recovery speed per muscle (1 = usual). */
  scales?: Record<string, number>;
  /** Muscles behind the others (strength balance) and ahead of them. */
  lagging?: string[]; ahead?: string[];
  /** Muscles stuck while well recovered (more sets) or stuck and tired (fewer). */
  stuckFresh?: string[]; stuckTired?: string[];
  /** Muscles whose lifts hurt lately: a draft never adds sets to them. */
  hurting?: string[];
}

/** Sets a week a muscle keeps at least (Pelland 2024: about 4 for growth you can measure). */
export const MIN_WEEK = 4;
/** Working sets per exercise a draft stays within. */
export const MIN_SETS = 2, MAX_SETS = 5;
/** Weekly sets a draft works towards (10 is where the app's own tips start), and for a muscle you pick. */
const ENOUGH = 10, FOCUS_ENOUGH = 20;
/** Small support muscles weigh half: they also work in lifts the shares leave out. */
const SMALL = new Set(['lower_back', 'adductors', 'forearms']);
/** A draft stays recognisable: at most this many sets move. */
const MAX_MOVES = 8;
/** A move must be worth this much of a set-point, so drafts don't shuffle sets for nothing. */
const MIN_GAIN = 0.03;

const r1 = (x: number) => Math.round(x * 10) / 10;
export const clone = (p: LabProgram): LabProgram => ({ rotation: [...p.rotation], days: Object.fromEntries(Object.entries(p.days).map(([d, xs]) => [d, xs.map((x) => ({ ...x }))])) });
export const daySets = (xs: LabSlot[] | undefined) => (xs ?? []).reduce((n, x) => n + x.sets, 0);
/** Times a week a day comes round. */
const dayRate = (p: LabProgram, day: string, perWeek: number) => (perWeek * p.rotation.filter((d) => d === day).length) / Math.max(1, p.rotation.length);

/** Your program now, from its slots (abs and backups stay outside: no draft changes them). */
export function programOf(slots: { id: string; day_type: string; position: number; exercise_id: string; sets: number; backup_for: string | null; abs_rotation: boolean }[], rotation: string[]): LabProgram {
  const days: LabProgram['days'] = {};
  for (const d of new Set(rotation)) days[d] = slots.filter((x) => x.day_type === d && !x.backup_for && !x.abs_rotation).sort((a, b) => a.position - b.position).map((x) => ({ slotId: x.id, exerciseId: x.exercise_id, sets: x.sets }));
  return { rotation: [...rotation], days };
}

/** Sets a week per muscle, helpers counted at their share. */
export function weekSets(p: LabProgram, c: Pick<LabContext, 'exOf' | 'perWeek'>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [day, xs] of Object.entries(p.days)) {
    const f = dayRate(p, day, c.perWeek);
    for (const x of xs) for (const [m, w] of muscleShares(c.exOf(x.exerciseId))) out[m] = (out[m] ?? 0) + x.sets * w * f;
  }
  return out;
}

export interface MuscleNumbers { muscle: string; sets: number; times: number; /** How recovered it is when its day comes back, at your pace (lowest of its days). */ fresh: number }
export interface LabNumbers {
  muscles: MuscleNumbers[];
  days: { day: string; sets: number; minutes: number }[];
  /** Lifting minutes and sets a week. */ weekMinutes: number; weekSets: number;
}

/** Everything the comparison shows for one version. */
export function measure(p: LabProgram, c: LabContext): LabNumbers {
  const sets = weekSets(p, c);
  const perDay = new Map(Object.entries(p.days).map(([d, xs]) => {
    const m: Record<string, number> = {};
    for (const x of xs) for (const [k, w] of muscleShares(c.exOf(x.exerciseId))) m[k] = (m[k] ?? 0) + x.sets * w;
    return [d, m] as const;
  }));
  // Recovery: your rotation at an even pace for five rounds, read just before each day of the last one.
  const gap = c.perWeek > 0 ? (7 * 24) / c.perWeek : 48;
  const order = Array.from({ length: 5 }, () => p.rotation).flat();
  const past: FreshSession[] = order.map((d, i) => ({ endedAt: i * gap * 3600000, sets: (p.days[d] ?? []).flatMap((x) => Array.from({ length: x.sets }, () => ({ exercise: c.exOf(x.exerciseId) }))) }));
  const fresh: Record<string, number> = {};
  for (let i = order.length - p.rotation.length; i < order.length; i++) {
    const f = muscleFreshness(past.slice(0, i), i * gap * 3600000 - 1, c.scales ?? {});
    for (const [m, n] of Object.entries(perDay.get(order[i]) ?? {})) if (n >= 2) fresh[m] = Math.min(fresh[m] ?? 100, f[m] ?? 100);
  }
  const muscles = Object.keys(sets).filter((m) => m !== 'abs').map((m) => ({
    muscle: m, sets: r1(sets[m]), fresh: fresh[m] ?? 100,
    times: r1(Object.keys(p.days).reduce((n, d) => n + ((perDay.get(d)?.[m] ?? 0) >= 2 ? dayRate(p, d, c.perWeek) : 0), 0)),
  })).sort((a, b) => a.sets - b.sets || a.muscle.localeCompare(b.muscle));
  const days = Object.keys(p.days).map((day) => ({ day, sets: daySets(p.days[day]), minutes: Math.round(daySets(p.days[day]) * c.perSetMin) }));
  const total = days.reduce((n, d) => n + d.sets * dayRate(p, d.day, c.perWeek), 0);
  return { muscles, days, weekMinutes: Math.round(total * c.perSetMin), weekSets: Math.round(total) };
}

/** Muscles that are the main one of some exercise in the program. */
export function mainMuscles(p: LabProgram, exOf: ExOf): Set<string> {
  return new Set(Object.values(p.days).flat().map((x) => exOf(x.exerciseId)?.muscle).filter((m): m is string => !!m && m !== 'abs'));
}

function weights(p: LabProgram, c: LabContext, focus: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of [...mainMuscles(p, c.exOf), ...focus]) {
    let w = SMALL.has(m) ? 0.5 : 1;
    if (!c.hurting?.includes(m)) {
      if (c.lagging?.includes(m)) w *= 1.25; else if (c.ahead?.includes(m)) w *= 0.8;
      if (c.stuckFresh?.includes(m)) w *= 1.25; else if (c.stuckTired?.includes(m)) w *= 0.8;
    }
    if (focus.includes(m)) w = 4;
    out.set(m, w);
  }
  return out;
}
/** What a muscle's weekly sets are worth. Past ENOUGH a set counts a third: the point is to feed the muscles under it. */
const points = (n: number, full: number) => (n <= full ? Math.sqrt(n) : Math.sqrt(full) + (Math.sqrt(n) - Math.sqrt(full)) / 3);
const worth = (sets: Record<string, number>, w: Map<string, number>, focus: string[] = []) => { let v = 0; for (const [m, k] of w) v += k * points(sets[m] ?? 0, focus.includes(m) ? FOCUS_ENOUGH : ENOUGH); return v; };

/** Whether every main muscle keeps the weekly minimum (or what it has now, when that is already less). */
function keeps(before: Record<string, number>, after: Record<string, number>, mains: Set<string>, free: string[] = []): boolean {
  for (const m of mains) if (!free.includes(m) && (after[m] ?? 0) < Math.min(MIN_WEEK, before[m] ?? 0) - 1e-9) return false;
  return true;
}

/** Moves sets inside each day, best move first, so every session keeps its length. */
function rebalance(p: LabProgram, c: LabContext, focus: string[], moves: number, step: number): LabProgram {
  const out = clone(p), start = weekSets(p, c), w = weights(p, c, focus), mains = mainMuscles(p, c.exOf);
  const hurts = (x: LabSlot) => !!c.hurting?.includes(c.exOf(x.exerciseId)?.muscle ?? '');
  // Who may get a set: with a pick, only that muscle; without one, muscles under ENOUGH and those your data points at.
  const wants = (x: LabSlot, have: Record<string, number>) => {
    const m = c.exOf(x.exerciseId)?.muscle ?? '';
    return focus.length ? focus.includes(m) : (have[m] ?? 0) < ENOUGH || !!c.lagging?.includes(m) || !!c.stuckFresh?.includes(m);
  };
  const was = new Map(Object.values(p.days).flat().map((x) => [x, x.sets]));
  const orig = new Map(Object.keys(p.days).flatMap((d) => out.days[d].map((x, i) => [x, was.get(p.days[d][i])!] as const)));
  for (let n = 0; n < moves; n++) {
    const have = weekSets(out, c), base = worth(have, w, focus);
    let best: { a: LabSlot; b: LabSlot; gain: number } | null = null;
    for (const xs of Object.values(out.days)) for (const a of xs) {
      // An exercise that gained a set never pays one, and the other way round.
      if (a.sets <= MIN_SETS || a.sets > orig.get(a)! || focus.includes(c.exOf(a.exerciseId)?.muscle ?? '')) continue;
      for (const b of xs) {
        if (a === b || b.sets >= MAX_SETS || b.sets < orig.get(b)! || b.sets - orig.get(b)! >= step || hurts(b) || !wants(b, have)) continue;
        a.sets--; b.sets++;
        const now = weekSets(out, c), gain = worth(now, w, focus) - base;
        if (gain > MIN_GAIN && gain > (best?.gain ?? 0) + 1e-9 && keeps(start, now, mains)) best = { a, b, gain };
        a.sets++; b.sets--;
      }
    }
    if (!best) break;
    best.a.sets--; best.b.sets++;
  }
  return out;
}

/** Same sessions, sets spread to the muscles that get least. */
export const evener = (p: LabProgram, c: LabContext) => rebalance(p, c, [], MAX_MOVES, 1);

/** About a fifth shorter: the sets that matter least go, and every muscle keeps enough to hold or grow. */
export function shorter(p: LabProgram, c: LabContext, share = 0.8): LabProgram {
  const out = clone(p), start = weekSets(p, c), w = weights(p, c, []), mains = mainMuscles(p, c.exOf);
  for (const d of Object.keys(out.days)) {
    const goal = Math.round(daySets(p.days[d]) * share);
    while (daySets(out.days[d]) > goal) {
      let best: LabSlot | null = null, value = -Infinity;
      // Latest first among equals: the end of a session is where sets are worth least.
      for (const x of [...out.days[d]].reverse()) {
        if (x.sets <= MIN_SETS) continue;
        x.sets--;
        const now = weekSets(out, c), v = worth(now, w);
        if (v > value + 1e-9 && keeps(start, now, mains)) { best = x; value = v; }
        x.sets++;
      }
      if (!best) break;
      best.sets--;
    }
  }
  return out;
}

/**
 * More sets for the one or two muscles you pick, paid for by the others in the same session (they keep the weekly
 * minimum). A muscle with no exercise yet gets `add` on its day, with 3 sets taken from that day.
 */
export function focusOn(p: LabProgram, c: LabContext, muscles: string[], add: { muscle: string; exerciseId: string; day: string }[] = []): LabProgram {
  const q = clone(p);
  if (!muscles.length) return q;
  for (const a of add) {
    if (!q.days[a.day]) continue;
    const mains = mainMuscles(p, c.exOf), start = weekSets(p, c), w = weights(p, c, []);
    const neu: LabSlot = { slotId: null, exerciseId: a.exerciseId, sets: 0 };
    q.days[a.day].push(neu);
    for (let i = 0; i < 3; i++) {
      let best: LabSlot | null = null, value = -Infinity;
      for (const x of q.days[a.day]) {
        if (x === neu || x.sets <= MIN_SETS || muscles.includes(c.exOf(x.exerciseId)?.muscle ?? '')) continue;
        x.sets--;
        const now = weekSets(q, c), v = worth(now, w);
        if (v > value + 1e-9 && keeps(start, now, mains)) { best = x; value = v; }
        x.sets++;
      }
      if (!best) break;
      best.sets--; neu.sets++;
    }
    if (neu.sets < 1) q.days[a.day] = q.days[a.day].filter((x) => x !== neu);
  }
  return rebalance(q, c, muscles, MAX_MOVES, 2);
}

export const LOWER = new Set(['quads', 'hamstrings', 'glutes', 'adductors', 'calves', 'lower_back']);
/** Sets a muscle with no exercise yet starts with. */
const NEW_SETS = 3;

/**
 * Upper / lower from your own exercises: two days instead of three, so each muscle comes round more often. Upper may be
 * as long as your longest session now, lower as long as your shortest. Sets go one by one where they are missed least;
 * an exercise at the minimum can go as a whole, but the first lift of each old day stays, and so does the last
 * exercise of a muscle. `add` brings an exercise for a muscle that has none (calves).
 */
export function upperLower(p: LabProgram, c: LabContext, add: { muscle: string; exerciseId: string }[] = []): LabProgram {
  const muscle = (x: LabSlot) => c.exOf(x.exerciseId)?.muscle ?? '';
  const hurts = (d: string) => Number(!!p.days[d][0] && !!c.hurting?.includes(muscle(p.days[d][0])));
  // Old days take turns, so no muscle comes last with everything it has. A day whose first lift hurts goes second.
  const from = Object.keys(p.days).sort((a, b) => hurts(a) - hurts(b));
  const lead = new Set(from.map((d) => p.days[d][0]?.exerciseId));
  const all: LabSlot[] = [];
  for (let i = 0; i < Math.max(0, ...from.map((d) => p.days[d].length)); i++) for (const d of from) {
    const x = p.days[d][i];
    if (x && !all.some((y) => y.exerciseId === x.exerciseId)) all.push({ ...x }); // on two days now: once here
  }
  for (const a of add) if (!all.some((x) => muscle(x) === a.muscle)) all.push({ slotId: null, exerciseId: a.exerciseId, sets: NEW_SETS });
  const out: LabProgram = { rotation: ['upper', 'lower'], days: { upper: all.filter((x) => !LOWER.has(muscle(x))), lower: all.filter((x) => LOWER.has(muscle(x))) } };
  const now = weekSets(p, c), w = weights(p, c, []), long = Object.values(p.days).map(daySets);
  for (const a of add) if (!w.has(a.muscle)) w.set(a.muscle, 1);
  for (const [day, goal] of [['upper', Math.max(...long)], ['lower', Math.min(...long)]] as const) {
    while (daySets(out.days[day]) > goal) {
      const xs = out.days[day], have = worth(weekSets(out, c), w);
      let best: { x: LabSlot; n: number; loss: number } | null = null;
      for (const x of [...xs].reverse()) {
        const drop = x.sets <= MIN_SETS;
        if (drop && (lead.has(x.exerciseId) || !xs.some((y) => y !== x && muscle(y) === muscle(x)))) continue;
        const n = drop ? x.sets : 1;
        x.sets -= n;
        const after = weekSets(out, c), loss = (have - worth(after, w)) / n;
        x.sets += n;
        if (loss < (best?.loss ?? Infinity) - 1e-9 && keeps(now, after, new Set(w.keys()))) best = { x, n, loss };
      }
      if (!best) break;
      best.x.sets -= best.n;
      out.days[day] = xs.filter((x) => x.sets > 0);
    }
  }
  // The whole exercise that went may have hit a muscle that gets little: a few sets move back to it.
  return rebalance(out, c, [], 4, 1);
}

export interface LabLift { exerciseId: string; muscle: string | null; /** Sets a week, now and in the draft (0 = not there). */ from: number; to: number; muscleFrom: number; muscleTo: number }
/** Every lift of either program by its sets a week: for a draft whose days are not the ones you have now. */
export function liftsOf(now: LabProgram, next: LabProgram, c: Pick<LabContext, 'exOf' | 'perWeek'>): LabLift[] {
  const a = weekSets(now, c), b = weekSets(next, c);
  const n = (p: LabProgram, id: string) => r1(Object.entries(p.days).reduce((k, [d, xs]) => k + dayRate(p, d, c.perWeek) * daySets(xs.filter((x) => x.exerciseId === id)), 0));
  return [...new Set([...Object.values(next.days), ...Object.values(now.days)].flat().map((x) => x.exerciseId))].map((id) => {
    const muscle = c.exOf(id)?.muscle ?? null;
    return { exerciseId: id, muscle, from: n(now, id), to: n(next, id), muscleFrom: r1(a[muscle ?? ''] ?? 0), muscleTo: r1(b[muscle ?? ''] ?? 0) };
  });
}

export interface LabChange { day: string; exerciseId: string; from: number; to: number; muscle: string | null; /** Weekly sets of its main muscle, before and after. */ weekFrom: number; weekTo: number }

/** Every exercise whose sets differ from your program now (0 = not there). */
export function changesOf(now: LabProgram, next: LabProgram, c: Pick<LabContext, 'exOf' | 'perWeek'>): LabChange[] {
  const a = weekSets(now, c), b = weekSets(next, c), out: LabChange[] = [];
  for (const day of new Set([...Object.keys(now.days), ...Object.keys(next.days)])) {
    const ids = [...new Set([...(next.days[day] ?? []), ...(now.days[day] ?? [])].map((x) => x.exerciseId))];
    for (const id of ids) {
      const n = (p: LabProgram) => (p.days[day] ?? []).filter((x) => x.exerciseId === id).reduce((k, x) => k + x.sets, 0);
      const from = n(now), to = n(next), muscle = c.exOf(id)?.muscle ?? null;
      if (from !== to) out.push({ day, exerciseId: id, from, to, muscle, weekFrom: r1(a[muscle ?? ''] ?? 0), weekTo: r1(b[muscle ?? ''] ?? 0) });
    }
  }
  return out;
}

export const sameProgram = (a: LabProgram, b: LabProgram, c: Pick<LabContext, 'exOf' | 'perWeek'>) => a.rotation.join() === b.rotation.join() && changesOf(a, b, c).length === 0;

/** Why a change is there, in words. `name` turns a muscle key into its label. */
export function whyOf(x: LabChange, c: LabContext, focus: string[], name: (m: string) => string): string {
  if (!x.muscle) return '';
  const m = name(x.muscle), week = Math.abs(x.weekTo - x.weekFrom) < 0.05 ? `${m} stays at ${x.weekTo} sets a week` : `${m} ${x.weekFrom} → ${x.weekTo} sets a week`;
  if (x.to > x.from) {
    if (focus.includes(x.muscle)) return `${week}. Your pick.`;
    if (c.lagging?.includes(x.muscle)) return `${week}. It is behind your other muscles.`;
    if (c.stuckFresh?.includes(x.muscle)) return `${week}. It is stuck while well recovered.`;
    return `${week}. A set does more here than where it came from.`;
  }
  if (x.weekTo >= x.weekFrom - 0.05) return `${week}. Other lifts cover it.`;
  if (c.stuckTired?.includes(x.muscle)) return `${week}. It is stuck and not recovered in time.`;
  if (c.ahead?.includes(x.muscle)) return `${week}. It is ahead of your other muscles.`;
  return `${week}. ${x.weekTo >= 10 ? 'Still plenty.' : 'Enough to hold or grow.'}`;
}
