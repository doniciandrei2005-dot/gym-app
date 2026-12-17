// Round 3 links (0.43.0): food ↔ training ↔ body. Pure functions: no database, no clock.
import { addDays } from '../lib/dates';

const r0 = (x: number) => Math.round(x);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// ------------------------------------------------------------------ idea 36: burn per session

/** Lifting session: about 5 METs (Ainsworth 2011, vigorous resistance training); net = above resting (1 MET). */
export function liftKcal(minutes: number, kg: number, met = 5): number {
  return r0((met - 1) * kg * (minutes / 60));
}

/**
 * Cardio from average heart rate (Keytel 2005, without VO2max): kcal/min for men
 * (−55.0969 + 0.6309·HR + 0.1988·kg + 0.2017·age) / 4.184, women (−20.4022 + 0.4472·HR − 0.1263·kg + 0.074·age) / 4.184.
 * Net of resting (about 1.2 kcal/min for 85 kg). Null without HR, minutes or age.
 */
export function cardioKcal(minutes: number | null, hr: number | null, kg: number, age: number | null, sex: 'male' | 'female'): number | null {
  if (!minutes || !hr || !age || hr < 80) return null;
  const perMin = sex === 'male' ? (-55.0969 + 0.6309 * hr + 0.1988 * kg + 0.2017 * age) / 4.184 : (-20.4022 + 0.4472 * hr - 0.1263 * kg + 0.074 * age) / 4.184;
  const rest = kg / 60; // 1 MET ≈ 1 kcal/kg/h
  return Math.max(0, r0((perMin - rest) * minutes));
}

/** Training burn per day over [from, to]: lifting from session length, cardio from HR (or 6 METs without HR). */
export function trainingBurn(
  sessions: { date: string; started_at?: string | null; ended_at?: string | null }[],
  cardio: { date: string; minutes: number | null; hr_avg: number | null; kind: string }[],
  kg: number, age: number | null, sex: 'male' | 'female', from: string, to: string,
): { total: number; days: Map<string, number> } {
  const days = new Map<string, number>();
  const put = (d: string, k: number) => days.set(d, (days.get(d) ?? 0) + k);
  for (const s of sessions) {
    if (s.date < from || s.date > to || !s.started_at || !s.ended_at) continue;
    const min = (Date.parse(s.ended_at) - Date.parse(s.started_at)) / 60000;
    if (min > 5 && min < 240) put(s.date, liftKcal(min, kg));
  }
  for (const c of cardio) {
    if (c.date < from || c.date > to || !c.minutes) continue;
    put(c.date, cardioKcal(c.minutes, c.hr_avg, kg, age, sex) ?? r0((c.kind === 'easy' ? 4 : 7) * kg * (c.minutes / 60) - kg * (c.minutes / 60)));
  }
  return { total: [...days.values()].reduce((a, b) => a + b, 0), days };
}

// ------------------------------------------------------------------ idea 37: cut too fast for your strength

/**
 * On a deficit, losing faster than `maxPct`% of body weight a week (Helms 2014: 0.5-1%) while 3+ lifts lost e1RM over
 * the last 2 weeks: suggest +stepKcal. `lifts` = per lift, best e1RM in the 2 weeks before vs the last 2 weeks.
 */
export function cutTooFast(trendPerWeek: number | null, bw: number | null, lifts: { before: number; now: number }[], maxPct = 0.75) {
  if (trendPerWeek === null || !bw || trendPerWeek >= 0) return null;
  const pct = (-trendPerWeek / bw) * 100;
  const down = lifts.filter((l) => l.before > 0 && l.now < l.before * 0.98).length;
  return { pct: Math.round(pct * 100) / 100, down, of: lifts.length, fire: pct > maxPct && down >= 3 };
}

// ------------------------------------------------------------------ idea 38: goal date sets the rate

/** From now to a goal weight by a date: kg a week, % of body weight a week, and the daily kcal gap (7,700 kcal/kg by default). */
export function goalRate(current: number, goal: number, today: string, by: string, kcalPerKg: number) {
  const weeks = (Date.parse(by) - Date.parse(today)) / (7 * 864e5);
  if (weeks <= 0) return null;
  const perWeek = (goal - current) / weeks;
  return { perWeek: Math.round(perWeek * 100) / 100, pct: Math.round((perWeek / current) * 1000) / 10, kcalPerDay: r0((perWeek * kcalPerKg) / 7), weeks: Math.round(weeks) };
}

// ------------------------------------------------------------------ idea 39: food patterns on recovery

export interface FoodDay { date: string; kcal: number; carbs: number; lateKcal: number; complete: boolean }
/**
 * What yesterday's food did to this morning's score: a late meal (300+ kcal after 21:00) vs not, and per 500 kcal
 * under maintenance, per 100 g carbs (slopes). Complete days only; needs 14+ mornings (5+ late ones for the first).
 */
export function foodPatterns(days: FoodDay[], score: Map<string, number>, maintenance: number | null) {
  const pairs = days.filter((d) => d.complete && score.has(addDays(d.date, 1))).map((d) => ({ d, s: score.get(addDays(d.date, 1))! }));
  const late = pairs.filter((p) => p.d.lateKcal >= 300).map((p) => p.s), early = pairs.filter((p) => p.d.lateKcal < 300).map((p) => p.s);
  const slope = (pts: [number, number][]) => {
    if (pts.length < 14) return null;
    const mx = mean(pts.map((p) => p[0]))!, my = mean(pts.map((p) => p[1]))!;
    const sxx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
    return sxx ? pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / sxx : null;
  };
  const sDef = maintenance ? slope(pairs.map((p) => [(maintenance - p.d.kcal) / 500, p.s])) : null;
  const sCarb = slope(pairs.map((p) => [p.d.carbs / 100, p.s]));
  return [
    { key: 'late', label: 'A late meal (300+ kcal after 21:00)', n: late.length, points: late.length >= 5 && early.length >= 7 ? r0(mean(late)! - mean(early)!) : null },
    { key: 'deficit', label: '500 kcal under maintenance', n: pairs.length, points: sDef === null ? null : r0(sDef) },
    { key: 'carbs', label: '100 g more carbs', n: pairs.length, points: sCarb === null ? null : r0(sCarb) },
  ];
}

// ------------------------------------------------------------------ idea 40: protein after training

/** Protein still to eat today after a session, split over the meals left (0.4 g/kg each, Schoenfeld & Aragon 2018). */
export function proteinAfterTraining(left: number, mealsLeft: number, bw: number, perMealPerKg: number) {
  if (left <= 0 || mealsLeft <= 0) return null;
  const dose = r0(bw * perMealPerKg);
  return { left: r0(left), meals: mealsLeft, each: Math.max(dose, r0(left / mealsLeft)), dose };
}

// ------------------------------------------------------------------ idea 41: learn kcal per kg

/**
 * Energy in a kg of weight change, from the change in fat and lean mass between two tape check-ins (Hall 2008:
 * fat mass about 9,400 kcal/kg, lean about 1,800). Needs 1+ kg of change; Navy body fat is rough, so the result
 * is blended half-and-half with the default and kept between 4,000 and 9,000.
 */
export function learnedKcalPerKg(a: { weight: number | null; bf: number | null }, b: { weight: number | null; bf: number | null }, fallback: number) {
  if (a.weight === null || b.weight === null || a.bf === null || b.bf === null) return null;
  const dW = b.weight - a.weight;
  if (Math.abs(dW) < 1) return null;
  const dFat = b.weight * (b.bf / 100) - a.weight * (a.bf / 100);
  const dLean = dW - dFat;
  const raw = (dFat * 9400 + dLean * 1800) / dW;
  const blended = Math.max(4000, Math.min(9000, (raw + fallback) / 2));
  return { value: Math.round(blended / 100) * 100, raw: r0(raw), dFat: Math.round(dFat * 10) / 10, dLean: Math.round(dLean * 10) / 10 };
}

// ------------------------------------------------------------------ idea 42: ranges

/** Maintenance from intake and the trend's 95% range (low/high kg a week): the trend's spread moves maintenance by that much. */
export function maintenanceRange(intake: number, trend: { perWeek: number; low: number; high: number }, kcalPerKg: number) {
  const m = (w: number) => r0(intake - (w * kcalPerKg) / 7);
  return { mid: m(trend.perWeek), low: m(trend.high), high: m(trend.low) };
}

// ------------------------------------------------------------------ idea 34: sets tuned by response

export interface MuscleResponse {
  muscle: string; setsPerWeek: number; progressPct: number | null; freshBefore: number | null;
  /** Average pump after its exercises, 0 low to 2 great, from 2+ answers (idea 71); null without. */
  pump?: number | null;
}
/**
 * Per muscle over the last 4 weeks: progressing (e1RM of its main lifts up 1%+) keep; stuck and usually 85%+
 * recovered before sessions: +1 set a week (more volume, more growth, Pelland 2024); stuck and usually under 70%: −1.
 * With pump answers (idea 71, RP Hypertrophy's rule): a mostly low pump while stuck and 75%+ recovered also adds a set,
 * and a great pump (1.5+) holds back the +1 (the stimulus is there; give it time).
 */
export function setsByResponse(rows: MuscleResponse[]): { muscle: string; change: 1 | -1; why: string }[] {
  const out: { muscle: string; change: 1 | -1; why: string }[] = [];
  for (const r of rows) {
    if (r.progressPct === null || r.freshBefore === null || r.progressPct >= 1) continue;
    const stuck = `stuck (${r.progressPct > 0 ? '+' : ''}${r.progressPct}%)`;
    const pump = r.pump ?? null;
    const lowPump = pump !== null && pump < 0.7;
    if ((r.freshBefore >= 85 || (lowPump && r.freshBefore >= 75)) && r.setsPerWeek < 20 && !(pump !== null && pump >= 1.5)) {
      out.push({ muscle: r.muscle, change: 1, why: `${stuck} while ${Math.round(r.freshBefore)}% recovered before sessions${lowPump ? ', with a mostly low pump' : ''}` });
    } else if (r.freshBefore < 70 && r.setsPerWeek > 6) out.push({ muscle: r.muscle, change: -1, why: `${stuck} and only ${Math.round(r.freshBefore)}% recovered before sessions` });
  }
  return out;
}
