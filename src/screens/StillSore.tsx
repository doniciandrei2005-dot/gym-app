// "Still sore?" after a lift you marked as painful, on Today and before a session (ideas 148 and 174).
import { useState } from 'preact/hooks';
import type { TrainingData } from '../data/training';
import type { Injury } from '../data/coachday';
import { painFine, type PainMark } from '../data/pain';
import { PainSheet } from './PainSheet';
import { fmtDay } from '../lib/dates';

export function StillSore({ d, marks, injuries, onInjury, onFine }: { d: TrainingData; marks: PainMark[]; injuries: Injury[]; onInjury: (i: Injury) => void; onFine: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const name = (id: string) => d.exercises.find((e) => e.id === id)?.name ?? '?';
  return (
    <>
      {marks.map((x) => (
        <section class="card adjust" key={x.exerciseId}>
          <p><strong>{name(x.exerciseId)}</strong> hurt on {fmtDay(x.date, false)}. Still sore?</p>
          <div class="row-gap"><button class="secondary" onClick={() => setOpen(x.exerciseId)}>Yes, work around it</button><button class="secondary" onClick={() => { painFine(x); onFine(); }}>No, it's fine</button></div>
        </section>
      ))}
      {open && <PainSheet d={d} exerciseId={open} injuries={injuries} onClose={() => setOpen(null)} onSaved={(i) => { onInjury(i); setOpen(null); }} />}
    </>
  );
}
