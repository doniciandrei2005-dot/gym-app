// Cardio rules: 4x4 watts, the clash flag, when to suggest a 4x4, the sprint finisher and VO2max trend.
import type { Settings } from '../config/defaults';
import { addDays } from '../lib/dates';
import { weekStart } from './stats';

export interface IntervalLite { n: number; watts: number | null; peak_hr: number | null; arm_help: boolean }
export interface CardioLite { date: string; kind: string; hard_watts: number | null; intervals: IntervalLite[] }
type FourByFour = Settings['cardio']['fourByFour'];
type Sprint = Settings['cardio']['sprint'];

/** Clean = every planned interval done and no arm help on any of them. */
export function isClean(c: CardioLite, fb: FourByFour): boolean {
  return c.intervals.length >= fb.intervals && c.intervals.every((i) => !i.arm_help);
}

const byDate = <T extends { date: string }>(xs: T[]) => [...xs].sort((a, b) => a.date.localeCompare(b.date));

export function last4x4<T extends CardioLite>(cardio: T[], before?: string): T | null {
  return byDate(cardio).filter((c) => c.kind === '4x4' && c.hard_watts !== null && (!before || c.date < before)).pop() ?? null;
}

/** Hard-interval watts for the next 4x4: +step after a clean one, otherwise the same. */
export function nextWatts(cardio: CardioLite[], fb: FourByFour): { watts: number | null; reason: string } {
  const last = last4x4(cardio);
  if (!last) return { watts: fb.startWatts, reason: fb.startWatts ? 'Your start watts' : 'Set your start watts' };
  const w = last.hard_watts!;
  if (isClean(last, fb)) return { watts: w + fb.wattsStep, reason: `Last 4x4 at ${w} W was clean: +${fb.wattsStep} W` };
  const help = last.intervals.filter((i) => i.arm_help).map((i) => i.n);
  const why = last.intervals.length < fb.intervals
    ? `only ${last.intervals.length} of ${fb.intervals} intervals done`
    : `arm help on interval${help.length > 1 ? 's' : ''} ${help.join(' and ')}`;
  return { watts: w, reason: `Last 4x4 at ${w} W: ${why}. Same watts until it is clean` };
}

/** Peak HR of the last interval against the target band. */
export function hrCheck(c: CardioLite, fb: FourByFour): 'low' | 'in' | 'high' | null {
  const last = [...c.intervals].reverse().find((i) => i.peak_hr !== null);
  if (!last || !fb.hrBand) return null;
  return last.peak_hr! < fb.hrBand.min ? 'low' : last.peak_hr! > fb.hrBand.max ? 'high' : 'in';
}

/** A 4x4 on legs day or the day before legs. */
export function clash(c: { date: string; kind: string }, sessions: { date: string; day_type: string }[], fb: FourByFour): string | null {
  if (c.kind !== '4x4') return null;
  const legs = sessions.filter((x) => x.day_type === fb.notOnOrBeforeDay);
  if (legs.some((x) => x.date === c.date)) return `Same day as ${fb.notOnOrBeforeDay}`;
  if (legs.some((x) => x.date === addDays(c.date, 1))) return `Day before ${fb.notOnOrBeforeDay}`;
  return null;
}

export interface Suggest { show: boolean; text: string }

/** Today's 4x4 advice: one a week, on a day off lifting, not before legs, never on a rest verdict. */
export function suggest4x4(x: {
  today: string; verdict: string; liftedToday: boolean; nextDay: string | null; cardio: CardioLite[]; fb: FourByFour;
}): Suggest {
  const wk = weekStart(x.today);
  if (x.cardio.some((c) => c.kind === '4x4' && c.date === x.today)) return { show: false, text: '4x4 done today' };
  if (x.cardio.some((c) => c.kind === '4x4' && c.date >= wk && c.date <= x.today)) return { show: false, text: 'This week\'s 4x4 is done' };
  if (x.verdict === 'rest') return { show: false, text: 'Rest verdict today: no cardio' };
  if (x.verdict === 'reduce') return { show: false, text: 'Go-lighter verdict today: skip the 4x4 (an easy 20-30 min ride is fine)' };
  if (x.liftedToday) return { show: false, text: 'You lifted today: do it on a day off lifting' };
  if (x.nextDay === x.fb.notOnOrBeforeDay) return { show: false, text: `Next session is ${x.nextDay}: not the day before` };
  const left = 6 - ((Date.parse(x.today + 'T12:00:00Z') - Date.parse(wk + 'T12:00:00Z')) / 864e5);
  return { show: true, text: left === 0 ? 'Last day of the week for this week\'s 4x4' : 'Good day for the 4x4 if you are not lifting' };
}

/** Sprint reps: start, plus one for each earlier week with a sprint, up to the max. */
export function sprintReps(cardio: { date: string; kind: string }[], today: string, sp: Sprint): number {
  const wk = weekStart(today);
  const weeks = new Set(cardio.filter((c) => c.kind === 'sprint' && c.date < wk).map((c) => weekStart(c.date))).size;
  return Math.min(sp.maxReps, sp.startReps + sp.addRepsPerWeek * weeks);
}

/** Show the sprint finisher after this session? */
export function sprintDue(x: { dayType: string; verdict: string; today: string; cardio: { date: string; kind: string }[]; sp: Sprint }): boolean {
  return x.sp.enabled && x.sp.afterDays.includes(x.dayType) && x.verdict !== 'rest' && x.verdict !== 'reduce'
    && !x.cardio.some((c) => c.kind === 'sprint' && c.date === x.today);
}

/** VO2max: latest reading and the change against the reading closest to 90 days before. */
export function vo2Trend(vo2: { date: string; value: number }[]): { latest: { date: string; value: number } | null; change: number | null; since: string | null } {
  const xs = byDate(vo2);
  const latest = xs[xs.length - 1] ?? null;
  if (!latest) return { latest, change: null, since: null };
  const back = addDays(latest.date, -90);
  const base = [...xs].filter((v) => v.date <= back).pop() ?? (xs[0] !== latest ? xs[0] : null);
  return { latest, change: base ? Math.round((latest.value - base.value) * 10) / 10 : null, since: base?.date ?? null };
}

export interface HrSample { t: string; v: number }
export interface Effort { date: string; startedAt: string; endedAt: string; peaks: number[]; ref: string }

/** Hard efforts in Health heart rate: runs of readings at or above (band min - 15) bpm, split where
 *  readings stop for over 45 s; runs starting within hard + easy + 3 min of the last form one effort; 2+ runs needed. */
export function detectEfforts(samples: HrSample[], fb: FourByFour): Effort[] {
  const thr = (fb.hrBand?.min ?? 160) - 15;
  const hi = samples.filter((s) => s.v >= thr).map((s) => ({ ms: Date.parse(s.t), v: s.v, t: s.t })).sort((a, b) => a.ms - b.ms);
  const bursts: { start: typeof hi[number]; end: typeof hi[number]; peak: number }[] = [];
  for (const s of hi) {
    const b = bursts[bursts.length - 1];
    if (b && s.ms - b.end.ms <= 45_000) { b.end = s; b.peak = Math.max(b.peak, s.v); }
    else bursts.push({ start: s, end: s, peak: s.v });
  }
  const out: Effort[] = [];
  let cur: typeof bursts = [];
  const flush = () => {
    if (cur.length >= 2) out.push({
      date: localDateOf(cur[0].start.ms), startedAt: cur[0].start.t, endedAt: cur[cur.length - 1].end.t,
      peaks: cur.map((b) => Math.round(b.peak)), ref: 'hr:' + new Date(cur[0].start.ms).toISOString(),
    });
    cur = [];
  };
  for (const b of bursts) {
    const prev = cur[cur.length - 1];
    if (prev && b.start.ms - prev.start.ms > (fb.hardMin + fb.easyMin + 3) * 60_000) flush();
    cur.push(b);
  }
  flush();
  return out;
}

function localDateOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface StepsSummary { today: number | null; avg7: number | null; prev7: number | null; avg28: number | null; goal: number | null; daysAtGoal7: number }

/** Steps: today, average of the last 7 full days, the 7 before, and 28 days. The goal is the
 *  setting, or else the 28-day average. Days with no number count as missing, not as zero. */
export function stepsSummary(rows: { date: string; steps: number }[], today: string, goal: number | null): StepsSummary {
  const by = new Map(rows.map((r) => [r.date, r.steps]));
  const avg = (from: number, n: number) => {
    const xs = [...Array(n).keys()].map((i) => by.get(addDays(today, -(from + i)))).filter((x): x is number => x !== undefined && x > 0);
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  };
  const avg28 = avg(1, 28);
  const g = goal ?? avg28;
  const daysAtGoal7 = g === null ? 0 : [...Array(7).keys()].filter((i) => (by.get(addDays(today, -(1 + i))) ?? 0) >= g).length;
  return { today: by.get(today) ?? null, avg7: avg(1, 7), prev7: avg(8, 7), avg28, goal: g, daysAtGoal7 };
}
