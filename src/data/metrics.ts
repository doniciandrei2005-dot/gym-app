// Every number the app tracks, as dated series for Progress (rules/metrics.ts reads them).
import { kmOf, metresPerBeat, typeOf } from '../rules/cardiotypes';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { bodyweightLookup, bodyweightToday, type TrainingData } from './training';
import type { BodyData } from './body';
import { useBodyLog, siteValues, type BodyLog } from './bodylog';
import { useFood, type FoodData } from './food';
import { byExercise } from './stats';
import { loadWorkouts, useStrains, type Strain, type Workout } from './strain';
import { CARDIO_WEEKS, hrOf, maxHrOf, restHr, weightOn, workoutOf } from './cardioplan';
import { series, weekStart } from '../rules/stats';
import { flagWeighIns, cleanAverage } from '../rules/weight';
import { verdictFor } from '../rules/recovery';
import { completeDay, dayTotals, onTarget } from '../rules/nutrition';
import { cycledTargetOn } from '../rules/food5';
import { sleepDebt } from '../rules/model';
import { sri } from '../rules/regularity';
import { ffmi, waistToHeight } from '../rules/links';
import { leanMass } from '../rules/checkin';
import { rideVo2max, sessionPoints, wattsPerBeat } from '../rules/cardiofit';
import { countsAs } from '../rules/cardioplan';
import { dropOf, last4 } from '../rules/cardiostats';
import { rolling, weeksBack, setKg, bestDates, type Metric, type P } from '../rules/metrics';
import { addDays, localDate } from '../lib/dates';

export const f0 = (v: number) => Math.round(v).toLocaleString('en-GB');
export const f1 = (v: number) => v.toFixed(1);
export const f2 = (v: number) => v.toFixed(2);
export const hm = (v: number) => { const m = Math.round(v * 60); return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`; };
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const has = (p: { date: string; y: number | null | undefined }): p is P => p.y !== null && p.y !== undefined && Number.isFinite(p.y);
const WEEKS = 26;

export function buildMetrics({ s, t, b, log, f, workouts, strains, today }: {
  s: Settings; t: TrainingData; b: BodyData | null; log: BodyLog | null; f: FoodData | null; workouts: Workout[]; strains: Map<string, Strain>; today: string;
}): Metric[] {
  const out: Metric[] = [];
  const add = (m: Metric) => { if (m.pts.length >= 2) out.push(m); };
  const first = (xs: { date: string }[]) => xs.reduce<string | null>((a, x) => (!a || x.date < a ? x.date : a), null);
  const inWeek = (d: string, w: string) => d >= w && d <= addDays(w, 6);
  const perWeek = (weeks: string[], value: (w: string) => number | null) => weeks.map((w) => ({ date: w, y: value(w) })).filter(has);

  // ---------------------------------------------------------------- weight, used by several others
  const fl = b ? flagWeighIns(b.weighIns, b.trips, s.body) : [];
  const weight = [...new Set(fl.map((w) => w.date))].sort().map((d) => ({ date: d, y: cleanAverage(fl, d, s.body).avg })).filter(has);
  const kgOn = (date: string) => { let v: number | null = null; for (const p of weight) { if (p.date > date) break; v = p.y; } return v ?? weight[0]?.y ?? null; };

  // ---------------------------------------------------------------- training
  const per = byExercise(t, s.training.sore), bw = bodyweightToday(t), bwOn = bodyweightLookup(t.weighIns);
  const lifts = t.exercises.filter((e) => e.active && (per.get(e.id)?.length ?? 0) >= 6);
  const idx = new Map<string, number[]>();
  for (const ex of lifts) {
    const ps = series(ex, per.get(ex.id) ?? [], s.training.maxRepsForProjection, bw).filter((p) => p.counted);
    if (ps.length < 4) continue;
    const base = mean(ps.slice(0, 3).map((p) => p.value));
    if (!base) continue;
    for (const p of ps) { const w = weekStart(p.date); (idx.get(w) ?? idx.set(w, []).get(w)!).push((p.value / base) * 100); }
  }
  const strength = [...idx].filter(([, v]) => v.length >= 2).map(([w, v]) => ({ date: w, y: mean(v) })).sort((a, c) => a.date.localeCompare(c.date));
  add({ key: 'strength', topic: 'Training', section: 'Strength', label: 'Strength index', unit: '', fmt: f1, good: 1, pts: strength,
    hint: `Average e1RM of ${lifts.length} lifts, each against its own first sessions (100 = where you started).` });
  const kg0 = strength.length ? kgOn(strength.find((p) => weight.length && p.date >= weight[0].date)?.date ?? '9999') : null;
  if (kg0) add({ key: 'relstrength', topic: 'Training', section: 'Strength', label: 'Strength for your weight', unit: '', fmt: f1, good: 1,
    pts: strength.filter((p) => p.date >= addDays(weight[0].date, -7)).map((p) => ({ date: p.date, y: (p.y * kg0) / kgOn(addDays(p.date, 6))! })),
    hint: 'The strength index divided by how your body weight changed. On a cut it shows strength kept per kg; on a bulk, whether strength grows faster than the scale.' });
  const weeks = weeksBack(today, WEEKS, first(t.sessions));
  const wOf = new Map(t.sessions.map((x) => [x.id, weekStart(x.date)]));
  const dateOf = new Map(t.sessions.map((x) => [x.id, x.date]));
  const exOf = new Map(t.exercises.map((e) => [e.id, e]));
  const sum = (add2: (w: Map<string, number>) => void) => { const m = new Map<string, number>(); add2(m); return perWeek(weeks, (w) => m.get(w) ?? 0); };
  const bests = new Map<string, number>();
  for (const e of t.exercises) for (const d of bestDates(e, per.get(e.id) ?? [], s.training.maxRepsForProjection, bw)) { const w = weekStart(d); bests.set(w, (bests.get(w) ?? 0) + 1); }
  add({ key: 'bests', topic: 'Training', section: 'Strength', label: 'New bests a week', unit: '', fmt: f0, bars: true, good: 1, pts: perWeek(weeks, (w) => bests.get(w) ?? 0),
    hint: 'Times a lift beat its best estimated 1-rep max so far. The first session of a lift does not count.' });
  add({ key: 'sets', topic: 'Training', section: 'Work done', label: 'Working sets a week', unit: 'sets', fmt: f0, bars: true, good: 0,
    pts: sum((m) => t.sets.forEach((z) => { const w = wOf.get(z.session_id); if (w) m.set(w, (m.get(w) ?? 0) + 1); })), hint: 'All working sets logged per week.' });
  add({ key: 'tonnage', topic: 'Training', section: 'Work done', label: 'Weight moved a week', unit: 't', fmt: f1, bars: true, good: 0,
    pts: sum((m) => t.sets.forEach((z) => { const w = wOf.get(z.session_id), ex = exOf.get(z.exercise_id); if (w && ex) m.set(w, (m.get(w) ?? 0) + setKg(ex, { ...z, bodyweight: z.bodyweight ?? bwOn(dateOf.get(z.session_id)!) }) / 1000); })),
    hint: 'Weight × reps of every working set, in tonnes. Dumbbells and plates per side count twice, and body weight counts on pull-ups and dips. More is not better by itself: compare weeks with the same sessions.' });
  add({ key: 'sessions', topic: 'Training', section: 'Work done', label: 'Sessions a week', unit: '', fmt: f0, bars: true, good: 0, pts: perWeek(weeks, (w) => t.sessions.filter((x) => inWeek(x.date, w)).length), hint: 'Lifting sessions per week.' });
  const mins = t.sessions.map((x) => ({ date: x.date, y: x.started_at && x.ended_at ? (Date.parse(x.ended_at) - Date.parse(x.started_at)) / 60000 : null })).filter(has).filter((p) => p.y >= 15 && p.y <= 240);
  add({ key: 'length', topic: 'Training', section: 'Work done', label: 'Session length', unit: 'min', fmt: f0, good: 0, pts: rolling(mins, 28, 3), hint: 'Average of the sessions in the last 28 days, first set to finish.' });
  add({ key: 'rpe', topic: 'Training', section: 'Work done', label: 'How hard sessions felt', unit: 'of 10', fmt: f1, good: 0, pts: rolling(t.sessions.map((x) => ({ date: x.date, y: x.rpe })).filter(has), 21, 3), hint: 'Your effort rating after each session, average over 3 weeks.' });
  add({ key: 'strain', topic: 'Training', section: 'Work done', label: 'Heart-rate strain a session', unit: 'pts', fmt: f0, good: 0,
    pts: t.sessions.filter((x) => strains.has(x.id)).map((x) => ({ date: x.date, y: strains.get(x.id)!.strain })).sort((a, c) => a.date.localeCompare(c.date)), hint: 'From your Watch, last 30 days: minutes weighted by how close to your max heart rate they were.' });

  // ---------------------------------------------------------------- body
  add({ key: 'weight', topic: 'Body', section: 'Weight', label: 'Weight, 7-day average', unit: 'kg', fmt: f1, good: 0, pts: weight, hint: 'Clean weigh-ins only (after trips and salty days left out).' });
  if (log?.ready) {
    const cs = log.checkins.filter((c) => !c.skipped).sort((a, c) => a.date.localeCompare(c.date));
    const vals = cs.map((c) => ({ c, v: siteValues(log.measurements, c.id) }));
    const site = (k: string) => vals.map(({ c, v }) => ({ date: c.date, y: v.get(k) })).filter(has);
    const h = s.body.checkin.heightCm;
    const lean = cs.map((c) => ({ date: c.date, y: c.navy_bf !== null && (c.weight_kg ?? kgOn(c.date)) ? leanMass((c.weight_kg ?? kgOn(c.date))!, c.navy_bf) : null })).filter(has);
    add({ key: 'bf', topic: 'Body', section: 'Composition', label: 'Body fat (tape)', unit: '%', fmt: f1, good: -1, pts: cs.map((c) => ({ date: c.date, y: c.navy_bf })).filter(has), hint: 'US Navy formula from the check-ins, off by 3 to 4 points. Watch the direction.' });
    add({ key: 'lean', topic: 'Body', section: 'Composition', label: 'Lean mass (tape)', unit: 'kg', fmt: f1, good: 1, pts: lean, hint: 'Weight minus the tape\'s fat mass: muscle, bone, organs and water.' });
    if (h) {
      add({ key: 'ffmi', topic: 'Body', section: 'Composition', label: 'FFMI', unit: '', fmt: f1, good: 1, pts: lean.map((p) => ({ date: p.date, y: Number(ffmi(p.y, h)) })).filter(has), hint: 'Lean mass for your height. About 20 is average for men; 25 is near the usual natural limit.' });
      add({ key: 'whtr', topic: 'Body', section: 'Composition', label: 'Waist ÷ height', unit: '', fmt: f2, good: -1, pts: site('waist').map((p) => ({ date: p.date, y: waistToHeight(p.y, h) })), hint: `A simple health marker: keep it under ${s.tips.whtrMax}.` });
    }
    for (const q of s.body.checkin.sites) add({ key: q.key === 'waist' ? 'waist' : `tape:${q.key}`, topic: 'Body', section: 'Tape', label: q.label, unit: 'cm', fmt: f1, good: q.key === 'waist' ? -1 : 0, pts: site(q.key), hint: 'From check-ins (the median when a site was read more than once).' });
  }

  // ---------------------------------------------------------------- daily Health numbers
  const daily = new Map<string, P[]>();
  for (const x of b?.daily ?? []) (daily.get(x.metric) ?? daily.set(x.metric, []).get(x.metric)!).push({ date: x.date, y: x.value });
  const day = (k: string) => (daily.get(k) ?? []).filter((p) => p.date < today);
  add({ key: 'scalefat', topic: 'Body', section: 'Composition', label: 'Body fat (scale)', unit: '%', fmt: f1, good: -1, pts: day('body_fat_pct'), hint: 'From your smart scale. It moves with water, so read it over weeks.' });
  add({ key: 'scalelean', topic: 'Body', section: 'Composition', label: 'Lean mass (scale)', unit: 'kg', fmt: f1, good: 1, pts: day('lean_kg'), hint: 'From your smart scale.' });

  // ---------------------------------------------------------------- food
  if (f) {
    const byDate = new Map(f.days.map((d) => [d.date, d])), entries = new Map<string, FoodData['entries']>();
    for (const e of f.entries) (entries.get(e.date) ?? entries.set(e.date, []).get(e.date)!).push(e);
    const dates = [...new Set([...entries.keys(), ...byDate.keys()])].filter((d) => d <= today).sort();
    const all = dates.map((date) => ({ date, t: dayTotals(date, today, entries.get(date) ?? [], byDate.get(date) ?? null, s.nutrition) }));
    const rows = all.filter((r) => completeDay(r.t) && r.t.kcal > 0);
    const lifted = t.sessions.map((x) => x.date);
    const target = (d: string) => cycledTargetOn(d, f.targets, s.nutrition.cycling, lifted);
    const food = (key: string, label: string, unit: string, good: 1 | -1 | 0, get: (r: typeof rows[number]) => number | null, hint: string, fmt = f0) =>
      add({ key, topic: 'Food', section: key === 'kcal' || key === 'balance' ? 'Calories' : 'Macros and quality', label, unit, fmt, good, hint, pts: rolling(rows.map((r) => ({ date: r.date, y: get(r) })).filter(has)) });
    const full = 'Average of 7 days, complete days only.';
    food('kcal', 'Calories a day', 'kcal', 0, (r) => r.t.kcal, 'Average of 7 days. Days marked "Meals missing" are left out, and today counts once you finish logging it.');
    food('balance', 'Calories against maintenance', 'kcal', 0, (r) => { const m = target(r.date)?.maintenance; return m ? r.t.kcal - m : null; }, 'Average of 7 days: what you ate minus the maintenance estimate. Under zero is a deficit.', (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + f0(Math.abs(v)));
    const judged = all.filter((r) => r.date < today).map((r) => ({ date: r.date, on: onTarget(r.t, target(r.date)) })).filter((r) => r.on !== null);
    add({ key: 'ontarget', topic: 'Food', section: 'Calories', label: 'Days on target a week', unit: 'days', fmt: f0, bars: true, good: 1, pts: perWeek(weeksBack(today, WEEKS, first(judged)), (w) => judged.filter((r) => r.on && inWeek(r.date, w)).length), hint: 'Days inside the calorie band and over the protein minimum.' });
    food('protein', 'Protein a day', 'g', 1, (r) => r.t.protein, full);
    food('proteinkg', 'Protein per kg', 'g/kg', 1, (r) => { const k = kgOn(r.date); return k ? r.t.protein / k : null; }, `${full} ${s.tips.protein.floorPerKg} to ${s.tips.protein.topPerKg} g per kg covers muscle growth for most people.`, f2);
    food('carbs', 'Carbs a day', 'g', 0, (r) => (r.t.basis === 'entries' ? r.t.carbs : null), full);
    food('fat', 'Fat a day', 'g', 0, (r) => (r.t.basis === 'entries' ? r.t.fat : null), full);
    food('fibre', 'Fibre a day', 'g', 1, (r) => (r.t.basis === 'entries' ? r.t.fibre : null), `${full} Aim for about ${s.tips.fibrePer1000Kcal} g per 1,000 kcal.`);
    food('salt', 'Salt a day', 'g', -1, (r) => (r.t.basis === 'entries' ? r.t.salt : null), `${full} Under ${s.tips.saltMaxG ?? 5} g is the health advice. Foods without a salt number count as zero.`, f1);
  }

  // ---------------------------------------------------------------- recovery
  if (b) {
    const ctx = { trips: b.trips, partyDates: b.partyDates };
    const rec = b.recovery.filter((r) => r.date >= addDays(today, -180));
    const R = (key: string, section: string, label: string, unit: string, good: 1 | -1 | 0, pts: P[], hint: string, fmt = f0) => add({ key, topic: 'Recovery', section, label, unit, good, pts, hint, fmt });
    const of = (get: (r: typeof rec[number]) => number | null | undefined) => rec.map((r) => ({ date: r.date, y: get(r) })).filter(has);
    R('score', 'Readiness', 'Recovery score', '', 1, rolling(of((r) => verdictFor(b.recovery, r.date, ctx, s.recovery).score)), 'Your morning score, average of 7 days.');
    R('hrv', 'Readiness', 'HRV', 'ms', 1, rolling(of((r) => r.hrv_ms)), 'Average of 7 nights. Higher is usually better recovered.');
    R('rhr', 'Readiness', 'Resting heart rate', 'bpm', -1, rolling(of((r) => r.resting_hr)), 'Average of 7 nights. Lower is usually fitter and better recovered.', f1);
    R('soreness', 'Readiness', 'Soreness', 'of 10', -1, rolling(of((r) => r.soreness)), 'From your morning check-in, average of 7 days.', f1);
    R('sleep', 'Sleep', 'Sleep a night', 'h', 1, rolling(of((r) => r.sleep_h)), `Average of 7 nights. Goal ${s.recovery.sleepTargetH} h.`, hm);
    R('debt', 'Sleep', 'Sleep debt', 'h', -1, of((r) => sleepDebt(b.recovery, r.date, s.recovery.sleepTargetH)), 'Hours under your goal over the last 7 nights; long nights pay back at most an hour each.', f1);
    R('regularity', 'Sleep', 'Sleep regularity', 'of 100', 1, of((r) => sri(b.recovery, r.date)), 'How alike your sleep times are from day to day (Sleep Regularity Index): 100 is the same times every day.');
    R('resp', 'Night signs', 'Breathing rate', '/min', 0, rolling(of((r) => r.resp_rate)), 'While asleep, average of 7 nights. A jump of 1 or more can mean you are getting ill.', f1);
    R('wrist', 'Night signs', 'Wrist temperature', '°C', 0, rolling(of((r) => r.wrist_temp)), 'While asleep, average of 7 nights. It rises with illness, alcohol and a warm room.', f2);
    R('spo2', 'Night signs', 'Blood oxygen', '%', 0, rolling(of((r) => r.spo2)), 'While asleep, average of 7 nights. 95 to 100% is normal.', f1);
    R('daylight', 'Night signs', 'Daylight', 'min', 1, rolling(day('daylight_min')), 'Minutes outside in daylight, average of 7 days. Morning light helps you fall asleep earlier.');
  }

  // ---------------------------------------------------------------- cardio and movement
  const C = (key: string, section: string, label: string, unit: string, good: 1 | -1 | 0, pts: P[], hint: string, fmt = f0, bars = false) => add({ key, topic: 'Cardio', section, label, unit, good, pts, hint, fmt, bars });
  if (log?.ready) {
    const rides = log.cardio.filter((c) => c.kind !== 'check'); // a bike check is part of the ride around it
    const wk = weeksBack(today, WEEKS, first(rides));
    const max = maxHrOf(s, log.cardio), rest = restHr();
    if (max) {
      const points = rides.filter((c) => c.date >= addDays(weekStart(today), -7 * WEEKS) && !(c.modality === 'walk' && countsAs(c, max, rest) === null)).map((c) => ({ date: c.date, y: sessionPoints(c, hrOf(workoutOf(c, workouts)), max, rest, s.profile.sex) }));
      C('cardioscore', 'Fitness', 'Weekly cardio score', 'pts', 1, perWeek(wk, (w) => points.filter((p) => inWeek(p.date, w)).reduce((n, p) => n + p.y, 0)), 'Points from minutes and heart rate; hard minutes count far more. Everyday walks are left out.', f0, true);
    }
    C('cardio', 'Movement', 'Cardio minutes a week', 'min', 1, perWeek(wk, (w) => rides.filter((c) => inWeek(c.date, w)).reduce((n, c) => n + (c.minutes ?? 0), 0)), 'Logged cardio.', f0, true);
    C('cardiokm', 'Movement', 'Cardio distance a week', 'km', 1, perWeek(wk, (w) => rides.filter((c) => inWeek(c.date, w)).reduce((n, c) => n + (kmOf(c) ?? 0), 0)), 'Walks, runs, rides and rows together: typed, or from your Watch.', f1, true);
    for (const k of ['run', 'walk', 'row'] as const) {
      const own = rides.filter((c) => c.kind === 'easy' && typeOf(c.modality).key === k);
      C(`mpb-${k}`, 'Fitness', `${typeOf(k).title}: metres per beat`, 'm', 1, own.flatMap((c) => { const y = metresPerBeat(c, rest); return y === null ? [] : [{ date: c.date, y }]; }), 'Metres for each heartbeat above resting. Up over months means fitter; hills and heat push it down.', f2);
    }
    C('vo2', 'Fitness', 'VO2max', 'ml/kg/min', 1, log.vo2.map((x) => ({ date: x.date, y: x.value })).sort((a, c) => a.date.localeCompare(c.date)), 'From your Watch. It moves slowly: look at months.', f1);
    C('watts', 'Fitness', 'Bike 4x4 hard watts', 'W', 1, log.cardio.filter((c) => c.kind === '4x4' && c.hard_watts).map((c) => ({ date: c.date, y: c.hard_watts! })), 'Power in the hard intervals of each 4x4.');
    const eff = wattsPerBeat(log.cardio, rest);
    C('wpb', 'Fitness', 'Watts per beat above resting', 'W/bpm', 1, eff.map((x) => ({ date: x.date, y: x.wpb })), 'Hard watts for each heartbeat above resting, per 4x4. Up over months means fitter.', f2);
    C('climb', 'Fitness', 'Heart rate climb in a 4x4', 'bpm', -1, eff.map((x) => ({ date: x.date, y: x.climb })), 'Last peak minus the first. A smaller climb at the same watts means you hold the effort better.');
    C('ridevo2', 'Fitness', 'VO2max from 4x4s', 'ml/kg/min', 1, log.cardio.flatMap((c) => { const y = rideVo2max(c, weightOn(b, c.date), max, rest, s.profile.sex); return y === null ? [] : [{ date: c.date, y }]; }), 'From watts, weight and peak heart rate. The level is rough, so compare it with itself.', f1);
    C('drop', 'Fitness', 'Recovery drop between intervals', 'bpm', 1, last4(log.cardio.flatMap((c) => { const y = dropOf(c); return y === null ? [] : [{ date: c.date, y }]; })), 'Fall in the first easy minute after an interval, average of 4 rides. Higher is better.');
  }
  C('hrr', 'Fitness', 'Heart rate recovery', 'bpm', 1, rolling(day('cardio_recovery'), 28, 2), 'Fall in the first minute after a workout, average of 28 days. A rising number means fitter.');
  C('walkhr', 'Fitness', 'Walking heart rate', 'bpm', -1, rolling(day('walking_hr')), 'Average of 7 days. It drops as you get fitter.');
  if (log?.ready) C('steps', 'Movement', 'Steps a day', 'steps', 1, rolling((log.steps ?? []).filter((x) => x.date < today).map((x) => ({ date: x.date, y: x.steps }))), 'From Health, average of 7 days.');
  C('active', 'Movement', 'Active calories a day', 'kcal', 1, rolling(day('active_kcal')), 'From your Watch, average of 7 days. Watches misjudge calories, so compare with yourself.');
  C('exercise', 'Movement', 'Exercise minutes a day', 'min', 1, rolling(day('exercise_min')), 'From your Watch, average of 7 days: brisk walking and harder.');
  C('distance', 'Movement', 'Walking and running a day', 'km', 1, rolling(day('distance_km')), 'From Health, average of 7 days.', f1);
  C('flights', 'Movement', 'Flights climbed a day', '', 1, rolling(day('flights')), 'From Health, average of 7 days.', f1);
  return out;
}

/** The metrics with everything loaded; more appear as food, check-ins and Watch workouts arrive. */
export function useMetrics(s: Settings, t: TrainingData, b: BodyData | null): Metric[] {
  const [log] = useBodyLog();
  const [f] = useFood();
  const strains = useStrains(t, s.profile.birthYear, s.profile.sex);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const today = localDate();
  useEffect(() => { loadWorkouts(addDays(weekStart(today), -7 * (CARDIO_WEEKS - 1) - 1)).then(setWorkouts).catch(() => {}); }, []);
  return useMemo(() => buildMetrics({ s, t, b, log, f, workouts, strains, today }), [s, t, b, log, f, workouts, strains, today]);
}

/** Shown big on the overview until you pick your own. */
export const DEFAULT_PINS = ['strength', 'weight', 'score', 'sleep', 'protein', 'hrv', 'steps', 'cardioscore'];
