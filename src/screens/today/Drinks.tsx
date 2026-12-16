// Today: water against today's target (idea 53) and caffeine with its cutoff before bed (idea 52). Caffeine after
// the cutoff tags the next morning "Late caffeine" by itself, so Stats > Recovery learns what it costs you.
import { useEffect, useMemo } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import type { BodyData, RecoveryRow } from '../../data/body';
import { dayId } from '../../data/body';
import { save } from '../../data/outbox';
import { useIntake, addIntake, undoIntake } from '../../data/intake';
import { waterTarget, caffeineCutoff, lateCaffeine, sumOf, bedOfDay } from '../../rules/intake';
import { tonight, hhmm } from '../../rules/bedtime';
import { tagEffects } from '../../rules/tags';
import { verdictFor } from '../../rules/recovery';
import { addDays, localDate } from '../../lib/dates';

const TAG = 'Late caffeine';

export function DrinksCard({ d, s, weight, trainingMin, update }: { d: BodyData; s: Settings; weight: number | null; trainingMin: number; update: (d: BodyData) => void }) {
  const today = localDate();
  const rows = useIntake();
  const it = s.intake;
  const water = sumOf(rows, 'water', today);
  const caffeine = sumOf(rows, 'caffeine', today);
  const target = waterTarget(weight, trainingMin, it.waterMlPerKg, it.waterMlPerHourTraining);
  const bed = useMemo(() => tonight(d.recovery, today, s.recovery.sleepTargetH).bed?.bed ?? null, [d, s]);
  const cut = bed !== null ? caffeineCutoff(bed, it.caffeineCutoffH) : null;
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const lastWater = [...rows].reverse().find((r) => r.kind === 'water' && r.date === today);
  const lastCaf = [...rows].reverse().find((r) => r.kind === 'caffeine' && r.date === today);

  // What late caffeine has cost you: nights tagged against the rest (last 90 days).
  const cost = useMemo(() => {
    const ctx = { trips: d.trips, partyDates: d.partyDates };
    const e = tagEffects(d.recovery.filter((r) => r.date >= addDays(today, -89)).map((r) => ({ tags: r.tags, sleep_h: r.sleep_h, score: verdictFor(d.recovery, r.date, ctx, s.recovery).score })));
    return e.find((x) => x.tag === TAG) ?? null;
  }, [d, s]);

  // Caffeine after yesterday's cutoff tags this morning (once; if you take the tag off, it stays off).
  useEffect(() => {
    if (bed === null) return;
    const yesterday = addDays(today, -1);
    const flag = `gym:autotag:${today}`;
    if (localStorage.getItem(flag) || !lateCaffeine(rows, yesterday, bed, it.caffeineCutoffH)) return;
    const row = d.recovery.find((r) => r.date === today) ?? null;
    if ((row?.tags ?? []).includes(TAG)) { localStorage.setItem(flag, '1'); return; }
    localStorage.setItem(flag, '1');
    (async () => {
      const id = row?.id ?? (await dayId(d.userId, today));
      const base: RecoveryRow = row ?? { id, date: today, sleep_h: null, hrv_ms: null, resting_hr: null, alcohol: null, away: null, illness: null, soreness: null };
      const next = { ...base, tags: [...(base.tags ?? []), TAG] };
      save('recovery_days', { id, date: today, alcohol: next.alcohol, away: next.away, illness: next.illness, soreness: next.soreness, tags: next.tags });
      update({ ...d, recovery: [...d.recovery.filter((r) => r.date !== today), next].sort((a, b) => a.date.localeCompare(b.date)) });
    })().catch(() => {});
  }, [rows, bed]);

  const pct = target ? Math.min(100, Math.round((water / target) * 100)) : 0;
  return (
    <section class="card drinks">
      <div class="card-head"><h2 class="card-title">Drinks</h2>{target && <span class="muted small">{(water / 1000).toFixed(1)} of {(target / 1000).toFixed(1)} l</span>}</div>
      <div class="drink-row">
        <span aria-hidden="true">💧</span>
        <div class="effort-bar" aria-label={`Water ${water} of ${target ?? '?'} ml`}><span style={{ width: `${pct}%` }} /></div>
        <button class="small-btn" onClick={() => addIntake('water', it.waterGlassMl)}>+ {it.waterGlassMl} ml</button>
        {lastWater && <button class="link inline small" onClick={() => undoIntake(lastWater.id)}>Undo</button>}
      </div>
      {target && <p class="hint" style="margin:0.15rem 0 0">Target: {it.waterMlPerKg} ml per kg{trainingMin ? ` + ${Math.round((trainingMin / 60) * it.waterMlPerHourTraining / 50) * 50} ml for ${trainingMin} min of training` : ''}.</p>}
      <div class="drink-row" style="margin-top:0.5rem">
        <span aria-hidden="true">☕</span>
        <span class="small" style="flex:1">{caffeine ? `${Math.round(caffeine)} mg today` : 'No caffeine yet'}{lastCaf ? ` · last ${new Date(lastCaf.taken_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
        <button class="small-btn" onClick={() => addIntake('caffeine', it.caffeineMg)}>+ coffee</button>
        {lastCaf && <button class="link inline small" onClick={() => undoIntake(lastCaf.id)}>Undo</button>}
      </div>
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
