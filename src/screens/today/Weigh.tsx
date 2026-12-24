// Morning weigh-in reminder on Today: a card with the weight box until you weigh in (or until noon by default).
import { useState } from 'preact/hooks';
import { save } from '../../data/outbox';
import type { BodyData } from '../../data/body';
import type { Settings } from '../../config/defaults';
import { localDate, fmtDay } from '../../lib/dates';
import { weighReminder } from '../../rules/todaycards';
import { AddWeighIn } from '../Body';

const SKIP = 'gym:weigh-skip';
const skippedOn = () => { try { return localStorage.getItem(SKIP); } catch { return null; } };

/** Is the weigh-in still open this morning? */
export function weighOpen(d: BodyData, s: Settings, now = new Date()): boolean {
  const today = localDate();
  return weighReminder({ hour: now.getHours(), weighedToday: d.weighIns.some((w) => w.date === today), untilHour: s.body.weighRemindUntilHour ?? 12, skippedToday: skippedOn() === today,
    onTrip: d.trips.some((t) => t.start_date <= today && t.end_date >= today) });
}

export function WeighCard({ d, s, update, onSkip }: { d: BodyData; s: Settings; update: (d: BodyData) => void; onSkip?: () => void }) {
  const today = localDate();
  const [skipped, setSkipped] = useState(false);
  if (skipped || !weighOpen(d, s)) return null;
  const last = d.weighIns.length ? [...d.weighIns].sort((a, b) => a.measured_at.localeCompare(b.measured_at))[d.weighIns.length - 1] : null;
  const skip = () => { try { localStorage.setItem(SKIP, today); } catch { /* private mode: hides until reload */ } setSkipped(true); onSkip?.(); };
  return (
    <section class="card weigh-card">
      <div class="muted small">Weigh-in</div>
      <div class="next-day">Step on the scale</div>
      <div class="muted small">After the toilet, before you eat or drink.{last ? ` Last: ${last.weight_kg.toFixed(1)} kg, ${fmtDay(last.date).replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase())}.` : ''}</div>
      <AddWeighIn quick={false} onAdd={(row) => { save('weigh_ins', row); update({ ...d, weighIns: [...d.weighIns, row] }); }} />
      <button class="link weigh-skip" onClick={skip}>Not today</button>
    </section>
  );
}
