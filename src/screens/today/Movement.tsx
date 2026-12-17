// Today: movement so far (active energy, exercise, distance, flights, stand hours) against your 30-day average,
// the fitness trend (VO2 max, heart rate recovery, walking HR over 4 weeks) and the night's breathing,
// wrist temperature and blood oxygen. All from Health Auto Export's daily numbers.
import { useMemo } from 'preact/hooks';
import type { BodyData } from '../../data/body';
import { movement, fitnessTrend, bodyComposition, hrrRating, type Direction } from '../../rules/fitness';
import { localDate } from '../../lib/dates';

const fmt = (x: number | null, unit: string) =>
  x === null ? '–' : `${x >= 100 ? Math.round(x).toLocaleString('en-GB') : x >= 10 ? Math.round(x) : x.toFixed(1)}${unit ? ' ' + unit : ''}`;
const WORD: Record<Direction, string> = { better: 'improving', steady: 'steady', worse: 'slipping' };
const ARROW: Record<Direction, string> = { better: '↑', steady: '→', worse: '↓' };

export function MovementCard({ d }: { d: BodyData }) {
  const today = localDate();
  const rows = d.daily ?? [];
  const move = useMemo(() => movement(rows, today), [d]);
  const fit = useMemo(() => fitnessTrend(rows, today), [d]);
  const body = useMemo(() => bodyComposition(rows), [d]);
  const night = d.recovery.find((r) => r.date === today) ?? null;
  const hrr = useMemo(() => rows.filter((r) => r.metric === 'cardio_recovery').sort((a, b) => a.date.localeCompare(b.date)).pop() ?? null, [d]);
  if (!move.length && !fit.items.length && !body.fat && !night?.resp_rate) return null;
  return (
    <section class="card">
      <div class="card-head">
        <h2 class="card-title">Movement and fitness</h2>
        {fit.overall && <span class="muted small">Fitness {WORD[fit.overall]} {ARROW[fit.overall]}</span>}
      </div>
      {move.length > 0 && (
        <div class="tiles">
          {move.map((m) => (
            <div class="tile">
              <div class="tile-label">{m.label}</div>
              <div class="tile-value">{fmt(m.today, '')}{m.unit && <small> {m.unit}</small>}</div>
              <div class={'tile-hint ' + (m.today === null || m.avg30 === null ? '' : m.today >= m.avg30 ? 'ok' : '')}>
                {m.avg30 !== null ? `avg ${fmt(m.avg30, '')}` : ''}
              </div>
            </div>
          ))}
        </div>
      )}
      {fit.items.length > 0 && (
        <div class="muted small" style="margin-top:0.5rem">
          {fit.items.map((x) => (
            <div>{x.label}: {fmt(x.now, x.unit)} {ARROW[x.dir]} (4 weeks before {fmt(x.before, '')}){x.key === 'cardio_recovery' ? `, ${hrrRating(x.now).label}` : ''}</div>
          ))}
        </div>
      )}
      {hrr && !fit.items.some((x) => x.key === 'cardio_recovery') && (
        <div class="muted small" style="margin-top:0.4rem">Heart rate recovery: {Math.round(hrr.value)} bpm in the first minute, {hrrRating(hrr.value).label}</div>
      )}
      {(night?.resp_rate || night?.wrist_temp || night?.spo2) && (
        <p class="muted small" style="margin:0.4rem 0 0">
          Last night: {[night.resp_rate ? `breathing ${night.resp_rate.toFixed(1)}/min` : '',
            night.spo2 ? `blood oxygen ${Math.round(night.spo2)}%` : '',
            night.wrist_temp ? `wrist ${night.wrist_temp.toFixed(1)} °C` : ''].filter(Boolean).join(' · ')}
        </p>
      )}
      {(body.fat || body.lean) && (
        <p class="muted small" style="margin:0.2rem 0 0">
          Body: {[body.fat ? `fat ${body.fat.value.toFixed(1)}%` : '', body.lean ? `lean mass ${body.lean.value.toFixed(1)} kg` : ''].filter(Boolean).join(' · ')}
        </p>
      )}
    </section>
  );
}
