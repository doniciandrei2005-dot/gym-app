// Program editor: the template per day (add, remove, reorder, sets, start weight) and each exercise's settings.
import { useEffect, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { cached, loadTraining, storeCache, type Slot, type TrainingData } from '../data/training';
import { save, softDelete } from '../data/outbox';
import { uuid } from '../lib/dates';
import { Switch } from './ui';
import { go } from '../lib/route';
import { libraryFor, searchLibrary, fromLibrary, movementOf, MOVEMENTS } from '../data/library';
import { BAR_LOADINGS, type Exercise, type Loading } from '../rules/types';
import { muscleShares, defaultSecondary, shareOf, pct } from '../rules/synergists';
import { dayLabel } from '../lib/days';

export const LOADING: [Loading, string][] = [
  ['stack', 'Machine or cable with a pin stack'], ['plates_per_side', 'Plate-loaded machine, kg per side'],
  ['plates_total', 'Plate-loaded machine, total kg'], ['barbell', 'Barbell (bar + plates)'], ['smith', 'Smith machine (bar + plates)'],
  ['dumbbell', 'Dumbbells (kg per hand)'], ['kettlebell', 'Kettlebell'], ['bodyweight_plus_load', 'Bodyweight + added load (belt, vest)'],
  ['bodyweight', 'Bodyweight only'], ['assisted', 'Assisted machine (kg of help)'],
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
  const [picked, setDay] = useState<string | null>(null);
  const [editEx, setEditEx] = useState<Exercise | null>(null);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => { loadTraining().then(setD).catch(() => undefined); }, []);
  if (!d || !settings) return <section class="card empty">Loading…</section>;

  const DAYS: [string, string][] = [...[...new Set(settings.training.rotation)].map((x): [string, string] => [x, dayLabel(x)]), ['abs', 'Abs (rotation)']];
  const day = picked ?? DAYS[0][0];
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
    <ExerciseForm ex={editEx} taken={d.exercises} title={d.exercises.some((x) => x.id === editEx.id) ? 'Edit exercise' : 'New exercise'} muscles={settings.muscles} onCancel={() => setEditEx(null)} onSave={(e) => {
      saveExercise(e);
      const i = d.exercises.findIndex((x) => x.id === e.id);
      if (i >= 0) d.exercises[i] = e; else d.exercises.push(e);
      commit(d); setEditEx(null);
      if (adding) addSlot(e.id);
    }} />
  );

  if (adding) {
    const used = new Set(slots.map((x) => x.exercise_id));
    const q = query.trim().toLowerCase();
    const opts = d.exercises.filter((e) => !used.has(e.id) && (!q || e.name.toLowerCase().includes(q) || (settings.muscles[e.muscle ?? ''] ?? '').toLowerCase().includes(q)))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
    const lib = searchLibrary(libraryFor(d.exercises), q, settings.muscles, day);
    return (
      <>
        <button class="link back" onClick={() => setAdding(false)}>‹ Back to {DAYS.find(([k]) => k === day)?.[1]}</button>
        <h2 class="card-title">Add an exercise</h2>
        <button class="secondary" style="margin:0 0 0.75rem" onClick={() => setEditEx({ id: uuid(), name: '', muscle: null, day_type: day === 'abs' ? 'abs' : day,
          rep_min: 5, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true })}>Create a new exercise</button>
        <input type="search" placeholder="Search name or muscle" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} style="margin:0 0 0.75rem" />
        {opts.length > 0 && <section class="card">
          <p class="list-head">Your exercises</p>
          {opts.map((e) => <button class="list-btn" onClick={() => addSlot(e.id)}>{e.name}<span class="muted">{e.active ? '' : ' (not in program)'}</span></button>)}
        </section>}
        {lib.length > 0 && <section class="card">
          <p class="list-head">Library <span class="muted">(tap to check and save)</span></p>
          {lib.map((l) => <button class="list-btn" onClick={() => setEditEx(fromLibrary(l, true))}>{l.name}<span class="muted"> · {settings.muscles[l.muscle ?? ''] ?? l.muscle}</span></button>)}
        </section>}
      </>
    );
  }

  return (
    <>
      <button class="card pl-link" onClick={() => go('programlab')}><strong>Program lab</strong><span class="muted small">Compare other versions of your program with this one</span></button>
      <div class="segmented" role="group" aria-label="Day">
        {DAYS.map(([k, l]) => <button class={k === day ? 'seg on' : 'seg'} aria-pressed={k === day} onClick={() => setDay(k)}>{l.replace(' (rotation)', '')}</button>)}
        <button class={day === 'all' ? 'seg on' : 'seg'} aria-pressed={day === 'all'} onClick={() => setDay('all')}>All</button>
      </div>
      {day === 'all' && <AllExercises d={d} muscles={settings.muscles} onEdit={(e) => setEditEx({ ...e })}
        onToggle={(e, v) => { e.active = v; saveExercise(e); commit(d); }} />}
      {day !== 'all' && <>
      {day === 'abs' && <p class="note">Abs come every other push or pull session, after the last main lift. These exercises take turns.</p>}
      <section class="card">
        {slots.map((slot) => {
          const ex = d.exercises.find((e) => e.id === slot.exercise_id);
          const main = slots.filter((x) => !x.backup_for);
          const i = main.indexOf(slot);
          return (
            <div class={slot.backup_for ? 'slot backup' : 'slot'}>
              <div class="slot-top">
                <button class="slot-name" onClick={() => ex && setEditEx({ ...ex })}>
                  {slot.backup_for ? <span class="slot-pos">Backup:</span> : <span class="slot-pos">{slot.position}</span>}{exName(slot.exercise_id)}
                  {ex && <MuscleLine ex={ex} muscles={settings.muscles} primary />}
                </button>
                {!slot.backup_for && <>
                  <button class="icon-sm" aria-label="Move up" disabled={i === 0} onClick={() => move(slot, -1)}>↑</button>
                  <button class="icon-sm" aria-label="Move down" disabled={i === main.length - 1} onClick={() => move(slot, 1)}>↓</button>
                </>}
                <button class="icon-sm danger" aria-label={`Remove ${exName(slot.exercise_id)}`} onClick={() => remove(slot)}>✕</button>
              </div>
              {ex && (
                <div class="slot-bottom">
                  <span>{ex.rep_min} to {ex.rep_max} reps, steps of {ex.weight_step} kg</span>
                  <span class="mini-stepper">
                    <button aria-label="One set fewer" onClick={() => setSets(slot, slot.sets - 1)}>−</button>{slot.sets} sets<button aria-label="One set more" onClick={() => setSets(slot, slot.sets + 1)}>+</button>
                  </span>
                </div>
              )}
            </div>
          );
        })}
        {!slots.length && <p class="muted">No exercises for this day yet.</p>}
      </section>
      <button class="secondary" onClick={() => setAdding(true)}>Add exercise</button>
      </>}
      <p class="hint">Tap a name to edit the exercise. Changes apply from the next session you start.</p>
    </>
  );
}

/** "Chest · also Front delts 50%, Triceps 40%": primary muscle and the secondary ones with their share of a set. */
export function MuscleLine({ ex, muscles, primary }: { ex: Exercise; muscles: Record<string, string>; primary: boolean }) {
  const h = muscleShares(ex).filter(([k]) => k !== ex.muscle);
  const main = primary && ex.muscle ? muscles[ex.muscle] ?? ex.muscle : null;
  if (!main && !h.length) return null;
  const also = h.map(([k, w]) => `${muscles[k] ?? k} ${pct(w)}`).join(', ');
  return <span class="muted tiny ex-helpers">{main}{main && also ? ' · ' : ''}{also ? `${main ? 'also' : 'Also'} ${also}` : ''}</span>;
}

/** Every exercise you have, by muscle: switch off the ones you never use so swaps and search stay short. */
function AllExercises({ d, muscles, onEdit, onToggle }: { d: TrainingData; muscles: Record<string, string>; onEdit: (e: Exercise) => void; onToggle: (e: Exercise, v: boolean) => void }) {
  const [q, setQ] = useState('');
  const inProgram = new Set(d.slots.map((x) => x.exercise_id));
  const t = q.trim().toLowerCase();
  const list = d.exercises.filter((e) => !t || e.name.toLowerCase().includes(t) || (muscles[e.muscle ?? ''] ?? '').toLowerCase().includes(t));
  const groups = new Map<string, Exercise[]>();
  for (const e of list) { const k = e.muscle ?? ''; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(e); }
  const order = [...Object.keys(muscles), ''];
  return (
    <>
      <input type="search" placeholder="Search name or muscle" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} style="margin:0 0 0.75rem" />
      <p class="hint">{d.exercises.filter((e) => e.active).length} shown, {d.exercises.filter((e) => !e.active).length} hidden. Hidden ones keep their history but stay out of swaps and search.</p>
      {order.filter((m) => groups.has(m)).map((m) => (
        <section class="card">
          <p class="list-head">{muscles[m] ?? 'No muscle set'}</p>
          {groups.get(m)!.sort((a, b) => a.name.localeCompare(b.name)).map((e) => (
            <div class="all-ex">
              <button class="slot-name" onClick={() => onEdit(e)}>{e.name}{inProgram.has(e.id) && <span class="muted small"> · in program</span>}
                <MuscleLine ex={e} muscles={muscles} primary={false} />
              </button>
              <input type="checkbox" role="switch" class="switch" aria-label={`Show ${e.name}`} checked={e.active} onChange={(x) => onToggle(e, (x.target as HTMLInputElement).checked)} />
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

/** extra: shown above Save (the session's add sheet puts its sets and program switch there). */
export function ExerciseForm({ ex, muscles, onSave, onCancel, extra, title, taken = [] }: { ex: Exercise; muscles: Record<string, string>; onSave: (e: Exercise) => void; onCancel: () => void; extra?: preact.ComponentChildren; title?: string;
  /** Your other exercises: names must be unique (the database refuses a second one with the same name). */
  taken?: Exercise[] }) {
  const [e, setE] = useState<Exercise>({ ...ex, secondary_muscles: ex.secondary_muscles?.length ? ex.secondary_muscles : defaultSecondary(ex) });
  const others = e.secondary_muscles ?? [];
  const toggle = (m: string) => set('secondary_muscles', others.includes(m) ? others.filter((x) => x !== m) : [...others, m]);
  const hasBar = BAR_LOADINGS.includes(e.loading);
  const set = <K extends keyof Exercise>(k: K, v: Exercise[K]) => setE({ ...e, [k]: v });
  const num = (v: string) => parseFloat(v.replace(',', '.'));
  const dup = taken.some((x) => x.id !== e.id && x.name.trim().toLowerCase() === e.name.trim().toLowerCase());
  const valid = e.name.trim().length > 0 && !dup && e.rep_min > 0 && e.rep_max >= e.rep_min && e.weight_step > 0;
  return (
    <section class="card form">
      {!extra && <h2>{title ?? (ex.name ? 'Edit exercise' : 'New exercise')}</h2>}
      <label>Name<input value={e.name} onInput={(x) => set('name', (x.target as HTMLInputElement).value)} /></label>
      {dup && <p class="note">You already have an exercise with this name. Pick it from the list, or use another name.</p>}
      <label>Muscle
        <select value={e.muscle ?? ''} onChange={(x) => set('muscle', (x.target as HTMLSelectElement).value || null)}>
          <option value="">Choose</option>
          {Object.entries(muscles).map(([k, l]) => <option value={k}>{l}</option>)}
        </select>
      </label>
      <div class="field">
        <span class="field-label">Secondary muscles <span class="muted">(each set counts this share of a set for them)</span></span>
        <div class="chips">
          {Object.entries(muscles).filter(([k]) => k !== e.muscle).map(([k, l]) => (
            <button type="button" class={others.includes(k) ? 'chip on' : 'chip'} aria-pressed={others.includes(k)} onClick={() => toggle(k)}>{l}{others.includes(k) && <span class="chip-pct"> {pct(shareOf(e, k))}</span>}</button>
          ))}
        </div>
      </div>
      <label>Movement <span class="muted">(for swaps)</span>
        <select value={e.movement ?? movementOf(e) ?? ''} onChange={(x) => set('movement', (x.target as HTMLSelectElement).value || null)}>
          <option value="">Not set</option>
          {Object.entries(MOVEMENTS).map(([k, l]) => <option value={k}>{l}</option>)}
        </select>
      </label>
      <label>Equipment
        <select value={e.loading} onChange={(x) => {
          const l = (x.target as HTMLSelectElement).value as Loading;
          setE({ ...e, loading: l, bar_weight: BAR_LOADINGS.includes(l) ? e.bar_weight ?? (l === 'smith' ? 15 : 20) : null });
        }}>
          {LOADING.map(([k, l]) => <option value={k}>{l}</option>)}
        </select>
      </label>
      {hasBar && <label>Bar weight, kg (the weight you log includes it)
        <input type="number" inputMode="decimal" step="0.5" value={e.bar_weight ?? ''} onInput={(x) => set('bar_weight', num((x.target as HTMLInputElement).value) || 0)} />
      </label>}
      {e.loading === 'assisted' && <p class="muted tiny">Log the kg of help. Less help counts as stronger.</p>}
      <div class="grid3">
        <label>Min reps<input type="number" inputMode="numeric" value={e.rep_min} onInput={(x) => set('rep_min', num((x.target as HTMLInputElement).value))} /></label>
        <label>Max reps<input type="number" inputMode="numeric" value={e.rep_max} onInput={(x) => set('rep_max', num((x.target as HTMLInputElement).value))} /></label>
        <label>Step, kg<input type="number" inputMode="decimal" step="0.25" value={e.weight_step} onInput={(x) => set('weight_step', num((x.target as HTMLInputElement).value))} /></label>
      </div>
      <div class="grid2">
        {e.loading !== 'assisted' && !e.loading.startsWith('bodyweight') && <label>Machine max, kg <span class="muted">(optional)</span>
          <input type="number" inputMode="decimal" step="0.5" placeholder="No limit" value={e.max_weight ?? ''}
            onInput={(x) => { const v = num((x.target as HTMLInputElement).value); set('max_weight', v > 0 ? v : null); }} />
        </label>}
        <label>Rest, seconds <span class="muted">(optional)</span>
          <input type="number" inputMode="numeric" step="15" placeholder="Default" value={e.rest_seconds ?? ''}
            onInput={(x) => { const v = Math.round(num((x.target as HTMLInputElement).value)); set('rest_seconds', v >= 15 && v <= 900 ? v : null); }} />
        </label>
      </div>
      <label>Note <span class="muted">(optional: seat height, grip, pin)</span>
        <input type="text" maxLength={500} placeholder="e.g. Seat 4, back pad 2" value={e.note ?? ''} onInput={(x) => set('note', (x.target as HTMLInputElement).value || null)} />
      </label>
      {!extra && <Switch label="In my program" hint="Turn off to keep the history but hide it from swaps" checked={e.active} onChange={(v) => set('active', v)} />}
      {extra}
      <div style="height:0.75rem" />
      <button class="primary" disabled={!valid} onClick={() => onSave({ ...e, name: e.name.trim(), movement: e.movement ?? movementOf(e), secondary_muscles: others.filter((m) => m !== e.muscle) })}>Save</button>
      <button class="ghost" onClick={onCancel}>Cancel</button>
    </section>
  );
}
