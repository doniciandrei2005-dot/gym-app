// The week ahead (idea 70): which day type comes when, rest days, trips, party days and the next check-in.
// Tap a day to mark it as rest (or back to training); the plan and calorie cycling follow.
import { useMemo, useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { BodyData } from '../../data/body';
import type { TrainingData } from '../../data/training';
import type { BodyLog } from '../../data/bodylog';
import { saveSettings } from '../../lib/settings';
import { daysAhead, rideDays } from '../../data/cardioplan';
import { PlanWeek } from './PlanWeek';
import { Info } from '../ui';
import { currentDue } from '../../rules/checkin';
import { addDays, localDate } from '../../lib/dates';

const SHORT: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function Outlook({ s, t, b, log, update, onPlanned }: { s: Settings; t: TrainingData | null; b: BodyData; log: BodyLog | null; update: (d: BodyData) => void; onPlanned?: () => void }) {
  const today = localDate();
  const [rest, setRest] = useState<string[]>(() => (s.training.plannedRest ?? []).filter((d) => d >= today));
  const [err, setErr] = useState('');
  const [plan, setPlan] = useState(false);
  const { days, rides } = useMemo(() => {
    if (!t) return { days: null, rides: null };
    const due = log?.ready ? currentDue(today, log.checkins, s.body) : null;
    return {
      days: daysAhead(s, t, b, 7, rest, b.partyDates, due && due.date >= today ? due.date : null),
      rides: rideDays({ ...s, training: { ...s.training, plannedRest: rest } }, t, b, log),
    };
  }, [t, s, b, log, rest]);
  if (!days) return null;
  const toggle = (date: string) => {
    const next = rest.includes(date) ? rest.filter((d) => d !== date) : [...rest, date].sort();
    setRest(next); setErr('');
    // Past planned rest days stay saved (last 2 weeks): Train uses them so a planned rest never counts as missed.
    const past = (s.training.plannedRest ?? []).filter((d) => d < today && d >= addDays(today, -14));
    saveSettings({ training: { plannedRest: [...past, ...next] } }).catch(() => setErr('Not saved: no connection.'));
  };
  const ride = (d: string) => rides?.get(d);
  const trainDays = days.filter((d) => d.kind === 'train').length;
  return (
    <section class="card outlook">
      <div class="card-head">
        <h2 class="card-title">Next 7 days <Info>Tap a day to make it a rest day; the rotation moves along.{s.nutrition.cycling?.on ? ' Calorie cycling follows it.' : ''} 4x4 is the hard ride, 🚲 an easy one, 🎉 a party day, 📏 a check-in.</Info></h2>
        <span class="muted small">{trainDays} training day{trainDays === 1 ? '' : 's'}</span>
      </div>
      <div class="outlook-row">
        {days.map((d, i) => {
          const wd = WD[new Date(d.date + 'T12:00:00').getDay()];
          const canTap = !(i === 0 && d.day === 'done') && d.kind !== 'away';
          return (
            <button class={`od ${d.kind}${d.day === 'done' ? ' done' : ''}${rest.includes(d.date) ? ' marked' : ''}`} disabled={!canTap}
              onClick={() => toggle(d.date)} aria-label={`${i === 0 ? 'Today' : wd}: ${d.kind === 'train' ? (d.day === 'done' ? 'trained' : SHORT[d.day!] ?? d.day) : d.kind}${ride(d.date) ? `, ${ride(d.date) === 'hard' ? 'hard ride' : ride(d.date) === 'easy' ? 'easy ride' : 'ride done'}` : ''}${d.notes.length ? ', ' + d.notes.join(', ') : ''}. Tap to ${rest.includes(d.date) ? 'train' : 'rest'}`}>
              <span class="od-wd">{i === 0 ? 'Today' : wd}</span>
              <span class="od-kind">{d.kind === 'train' ? (d.day === 'done' ? '✓' : SHORT[d.day!] ?? d.day) : d.kind === 'away' ? 'Away' : 'Rest'}</span>
              <span class={'od-ride' + (ride(d.date) === 'hard' ? ' hard' : '')}>{ride(d.date) === 'hard' ? '4x4' : ride(d.date) === 'easy' ? '🚲' : ride(d.date) === 'done' ? '🚲✓' : ''}</span>
              <span class="od-notes">{d.notes.map((n) => n === 'party' ? '🎉' : '📏').join('')}</span>
            </button>
          );
        })}
      </div>
      <button class="link center-link" onClick={() => setPlan(true)}>Plan next week</button>
      {plan && t && <PlanWeek s={{ ...s, training: { ...s.training, plannedRest: [...(s.training.plannedRest ?? []).filter((d) => d < today), ...rest] } }} t={t} b={b} log={log} update={update} onRest={(r) => setRest(r.filter((d) => d >= today))} onClose={() => { setPlan(false); onPlanned?.(); }} />}
      {err && <p class="note">{err}</p>}
    </section>
  );
}
