// Work around a sore lift (idea 102), inside the exercise's page: swap it or leave it out, then come back lighter.
import { useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { historyFor, storeCache, type TrainingData } from '../data/training';
import { save } from '../data/outbox';
import { libraryFor, fromLibrary, swapOptions } from '../data/library';
import { saveSettingsLive } from '../lib/settings';
import { localDate, fmtDay } from '../lib/dates';
import { soreSwap } from '../data/plan';
import { BACK_STEPS, soreState, type SoreLift } from '../rules/sore';
import type { Exercise } from '../rules/types';

/** The open entry for a lift, if any, and where it stands. */
export function soreNow(d: TrainingData, s: Settings, exerciseId: string) {
  const trained = historyFor(d, exerciseId).map((x) => x.date);
  for (const e of s.training.sore ?? []) if (e.exerciseId === exerciseId) { const st = soreState(e, trained, localDate()); if (st.kind !== 'over') return { e, st }; }
  return null;
}

export function SoreBox({ d, s, ex }: { d: TrainingData; s: Settings; ex: Exercise }) {
  const [list, setList] = useState<SoreLift[]>(s.training.sore ?? []);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const cur: Settings = { ...s, training: { ...s.training, sore: list } };
  const now = soreNow(d, cur, ex.id);
  const store = (l: SoreLift[]) => { setList(l); setOpen(false); saveSettingsLive({ training: { sore: l } }).then(() => setErr('')).catch(() => setErr('Not saved: no connection.')); };
  const change = (c: Partial<SoreLift>) => store(list.map((x) => (x === now!.e ? { ...x, ...c } : x)));
  const start = (swapTo: string | null) => (now ? change({ swapTo, backFrom: null }) : store([...list, { exerciseId: ex.id, since: localDate(), swapTo, backFrom: null }]));
  const o = open ? swapOptions(ex, d.exercises, libraryFor(d.exercises)) : null;
  /** A lift that hurts too is no swap. */
  const fine = (x: Exercise) => !list.some((y) => y.exerciseId === x.id && !y.backFrom);
  const name = (id: string) => d.exercises.find((e) => e.id === id)?.name ?? '?';
  const btn = (e: Exercise) => <button class="list-btn" onClick={() => start(e.id)}>{e.name}</button>;
  return (
    <div class="sore-box">
      {!now && !open && <button class="secondary" onClick={() => setOpen(true)}>This lift hurts</button>}
      {now && !open && (now.st.kind === 'out' ? (
        <>
          <p><strong>Sore since {fmtDay(now.e.since, false)}.</strong> {soreSwap(d, cur, ex.id, []) ? `${name(now.e.swapTo!)} takes its place.` : now.e.swapTo ? `Left out of your sessions, because ${name(now.e.swapTo)} is sore too.` : 'Left out of your sessions.'} It doesn't count as stuck meanwhile.</p>
          {now.st.long && <p class="warn-text small">That is {now.st.days} days. If it isn't clearly better, have a doctor or physio look at it.</p>}
          <button class="primary" onClick={() => change({ backFrom: localDate() })}>Pain-free: try it again, lighter</button>
          <div class="row-between"><button class="link" onClick={() => setOpen(true)}>Change the swap</button><button class="link" onClick={() => store(list.filter((x) => x !== now.e))}>It was nothing</button></div>
        </>
      ) : now.st.kind === 'back' && (
        <>
          <p><strong>Coming back, session {now.st.step + 1} of {BACK_STEPS.length}:</strong> {Math.round(now.st.frac * 100)}% of your usual weight, same reps. After {BACK_STEPS.length} pain-free sessions you're back to normal.</p>
          <button class="secondary" onClick={() => change({ backFrom: null })}>It still hurts</button>
        </>
      ))}
      {o && (
        <>
          <p><strong>What instead?</strong> <span class="muted small">Pick one that doesn't hurt. Sharp pain, or pain at rest: skip it and see a physio.</span></p>
          <button class="list-btn" onClick={() => start(null)}><strong>Leave it out</strong></button>
          {[...o.sameMine.filter(fine).slice(0, 4), ...o.muscleMine.filter(fine).slice(0, 5)].map(btn)}
          {o.sameLib.slice(0, 4).map((l) => <button class="list-btn" onClick={() => { const e = fromLibrary(l, false); save('exercises', { ...e }); d.exercises.push(e); storeCache(d); start(e.id); }}>{l.name}<span class="muted"> · new from the library</span></button>)}
          <button class="link" onClick={() => setOpen(false)}>Cancel</button>
        </>
      )}
      {err && <p class="note">{err}</p>}
    </div>
  );
}
