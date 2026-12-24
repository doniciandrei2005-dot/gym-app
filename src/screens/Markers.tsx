// Body › Health markers: waist ÷ height, FFMI and strength ÷ body weight (links body, tape and training).
import { useMemo } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import type { BodyData } from '../data/body';
import { useBodyLog } from '../data/bodylog';
import { useTraining } from '../data/training';
import { byExercise } from '../data/stats';
import { localDate } from '../lib/dates';
import { median } from '../rules/checkin';
import { flagWeighIns, cleanAverage } from '../rules/weight';
import { series } from '../rules/stats';
import { waistToHeight, ffmi } from '../rules/links';
import { movementOf } from '../data/library';

const COMPOUND = ['horizontal_press', 'incline_press', 'vertical_press', 'vertical_pull', 'horizontal_row', 'squat', 'hinge', 'lunge'];

export function Markers({ s, b }: { s: Settings; b: BodyData }) {
  const [log] = useBodyLog();
  const [t] = useTraining(10 * 60_000);
  const today = localDate();
  const bw = useMemo(() => cleanAverage(flagWeighIns(b.weighIns, b.trips, s.body), today, s.body).avg, [b, s]);
  const h = s.body.checkin.heightCm;
  const tape = log?.ready ? [...log.checkins].filter((c) => !c.skipped).reverse() : [];
  const waistOf = (id: string) => median(log!.measurements.filter((m) => m.checkin_id === id && m.site === 'waist').map((m) => m.value_cm));
  const withWaist = tape.find((c) => waistOf(c.id) !== null) ?? null;
  const waist = withWaist ? waistOf(withWaist.id) : null;
  const withBf = tape.find((c) => c.navy_bf !== null && c.weight_kg !== null) ?? null;
  const lean = withBf ? Math.round(withBf.weight_kg! * (1 - withBf.navy_bf! / 100) * 10) / 10 : null;
  const lifts = useMemo(() => {
    if (!t || !bw) return [];
    const per = byExercise(t, s.training.sore);
    // The strongest lift of each big compound pattern (isolation and machine-only moves say little here).
    const best = new Map<string, { name: string; e: number }>();
    for (const e of t.exercises.filter((x) => x.active && x.loading !== 'assisted')) {
      const mv = movementOf(e);
      if (!mv || !COMPOUND.includes(mv)) continue;
      const pts = series(e, (per.get(e.id) ?? []).filter((x) => x.date >= addDays90(today)), s.training.maxRepsForProjection, bw);
      const v = pts.length ? Math.max(...pts.slice(-3).map((p) => p.value)) : 0;
      if (v > (best.get(mv)?.e ?? 0)) best.set(mv, { name: e.name, e: v });
    }
    return [...best.values()].sort((a, c) => c.e - a.e).slice(0, 4);
  }, [t, bw, s]);
  if (!h && !lifts.length) return null;
  const r = h && waist ? waistToHeight(waist, h) : null;
  return (
    <section class="card">
      <h2 class="card-title">Health markers</h2>
      <div class="facts">
        <div class="fact"><span>Waist ÷ height</span><strong class={r === null ? '' : r < s.tips.whtrMax ? 'ok-text' : 'warn-text'}>{r !== null ? r.toFixed(2) : '–'}</strong><small>keep under {s.tips.whtrMax}</small></div>
        <div class="fact"><span>FFMI</span><strong>{h && lean ? ffmi(lean, h) : '–'}</strong><small>{lean ? `lean mass ${lean} kg` : 'needs a full tape'}</small></div>
        {lifts.map((l) => <div class="fact"><span>{l.name}</span><strong>{(l.e / bw!).toFixed(2)}×</strong><small>body weight (e1RM {Math.round(l.e)} kg)</small></div>)}
      </div>
      {!h && <p class="hint">Add your height in Settings › Your numbers › Body for waist ÷ height and FFMI.</p>}
      {lifts.length > 0 && <p class="hint">Best e1RM of each big lift over the last 90 days. Machine numbers depend on the machine, so compare with yourself, not with charts.</p>}
      <p class="hint">More in Tips › Watch, with the studies behind each number.</p>
    </section>
  );
}
const addDays90 = (today: string) => new Date(Date.parse(today + 'T12:00:00Z') - 90 * 864e5).toISOString().slice(0, 10);
