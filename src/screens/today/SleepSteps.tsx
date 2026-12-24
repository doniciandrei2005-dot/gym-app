// Today: last night's sleep (stage timeline, minutes per stage, bedtime against your usual, the last 7 nights)
// and steps (today so far, yesterday, the week against your goal).
import { Info } from '../ui';
import { useMemo } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { BodyData } from '../../data/body';
import type { BodyLog } from '../../data/bodylog';
import { useNight } from '../../data/sleep';
import { buildNight, bedtimeShift, eveningMinutes, type Stage } from '../../rules/sleep';
import { tonight } from '../../rules/bedtime';
import { stepsSummary } from '../../rules/cardio';
import { sri } from '../../rules/regularity';
import { addDays, localDate } from '../../lib/dates';
import { go, goStats } from '../../lib/route';

const hm = (min: number) => `${Math.floor(min / 60)}h${String(Math.round(min % 60)).padStart(2, '0')}`;
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const ROWS: { stage: Stage; label: string }[] = [
  { stage: 'awake', label: 'Awake' }, { stage: 'rem', label: 'REM' }, { stage: 'core', label: 'Core' }, { stage: 'deep', label: 'Deep' },
];
const ROW_OF: Record<Stage, number> = { awake: 0, rem: 1, core: 2, deep: 3, asleep: 2 };

/** Sleep regularity this week and your usual (mean of the 30 mornings before). */
function regularity(rec: BodyData['recovery'], today: string) {
  const now = sri(rec, today);
  if (now === null) return null;
  const xs = [...Array(30).keys()].map((i) => sri(rec, addDays(today, -1 - i))).filter((x): x is number => x !== null);
  return { now, usual: xs.length >= 7 ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null };
}

export function SleepCard({ d, s }: { d: BodyData; s: Settings }) {
  const today = localDate();
  const row = d.recovery.find((r) => r.date === today) ?? null;
  const samples = useNight(today, d.loadedAt);
  const night = useMemo(() => (samples ? buildNight(samples) : null), [samples]);
  // Bedtime against the median of the 14 nights before.
  const shift = useMemo(() => {
    const t = row?.sleep_start ? Date.parse(row.sleep_start) : night?.start;
    if (!t) return null;
    const earlier = d.recovery.filter((r) => r.date < today && r.date >= addDays(today, -14) && r.sleep_start).map((r) => eveningMinutes(Date.parse(r.sleep_start!)));
    return bedtimeShift(eveningMinutes(t), earlier);
  }, [d, night]);
  // Sleep debt over 7 nights (idea 31): tonight's bedtime moves earlier to pay back about a quarter of it, at most 1 h.
  const { debt, payback, bed: bedtime } = useMemo(() => tonight(d.recovery, today, s.recovery.sleepTargetH), [d, s]);
  const week = [...Array(7).keys()].map((i) => addDays(today, i - 6)).map((date) => ({ date, h: d.recovery.find((r) => r.date === date)?.sleep_h ?? null }));
  const reg = useMemo(() => regularity(d.recovery, today), [d]);
  const asleepMin = row?.sleep_h != null ? row.sleep_h * 60 : night?.asleepMin ?? null;
  if (asleepMin === null && !week.some((w) => w.h !== null)) return null;
  const goal = s.recovery.sleepTargetH;
  const span = night ? night.end - night.start : 0;
  const pct = (m: number) => (night && night.asleepMin ? Math.round((m / night.asleepMin) * 100) : 0);
  return (
    <section class="card sleep-card" onClick={() => goStats('Recovery')}>
      <div class="card-head">
        <h2 class="card-title">Sleep <Info>Typical for adults: deep 13 to 23% and REM 20 to 25% of the night.</Info></h2>
        <span class="muted small">{night ? `${clock(night.start)} to ${clock(night.end)}` : ''}</span>
      </div>
      <div class="sleep-top">
        <div class={'next-day' + (asleepMin !== null && asleepMin < s.recovery.shortSleepH * 60 ? ' warn-text' : '')}>{asleepMin !== null ? hm(asleepMin) : '–'}</div>
        <div class="muted small">asleep · goal {goal} h{shift !== null && Math.abs(shift) >= 20 ? ` · bedtime ${Math.abs(shift)} min ${shift > 0 ? 'later' : 'earlier'} than usual` : ''}</div>
      </div>
      {bedtime && <p class="bedtime-line">🌙 Tonight: in bed by <strong>{hhmm(bedtime.bed)}</strong> for {s.recovery.sleepTargetH} h{payback ? ` + ${payback} min` : ''} before your usual {hhmm(bedtime.wake)} wake-up</p>}
      {reg && <p class="muted small" style="margin:0.2rem 0 0">Regularity {reg.now}/100 this week{reg.usual !== null ? ` (usual ${reg.usual})` : ''}{reg.usual !== null && reg.now < reg.usual - 10 ? ': steadier bed and wake times help recovery' : ''}.</p>}
      {debt !== null && debt >= 1 && <p class="muted small" style="margin:0.2rem 0 0">Sleep debt {debt} h over the last 7 nights{payback ? ': a little earlier each night pays it back' : ''}.</p>}
      {night && night.staged && (
        <>
          <div class="hypno-wrap">
          <div class="hypno-labels" aria-hidden="true">{ROWS.map((r) => <span>{r.label}</span>)}</div>
          <svg class="hypno" viewBox="0 0 300 76" preserveAspectRatio="none" role="img"
            aria-label={`Sleep stages from ${clock(night.start)} to ${clock(night.end)}`}>
            {ROWS.map((_, i) => <line x1="0" x2="300" y1={i * 19 + 9} y2={i * 19 + 9} class="hypno-grid" />)}
            {night.segments.map((g) => (
              <rect x={((g.from - night.start) / span) * 300} width={Math.max(0.8, ((g.to - g.from) / span) * 300)}
                y={ROW_OF[g.stage] * 19 + 2} height="14" rx="2" class={'st-' + g.stage} />
            ))}
          </svg>
          </div>
          <div class="stage-list">
            {(['deep', 'rem', 'core', 'awake'] as Stage[]).map((st) => (
              <div class="stage"><span class={'dot st-' + st} /><span>{ROWS.find((r) => r.stage === st)!.label}</span>
                <strong>{hm(night.minutes[st])}</strong>{st !== 'awake' && <small class="muted"> {pct(night.minutes[st])}%</small>}</div>
            ))}
          </div>
        </>
      )}
      <div class="night-strip" aria-label="Sleep, last 7 nights">
        <div class="night-bars">
          {week.map((w) => (
            <span class="night-col" title={w.h !== null ? hm(w.h * 60) : 'no data'}>
              <span class={'night-bar' + (w.h !== null && w.h < s.recovery.shortSleepH ? ' short' : '')} style={{ height: `${w.h ? Math.min(100, (w.h / 10) * 100) : 0}%` }} />
            </span>
          ))}
          <span class="night-goal" style={{ bottom: `${(goal / 10) * 100}%` }} />
        </div>
        <div class="night-days">{week.map((w) => <small>{new Date(w.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'narrow' })}</small>)}</div>
      </div>
    </section>
  );
}

export function StepsCard({ log, s }: { log: BodyLog | null; s: Settings }) {
  if (!log?.steps?.length) return null;
  const today = localDate();
  const st = stepsSummary(log.steps, today, s.cardio.steps.dailyGoal);
  const yesterday = log.steps.find((x) => x.date === addDays(today, -1))?.steps ?? null;
  const now = st.today ?? 0;
  const fill = st.goal ? Math.min(100, (now / st.goal) * 100) : 0;
  const n = (x: number | null) => (x === null ? '–' : x.toLocaleString('en-GB'));
  return (
    <section class="card next" onClick={() => go('cardio')} style="flex-wrap:wrap">
      <div style="flex:1">
        <div class="muted small">Steps today, at the last sync</div>
        <div class="next-day">{n(st.today)}</div>
        {st.goal !== null && <div class="steps-bar" role="img" aria-label={`${Math.round(fill)}% of ${n(st.goal)}`}><span style={{ width: `${fill}%` }} /></div>}
        <div class="muted small">Yesterday {n(yesterday)} · 7-day average {n(st.avg7)}{st.goal !== null ? ` · goal ${n(st.goal)} (${st.daysAtGoal7} of 7 days)` : ''}</div>
      </div>
    </section>
  );
}
