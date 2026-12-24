// Plan next week (idea 101): Monday to Sunday on one screen. Rest days, party days and trips are yours; the lifting
// rotation, the rides, the check-in and each day's calories follow.
import { useMemo, useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { BodyData } from '../../data/body';
import type { TrainingData } from '../../data/training';
import type { BodyLog } from '../../data/bodylog';
import { cachedFood } from '../../data/food';
import { daysAhead, cardioPlanFor } from '../../data/cardioplan';
import { sessionsPerWeek } from '../../data/cycling';
import { save, softDelete } from '../../data/outbox';
import { saveSettings } from '../../lib/settings';
import { cycledTarget } from '../../rules/food5';
import { targetFor } from '../../rules/nutrition';
import { currentDue, dueDates } from '../../rules/checkin';
import { weekStart } from '../../rules/stats';
import { addDays, fmtDay, localDate, uuid } from '../../lib/dates';
import { supabase } from '../../lib/supabase';
import { Sheet } from '../ui';

const DAY: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs' };

/** Takes a party day back: the row is found by its date (the phone's copy, else the database). */
async function removeParty(date: string) {
  const local = cachedFood()?.parties.find((p) => p.date === date)?.id;
  const id = local ?? (await supabase!.from('party_days').select('id').eq('date', date).is('deleted_at', null).limit(1)).data?.[0]?.id;
  if (id) softDelete('party_days', id);
}

export function PlanWeek({ s, t, b, log, update, onRest, onClose }: {
  s: Settings; t: TrainingData; b: BodyData; log: BodyLog | null; update: (d: BodyData) => void; onRest: (days: string[]) => void; onClose: () => void;
}) {
  const today = localDate(), monday = addDays(weekStart(today), 7), sunday = addDays(monday, 6);
  const [rest, setRest] = useState(s.training.plannedRest ?? []);
  // Party days added here this time: their ids, so a second tap takes the same row back.
  const [mine, setMine] = useState<Record<string, string>>({});
  const [trip, setTrip] = useState<{ a: string; b: string; place: string } | null>(null);
  const [err, setErr] = useState('');
  const s2 = useMemo(() => ({ ...s, training: { ...s.training, plannedRest: rest } }), [s, rest]);
  const due = log?.ready ? [currentDue(today, log.checkins, s.body)?.date, ...dueDates(s.body, sunday)].find((d) => !!d && d >= monday && d <= sunday) ?? null : null;
  const days = useMemo(() => daysAhead(s2, t, b, 15, rest, b.partyDates, due).filter((d) => d.date >= monday && d.date <= sunday), [s2, t, b, rest, due]);
  const rides = useMemo(() => new Map((cardioPlanFor(s2, t, b, log, 1)?.days ?? []).map((d) => [d.date, d.ride])), [s2, t, b, log]);
  const targets = useMemo(() => cachedFood()?.targets ?? [], []);
  const kcal = (date: string, train: boolean) => {
    const g = targetFor(date, targets), c = s.nutrition.cycling;
    return !g ? null : c?.on && c.plus ? cycledTarget(g, train, c.plus, sessionsPerWeek(t)).kcal : g.kcal;
  };
  const store = (change: Record<string, unknown>) => saveSettings({ training: change }).then(() => setErr('')).catch(() => setErr('Not saved: no connection.'));
  const toggleRest = (date: string) => {
    const next = rest.includes(date) ? rest.filter((d) => d !== date) : [...rest, date].sort();
    setRest(next); onRest(next); store({ plannedRest: next.filter((d) => d >= addDays(today, -14)) });
  };
  const toggleParty = (date: string) => {
    if (b.partyDates.includes(date)) {
      if (mine[date]) softDelete('party_days', mine[date]); else removeParty(date).catch(() => setErr('Not saved: no connection.'));
      update({ ...b, partyDates: b.partyDates.filter((d) => d !== date) });
    } else {
      const id = uuid();
      save('party_days', { id, date }); setMine({ ...mine, [date]: id });
      update({ ...b, partyDates: [...b.partyDates, date] });
    }
  };
  const n = days.filter((d) => d.kind === 'train').length, parties = days.filter((d) => d.notes.includes('party')).length;
  const month = (sunday.slice(0, 7)), inMonth = b.partyDates.filter((d) => d.startsWith(month)).length;
  return (
    <Sheet full title={`Week of ${fmtDay(monday, false)}`} onClose={onClose} closeLabel="Not now">
      <div class="facts">
        <div class="fact"><span>Lifting</span><strong>{n} session{n === 1 ? '' : 's'}</strong></div>
        <div class="fact"><span>Cardio</span><strong>{rides.size} ride{rides.size === 1 ? '' : 's'}</strong><small>{[...rides.values()].includes('hard') ? '1 hard' : rides.size ? 'easy' : 'none fits'}</small></div>
      </div>
      <p class="hint">Tap a session to make it a rest day, or a rest day you set to train again.</p>
      <ul class="plan-week">
        {days.map((d) => {
          const party = b.partyDates.includes(d.date), ride = rides.get(d.date), k = kcal(d.date, d.kind === 'train');
          const auto = d.kind === 'rest' && !rest.includes(d.date);
          return (
            <li>
              <span class="pw-day"><strong>{fmtDay(d.date, false).split(' ')[0]}</strong><small class="muted">{fmtDay(d.date, false).split(' ').slice(1).join(' ')}</small></span>
              <button class={'pw-kind ' + d.kind} disabled={d.kind === 'away' || auto} aria-pressed={d.kind === 'rest'} onClick={() => toggleRest(d.date)}>{d.kind === 'train' ? DAY[d.day!] ?? d.day : d.kind === 'away' ? 'Away' : 'Rest'}</button>
              <span class="pw-notes small">{[ride === 'hard' ? '4x4 ride' : ride === 'easy' ? 'Easy ride' : '', d.notes.includes('check-in') ? 'Check-in' : '', k ? `${k.toLocaleString('en-GB')} kcal` : ''].filter(Boolean).join(' · ')}</span>
              <button class={'pw-party' + (party ? ' on' : '')} aria-pressed={party} aria-label={`Party on ${fmtDay(d.date, false)}`} onClick={() => toggleParty(d.date)}>🎉</button>
            </li>
          );
        })}
      </ul>
      {parties > 0 && <p class={'small' + (inMonth > s.lifestyle.partyDaysPerMonth ? ' warn-text' : ' muted')}>{inMonth} of {s.lifestyle.partyDaysPerMonth} party days in {new Date(sunday + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long' })}.</p>}
      {trip ? (
        <div class="form">
          <div class="row-gap">
            <label>From<input type="date" value={trip.a} onInput={(e) => setTrip({ ...trip, a: (e.target as HTMLInputElement).value })} /></label>
            <label>To<input type="date" value={trip.b} onInput={(e) => setTrip({ ...trip, b: (e.target as HTMLInputElement).value })} /></label>
          </div>
          <label>Where (optional)<input type="text" value={trip.place} onInput={(e) => setTrip({ ...trip, place: (e.target as HTMLInputElement).value })} /></label>
          <button class="secondary" disabled={!trip.a || !trip.b || trip.b < trip.a} onClick={() => {
            const row = { id: uuid(), start_date: trip.a, end_date: trip.b, place: trip.place || null };
            save('trips', row); update({ ...b, trips: [...b.trips, row] }); setTrip(null);
          }}>Save trip</button>
        </div>
      ) : <button class="link" onClick={() => setTrip({ a: monday, b: addDays(monday, 1), place: '' })}>Going away?</button>}
      {err && <p class="note">{err}</p>}
      <button class="primary" onClick={() => { store({ weekPlanned: monday }); onClose(); }}>Looks good</button>
    </Sheet>
  );
}
