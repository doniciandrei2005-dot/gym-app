// Strength balance (0.53.0): how evenly your muscles are getting stronger, which ones lag behind the rest,
// and the program change that targets them. Pure functions: no database, no clock.
//
// Why not strength standards? Tables like "bench 1.25 × bodyweight" are for barbell lifts. Most of the program is
// machines and cables, where the number on the stack depends on the machine's levers and pulleys, so a lat
// pulldown's kg can't be compared with a leg extension's. What can be compared is how fast each muscle's own lifts
// improve. So every lift gets its own trend (a robust slope of log e1RM over the last 12 weeks), each muscle is
// the average of its main lifts, and balance is how alike those rates are, plus whether opposing groups
// (push/pull, quads/hamstrings, upper/lower, front/rear delts) grow at the same pace, so the ratios between them
// (Ruas 2019 for quads/hamstrings) stay where they are.
import { addDays } from '../lib/dates';
import type { Exercise } from './types';

const DAY = 864e5;
/** Days in an average month, to turn a slope per day into % per month. */
const MONTH = 30.44;

export interface LiftTrend { id: string; name: string; pctPerMonth: number; sessions: number }
export interface MuscleTrend { muscle: string; pctPerMonth: number; sessions: number; lifts: LiftTrend[] }

/** Theil-Sen slope: the median of all pairwise slopes, so one odd session can't swing it. */
export function theilSen(pts: { x: number; y: number }[]): number | null {
  const s: number[] = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const dx = pts[j].x - pts[i].x;
    if (Math.abs(dx) > 1e-9) s.push((pts[j].y - pts[i].y) / dx);
  }
  if (!s.length) return null;
  s.sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * One lift's strength trend in % per month over `from`..`to`: Theil-Sen slope of ln(e1RM) against days.
 * Needs 3 sessions spread over at least 3 weeks. Capped at ±15% a month (a new lift's first weeks are learning).
 */
export function liftTrend(pts: { date: string; value: number }[], from: string, to: string): { pctPerMonth: number; sessions: number } | null {
  const p = pts.filter((q) => q.date >= from && q.date <= to && q.value > 0);
  if (p.length < 3) return null;
  const t0 = Date.parse(p[0].date);
  if ((Date.parse(p[p.length - 1].date) - t0) / DAY < 21) return null;
  const b = theilSen(p.map((q) => ({ x: (Date.parse(q.date) - t0) / DAY, y: Math.log(q.value) })));
  if (b === null) return null;
  const pct = (Math.exp(b * MONTH) - 1) * 100;
  return { pctPerMonth: Math.max(-15, Math.min(15, pct)), sessions: p.length };
}

/**
 * Per main muscle: the session-weighted average of its lifts' trends (lifts where it is the main muscle; abs left
 * out, they rotate). `series` gives each exercise's e1RM per counted session.
 */
export function muscleTrends(exercises: Exercise[], series: (ex: Exercise) => { date: string; value: number }[], from: string, to: string): MuscleTrend[] {
  const by = new Map<string, LiftTrend[]>();
  for (const ex of exercises) {
    if (!ex.muscle || ex.muscle === 'abs') continue;
    const t = liftTrend(series(ex), from, to);
    if (!t) continue;
    const l = by.get(ex.muscle) ?? [];
    l.push({ id: ex.id, name: ex.name, ...t });
    by.set(ex.muscle, l);
  }
  return [...by].map(([muscle, lifts]) => {
    const n = lifts.reduce((a, l) => a + l.sessions, 0);
    return { muscle, sessions: n, lifts: lifts.sort((a, b) => b.sessions - a.sessions),
      pctPerMonth: r1(lifts.reduce((a, l) => a + l.pctPerMonth * l.sessions, 0) / n) };
  }).sort((a, b) => b.pctPerMonth - a.pctPerMonth);
}

/** Opposing groups whose strength should grow at the same pace, so their ratio holds. */
export const PAIRS: { key: string; label: string; a: string[]; b: string[]; aLabel: string; bLabel: string }[] = [
  { key: 'pushpull', label: 'Push vs pull', aLabel: 'push', bLabel: 'pull', a: ['chest', 'front_delts', 'triceps'], b: ['lats', 'upper_back', 'rear_delts', 'biceps'] },
  { key: 'quadham', label: 'Quads vs hamstrings', aLabel: 'quads', bLabel: 'hamstrings', a: ['quads'], b: ['hamstrings'] },
  { key: 'upperlower', label: 'Upper vs lower body', aLabel: 'upper', bLabel: 'lower',
    a: ['chest', 'front_delts', 'side_delts', 'rear_delts', 'triceps', 'biceps', 'lats', 'upper_back'], b: ['quads', 'hamstrings', 'glutes', 'adductors', 'calves'] },
  { key: 'delts', label: 'Front vs rear delts', aLabel: 'front', bLabel: 'rear', a: ['front_delts'], b: ['rear_delts'] },
];

export interface PairGap { key: string; label: string; a: number; b: number; gap: number; ahead: string }
export interface Balance {
  score: number;
  /** Part from how alike the muscles' rates are, and part from the opposing pairs (0-100 each). */
  even: number; pairs: number | null;
  /** Spread (SD) of the muscles' rates, % per month. */
  spread: number; median: number;
  muscles: MuscleTrend[];
  pairGaps: PairGap[];
  lagging: (MuscleTrend & { behind: number })[];
  from: string; to: string;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r1 = (x: number) => Math.round(x * 10) / 10;
/**
 * Spreads and gaps are measured against your pace: the typical muscle's rate, at least 2.5% a month. Early in a
 * program every lift jumps 10% a month and a 3% gap is small; later, at 2% a month, a 1% gap means one muscle
 * grows half as fast as another.
 */
const MIN_PACE = 2.5;

/**
 * Strength balance over the 12 weeks to `to` (needs 4+ muscles with a trend). Score = 60% evenness
 * (100 × (1 − SD of the muscles' monthly rates ÷ pace)) + 40% pairs (100 × (1 − mean gap between opposing groups ÷ pace)).
 * Lagging: at least `minBehind` (1%/month), a quarter of the pace and 1 robust SD (1.4826 × MAD) under the median muscle.
 */
export function strengthBalance(muscles: MuscleTrend[], to: string, minBehind = 1, weeks = 12): Balance | null {
  if (muscles.length < 4) return null;
  const rates = muscles.map((m) => m.pctPerMonth);
  const med = median(rates);
  const pace = Math.max(MIN_PACE, Math.abs(med));
  const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
  const spread = Math.sqrt(rates.reduce((a, x) => a + (x - mean) ** 2, 0) / rates.length);
  const even = clamp(100 * (1 - spread / pace));
  const rate = new Map(muscles.map((m) => [m.muscle, m.pctPerMonth]));
  const groupRate = (ms: string[]) => { const v = ms.map((m) => rate.get(m)).filter((x): x is number => x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const pairGaps: PairGap[] = [];
  for (const p of PAIRS) {
    const a = groupRate(p.a), b = groupRate(p.b);
    if (a === null || b === null) continue;
    pairGaps.push({ key: p.key, label: p.label, a: r1(a), b: r1(b), gap: r1(Math.abs(a - b)), ahead: a >= b ? p.aLabel : p.bLabel });
  }
  const pairs = pairGaps.length ? clamp(100 * (1 - pairGaps.reduce((s, g) => s + g.gap, 0) / pairGaps.length / pace)) : null;
  const mad = median(rates.map((x) => Math.abs(x - med))) * 1.4826;
  const cut = Math.max(minBehind, pace / 4, mad);
  const lagging = muscles.filter((m) => med - m.pctPerMonth >= cut).map((m) => ({ ...m, behind: r1(med - m.pctPerMonth) })).sort((a, b) => b.behind - a.behind);
  return {
    score: Math.round(pairs === null ? even : 0.6 * even + 0.4 * pairs), even: Math.round(even), pairs: pairs === null ? null : Math.round(pairs),
    spread: r1(spread), median: r1(med), muscles, pairGaps, lagging, from: addDays(to, -weeks * 7 + 1), to,
  };
}
const clamp = (x: number) => Math.max(0, Math.min(100, x));

export function balanceWord(score: number): string {
  return score >= 80 ? 'even' : score >= 60 ? 'mostly even' : score >= 40 ? 'uneven' : 'very uneven';
}

/** Last day of the month that holds `date`. */
export function monthEnd(date: string): string {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * The month whose end-of-month review is due: the last 3 days of a month review it (up to today), the first 10
 * days of the next month review the month just ended. Otherwise null.
 */
export function reviewWindow(today: string): { month: string; to: string } | null {
  const end = monthEnd(today);
  if (today >= addDays(end, -2)) return { month: today.slice(0, 7), to: today };
  if (Number(today.slice(8, 10)) <= 10) { const prev = addDays(`${today.slice(0, 8)}01`, -1); return { month: prev.slice(0, 7), to: prev }; }
  return null;
}

export type PlanChange =
  | { kind: 'sets'; muscle: string; slotId: string; exercise: string; from: number; to: number; perWeek: number; setsPerWeek: number }
  | { kind: 'first'; muscle: string; slotId: string; exercise: string; day: string; setsPerWeek: number }
  | { kind: 'swap'; muscle: string; from: string; exercise: string; to: string; toName: string; lib: boolean; setsPerWeek: number }
  | { kind: 'none'; muscle: string; setsPerWeek: number; why: string };

export interface SlotLite { id: string; day_type: string; position: number; exercise_id: string; sets: number; backup_for: string | null; abs_rotation: boolean }

/**
 * The program change for one lagging muscle, cheapest lever first:
 * 1. Under `maxSets` hard sets a week: one more set on its main exercise with the fewest sets (cap 5 per exercise);
 *    weekly sets are the best-supported driver of gains (Schoenfeld 2017, Pelland 2024).
 * 2. Already at `maxSets`+: put its main exercise first on its day, where it gets the most effort (Nunes 2021:
 *    exercises done first gained more strength).
 * 3. Already first: a different exercise for the same muscle (`swap`, worked out by the caller) or nothing.
 */
export function planChange(muscle: string, setsPerWeek: number, timesPerWeek: number, slots: SlotLite[], exOf: (id: string) => Exercise | undefined,
  maxSets: number, swap?: (exerciseId: string) => { to: string; name: string; lib: boolean } | null): PlanChange {
  const mine = slots.filter((s) => !s.backup_for && !s.abs_rotation && exOf(s.exercise_id)?.muscle === muscle);
  if (!mine.length) return { kind: 'none', muscle, setsPerWeek, why: 'No exercise in the program has it as the main muscle.' };
  if (setsPerWeek < maxSets) {
    const slot = mine.filter((s) => s.sets < 5).sort((a, b) => a.sets - b.sets || a.position - b.position)[0];
    if (slot) {
      // Each set added to a slot adds about as many weekly sets as that day comes round per week.
      const days = Math.max(0.5, timesPerWeek || 1);
      return { kind: 'sets', muscle, slotId: slot.id, exercise: exOf(slot.exercise_id)?.name ?? '?', from: slot.sets, to: slot.sets + 1, perWeek: r1(days), setsPerWeek };
    }
  }
  const main = [...mine].sort((a, b) => b.sets - a.sets || a.position - b.position)[0];
  const day = slots.filter((s) => s.day_type === main.day_type && !s.backup_for && !s.abs_rotation).sort((a, b) => a.position - b.position);
  if (day[0] && day[0].id !== main.id) return { kind: 'first', muscle, slotId: main.id, exercise: exOf(main.exercise_id)?.name ?? '?', day: main.day_type, setsPerWeek };
  const sw = swap?.(main.exercise_id);
  if (sw) return { kind: 'swap', muscle, from: main.exercise_id, exercise: exOf(main.exercise_id)?.name ?? '?', to: sw.to, toName: sw.name, lib: sw.lib, setsPerWeek };
  return { kind: 'none', muscle, setsPerWeek, why: 'It already has plenty of sets and goes first; give it another month.' };
}

/** New slot order for "put it first": the slot moves to position 1 on its day, the others keep their order. */
export function moveFirst<T extends { id: string; day_type: string; position: number }>(slots: T[], slotId: string): T[] {
  const s = slots.find((x) => x.id === slotId);
  if (!s) return [];
  const day = slots.filter((x) => x.day_type === s.day_type).sort((a, b) => a.position - b.position);
  const was = new Map(day.map((x) => [x.id, x.position]));
  return [s, ...day.filter((x) => x.id !== slotId)].map((x, i) => ({ ...x, position: i + 1 })).filter((x) => x.position !== was.get(x.id));
}
