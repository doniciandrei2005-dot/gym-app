// Gamification: XP and levels, the weekly streak, weekly quests, badges, exercise and muscle levels, the monthly recap.
// Pure: no database, no clock. Everything is worked out again from the logged data, so it is deterministic.
//
// Ground rules (Andrei, 14-15 Dec):
// - XP comes only from FOLLOWING THE PLAN, never from doing more. Extra sets, a second session in a day, training on a
//   Rest verdict or past the days-in-a-row limit, eating under the calorie range, or losing weight faster than the
//   target check allows all earn 0.
// - A reduced session (recovery or readiness check) or one stopped for symptoms, and a rest day the app asked for, count in full.
// - Streaks count weeks, not days; sick, away and trip weeks pause them. XP is never taken away.
import { isHardKind } from './cardio';
import { addDays } from '../lib/dates';
import type { Settings } from '../config/defaults';
import type { Exercise } from './types';
import { verdictFor, type RecoveryDay, type Verdict } from './recovery';
import { onTarget, type DayTotals, type Target } from './nutrition';
import { cycledTargetOn } from './food5';
import { dueDates, dueState, type CheckinRow } from './checkin';
import { sessionE1rm, weekStart, type StatSet } from './stats';
import { effectiveLoad } from './recommend';
import { trend, type FlaggedWeighIn } from './weight';

export interface GSession { id: string; date: string; day_type: string; exclude_reason?: string | null; readiness?: string | null }

/**
 * Sets the plan asked for in a session, given how the day adjusted it: stopped for symptoms counts in full ('full');
 * a reduced session (recovery reduce/rest, or the readiness check) asks `reducedSets` per exercise; others the normal plan.
 */
export function adjustedSets(q: GSession, normal: number, reducedSets: number): number | 'full' {
  const r = q.exclude_reason ?? '';
  if (r.startsWith('Stop')) return 'full';
  if (q.readiness === 'reduced' || /reduce|rest day/i.test(r)) return Math.min(normal, reducedSets);
  return normal;
}
export interface GSet { session_id: string; exercise_id: string; set_number: number; weight: number; reps: number; bodyweight: number | null }
export interface GSlot { day_type: string; exercise_id: string; sets: number; backup_for: string | null; abs_rotation: boolean }

/** Closed weeks kept in the user's settings, so XP does not shrink when old data leaves the phone's window. */
export interface BankWeek { xp: number; onPlan: boolean | null; quests: number; ex: Record<string, number>; sessions?: number; bests?: number }
export interface GameBank { weeks: Record<string, BankWeek>; badges: Record<string, string> }

export interface GameInput {
  today: string;
  s: Settings;
  sessions: GSession[];
  sets: GSet[];
  slots: GSlot[];
  exercises: Exercise[];
  recovery: RecoveryDay[];
  trips: { start_date: string; end_date: string }[];
  partyDates: string[];
  /** Food totals per day (from dayTotals), or null when food data is not loaded. */
  food: { date: string; t: DayTotals }[] | null;
  targets: Target[];
  creatine: string[];
  weighIns: FlaggedWeighIn[];
  checkins: CheckinRow[];
  cardio: { date: string; kind: string; hard_watts: number | null }[];
  vo2: { date: string; value: number }[];
  bank?: GameBank | null;
}

export interface XpItem { key: string; label: string; xp: number }
export interface GameDay { date: string; verdict: Verdict; items: XpItem[]; xp: number }

export type QuestKey = 'sessions' | 'checkin' | 'protein' | 'food' | 'sleep' | 'weigh' | 'fourByFour' | 'creatine';
export interface Quest { key: QuestKey; label: string; value: number; target: number; done: boolean; doneOn: string | null }
export interface GameWeek {
  start: string; end: string;
  /** null = paused (sick, away or travelling on enough days), or not judged (before the start date). */
  onPlan: boolean | null;
  current: boolean;
  planned: number;
  quests: Quest[];
  xp: number;
  banked: boolean;
  /** A missed week covered by a streak shield. */
  shielded?: boolean;
  /** The saved totals of a banked week. */
  bank?: BankWeek;
}

export interface Badge { id: string; group: string; title: string; need: string; date: string | null; progress: [number, number] | null }
export interface Level { level: number; into: number; need: number; total: number }
export interface ExXp { sessionId: string; date: string; xp: number; total: number; parts: XpItem[] }

export interface GameState {
  start: string;
  days: GameDay[];
  weeks: GameWeek[];
  total: number;
  level: Level;
  streak: number;
  bestStreak: number;
  /** Streak shields held, and weeks on plan towards the next one. */
  shields: { held: number; towardsNext: number; every: number };
  badges: Badge[];
  /** Per exercise, its sessions since the start with the XP each earned (running total). */
  exercise: Map<string, ExXp[]>;
  /** Closed weeks that are not in the bank yet: save these. */
  toBank: Record<string, BankWeek>;
  newBadgesToBank: Record<string, string>;
}

/** Level from total XP: level n needs first + step * (n - 1) XP to reach n + 1. */
export function levelFrom(total: number, first: number, step: number): Level {
  let level = 1, left = Math.max(0, Math.floor(total));
  for (;;) {
    const need = first + step * (level - 1);
    if (left < need) return { level, into: left, need, total };
    left -= need; level++;
  }
}

/** Muscle level from its strength change since the start: +1 level for every `stepPct` %. */
export function muscleLevel(pct: number | null | undefined, stepPct: number): { level: number; into: number } | null {
  if (pct === null || pct === undefined) return null;
  const x = Math.max(0, pct * 100) / stepPct;
  return { level: 1 + Math.floor(x), into: x - Math.floor(x) };
}

const isRestVerdict = (v: Verdict) => v === 'rest';

export function computeGame(x: GameInput): GameState {
  // Each day's target with calorie cycling applied (training days a bit more, rest days a bit less).
  const sessionDates = x.sessions.map((q) => q.date);
  const targetOf = (d: string) => cycledTargetOn(d, x.targets, x.s.nutrition.cycling, sessionDates);
  const { s, today } = x;
  const g = s.game;
  const sortedSessions = [...x.sessions].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const start = s.body.startDate ?? sortedSessions[0]?.date ?? today;
  const bank: GameBank = { weeks: { ...(x.bank?.weeks ?? {}) }, badges: { ...(x.bank?.badges ?? {}) } };
  const bankBefore = addDays(today, -g.bankAfterDays);
  const ctx = { trips: x.trips, partyDates: x.partyDates };
  const exOf = new Map(x.exercises.map((e) => [e.id, e]));

  // --- Per-day lookups ---
  const trained = new Set(sortedSessions.map((q) => q.date));
  const firstSession = new Map<string, GSession>();
  for (const q of sortedSessions) if (!firstSession.has(q.date)) firstSession.set(q.date, q);
  const setsOf = new Map<string, GSet[]>();
  for (const st of x.sets) { const a = setsOf.get(st.session_id) ?? []; a.push(st); setsOf.set(st.session_id, a); }
  const recByDate = new Map(x.recovery.map((r) => [r.date, r]));
  const foodByDate = new Map((x.food ?? []).map((r) => [r.date, r.t]));
  const creatine = new Set(x.creatine);
  const weighed = new Set(x.weighIns.map((w) => w.date));
  const verdictCache = new Map<string, Verdict>();
  const verdict = (d: string): Verdict => {
    let v = verdictCache.get(d);
    if (!v) { v = verdictFor(x.recovery, d, ctx, s.recovery).verdict; verdictCache.set(d, v); }
    return v;
  };
  const inARowBefore = (d: string) => { let n = 0; while (trained.has(addDays(d, -(n + 1)))) n++; return n; };
  const losingTooFast = (d: string) => {
    const tr = trend(x.weighIns, d, s.nutrition.targetCheck.windowDays);
    return !!tr && tr.n >= 4 && tr.perWeek < s.nutrition.targetCheck.raiseIfTrendBelow;
  };
  // Check-ins: the one that answered each due date.
  const checkinDays = new Set<string>();
  for (const due of dueDates(s.body, today)) {
    if (due > today) break;
    const st = dueState(due, today, x.checkins, s.body);
    if (st.state === 'done' && st.checkin) checkinDays.add(st.checkin.date);
  }
  const fourByFour = [...x.cardio].filter((c) => isHardKind(c.kind)).sort((a, b) => a.date.localeCompare(b.date));
  const first4x4OfWeek = new Set<string>();
  { const seen = new Set<string>(); for (const c of fourByFour) { const w = weekStart(c.date); if (!seen.has(w)) { seen.add(w); first4x4OfWeek.add(c.date); } } }
  const sprintDays = new Set(x.cardio.filter((c) => c.kind === 'sprint').map((c) => c.date));
  const pausedDay = (d: string) => {
    const r = recByDate.get(d);
    return !!(r?.away || (r?.illness && r.illness !== 'none') || x.trips.some((t) => d >= t.start_date && d <= t.end_date));
  };

  // --- Days ---
  const firstLiveWeek = (() => {
    let w = weekStart(start);
    while (bank.weeks[w] && addDays(w, 6) < bankBefore && (bank.weeks[w].sessions !== undefined || addDays(w, 6) < addDays(today, -55))) w = addDays(w, 7);
    return w;
  })();
  const days: GameDay[] = [];
  const restAsToldDays = new Set<string>();
  const sessionCredit = new Map<string, number>(); // session id -> share of the session XP (0-1)
  for (let d = start > firstLiveWeek ? start : firstLiveWeek; d <= today; d = addDays(d, 1)) {
    if (d < start) continue;
    const v = verdict(d);
    const items: XpItem[] = [];
    const q = firstSession.get(d);
    const streakBefore = inARowBefore(d);
    if (q) {
      if (isRestVerdict(v)) items.push({ key: 'session', label: 'Trained on a rest day', xp: 0 });
      else if (streakBefore >= s.training.maxSessionsInARow) items.push({ key: 'session', label: `${streakBefore + 1} days in a row`, xp: 0 });
      else {
        const n = (setsOf.get(q.id) ?? []).length;
        const slots = x.slots.filter((sl) => sl.day_type === q.day_type && !sl.backup_for && !sl.abs_rotation);
        const adj = slots.map((sl) => adjustedSets(q, sl.sets, s.training.reducedSessionSets));
        const planned = adj.includes('full') ? 0 : (adj as number[]).reduce((a, v) => a + v, 0);
        const share = !planned ? 1 : Math.min(1, n / planned);
        sessionCredit.set(q.id, share);
        items.push({ key: 'session', label: share >= 1 ? 'Session done' : `Session, ${n} of ${planned} sets`, xp: Math.round(g.xp.session * share) });
      }
    } else if (d < today && (isRestVerdict(v) || streakBefore >= s.training.maxSessionsInARow)) {
      restAsToldDays.add(d);
      items.push({ key: 'rest', label: isRestVerdict(v) ? 'Rested as advised' : 'Rest day after days in a row', xp: g.xp.restAsTold });
    } else if (d === today && isRestVerdict(v)) {
      restAsToldDays.add(d);
      items.push({ key: 'rest', label: 'Resting as advised', xp: g.xp.restAsTold });
    }
    const t = foodByDate.get(d);
    if (t) {
      const target = targetOf(d);
      const on = onTarget(t, target);
      if (on && losingTooFast(d)) items.push({ key: 'food', label: 'Losing too fast: eat to target', xp: 0 });
      else if (on) items.push({ key: 'food', label: 'Food on target', xp: g.xp.foodOnTarget });
      else if (on === false && target && t.status === 'logged' && t.kcal < target.kcal_low) items.push({ key: 'food', label: 'Under the calorie range', xp: 0 });
      if (target && (t.status === 'logged' || t.status === 'open' || t.status === 'estimated') && t.protein >= target.protein_floor) items.push({ key: 'protein', label: 'Protein minimum', xp: g.xp.protein });
    }
    const r = recByDate.get(d);
    if (r?.sleep_h != null && r.sleep_h >= s.recovery.shortSleepH) items.push({ key: 'sleep', label: `Slept ${s.recovery.shortSleepH} h+`, xp: g.xp.sleep });
    if (weighed.has(d)) items.push({ key: 'weigh', label: 'Weighed in', xp: g.xp.weighIn });
    if (creatine.has(d)) items.push({ key: 'creatine', label: 'Creatine', xp: g.xp.creatine });
    if (first4x4OfWeek.has(d) && !(q && isRestVerdict(v))) items.push({ key: 'fourByFour', label: 'Hard cardio session', xp: g.xp.fourByFour });
    if (sprintDays.has(d)) items.push({ key: 'sprint', label: 'Sprint finisher', xp: g.xp.sprint });
    const capped = Math.min(g.dailyCap, items.reduce((a, i) => a + i.xp, 0));
    if (checkinDays.has(d)) items.push({ key: 'checkin', label: 'Check-in done', xp: g.xp.checkin });
    days.push({ date: d, verdict: v, items, xp: capped + (checkinDays.has(d) ? g.xp.checkin : 0) });
  }
  const dayOf = new Map(days.map((d) => [d.date, d]));

  // --- Weeks, quests and the streak ---
  const weeks: GameWeek[] = [];
  const toBank: Record<string, BankWeek> = {};
  const has4x4 = fourByFour.length > 0, hasCreatine = x.creatine.length > 0, hasTargets = x.targets.length > 0;
  let prevRatios: Partial<Record<QuestKey, number>> = {};
  const exercise = exerciseXp(x, start, verdict, sessionCredit);
  for (let w = weekStart(start); w <= today; w = addDays(w, 7)) {
    const end = addDays(w, 6), current = end >= today;
    const banked = bank.weeks[w];
    // Entries saved before sessions and bests were banked are worked out again while the data is still on the phone.
    if (banked && end < bankBefore && (banked.sessions !== undefined || end < addDays(today, -55))) {
      weeks.push({ start: w, end, onPlan: banked.onPlan, current: false, planned: 0, quests: [], xp: banked.xp, banked: true, bank: banked });
      prevRatios = {};
      continue;
    }
    const wd = [...Array(7).keys()].map((i) => addDays(w, i)).filter((d) => d >= start && d <= today);
    const before = sortedSessions.filter((q) => q.date >= addDays(w, -28) && q.date < w).length;
    const planned = s.scorecard.plannedSessionsPerWeek ?? (before ? Math.round(before / 4) : s.training.rotation.length);
    const countDays = (f: (d: string) => boolean) => wd.filter(f);
    const metric: Record<QuestKey, string[]> = {
      sessions: countDays((d) => restAsToldDays.has(d) && isRestVerdict(verdict(d)) || (dayOf.get(d)?.items.some((i) => i.key === 'session' && i.xp > 0) ?? false)),
      checkin: countDays((d) => checkinDays.has(d)),
      protein: countDays((d) => dayOf.get(d)?.items.some((i) => i.key === 'protein') ?? false),
      food: countDays((d) => dayOf.get(d)?.items.some((i) => i.key === 'food' && i.xp > 0) ?? false),
      sleep: countDays((d) => dayOf.get(d)?.items.some((i) => i.key === 'sleep') ?? false),
      weigh: countDays((d) => weighed.has(d)),
      fourByFour: countDays((d) => first4x4OfWeek.has(d)),
      creatine: countDays((d) => creatine.has(d)),
    };
    const dueThisWeek = dueDates(s.body, end).some((d) => d >= w && d <= end);
    const defs: { key: QuestKey; label: string; target: number }[] = [];
    const optional: { key: QuestKey; label: string; target: number }[] = [];
    defs.push({ key: 'sessions', label: `Train ${planned} times (rest days the app asks for count)`, target: planned });
    if (dueThisWeek) defs.push({ key: 'checkin', label: 'Do your tape and photo check-in', target: 1 });
    if (hasTargets) optional.push({ key: 'protein', label: 'Protein minimum on 6 days', target: 6 });
    if (hasTargets) optional.push({ key: 'food', label: 'Food on target on 5 days', target: 5 });
    optional.push({ key: 'sleep', label: `Sleep ${s.recovery.shortSleepH} h or more on 5 nights`, target: 5 });
    optional.push({ key: 'weigh', label: 'Weigh in on 4 mornings', target: 4 });
    if (has4x4) optional.push({ key: 'fourByFour', label: 'One hard cardio session', target: 1 });
    if (hasCreatine) optional.push({ key: 'creatine', label: 'Creatine every day', target: 7 });
    // Last week's weakest areas first; ties keep the order above.
    optional.sort((a, b) => (prevRatios[a.key] ?? 1) - (prevRatios[b.key] ?? 1));
    const chosen = [...defs, ...optional.slice(0, Math.max(0, g.quests.max - 1))]; // the check-in comes on top
    const quests: Quest[] = chosen.map((c) => {
      const list = metric[c.key];
      const done = list.length >= c.target;
      return { ...c, value: list.length, done, doneOn: done ? list[c.target - 1] : null };
    });
    prevRatios = Object.fromEntries((Object.keys(metric) as QuestKey[]).map((k) => {
      const tgt = k === 'sessions' ? planned : k === 'protein' ? 6 : k === 'food' ? 5 : k === 'sleep' ? 5 : k === 'weigh' ? 4 : k === 'creatine' ? 7 : 1;
      return [k, Math.min(1, metric[k].length / Math.max(1, tgt))];
    }));
    // Quest bonuses land on the day each quest was completed.
    for (const qu of quests) if (qu.doneOn) {
      const day = dayOf.get(qu.doneOn);
      if (day) { day.items.push({ key: 'quest', label: `Quest: ${qu.label}`, xp: g.xp.quest }); day.xp += g.xp.quest; }
    }
    if (quests.length && quests.every((qu) => qu.done)) {
      const last = quests.map((qu) => qu.doneOn!).sort().at(-1)!;
      const day = dayOf.get(last);
      if (day) { day.items.push({ key: 'quest', label: 'All quests this week', xp: g.xp.allQuests }); day.xp += g.xp.allQuests; }
    }
    const full = w >= start;
    const paused = wd.filter(pausedDay).length >= g.streak.pauseDays;
    const foodLogged = wd.filter((d) => foodByDate.get(d) && onTarget(foodByDate.get(d)!, targetOf(d)) !== null).length;
    const met = metric.sessions.length >= planned && (foodLogged === 0 || metric.food.length >= g.streak.foodDays);
    const onPlan = !full ? null : met ? true : current || paused ? null : false;
    const xp = days.filter((d) => d.date >= w && d.date <= end).reduce((a, d) => a + d.xp, 0);
    weeks.push({ start: w, end, onPlan, current, planned, quests, xp, banked: false });
    if (end < bankBefore && !current) {
      const ex: Record<string, number> = {};
      for (const [id, list] of exercise) { const n = list.filter((e) => e.date >= w && e.date <= end).reduce((a, e) => a + e.xp, 0); if (n) ex[id] = n; }
      const inW = (d: string) => d >= w && d <= end;
      toBank[w] = { xp, onPlan, quests: quests.filter((q) => q.done).length, ex,
        sessions: days.filter((d) => inW(d.date) && d.items.some((i) => i.key === 'session' && i.xp > 0)).length,
        bests: [...exercise.values()].flat().filter((e) => inW(e.date) && e.parts.some((p) => p.key === 'best')).length };
    }
  }

  // Streak shield: one free pass for every `shield.everyWeeks` weeks on plan (up to `shield.max` held). A missed week
  // with a shield in hand uses it and counts as paused instead of ending the streak.
  let shields = 0, sinceShield = 0;
  for (const wk of weeks) {
    if (wk.onPlan === true) { if (++sinceShield >= g.shield.everyWeeks) { sinceShield = 0; shields = Math.min(g.shield.max, shields + 1); } }
    else if (wk.onPlan === false && shields > 0) { shields--; wk.onPlan = null; wk.shielded = true; }
  }
  // Streak: the current week counts once it is met; paused weeks are skipped; one missed week ends it.
  let streak = 0, best = 0, run = 0, ended = false;
  for (let i = weeks.length - 1; i >= 0; i--) {
    const wk = weeks[i];
    if (wk.onPlan === true) { if (!ended) streak++; }
    else if (wk.onPlan === false) ended = true;
  }
  for (const wk of weeks) { if (wk.onPlan === true) best = Math.max(best, ++run); else if (wk.onPlan === false) run = 0; }

  // Exercise totals include banked weeks.
  const bankedEx = new Map<string, number>();
  for (const [w, b] of Object.entries(bank.weeks)) if (addDays(w, 6) < bankBefore && w < firstLiveWeek) for (const [id, n] of Object.entries(b.ex)) bankedEx.set(id, (bankedEx.get(id) ?? 0) + n);
  for (const [id, list] of exercise) {
    let tot = bankedEx.get(id) ?? 0;
    for (const e of list) { if (e.date < firstLiveWeek) continue; tot += e.xp; e.total = tot; }
  }

  const total = weeks.reduce((a, w) => a + w.xp, 0);
  const level = levelFrom(total, g.level.first, g.level.step);
  const badges = computeBadges(x, start, days, weeks, exercise, best, bank.badges, exOf);
  const newBadgesToBank: Record<string, string> = {};
  for (const b of badges) if (b.date && !bank.badges[b.id]) newBadgesToBank[b.id] = b.date;
  return { start, days, weeks, total, level, streak, bestStreak: best, shields: { held: shields, towardsNext: sinceShield, every: g.shield.everyWeeks }, badges, exercise, toBank, newBadgesToBank };
}

/**
 * Exercise XP, session by session: done as planned (no credit for extra sets), progress since last time (more reps at
 * the same weight, or more weight), and a new best e1RM. Nothing on a Rest-verdict day.
 */
function exerciseXp(x: GameInput, start: string, verdict: (d: string) => Verdict, sessionCredit: Map<string, number>): Map<string, ExXp[]> {
  const e = x.s.game.exercise;
  const sess = new Map(x.sessions.map((q) => [q.id, q]));
  const grouped = new Map<string, Map<string, GSet[]>>();
  for (const st of x.sets) {
    if (!sess.has(st.session_id)) continue;
    const m = grouped.get(st.exercise_id) ?? new Map<string, GSet[]>();
    const a = m.get(st.session_id) ?? []; a.push(st); m.set(st.session_id, a); grouped.set(st.exercise_id, m);
  }
  const out = new Map<string, ExXp[]>();
  const maxReps = x.s.training.maxRepsForProjection;
  for (const ex of x.exercises) {
    const m = grouped.get(ex.id);
    if (!m) continue;
    const list = [...m.entries()].map(([id, sets]) => ({ q: sess.get(id)!, sets })).sort((a, b) => a.q.date.localeCompare(b.q.date) || a.q.id.localeCompare(b.q.id));
    let best = 0, total = 0;
    let prev: { top: number; reps: number } | null = null;
    const rows: ExXp[] = [];
    for (const { q, sets } of list) {
      const ss: StatSet[] = sets.map((st) => ({ weight: st.weight, reps: st.reps, bodyweight: st.bodyweight, set_number: st.set_number }));
      const e1 = sessionE1rm(ex, ss, maxReps, null);
      const load = (st: StatSet) => effectiveLoad(ex, st, null);
      const top = Math.max(...ss.map(load));
      const repsAtTop = ss.filter((st) => Math.abs(load(st) - top) < 1e-6).reduce((n, st) => n + st.reps, 0);
      if (q.date >= start) {
        const parts: XpItem[] = [];
        // Only the day's credited session earns (not a second one, not one on a Rest day or past the in-a-row limit).
        if (sessionCredit.has(q.id) && !isRestVerdict(verdict(q.date))) {
          const slot = x.slots.find((sl) => sl.day_type === q.day_type && sl.exercise_id === ex.id && !sl.backup_for);
          const adj = adjustedSets(q, slot?.sets ?? sets.length, x.s.training.reducedSessionSets);
          const planned = adj === 'full' ? sets.length : adj;
          const share = Math.min(1, sets.length / Math.max(1, planned));
          parts.push({ key: 'done', label: share >= 1 ? 'Sets done' : `${sets.length} of ${planned} sets`, xp: Math.round(e.session * share) });
          if (prev) {
            if (top > prev.top + 1e-6) parts.push({ key: 'weight', label: 'More weight', xp: e.weightUp });
            else if (Math.abs(top - prev.top) < 1e-6 && repsAtTop > prev.reps) parts.push({ key: 'reps', label: `+${repsAtTop - prev.reps} reps`, xp: Math.min(e.repCap, (repsAtTop - prev.reps) * e.perRep) });
          }
          if (best > 0 && e1 > best * 1.0001) parts.push({ key: 'best', label: 'New best', xp: e.newBest });
        }
        const xp = parts.reduce((a, p) => a + p.xp, 0);
        total += xp;
        rows.push({ sessionId: q.id, date: q.date, xp, total, parts });
      }
      best = Math.max(best, e1);
      prev = { top, reps: repsAtTop };
    }
    out.set(ex.id, rows);
  }
  return out;
}

const MILESTONES = {
  sessions: [10, 25, 50, 100, 250],
  bests: [1, 10, 25, 50, 100],
  load: [100, 140, 180],
  pullup: [10, 20, 30],
  watts: [200, 220, 250],
  vo2: [45, 50, 55],
  checkins: [3, 6, 12],
  streak: [4, 8, 12, 26, 52],
  level: [5, 10, 20, 30, 50],
};

function computeBadges(x: GameInput, start: string, days: GameDay[], weeks: GameWeek[], exercise: Map<string, ExXp[]>,
  bestStreak: number, banked: Record<string, string>, exOf: Map<string, Exercise>): Badge[] {
  const out: Badge[] = [];
  const add = (id: string, group: string, title: string, need: string, date: string | null, progress: [number, number] | null) =>
    out.push({ id, group, title, need, date: banked[id] && (!date || banked[id] < date) ? banked[id] : date, progress: (banked[id] || date) ? null : progress });

  const sessions = [...new Map(x.sessions.filter((q) => q.date >= start).sort((a, b) => a.date.localeCompare(b.date)).map((q) => [q.date, q])).values()];
  for (const n of MILESTONES.sessions) add(`sessions-${n}`, 'Sessions', `${n} sessions`, `Train ${n} sessions`, sessions[n - 1]?.date ?? null, [sessions.length, n]);

  const bests = [...exercise.values()].flat().filter((e) => e.parts.some((p) => p.key === 'best')).map((e) => e.date).sort();
  for (const n of MILESTONES.bests) add(`bests-${n}`, 'New bests', n === 1 ? 'First new best' : `${n} new bests`, `Set ${n} new best e1RM${n === 1 ? '' : 's'}`, bests[n - 1] ?? null, [bests.length, n]);

  const sessById = new Map(x.sessions.map((q) => [q.id, q]));
  const loadFirst = new Map<number, string>(), pullFirst = new Map<number, string>();
  let topLoad = 0, topPull = 0;
  for (const st of x.sets) {
    const q = sessById.get(st.session_id), ex = exOf.get(st.exercise_id);
    if (!q || !ex || q.date < start) continue;
    if (['barbell', 'smith', 'plates_total'].includes(ex.loading)) {
      const kg = effectiveLoad(ex, st, null);
      topLoad = Math.max(topLoad, kg);
      for (const m of MILESTONES.load) if (kg >= m && (!loadFirst.has(m) || q.date < loadFirst.get(m)!)) loadFirst.set(m, q.date);
    }
    if (ex.loading === 'bodyweight_plus_load') {
      topPull = Math.max(topPull, st.weight);
      for (const m of MILESTONES.pullup) if (st.weight >= m && (!pullFirst.has(m) || q.date < pullFirst.get(m)!)) pullFirst.set(m, q.date);
    }
  }
  for (const m of MILESTONES.load) add(`load-${m}`, 'Strength', `${m} kg club`, `One set at ${m} kg on a barbell or plate-loaded lift`, loadFirst.get(m) ?? null, [Math.round(topLoad), m]);
  for (const m of MILESTONES.pullup) add(`pullup-${m}`, 'Strength', `+${m} kg bodyweight lift`, `A set with ${m} kg added on a bodyweight lift`, pullFirst.get(m) ?? null, [Math.round(topPull), m]);

  const fb = x.cardio.filter((c) => c.kind === '4x4' && c.date >= start).sort((a, b) => a.date.localeCompare(b.date));
  add('4x4-1', 'Cardio', 'First 4x4', 'Do a 4x4, on any machine', fb[0]?.date ?? null, null);
  const topW = Math.max(0, ...fb.map((c) => c.hard_watts ?? 0));
  for (const m of MILESTONES.watts) add(`watts-${m}`, 'Cardio', `${m} W 4x4`, `A 4x4 at ${m} W`, fb.find((c) => (c.hard_watts ?? 0) >= m)?.date ?? null, [topW, m]);
  const vo2 = [...x.vo2].sort((a, b) => a.date.localeCompare(b.date));
  const topV = Math.max(0, ...vo2.map((v) => v.value));
  for (const m of MILESTONES.vo2) add(`vo2-${m}`, 'Cardio', `VO2 max ${m}`, `VO2 max of ${m} or more`, vo2.find((v) => v.value >= m)?.date ?? null, [Math.round(topV * 10) / 10, m]);

  const ci = days.filter((d) => d.items.some((i) => i.key === 'checkin')).map((d) => d.date);
  for (const n of MILESTONES.checkins) add(`checkins-${n}`, 'Check-ins', `${n} check-ins`, `${n} tape and photo check-ins on time`, ci[n - 1] ?? null, [ci.length, n]);

  // Streak badges: the date the run reached n weeks.
  const reached = new Map<number, string>();
  let run = 0;
  for (const w of weeks) {
    if (w.onPlan === true) { run++; for (const n of MILESTONES.streak) if (run >= n && !reached.has(n)) reached.set(n, w.current ? x.today : w.end); }
    else if (w.onPlan === false) run = 0;
  }
  for (const n of MILESTONES.streak) add(`streak-${n}`, 'Streak', `${n} weeks on plan`, `${n} weeks in a row on plan`, reached.get(n) ?? null, [bestStreak, n]);

  // Level badges: the day the running total crossed each level.
  const g = x.s.game;
  const bankedXp = weeks.filter((w) => w.banked).reduce((a, w) => a + w.xp, 0);
  let tot = bankedXp;
  const lvlDate = new Map<number, string>();
  for (const d of days) {
    tot += d.xp;
    const lv = levelFrom(tot, g.level.first, g.level.step).level;
    for (const n of MILESTONES.level) if (lv >= n && !lvlDate.has(n)) lvlDate.set(n, d.date);
  }
  const lvNow = levelFrom(tot, g.level.first, g.level.step).level;
  for (const n of MILESTONES.level) add(`level-${n}`, 'Levels', `Level ${n}`, `Reach level ${n}`, lvlDate.get(n) ?? null, [lvNow, n]);

  // Seven days in a row with food on target.
  let foodRun = 0, foodDate: string | null = null, foodBest = 0;
  for (const d of days) {
    if (d.items.some((i) => i.key === 'food' && i.xp > 0)) { foodRun++; foodBest = Math.max(foodBest, foodRun); if (foodRun >= 7 && !foodDate) foodDate = d.date; }
    else if (d.date < x.today) foodRun = 0;
  }
  add('food-7', 'Food', 'Dialled in', 'Food on target 7 days in a row', foodDate, [foodBest, 7]);
  return out;
}

export interface Recap {
  period: string; xp: number; xpBefore: number; xpAfter: number; sessions: number; restAsTold: number;
  newBests: number; badges: Badge[]; weeksOnPlan: number; weeksJudged: number; foodOn: number; foodDays: number;
  sleepOk: number; days: number; quests: number;
  /** Weeks of the period kept only as totals (older than the phone's data): food and sleep counts leave them out. */
  bankedWeeks: number;
}

/** A month (yyyy-mm) or a year (yyyy) in numbers. */
export function monthRecap(g: GameState, period: string): Recap {
  const from = period.length === 4 ? `${period}-01-01` : `${period}-01`;
  const inP = (d: string) => d.startsWith(period);
  const ds = g.days.filter((d) => inP(d.date));
  const banked = g.weeks.filter((w) => w.banked && inP(w.start));
  const xp = ds.reduce((a, d) => a + d.xp, 0) + banked.reduce((a, w) => a + w.xp, 0);
  const before = g.weeks.filter((w) => w.banked && w.start < from).reduce((a, w) => a + w.xp, 0) + g.days.filter((d) => d.date < from).reduce((a, d) => a + d.xp, 0);
  const has = (d: GameDay, k: string, pos = true) => d.items.some((i) => i.key === k && (!pos || i.xp > 0));
  const weeks = g.weeks.filter((w) => inP(w.end) && !w.current);
  return {
    period, xp,
    xpBefore: before, xpAfter: before + xp,
    sessions: ds.filter((d) => has(d, 'session')).length + banked.reduce((a, w) => a + (w.bank?.sessions ?? 0), 0),
    restAsTold: ds.filter((d) => has(d, 'rest')).length,
    newBests: [...g.exercise.values()].flat().filter((e) => inP(e.date) && e.parts.some((p) => p.key === 'best')).length + banked.reduce((a, w) => a + (w.bank?.bests ?? 0), 0),
    badges: g.badges.filter((b) => b.date && inP(b.date)),
    weeksOnPlan: weeks.filter((w) => w.onPlan === true).length,
    weeksJudged: weeks.filter((w) => w.onPlan !== null).length,
    foodOn: ds.filter((d) => has(d, 'food')).length,
    foodDays: ds.filter((d) => d.items.some((i) => i.key === 'food')).length,
    sleepOk: ds.filter((d) => has(d, 'sleep')).length,
    days: ds.length,
    quests: ds.reduce((a, d) => a + d.items.filter((i) => i.key === 'quest' && !i.label.startsWith('All')).length, 0) + banked.reduce((a, w) => a + (w.bank?.quests ?? 0), 0),
    bankedWeeks: banked.length,
  };
}

/** Title shown under the level: the last one whose level has been reached. */
export const TITLES: [number, string][] = [[1, 'Rookie'], [5, 'Regular'], [10, 'Committed'], [15, 'Disciplined'], [20, 'Iron'], [30, 'Steel'], [40, 'Veteran'], [50, 'Elite']];
export function titleFor(level: number): { title: string; next: [number, string] | null } {
  let i = 0;
  while (i + 1 < TITLES.length && TITLES[i + 1][0] <= level) i++;
  return { title: TITLES[i][1], next: TITLES[i + 1] ?? null };
}

export interface Chapter { n: number; start: string; end: string; current: boolean }
/** Chapters: blocks of `days` days from the start date (8 weeks = four check-ins and target checks). */
export function chapters(start: string, today: string, days: number): Chapter[] {
  const out: Chapter[] = [];
  for (let n = 1, d = start; d <= today; n++, d = addDays(d, days)) {
    const end = addDays(d, days - 1);
    out.push({ n, start: d, end, current: today <= end });
  }
  return out;
}

/** XP of each day from `from` to `to` (banked weeks spread evenly over their days). */
export function xpByDay(g: GameState, from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of g.weeks) if (w.banked) for (let i = 0; i < 7; i++) out.set(addDays(w.start, i), Math.round(w.xp / 7));
  for (const d of g.days) out.set(d.date, d.xp);
  for (const k of [...out.keys()]) if (k < from || k > to) out.delete(k);
  return out;
}

/** Best e1RM the planned sets would give, and whether that beats every session before. */
export function planBeatsBest(ex: Exercise, plan: { weight: number; reps: number }[], past: { sets: StatSet[] }[], maxReps: number, bw: number | null): boolean {
  if (!plan.length || !past.length) return false;
  const before = Math.max(0, ...past.map((p) => sessionE1rm(ex, p.sets, maxReps, bw)));
  const planned = sessionE1rm(ex, plan.map((p, i) => ({ weight: p.weight, reps: p.reps, bodyweight: bw, set_number: i + 1 })), maxReps, bw);
  return before > 0 && planned > before * 1.0001;
}
