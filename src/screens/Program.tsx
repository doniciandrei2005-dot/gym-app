// Program editor: the template per day (add, remove, reorder, sets, start weight) and each exercise's settings.
import { useEffect, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { cached, loadTraining, storeCache, type Slot, type TrainingData } from '../data/training';
import { save, softDelete } from '../data/outbox';
import { uuid } from '../lib/dates';
import { go } from '../lib/route';
import type { Exercise, Loading } from '../rules/types';

const DAYS: [string, string][] = [['push', 'Push'], ['pull', 'Pull'], ['legs', 'Legs'], ['abs', 'Abs (rotation)']];
const LOADING: [Loading, string][] = [
  ['stack', 'Machine / cable stack'], ['plates_total', 'Plates, total (no bar)'], ['plates_per_side', 'Plates, per side'],
  ['dumbbell', 'Dumbbell'], ['bodyweight_plus_load', 'Bodyweight + added load'], ['bodyweight', 'Bodyweight only'],
];

function saveSlot(d: TrainingData, s: Slot) {
  save('template_slots', { ...s, program_version_id: d.programVersionId });
}
function saveExercise(e: Exercise) {
  save('exercises', { ...e });
}

export function Program() {
  const settings = useSettings();
  const [d, setD] = useState<TrainingData | null>(cached());
  const [day, setDay] = useState('push');
  const [editEx, setEditEx] = useState<Exercise | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => { loadTraining().then(setD).catch(() => undefined); }, []);
  if (!d || !settings) return <section class="card muted">Loading…</section>;

  const commit = (next: TrainingData) => { storeCache(next); setD({ ...next }); };
  const slots = d.slots.filter((x) => x.day_type === day).sort((a, b) => a.position - b.position || (a.label ? 1 : -1));
  const exName = (id: string) => d.exercises.find((e) => e.id === id)?.name ?? '?';

  function renumber(list: Slot[]) {
    list.forEach((x, i) => { if (x.position !== i + 1) { x.position = i + 1; saveSlot(d!, x); } });
  }
  function move(slot: Slot, dir: -1 | 1) {
    const main = slots.filter((x) => !x.backup_for);
    const i = main.indexOf(slot); const j = i + dir;
    if (j < 0 || j >= main.length) return;
    [main[i], main[j]] = [main[j], main[i]];
    renumber(main);
    // backups follow their main slot
    d!.slots.filter((x) => x.backup_for).forEach((b) => {
      const m = d!.slots.find((x) => x.id === b.backup_for);
      if (m && b.position !== m.position) { b.position = m.position; saveSlot(d!, b); }
    });
    commit(d!);
  }
  function remove(slot: Slot) {
    softDelete('template_slots', slot.id);
    d!.slots.filter((x) => x.backup_for === slot.id).forEach((b) => softDelete('template_slots', b.id));
    d!.slots = d!.slots.filter((x) => x.id !== slot.id && x.backup_for !== slot.id);
    renumber(d!.slots.filter((x) => x.day_type === day && !x.backup_for).sort((a, b) => a.position - b.position));
    commit(d!);
  }
  function setSets(slot: Slot, n: number) {
    slot.sets = Math.max(1, Math.min(8, n)); saveSlot(d!, slot); commit(d!);
  }
  function addSlot(exerciseId: string) {
    if (!d!.programVersionId) return;
    const pos = slots.filter((x) => !x.backup_for).length + 1;
    const slot: Slot = { id: uuid(), day_type: day, position: pos, label: null, exercise_id: exerciseId, sets: 3,
      start_weight: null, backup_for: null, abs_rotation: day === 'abs' };
    saveSlot(d!, slot); d!.slots.push(slot); commit(d!); setAdding(false);
  }

  if (editEx) return (
    <ExerciseForm ex={editEx} muscles={settings.muscles} onCancel={() => setEditEx(null)} onSave={(e) => {
      saveExercise(e);
      const i = d.exercises.findIndex((x) => x.id === e.id);
      if (i >= 0) d.exercises[i] = e; else d.exercises.push(e);
      commit(d); setEditEx(null);
      if (adding) addSlot(e.id);
    }} />
  );

  if (adding) {
    const used = new Set(slots.map((x) => x.exercise_id));
    const opts = d.exercises.filter((e) => !used.has(e.id)).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
    return (
      <>
        <button class="link" onClick={() => setAdding(false)}>‹ Back</button>
        <button class="primary" onClick={() => setEditEx({ id: uuid(), name: '', muscle: null, day_type: day === 'abs' ? 'abs' : day,
          rep_min: 5, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true })}>New exercise</button>
        <section class="card" style="margin-top:0.75rem">
          {opts.map((e) => <button class="list-btn" onClick={() => addSlot(e.id)}>{e.name}<span class="muted">{e.active ? '' : ' (old)'}</span></button>)}
        </section>
      </>
    );
  }

  return (
    <>
      <button class="link" onClick={() => go('train')}>‹ Train</button>
      <div class="chips">
        {DAYS.map(([k, l]) => <button class={k === day ? 'chip active' : 'chip'} onClick={() => setDay(k)}>{l}</button>)}
      </div>
      {day === 'abs' && <p class="muted tiny">Abs run every other push or pull session, alternating these exercises, after the last main lift.</p>}
      <section class="card">
        {slots.map((slot) => {
          const ex = d.exercises.find((e) => e.id === slot.exercise_id);
          return (
            <div class="slot">
              <div class="row-between">
                <button class="link slot-name" onClick={() => ex && setEditEx({ ...ex })}>
                  {slot.backup_for ? '↳ backup: ' : `${slot.position}. `}{exName(slot.exercise_id)}
                </button>
                <span>
                  {!slot.backup_for && <><button class="link" onClick={() => move(slot, -1)}>↑</button><button class="link" onClick={() => move(slot, 1)}>↓</button></>}
                  <button class="link danger-text" onClick={() => remove(slot)}>Remove</button>
                </span>
              </div>
              {ex && (
                <div class="row-between muted tiny">
                  <span>{ex.rep_min}-{ex.rep_max} reps · step {ex.weight_step} kg</span>
                  <span class="mini-stepper">
                    <button onClick={() => setSets(slot, slot.sets - 1)}>−</button>{slot.sets} sets<button onClick={() => setSets(slot, slot.sets + 1)}>+</button>
                  </span>
                </div>
              )}
            </div>
          );
        })}
        {!slots.length && <p class="muted">No exercises for this day yet.</p>}
      </section>
      <button class="secondary" onClick={() => setAdding(true)}>Add exercise</button>
      <p class="muted tiny" style="margin-top:0.75rem">Changes apply from the next session you start. Tap an exercise name to edit it.</p>
    </>
  );
}

function ExerciseForm({ ex, muscles, onSave, onCancel }: { ex: Exercise; muscles: Record<string, string>; onSave: (e: Exercise) => void; onCancel: () => void }) {
  const [e, setE] = useState<Exercise>(ex);
  const set = <K extends keyof Exercise>(k: K, v: Exercise[K]) => setE({ ...e, [k]: v });
  const num = (v: string) => parseFloat(v.replace(',', '.'));
  const valid = e.name.trim().length > 0 && e.rep_min > 0 && e.rep_max >= e.rep_min && e.weight_step > 0;
  return (
    <section class="card form">
      <h2>{ex.name ? 'Edit exercise' : 'New exercise'}</h2>
      <label>Name<input value={e.name} onInput={(x) => set('name', (x.target as HTMLInputElement).value)} /></label>
      <label>Muscle
        <select value={e.muscle ?? ''} onChange={(x) => set('muscle', (x.target as HTMLSelectElement).value || null)}>
          <option value="">-</option>
          {Object.entries(muscles).map(([k, l]) => <option value={k}>{l}</option>)}
        </select>
      </label>
      <label>Loading
        <select value={e.loading} onChange={(x) => set('loading', (x.target as HTMLSelectElement).value as Loading)}>
          {LOADING.map(([k, l]) => <option value={k}>{l}</option>)}
        </select>
      </label>
      <div class="grid3">
        <label>Reps min<input type="number" inputMode="numeric" value={e.rep_min} onInput={(x) => set('rep_min', num((x.target as HTMLInputElement).value))} /></label>
        <label>Reps max<input type="number" inputMode="numeric" value={e.rep_max} onInput={(x) => set('rep_max', num((x.target as HTMLInputElement).value))} /></label>
        <label>Step kg<input type="number" inputMode="decimal" step="0.25" value={e.weight_step} onInput={(x) => set('weight_step', num((x.target as HTMLInputElement).value))} /></label>
      </div>
      <label class="check"><input type="checkbox" checked={e.active} onChange={(x) => set('active', (x.target as HTMLInputElement).checked)} /> Active</label>
      <button class="primary" disabled={!valid} onClick={() => onSave({ ...e, name: e.name.trim() })}>Save</button>
      <button class="secondary" onClick={onCancel}>Cancel</button>
    </section>
  );
}
