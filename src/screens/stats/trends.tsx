// Charts > Trends: every number the app tracks in one list, each with a small line, where it is now, the change over
// 4 weeks and its trend per week. Tap one for the full chart (zoom to 7, 30, 90 days or all).
import { useMemo, useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import { bodyweightToday, type TrainingData } from '../../data/training';
import type { BodyData } from '../../data/body';
import { useBodyLog, siteValues } from '../../data/bodylog';
import { useFood } from '../../data/food';
import { byExercise } from '../../data/stats';
import { series, weekStart } from '../../rules/stats';
import { flagWeighIns, cleanAverage } from '../../rules/weight';
import { verdictFor } from '../../rules/recovery';
import { dayTotals } from '../../rules/nutrition';
import { linFit, trendText } from '../../rules/trendline';
import { addDays, localDate } from '../../lib/dates';
import { LineChart, BarChart } from './charts';
import { Sheet } from '../ui';

interface Metric { key: string; group: string; label: string; unit: string; pts: { date: string; y: number }[]; fmt: (v: number) => string; bars?: boolean; good: 1 | -1 | 0; hint: string }

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** Rolling mean over the `n` days up to each date that has a value (needs 3 values in the window). */
function rolling(daily: { date: string; y: number }[], n = 7) {
  const s = [...daily].sort((a, b) => a.date.localeCompare(b.date));
  return s.map((p) => { const w = s.filter((q) => q.date <= p.date && q.date > addDays(p.date, -n)).map((q) => q.y); return w.length >= 3 ? { date: p.date, y: avg(w) } : null; })
    .filter((x): x is { date: string; y: number } => !!x);
}
const r1 = (v: number) => v.toFixed(1), r0 = (v: number) => Math.round(v).toLocaleString('en-GB');

export function Trends({ s, t, b }: { s: Settings; t: TrainingData; b: BodyData | null }) {
  const [log] = useBodyLog();
  const [f] = useFood();
  const [open, setOpen] = useState<Metric | null>(null);
  const today = localDate();
  const metrics = useMemo(() => {
    const out: Metric[] = [];
    const add = (m: Metric) => { if (m.pts.length >= 2) out.push(m); };
    // Body
    if (b) {
      const fl = flagWeighIns(b.weighIns, b.trips, s.body);
      add({ key: 'weight', group: 'Body', label: 'Weight, 7-day average', unit: 'kg', fmt: r1, good: 0, hint: 'Clean weigh-ins only (after trips and salty days left out).',
        pts: [...new Set(fl.map((w) => w.date))].sort().map((d) => ({ date: d, y: cleanAverage(fl, d, s.body).avg })).filter((p): p is { date: string; y: number } => p.y !== null) });
    }
    if (log?.ready) {
      const cs = log.checkins.filter((c) => !c.skipped).sort((a, b) => a.date.localeCompare(b.date));
      add({ key: 'waist', group: 'Body', label: 'Waist', unit: 'cm', fmt: r1, good: -1, hint: 'From check-ins (median of the readings).',
        pts: cs.map((c) => ({ date: c.date, y: siteValues(log.measurements, c.id).get('waist') })).filter((p): p is { date: string; y: number } => p.y !== undefined) });
      add({ key: 'bf', group: 'Body', label: 'Body fat (tape)', unit: '%', fmt: r1, good: -1, hint: 'Navy formula from the check-ins.',
        pts: cs.filter((c) => c.navy_bf !== null).map((c) => ({ date: c.date, y: c.navy_bf! })) });
    }
    // Training
    const per = byExercise(t);
    const lifts = t.exercises.filter((e) => e.active && (per.get(e.id)?.length ?? 0) >= 6);
    const byWeek = new Map<string, number[]>();
    const bw = bodyweightToday(t);
    for (const ex of lifts) {
      const ps = series(ex, per.get(ex.id) ?? [], s.training.maxRepsForProjection, bw).filter((p) => p.counted);
      if (ps.length < 4) continue;
      const base = avg(ps.slice(0, 3).map((p) => p.value));
      for (const p of ps) { const w = weekStart(p.date); byWeek.set(w, [...(byWeek.get(w) ?? []), (p.value / base) * 100]); }
    }
    add({ key: 'strength', group: 'Training', label: 'Strength index', unit: '', fmt: r1, good: 1, hint: `Average e1RM of ${lifts.length} lifts, each against its own first sessions (100 = where you started).`,
      pts: [...byWeek].filter(([, v]) => v.length >= 2).map(([w, v]) => ({ date: w, y: avg(v) })).sort((a, b) => a.date.localeCompare(b.date)) });
    const weeks = [...Array(16).keys()].map((i) => addDays(weekStart(today), -7 * (15 - i)));
    const sessWeek = (w: string) => t.sessions.filter((x) => x.date >= w && x.date <= addDays(w, 6));
    add({ key: 'sets', group: 'Training', label: 'Working sets a week', unit: 'sets', fmt: r0, bars: true, good: 0, hint: 'All working sets logged per week. The trend leaves out the week in progress.',
      pts: weeks.map((w) => { const ids = new Set(sessWeek(w).map((x) => x.id)); return { date: w, y: t.sets.filter((z) => ids.has(z.session_id)).length }; }) });
    add({ key: 'sessions', group: 'Training', label: 'Sessions a week', unit: '', fmt: r0, bars: true, good: 0, hint: 'Lifting sessions per week.',
      pts: weeks.map((w) => ({ date: w, y: sessWeek(w).length })) });
    // Food
    if (f) {
      const dates = [...new Set([...f.entries.map((e) => e.date), ...f.days.map((d) => d.date)])].filter((d) => d < today).sort();
      const tot = dates.map((d) => ({ d, x: dayTotals(d, today, f.entries, f.days.find((q) => q.date === d) ?? null, s.nutrition) })).filter((r) => r.x.kcal > 300);
      add({ key: 'kcal', group: 'Food', label: 'Calories, 7-day average', unit: 'kcal', fmt: r0, good: 0, hint: 'Logged and estimated days (today left out until it is over).',
        pts: rolling(tot.map((r) => ({ date: r.d, y: r.x.kcal }))) });
      add({ key: 'protein', group: 'Food', label: 'Protein, 7-day average', unit: 'g', fmt: r0, good: 1, hint: 'Grams a day.',
        pts: rolling(tot.map((r) => ({ date: r.d, y: r.x.protein }))) });
    }
    // Recovery
    if (b) {
      const ctx = { trips: b.trips, partyDates: b.partyDates };
      const rec = b.recovery.filter((r) => r.date >= addDays(today, -180));
      add({ key: 'score', group: 'Recovery', label: 'Recovery score, 7-day average', unit: '', fmt: r0, good: 1, hint: 'Your morning score.',
        pts: rolling(rec.map((r) => ({ date: r.date, y: verdictFor(b.recovery, r.date, ctx, s.recovery).score })).filter((p): p is { date: string; y: number } => p.y !== null)) });
      add({ key: 'sleep', group: 'Recovery', label: 'Sleep, 7-night average', unit: 'h', fmt: (v) => `${Math.floor(v)}h${String(Math.round((v % 1) * 60)).padStart(2, '0')}`, good: 1, hint: `Goal ${s.recovery.sleepTargetH} h.`,
        pts: rolling(rec.filter((r) => r.sleep_h !== null).map((r) => ({ date: r.date, y: r.sleep_h! }))) });
      add({ key: 'hrv', group: 'Recovery', label: 'HRV, 7-day average', unit: 'ms', fmt: r0, good: 1, hint: 'Higher is usually better recovered.',
        pts: rolling(rec.filter((r) => r.hrv_ms !== null).map((r) => ({ date: r.date, y: r.hrv_ms! }))) });
      add({ key: 'rhr', group: 'Recovery', label: 'Resting HR, 7-day average', unit: 'bpm', fmt: r1, good: -1, hint: 'Lower is usually fitter and better recovered.',
        pts: rolling(rec.filter((r) => r.resting_hr !== null).map((r) => ({ date: r.date, y: r.resting_hr! }))) });
    }
    // Cardio and steps
    if (log?.ready) {
      add({ key: 'steps', group: 'Cardio', label: 'Steps, 7-day average', unit: 'steps', fmt: r0, good: 1, hint: 'From Health.',
        pts: rolling((log.steps ?? []).filter((x) => x.date < today).map((x) => ({ date: x.date, y: x.steps }))) });
      add({ key: 'cardio', group: 'Cardio', label: 'Cardio minutes a week', unit: 'min', fmt: r0, bars: true, good: 1, hint: 'Logged cardio.',
        pts: weeks.map((w) => ({ date: w, y: log.cardio.filter((c) => c.date >= w && c.date <= addDays(w, 6)).reduce((a, c) => a + (c.minutes ?? 0), 0) })) });
      add({ key: 'vo2', group: 'Cardio', label: 'VO2max', unit: 'mL/kg/min', fmt: r1, good: 1, hint: 'From your Watch.',
        pts: log.vo2.map((x) => ({ date: x.date, y: x.value })) });
    }
    return out;
  }, [s, t, b, log, f]);

  const groups = [...new Set(metrics.map((m) => m.group))];
  return (
    <>
      {groups.map((g) => (
        <section class="card">
          <h2 class="card-title">{g}</h2>
          {metrics.filter((m) => m.group === g).map((m) => <TrendRow m={m} onOpen={() => setOpen(m)} />)}
        </section>
      ))}
      <p class="hint center-text">Trend per week from a straight line over the last 12 weeks. Tap a row for its chart.</p>
      {open && (
        <Sheet full title={open.label} onClose={() => setOpen(null)}>
          {open.bars
            ? <BarChart label={open.label} unit={open.unit} fmt={open.fmt} height={220} bars={open.pts.map((p) => ({ date: p.date, y: p.y, cls: 'neutral' }))} />
            : <LineChart label={open.label} unit={open.unit} fmt={open.fmt} height={220} dots={open.pts} />}
          <p class="hint">{open.hint}</p>
        </Sheet>
      )}
    </>
  );
}

function TrendRow({ m, onOpen }: { m: Metric; onOpen: () => void }) {
  const today = localDate();
  // Weekly bars: the week in progress is partial, so trend and change use full weeks only.
  const full = m.bars ? m.pts.filter((p) => p.date <= addDays(today, -7)) : m.pts;
  const recent = full.filter((p) => p.date >= addDays(today, -84));
  const fit = linFit(recent);
  const vals = m.pts.map((p) => p.y).sort((a, b) => a - b);
  const tt = trendText(fit, m.unit === 'steps' || m.unit === 'kcal' ? '' : m.unit, m.fmt, (vals[Math.floor(vals.length / 2)] || 1) * 0.02);
  const last = full[full.length - 1] ?? m.pts[m.pts.length - 1];
  const ago = [...full].reverse().find((p) => p.date <= addDays(last.date, -28));
  const ch = ago ? last.y - ago.y : null;
  const dir = fit && tt !== 'flat' && tt !== 'no clear trend' ? Math.sign(fit.perWeek) : 0;
  const tone = !dir || !m.good ? '' : dir === m.good ? ' ok-text' : ' warn-text';
  return (
    <button class="trend-row" onClick={onOpen} aria-label={`${m.label}: now ${m.fmt(last.y)} ${m.unit}, trend ${tt ?? 'unknown'}. Open chart`}>
      <span class="trend-name">{m.label}<small class="muted">{ch !== null ? `${ch > 0 ? '+' : ch < 0 ? '−' : '±'}${m.fmt(Math.abs(ch))} in 4 weeks` : 'under 4 weeks of data'}</small></span>
      <Spark pts={recent.length >= 2 ? recent : full.length >= 2 ? full : m.pts} fit={fit} bars={m.bars} />
      <span class="trend-now"><strong>{m.fmt(last.y)}</strong>{m.bars && <small class="muted">last week</small>}<small class={'muted' + tone}>{tt ?? ''}</small></span>
    </button>
  );
}

function Spark({ pts, fit, bars }: { pts: { date: string; y: number }[]; fit: ReturnType<typeof linFit>; bars?: boolean }) {
  const W = 84, H = 30;
  const ys = pts.map((p) => p.y), lo = bars ? 0 : Math.min(...ys), hi = Math.max(...ys);
  const t0 = Date.parse(pts[0].date), t1 = Date.parse(pts[pts.length - 1].date);
  const sx = (d: string) => 2 + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (W - 4);
  const sy = (v: number) => 2 + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (H - 4);
  return (
    <svg class="spark" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {bars
        ? pts.map((p) => <rect x={sx(p.date) - 1.5} width="3" y={sy(p.y)} height={Math.max(0.5, H - 2 - sy(p.y))} rx="1" class="spark-bar" />)
        : <path class="spark-line" d={'M' + pts.map((p) => `${sx(p.date).toFixed(1)},${sy(p.y).toFixed(1)}`).join('L')} />}
      {fit && <line class="spark-trend" x1={sx(pts[0].date)} x2={sx(pts[pts.length - 1].date)} y1={sy(fit.at(pts[0].date))} y2={sy(fit.at(pts[pts.length - 1].date))} />}
    </svg>
  );
}
