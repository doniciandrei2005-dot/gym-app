// One page per exercise: records, the e1RM chart over all sessions and the last sessions' sets.
import { useMemo, useState } from 'preact/hooks';
import { save } from '../data/outbox';
import { storeCache } from '../data/training';
import { restPairs, bestRest, dropOff, effortLabel } from '../rules/rest';
import type { TrainingData } from '../data/training';
import { historyFor } from '../data/training';
import { byExercise } from '../data/stats';
import { exerciseRecords, series } from '../rules/stats';
import { fmtDay } from '../lib/dates';
import { Info, Sheet } from './ui';
import { cuesFor } from '../data/cues';
import { muscleShares, pct } from '../rules/synergists';
import { LineChart } from './stats/charts';
import { SoreBox } from './sore';
import { StallBox } from './stall';
import { ExerciseFigure } from './stats/figure';
import type { Settings } from '../config/defaults';

const DAY_LABEL: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };
const fmt = (n: number) => (Math.round(n * 100) / 100).toString();

export function ExerciseSheet({ d, s, exerciseId, bw, onClose }: { d: TrainingData; s: Settings; exerciseId: string; bw: number | null; onClose: () => void }) {
  const ex = d.exercises.find((e) => e.id === exerciseId);
  const sessions = useMemo(() => byExercise(d, s.training.sore).get(exerciseId) ?? [], [d, exerciseId]);
  const maxReps = s.training.maxRepsForProjection;
  const rec = useMemo(() => (ex ? exerciseRecords(ex, sessions, maxReps, bw) : null), [ex, sessions, bw]);
  const pts = useMemo(() => (ex ? series(ex, sessions, maxReps, bw) : []), [ex, sessions, bw]);
  // Your best rest (idea 46) and rep drop-off (idea 47).
  const rest = useMemo(() => bestRest(restPairs(d.sets, exerciseId)), [d, exerciseId]);
  const [restNow, setRestNow] = useState(ex?.rest_seconds ?? null);
  const drops = useMemo(() => (byExercise(d, s.training.sore).get(exerciseId) ?? []).slice(-6).map((x) => dropOff(x.sets)).filter((v): v is number => v !== null), [d, exerciseId]);
  const drop = drops.length >= 2 ? drops.reduce((a, b) => a + b, 0) / drops.length : null;
  if (!ex || !rec) return null;
  const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  const useRest = (sec: number) => { ex.rest_seconds = sec; save('exercises', { ...ex }); storeCache(d); setRestNow(sec); };
  const cues = cuesFor(ex.name);
  const hist = historyFor(d, exerciseId).filter((x) => x.sets.length);
  const shares = muscleShares(ex);
  const label = (m: string) => s.muscles[m] ?? m;
  const helpers = shares.filter(([m]) => m !== ex.muscle);
  return (
    <Sheet full title={ex.name} onClose={onClose}>
      <div class="muscle-split">
        <p><span class="muted tiny">Primary</span> <strong>{ex.muscle ? label(ex.muscle) : 'Not set'}</strong></p>
        {helpers.length > 0 && (
          <p><span class="muted tiny">Secondary</span> {helpers.map(([m, w], i) => <span>{i ? ', ' : ''}{label(m)} <span class="muted">{pct(w)}</span></span>)} <Info>Each set counts as that share of a set for the secondary muscle, in weekly sets and recovery. Shares come from muscle growth and EMG studies; 50% where no study measured it.</Info></p>
        )}
        {shares.length > 0 && <ExerciseFigure primary={ex.muscle ? [ex.muscle] : []} secondary={helpers} labels={s.muscles} />}
      </div>
      <p class="muted small" style="margin-top:0">{[`${ex.rep_min} to ${ex.rep_max} reps`, rec.first ? `since ${fmtDay(rec.first, false)}` : null].filter(Boolean).join(' · ')}</p>
      <SoreBox d={d} s={s} ex={ex} />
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
      {(rest || drop !== null) && (
        <div class="rest-box">
          {rest && (
            <>
              <p style="margin:0"><strong>Your best rest: {mmss(rest.seconds)}</strong> <span class="muted small">from {rest.pairs} back-to-back sets</span></p>
              <div class="rest-bands">
                {rest.bands.map((b) => (
                  <span class={b.from <= rest.seconds && rest.seconds < b.to + 1 ? 'on' : ''}>{mmss(b.from)}{b.to === 480 ? '+' : `–${mmss(b.to)}`}<strong>{Math.round(b.kept * 100)}%</strong><small class="muted">n {b.n}</small></span>
                ))}
              </div>
              <p class="hint" style="margin:0.2rem 0 0">Reps kept on the next set at the same weight. Resting longer than {mmss(rest.seconds)} hasn't given you more.</p>
              {restNow !== rest.seconds && <button class="small-btn" style="margin-top:0.3rem" onClick={() => useRest(rest.seconds)}>Use {mmss(rest.seconds)} for this exercise{restNow ? ` (now ${mmss(restNow)})` : ''}</button>}
            </>
          )}
          {drop !== null && <p style="margin:0.4rem 0 0" class="small">Rep drop-off, last {drops.length} sessions: <strong>{Math.round(drop * 100)}%</strong> <span class="muted">({effortLabel(drop)})</span></p>}
        </div>
      )}
      <StallBox d={d} s={s} exerciseId={exerciseId} pts={pts} />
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
          <div class="past-name">{fmtDay(x.date)} <span class="muted small">{DAY_LABEL[x.day_type] ?? x.day_type}{(() => { const v = dropOff(x.sets); return v === null ? '' : ` · drop-off ${Math.round(v * 100)}%`; })()}</span></div>
          <div class="past-sets">{x.sets.map((st) => <span>{fmt(st.weight)} kg × {st.reps}</span>)}</div>
        </div>
      ))}
      {hist.length > 10 && <p class="hint">{hist.length - 10} older sessions are in the chart above.</p>}
    </Sheet>
  );
}
