import { checkSchedule } from '../rules/target';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { useBody, dayId, runHealthSync, type BodyData, type RecoveryRow } from '../data/body';
import { useTraining } from '../data/training';
import { useActive } from '../data/session';
import { suggestedDay } from '../data/plan';
import { save } from '../data/outbox';
import { verdictFor, type Verdict } from '../rules/recovery';
import { flagWeighIns, cleanAverage } from '../rules/weight';
import { minutesPerSet } from '../rules/estimate';
import { localDate, fmtDay } from '../lib/dates';
import { go } from '../lib/route';
import type { Settings } from '../config/defaults';
import { ScoreBar, scoreColor } from './ScoreBar';
import { Loading } from './ui';
import { useFood, saveDay, type FoodData } from '../data/food';
import { dayTotals, targetFor, creatineStreak } from '../rules/nutrition';
import { useBodyLog, type BodyLog } from '../data/bodylog';
import { useGame } from '../data/game';
import { GameCard, CheckinReveal, setIconBadge } from './Game';
import { currentDue } from '../rules/checkin';
import { suggest4x4, nextWatts } from '../rules/cardio';
import { SleepCard, StepsCard } from './today/SleepSteps';
import { rhrRising } from '../rules/links';

const DAY_LABEL: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };
const HEADLINE: Record<Verdict, string> = {
  train: 'Good to train', train_excluded: 'Train, not counted for stalls', reduce: 'Go lighter today', rest: 'Rest today', unknown: 'Waiting for last night',
};
const hm = (h: number) => `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;

export function Today() {
  const s = useSettings();
  const [d, err, update] = useBody();
  if (!s || !d) return <Loading err={err} />;
  return <TodayView d={d} s={s} err={err} update={update} />;
}

function TodayView({ d, s, err, update }: { d: BodyData; s: Settings; err: string; update: (d: BodyData) => void }) {
  const today = localDate();
  const ctx = { trips: d.trips, partyDates: d.partyDates };
  const v = useMemo(() => verdictFor(d.recovery, today, ctx, s.recovery), [d, s]);
  const row = d.recovery.find((r) => r.date === today) ?? null;
  const [more, setMore] = useState(false);
  const flagged = useMemo(() => flagWeighIns(d.weighIns, d.trips, s.body), [d, s]);
  const avg = cleanAverage(flagged, today, s.body);
  const weighedToday = d.weighIns.some((w) => w.date === today);
  const [t] = useTraining(10 * 60_000);
  const active = useActive();
  const next = t ? suggestedDay(t, s) : null;
  const headline = HEADLINE[v.verdict];
  const doneToday = t ? t.sessions.filter((x) => x.date === today) : [];
  const setsToday = t ? t.sets.filter((x) => doneToday.some((y) => y.id === x.session_id)).length : 0;
  const plannedSets = t && next ? t.slots.filter((x) => x.day_type === next.dayType && !x.backup_for).reduce((n, x) => n + x.sets, 0) : 0;
  const pace = t ? minutesPerSet(t.sessions, t.sets) : null;
  const parties = d.partyDates.filter((x) => x.startsWith(today.slice(0, 7))).length;
  const allowed = s.lifestyle.partyDaysPerMonth;
  const tooMany = next && next.inARow >= s.training.maxSessionsInARow;
  // Loaded once here and shared by the cards below.
  const [f, , updateFood] = useFood();
  const [log] = useBodyLog();
  const game = useGame(s, t, d, f, log);
  useEffect(() => { if (!s.game.enabled) setIconBadge(0); }, [s.game.enabled]);
  const rhrUp = useMemo(() => rhrRising(d.recovery, today, v.normal.restingHr, s.tips), [d, v, s]);

  return (
    <>
      {err && <p class="muted small-left">{err}</p>}
      {game && s.game.enabled && <GameCard g={game} />}
      <CheckinReveal s={s} log={log} />
      <section class={'card hero v-' + v.verdict}>
        <div class="hero-top">
          <h2 class="hero-title">{headline}</h2>
          <span class="hero-score" style={{ color: scoreColor(v.score, s.recovery.scoreCentre) }}>{v.score ?? '–'}</span>
        </div>
        <ScoreBar score={v.score} centre={s.recovery.scoreCentre} />
        {v.reasons[0] && <p class="hero-reason">{v.reasons[0]}</p>}
        {v.reasons.length > 1 && (more
          ? v.reasons.slice(1).map((r) => <p class="hero-reason muted">{r}</p>)
          : <button class="link inline" onClick={() => setMore(true)}>{v.reasons.length - 1} more note{v.reasons.length > 2 ? 's' : ''}</button>)}
        {row && (
          <div class="tiles">
            <Tile label="Sleep" value={row.sleep_h !== null ? hm(row.sleep_h) : '–'} hint={`goal ${s.recovery.sleepTargetH}h`} good={row.sleep_h === null ? null : row.sleep_h >= s.recovery.shortSleepH} />
            <Tile label="HRV" value={row.hrv_ms !== null ? `${Math.round(row.hrv_ms)}` : '–'} unit="ms" hint={v.normal.hrv ? `normal ${Math.round(v.normal.hrv)}` : ''} good={row.hrv_ms === null || !v.normal.hrv || v.hrvIgnored ? null : row.hrv_ms >= v.normal.hrv * 0.9} />
            <Tile label="Resting HR" value={row.resting_hr !== null ? `${Math.round(row.resting_hr)}` : '–'} unit="bpm" hint={v.normal.restingHr ? `normal ${Math.round(v.normal.restingHr)}` : ''} good={row.resting_hr === null || !v.normal.restingHr ? null : row.resting_hr <= v.normal.restingHr + 2} />
          </div>
        )}
        {v.verdict === 'unknown' ? (
          <button class="secondary" onClick={() => runHealthSync(s.health.shortcutName)}>Update now</button>
        ) : (
          <div class="hero-foot">
            <span class="muted small">Updated {new Date(d.loadedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
            <button class="small-btn" onClick={() => runHealthSync(s.health.shortcutName)}>Update now</button>
          </div>
        )}
      </section>

      <SleepCard d={d} s={s} />

      {active ? (
        <section class="card next train-card" onClick={() => go('train')}>
          <div>
            <div class="muted small">Session in progress</div>
            <div class="next-day">{DAY_LABEL[active.dayType] ?? active.dayType}</div>
            <div class="muted small">{active.items.filter((i) => i.logged.length >= i.plan.length || i.stoppedForPain).length} of {active.items.length} exercises done</div>
          </div>
          <button class="primary pill">Continue</button>
        </section>
      ) : doneToday.length > 0 ? (
        <section class="card next" onClick={() => go('train')}>
          <div>
            <div class="muted small">Trained today</div>
            <div class="next-day">{doneToday.map((x) => DAY_LABEL[x.day_type] ?? x.day_type).join(' + ')} done</div>
            <div class="muted small">{setsToday} working sets{next ? `. Next: ${DAY_LABEL[next.dayType] ?? next.dayType}` : ''}</div>
          </div>
          <span class="ok-text" aria-hidden="true">✓</span>
        </section>
      ) : next && (
        <section class="card next train-card" onClick={() => go('train')}>
          <div>
            <div class="muted small">{v.verdict === 'rest' ? 'Next session (rest is advised)' : 'Next session'}</div>
            <div class="next-day">{DAY_LABEL[next.dayType] ?? next.dayType}</div>
            <div class="muted small">{pace !== null && plannedSets ? `About ${Math.round(pace * plannedSets)} min` : ''}{tooMany ? `${pace !== null ? '. ' : ''}${next.inARow} days in a row, a rest day is due` : ''}</div>
          </div>
          <button class="primary pill">{v.verdict === 'rest' ? 'Plan' : 'Start'}</button>
        </section>
      )}

      <CheckIn d={d} row={row} update={update} ask={rhrUp && (v.score ?? 100) < s.recovery.restScoreBelow + 10 ? rhrUp : null} normal={v.normal.restingHr} />
      <CheckinDue s={s} log={log} />
      <CardioCard s={s} log={log} verdict={v.verdict} lifted={!!t?.sessions.some((x) => x.date === today)} nextDay={next?.dayType ?? null} />
      <FoodCard s={s} f={f} update={updateFood} />
      <StepsCard log={log} s={s} />


      <section class="card next" onClick={() => go('body')}>
        <div>
          <div class="muted small">Weight, 7-day average</div>
          <div class={avg.lowConfidence ? 'next-day muted' : 'next-day'}>{avg.avg !== null ? `${avg.avg.toFixed(1)} kg` : '–'}</div>
          <div class="muted small">{weighedToday ? 'Weighed in today' : 'Not weighed in yet today'}{avg.lowConfidence ? '. Few clean readings this week' : ''}</div>
        </div>
        <div class={'party ' + (parties > allowed ? 'bad' : parties === allowed ? 'warn-text' : 'muted')}>
          <strong>{parties}/{allowed}</strong><span class="small">party days</span>
        </div>
      </section>
    </>
  );
}

function Tile({ label, value, unit, hint, good }: { label: string; value: string; unit?: string; hint: string; good: boolean | null }) {
  return (
    <div class="tile">
      <div class="tile-label">{label}</div>
      <div class="tile-value">{value}{unit && <small> {unit}</small>}</div>
      <div class={'tile-hint ' + (good === null ? '' : good ? 'ok' : 'off')}>{hint}</div>
    </div>
  );
}

const ILL = [['none', 'Fine'], ['cold_above_neck', 'Cold'], ['fever_aches_chest', 'Fever']] as const;

/** One-tap morning check-in: every tap saves straight away. */
function CheckIn({ d, row, update, ask, normal }: { d: BodyData; row: RecoveryRow | null; update: (d: BodyData) => void; ask: number[] | null; normal: number | null }) {
  async function set(changes: Partial<RecoveryRow>) {
    const date = localDate();
    const id = row?.id ?? (await dayId(d.userId, date));
    const base: RecoveryRow = row ?? { id, date, sleep_h: null, hrv_ms: null, resting_hr: null, alcohol: null, away: null, illness: null, soreness: null };
    const next = { ...base, ...changes };
    save('recovery_days', { id, date, alcohol: next.alcohol, away: next.away, illness: next.illness, soreness: next.soreness });
    update({ ...d, recovery: [...d.recovery.filter((r) => r.date !== date), next].sort((a, b) => a.date.localeCompare(b.date)) });
  }
  const ill = row?.illness ?? 'none';
  const sore = row?.soreness ?? null;
  return (
    <section class="card">
      <h2 class="card-title">This morning</h2>
      {ask && (!row?.illness || row.illness === 'none') && (
        <p class="note">Resting HR has been high for {ask.length} mornings ({ask.join(', ')} bpm, normal {normal !== null ? Math.round(normal) : '–'}). Feeling ill? Mark it below.</p>
      )}
      <div class="toggles">
        <button class={row?.alcohol ? 'toggle on' : 'toggle'} aria-pressed={!!row?.alcohol} onClick={() => set({ alcohol: !row?.alcohol })}>Drank last night</button>
        <button class={row?.away ? 'toggle on' : 'toggle'} aria-pressed={!!row?.away} onClick={() => set({ away: !row?.away })}>Slept away</button>
      </div>
      <div class="segmented" role="group" aria-label="How do you feel">
        {ILL.map(([k, l]) => <button class={ill === k ? 'seg on' : 'seg'} aria-pressed={ill === k} onClick={() => set({ illness: k })}>{l}</button>)}
      </div>
      <div class="sore">
        <span>Soreness</span>
        <input type="range" min={0} max={10} step={1} value={sore ?? 0} onChange={(e) => set({ soreness: Number((e.target as HTMLInputElement).value) })} aria-label="Soreness from 0 to 10" />
        <strong>{sore === null ? <span class="muted small">not set</span> : sore}</strong>
      </div>
    </section>
  );
}

/** Calories and protein left today, and the creatine tick with its streak. */
function FoodCard({ s, f, update }: { s: Settings; f: FoodData | null; update: (d: FoodData) => void }) {
  if (!f) return null;
  const today = localDate();
  const day = f.days.find((x) => x.date === today) ?? null;
  const t = dayTotals(today, today, f.entries, day, s.nutrition);
  const target = targetFor(today, f.targets);
  const streak = creatineStreak(today, f.days);
  const took = !!day?.creatine;
  const kcalLeft = target ? target.kcal - t.kcal : null;
  const pLeft = target ? Math.max(0, Math.ceil(target.protein_floor - t.protein)) : null;
  return (
    <section class="card next" style="flex-wrap:wrap">
      <div onClick={() => go('food')}>
        <div class="muted small">Food today</div>
        <div class="next-day">{kcalLeft === null ? `${Math.round(t.kcal)} kcal` : kcalLeft >= 0 ? `${kcalLeft.toLocaleString('en-GB')} kcal left` : `${(-kcalLeft).toLocaleString('en-GB')} kcal over`}</div>
        <div class="muted small">{pLeft === null ? '' : pLeft > 0 ? `${pLeft} g protein to go` : 'Protein floor reached'}</div>
      </div>
      <button class={took ? 'toggle on' : 'toggle'} aria-pressed={took} onClick={async () => update(await saveDay(f, today, { creatine: !took }))}>
        {took ? 'Creatine taken' : 'Creatine'}{streak > 1 ? ` · ${streak} days` : ''}
      </button>
      {checkSchedule(today, s.nutrition.targetCheck, f.targets)?.open && (
        <button class="link" style="width:100%;text-align:left" onClick={() => go('stats')}>Target check ready: see Stats › Food</button>
      )}
    </section>
  );
}

/** Reminder for the 14-day tape and photo check-in: from 2 days before, on the day, and while late. */
function CheckinDue({ s, log }: { s: Settings; log: BodyLog | null }) {
  if (!log?.ready) return null;
  const due = currentDue(localDate(), log.checkins, s.body);
  if (!due || !['soon', 'today', 'late'].includes(due.state)) return null;
  const text = due.state === 'today' ? 'Check-in today' : due.state === 'late' ? `Check-in was due ${fmtDay(due.date, false)}` : `Check-in on ${fmtDay(due.date, false)}`;
  return (
    <section class={'card next' + (due.state === 'late' ? ' warn-card' : '')} onClick={() => go('body')}>
      <div>
        <div class="muted small">Tape and photos</div>
        <div class="next-day">{text}</div>
        <div class="muted small">Morning, fasted, after the toilet{due.state === 'late' ? `. Counts as skipped after ${s.body.checkin.skipAfterDaysLate} days` : ''}</div>
      </div>
      <button class="primary pill">Open</button>
    </section>
  );
}

/** The weekly 4x4, shown only on a good day for it (see rules/cardio suggest4x4). */
function CardioCard({ s, log, verdict, lifted, nextDay }: { s: Settings; log: BodyLog | null; verdict: string; lifted: boolean; nextDay: string | null }) {
  if (!log?.ready) return null;
  const today = localDate();
  const fb = s.cardio.fourByFour;
  const sug = suggest4x4({ today, verdict, liftedToday: lifted, nextDay, cardio: log.cardio, fb });
  const w = nextWatts(log.cardio, fb).watts;
  if (!sug.show || w === null) return null;
  return (
    <section class="card next" onClick={() => go('cardio')}>
      <div>
        <div class="muted small">Cardio</div>
        <div class="next-day">4x4 at {w} W</div>
        <div class="muted small">{sug.text}</div>
      </div>
      <button class="primary pill">Open</button>
    </section>
  );
}
