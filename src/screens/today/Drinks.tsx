// Today: water against today's target (idea 53) and caffeine with its cutoff before bed (idea 52). Caffeine after
// the cutoff tags the next morning "Late caffeine" by itself, so Stats > Recovery learns what it costs you.
import { Info } from '../ui';
import { useEffect, useMemo } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { BodyData, RecoveryRow } from '../../data/body';
import { dayId } from '../../data/body';
import { save } from '../../data/outbox';
import { useIntake, addIntake, undoIntake } from '../../data/intake';
import { waterTarget, caffeineCutoff, lateCaffeine, sumOf, bedOfDay, foodIntake } from '../../rules/intake';
import type { FoodData } from '../../data/food';
import { lateMeal } from '../../rules/nutrition';
import { tonight, hhmm } from '../../rules/bedtime';
import { tagEffects } from '../../rules/tags';
import { verdictFor } from '../../rules/recovery';
import { addDays, fmtDay, localDate } from '../../lib/dates';

const TAG = 'Late caffeine', MEAL_TAG = 'Late meal';

/** Ticks "Late caffeine" and "Late meal" on the morning by itself. Apart from the card, so it also runs while Drinks is folded or hidden. */
export function AutoTags({ d, s, food, update }: { food: FoodData | null; d: BodyData; s: Settings; update: (d: BodyData) => void }) {
  const today = localDate(), it = s.intake;
  const taps = useIntake();
  const rows = useMemo(() => [...taps, ...(food ? foodIntake(food.entries.filter((e) => e.date >= addDays(today, -7)), new Map(food.foods.map((x) => [x.id, x]))) : [])], [taps, food, today]);
  const bed = useMemo(() => tonight(d.recovery, today, s.recovery.sleepTargetH).bed?.bed ?? null, [d, s]);
  // Yesterday's late caffeine and late meal tag this morning (once each; a tag you take off stays off). Both in one
  // go, after the food log is in, so one save can't undo the other.
  useEffect(() => {
    if (!food) return;
    const yesterday = addDays(today, -1);
    const row = d.recovery.find((r) => r.date === today) ?? null, has = row?.tags ?? [];
    const due = ([[TAG, `gym:autotag:${today}`, bed !== null && lateCaffeine(rows, yesterday, bed, it.caffeineCutoffH)],
      [MEAL_TAG, `gym:autotag-meal:${today}`, (s.recovery.dayTags ?? []).includes(MEAL_TAG) && lateMeal(food.entries, yesterday)]] as const)
      .filter(([, flag, on]) => on && !localStorage.getItem(flag));
    if (!due.length) return;
    due.forEach(([, flag]) => localStorage.setItem(flag, '1'));
    const add = due.map(([tag]) => tag as string).filter((x) => !has.includes(x));
    if (!add.length) return;
    (async () => {
      const id = row?.id ?? (await dayId(d.userId, today));
      const base: RecoveryRow = row ?? { id, date: today, sleep_h: null, hrv_ms: null, resting_hr: null, alcohol: null, away: null, illness: null, soreness: null };
      const next = { ...base, tags: [...(base.tags ?? []), ...add] };
      save('recovery_days', { id, date: today, alcohol: next.alcohol, away: next.away, illness: next.illness, soreness: next.soreness, tags: next.tags });
      update({ ...d, recovery: [...d.recovery.filter((r) => r.date !== today), next].sort((a, b) => a.date.localeCompare(b.date)) });
    })().catch(() => {});
  }, [rows, bed, food]);
  return null;
}

/** Days without a tap here after which the card folds (idea 179). */
export const DRINKS_IDLE_DAYS = 7;
/** The line for the folded card when nothing was tapped for a week; null while you use it. */
export function drinksIdle(taps: { date: string }[], today: string): string | null {
  const last = taps.reduce((m, x) => (x.date > m ? x.date : m), '');
  if (last > addDays(today, -DRINKS_IDLE_DAYS)) return null;
  return last ? `last used ${fmtDay(last, false)}` : 'water and caffeine';
}

export function DrinksCard({ d, s, weight, trainingMin, food }: { food: FoodData | null; d: BodyData; s: Settings; weight: number | null; trainingMin: number }) {
  const today = localDate();
  const taps = useIntake();
  // Drinks in the food log count themselves (idea 150).
  const logged = useMemo(() => food ? foodIntake(food.entries.filter((e) => e.date >= addDays(today, -7)), new Map(food.foods.map((x) => [x.id, x]))) : [], [food, today]);
  const rows = useMemo(() => [...taps, ...logged].sort((a, b) => a.taken_at.localeCompare(b.taken_at)), [taps, logged]);
  const it = s.intake;
  const water = sumOf(rows, 'water', today);
  const caffeine = sumOf(rows, 'caffeine', today);
  const target = waterTarget(weight, trainingMin, it.waterMlPerKg, it.waterMlPerHourTraining);
  const bed = useMemo(() => tonight(d.recovery, today, s.recovery.sleepTargetH).bed?.bed ?? null, [d, s]);
  const cut = bed !== null ? caffeineCutoff(bed, it.caffeineCutoffH) : null;
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const lastWater = [...taps].reverse().find((r) => r.kind === 'water' && r.date === today);
  const lastCaf = [...rows].reverse().find((r) => r.kind === 'caffeine' && r.date === today);
  const undoCaf = [...taps].reverse().find((r) => r.kind === 'caffeine' && r.date === today);
  const fromFood = { water: sumOf(logged, 'water', today), caffeine: sumOf(logged, 'caffeine', today) };

  // What late caffeine has cost you: nights tagged against the rest (last 90 days).
  const cost = useMemo(() => {
    const ctx = { trips: d.trips, partyDates: d.partyDates };
    const e = tagEffects(d.recovery.filter((r) => r.date >= addDays(today, -89)).map((r) => ({ tags: r.tags, sleep_h: r.sleep_h, score: verdictFor(d.recovery, r.date, ctx, s.recovery).score })));
    return e.find((x) => x.tag === TAG) ?? null;
  }, [d, s]);

  const pct = target ? Math.min(100, Math.round((water / target) * 100)) : 0;
  return (
    <section class="card drinks">
      <div class="card-head"><h2 class="card-title">Drinks {target && <Info>Target: {it.waterMlPerKg} ml per kg{trainingMin ? ` + ${Math.round((trainingMin / 60) * it.waterMlPerHourTraining / 50) * 50} ml for ${trainingMin} min of training` : ''}.</Info>}</h2>{target && <span class="muted small">{(water / 1000).toFixed(1)} of {(target / 1000).toFixed(1)} l</span>}</div>
      <div class="drink-row">
        <span aria-hidden="true">💧</span>
        <div class="effort-bar" aria-label={`Water ${water} of ${target ?? '?'} ml`}><span style={{ width: `${pct}%` }} /></div>
        <button class="small-btn" onClick={() => addIntake('water', it.waterGlassMl)}>+ {it.waterGlassMl} ml</button>
        <button class="small-btn" aria-label={`Add your bottle, ${it.waterBottleMl} ml`} onClick={() => addIntake('water', it.waterBottleMl)}>+ {it.waterBottleMl}</button>
        {lastWater && <button class="link inline small" onClick={() => undoIntake(lastWater.id)}>Undo</button>}
      </div>
      <div class="drink-row" style="margin-top:0.5rem">
        <span aria-hidden="true">☕</span>
        <span class="small" style="flex:1">{caffeine ? `${Math.round(caffeine)} mg today` : 'No caffeine yet'}{lastCaf ? ` · last ${new Date(lastCaf.taken_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
        <button class="small-btn" onClick={() => addIntake('caffeine', it.caffeineMg)}>+ coffee</button>
        {undoCaf && <button class="link inline small" onClick={() => undoIntake(undoCaf.id)}>Undo</button>}
      </div>
      {(fromFood.water > 0 || fromFood.caffeine > 0) && (
        <p class="muted small" style="margin:0.2rem 0 0">From your food log: {[fromFood.water ? `${fromFood.water} ml` : null, fromFood.caffeine ? `${fromFood.caffeine} mg caffeine` : null].filter(Boolean).join(', ')}. No need to tap those here.</p>
      )}
      {cut !== null && (
        <p class={'small ' + (nowMin >= cut && nowMin < bedOfDay(bed ?? 1440) ? 'warn-text' : 'muted')} style="margin:0.2rem 0 0">
          {nowMin >= cut ? `Past your caffeine cutoff (${hhmm(cut)}, ${it.caffeineCutoffH} h before bed at ${hhmm(bed!)})` : `Last caffeine by ${hhmm(cut)}: ${it.caffeineCutoffH} h before bed at ${hhmm(bed!)}`}.
        </p>
      )}
      {cost && (cost.sleepDiffMin !== null || cost.scoreDiff !== null) && (
        <p class="muted small" style="margin:0.2rem 0 0">After late caffeine ({cost.n} nights): {[cost.sleepDiffMin !== null ? `sleep ${cost.sleepDiffMin > 0 ? '+' : ''}${cost.sleepDiffMin} min` : null, cost.scoreDiff !== null ? `score ${cost.scoreDiff > 0 ? '+' : ''}${cost.scoreDiff}` : null].filter(Boolean).join(', ')}.</p>
      )}
    </section>
  );
}
