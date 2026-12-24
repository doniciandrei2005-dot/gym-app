// Tips: the app's links between training, recovery, food, body and cardio, as ranked cards with their sources.
// Coded rules only; a tip changes nothing unless you tap its button.
import { moveFirst } from '../rules/strengthbalance';
import { LIBRARY, fromLibrary } from '../data/library';
import { useMemo, useState } from 'preact/hooks';
import { useSettings, saveSettings, saveSettingsLive } from '../lib/settings';
import { addTrial, judge, TRIAL_DAYS, type Growth, type Trial } from '../rules/trials';
import { afterOf, trialFor, undoTrial } from '../data/trials';
import { useBody } from '../data/body';
import { useTraining, storeCache, type TrainingData } from '../data/training';
import type { Settings } from '../config/defaults';
import { save } from '../data/outbox';
import { useFood, saveTarget } from '../data/food';
import { useBodyLog } from '../data/bodylog';
import { tipsFrom, useSnoozed } from '../data/tips';
import { topTips, visible, SOURCES, type Tip, type TipGroup } from '../rules/tips';
import { targetFor, type Target } from '../rules/nutrition';
import { localDate, uuid, addDays, fmtDay } from '../lib/dates';
import { go } from '../lib/route';
import { Info, Loading } from './ui';
import { ExperimentsCard } from './Experiments';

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
  const [all, setAll] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const tips = useMemo(() => (s && t ? tipsFrom(s, t, b, f, log) : null), [s, t, b, f, log]);
  if (!s || !tips) return <Loading err={terr} />;
  const today = localDate();
  const shown = visible(tips, snoozed, today);
  const hidden = tips.filter((x) => !shown.includes(x));

  const trials = s.tips.trials ?? [];
  const saveTrials = (l: Trial[]) => saveSettingsLive({ tips: { trials: l } }).catch(() => {});
  /** Makes the change, and starts its four-week check. */
  function apply(tip: Tip) {
    const trial = t && trialFor(tip, t, f, s!);
    change(tip);
    if (!trial || !t) return;
    const a = tip.apply!;
    if (a.kind === 'swap') {
      const id = t.slots.find((x) => trial.undo!.slots!.some((u) => u.id === x.id))?.exercise_id;
      if (!id || id === a.from) return;
      trial.lifts = [id]; trial.undo!.retire = id;
    }
    saveTrials(addTrial(trials, trial));
  }
  function change(tip: Tip) {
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

  const top = topTips(shown), rest = shown.filter((x) => !top.includes(x));
  const card = (tip: Tip) => <TipCard key={tip.id} tip={tip} open={open === tip.id} onToggle={() => setOpen(open === tip.id ? null : tip.id)}
    onSnooze={() => snooze(tip.id)} onApply={() => apply(tip)} days={s.tips.snoozeDays} />;
  return (
    <>
      {t && <Trials t={t} s={s} trials={trials} onAnswer={(x, as, after) => {
        if (as === 'undone') undoTrial(x, t, f, updateFood);
        saveTrials(trials.map((y) => (y.id === x.id ? { ...y, done: { on: today, as, after } } : y)));
      }} />}
      <ExperimentsCard b={b} />
      {top.length > 0 && <h2 class="tips-head">{top.length === 1 ? 'Do this first' : `Top ${top.length}`} <Info>Rules from published studies and your own data, the most pressing first. Nothing changes until you tap a button, and a change to your training or food is checked after {TRIAL_DAYS / 7} weeks.</Info></h2>}
      {top.map(card)}
      {rest.length > 0 && <button class="secondary all-tips" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show only the top tips' : `All tips (${rest.length} more)`}</button>}
      {all && GROUPS.map(([g, title, sub]) => {
        const list = rest.filter((x) => x.group === g);
        if (!list.length) return null;
        return (
          <section class="tips-group">
            <h2 class="tips-head">{title} <small class="muted">{sub}</small></h2>
            {list.map(card)}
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

const pc = (g: Growth) => `${g.pct > 0 ? '+' : g.pct < 0 ? '−' : ''}${Math.abs(g.pct).toFixed(1)}%`;
const RESULT = {
  better: ['It helped', 'good', 'Keep it.'],
  worse: ['It did not help', 'warn', 'Strength grew more slowly than before.'],
  same: ['No clear difference', 'info', 'The change is inside the normal ups and downs. Keep it if you like it.'],
  unclear: ['Not enough sessions to tell', 'info', 'It needs 4 counted sessions of a lift before and after the change.'],
} as const;

/** "Did it help?" (idea 98): changes ready to judge, the ones still running, and past answers. */
function Trials({ t, s, trials, onAnswer }: { t: TrainingData; s: Settings; trials: Trial[]; onAnswer: (x: Trial, as: 'kept' | 'undone' | 'closed', after: Growth | null) => void }) {
  const [past, setPast] = useState(false);
  const today = localDate();
  const now = trials.filter((x) => !x.done).map((x) => ({ x, v: judge(x, afterOf(x, t, s), today) }));
  const running = now.flatMap(({ x, v }) => (v.state === 'running' ? [{ x, until: v.until }] : []));
  const done = trials.filter((x) => x.done);
  return (
    <>
      {now.map(({ x, v }) => {
        if (v.state !== 'due') return null;
        const [title, tone, text] = RESULT[v.result];
        return (
          <article class={'card tip trial tone-' + tone}>
            <p class="tip-link">Did it help? Since {fmtDay(x.at, false)}</p>
            <p class="tip-title">{x.title}: {title.toLowerCase()}</p>
            {v.after && x.before && (
              <div class="trial-nums">
                <div><span class="stat-label">4 weeks before</span><strong class="stat-num">{pc(x.before)}</strong></div>
                <div><span class="stat-label">Since the change</span><strong class={'stat-num ' + (v.result === 'better' ? 'ok-text' : v.result === 'worse' ? 'warn-text' : '')}>{pc(v.after)}</strong></div>
              </div>
            )}
            <p class="tip-body">{text} <Info>Strength growth per 4 weeks of the {x.lifts.length === 1 ? 'lift' : `${x.lifts.length} lifts`} this touched, from counted sessions. Only a difference bigger than the usual spread counts as a result. Other things changed in these weeks too, so read it as a hint, not proof.</Info></p>
            <div class="row-gap">
              {x.undo && <button class={v.result === 'worse' ? 'primary' : 'secondary'} onClick={() => onAnswer(x, 'undone', v.after)}>Put it back</button>}
              <button class={v.result === 'worse' && x.undo ? 'secondary' : 'primary'} onClick={() => onAnswer(x, x.undo ? 'kept' : 'closed', v.after)}>{x.undo ? 'Keep it' : 'OK'}</button>
            </div>
          </article>
        );
      })}
      {(running.length > 0 || done.length > 0) && (
        <section class="card">
          {running.length > 0 && <h2 class="card-title">Being checked <Info>Changes you made from a tip. {TRIAL_DAYS / 7} weeks later the app compares your strength before and after, and you keep the change or put it back.</Info></h2>}
          {running.map(({ x, until }) => <div class="list-row"><span>{x.title}</span><span class="muted small nowrap">result {fmtDay(until, false)}</span></div>)}
          {done.length > 0 && <button class="link" aria-expanded={past} onClick={() => setPast(!past)}>{past ? 'Hide' : 'Show'} {done.length} past result{done.length === 1 ? '' : 's'}</button>}
          {past && [...done].reverse().map((x) => (
            <div class="list-row"><span>{x.title}<small class="muted block">{fmtDay(x.at, false)} · {x.done!.as === 'undone' ? 'put back' : x.done!.as === 'kept' ? 'kept' : 'done'}</small></span>
              {x.before && x.done!.after && <span class="small nowrap">{pc(x.before)} → <strong>{pc(x.done!.after)}</strong></span>}</div>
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
        {tip.route && !tip.cta && <button class="link inline" onClick={() => go(tip.route!)}>Open</button>}
        {tip.group !== 'patterns' && <button class="link inline muted" onClick={onSnooze} title={`Hide for ${days} days`}>Not now</button>}
        {tip.cta && <button class="primary pill" onClick={() => go(tip.route!)}>{tip.cta}</button>}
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
