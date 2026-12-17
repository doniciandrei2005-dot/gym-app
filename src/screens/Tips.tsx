// Tips: the app's links between training, recovery, food, body and cardio, as ranked cards with their sources.
// Coded rules only; a tip changes nothing unless you tap its button.
import { moveFirst } from '../rules/strengthbalance';
import { LIBRARY, fromLibrary } from '../data/library';
import { useMemo, useState } from 'preact/hooks';
import { useSettings, saveSettings } from '../lib/settings';
import { useBody } from '../data/body';
import { useTraining, storeCache } from '../data/training';
import { save } from '../data/outbox';
import { useFood, saveTarget } from '../data/food';
import { useBodyLog } from '../data/bodylog';
import { tipsFrom, useSnoozed } from '../data/tips';
import { visible, SOURCES, type Tip, type TipGroup } from '../rules/tips';
import { targetFor, type Target } from '../rules/nutrition';
import { localDate, uuid, addDays } from '../lib/dates';
import { go } from '../lib/route';
import { Loading } from './ui';

const GROUPS: [TipGroup, string, string][] = [
  ['now', 'Now', 'For today'],
  ['week', 'This week', 'Food, sleep, steps and training'],
  ['watch', 'Watch', 'Health and body over the weeks'],
  ['patterns', 'Your patterns', 'From your own logs, not from studies'],
];

export function Tips() {
  const s = useSettings();
  const [t, terr] = useTraining(10 * 60_000);
  const [b] = useBody();
  const [f, , updateFood] = useFood();
  const [log] = useBodyLog();
  const [snoozed, snooze, unsnooze] = useSnoozed(s?.tips.snoozeDays ?? 7);
  const [showHidden, setShowHidden] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const tips = useMemo(() => (s && t ? tipsFrom(s, t, b, f, log) : null), [s, t, b, f, log]);
  if (!s || !tips) return <Loading err={terr} />;
  const today = localDate();
  const shown = visible(tips, snoozed, today);
  const hidden = tips.filter((x) => !shown.includes(x));

  function apply(tip: Tip) {
    const a = tip.apply;
    if (a?.kind === 'deload') { saveSettings({ training: { deloadUntil: addDays(today, 6) } }).catch(() => {}); return; }
    if (a?.kind === 'scoreWeights') { saveSettings({ recovery: { weights: a.weights } }).catch(() => {}); return; }
    if (a?.kind === 'kcalPerKg') { saveSettings({ nutrition: { targetCheck: { kcalPerKg: a.value } } }).catch(() => {}); return; }
    if (a?.kind === 'sets' && t) {
      const slot = t.slots.find((x) => x.id === a.slotId);
      if (!slot) return;
      slot.sets = a.sets;
      save('template_slots', { ...slot, program_version_id: t.programVersionId });
      storeCache(t);
      return;
    }
    if (a?.kind === 'moveSet' && t) {
      // One set from a muscle that is ahead to one behind: the week keeps its number of sets.
      for (const [id, sets] of [[a.fromSlotId, a.fromSets], [a.toSlotId, a.toSets]] as const) {
        const slot = t.slots.find((x) => x.id === id);
        if (!slot) continue;
        slot.sets = sets;
        save('template_slots', { ...slot, program_version_id: t.programVersionId });
      }
      storeCache(t);
      return;
    }
    if (a?.kind === 'first' && t) {
      for (const x of moveFirst(t.slots, a.slotId)) {
        const slot = t.slots.find((z) => z.id === x.id)!;
        slot.position = x.position;
        save('template_slots', { ...slot, program_version_id: t.programVersionId });
      }
      storeCache(t);
      return;
    }
    if (a?.kind === 'swap' && t) {
      // The new exercise: one of yours, or a new one copied from the library.
      let to = t.exercises.find((e) => e.id === a.to);
      if (a.lib) {
        const l = LIBRARY.find((x) => x.key === a.to);
        if (!l) return;
        to = fromLibrary(l, true);
        t.exercises.push(to);
      }
      if (!to) return;
      if (!to.active) to.active = true;
      save('exercises', { ...to });
      for (const slot of t.slots.filter((x) => x.exercise_id === a.from)) {
        slot.exercise_id = to.id;
        save('template_slots', { ...slot, program_version_id: t.programVersionId });
      }
      const old = t.exercises.find((e) => e.id === a.from);
      if (old) { old.active = false; save('exercises', { ...old }); }
      storeCache(t);
      return;
    }
    if (a?.kind === 'kcalUp' && f) {
      const cur = targetFor(today, f.targets);
      if (!cur) return;
      const { id: _i, start_date: _s, reason: _r, ...vals } = cur;
      updateFood(saveTarget(f, { ...vals, kcal: cur.kcal + a.kcal, kcal_low: cur.kcal_low + a.kcal, kcal_high: cur.kcal_high + a.kcal,
        // The extra calories go to carbs, like the target check's raise.
        net_carbs: cur.net_carbs == null ? null : cur.net_carbs + Math.round(a.kcal / 4), id: uuid(), start_date: today,
        reason: `Tips: cutting too fast for strength, +${a.kcal} kcal (${tip.numbers.join(', ')})` }));
      return;
    }
    if (!f || tip.apply?.kind !== 'proteinFloor') return;
    const cur = targetFor(today, f.targets);
    if (!cur) return;
    const { id: _i, start_date: _s, reason: _r, ...vals } = cur;
    const row: Target = { ...vals, protein_floor: tip.apply.grams, protein: Math.max(cur.protein, tip.apply.grams), id: uuid(), start_date: today, reason: `Tips: protein floor ${cur.protein_floor} to ${tip.apply.grams} g (${tip.numbers.join(', ')})` };
    updateFood(saveTarget(f, row));
  }

  return (
    <>
      <p class="muted small-left">Rules from published studies and your own data. Nothing changes until you tap.</p>
      {GROUPS.map(([g, title, sub]) => {
        const list = shown.filter((x) => x.group === g);
        if (!list.length) return null;
        return (
          <section class="tips-group">
            <h2 class="tips-head">{title} <small class="muted">{sub}</small></h2>
            {list.map((tip) => <TipCard tip={tip} open={open === tip.id} onToggle={() => setOpen(open === tip.id ? null : tip.id)}
              onSnooze={() => snooze(tip.id)} onApply={() => apply(tip)} days={s.tips.snoozeDays} />)}
          </section>
        );
      })}
      {!shown.length && <section class="card empty">Nothing to act on right now.</section>}
      {hidden.length > 0 && (
        <section class="card">
          <button class="link" onClick={() => setShowHidden(!showHidden)}>{showHidden ? 'Hide' : 'Show'} {hidden.length} tip{hidden.length > 1 ? 's' : ''} set to "Not now"</button>
          {showHidden && hidden.map((tip) => (
            <div class="list-row"><span>{tip.title}</span><button class="small-btn" onClick={() => unsnooze(tip.id)}>Show again</button></div>
          ))}
        </section>
      )}
    </>
  );
}

function TipCard({ tip, open, onToggle, onSnooze, onApply, days }: { tip: Tip; open: boolean; onToggle: () => void; onSnooze: () => void; onApply: () => void; days: number }) {
  const [applied, setApplied] = useState(false);
  // When the text only repeats the title (with a few words more), the longer one becomes the title.
  const repeats = tip.body.toLowerCase().replace(/[.\s]+$/, '').startsWith(tip.title.toLowerCase().replace(/[.\s]+$/, ''));
  const title = repeats ? tip.body.replace(/\.\s*$/, '') : tip.title;
  return (
    <article class={'card tip tone-' + tip.tone}>
      <button class="tip-top" onClick={onToggle} aria-expanded={open}>
        <span class="tip-link">{tip.link}</span>
        <span class="tip-title">{title}</span>
      </button>
      {!repeats && <p class="tip-body">{tip.body}</p>}
      {tip.numbers.length > 0 && <div class="tip-nums">{tip.numbers.map((n) => <span class="badge">{n}</span>)}</div>}
      {open && tip.sources.length > 0 && (
        <ul class="tip-src">
          {tip.sources.map((k) => <li>{SOURCES[k].url ? <a href={SOURCES[k].url} target="_blank" rel="noopener">{SOURCES[k].label}</a> : SOURCES[k].label}</li>)}
        </ul>
      )}
      <div class="tip-foot">
        {tip.sources.length > 0 && <button class="link inline" onClick={onToggle}>{open ? 'Hide source' : 'Source'}</button>}
        {tip.route && <button class="link inline" onClick={() => go(tip.route!)}>Open</button>}
        {tip.group !== 'patterns' && <button class="link inline muted" onClick={onSnooze} title={`Hide for ${days} days`}>Not now</button>}
        {tip.apply && (applied
          ? <span class="ok-text small">Saved</span>
          : <button class="primary pill" onClick={() => { onApply(); setApplied(true); }}>{applyLabel(tip.apply)}</button>)}
      </div>
    </article>
  );
}

function applyLabel(a: NonNullable<Tip['apply']>): string {
  switch (a.kind) {
    case 'deload': return 'Start deload week';
    case 'proteinFloor': return `Set ${a.grams} g`;
    case 'scoreWeights': return 'Use my weights';
    case 'kcalUp': return `+${a.kcal} kcal`;
    case 'kcalPerKg': return `Use ${a.value.toLocaleString('en-GB')}`;
    case 'sets': return a.label;
    case 'swap': return `Swap to ${a.label}`;
    case 'first': return a.label;
    case 'moveSet': return a.label;
  }
}
