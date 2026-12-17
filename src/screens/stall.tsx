// Exercise sheet extras (round 5): why a lift stalled (58) and when you'll reach the next round number (59).
import { useMemo } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import type { TrainingData } from '../data/training';
import { useBody } from '../data/body';
import { useFood } from '../data/food';
import { verdictFor } from '../rules/recovery';
import { dayTotals, completeDay } from '../rules/nutrition';
import { whyStalled, stallSplit, trendPerWeek, whenHit } from '../rules/stall5';
import { addDays, localDate, fmtDay } from '../lib/dates';

const r1 = (v: number) => (Math.round(v * 10) / 10).toString();

export function StallBox({ d, s, exerciseId, pts }: { d: TrainingData; s: Settings; exerciseId: string; pts: { date: string; value: number; counted: boolean }[] }) {
  const [body] = useBody();
  const [food] = useFood();
  const today = localDate();
  const counted = useMemo(() => pts.filter((p) => p.counted), [pts]);
  // Sessions since the last new best.
  const stallCount = useMemo(() => {
    let best = -Infinity, at = -1;
    counted.forEach((p, i) => { if (p.value > best + 0.01) { best = p.value; at = i; } });
    return at < 0 ? 0 : counted.length - 1 - at;
  }, [counted]);
  const stalled = stallCount >= s.training.stall.sessionsWithoutProgress;
  const factors = useMemo(() => {
    if (!stalled) return [];
    const { stall, progress } = stallSplit(counted.map((p) => ({ date: p.date, e1rm: p.value })), stallCount);
    const ctx = body ? { trips: body.trips, partyDates: body.partyDates } : null;
    const kcal = new Map<string, { k: number; p: number } | null>();
    const totals = (date: string) => {
      if (!food) return null;
      if (!kcal.has(date)) { const x = dayTotals(date, today, food.entries, food.days.find((q) => q.date === date) ?? null, s.nutrition); kcal.set(date, completeDay(x) && x.kcal > 0 ? { k: x.kcal, p: x.protein } : null); }
      return kcal.get(date) ?? null;
    };
    // Food: mean of the 3 days before; sleep and score: that morning; sets: the 7 days before; gap: days since the last outing.
    const prior = (date: string, f: (x: string) => number | null) => { const v = [1, 2, 3].map((k) => f(addDays(date, -k))).filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const dates = counted.map((p) => p.date);
    const sessIds = (from: string, to: string) => new Set(d.sessions.filter((x) => x.date >= from && x.date < to).map((x) => x.id));
    const muscle = d.exercises.find((e) => e.id === exerciseId)?.muscle;
    const exMuscle = new Map(d.exercises.map((e) => [e.id, e.muscle]));
    return whyStalled(stall, progress, [
      { key: 'sleep', label: 'Sleep the night before', unit: 'h', scale: 0.4, at: (x) => body?.recovery.find((r) => r.date === x)?.sleep_h ?? null },
      { key: 'score', label: 'Recovery score that morning', unit: '', scale: 6, at: (x) => body && ctx ? verdictFor(body.recovery, x, ctx, s.recovery).score : null },
      { key: 'kcal', label: 'Calories, 3 days before', unit: 'kcal', scale: 150, at: (x) => prior(x, (q) => totals(q)?.k ?? null) },
      { key: 'protein', label: 'Protein, 3 days before', unit: 'g', scale: 20, at: (x) => prior(x, (q) => totals(q)?.p ?? null) },
      { key: 'sets', label: `${muscle ? (s.muscles[muscle] ?? muscle) : 'Muscle'} sets, week before`, unit: 'sets', scale: 3, at: (x) => { const ids = sessIds(addDays(x, -7), x); return d.sets.filter((z) => ids.has(z.session_id) && exMuscle.get(z.exercise_id) === muscle).length; } },
      { key: 'gap', label: 'Days since the last time', unit: 'days', scale: 1.5, at: (x) => { const i = dates.indexOf(x); return i > 0 ? Math.round((Date.parse(x) - Date.parse(dates[i - 1])) / 864e5) : null; } },
    ]);
  }, [stalled, counted, stallCount, body, food, d, s]);
  const per = useMemo(() => trendPerWeek(counted.map((p) => ({ date: p.date, value: p.value }))), [counted]);
  const last = counted[counted.length - 1];
  const hits = last && !stalled ? whenHit(last.value, per, today, last.value >= 100 ? 5 : 2.5) : null;
  if (!stalled && !hits) return null;
  return (
    <div class="rest-box stall-box">
      {stalled && (
        <>
          <p style="margin:0"><strong>No new best in {stallCount} sessions.</strong></p>
          {factors.length ? (
            <ul class="why-list">
              {factors.map((f) => (
                <li>{f.label}: <strong>{r1(f.stall)}{f.unit && f.unit !== 'h' ? ` ${f.unit}` : f.unit}</strong> while stuck vs {r1(f.progress)}{f.unit && f.unit !== 'h' ? ` ${f.unit}` : f.unit} when it was going up.</li>
              ))}
            </ul>
          ) : <p class="small muted" style="margin:0.2rem 0 0">Sleep, food, volume and rest days look the same as when it was going up, so it is more likely the program: try a different rep range, or swap the lift for a few weeks.</p>}
          {factors.length > 0 && <p class="hint" style="margin:0.2rem 0 0">Averages of the sessions while stuck vs the ones that set a new best. A pattern, not proof.</p>}
        </>
      )}
      {hits && (
        <p class="small" style="margin:0">At your pace of the last 8 weeks (+{r1(per!)} kg e1RM a week): {hits.map((h) => <><strong>{h.target} kg</strong> around {fmtDay(h.date, false)}</>).reduce((a, b) => <>{a}, then {b}</>)}.</p>
      )}
    </div>
  );
}
