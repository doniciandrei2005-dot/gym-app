// The Tips tab: every link in src/rules/links.ts turned into ranked cards. Pure: no database, no clock.
// Coded rules only (no AI). A tip never changes a target by itself; the ones that could, offer a button.
import { addDays, fmtDay } from '../lib/dates';
import type { Round3 } from '../data/tips';
import type { Settings } from '../config/defaults';
import type { Route } from '../lib/route';
import type { Exercise } from './types';
import type { DayVerdict, RecoveryDay, RecoveryContext } from './recovery';
import type { FlaggedWeighIn } from './weight';
import type { DayTotals, Target } from './nutrition';
import { stallStatus, type StatSession } from './stats';
import { swapOptions, libraryFor } from '../data/library';
import { achyLifts, type SessionFeedback } from './feedback';
import { saltWeek, type FibreSaltDay } from './fibresalt';
import { balanceWord, levelWord, type Balance } from './strengthbalance';
import type { BalanceReview } from '../data/strengthbalance';
import {
  SOURCES, type SourceKey, proteinNeed, onDeficit, proteinPerMeal, fibreFat, stepsShift, sleepWeek, alcoholAfterLifting,
  muscleLoad, fullWeeks, programMuscles, hrvTrend, daysOff, rhrRising, cardioMinutes, vo2Category, waistToHeight, ffmi, recompStatus,
  waterJump, creatineStart, scores, formVsScore, recoveryPatterns, trendPerWeek, type MealEntry, type TapePoint,
} from './links';

export type TipGroup = 'now' | 'week' | 'watch' | 'patterns';
export type Tone = 'good' | 'info' | 'warn' | 'bad';
export interface Tip {
  /** Stable id, used by "Not now". */
  id: string;
  group: TipGroup;
  tone: Tone;
  /** Higher first within a group. */
  rank: number;
  title: string;
  body: string;
  /** Your numbers behind it. */
  numbers: string[];
  sources: SourceKey[];
  /** Which parts of the app it links, e.g. "Food ← Body". */
  link: string;
  route?: Route;
  /** A button that opens the route, instead of the small link. */
  cta?: string;
  /** A one-tap change the user can apply (new protein floor). */
  apply?: { kind: 'proteinFloor'; grams: number } | { kind: 'deload' }
    | { kind: 'scoreWeights'; weights: { hrv: number; restingHr: number; sleep: number } }
    | { kind: 'kcalUp'; kcal: number } | { kind: 'kcalPerKg'; value: number }
    | { kind: 'sets'; slotId: string; sets: number; label: string }
    | { kind: 'swap'; from: string; to: string; lib: boolean; label: string }
    | { kind: 'first'; slotId: string; label: string }
    | { kind: 'moveSet'; fromSlotId: string; fromSets: number; toSlotId: string; toSets: number; label: string };
}

export interface TipsInput {
  today: string;
  s: Settings;
  verdict: DayVerdict | null;
  recovery: RecoveryDay[];
  ctx: RecoveryContext;
  weighIns: FlaggedWeighIn[];
  bw: number | null;
  sessions: { id: string; date: string; day_type: string; exclude_reason?: string | null; feedback?: SessionFeedback | null }[];
  sets: { session_id: string; exercise_id: string }[];
  slots: { day_type: string; exercise_id: string; sets: number; backup_for: string | null; abs_rotation: boolean }[];
  exercises: Exercise[];
  perExercise: Map<string, StatSession[]>;
  food: { entries: MealEntry[]; days: { date: string; t: DayTotals; fs?: FibreSaltDay }[]; targets: Target[]; creatine: string[] } | null;
  steps: { date: string; steps: number }[];
  cardio: { date: string; kind: string; minutes: number | null }[];
  checkins: TapePoint[];
  vo2: { date: string; value: number }[];
  nextDay: string | null;
  /** Why today is the day for the hard ride, or null when it isn't (rules/cardioplan.ts). */
  cardioToday?: string | null;
  /** The weekly scorecard's own actions for this week. */
  weekActions: string[];
  /** Muscles resting because an injury or a sore lift keeps their lifts out (idea 160). */
  resting?: string[];
  /** Round 3 links (src/data/tips.ts round3). */
  r3?: Round3;
  /** Strength balance now, and the month-end review when one is due (src/data/strengthbalance.ts). */
  balance?: { now: Balance | null; review: BalanceReview | null };
}

const sgn = (x: number, d = 1) => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x).toFixed(d);

export function buildTips(x: TipsInput): Tip[] {
  const { s, today } = x, t = s.tips;
  const out: Tip[] = [];
  const add = (tip: Omit<Tip, 'numbers' | 'sources'> & Partial<Pick<Tip, 'numbers' | 'sources'>>) => out.push({ numbers: [], sources: [], ...tip });
  const muscleName = (m: string) => s.muscles[m] ?? m;
  const tr = trendPerWeek(x.weighIns, today);
  const target = x.food ? latestTarget(x.food.targets, today) : null;
  const deficit = onDeficit(target?.kcal ?? null, target?.maintenance ?? null, tr);
  const lastTape = [...x.checkins].reverse().find((c) => c.bf !== null && c.weight !== null) ?? null;
  const lean = lastTape ? Math.round(lastTape.weight! * (1 - lastTape.bf! / 100) * 10) / 10 : null;
  const complete = x.food ? x.food.days.filter((d) => d.date < today && d.date >= addDays(today, -7) && d.t.status === 'logged' && d.t.basis === 'entries') : [];

  // ------------------------------------------------ now
  const v = x.verdict;
  if (v && v.verdict !== 'unknown') {
    const head: Record<string, [string, Tone]> = {
      train: ['Good to train', 'good'], train_excluded: ['Train normally', 'info'], reduce: ['Go lighter today', 'warn'], rest: ['Rest today', 'bad'],
    };
    const [title, tone] = head[v.verdict];
    add({ id: 'verdict', group: 'now', tone, rank: 100, title, body: v.reasons[0] ?? `Recovery score ${v.score ?? '–'}.`,
      numbers: [v.score !== null ? `Score ${v.score}` : '', v.normal.hrv ? `HRV normal ${Math.round(v.normal.hrv)} ms` : ''].filter(Boolean),
      sources: ['hrv'], link: 'Training ← Recovery', route: 'today' });
  }
  // 21. Rising resting HR.
  const rhr = rhrRising(x.recovery, today, v?.normal.restingHr ?? null, t);
  if (rhr && (v?.score ?? 100) < s.recovery.restScoreBelow + 10) {
    add({ id: 'rhr-rise', group: 'now', tone: 'warn', rank: 95, title: 'Resting HR up: feeling ill?',
      body: `Resting HR has been ${t.rhrRise.bpm}+ bpm over your normal for ${t.rhrRise.mornings} mornings and the score is low. That often comes before a cold or from too much load. If you feel ill, mark it in This morning on Today.`,
      numbers: [`Last mornings ${rhr.join(', ')} bpm`, `normal ${Math.round(v!.normal.restingHr!)} bpm`], sources: ['rhr'], link: 'Recovery', route: 'today' });
  }
  // 17. Back after a break.
  const off = daysOff(x.sessions.map((q) => q.date), today);
  if (off !== null && off >= t.breakDays && !x.sessions.some((q) => q.date === today)) {
    add({ id: 'break', group: 'now', tone: 'info', rank: 80, title: `Back after ${off} days off`,
      body: `The first session back has ${s.training.reducedSessionSets} sets per exercise at your usual weights. Strength holds for about 3 weeks without training, so the weights stay; the fewer sets limit soreness.`,
      sources: ['detraining'], link: 'Training', route: 'train' });
  }
  // 8. Cardio on a low-recovery day.
  if (v && (v.verdict === 'reduce' || v.verdict === 'rest')) {
    add({ id: 'no-4x4', group: 'now', tone: 'info', rank: 60, title: v.verdict === 'rest' ? 'No hard cardio today' : 'No intervals today, easy cardio is fine',
      body: v.verdict === 'rest' ? 'Recovery says rest: a walk is fine, no intervals.' : 'HRV is down. Hard intervals add load that competes with lifting recovery; 20 to 30 easy minutes (you can talk) is fine, or rest.',
      sources: ['interference', 'hrv'], link: 'Cardio ← Recovery', route: 'cardio' });
  } else if (v) {
    if (x.cardioToday) add({ id: '4x4-today', group: 'now', tone: 'info', rank: 50, title: 'Good day for hard cardio', body: x.cardioToday, sources: ['interference'], link: 'Cardio ← Training', route: 'cardio' });
  }
  // 13. Scale jump that is likely water.
  if (x.food) {
    const wj = waterJump(x.weighIns, today, x.food.days.map((d) => ({ date: d.date, salt: d.t.salt, carbs: d.t.carbs })), t);
    if (wj) add({ id: 'water', group: 'now', tone: 'info', rank: 70, title: `Scale ${sgn(wj.jump)} kg: likely water`,
      body: `Yesterday was ${[wj.salty ? 'saltier' : '', wj.carby ? 'higher in carbs' : ''].filter(Boolean).join(' and ')} than usual. Salt and stored carbs hold water, so this jump is not fat. The trend uses all clean weigh-ins, so it will even out.`,
      numbers: [wj.salty ? `Salt ${wj.salt} g vs ${wj.saltAvg} g usual` : '', wj.carby ? `Carbs ${wj.carbs} g vs ${wj.carbAvg} g usual` : ''].filter(Boolean),
      sources: ['water'], link: 'Body ← Food', route: 'body' });
  }
  // 14. Creatine water.
  if (x.food) {
    const cs = creatineStart(x.food.creatine, today, t.creatineWaterDays);
    if (cs && (tr ?? 0) > 0) add({ id: 'creatine-water', group: 'watch', tone: 'info', rank: 40, title: 'Creatine is adding water',
      body: `You started creatine on ${fmtDay(cs, false)}. The first weeks add about 1 kg of water in the muscle, so part of the weight trend is water, not fat. Bear it in mind at the target check.`,
      numbers: tr !== null ? [`Trend ${sgn(tr, 2)} kg/week`] : [], sources: ['creatine'], link: 'Body ← Food', route: 'body' });
  }

  // ------------------------------------------------ this week: food ← body
  if (x.food && x.bw && target) {
    // 1. Protein floor.
    const need = proteinNeed(x.bw, lean, deficit, t);
    if (target.protein_floor < need.grams - 4) {
      add({ id: 'protein-floor', group: 'week', tone: 'warn', rank: 90, title: `Raise the protein floor to ${need.grams} g`,
        body: need.fromLean
          ? `On a deficit, ${t.protein.deficitPerKgLean} g per kg of lean mass protects muscle. Your floor is ${target.protein_floor} g.`
          : `${t.protein.floorPerKg} g per kg is where extra protein stops adding muscle for most people. Your floor is ${target.protein_floor} g.`,
        numbers: [`Weight ${x.bw} kg`, lean ? `lean mass ${lean} kg` : '', deficit ? 'on a deficit' : 'not on a deficit', `useful up to ${need.top} g`].filter(Boolean),
        sources: need.fromLean ? ['helms', 'morton'] : ['morton'], link: 'Food ← Body', route: 'food', apply: { kind: 'proteinFloor', grams: need.grams } });
    }
    // 2. Protein per meal.
    const pm = proteinPerMeal(x.food.entries, complete.map((d) => d.date), x.bw, t);
    if (pm && complete.length >= 3 && pm.mealsHit < t.protein.meals - 0.5) {
      const weakest = pm.meals[0];
      add({ id: 'protein-meal', group: 'week', tone: 'info', rank: 60, title: `${pm.mealsHit} meals a day reach ${pm.dose} g protein`,
        body: `Muscle building responds best to about ${t.protein.perMealPerKg} g/kg (${pm.dose} g) in each of ${t.protein.meals} meals. ${weakest ? `${label(s, weakest.meal)} is lowest at ${weakest.protein} g on average.` : ''}`,
        numbers: pm.meals.map((m) => `${label(s, m.meal)} ${m.protein} g`), sources: ['perMeal'], link: 'Food ← Body', route: 'food' });
    }
  }
  // 3. Fibre and fat.
  if (x.food) {
    const ff = fibreFat(complete.map((d) => ({ kcal: d.t.kcal, fat: d.t.fat, fibre: d.t.fibre })));
    if (ff && ff.fibrePer1000 !== null && ff.fibrePer1000 < t.fibrePer1000Kcal) {
      add({ id: 'fibre', group: 'week', tone: 'info', rank: 40, title: `Fibre ${ff.fibrePer1000} g per 1,000 kcal`,
        body: `The guideline is ${t.fibrePer1000Kcal} g per 1,000 kcal. Beans, oats, berries, vegetables and wholegrain bread close the gap without many calories.`,
        numbers: [`About ${ff.fibreG} g a day over ${ff.days} days`], sources: ['fibre'], link: 'Food', route: 'food' });
    }
    // 79. Salt over the week (WHO: under 5 g a day), from days where most of the food lists it.
    const sw = saltWeek(complete.filter((d) => d.fs).map((d) => ({ kcal: d.t.kcal, salt: d.fs!.salt, saltKnown: d.fs!.saltKnown })));
    const saltMax = t.saltMaxG ?? 5;
    if (sw && sw.avg > saltMax) {
      add({ id: 'salt', group: 'week', tone: 'info', rank: 38, title: `Salt about ${sw.avg} g a day`,
        body: `The advice is under ${saltMax} g a day, for blood pressure. Most salt comes from bread, cheese, cured meat, sauces and ready meals; your salty days also show as water on the scale the morning after.`,
        numbers: [`Average of ${sw.days} days`, `Limit ${saltMax} g`], sources: ['salt'], link: 'Food', route: 'food' });
    }
    if (ff && ff.fatPct < t.fatMinPct) {
      add({ id: 'fat', group: 'week', tone: 'warn', rank: 55, title: `Fat only ${ff.fatPct}% of calories`,
        body: `Under ${t.fatMinPct}% of calories from fat for weeks is linked to lower testosterone and fewer fat-soluble vitamins. Keep at least ${t.fatMinPct}%.`,
        numbers: [`${ff.days} complete days`], sources: ['fat'], link: 'Food', route: 'food' });
    }
  }
  // 4. Steps.
  const st = stepsShift(x.steps, today, x.bw, t);
  if (st?.shifted && st.diff !== null) {
    add({ id: 'steps-shift', group: 'week', tone: 'info', rank: 50, title: `Steps ${st.diff > 0 ? 'up' : 'down'} ${Math.abs(st.diff).toLocaleString('en-GB')} a day`,
      body: `That moves your maintenance by about ${sgn(st.kcal ?? 0, 0)} kcal a day, so the weight trend may ${st.diff > 0 ? 'drop' : 'rise'} without any change in food. The target check sees it in the trend.`,
      numbers: [`Last 14 days ${st.now.toLocaleString('en-GB')}`, `14 days before ${st.before?.toLocaleString('en-GB')}`], sources: ['steps'], link: 'Body ← Steps', route: 'cardio' });
  }
  if (st?.low) {
    add({ id: 'steps-low', group: 'week', tone: 'info', rank: 35, title: `${st.now.toLocaleString('en-GB')} steps a day`,
      body: `In adults under 60, the lowest all-cause risk is at about 8,000 to 10,000 steps a day. You are under ${t.steps.healthMin.toLocaleString('en-GB')}.`,
      sources: ['steps'], link: 'Health', route: 'cardio' });
  }
  // 5. Sleep.
  const sw = sleepWeek(x.recovery, today);
  if (sw && sw.avg < t.sleepMinH) {
    add({ id: 'sleep', group: 'week', tone: 'warn', rank: 75, title: `Sleeping ${sw.avg} h on average`,
      body: `Adults need ${t.sleepMinH} h or more.${deficit ? ' On a deficit it matters more: in a controlled study, 5.5 h instead of 8.5 h cut the share of weight lost as fat by about half, and more of it came from muscle.' : ' Short sleep slows recovery and raises appetite.'}`,
      numbers: [`Last ${sw.n} nights`], sources: deficit ? ['sleep', 'sleepDiet'] : ['sleep'], link: deficit ? 'Body ← Sleep' : 'Recovery ← Sleep', route: 'today' });
  }
  // 6. Alcohol after lifting.
  const al = alcoholAfterLifting(x.ctx.partyDates, x.sessions.map((q) => q.date), addDays(today, -14), today);
  if (al.length) {
    add({ id: 'alcohol-lift', group: 'week', tone: 'warn', rank: 65, title: `Drinking on ${al.length === 1 ? 'a lifting day' : `${al.length} lifting days`}`,
      body: 'Alcohol after training cut muscle building by 24 to 37% even with protein. Put party days on rest days that are not the day after a session, and have protein before drinking.',
      numbers: al.map((d) => fmtDay(d, false)), sources: ['alcohol'], link: 'Training ← Alcohol', route: 'body' });
  }

  // ------------------------------------------------ this week: training
  const resting = new Set(x.resting ?? []);
  const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0]);
  const pm = programMuscles(x.slots, x.exercises);
  if (pm.size) {
    const loads = muscleLoad(fullWeeks(today, 4, x.ctx.trips, s.game.streak.pauseDays), x.sessions, x.sets, x.exercises, pm);
    // 7 and 15. Sets per muscle and how often, in one tip: the three that would gain most (idea 162).
    const high = loads.filter((l) => l.setsPerWeek > t.setsPerMuscle.max);
    const low = loads.filter((l) => l.setsPerWeek < t.setsPerMuscle.min && !resting.has(l.muscle)).sort((a, b) => a.setsPerWeek - b.setsPerWeek);
    if (low.length) add({ id: 'sets-low', group: 'week', tone: 'info', rank: 45, title: `More sets would help ${list(low.slice(0, 3).map((l) => muscleName(l.muscle).toLowerCase()))}`,
      body: `These get the fewest hard sets a week. Growth keeps rising up to about ${t.setsPerMuscle.min} to ${t.setsPerMuscle.max} a week per muscle, and it helps to spread them over at least ${t.minTimesPerWeek} days. The draft moves sets here from muscles that get plenty, so your sessions stay the same length.${resting.size ? ' Muscles you are resting are left out.' : ''}`,
      numbers: low.slice(0, 3).map((l) => `${muscleName(l.muscle)} ${l.setsPerWeek} sets, ${l.timesPerWeek}× a week`)
        .concat(low.length > 3 ? [`Also under ${t.setsPerMuscle.min}: ${low.slice(3).map((l) => `${muscleName(l.muscle).toLowerCase()} ${l.setsPerWeek}`).join(', ')}`] : [], 'Last 4 full weeks, trip weeks left out'),
      sources: ['volume', 'frequency'], link: 'Training', route: 'programlab', cta: 'See a ready draft' });
    if (high.length) add({ id: 'sets-high', group: 'week', tone: 'info', rank: 30, title: `${high.length} muscle${high.length > 1 ? 's' : ''} over ${t.setsPerMuscle.max} sets a week`,
      body: 'Past about 20 hard sets a week the extra growth is small and recovery costs more. Fine if recovery holds; first place to cut if it does not.',
      numbers: high.map((l) => `${muscleName(l.muscle)} ${l.setsPerWeek}`), sources: ['volume'], link: 'Training ← Recovery', route: 'program' });
  }
  // 16. Deload signal: a stalled lift plus a low 7-day HRV.
  const hrv = hrvTrend(x.recovery, today, x.ctx, t);
  const stalled = x.exercises.filter((e) => e.active).filter((e) => {
    const ss = x.perExercise.get(e.id) ?? [];
    if (!ss.some((q) => q.date >= addDays(today, -14))) return false;
    return stallStatus(e, ss, s.training.maxRepsForProjection, { windowDays: s.training.e1rmWindowDays, since: s.body.startDate, bw: x.bw,
      stallAfter: s.training.stall.sessionsWithoutProgress, deloadPct: s.training.stall.deloadDropPct / 100 }).stalled;
  }).map((e) => e.name);
  // 49. A lift stuck for 3+ sessions with no fatigue signal: offer a swap to the same movement (yours first, then the library).
  if (!hrv?.low) {
    const inProgram = new Set(x.slots.filter((z) => !z.backup_for).map((z) => z.exercise_id));
    const lib = libraryFor(x.exercises);
    for (const e of x.exercises.filter((e) => e.active && inProgram.has(e.id))) {
      const ss = x.perExercise.get(e.id) ?? [];
      if (!ss.some((q) => q.date >= addDays(today, -14))) continue;
      const st = stallStatus(e, ss, s.training.maxRepsForProjection, { windowDays: s.training.e1rmWindowDays, since: s.body.startDate, bw: x.bw,
        stallAfter: s.training.stall.sessionsWithoutProgress, deloadPct: s.training.stall.deloadDropPct / 100 });
      if (!st.stalled || (e.muscle && resting.has(e.muscle))) continue;
      const o = swapOptions(e, x.exercises.filter((z) => !inProgram.has(z.id)), lib);
      const mine = o.sameMine[0], l = o.sameLib[0];
      const to = mine ? { to: mine.id, lib: false, label: mine.name } : l ? { to: l.key, lib: true, label: l.name } : null;
      if (!to) continue;
      add({ id: 'swap-' + e.id, group: 'week', tone: 'info', rank: 40, title: `${e.name}: no progress in ${st.count} sessions`,
        body: `Holding the weight and adding reps hasn't moved it. A different variation of the same movement gives a fresh stimulus; ${to.label} trains the same muscles. You can swap back any time.`,
        numbers: [`${st.count} sessions without a new best`], sources: ['volume'], link: 'Training', route: 'program',
        apply: { kind: 'swap', from: e.id, ...to } });
    }
  }
  // 71. Joints achy on the same lift in 3 of its last 4 sessions: offer a swap to the same movement (RP Hypertrophy's joint check).
  {
    const inProgram = new Set(x.slots.filter((z) => !z.backup_for).map((z) => z.exercise_id));
    const lib = libraryFor(x.exercises);
    for (const a of achyLifts(x.sessions.filter((q) => q.date >= addDays(today, -56)))) {
      const e = x.exercises.find((z) => z.id === a.exerciseId);
      if (!e || !e.active || !inProgram.has(e.id)) continue;
      const o = swapOptions(e, x.exercises.filter((z) => !inProgram.has(z.id)), lib);
      const mine = o.sameMine[0], l = o.sameLib[0];
      const to = mine ? { to: mine.id, lib: false, label: mine.name } : l ? { to: l.key, lib: true, label: l.name } : null;
      add({ id: 'achy-' + e.id, group: 'now', tone: 'warn', rank: 66, title: `${e.name}: joints achy ${a.achy} of the last ${a.of} times`,
        body: `An exercise that keeps aching is worth changing before it becomes an injury. ${to ? `${to.label} trains the same muscles with a different angle or path.` : 'Try a different grip, angle or machine for the same muscle.'} You can swap back any time.`,
        numbers: [`Achy ${a.achy} of ${a.of} sessions`], sources: ['volume'], link: 'Training', route: 'program',
        ...(to ? { apply: { kind: 'swap' as const, from: e.id, ...to } } : {}) });
    }
  }
  if (hrv?.low && stalled.length) {
    add({ id: 'deload', group: 'week', tone: 'bad', rank: 85, title: 'Time for a deload week',
      body: `A stalled lift together with a falling HRV trend points to fatigue, not too little effort. Train one week at the same weights with half the sets, then go back to the plan.`,
      numbers: [`7-day HRV ${hrv.week} ms vs normal ${hrv.normal} (${hrv.z} SD)`, `Stalled: ${stalled.join(', ')}`], sources: ['hrv'], link: 'Training ← Recovery', route: 'train', apply: { kind: 'deload' } });
  } else if (hrv?.low) {
    add({ id: 'hrv-low', group: 'watch', tone: 'warn', rank: 50, title: 'HRV trend below normal',
      body: 'Your 7-day HRV is lower than usual. Nothing has stalled yet; protect sleep and keep the plan.',
      numbers: [`7-day ${hrv.week} ms vs normal ${hrv.normal} (${hrv.z} SD)`], sources: ['hrv', 'hrvRange'], link: 'Recovery', route: 'today' });
  }
  // The weekly scorecard's own actions. A lift gets one tip: its action from Sunday goes once a tip above covers it,
  // or once the lift moves again.
  const covered = new Set(out.map((o) => /^(?:swap|achy)-(.+)$/.exec(o.id)?.[1]).filter(Boolean).map((id) => x.exercises.find((e) => e.id === id)?.name));
  const liftOf = (a: string) => x.exercises.find((e) => a.startsWith(`${e.name}: stalled`) || a.startsWith(`${e.name}: deload`))?.name ?? null;
  x.weekActions.filter((a) => { const l = liftOf(a); return !l || (!covered.has(l) && (a.startsWith(`${l}: deload`) || stalled.includes(l))); }).forEach((a, i) => add({ id: 'action-' + a.split(':')[0].slice(0, 40), group: 'week', tone: 'info', rank: 20 - i, title: a.split(':')[0], body: a.includes(':') ? a.slice(a.indexOf(':') + 1).trim() : 'From the weekly scorecard.', link: 'Scorecard', route: 'stats' }));

  // ------------------------------------------------ watch: health and body
  // 19. WHO cardio minutes (last 7 days).
  const cm = cardioMinutes(x.cardio, addDays(today, -6), today, s.cardio.fourByFour, s.cardio.sprint);
  // 17 Dec: the Watch's exercise minutes count too (Apple counts brisk walking and harder, i.e. moderate or more).
  const wm = x.r3?.watchMin ?? null;
  const active = wm ? Math.max(cm.equivalent, wm.minutes) : cm.equivalent;
  add({ id: 'cardio-minutes', group: 'watch', tone: active >= t.cardioMinutesPerWeek ? 'good' : 'info', rank: 30,
    title: `${active} of ${t.cardioMinutesPerWeek} active minutes this week`,
    body: wm ? `WHO advises 150 to 300 minutes of moderate activity a week, or half that vigorous. Your Watch's exercise minutes (brisk walking and harder, lifting included) count, as well as the cardio you log (vigorous counts double).`
      : `WHO advises 150 to 300 minutes of moderate cardio a week, or half that vigorous (vigorous counts double here). Logged cardio only: walking without a logged workout is not counted.`,
    numbers: [...(wm ? [`Watch ${wm.minutes} min over ${wm.days} days`] : []), `Logged: moderate ${cm.moderate} min`, `vigorous ${cm.vigorous} min`], sources: ['who'], link: 'Cardio', route: 'cardio' });
  // 20. VO2max category.
  const vo = x.vo2.length ? x.vo2[x.vo2.length - 1] : null;
  if (vo && s.profile.birthYear) {
    const age = Number(today.slice(0, 4)) - s.profile.birthYear;
    const c = vo2Category(vo.value, age, s.profile.sex);
    add({ id: 'vo2', group: 'watch', tone: c.metsFromMedian >= 0 ? 'good' : 'info', rank: 28, title: `VO2max ${vo.value}: ${c.band} for your age`,
      body: `Median for your age is ${c.median}. Each 1 MET (3.5 ml/kg/min) of extra fitness goes with about 13% lower all-cause risk.${c.next ? ` Next band from ${c.next}.` : ''} The weekly hard session is the main lever.`,
      numbers: [`${sgn(c.metsFromMedian)} MET vs median`, `measured ${fmtDay(vo.date, false)}`], sources: ['vo2', 'fitness'], link: 'Cardio ← Health', route: 'cardio' });
  } else if (vo) {
    add({ id: 'vo2-age', group: 'watch', tone: 'info', rank: 5, title: 'Add your birth year for VO2max norms', body: 'Settings › Your numbers › About you.', sources: ['vo2'], link: 'Cardio', route: 'settings' });
  }
  // 9 and 12. Body markers and recomp status.
  const h = s.body.checkin.heightCm;
  const lastWaist = [...x.checkins].reverse().find((c) => c.waist !== null) ?? null;
  if (h && lastWaist) {
    const r = waistToHeight(lastWaist.waist!, h);
    add({ id: 'whtr', group: 'watch', tone: r < t.whtrMax ? 'good' : 'warn', rank: 20, title: `Waist ÷ height ${r.toFixed(2)}`,
      body: r < t.whtrMax ? `Under ${t.whtrMax}: the healthy range for heart and metabolic risk.` : `Over ${t.whtrMax} is linked to higher heart and metabolic risk at any weight. The waist rule watches it.`,
      numbers: [`Waist ${lastWaist.waist} cm, ${fmtDay(lastWaist.date, false)}`], sources: ['whtr'], link: 'Body', route: 'body' });
  }
  if (h && lean) add({ id: 'ffmi', group: 'watch', tone: 'info', rank: 15, title: `FFMI ${ffmi(lean, h)}`,
    body: 'Lean mass for your height. In the study, drug-free lifters averaged about 22 and topped out near 25. Navy body fat is rough, so watch the trend, not one value.',
    numbers: [`Lean mass ${lean} kg`], sources: ['ffmi'], link: 'Body ← Training', route: 'body' });
  const tapes = x.checkins.filter((c) => c.waist !== null || c.bf !== null);
  if (tapes.length >= 2) {
    const rs = recompStatus(tapes[tapes.length - 2], tapes[tapes.length - 1], tr);
    const tone: Tone = rs.status === 'recomp' || rs.status === 'lean_gain' || rs.status === 'cutting' ? 'good' : rs.status === 'unclear' ? 'info' : 'warn';
    add({ id: 'recomp', group: 'watch', tone, rank: tone === 'warn' ? 70 : 45, title: 'Recomp status', body: rs.text,
      numbers: [rs.dW !== null ? `Weight ${sgn(rs.dW)} kg` : '', rs.dWaist !== null ? `waist ${sgn(rs.dWaist)} cm` : '', rs.dLean !== null ? `lean ${sgn(rs.dLean)} kg` : '', tr !== null ? `trend ${sgn(tr, 2)} kg/wk` : ''].filter(Boolean),
      sources: ['own'], link: 'Body ← Food ← Training', route: 'body' });
  }

  // ------------------------------------------------ your patterns (from your own data)
  const from = addDays(today, -180);
  const sc = scores(x.recovery, x.ctx, s.recovery, from, today);
  const dates = new Map(x.sessions.map((q) => [q.id, q.date]));
  const fv = formVsScore(x.perExercise, x.exercises, dates, sc, s.training.maxRepsForProjection, x.bw, t.patternScore.high, t.patternScore.low);
  add({ id: 'form-score', group: 'patterns', tone: 'info', rank: 50, title: fv.diffPct === null ? 'Recovery vs strength: not enough data yet' : `${sgn(fv.diffPct)}% strength on good mornings`,
    body: fv.diffPct === null
      ? `Needs at least 4 sessions on mornings scoring ${t.patternScore.high}+ and 4 under ${t.patternScore.low} (now ${fv.n[0]} and ${fv.n[1]}).`
      : `Your sessions on mornings scoring ${t.patternScore.high}+ were ${sgn(fv.diffPct)}% vs mornings under ${t.patternScore.low}, comparing each lift with its own level that month. ${Math.abs(fv.diffPct) < 2 ? 'So the score barely changes how you lift: train as planned on middling days.' : 'So the score is a real signal for you.'}`,
    numbers: [`${fv.n[0]} good vs ${fv.n[1]} low mornings`], sources: ['own'], link: 'Training ← Recovery', route: 'stats' });
  const pats = recoveryPatterns(x.recovery, sc, x.steps, x.ctx);
  const known = pats.filter((p) => p.points !== null);
  add({ id: 'patterns', group: 'patterns', tone: 'info', rank: 40, title: known.length ? `${known[0].label}: ${sgn(known[0].points!, 0)} score points` : 'What moves your recovery: not enough data yet',
    body: known.length ? 'What moved your morning score most, from your last 6 months. Each line is that change on its own (alcohol mornings left out of sleep and steps).' : 'Needs 14+ mornings with sleep or steps, and 3+ alcohol mornings.',
    numbers: pats.map((p) => `${p.label}: ${p.points === null ? 'not enough data' : `${sgn(p.points, 0)} points`} (${p.n} mornings${p.r !== null ? `, r ${p.r}` : ''})`),
    sources: ['own'], link: 'Recovery ← Sleep, Alcohol, Steps', route: 'today' });

  // ------------------------------------------------ round 3: formulas linked to each other
  const r3 = x.r3;
  if (r3) {
    const w = s.recovery.weights;
    if (r3.weights && (Math.abs(r3.weights.weights.hrv - w.hrv) >= 0.1 || Math.abs(r3.weights.weights.restingHr - w.restingHr) >= 0.1 || Math.abs(r3.weights.weights.sleep - w.sleep) >= 0.1)) {
      const nw = r3.weights.weights;
      add({ id: 'score-weights', group: 'patterns', tone: 'info', rank: 60, title: 'Weigh the recovery score by how you lift',
        body: `From ${r3.weights.n} sessions, this mix of HRV, resting HR and sleep tracks your strength that day best. Your score would then mean "how you will lift".`,
        numbers: [`Now: HRV ${w.hrv}, resting HR ${w.restingHr}, sleep ${w.sleep}`, `Yours: HRV ${nw.hrv}, resting HR ${nw.restingHr}, sleep ${nw.sleep}`, `${r3.weights.perSd}% strength per SD in total`],
        sources: ['own'], link: 'Recovery ← Training', route: 'today', apply: { kind: 'scoreWeights', weights: nw } });
    }
    if (r3.feel) {
      const f = r3.feel;
      add({ id: 'feel-vs-score', group: 'patterns', tone: 'info', rank: 20,
        title: f.winner === 'feel' ? 'How you feel predicts your lifts better than the score' : f.winner === 'score' ? 'The score predicts your lifts better than how you feel' : 'How you feel and the score predict your lifts about the same',
        body: f.winner === 'feel' ? 'On the mornings you answered, your own feeling matched how strong you were better than the recovery score did. Trust it on days the two disagree.'
          : f.winner === 'score' ? 'On the mornings you answered, the recovery score matched how strong you were better than your feeling did. On days you feel off but the score is fine, a normal session usually goes well.'
          : 'Neither is clearly better for you yet. Keep answering on off days; it settles with more sessions.',
        numbers: [`Feeling r = ${f.feel}`, `Score r = ${f.score}`, `${f.n} sessions`], sources: ['own'], link: 'Recovery ← Training', route: 'today' });
    }
    if (r3.debt !== null && r3.debt >= 3) add({ id: 'sleep-debt', group: 'now', tone: 'warn', rank: 72, title: `Sleep debt ${r3.debt} h`,
      body: 'Hours under your sleep goal over the last 7 nights. Losses add up over days, and one long night does not clear them: go to bed a little earlier for a few nights (the Sleep card shows tonight\'s time).',
      numbers: [`Goal ${s.recovery.sleepTargetH} h a night`], sources: ['sleepDebt'], link: 'Recovery ← Sleep', route: 'today' });
    if (r3.cut?.fire) add({ id: 'cut-fast', group: 'week', tone: 'warn', rank: 88, title: 'Cutting too fast for your strength',
      body: `Losing ${r3.cut.pct}% of body weight a week while ${r3.cut.down} of ${r3.cut.of} lifts got weaker over 2 weeks. Slow down a little to keep muscle: about +150 kcal a day.`,
      numbers: [`Trend ${r3.cut.pct}%/week (keep under 0.75%)`, `${r3.cut.down} lifts down 2%+`], sources: ['helms'], link: 'Food ← Body ← Training', route: 'food', apply: { kind: 'kcalUp', kcal: 150 } });
    if (r3.burn.total > 0) add({ id: 'burn', group: 'week', tone: 'info', rank: 22, title: `Training burned about ${r3.burn.total.toLocaleString('en-GB')} kcal last week`,
      body: `On top of resting, over ${r3.burn.days} days: lifting at about 5 METs for the session length, cardio from your heart rate where it was logged. Your maintenance already includes your usual training; a bigger week explains a faster drop on the scale.`,
      numbers: [`About ${Math.round(r3.burn.total / 7)} kcal a day`, ...(r3.watchWeek ? [`Watch: ${r3.watchWeek.active.toLocaleString('en-GB')} kcal a day of active energy (all movement, not just training)`] : [])], sources: ['mets', 'keytel'], link: 'Food ← Training', route: 'food' });
    if (r3.range) add({ id: 'maint-range', group: 'watch', tone: 'info', rank: 26, title: `Maintenance ${r3.range.low.toLocaleString('en-GB')} to ${r3.range.high.toLocaleString('en-GB')} kcal`,
      body: 'From your last 14 days of full logging and the weight trend. The range is the trend\'s 95% range: more weigh-ins and full days make it narrower.',
      numbers: [`Middle ${r3.range.mid.toLocaleString('en-GB')} kcal`, ...(r3.watch14 ? [`Watch says ${r3.watch14.total.toLocaleString('en-GB')} kcal a day (${r3.watch14.days} days); Watch energy often runs high, so your food and scale decide`] : [])], sources: ['own'], link: 'Food ← Body', route: 'stats' });
    if (r3.unclear) add({ id: 'maint-range', group: 'watch', tone: 'info', rank: 26, title: 'Maintenance: not clear yet',
      body: r3.unclear.why === 'creatine' ? 'You started creatine less than 4 weeks ago, and its water is in your weight trend. The app keeps your last good maintenance until that settles.'
        : 'Your weight went up and down too much in the last 14 days to work it out. More weigh-ins and full food days make it clear; until then the last good number stays.',
      numbers: [...(target?.maintenance ? [`In use ${target.maintenance.toLocaleString('en-GB')} kcal`] : []), `${r3.unclear.days} full food days`,
        ...(r3.watch14 ? [`Watch says ${r3.watch14.total.toLocaleString('en-GB')} kcal a day (${r3.watch14.days} days)`] : [])], sources: ['own'], link: 'Food ← Body', route: 'stats' });
    if (r3.calib) {
      const pct = Math.round((r3.calib.factor - 1) * 100);
      add({ id: 'watch-calib', group: 'watch', tone: 'info', rank: 25,
        title: Math.abs(pct) < 5 ? 'Your Watch\'s calories match your maintenance' : `Your Watch reads ${Math.abs(pct)}% ${pct < 0 ? 'high' : 'low'} on calories`,
        body: 'Compared with the maintenance your food and weight show over the same days. Watches get energy wrong more than anything else they measure, but the error is fairly steady for one person, so the app scales the Watch by your own factor to tell a big day from a small one.',
        numbers: [`Watch ${r3.calib.watch.toLocaleString('en-GB')} kcal a day vs maintenance ${r3.range!.mid.toLocaleString('en-GB')} (${r3.calib.days} days)`, `Factor ×${r3.calib.factor}`,
          ...(r3.burnYesterday ? [`Yesterday about ${r3.burnYesterday.kcal.toLocaleString('en-GB')} kcal${r3.burnYesterday.usual ? ` (usual ${r3.burnYesterday.usual.toLocaleString('en-GB')})` : ''}`] : [])],
        sources: ['wearableEnergy', 'own'], link: 'Food ← Watch', route: 'food' });
    }
    if (r3.daylight !== null && r3.daylight < 60) add({ id: 'daylight', group: 'watch', tone: 'info', rank: 18, title: `${r3.daylight} min of daylight a day this week`,
      body: 'In 400,000 adults, more time in outdoor light went with better sleep, an earlier body clock and better mood. A walk outside in the morning is the easiest way to get more.',
      numbers: ['Time in Daylight from your Watch, average of the last 7 days'], sources: ['daylight'], link: 'Sleep ← Daylight', route: 'today' });
    if (r3.srpe) {
      const hi = r3.srpe.monotony !== null && r3.srpe.monotony > 2;
      add({ id: 'srpe', group: 'week', tone: hi ? 'warn' : 'info', rank: hi ? 60 : 12, title: `Training load ${r3.srpe.load.toLocaleString('en-GB')} this week`,
        body: hi ? 'Your days are all about equally hard (monotony over 2). In Foster\'s studies that, with a high load, came before most illnesses: make one day clearly easy.'
          : 'Session effort × minutes, added up over the last 7 days (Foster\'s session RPE). Monotony is how alike the days are; under 2 is fine.',
        numbers: [`Monotony ${r3.srpe.monotony ?? '–'}`, `Strain ${r3.srpe.strain?.toLocaleString('en-GB') ?? '–'}`], sources: ['foster'], link: 'Training', route: 'train' });
    }
    if (r3.kpk && Math.abs(r3.kpk.value - s.nutrition.targetCheck.kcalPerKg) >= 500) add({ id: 'kcal-per-kg', group: 'watch', tone: 'info', rank: 24, title: `A kg of your change holds about ${r3.kpk.value.toLocaleString('en-GB')} kcal`,
      body: `Between your last two tape check-ins fat changed ${sgn(r3.kpk.dFat)} kg and lean mass ${sgn(r3.kpk.dLean)} kg. Fat holds much more energy than muscle, so maintenance and the goal date are off when part of the change is muscle. Navy body fat is rough, so this is half yours, half the usual 7,700.`,
      numbers: [`Now ${s.nutrition.targetCheck.kcalPerKg.toLocaleString('en-GB')} kcal/kg`, `From the tape alone ${r3.kpk.raw.toLocaleString('en-GB')}`], sources: ['energyDensity'], link: 'Food ← Body', route: 'stats', apply: { kind: 'kcalPerKg', value: r3.kpk.value } });
    const fp = (r3.foodPat ?? []).filter((p) => p.points !== null && Math.abs(p.points) >= 2);
    if (r3.foodPat) add({ id: 'food-patterns', group: 'patterns', tone: 'info', rank: 35, title: fp.length ? `${fp[0].label}: ${sgn(fp[0].points!, 0)} score points` : 'Food vs recovery: nothing clear yet',
      body: 'What yesterday\'s food did to your morning score, from complete days of the last 2 months.',
      numbers: r3.foodPat.map((p) => `${p.label}: ${p.points === null ? 'not enough data' : `${sgn(p.points, 0)} points`} (${p.n} mornings)`), sources: ['own'], link: 'Recovery ← Food', route: 'today' });
    for (const a of r3.setsAdvice.filter((z) => z.change < 0 || !resting.has(z.muscle))) add({ id: `sets-${a.muscle}`, group: 'week', tone: 'info', rank: 42, title: `${muscleName(a.muscle)}: ${a.change > 0 ? 'one set more' : 'one set fewer'} a week`,
      body: `${muscleName(a.muscle)} is ${a.why} over the last 4 weeks. ${a.change > 0 ? 'More weekly sets give more growth when you recover from them.' : 'Fewer sets let it recover so it can progress again.'}`,
      numbers: [`${a.exercise}: ${a.from} to ${a.to} sets`], sources: ['volume', 'own'], link: 'Training ← Recovery', route: 'program',
      apply: { kind: 'sets', slotId: a.slotId, sets: a.to, label: `${a.exercise}: ${a.to} sets` } });
  }

  // Muscle balance (0.53.2): how developed each muscle is now against the others, from strength standards and tape
  // proportions; at month end a program change for muscles behind, and a set less for one ahead on both.
  const siteName = (k: string) => (s.body.checkin.sites.find((z) => z.key === k)?.label ?? k).toLowerCase();
  const pctTxt = (p: number) => `${p}th percentile`;
  if (x.balance?.now) {
    const b = x.balance.now;
    add({ id: 'balance-score', group: 'patterns', tone: b.score >= 60 ? 'good' : 'warn', rank: 32, title: `Muscle balance ${b.score}/100: ${balanceWord(b.score)}`,
      body: `How evenly developed your muscles are right now. Strength: each lift is placed among men of your bodyweight (Strength Level standards) and each muscle is the average of its lifts; your typical muscle is at the ${pctTxt(b.medianPct)}. ${b.size ? 'Size: each tape site against classic proportions to the others (arm 36% of chest, thigh 53%, calf 34%).' : 'Tape check-ins add a size part.'} The score falls when some muscles sit well above or below the rest.`,
      numbers: [
        ...b.muscles.map((m) => `${muscleName(m.muscle)}: ${levelWord(m.z).toLowerCase()}, ${pctTxt(m.pct)}`),
        ...(b.size ?? []).map((z) => `Tape ${siteName(z.site)} ${z.cm} cm (in proportion ${z.ideal}, ${z.dev > 0 ? '+' : ''}${z.dev}%)`),
      ], sources: ['strengthLevel', 'mccallum', 'own'], link: 'Training ← Body', route: 'report' });
  }
  const rv = x.balance?.review;
  if (rv) {
    const b = rv.balance;
    const monthName = new Date(`${rv.month}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
    const byResponse = new Set((x.r3?.setsAdvice ?? []).filter((a) => a.change > 0).map((a) => a.muscle));
    const dv = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(0)}%`;
    for (const c of rv.changes) {
      if (c.kind !== 'less' && resting.has(c.muscle)) continue;
      const name = muscleName(c.muscle);
      const base = { id: `balance-${rv.month}-${c.muscle}`, group: 'week' as const, tone: 'info' as const, rank: 55, link: `${monthName} review: Training ← Body`, route: 'program' as const };
      if (c.kind === 'less') {
        const m = b.ahead.find((l) => l.muscle === c.muscle)!;
        add({ ...base, rank: 50, title: `${name} is ahead: one set less of ${c.exercise}`,
          body: `${name} is stronger (${pctTxt(m.pct)} against ${pctTxt(b.medianPct)} for your typical muscle) and bigger on the tape (${dv(m.sizeDev)} against proportion) than the rest. It gets ${c.setsPerWeek} hard sets a week; one less still leaves about ${Math.round((c.setsPerWeek - c.perWeek) * 10) / 10}, enough to keep it, and frees time and recovery for the muscles behind.`,
          numbers: [`${name} ${pctTxt(m.pct)} vs typical ${b.medianPct}th`, `Tape ${dv(m.sizeDev)} vs proportion`, `${c.exercise}: ${c.from} to ${c.to} sets`],
          sources: ['volumeDose', 'volume'], apply: { kind: 'sets', slotId: c.slotId, sets: c.to, label: `${c.exercise}: ${c.to} sets` } });
        continue;
      }
      const m = b.lagging.find((l) => l.muscle === c.muscle)!;
      const strengthText = `is at the ${pctTxt(m.pct)} for strength, against the ${pctTxt(b.medianPct)} for your typical muscle`;
      const sizeText = m.sizeDev !== null ? `its tape is ${dv(m.sizeDev)} against proportion to your other sites` : '';
      const why = m.why === 'size' ? `${name} is small for your frame: ${sizeText}, although it ${strengthText}.`
        : m.why === 'both' ? `${name} is behind on both: it ${strengthText}, and ${sizeText}.`
        : `${name} ${strengthText}.${sizeText ? ` On the tape, ${sizeText}.` : ''}`;
      const numbers = [`${name} ${pctTxt(m.pct)} vs typical ${b.medianPct}th`, ...(m.sizeDev !== null ? [`Tape ${dv(m.sizeDev)} vs proportion`] : []),
        `${c.setsPerWeek} hard sets a week`, ...m.lifts.slice(0, 3).map((l) => `${l.name} ${l.oneRm} kg 1RM: ${pctTxt(l.pct)} (${l.standard})`)];
      const lagWord = m.why === 'size' ? 'is behind on size' : 'is behind';
      if (c.kind === 'move') {
        const d = c.donor;
        const dm = b.muscles.find((z) => z.muscle === d.muscle);
        const where = c.sameDay ? `both on ${c.day} day, so that session stays the same length` : `${d.exercise} is on ${d.day} day, so the week keeps the same number of sets`;
        add({ ...base, numbers: [...numbers, `${muscleName(d.muscle)} ${dm ? pctTxt(dm.pct) : ''}, ${d.setsPerWeek} sets a week`.replace(' ,', ','), `${d.exercise}: ${d.from} to ${d.to} sets`, `${c.exercise}: ${c.from} to ${c.to} sets`],
          title: `${name} ${lagWord}: move a set from ${d.exercise} to ${c.exercise}`,
          body: `${why} It gets ${c.setsPerWeek} hard sets a week, and weekly sets are the best-supported lever for a muscle that falls behind. To keep your sessions the same length, the set comes from ${muscleName(d.muscle).toLowerCase()}${dm ? ` (${pctTxt(dm.pct)})` : ''}, which is ahead of the rest and keeps about ${d.keep} sets a week. Muscle and strength hold on much less volume than it takes to build them (${where}). Check again at the end of next month.`,
          sources: ['volumeDose', 'maintain', 'volume'], apply: { kind: 'moveSet', fromSlotId: d.slotId, fromSets: d.to, toSlotId: c.slotId, toSets: c.to, label: `Move the set` } });
      } else if (c.kind === 'sets') {
        if (byResponse.has(c.muscle)) continue; // the sets-by-response tip already adds one
        add({ ...base, numbers, title: `${name} ${lagWord}: one more set of ${c.exercise}`,
          body: `${why} It gets ${c.setsPerWeek} hard sets a week, and weekly sets are the best-supported lever for a muscle that falls behind. One more set on ${c.exercise} adds about ${c.perWeek} set${c.perWeek === 1 ? '' : 's'} a week. Check again at the end of next month.`,
          sources: ['volumeDose', 'volume'], apply: { kind: 'sets', slotId: c.slotId, sets: c.to, label: `${c.exercise}: ${c.to} sets` } });
      } else if (c.kind === 'first') {
        add({ ...base, numbers, title: `${name} ${lagWord}: start ${c.day} with ${c.exercise}`,
          body: `${why} ${c.noSpare ? `It gets ${c.setsPerWeek} hard sets a week, but no muscle ahead of the rest can spare one and another set would make the session longer.` : `It already gets ${c.setsPerWeek} hard sets a week, so more sets would add little.`} Exercises done first in a session gained more strength than the same ones done later, so put it first.`,
          sources: ['order'], apply: { kind: 'first', slotId: c.slotId, label: `Move ${c.exercise} first` } });
      } else if (c.kind === 'swap') {
        add({ ...base, numbers, title: `${name} ${lagWord}: try ${c.toName}`,
          body: `${why} ${c.noSpare ? 'No muscle ahead of the rest can spare a set and it already goes first, so a different exercise is the change that costs no time.' : 'It has plenty of sets and already goes first, so the exercise itself may have stopped working for you.'} ${c.toName} trains it through the same movement with a different machine or angle. You can swap back any time.`,
          sources: ['volume'], apply: { kind: 'swap', from: c.from, to: c.to, lib: c.lib, label: c.toName } });
      } else {
        add({ ...base, numbers, title: `${name} ${lagWord} your other muscles`, body: `${why} ${c.why}`, sources: ['volume'] });
      }
    }
  }

  const order: Record<TipGroup, number> = { now: 0, week: 1, watch: 2, patterns: 3 };
  return out.sort((a, b) => order[a.group] - order[b.group] || b.rank - a.rank);
}

function latestTarget(targets: Target[], date: string): Target | null {
  let best: Target | null = null;
  for (const t of targets) if (t.start_date <= date && (!best || t.start_date > best.start_date)) best = t;
  return best;
}
const label = (s: Settings, meal: string) => s.nutrition.meals.find((m) => m.key === meal)?.label ?? meal;

/** Tips not hidden by "Not now" (snoozed: id -> hidden until, yyyy-mm-dd). */
export function visible(tips: Tip[], snoozed: Record<string, string>, today: string): Tip[] {
  return tips.filter((t) => !(snoozed[t.id] && snoozed[t.id] > today));
}
export { SOURCES };

const TONE: Record<Tone, number> = { bad: 3, warn: 2, info: 1, good: 0 };
const GROUP: Record<TipGroup, number> = { now: 3, week: 2, watch: 1, patterns: 0 };
/** The few to read first (idea 107): the most serious, then today's before the week's. "All good" cards only show under All tips. */
export function topTips(tips: Tip[], n = 3): Tip[] {
  return tips.filter((x) => x.tone !== 'good')
    .sort((a, b) => TONE[b.tone] - TONE[a.tone] || GROUP[b.group] - GROUP[a.group] || Number(!!b.apply) - Number(!!a.apply) || b.rank - a.rank).slice(0, n);
}
