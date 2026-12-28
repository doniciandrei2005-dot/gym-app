// Links between the app's parts, from published formulas. Pure functions: no database, no clock.
// Every threshold comes from settings.tips (per-user); sources are named next to each function and in SOURCES.
import { isHardKind } from './cardio';
import { addDays } from '../lib/dates';
import type { Settings } from '../config/defaults';
import { muscleWeights, sessionE1rm, weekStart, type StatSession } from './stats';
import type { Exercise } from './types';
import { verdictFor, eligible, hadAlcohol, noNightData, HRV_MS_RANGE, type RecoveryDay, type RecoveryContext, type RecoveryRules } from './recovery';
import { clean, trend, type FlaggedWeighIn } from './weight';

export type TipsRules = Settings['tips'];

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const sd = (xs: number[]) => { const m = mean(xs)!; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1)); };
const r1 = (x: number) => Math.round(x * 10) / 10;

/** Published sources, shown on each tip. */
export const SOURCES = {
  morton: { label: 'Morton et al. 2018, Br J Sports Med', url: 'https://pubmed.ncbi.nlm.nih.gov/28698222/' },
  helms: { label: 'Helms et al. 2014, Int J Sport Nutr Exerc Metab', url: 'https://pubmed.ncbi.nlm.nih.gov/24092765/' },
  perMeal: { label: 'Schoenfeld & Aragon 2018, J Int Soc Sports Nutr', url: 'https://pubmed.ncbi.nlm.nih.gov/29497353/' },
  fibre: { label: 'Dietary Guidelines for Americans 2020-2025', url: 'https://www.dietaryguidelines.gov/' },
  salt: { label: 'WHO 2012, sodium intake for adults (under 5 g salt a day)', url: 'https://www.who.int/publications/i/item/9789241504836' },
  fat: { label: 'Institute of Medicine, Dietary Reference Intakes (AMDR) 2005', url: 'https://nap.nationalacademies.org/catalog/10490' },
  steps: { label: 'Paluch et al. 2022, Lancet Public Health', url: 'https://pubmed.ncbi.nlm.nih.gov/35247352/' },
  sleep: { label: 'Watson et al. 2015, Sleep (AASM/SRS consensus)', url: 'https://pubmed.ncbi.nlm.nih.gov/26039963/' },
  sleepDiet: { label: 'Nedeltcheva et al. 2010, Ann Intern Med', url: 'https://pubmed.ncbi.nlm.nih.gov/20921542/' },
  alcohol: { label: 'Parr et al. 2014, PLoS One', url: 'https://pubmed.ncbi.nlm.nih.gov/24533082/' },
  volume: { label: 'Pelland et al. 2024, dose-response meta-regression', url: 'https://sportrxiv.org/index.php/server/preprint/view/460' },
  frequency: { label: 'Schoenfeld et al. 2016, Sports Med', url: 'https://pubmed.ncbi.nlm.nih.gov/27102172/' },
  interference: { label: 'Wilson et al. 2012, J Strength Cond Res', url: 'https://pubmed.ncbi.nlm.nih.gov/22002517/' },
  whtr: { label: 'Ashwell et al. 2012, Obes Rev', url: 'https://pubmed.ncbi.nlm.nih.gov/22106927/' },
  ffmi: { label: 'Kouri et al. 1995, Clin J Sport Med', url: 'https://scilit.com/publications/590044e3ed4c62adcc34f7a7395c92bd' },
  creatine: { label: 'Kreider et al. 2017, J Int Soc Sports Nutr', url: 'https://pubmed.ncbi.nlm.nih.gov/28615996/' },
  hrv: { label: 'Plews et al. 2013, Sports Med', url: 'https://doi.org/10.1007/s40279-013-0071-8' },
  detraining: { label: 'Bosquet et al. 2013, Scand J Med Sci Sports (training cessation meta-analysis)', url: 'https://doi.org/10.1111/sms.12047' },
  who: { label: 'WHO guidelines on physical activity 2020', url: 'https://pubmed.ncbi.nlm.nih.gov/33239350/' },
  vo2: { label: 'Kaminsky et al. 2015 (FRIEND), Mayo Clin Proc', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4919021' },
  fitness: { label: 'Kodama et al. 2009, JAMA', url: 'https://pubmed.ncbi.nlm.nih.gov/19454641/' },
  rhr: { label: 'Buchheit 2014, Front Physiol', url: 'https://pubmed.ncbi.nlm.nih.gov/24578692/' },
  water: { label: 'Kreitzman et al. 1992, Am J Clin Nutr (glycogen holds water)', url: '' },
  sleepDebt: { label: 'Van Dongen et al. 2003, Sleep', url: 'https://pubmed.ncbi.nlm.nih.gov/12683469/' },
  failure: { label: 'Morán-Navarro et al. 2017, Eur J Appl Physiol (recovery after sets to failure)', url: '' },
  mets: { label: 'Ainsworth et al. 2011, Compendium of Physical Activities', url: 'https://pubmed.ncbi.nlm.nih.gov/21681120/' },
  keytel: { label: 'Keytel et al. 2005, J Sports Sci (energy from heart rate)', url: 'https://pubmed.ncbi.nlm.nih.gov/15966347/' },
  energyDensity: { label: 'Hall 2008, Int J Obes (energy per kg of weight change)', url: 'https://pubmed.ncbi.nlm.nih.gov/17848938/' },
  hrvRange: { label: 'Javaloyes et al. 2019, Int J Sports Physiol Perform (HRV-guided training)', url: 'https://pubmed.ncbi.nlm.nih.gov/31490431/' },
  banister: { label: 'Banister 1991, TRIMP (training impulse)', url: 'https://www.polar.com/img/static/whitepapers/pdf/polar-training-load-pro-white-paper.pdf' },
  foster: { label: 'Foster et al. 2001, J Strength Cond Res (session RPE)', url: 'https://pubmed.ncbi.nlm.nih.gov/11708692/' },
  regularity: { label: 'Windred et al. 2024, Sleep (regularity vs duration)', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10782501/' },
  hrr: { label: 'Cole et al. 1999, N Engl J Med (heart rate recovery)', url: 'https://pubmed.ncbi.nlm.nih.gov/10536127/' },
  daylight: { label: 'Burns et al. 2023, J Affect Disord (outdoor light, UK Biobank)', url: 'https://www.ukbiobank.ac.uk/publications/time-spent-in-outdoor-light-is-associated-with-mood-sleep-and-circadian-rhythm-related-outcomes-a-cross-sectional-and-longitudinal-study-in-over-400000-uk-biobank-participants/' },
  wearableEnergy: { label: 'Wearable energy accuracy review 2023', url: 'https://pubmed.ncbi.nlm.nih.gov/37517888/' },
  maintain: { label: 'Spiering et al. 2021, J Strength Cond Res (minimal dose to keep strength and size)', url: 'https://pubmed.ncbi.nlm.nih.gov/33629972/' },
  volumeDose: { label: 'Schoenfeld et al. 2017, J Sports Sci (weekly sets dose-response)', url: 'https://pubmed.ncbi.nlm.nih.gov/27433992/' },
  order: { label: 'Nunes et al. 2021, Eur J Sport Sci (exercise order)', url: 'https://pubmed.ncbi.nlm.nih.gov/32077380/' },
  hq: { label: 'Ruas et al. 2019, Sports Med Open (hamstring-to-quadriceps ratios)', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6434009/' },
  theilSen: { label: 'Theil-Sen robust trend (Sen 1968, J Am Stat Assoc)', url: 'https://doi.org/10.1080/01621459.1968.10480934' },
  restLength: { label: 'Grgic et al. 2017, Eur J Sport Sci (rest between sets)', url: 'https://pubmed.ncbi.nlm.nih.gov/28641044/' },
  restReps: { label: 'de Salles et al. 2009, Sports Med (rest interval and reps kept)', url: 'https://pubmed.ncbi.nlm.nih.gov/19691365/' },
  velocityLoss: { label: 'Sánchez-Medina & González-Badillo 2011, Med Sci Sports Exerc (loss within sets as fatigue)', url: 'https://pubmed.ncbi.nlm.nih.gov/21311352/' },
  strengthLevel: { label: 'Strength Level strength standards (levels = 5th, 20th, 50th, 80th, 95th percentile of lifters)', url: 'https://strengthlevel.com/strength-standards' },
  mccallum: { label: 'McCallum 1968, Keys to Progress (body part proportions to chest)', url: 'https://www.muscleandstrength.com/articles/ideal-body-measurements.html' },
  own: { label: 'Your own logs', url: '' },
} as const;
export type SourceKey = keyof typeof SOURCES;

// ---------------------------------------------------------------- food ← body

/**
 * Protein floor from body weight: at least floorPerKg (1.6 g/kg, Morton 2018); on a deficit, at least
 * deficitPerKgLean × lean mass (2.3 g/kg of lean mass, the low end of Helms 2014).
 */
export function proteinNeed(bw: number, leanKg: number | null, deficit: boolean, t: TipsRules) {
  const base = t.protein.floorPerKg * bw;
  const lean = deficit && leanKg ? t.protein.deficitPerKgLean * leanKg : 0;
  return { grams: Math.ceil(Math.max(base, lean)), top: Math.round(t.protein.topPerKg * bw), fromLean: lean > base };
}

/** On a deficit: target kcal under maintenance by more than 100, or the weight trend falling faster than 0.1 kg/week. */
export function onDeficit(targetKcal: number | null, maintenance: number | null, trendPerWeek: number | null): boolean {
  if (targetKcal !== null && maintenance !== null && targetKcal < maintenance - 100) return true;
  return trendPerWeek !== null && trendPerWeek < -0.1;
}

export interface MealEntry { date: string; meal: string; protein: number | null }
/**
 * Protein per meal over complete days (Schoenfeld & Aragon 2018: about 0.4 g/kg in each of at least 4 meals).
 * Returns the average number of meals a day that reach the dose, and each meal's average protein.
 */
export function proteinPerMeal(entries: MealEntry[], days: string[], bw: number, t: TipsRules) {
  const dose = Math.round(t.protein.perMealPerKg * bw);
  if (!days.length) return null;
  const set = new Set(days);
  const byDayMeal = new Map<string, number>();
  for (const e of entries) if (set.has(e.date)) byDayMeal.set(`${e.date}|${e.meal}`, (byDayMeal.get(`${e.date}|${e.meal}`) ?? 0) + (Number(e.protein) || 0));
  let hits = 0;
  const perMeal = new Map<string, number>();
  for (const [k, p] of byDayMeal) {
    if (p >= dose) hits++;
    const m = k.split('|')[1];
    perMeal.set(m, (perMeal.get(m) ?? 0) + p);
  }
  const avg = [...perMeal].map(([meal, p]) => ({ meal, protein: Math.round(p / days.length) })).sort((a, b) => a.protein - b.protein);
  return { dose, mealsHit: r1(hits / days.length), want: t.protein.meals, meals: avg };
}

/** Fibre per 1000 kcal and fat as % of kcal, averaged over complete days with entries (fibre only where known). */
export function fibreFat(days: { kcal: number; fat: number; fibre: number | null }[]) {
  const ok = days.filter((d) => d.kcal > 0);
  if (ok.length < 3) return null;
  const kcal = ok.reduce((a, d) => a + d.kcal, 0);
  const fat = ok.reduce((a, d) => a + d.fat, 0);
  const fd = ok.filter((d) => d.fibre !== null);
  const fibrePer1000 = fd.length >= 3 ? r1((fd.reduce((a, d) => a + d.fibre!, 0) / fd.reduce((a, d) => a + d.kcal, 0)) * 1000) : null;
  return { days: ok.length, fibrePer1000, fatPct: Math.round(((fat * 9) / kcal) * 100), fibreG: fd.length ? Math.round(fd.reduce((a, d) => a + d.fibre!, 0) / fd.length) : null };
}

// ---------------------------------------------------------------- body ← steps, sleep, alcohol

/**
 * Steps: the last 14-day average vs the 14 days before. Walking costs about kcalPerKgPer1000 kcal per kg of
 * body weight for every 1000 steps (net of rest), so a change in steps moves maintenance by roughly that much.
 */
export function stepsShift(rows: { date: string; steps: number }[], today: string, bw: number | null, t: TipsRules) {
  const avg = (from: string, to: string) => mean(rows.filter((r) => r.date >= from && r.date <= to && r.steps > 0).map((r) => r.steps));
  const end = addDays(today, -1);
  const now = avg(addDays(end, -13), end), before = avg(addDays(end, -27), addDays(end, -14));
  if (now === null) return null;
  const diff = before === null ? null : Math.round(now - before);
  const kcal = diff !== null && bw ? Math.round((diff / 1000) * t.steps.kcalPerKgPer1000 * bw) : null;
  return { now: Math.round(now), before: before === null ? null : Math.round(before), diff, kcal, shifted: diff !== null && Math.abs(diff) >= t.steps.shiftSteps, low: now < t.steps.healthMin };
}

/** Average sleep of the last 7 nights with data (needs 4). */
export function sleepWeek(rec: { date: string; sleep_h: number | null }[], today: string) {
  const xs = rec.filter((r) => r.date > addDays(today, -7) && r.date <= today && r.sleep_h !== null && r.sleep_h > 0).map((r) => r.sleep_h!);
  return xs.length >= 4 ? { avg: r1(mean(xs)!), n: xs.length } : null;
}

/** Party days in the window that fell on a lifting day or the day after one (Parr 2014). */
export function alcoholAfterLifting(partyDates: string[], sessionDates: string[], from: string, to: string): string[] {
  const lifted = new Set(sessionDates);
  return partyDates.filter((p) => p >= from && p <= to && (lifted.has(p) || lifted.has(addDays(p, -1)))).sort();
}

// ---------------------------------------------------------------- training ← volume, frequency, recovery

export interface MuscleLoad { muscle: string; setsPerWeek: number; timesPerWeek: number }
/** The last `weeks` full Monday-Sunday weeks before today's week, leaving out weeks with `pauseDays`+ days away on a trip. */
export function fullWeeks(today: string, weeks: number, trips: { start_date: string; end_date: string }[], pauseDays: number): string[] {
  const out: string[] = [];
  for (let m = addDays(weekStart(today), -7), i = 0; out.length < weeks && i < weeks + 8; m = addDays(m, -7), i++) {
    let away = 0;
    for (let d = 0; d < 7; d++) { const x = addDays(m, d); if (trips.some((t) => x >= t.start_date && x <= t.end_date)) away++; }
    if (away < pauseDays) out.push(m);
  }
  return out;
}
/**
 * Hard sets per muscle per week (helper muscles count their share, rules/synergists) and how many sessions a week train it with at
 * least 2 of those sets, averaged over the given weeks (Mondays). Only muscles the program trains.
 */
export function muscleLoad(mondays: string[], sessions: { id: string; date: string }[], sets: { session_id: string; exercise_id: string }[],
  exercises: Exercise[], programMuscles: Set<string>): MuscleLoad[] {
  const weeks = mondays.length;
  if (!weeks) return [];
  const inWin = new Map(sessions.filter((s) => mondays.includes(weekStart(s.date))).map((s) => [s.id, s]));
  const exOf = new Map(exercises.map((e) => [e.id, e]));
  const total = new Map<string, number>();
  const perSession = new Map<string, Map<string, number>>();
  for (const x of sets) {
    if (!inWin.has(x.session_id)) continue;
    for (const [m, w] of muscleWeights(exOf.get(x.exercise_id))) {
      total.set(m, (total.get(m) ?? 0) + w);
      let ps = perSession.get(m); if (!ps) { ps = new Map(); perSession.set(m, ps); }
      ps.set(x.session_id, (ps.get(x.session_id) ?? 0) + w);
    }
  }
  return [...programMuscles].map((m) => ({
    muscle: m,
    setsPerWeek: r1((total.get(m) ?? 0) / weeks),
    timesPerWeek: r1([...(perSession.get(m)?.values() ?? [])].filter((n) => n >= 2).length / weeks),
  })).sort((a, b) => a.setsPerWeek - b.setsPerWeek);
}

/** Muscles the active program trains as a main muscle (abs left out: they rotate on purpose). */
export function programMuscles(slots: { exercise_id: string; backup_for: string | null; abs_rotation: boolean }[], exercises: Exercise[]): Set<string> {
  const exOf = new Map(exercises.map((e) => [e.id, e]));
  const out = new Set<string>();
  for (const s of slots) {
    if (s.backup_for || s.abs_rotation) continue;
    const m = exOf.get(s.exercise_id)?.muscle;
    if (m && m !== 'abs') out.add(m);
  }
  return out;
}

/**
 * Plews 2013: the 7-day rolling mean of ln HRV against your normal (mean and SD of the 30 mornings before
 * those 7). Low = more than hrvDropSd SDs under normal.
 */
export function hrvTrend(rec: RecoveryDay[], today: string, ctx: RecoveryContext, t: TipsRules) {
  const ok = (r: RecoveryDay) => r.hrv_ms !== null && r.hrv_ms >= HRV_MS_RANGE[0] && r.hrv_ms <= HRV_MS_RANGE[1] && eligible(r.date, ctx, r);
  const week = rec.filter((r) => r.date > addDays(today, -7) && r.date <= today && ok(r)).map((r) => Math.log(r.hrv_ms!));
  const base = rec.filter((r) => r.date <= addDays(today, -7) && r.date > addDays(today, -37) && ok(r)).map((r) => Math.log(r.hrv_ms!));
  if (week.length < 4 || base.length < 14) return null;
  const m = mean(base)!, s = sd(base), w = mean(week)!;
  const z = s > 0 ? (w - m) / s : 0;
  return { week: Math.round(Math.exp(w)), normal: Math.round(Math.exp(m)), z: Math.round(z * 100) / 100, low: z < -t.deloadHrvSd };
}

/** Days since the last lifting session before today (null: none). */
export function daysOff(sessionDates: string[], today: string): number | null {
  const past = sessionDates.filter((d) => d < today).sort();
  if (!past.length) return null;
  return Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(past[past.length - 1] + 'T12:00:00Z')) / 864e5);
}

/** Resting HR at least rhrRiseBpm over normal on each of the last rhrRiseMornings mornings (Buchheit 2014). */
export function rhrRising(rec: RecoveryDay[], today: string, normal: number | null, t: TipsRules): number[] | null {
  if (normal === null) return null;
  const last = [...Array(t.rhrRise.mornings).keys()].map((i) => {
    const row = rec.find((r) => r.date === addDays(today, -i));
    return row && !noNightData(row) ? row.resting_hr : null;
  });
  if (last.some((x) => x === null || x < normal + t.rhrRise.bpm)) return null;
  return last.map((x) => Math.round(x!)).reverse();
}

// ---------------------------------------------------------------- cardio and health

/** Minutes of one cardio row: logged minutes, else the 4x4 protocol, else 0. Vigorous counts double (WHO 2020). */
export function cardioMinutes(rows: { date: string; kind: string; minutes: number | null }[], from: string, to: string, fb: Settings['cardio']['fourByFour'], sprint: Settings['cardio']['sprint']) {
  let moderate = 0, vigorous = 0;
  const protocol = fb.warmupMin + fb.intervals * fb.hardMin + (fb.intervals - 1) * fb.easyMin + fb.cooldownMin;
  for (const r of rows) {
    if (r.date < from || r.date > to) continue;
    if (isHardKind(r.kind)) vigorous += r.minutes ?? protocol;
    else if (r.kind === 'sprint') vigorous += r.minutes ?? Math.round((sprint.startReps * (sprint.seconds + sprint.restSeconds)) / 60);
    else moderate += r.minutes ?? 0;
  }
  return { moderate, vigorous, equivalent: moderate + 2 * vigorous };
}

/** FRIEND registry treadmill VO2max percentiles (Kaminsky 2015, Table 3): age band -> [p10, p25, p50, p75, p90]. */
const VO2: Record<'male' | 'female', [number, number[]][]> = {
  male: [[20, [32.1, 40.1, 48.0, 55.2, 61.8]], [30, [30.2, 35.9, 42.4, 49.2, 56.5]], [40, [26.8, 31.9, 37.8, 45.0, 52.1]],
    [50, [22.8, 27.1, 32.6, 39.7, 45.6]], [60, [19.8, 23.7, 28.2, 34.5, 40.3]], [70, [17.1, 20.4, 24.4, 30.4, 36.6]]],
  female: [[20, [23.9, 30.5, 37.6, 44.7, 51.3]], [30, [20.9, 25.3, 30.2, 36.1, 41.4]], [40, [18.8, 22.1, 26.7, 32.4, 38.4]],
    [50, [17.3, 19.9, 23.4, 27.6, 32.0]], [60, [14.6, 17.2, 20.0, 23.8, 27.0]], [70, [13.6, 15.6, 18.3, 20.8, 23.1]]],
};
const BANDS = ['very low', 'low', 'below average', 'above average', 'high', 'very high'];
/** Where a VO2max sits for its age and sex, and how far (in METs, 3.5 ml/kg/min) it is from the median. */
export function vo2Category(value: number, age: number, sex: 'male' | 'female') {
  const rows = VO2[sex];
  let row = rows[0][1];
  for (const [from, p] of rows) if (age >= from) row = p;
  const i = row.findIndex((p) => value < p);
  const band = BANDS[i === -1 ? 5 : i];
  const metsFromMedian = r1((value - row[2]) / 3.5);
  return { band, median: row[2], next: i === -1 ? null : row[i], metsFromMedian };
}

// ---------------------------------------------------------------- body markers

/** Waist ÷ height (Ashwell 2012: keep under 0.5). */
export const waistToHeight = (waistCm: number, heightCm: number) => Math.round((waistCm / heightCm) * 100) / 100;

/** Fat-free mass index, height-normalised to 1.8 m (Kouri 1995): lean / h² + 6.1 × (1.8 − h). */
export function ffmi(leanKg: number, heightCm: number) {
  const h = heightCm / 100;
  return r1(leanKg / (h * h) + 6.1 * (1.8 - h));
}

export interface TapePoint { date: string; weight: number | null; waist: number | null; bf: number | null }
/**
 * Recomp status from the last two check-ins plus the weight trend: what weight, waist and lean mass did together.
 * Navy body fat is rough (a few %), so lean mass changes under 0.5 kg count as flat.
 */
export function recompStatus(a: TapePoint, b: TapePoint, trendPerWeek: number | null) {
  const dW = a.weight !== null && b.weight !== null ? r1(b.weight - a.weight) : null;
  const dWaist = a.waist !== null && b.waist !== null ? r1(b.waist - a.waist) : null;
  const lean = (p: TapePoint) => (p.weight !== null && p.bf !== null ? p.weight * (1 - p.bf / 100) : null);
  const la = lean(a), lb = lean(b);
  const dLean = la !== null && lb !== null ? r1(lb - la) : null;
  const flat = (x: number | null, e: number) => x !== null && Math.abs(x) < e;
  const up = (x: number | null, e: number) => x !== null && x >= e;
  const down = (x: number | null, e: number) => x !== null && x <= -e;
  let status: 'recomp' | 'lean_gain' | 'fat_gain' | 'muscle_loss' | 'cutting' | 'unclear' = 'unclear';
  let text = 'Not clear yet: the changes are within measuring noise.';
  if (down(dWaist, 0.5) && (flat(dW, 0.5) || up(dW, 0.5))) { status = 'recomp'; text = 'Recomp working: waist down while weight held or rose.'; }
  else if (up(dW, 0.5) && (flat(dWaist, 0.5) || down(dWaist, 0.5)) && !down(dLean, 0.5)) { status = 'lean_gain'; text = 'Lean gain: weight up, waist steady.'; }
  else if (up(dW, 0.5) && up(dWaist, 0.5) && dLean !== null && dW !== null && dLean >= dW * 0.5) { status = 'lean_gain'; text = 'Weight up, mostly lean mass by the tape; waist up a little. Keep the surplus small.'; }
  else if (up(dW, 0.5) && up(dWaist, 0.5)) { status = 'fat_gain'; text = 'Weight and waist both up: likely fat gain. The waist rule may lower calories.'; }
  else if (down(dW, 0.5) && down(dLean, 0.5) && !down(dWaist, 0.5)) { status = 'muscle_loss'; text = 'Weight down with lean mass down and waist steady: check protein and training volume.'; }
  else if (down(dW, 0.5) && down(dWaist, 0.5)) { status = 'cutting'; text = 'Weight and waist down: fat loss.'; }
  if (up(dW, 0.5) && dLean !== null && dLean <= 0) text += ' Weight rose but lean mass did not.';
  return { status, text, dW, dWaist, dLean, trendPerWeek };
}

// ---------------------------------------------------------------- weigh-in noise

/**
 * Today's weigh-in vs the clean 7-day average before it; if it is up by jumpKg or more and yesterday's salt or
 * net carbs were well above your 14-day average, it is likely water (glycogen binds about 3 g water per g).
 */
export function waterJump(weighIns: FlaggedWeighIn[], today: string, food: { date: string; salt: number | null; carbs: number }[], t: TipsRules) {
  const w = weighIns.filter((x) => x.date === today);
  if (!w.length) return null;
  const now = w[w.length - 1].weight_kg;
  const prev = mean(weighIns.filter((x) => clean(x) && x.date < today && x.date >= addDays(today, -7)).map((x) => x.weight_kg));
  if (prev === null || now - prev < t.water.jumpKg) return null;
  const y = food.find((f) => f.date === addDays(today, -1));
  if (!y) return null;
  const hist = food.filter((f) => f.date < addDays(today, -1) && f.date >= addDays(today, -15));
  const saltAvg = mean(hist.filter((f) => f.salt !== null).map((f) => f.salt!));
  const carbAvg = mean(hist.map((f) => f.carbs).filter((x) => x > 0));
  const salty = y.salt !== null && saltAvg !== null && y.salt >= saltAvg * t.water.saltRatio;
  const carby = carbAvg !== null && y.carbs >= carbAvg * t.water.carbRatio;
  if (!salty && !carby) return null;
  return { jump: r1(now - prev), salty, carby, salt: y.salt, saltAvg: saltAvg === null ? null : r1(saltAvg), carbs: Math.round(y.carbs), carbAvg: carbAvg === null ? null : Math.round(carbAvg) };
}

/** The current run of creatine days started within the last `days` days (after at least 14 days without).
 *  A few missed ticks don't end it: the last one may be up to `slack` days old (idea 173). */
export function creatineStart(creatineDates: string[], today: string, days: number, slack = 7): string | null {
  const set = new Set(creatineDates);
  let d = today;
  for (let i = 0; i < slack && !set.has(d); i++) d = addDays(d, -1);
  if (!set.has(d)) return null;
  let gap = 0, start = d;
  for (let i = 0; i < 120; i++) {
    const p = addDays(d, -1);
    if (set.has(p)) { start = p; gap = 0; } else gap++;
    if (gap >= 14) break;
    d = p;
  }
  return start > addDays(today, -days) ? start : null;
}

// ---------------------------------------------------------------- your own patterns

/** Recovery score of every morning that has data. */
export function scores(rec: RecoveryDay[], ctx: RecoveryContext, r: RecoveryRules, from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rec) {
    if (row.date < from || row.date > to) continue;
    const v = verdictFor(rec, row.date, ctx, r);
    if (v.score !== null) out.set(row.date, v.score);
  }
  return out;
}

/**
 * Session strength vs that morning's score. Each exercise's session e1RM is divided by its median over the
 * sessions within 28 days either side (so slow progress does not count); a session's form is the mean of those.
 * High = score at or over `high`; low = under `low`.
 */
export function formVsScore(perExercise: Map<string, StatSession[]>, exercises: Exercise[], sessionDates: Map<string, string>, score: Map<string, number>,
  maxReps: number, bw: number | null, high: number, low: number) {
  const exOf = new Map(exercises.map((e) => [e.id, e]));
  const form = new Map<string, number[]>();
  for (const [id, ss] of perExercise) {
    const ex = exOf.get(id);
    if (!ex) continue;
    const pts = ss.map((s) => ({ id: s.id, date: s.date, e: sessionE1rm(ex, s.sets, maxReps, bw) })).filter((p) => p.e > 0);
    for (const p of pts) {
      const near = pts.filter((q) => Math.abs(Date.parse(q.date) - Date.parse(p.date)) <= 28 * 864e5).map((q) => q.e).sort((a, b) => a - b);
      if (near.length < 3) continue;
      const med = near[near.length >> 1];
      let f = form.get(p.id); if (!f) { f = []; form.set(p.id, f); }
      f.push(p.e / med);
    }
  }
  const hi: number[] = [], lo: number[] = [];
  for (const [sid, fs] of form) {
    const d = sessionDates.get(sid);
    const sc = d ? score.get(d) : undefined;
    if (sc === undefined) continue;
    const m = mean(fs)!;
    if (sc >= high) hi.push(m); else if (sc < low) lo.push(m);
  }
  if (hi.length < 4 || lo.length < 4) return { n: [hi.length, lo.length] as [number, number], diffPct: null };
  return { n: [hi.length, lo.length] as [number, number], diffPct: r1((mean(hi)! / mean(lo)! - 1) * 100) };
}

/** Least-squares slope of y on x. */
function slope(pts: [number, number][]) {
  const n = pts.length;
  const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
  const sxx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  if (!sxx) return null;
  const sxy = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0);
  const syy = pts.reduce((a, p) => a + (p[1] - my) ** 2, 0);
  return { b: sxy / sxx, r: syy ? sxy / Math.sqrt(sxx * syy) : 0 };
}

export interface Pattern { key: 'alcohol' | 'sleep' | 'steps'; label: string; points: number | null; n: number; r: number | null }
/**
 * What moves your morning score: alcohol the night before (score difference), one more hour of sleep, and
 * 5,000 more steps the day before (slopes). Needs at least 14 mornings for a slope and 3 alcohol mornings.
 */
export function recoveryPatterns(rec: RecoveryDay[], score: Map<string, number>, steps: { date: string; steps: number }[], ctx: RecoveryContext): Pattern[] {
  const out: Pattern[] = [];
  const mornings = rec.filter((r) => score.has(r.date));
  const drank = mornings.filter((r) => hadAlcohol(r.date, ctx, r)).map((r) => score.get(r.date)!);
  const dry = mornings.filter((r) => !hadAlcohol(r.date, ctx, r)).map((r) => score.get(r.date)!);
  out.push({ key: 'alcohol', label: 'Alcohol the night before', n: drank.length,
    points: drank.length >= 3 && dry.length >= 7 ? Math.round(mean(drank)! - mean(dry)!) : null, r: null });
  const sl = mornings.filter((r) => r.sleep_h !== null && r.sleep_h > 0 && !hadAlcohol(r.date, ctx, r)).map((r) => [r.sleep_h!, score.get(r.date)!] as [number, number]);
  const s1 = sl.length >= 14 ? slope(sl) : null;
  out.push({ key: 'sleep', label: '1 more hour of sleep', n: sl.length, points: s1 ? Math.round(s1.b) : null, r: s1 ? r1(s1.r) : null });
  const stepOf = new Map(steps.map((x) => [x.date, x.steps]));
  const st = mornings.filter((r) => stepOf.get(addDays(r.date, -1)) && !hadAlcohol(r.date, ctx, r)).map((r) => [stepOf.get(addDays(r.date, -1))! / 1000, score.get(r.date)!] as [number, number]);
  const s2 = st.length >= 14 ? slope(st) : null;
  out.push({ key: 'steps', label: '5,000 more steps the day before', n: st.length, points: s2 ? Math.round(s2.b * 5) : null, r: s2 ? r1(s2.r) : null });
  return out.sort((a, b) => Math.abs(b.points ?? 0) - Math.abs(a.points ?? 0));
}

/** The 14-day weight trend, kg/week (null without 3 clean weigh-ins). */
export const trendPerWeek = (ws: FlaggedWeighIn[], today: string) => trend(ws, today)?.perWeek ?? null;
