// Program lab (idea 129): versions of your program drafted from your own numbers, next to the one you have.
// Nothing changes until you tap Use; the program you leave is kept and comes back with one tap.
import { useMemo, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { useTraining, type TrainingData } from '../data/training';
import { useBody, type BodyData } from '../data/body';
import { useBodyLog, type BodyLog } from '../data/bodylog';
import type { Settings } from '../config/defaults';
import type { Exercise } from '../rules/types';
import { applyDraft, applySplit, beforeAfter, exerciseFor, labInputs, switchTo, type BeforeAfter } from '../data/programlab';
import { changesOf, liftsOf, LOWER, upperLower, clone, evener, focusOn, MAX_SETS, measure, programOf, sameProgram, shorter, whyOf, type LabContext, type LabNumbers, type LabProgram } from '../rules/programlab';
import { fmtDay } from '../lib/dates';
import { dayLabel } from '../lib/days';
import { Info, Loading, Sheet, Switch } from './ui';

type Key = 'evener' | 'shorter' | 'focus' | 'split';
const TABS: [Key, string][] = [['evener', 'Evener'], ['shorter', 'Shorter'], ['focus', 'Focus']];
const SPLIT: [Key, string] = ['split', 'Upper/lower'];
const LINE: Record<Key, string> = {
  evener: 'Same session length. Sets move from muscles that get plenty to the ones that get least.',
  shorter: 'About a fifth less time in the gym. Every muscle keeps enough to hold or grow, but growth will be a little slower.',
  split: 'Two days instead of three, so each muscle comes round more often. That helps strength more than size. Fewer different lifts, and no session longer than your longest now.',
  focus: 'Same session length. The muscles you pick get more sets; the others give some up.',
};

export function ProgramLab() {
  const s = useSettings();
  const [t, err, , setT] = useTraining(10 * 60_000);
  const [b] = useBody();
  const [log] = useBodyLog();
  if (!s || !t) return <Loading err={err} />;
  if (!t.slots.length) return <section class="card empty">No program yet.</section>;
  // A new program starts the page afresh.
  return <Lab key={t.programVersionId ?? ''} s={s} t={t} b={b} log={log} setT={setT} />;
}

function Lab({ s, t, b, log, setT }: { s: Settings; t: TrainingData; b: BodyData | null; log: BodyLog | null; setT: (t: TrainingData) => void }) {
  const [key, setKey] = useState<Key>('evener');
  const [picked, setPicked] = useState<string[] | null>(null);
  const [healthy, setHealthy] = useState(false);
  const [mine, setMine] = useState<Partial<Record<Key, LabProgram>>>({});
  const [confirm, setConfirm] = useState(false);
  const input = useMemo(() => labInputs(t, s, b, log), [t, s, b, log]);
  const name = (m: string) => s.muscles[m] ?? m;
  const now = useMemo(() => programOf(t.slots, s.training.rotation), [t, s]);

  // Muscles you can pick: every one some exercise can train. Starts with the ones behind the others.
  const pickable = useMemo(() => Object.keys(s.muscles).filter((m) => m !== 'abs' && (Object.values(now.days).flat().some((x) => input.exOf(x.exerciseId)?.muscle === m) || exerciseFor(t, m))), [t, s, now, input]);
  const focus = picked ?? (input.lagging ?? []).filter((m) => pickable.includes(m)).slice(0, 2);

  const { ctx, drafts, added } = useMemo(() => {
    const extra: Exercise[] = [], add: { muscle: string; exerciseId: string; day: string }[] = [];
    for (const m of focus) {
      if (Object.values(now.days).flat().some((x) => input.exOf(x.exerciseId)?.muscle === m)) continue;
      const e = exerciseFor(t, m);
      if (!e) continue;
      extra.push(e.ex);
      add.push({ muscle: m, exerciseId: e.ex.id, day: e.ex.day_type && now.days[e.ex.day_type] ? e.ex.day_type : now.days[LOWER.has(m) ? 'lower' : 'upper'] ? (LOWER.has(m) ? 'lower' : 'upper') : now.rotation[now.rotation.length - 1] });
    }
    // Upper/lower has room for calves when you train none.
    const has = Object.values(now.days).flat().some((x) => input.exOf(x.exerciseId)?.muscle === 'calves');
    const calf = has ? null : extra.find((e) => e.muscle === 'calves') ?? exerciseFor(t, 'calves')?.ex;
    if (calf && !extra.includes(calf)) extra.push(calf);
    const ctx: LabContext = { ...input, exOf: (id) => input.exOf(id) ?? extra.find((e) => e.id === id), hurting: healthy ? [] : input.hurting };
    return { ctx, added: extra, drafts: { evener: evener(now, ctx), shorter: shorter(now, ctx), focus: focusOn(now, ctx, focus, add), split: upperLower(now, ctx, calf ? [{ muscle: 'calves', exerciseId: calf.id }] : []) } as Record<Key, LabProgram> };
  }, [t, now, input, healthy, focus.join()]);

  const tabs = now.days.upper ? TABS : [...TABS, SPLIT], split = key === 'split';
  const p = mine[key] ?? drafts[key];
  const edit = (f: (q: LabProgram) => void) => { const q = clone(p); f(q); setMine({ ...mine, [key]: q }); };
  const reset = () => { const m = { ...mine }; delete m[key]; setMine(m); };
  const a = useMemo(() => measure(now, ctx), [now, ctx]);
  const n = useMemo(() => measure(p, ctx), [p, ctx]);
  const changes = changesOf(now, p, ctx);
  const same = sameProgram(now, p, ctx);
  const lifts = split ? liftsOf(now, p, ctx) : [];
  const [busy, setBusy] = useState(false), [fail, setFail] = useState('');
  const use = async () => {
    if (!split) { setT(applyDraft(t, p, title, added)); setConfirm(false); scrollTo(0, 0); return; }
    setBusy(true); setFail('');
    try { setT(await applySplit(t, s, p, title, added)); scrollTo(0, 0); } catch (e) { setFail(navigator.onLine ? (e as Error).message : 'You need a connection to change your days.'); setBusy(false); }
  };
  const title = [...TABS, SPLIT].find(([k]) => k === key)![1];
  // Where each day comes from: a day you mixed in from another version, or your own edit.
  const source = (day: string): Key | 'now' | null => {
    const as = JSON.stringify(p.days[day]);
    if (as === JSON.stringify(drafts[key].days[day])) return key;
    if (as === JSON.stringify(now.days[day])) return 'now';
    return TABS.find(([k]) => JSON.stringify(drafts[k].days[day]) === as)?.[0] ?? null;
  };
  const hurtingHere = input.hurting?.filter((m) => pickable.includes(m)) ?? [];

  return (
    <>
      <div class="segmented" role="group" aria-label="Version">
        {tabs.map(([k, l]) => <button class={k === key ? 'seg on' : 'seg'} aria-pressed={k === key} onClick={() => setKey(k)}>{l}{mine[k] && <small>edited</small>}</button>)}
      </div>
      <section class="card">
        <p class="pl-line">{LINE[key]} <Info>Drafted from your last weeks: {input.perWeek} sessions a week and {input.perSetMin.toFixed(1)} minutes per set{input.ownPace ? '' : ' (standard numbers until you have more sessions)'}. Abs are left out and stay as they are. How many sets help comes from studies, because your own history does not show it clearly for most muscles.</Info></p>
        {key === 'focus' && <div class="chips" role="group" aria-label="Muscles to focus on">
          {pickable.map((m) => <button class={'chip' + (focus.includes(m) ? ' on' : '')} aria-pressed={focus.includes(m)}
            onClick={() => { setPicked(focus.includes(m) ? focus.filter((x) => x !== m) : [...focus, m].slice(-2)); const x = { ...mine }; delete x.focus; setMine(x); }}>{name(m)}</button>)}
        </div>}
        {key === 'focus' && !focus.length && <p class="note">Pick one or two muscles.</p>}
        {key === 'focus' && !healthy && focus.some((m) => hurtingHere.includes(m)) && <p class="note">{focus.filter((m) => hurtingHere.includes(m)).map(name).join(' and ')} hurt lately, so this version adds no sets there.</p>}
        {hurtingHere.length > 0 && <Switch label="Plan as if nothing hurts" checked={healthy} onChange={(v) => { setHealthy(v); setMine({}); }}
          hint={`${input.hurtLifts.join(', ')} hurt in the last 4 weeks. ${healthy ? 'Wait with this version until that is gone' : `No sets are added to ${hurtingHere.map(name).join(' or ').toLowerCase()}`}`} />}
      </section>

      {same ? <section class="card empty">{key === 'focus' && !focus.length ? 'Your program, unchanged.' : 'No change is worth making here: your program already does this.'}</section> : <Tiles a={a} n={n} />}
      {!same && <Bars a={a} n={n} focus={key === 'focus' ? focus : []} name={name} />}

      <h2 class="section-title">Day by day</h2>
      {Object.keys(p.days).map((day) => (
        <section class="card">
          <div class="card-head"><h3 class="card-title">{dayLabel(day)}</h3><span class="muted small">{split ? '' : `${sum(a, day)} → `}{sum(n, day)} min</span></div>
          {!split && <div class="chips pl-src" role="group" aria-label={`${dayLabel(day)} from`}>
            <span class="muted small">Take from</span>
            {([['now', 'Now'], ...TABS] as [Key | 'now', string][]).map(([k, l]) => <button class={'chip' + (source(day) === k ? ' on' : '')} aria-pressed={source(day) === k}
              onClick={() => edit((q) => { q.days[day] = (k === 'now' ? now : drafts[k]).days[day].map((x) => ({ ...x })); })}>{l}</button>)}
          </div>}
          {p.days[day].map((x, i) => {
            const c = split ? undefined : changes.find((z) => z.day === day && z.exerciseId === x.exerciseId), l = lifts.find((z) => z.exerciseId === x.exerciseId), ex = ctx.exOf(x.exerciseId);
            return (
              <div class="pl-ex">
                <div><span>{ex?.name ?? '?'}{(c?.from === 0 || l?.from === 0) && <strong class="ok-text"> new</strong>}</span>{c && <small class="muted">{whyOf(c, ctx, key === 'focus' ? focus : [], name)}</small>}{l && <small class="muted">{l.from === l.to ? `${l.to} sets a week, as now.` : `${l.from ? `${l.from} → ` : ''}${l.to} sets a week.`} {l.muscle && `${name(l.muscle)} in all: ${l.muscleFrom} → ${l.muscleTo}.`}</small>}</div>
                <span class="mini-stepper">
                  <button aria-label={`One set fewer of ${ex?.name}`} disabled={x.sets <= 1} onClick={() => edit((q) => { q.days[day][i].sets--; })}>−</button>
                  <span class={c ? (c.to > c.from ? 'pl-up' : 'pl-down') : ''}>{c && <s>{c.from}</s>} {x.sets}</span>
                  <button aria-label={`One set more of ${ex?.name}`} disabled={x.sets >= Math.max(MAX_SETS, 8)} onClick={() => edit((q) => { q.days[day][i].sets++; })}>+</button>
                </span>
              </div>
            );
          })}
        </section>
      ))}
      {split && lifts.some((l) => !l.to) && <section class="card">
        <h3 class="card-title">Left out</h3>
        {lifts.filter((l) => !l.to).map((l) => <div class="pl-ex"><div><span>{ctx.exOf(l.exerciseId)?.name}</span>{l.muscle && <small class="muted">{name(l.muscle)} in all: {l.muscleFrom} → {l.muscleTo} sets a week.</small>}</div></div>)}
      </section>}
      {mine[key] && <button class="link center-link" onClick={reset}>Undo my edits to this version</button>}
      {!same && <button class="primary pl-use" onClick={() => setConfirm(true)}>Use this program</button>}
      <Programs t={t} s={s} setT={setT} />
      <Check t={t} s={s} />
      {confirm && (
        <Sheet title={`Use “${title}”?`} onClose={() => setConfirm(false)} closeLabel="Not now">
          <p>{split ? `${now.rotation.map(dayLabel).join(', ').replace(/, ([^,]*)$/, ' and $1')} become Upper and Lower.` : `${changes.length} exercise${changes.length === 1 ? ' changes' : 's change'}.`} It counts from the next session you start. Weights, rep ranges and history stay the same.</p>
          <p class="muted small">Your program now is kept. You can bring it back here at any time.</p>
          {split && <p class="muted small">The first-set check, the hard rides and the sprint finisher follow the new days.</p>}
          {fail && <p class="note">{fail}</p>}
          <button class="primary" disabled={busy} onClick={use}>{busy ? 'Saving…' : 'Use this program'}</button>
        </Sheet>
      )}
    </>
  );
}

const sum = (n: LabNumbers, day: string) => n.days.find((d) => d.day === day)?.minutes ?? 0;
const hours = (m: number) => (m / 60).toFixed(1);
const signed = (x: number, u: string) => (x === 0 ? 'same as now' : `${x > 0 ? '+' : '−'}${Math.abs(Math.round(x * 10) / 10)} ${u} vs now`);

function Tiles({ a, n }: { a: LabNumbers; n: LabNumbers }) {
  const top = (x: LabNumbers) => Math.max(...x.days.map((d) => d.minutes));
  const low = (x: LabNumbers) => x.muscles.filter((m) => m.times > 0).slice(0, 5).reduce((k, m) => k + m.sets, 0) / 5;
  const tile = (l: string, v: string, u: string, c: string) => <div class="stat-tile"><span class="stat-label">{l}</span><strong class="stat-num">{v}<small> {u}</small></strong><span class="stat-change muted">{c}</span></div>;
  return (
    <div class="stat-tiles">
      {tile('Longest session', String(top(n)), 'min', signed(top(n) - top(a), 'min'))}
      {tile('Lifting a week', hours(n.weekMinutes), 'h', signed((n.weekMinutes - a.weekMinutes) / 60, 'h'))}
      {tile('Sets a week', String(n.weekSets), '', signed(n.weekSets - a.weekSets, ''))}
      {tile('Your 5 least-trained', low(n).toFixed(1), 'sets', signed(low(n) - low(a), 'sets'))}
    </div>
  );
}

/** Weekly sets per muscle: the bar is this version, the line is now. A table with frequency and recovery opens under it. */
function Bars({ a, n, focus, name }: { a: LabNumbers; n: LabNumbers; focus: string[]; name: (m: string) => string }) {
  const [more, setMore] = useState(false);
  const was = new Map(a.muscles.map((m) => [m.muscle, m]));
  const max = Math.max(1, ...a.muscles.map((m) => m.sets), ...n.muscles.map((m) => m.sets));
  const rows = [...n.muscles, ...a.muscles.filter((m) => !n.muscles.some((x) => x.muscle === m.muscle)).map((m) => ({ ...m, sets: 0, times: 0, fresh: 100 }))];
  return (
    <section class="card">
      <h2 class="card-title">Sets a week per muscle <Info>Main muscles count a full set. Helpers count the share that studies measured for that movement. The bar is this version, the line is your program now.</Info></h2>
      <div class="pl-bars">
        {rows.map((m) => {
          const w = was.get(m.muscle)?.sets ?? 0, d = m.sets - w;
          return (
            <div class="pl-bar" role="img" aria-label={`${name(m.muscle)}: ${w} now, ${m.sets} in this version`}>
              <span class={focus.includes(m.muscle) ? 'pl-pick' : ''}>{name(m.muscle)}</span>
              <span class="pl-track"><i class={d > 0.05 ? 'up' : d < -0.05 ? 'down' : ''} style={{ width: `${(100 * m.sets) / max}%` }} /><b style={{ left: `${(100 * w) / max}%` }} /></span>
              <span class="pl-val">{Math.abs(d) > 0.05 && <small class="muted">{w} → </small>}{m.sets}</span>
            </div>
          );
        })}
      </div>
      <button class="link" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Hide' : 'Show'} times a week and recovery</button>
      {more && <>
        <table class="pl-table">
          <thead><tr><th>Muscle</th><th>Times a week</th><th>Recovered</th></tr></thead>
          <tbody>{rows.map((m) => { const w = was.get(m.muscle); return <tr><td>{name(m.muscle)}</td><td>{w && w.times !== m.times ? `${w.times} → ` : ''}{m.times}</td><td>{w && w.fresh !== m.fresh ? `${w.fresh}% → ` : ''}{m.fresh}%</td></tr>; })}</tbody>
        </table>
        <p class="hint">Times a week counts days with 2 or more sets for the muscle. Recovered is how ready it is when its day comes back, if your sessions are spread evenly.</p>
      </>}
    </section>
  );
}

/** Every program you have had, and one tap to bring one back. */
function Programs({ t, s, setT }: { t: TrainingData; s: Settings; setT: (t: TrainingData) => void }) {
  const [busy, setBusy] = useState(''), [err, setErr] = useState('');
  const vs = t.versions ?? [];
  if (vs.length < 2) return null;
  async function back(id: string) {
    setBusy(id); setErr('');
    try { setT(await switchTo(t, s, id)); scrollTo(0, 0); } catch (e) { setErr(navigator.onLine ? (e as Error).message : 'You need a connection to bring a program back.'); setBusy(''); }
  }
  return (
    <section class="card">
      <h2 class="card-title">Your programs</h2>
      {vs.map((v) => (
        <div class="list-row"><span>{v.name}<small class="muted block">from {fmtDay(v.start_date, false)}</small></span>
          {v.active ? <span class="ok-text small">In use</span> : <button class="link" disabled={!!busy} onClick={() => back(v.id)}>{busy === v.id ? 'Bringing back…' : 'Go back to this'}</button>}</div>
      ))}
      {err && <p class="note">{err}</p>}
    </section>
  );
}

/** Four weeks after a change: strength, session time and sets, before against since. */
function Check({ t, s }: { t: TrainingData; s: Settings }) {
  const x = useMemo(() => beforeAfter(t, s), [t, s]);
  if (!x) return null;
  const g = (v: BeforeAfter['before']) => (v.growth ? `${v.growth.pct > 0 ? '+' : v.growth.pct < 0 ? '−' : ''}${Math.abs(v.growth.pct).toFixed(1)}%` : 'too few');
  return (
    <section class="card">
      <h2 class="card-title">Before and since {x.name} <Info>The 4 weeks before this program against the weeks since, up to 8. Strength is the average growth of the program's lifts per 4 weeks, from counted sessions. Food, sleep and illness changed too, so read it as a hint.</Info></h2>
      {!x.ready ? <p class="muted">Started {fmtDay(x.since, false)}. The comparison opens on {fmtDay(x.from, false)}.</p> : (
        <table class="pl-table">
          <thead><tr><th></th><th>Before</th><th>Since</th></tr></thead>
          <tbody>
            <tr><td>Strength per 4 weeks</td><td>{g(x.before)}</td><td>{g(x.after)}</td></tr>
            <tr><td>Session length</td><td>{x.before.minutes ?? '–'} min</td><td>{x.after.minutes ?? '–'} min</td></tr>
            <tr><td>Sets done a week</td><td>{x.before.setsPerWeek}</td><td>{x.after.setsPerWeek}</td></tr>
          </tbody>
        </table>
      )}
    </section>
  );
}
