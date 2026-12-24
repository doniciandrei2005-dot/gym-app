// After "Stop this exercise" (idea 148): where and how bad, then leave out the lifts that load that spot.
import { useState } from 'preact/hooks';
import { Sheet, Switch } from './ui';
import type { TrainingData } from '../data/training';
import type { Injury } from '../data/coachday';
import { injuredBy } from '../data/coachday';
import { saveInjury } from '../data/coach';
import { affected, areasFor, painInjury, PAIN_SEVERE, type Area } from '../rules/pain';
import { localDate, uuid } from '../lib/dates';

const SIDES = [['left', 'Left'], ['right', 'Right'], ['both', 'Both']] as const;

export function PainSheet({ d, exerciseId, injuries, onSaved, onClose }: { d: TrainingData; exerciseId: string; injuries: Injury[]; onSaved: (i: Injury) => void; onClose: () => void }) {
  const ex = d.exercises.find((e) => e.id === exerciseId)!;
  const [area, setArea] = useState<Area | null>(null);
  const [side, setSide] = useState<Injury['side']>(null);
  const [pain, setPain] = useState<number | null>(null);
  const [keep, setKeep] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const program = [...new Set(d.slots.map((x) => x.exercise_id))].flatMap((id) => d.exercises.find((e) => e.id === id) ?? []);
  const spots = areasFor(ex);
  const list = area ? affected(area, ex, program) : [];
  const old = area ? injuries.find((i) => i.status === 'active' && i.area.toLowerCase() === area.label.toLowerCase()) ?? null : null;
  const out = list.filter((e) => !keep.includes(e.id));
  return (
    <Sheet title="What hurts?" onClose={onClose} closeLabel="Skip">
      <div class="chips" role="group" aria-label="Where it hurts">
        {(all ? spots : spots.slice(0, 5)).map((a) => <button class={'chip' + (area === a ? ' on' : '')} aria-pressed={area === a} onClick={() => { setArea(a); setKeep([]); }}>{a.label}</button>)}
        {!all && <button class="chip" onClick={() => setAll(true)}>Somewhere else</button>}
      </div>
      {area && (
        <>
          <div class="segmented" role="group" aria-label="Side" style="margin-top:0.75rem">
            {SIDES.map(([k, l]) => <button class={side === k ? 'seg on' : 'seg'} aria-pressed={side === k} onClick={() => setSide(side === k ? null : k)}>{l}</button>)}
          </div>
          <p class="list-head">How bad? 0 none, 10 worst</p>
          <div class="pain-row" role="group" aria-label="Pain from 0 to 10">
            {[...Array(11).keys()].map((n) => <button class={'pain-btn' + (pain === n ? ' on' : '')} aria-pressed={pain === n} onClick={() => setPain(n)}>{n}</button>)}
          </div>
        </>
      )}
      {area && pain !== null && (
        <>
          {pain >= PAIN_SEVERE && <p class="bad-text small">That is a lot. Don't train it; have a doctor or physio look at it.</p>}
          <p class="list-head">Leave out until it's pain-free</p>
          <p class="hint">Lifts that usually load that spot. Switch off the ones that don't hurt.</p>
          {list.map((e) => <Switch label={e.name} checked={!keep.includes(e.id)} onChange={(on) => setKeep(on ? keep.filter((x) => x !== e.id) : [...keep, e.id])}
            hint={injuredBy(e, injuries) ? 'Already left out' : undefined} />)}
          <button class="primary" style="margin-top:0.75rem" disabled={!out.length} onClick={() => {
            const i = painInjury({ id: uuid(), area, side, pain, date: localDate(), leaveOut: out, offered: list, old });
            saveInjury(i); onSaved(i);
          }}>Leave out {out.length} lift{out.length === 1 ? '' : 's'}</button>
          <button class="link" onClick={onClose}>Only stop it today</button>
          <p class="hint">Today then asks each morning how the pain is. Numbness, swelling, or pain at rest: see a doctor.</p>
        </>
      )}
    </Sheet>
  );
}
