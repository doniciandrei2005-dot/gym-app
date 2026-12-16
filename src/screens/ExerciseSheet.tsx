// One page per exercise: records, the e1RM chart over all sessions and the last sessions' sets.
import { useMemo } from 'preact/hooks';
import type { TrainingData } from '../data/training';
import { historyFor } from '../data/training';
import { byExercise } from '../data/stats';
import { exerciseRecords, series } from '../rules/stats';
import { fmtDay } from '../lib/dates';
import { Sheet } from './ui';
import { cuesFor } from '../data/cues';
import { LineChart } from './stats/charts';
import type { Settings } from '../config/defaults';

const DAY_LABEL: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };
const fmt = (n: number) => (Math.round(n * 100) / 100).toString();

export function ExerciseSheet({ d, s, exerciseId, bw, onClose }: { d: TrainingData; s: Settings; exerciseId: string; bw: number | null; onClose: () => void }) {
  const ex = d.exercises.find((e) => e.id === exerciseId);
  const sessions = useMemo(() => byExercise(d).get(exerciseId) ?? [], [d, exerciseId]);
  const maxReps = s.training.maxRepsForProjection;
  const rec = useMemo(() => (ex ? exerciseRecords(ex, sessions, maxReps, bw) : null), [ex, sessions, bw]);
  const pts = useMemo(() => (ex ? series(ex, sessions, maxReps, bw) : []), [ex, sessions, bw]);
  if (!ex || !rec) return null;
  const cues = cuesFor(ex.name);
  const hist = historyFor(d, exerciseId).filter((x) => x.sets.length);
  const muscles = [ex.muscle, ...(ex.secondary_muscles ?? [])].filter(Boolean).map((m) => s.muscles[m!] ?? m).join(', ');
  return (
    <Sheet full title={ex.name} onClose={onClose}>
      <p class="muted small" style="margin-top:0">{[muscles, `${ex.rep_min} to ${ex.rep_max} reps`, rec.first ? `since ${fmtDay(rec.first, false)}` : null].filter(Boolean).join(' · ')}</p>
      {ex.note && <p class="ex-note">📝 {ex.note}</p>}
      {cues && (
        <div class="cues">
          <p><strong>How</strong> {cues.how}</p>
          <p><strong>Watch for</strong> {cues.avoid}</p>
        </div>
      )}
      {rec.best ? (
        <div class="records-grid">
          <div class="rec"><span class="muted tiny">Best set (e1RM)</span><strong>{fmt(rec.best.weight)} × {rec.best.reps}</strong><small class="muted">{Math.round(rec.best.e1rm)} kg · {fmtDay(rec.best.date, false)}</small></div>
          {rec.heaviest && <div class="rec"><span class="muted tiny">Heaviest</span><strong>{fmt(rec.heaviest.weight)} × {rec.heaviest.reps}</strong><small class="muted">{fmtDay(rec.heaviest.date, false)}</small></div>}
          {rec.mostReps && <div class="rec"><span class="muted tiny">Most reps</span><strong>{fmt(rec.mostReps.weight)} × {rec.mostReps.reps}</strong><small class="muted">{fmtDay(rec.mostReps.date, false)}</small></div>}
          <div class="rec"><span class="muted tiny">Done</span><strong>{rec.sessions} sessions</strong><small class="muted">{rec.sets} working sets</small></div>
        </div>
      ) : <p class="muted">No history yet. Your records show up after the first session.</p>}
      {pts.length > 1 && (
        <>
          <h3 class="sheet-sub">Estimated 1-rep max</h3>
          <LineChart label={`${ex.name} estimated 1-rep max`} unit="kg" fmt={(v) => v.toFixed(1)}
            dots={pts.map((p) => ({ date: p.date, y: p.value, hollow: !p.counted, note: p.counted ? undefined : 'not counted' }))} />
        </>
      )}
      {hist.length > 0 && <h3 class="sheet-sub">Last sessions</h3>}
      {[...hist].reverse().slice(0, 10).map((x) => (
        <div class="past-ex">
          <div class="past-name">{fmtDay(x.date)} <span class="muted small">{DAY_LABEL[x.day_type] ?? x.day_type}</span></div>
          <div class="past-sets">{x.sets.map((st) => <span>{fmt(st.weight)} kg × {st.reps}</span>)}</div>
        </div>
      ))}
      {hist.length > 10 && <p class="hint">{hist.length - 10} older sessions are in the chart above.</p>}
    </Sheet>
  );
}
