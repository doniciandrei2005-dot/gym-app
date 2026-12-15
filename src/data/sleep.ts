// Last night's sleep samples (stages) from Health, for the Today sleep card. Kept on the phone for offline.
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { addDays } from '../lib/dates';
import type { SleepSample } from '../rules/sleep';

const KEY = 'gym:night';

/** The sleep samples of the night ending on the morning of `date` (18:00 the day before to 18:00, like the rollup). */
export async function loadNight(date: string): Promise<SleepSample[]> {
  const { data, error } = await supabase!.from('health_samples').select('start_at,end_at,category')
    .eq('kind', 'sleep').is('deleted_at', null)
    .gt('local_end', `${addDays(date, -1)}T18:00:00`).lte('local_end', `${date}T18:00:00`)
    .order('start_at').limit(2000);
  if (error) throw new Error(error.message);
  return (data ?? []).filter((x) => x.end_at).map((x) => ({ start: x.start_at as string, end: x.end_at as string, category: (x.category as string) ?? null }));
}

/** Samples for `date`: the phone's copy first, then fresh. `bump` reloads (e.g. when new recovery data arrives). */
export function useNight(date: string, bump: unknown): SleepSample[] | null {
  const cached = (() => { try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); return c?.date === date ? (c.samples as SleepSample[]) : null; } catch { return null; } })();
  const [s, setS] = useState<SleepSample[] | null>(cached);
  useEffect(() => {
    loadNight(date).then((x) => { localStorage.setItem(KEY, JSON.stringify({ date, samples: x })); setS(x); }).catch(() => {});
  }, [date, bump]);
  return s;
}
