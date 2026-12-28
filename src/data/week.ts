// "Copy my week": a plain-text summary of the last 7 days to paste into a chat. No AI runs in the app.
import { loadedMicros, weekOf } from './micros';
import { MIN_DAYS, type MicroLine } from '../rules/micros';
import type { Settings } from '../config/defaults';
import { bodyweightToday, type TrainingData } from './training';
import type { BodyData } from './body';
import { addDays, fmtDay } from '../lib/dates';
import { flagWeighIns, cleanAverage, trend } from '../rules/weight';
import { verdictFor, VERDICT_LABEL } from '../rules/recovery';
import { stallStatus } from '../rules/stats';
import { byExercise } from './stats';
import { cachedFood, type FoodData } from './food';
import { dayTotals, targetFor, onTarget } from '../rules/nutrition';
import { cycledTargetOn } from '../rules/food5';
import { adherence } from '../rules/target';
import { cachedBodyLog, type BodyLog } from './bodylog';
import { weekStart } from '../rules/stats';
import { median } from '../rules/checkin';
import { DAY_NAME as DAY } from '../lib/days';

const n1 = (x: number) => (Math.round(x * 100) / 100).toString();
const sgn = (x: number) => (x > 0 ? '+' : '') + x.toFixed(2);
const hm = (h: number) => `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export function weekText(t: TrainingData, b: BodyData | null, s: Settings, today: string, food: FoodData | null = cachedFood(), log: BodyLog | null = cachedBodyLog()): string {
  const from = addDays(today, -6);
  const L: string[] = [`My week ${fmtDay(from, false)} to ${fmtDay(today, false)} (from my gym app)`, ''];

  const sessions = t.sessions.filter((x) => x.date >= from && x.date <= today).sort((a, c) => a.date.localeCompare(c.date));
  L.push(`Training: ${sessions.length} session${sessions.length === 1 ? '' : 's'}`);
  const name = (id: string) => t.exercises.find((e) => e.id === id)?.name ?? 'Exercise';
  for (const x of sessions) {
    const mins = x.started_at && x.ended_at ? Math.round((Date.parse(x.ended_at) - Date.parse(x.started_at)) / 60000) : null;
    L.push(`- ${fmtDay(x.date, false)}, ${DAY[x.day_type] ?? x.day_type}${mins && mins > 0 && mins < 400 ? `, ${mins} min` : ''}${x.exclude_reason ? ` (not counted: ${x.exclude_reason})` : ''}`);
    const groups = new Map<string, string[]>();
    for (const st of t.sets.filter((y) => y.session_id === x.id).sort((p, q) => p.set_number - q.set_number)) {
      if (!groups.has(st.exercise_id)) groups.set(st.exercise_id, []);
      groups.get(st.exercise_id)!.push(`${n1(st.weight)}x${st.reps}`);
    }
    for (const [id, sets] of groups) L.push(`  ${name(id)}: ${sets.join(', ')}`);
  }

  const per = byExercise(t, s.training.sore);
  const flags: string[] = [];
  for (const ex of t.exercises.filter((e) => e.active)) {
    const st = stallStatus(ex, per.get(ex.id) ?? [], s.training.maxRepsForProjection, { windowDays: s.training.e1rmWindowDays, since: s.body.startDate, bw: bodyweightToday(t) });
    if (st.stalled) flags.push(`${ex.name}: stalled (${st.count} sessions without progress)`);
    else if (st.deload) flags.push(`${ex.name}: deload watch`);
    else if (st.count === 2) flags.push(`${ex.name}: 2 sessions without progress`);
  }

  if (b) {
    const fl = flagWeighIns(b.weighIns, b.trips, s.body);
    const avg = cleanAverage(fl, today, s.body), prev = cleanAverage(fl, addDays(today, -7), s.body);
    const tr = trend(fl, today);
    L.push('', 'Weight:');
    L.push(`- 7-day average ${avg.avg !== null ? n1(Math.round(avg.avg * 10) / 10) + ' kg' : 'none'} from ${avg.n} clean weigh-ins${avg.lowConfidence ? ' (low confidence)' : ''}${avg.avg !== null && prev.avg !== null ? `, ${sgn(avg.avg - prev.avg)} kg vs last week` : ''}`);
    if (tr) L.push(`- 14-day trend ${sgn(tr.perWeek)} kg/week (likely ${sgn(tr.low)} to ${sgn(tr.high)})`);
    const ws = fl.filter((w) => w.date >= from && w.date <= today);
    if (ws.length) L.push(`- Weigh-ins: ${ws.map((w) => `${fmtDay(w.date, false)} ${w.weight_kg.toFixed(1)}${w.flags.length ? ` (${w.flags.join(', ').replace(/_/g, ' ')})` : ''}`).join('; ')}`);

    L.push('', 'Recovery (each morning):');
    const ctx = { trips: b.trips, partyDates: b.partyDates };
    let short = 0;
    for (const r of b.recovery.filter((x) => x.date >= from && x.date <= today)) {
      const v = verdictFor(b.recovery, r.date, ctx, s.recovery);
      if (r.sleep_h !== null && r.sleep_h < s.recovery.shortSleepH) short++;
      const extra = [r.alcohol ? 'alcohol' : '', r.away ? 'away' : '', r.illness && r.illness !== 'none' ? r.illness.replace(/_/g, ' ') : '', r.soreness !== null ? `soreness ${r.soreness}/10` : ''].filter(Boolean).join(', ');
      L.push(`- ${fmtDay(r.date, false)}: sleep ${r.sleep_h !== null ? hm(r.sleep_h) : '?'}, HRV ${r.hrv_ms !== null ? Math.round(r.hrv_ms) : '?'}, resting HR ${r.resting_hr !== null ? Math.round(r.resting_hr) : '?'}, score ${v.score ?? '?'}, ${VERDICT_LABEL[v.verdict].toLowerCase()}${extra ? ` (${extra})` : ''}`);
    }
    if (short) flags.push(`Sleep under ${s.recovery.shortSleepH} h on ${short} morning${short === 1 ? '' : 's'}`);
    const month = today.slice(0, 7);
    flags.push(`Party days this month: ${b.partyDates.filter((x) => x.startsWith(month)).length} of ${s.lifestyle.partyDaysPerMonth}`);
  }

  if (food) {
    L.push('', 'Food (kcal, protein, net carbs, fat):');
    const byDate = new Map(food.days.map((x) => [x.date, x]));
    const rows = [];
    for (let d = from; d <= today; d = addDays(d, 1)) rows.push({ date: d, t: dayTotals(d, today, food.entries, byDate.get(d) ?? null, s.nutrition) });
    for (const r of rows) {
      if (r.t.status === 'empty') { L.push(`- ${fmtDay(r.date, false)}: nothing logged`); continue; }
      const o = onTarget(r.t, cycledTargetOn(r.date, food.targets, s.nutrition.cycling, t.sessions.map((q) => q.date)));
      const st = r.t.status === 'estimated' ? 'estimated' : r.t.status === 'partly' ? 'meals missing' : r.t.status === 'open' ? 'so far' : o ? 'on target' : 'off target';
      const macros = r.t.basis === 'estimate' ? `${Math.round(r.t.kcal)} kcal, ${Math.round(r.t.protein)} g P` : `${Math.round(r.t.kcal)} kcal, ${Math.round(r.t.protein)} P, ${Math.round(r.t.carbs)} C, ${Math.round(r.t.fat)} F`;
      L.push(`- ${fmtDay(r.date, false)}: ${macros}${r.t.alcohol_g ? `, ${Math.round(r.t.alcohol_g)} g alcohol` : ''} (${st})`);
    }
    const tg = targetFor(today, food.targets);
    const a = adherence(rows, (x) => cycledTargetOn(x, food.targets, s.nutrition.cycling, t.sessions.map((q) => q.date)));
    if (tg) L.push(`- Target ${tg.kcal} kcal (${tg.kcal_low}-${tg.kcal_high}), protein floor ${tg.protein_floor} g`);
    const mic = loadedMicros();
    if (mic) {
      const w = weekOf(mic, food, s, today, today);
      if (w.days.length >= MIN_DAYS) {
        const f = (l: MicroLine) => `${l.def.label} ${Math.round(l.pct! * 100)}%`;
        L.push(`- Vitamins, minerals, fatty acids (average of ${w.days.length} whole days against the EFSA reference, mostly estimated from similar foods): ${w.covered} of ${w.lines.length} covered${w.low.length ? `; low: ${w.low.map(f).join(', ')}` : ''}${w.near.length ? `; nearly there: ${w.near.map(f).join(', ')}` : ''}${w.high.length ? `; over the upper limit: ${w.high.map(f).join(', ')}` : ''}`);
      }
    }
    if (a.pct !== null) {
      L.push(`- Adherence: ${a.on} of ${a.n} days on target (${Math.round(a.pct * 100)}%)`);
      const pMiss = rows.filter((r) => tg && (r.t.status === 'logged') && r.t.protein < tg.protein_floor).length;
      if (pMiss) flags.push(`Protein under the floor on ${pMiss} logged day${pMiss === 1 ? '' : 's'}`);
    }
  }

  if (log?.ready) {
    const cardio = log.cardio.filter((c) => c.date >= from && c.date <= today);
    if (cardio.length) {
      L.push('', 'Cardio:');
      for (const c of cardio) {
        const iv = c.intervals.length ? `, intervals ${c.intervals.map((x) => `${x.watts ?? c.hard_watts ?? '?'} W peak ${x.peak_hr ?? '?'}${x.arm_help ? ' (arms)' : ''}`).join('; ')}` : '';
        L.push(`- ${fmtDay(c.date, false)}: ${c.kind}${c.minutes ? `, ${Math.round(c.minutes)} min` : ''}${iv}`);
      }
    }
    for (const c of log.checkins.filter((x) => x.date >= from && x.date <= today && !x.skipped)) {
      const m = log.measurements.filter((x) => x.checkin_id === c.id);
      const waist = median(m.filter((x) => x.site === 'waist').map((x) => x.value_cm));
      L.push('', `Check-in ${fmtDay(c.date, false)}: ${[waist !== null ? `waist ${waist} cm` : '', c.navy_bf !== null ? `Navy body fat ${c.navy_bf}%` : '', ...m.filter((x) => x.site !== 'waist' && x.reading === 1).map((x) => `${x.site.replace(/_/g, ' ')} ${x.value_cm}`)].filter(Boolean).join(', ')}`);
    }
    const acts = log.actions.filter((a) => a.week_start === weekStart(today)).sort((a, c) => a.position - c.position);
    if (acts.length) { L.push('', 'Actions this week:'); for (const a of acts) L.push(`- ${a.text}${a.done === true ? ' (done)' : a.done === false ? ' (not done)' : ''}`); }
  }

  L.push('', 'Flags:');
  L.push(...(flags.length ? flags.map((f) => `- ${f}`) : ['- none']));
  return L.join('\n');
}
