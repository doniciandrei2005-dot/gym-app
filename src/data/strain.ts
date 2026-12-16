// Session strain from the Watch's heart rate (idea 60), per lifting session, and how it feeds muscle recovery.
import { useEffect, useState } from 'preact/hooks';
import { loadHr } from './bodylog';
import { trimp, hrMaxOf, strainFactor } from '../rules/strain';
import { addDays, localDate } from '../lib/dates';
import type { TrainingData } from './training';

export interface Strain { strain: number; factor: number; perSet: number }

/** Strain of each session with a start and an end time and 5+ readings inside; factor against your usual per set. */
export function sessionStrains(d: TrainingData, hr: { t: string; v: number }[], birthYear: number | null): Map<string, Strain> {
  const out = new Map<string, Strain>();
  if (!hr.length) return out;
  const pts = hr.map((x) => ({ t: Date.parse(x.t), v: x.v }));
  const max = hrMaxOf(pts, birthYear ? new Date().getFullYear() - birthYear : null);
  if (!max) return out;
  const raw: { id: string; strain: number; sets: number }[] = [];
  for (const x of d.sessions) {
    if (!x.started_at) continue;
    const from = Date.parse(x.started_at), to = x.ended_at ? Date.parse(x.ended_at) : from + 90 * 60000;
    const st = trimp(pts, from, to, max);
    const sets = d.sets.filter((z) => z.session_id === x.id).length;
    if (st !== null && sets) raw.push({ id: x.id, strain: st, sets });
  }
  const per = raw.map((r) => r.strain / r.sets).sort((a, b) => a - b);
  const usual = per.length >= 3 ? per[Math.floor(per.length / 2)] : null;
  for (const r of raw) out.set(r.id, { strain: r.strain, perSet: Math.round((r.strain / r.sets) * 10) / 10, factor: strainFactor(r.strain, r.sets, usual) });
  return out;
}

/** Loads 30 days of heart rate once and works out each session's strain. Empty until loaded or without a Watch. */
export function useStrains(d: TrainingData | null, birthYear: number | null): Map<string, Strain> {
  const [hr, setHr] = useState<{ t: string; v: number }[]>([]);
  useEffect(() => { loadHr(addDays(localDate(), -30)).then(setHr).catch(() => {}); }, []);
  const [m, setM] = useState<Map<string, Strain>>(new Map());
  useEffect(() => { if (d) setM(sessionStrains(d, hr, birthYear)); }, [d, hr, birthYear]);
  return m;
}
