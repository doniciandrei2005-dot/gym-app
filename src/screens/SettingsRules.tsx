// Settings > your numbers: every per-user rule that has a simple number, date or switch, grouped by area.
// Each group opens a panel; saving writes only the changed fields into user_settings (merged with the rest).
import { useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { saveSettings } from '../lib/settings';
import { go } from '../lib/route';
import { Sheet, Switch } from './ui';

type Kind = 'number' | 'int' | 'date' | 'bool' | 'choice' | 'list';
interface Field { path: string; label: string; kind: Kind; unit?: string; hint?: string; nullable?: boolean; placeholder?: string; options?: [string, string][] }
interface Group { key: string; title: string; summary: (s: Settings) => string; fields: Field[]; note?: string; link?: { label: string; to: 'program' } }

const get = (s: unknown, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), s);
function nest(path: string, v: unknown): Record<string, unknown> {
  return path.split('.').reverse().reduce<unknown>((acc, k) => ({ [k]: acc }), v) as Record<string, unknown>;
}
const num = (x: unknown) => (x === null || x === undefined || x === '' ? '–' : String(x));

export const GROUPS: Group[] = [
  {
    key: 'training', title: 'Training',
    summary: (s) => `Rest ${s.training.restSeconds} s · up to ${s.training.maxSessionsInARow} days in a row`,
    fields: [
      { path: 'training.restSeconds', label: 'Rest between sets', kind: 'int', unit: 's' },
      { path: 'training.autoRestTimer', label: 'Start the rest timer by itself after each set', kind: 'bool' },
      { path: 'training.usualDrop', label: 'Sets 2 and 3 follow your usual drop', hint: 'Set 1 still asks for one more rep. Later sets ask for set 1 minus the reps you usually lose on that lift (last 5 sessions). Off: one more rep on every set.', kind: 'bool' },
      { path: 'training.adaptiveRest.enabled', label: 'Adapt rest to how tired the muscle is after each set', kind: 'bool' },
      { path: 'training.adaptiveRest.minSeconds', label: 'Adaptive rest from', kind: 'int', unit: 's' },
      { path: 'training.adaptiveRest.maxSeconds', label: 'Adaptive rest up to', kind: 'int', unit: 's' },
      { path: 'training.maxSessionsInARow', label: 'Sessions in a row before a rest day', kind: 'int' },
      { path: 'training.reducedSessionSets', label: 'Sets per exercise on a reduced day', kind: 'int' },
      { path: 'training.deloadUntil', label: 'Deload week until (fewer sets, not counted)', kind: 'date', nullable: true, placeholder: 'no deload' },
      { path: 'training.e1rmWindowDays', label: 'Days of history for the base e1RM', kind: 'int', unit: 'days' },
    ],
    link: { label: 'Program, exercises and rep ranges', to: 'program' },
  },
  {
    key: 'recovery', title: 'Recovery',
    summary: (s) => `Sleep goal ${s.recovery.sleepTargetH} h · HRV: your own range`,
    fields: [
      { path: 'recovery.sleepTargetH', label: 'Sleep goal', kind: 'number', unit: 'h' },
      { path: 'recovery.dayTags', label: 'Day tags on the morning check-in', kind: 'list', hint: 'Separated by commas, up to 20.' },
      { path: 'recovery.shortSleepH', label: 'Short night (session doesn\'t count against progress) under', kind: 'number', unit: 'h' },
      { path: 'recovery.restSleepBelowH', label: 'Rest day after a night under', kind: 'number', unit: 'h', nullable: true, placeholder: 'off' },
      { path: 'recovery.reduceHrvBelow', label: 'Go lighter when HRV is under (only until 14 mornings give your own range)', kind: 'int', unit: 'ms', nullable: true, placeholder: 'off' },
      { path: 'recovery.restRestingHrAbove', label: 'Rest when resting HR is over', kind: 'int', unit: 'bpm', nullable: true, placeholder: 'off' },
    ],
    note: 'The morning notification uses the same numbers.',
  },
  {
    key: 'body', title: 'Body and check-ins',
    summary: (s) => `Every ${s.body.checkinEveryDays} days · height ${num(s.body.checkin.heightCm)} cm`,
    fields: [
      { path: 'body.startDate', label: 'Day 1 (for "since start")', kind: 'date' },
      { path: 'body.goalWeightKg', label: 'Goal weight (for the goal date)', kind: 'number', unit: 'kg', nullable: true, placeholder: 'none' },
      { path: 'body.goalBy', label: 'Reach it by (optional)', kind: 'date', nullable: true, placeholder: 'no date' },
      { path: 'body.weighRemindUntilHour', label: 'Weigh-in reminder on Today until', kind: 'int', unit: 'h' },
      { path: 'body.checkinEveryDays', label: 'Check-in every', kind: 'int', unit: 'days' },
      { path: 'body.checkin.heightCm', label: 'Height', kind: 'number', unit: 'cm', nullable: true },
      { path: 'body.checkin.remindDaysBefore', label: 'Remind me this many days before', kind: 'int' },
      { path: 'body.checkin.skipAfterDaysLate', label: 'Count as skipped after days late', kind: 'int' },
    ],
  },
  {
    key: 'food', title: 'Food and lifestyle',
    summary: (s) => `${s.lifestyle.partyDaysPerMonth} party days a month · check every ${s.nutrition.targetCheck.everyDays} days`,
    fields: [
      { path: 'lifestyle.partyDaysPerMonth', label: 'Party days allowed per month', kind: 'int' },
      { path: 'intake.waterMlPerKg', label: 'Water per kg of body weight', kind: 'int', unit: 'ml' },
      { path: 'intake.waterMlPerHourTraining', label: 'Extra water per hour of training', kind: 'int', unit: 'ml' },
      { path: 'intake.waterGlassMl', label: 'One water tap', kind: 'int', unit: 'ml' },
      { path: 'intake.waterBottleMl', label: 'Your bottle', kind: 'int', unit: 'ml' },
      { path: 'intake.caffeineMg', label: 'One coffee tap', kind: 'int', unit: 'mg' },
      { path: 'intake.caffeineCutoffH', label: 'No caffeine this many hours before bed', kind: 'number', unit: 'h' },
      { path: 'nutrition.cycling.on', label: 'Calorie cycling: more on training days, less on rest days', kind: 'bool', hint: 'Same weekly total; the difference is carbs. Protein stays the same every day.' },
      { path: 'nutrition.cycling.plus', label: 'Extra on a training day', kind: 'int', unit: 'kcal' },
      { path: 'nutrition.targetCheck.everyDays', label: 'Target check every', kind: 'int', unit: 'days' },
      { path: 'nutrition.targetCheck.stepKcal', label: 'Calories changed per check', kind: 'int', unit: 'kcal' },
      { path: 'nutrition.targetCheck.lowerIfWaistUpCm', label: 'Lower calories when the waist rises by', kind: 'number', unit: 'cm', nullable: true, placeholder: 'off' },
    ],
    note: 'Calorie and macro targets come from the target check in Stats › Food, so each change keeps its reason.',
  },
  {
    key: 'cardio', title: 'Cardio',
    summary: (s) => `${s.cardio.goal === 'build' ? 'build' : 'hold'} fitness · 4x4 step ${s.cardio.fourByFour.wattsStep} W · sprints ${s.cardio.sprint.enabled ? 'on' : 'off'}`,
    fields: [
      { path: 'cardio.fourByFour.startWatts', label: '4x4 start watts', kind: 'int', unit: 'W', nullable: true, hint: 'Only used before your first 4x4.' },
      { path: 'cardio.fourByFour.wattsStep', label: 'Watts added after a clean 4x4', kind: 'int', unit: 'W', hint: 'Double when heart rate stayed under the band.' },
      { path: 'cardio.fourByFour.hrBandAuto', label: 'Peak HR band follows my max heart rate', kind: 'bool' },
      { path: 'cardio.fourByFour.hrBand.min', label: 'My own peak HR band from', kind: 'int', unit: 'bpm', nullable: true, hint: 'Changing it turns "follows my max" off.' },
      { path: 'cardio.fourByFour.hrBand.max', label: 'My own peak HR band to', kind: 'int', unit: 'bpm', nullable: true },
      { path: 'cardio.sprint.enabled', label: 'Sprint finisher after push and pull', kind: 'bool' },
      { path: 'cardio.steps.dailyGoal', label: 'Daily steps goal', kind: 'int', nullable: true, placeholder: 'none: my 4-week average' },
    ],
  },
  {
    key: 'profile', title: 'About you',
    summary: (s) => `${s.profile.sex === 'female' ? 'Female' : 'Male'} · born ${num(s.profile.birthYear)}`,
    fields: [
      { path: 'profile.birthYear', label: 'Birth year', kind: 'int', nullable: true, hint: 'For VO2max norms by age.' },
      { path: 'profile.sex', label: 'Norms for', kind: 'choice', options: [['male', 'Men'], ['female', 'Women']] },
    ],
  },
  {
    key: 'tips', title: 'Tips',
    summary: (s) => `Protein ${s.tips.protein.floorPerKg} g/kg · ${s.tips.setsPerMuscle.min}-${s.tips.setsPerMuscle.max} sets per muscle`,
    fields: [
      { path: 'tips.protein.floorPerKg', label: 'Protein minimum', kind: 'number', unit: 'g per kg' },
      { path: 'tips.protein.deficitPerKgLean', label: 'Protein on a deficit', kind: 'number', unit: 'g per kg lean mass' },
      { path: 'tips.protein.perMealPerKg', label: 'Protein per meal', kind: 'number', unit: 'g per kg' },
      { path: 'tips.protein.meals', label: 'Meals with that much protein', kind: 'int' },
      { path: 'tips.fibrePer1000Kcal', label: 'Fibre', kind: 'number', unit: 'g per 1000 kcal' },
      { path: 'tips.saltMaxG', label: 'Salt at most', kind: 'number', unit: 'g a day' },
      { path: 'tips.fatMinPct', label: 'Fat at least', kind: 'int', unit: '% of kcal' },
      { path: 'tips.sleepMinH', label: 'Sleep average at least', kind: 'number', unit: 'h' },
      { path: 'tips.steps.healthMin', label: 'Steps a day at least', kind: 'int' },
      { path: 'tips.setsPerMuscle.min', label: 'Hard sets per muscle per week from', kind: 'int' },
      { path: 'tips.setsPerMuscle.max', label: 'Hard sets per muscle per week to', kind: 'int' },
      { path: 'tips.minTimesPerWeek', label: 'Train each muscle at least', kind: 'int', unit: 'times a week' },
      { path: 'tips.cardioMinutesPerWeek', label: 'Cardio per week', kind: 'int', unit: 'min' },
      { path: 'tips.breakDays', label: 'Fewer sets after a break of', kind: 'int', unit: 'days' },
      { path: 'tips.snoozeDays', label: '"Not now" hides a tip for', kind: 'int', unit: 'days' },
    ],
    note: 'Each tip names its study. These are the starting values from those studies; change them if your coach says otherwise.',
  },
  {
    key: 'game', title: 'Game',
    summary: (s) => s.game.enabled ? `On · session ${s.game.xp.session} XP · up to ${s.game.dailyCap} a day` : 'Off (XP still counts in the background)',
    fields: [
      { path: 'game.enabled', label: 'Show the game (level, XP bars, quests)', kind: 'bool', hint: 'Off hides it, for a deload or a busy week. XP keeps counting, nothing is lost.' },
      { path: 'game.xp.session', label: 'Session done', kind: 'int', unit: 'XP' },
      { path: 'game.xp.restAsTold', label: 'Rest day the app asked for', kind: 'int', unit: 'XP' },
      { path: 'game.xp.foodOnTarget', label: 'Food on target', kind: 'int', unit: 'XP' },
      { path: 'game.xp.protein', label: 'Protein minimum', kind: 'int', unit: 'XP' },
      { path: 'game.xp.sleep', label: 'Sleep goal night', kind: 'int', unit: 'XP' },
      { path: 'game.xp.weighIn', label: 'Weigh-in', kind: 'int', unit: 'XP' },
      { path: 'game.xp.creatine', label: 'Creatine', kind: 'int', unit: 'XP' },
      { path: 'game.xp.fourByFour', label: 'Hard cardio (once a week)', kind: 'int', unit: 'XP' },
      { path: 'game.xp.sprint', label: 'Sprint finisher', kind: 'int', unit: 'XP' },
      { path: 'game.xp.checkin', label: 'Check-in', kind: 'int', unit: 'XP' },
      { path: 'game.xp.quest', label: 'Each quest', kind: 'int', unit: 'XP' },
      { path: 'game.xp.allQuests', label: 'All quests in a week', kind: 'int', unit: 'XP' },
      { path: 'game.dailyCap', label: 'Most XP in one day', kind: 'int', unit: 'XP' },
      { path: 'game.streak.foodDays', label: 'Food on target days for a week on plan', kind: 'int', unit: 'of 7' },
      { path: 'game.streak.pauseDays', label: 'Sick or away days that pause a week', kind: 'int' },
      { path: 'game.shield.everyWeeks', label: 'Streak shield every', kind: 'int', unit: 'weeks on plan' },
      { path: 'game.quests.max', label: 'Quests per week (check-in on top)', kind: 'int' },
      { path: 'game.muscleLevelPct', label: 'One muscle level per', kind: 'number', unit: '% stronger' },
    ],
    note: 'Changing XP values works them out again for all your history, so your level can move.',
  },
  {
    key: 'scorecard', title: 'Weekly scorecard',
    summary: (s) => `Planned sessions: ${s.scorecard.plannedSessionsPerWeek ?? 'your 4-week average'}`,
    fields: [
      { path: 'scorecard.plannedSessionsPerWeek', label: 'Sessions planned per week', kind: 'int', nullable: true, placeholder: 'my 4-week average' },
    ],
  },
];

export function RulesSettings({ s, onSaved }: { s: Settings; onSaved: () => void }) {
  const [open, setOpen] = useState<Group | null>(null);
  return (
    <section class="card">
      <h2 class="card-title">Your numbers</h2>
      {GROUPS.map((g) => (
        <button class="list-row" onClick={() => setOpen(g)}>
          <span><strong>{g.title}</strong><span class="muted small" style="display:block">{g.summary(s)}</span></span>
          <span class="chev muted">›</span>
        </button>
      ))}
      {open && <GroupSheet g={open} s={s} onClose={() => setOpen(null)} onSaved={onSaved} />}
    </section>
  );
}

function GroupSheet({ g, s, onClose, onSaved }: { g: Group; s: Settings; onClose: () => void; onSaved: () => void }) {
  const init = Object.fromEntries(g.fields.map((f) => [f.path, get(s, f.path)]));
  const [vals, setVals] = useState<Record<string, unknown>>(Object.fromEntries(g.fields.map((f) => [f.path, f.kind === 'bool' ? !!init[f.path] : f.kind === 'list' ? ((init[f.path] as string[] | undefined) ?? []).join(', ') : init[f.path] ?? ''])));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  function parse(f: Field, raw: unknown): { ok: boolean; v: unknown } {
    if (f.kind === 'bool') return { ok: true, v: !!raw };
    if (f.kind === 'choice') return { ok: true, v: raw };
    if (f.kind === 'list') { const xs = String(raw ?? '').split(',').map((x) => x.trim().slice(0, 30)).filter(Boolean); return { ok: xs.length <= 20, v: [...new Set(xs)] }; }
    const t = String(raw ?? '').trim().replace(',', '.');
    if (t === '') return f.nullable ? { ok: true, v: null } : { ok: false, v: null };
    if (f.kind === 'date') return { ok: /^\d{4}-\d{2}-\d{2}$/.test(t), v: t };
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0) return { ok: false, v: null };
    return { ok: true, v: f.kind === 'int' ? Math.round(n) : n };
  }
  const parsed = g.fields.map((f) => ({ f, ...parse(f, vals[f.path]) }));
  const bad = parsed.find((p) => !p.ok);

  async function submit() {
    let change: Record<string, unknown> = {};
    for (const p of parsed) {
      if (p.v === init[p.f.path] || (p.v === null && init[p.f.path] == null)) continue;
      change = mergeInto(change, nest(p.f.path, p.v));
    }
    // The HR band is stored as one value: both ends or nothing.
    if (g.key === 'cardio') {
      const lo = parsed.find((p) => p.f.path.endsWith('hrBand.min'))!.v as number | null;
      const hi = parsed.find((p) => p.f.path.endsWith('hrBand.max'))!.v as number | null;
      const fb = ((change.cardio as Record<string, unknown> | undefined)?.fourByFour ?? {}) as Record<string, unknown>;
      delete fb.hrBand;
      if (lo !== (s.cardio.fourByFour.hrBand?.min ?? null) || hi !== (s.cardio.fourByFour.hrBand?.max ?? null)) {
        change = mergeInto(change, { cardio: { fourByFour: { hrBand: lo !== null && hi !== null ? { min: lo, max: hi } : null, ...(lo !== null && hi !== null ? { hrBandAuto: false } : {}) } } });
      }
    }
    if (!Object.keys(change).length) { onClose(); return; }
    setBusy(true);
    try { await saveSettings(change); onSaved(); onClose(); }
    catch (e) { setErr(navigator.onLine ? (e as Error).message : 'Needs a connection.'); }
    finally { setBusy(false); }
  }

  return (
    <Sheet title={g.title} onClose={onClose} closeLabel="Cancel">
      <div class="form">
        {g.fields.map((f) => f.kind === 'choice' ? (
          <label>
            {f.label}
            <div class="segmented" role="group" aria-label={f.label}>
              {f.options!.map(([v, l]) => <button type="button" class={vals[f.path] === v ? 'seg on' : 'seg'} aria-pressed={vals[f.path] === v} onClick={() => setVals({ ...vals, [f.path]: v })}>{l}</button>)}
            </div>
          </label>
        ) : f.kind === 'bool' ? (
          <Switch label={f.label} hint={f.hint ?? ''} checked={!!vals[f.path]} onChange={(v) => setVals({ ...vals, [f.path]: v })} />
        ) : (
          <label>
            {f.label}{f.unit ? `, ${f.unit}` : ''}
            {f.kind === 'date'
              ? <input type="date" value={String(vals[f.path] ?? '')} onInput={(e) => setVals({ ...vals, [f.path]: (e.target as HTMLInputElement).value })} />
              : <input type="text" inputMode={f.kind === 'list' ? 'text' : f.kind === 'int' ? 'numeric' : 'decimal'} placeholder={f.placeholder ?? ''} value={String(vals[f.path] ?? '')}
                  onInput={(e) => setVals({ ...vals, [f.path]: (e.target as HTMLInputElement).value })} />}
            {f.hint && <span class="hint">{f.hint}</span>}
          </label>
        ))}
        {g.note && <p class="hint">{g.note}</p>}
        {g.link && <button class="link" style="text-align:left" onClick={() => { onClose(); go(g.link!.to); }}>{g.link.label} ›</button>}
        {bad && <p class="note">Check "{bad.f.label}": {bad.f.kind === 'list' ? 'up to 20, separated by commas' : `a number${bad.f.nullable ? ', or empty for none' : ''}`}.</p>}
        {err && <p class="note">{err}</p>}
        <button class="primary" disabled={!!bad || busy} onClick={submit}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </Sheet>
  );
}

function mergeInto(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const cur = out[k];
    out[k] = cur && typeof cur === 'object' && v && typeof v === 'object' ? mergeInto(cur as Record<string, unknown>, v as Record<string, unknown>) : v;
  }
  return out;
}
