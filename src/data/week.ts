// "Copy my week": a plain-text summary of the last 7 days to paste into a chat. No AI runs in the app.
import type { Settings } from '../config/defaults';
import { bodyweightToday, type TrainingData } from './training';
import type { BodyData } from './body';
import { addDays, fmtDay } from '../lib/dates';
import { flagWeighIns, cleanAverage, trend } from '../rules/weight';
import { verdictFor, VERDICT_LABEL } from '../rules/recovery';
import { stallStatus } from '../rules/stats';
import { byExercise } from './stats';

const DAY: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };
const n1 = (x: number) => (Math.round(x * 100) / 100).toString();
const sgn = (x: number) => (x > 0 ? '+' : '') + x.toFixed(2);
const hm = (h: number) => `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export function weekText(t: TrainingData, b: BodyData | null, s: Settings, today: string): string {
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

  const per = byExercise(t);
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

  L.push('', 'Flags:');
  L.push(...(flags.length ? flags.map((f) => `- ${f}`) : ['- none']));
  return L.join('\n');
}
