// Water and caffeine taps (intake_logs, migration 0020), kept on the phone too so they show straight away.
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { addDays, localDate, uuid } from '../lib/dates';
import { save, softDelete, withPending } from './outbox';
import type { IntakeRow } from '../rules/intake';

const KEY = 'gym:intake';
const read = (): IntakeRow[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = (rows: IntakeRow[]) => localStorage.setItem(KEY, JSON.stringify(rows));

let listeners: ((r: IntakeRow[]) => void)[] = [];
const emit = (rows: IntakeRow[]) => { write(rows); listeners.forEach((l) => l(rows)); };

export function useIntake(): IntakeRow[] {
  const [rows, setRows] = useState<IntakeRow[]>(read);
  useEffect(() => {
    listeners.push(setRows);
    if (supabase) {
      supabase.from('intake_logs').select('id,kind,taken_at,date,amount').is('deleted_at', null).gte('date', addDays(localDate(), -90)).order('taken_at').limit(3000)
        .then(({ data, error }) => {
          if (error || !data) return; // before migration 0020: phone copy only
          const loaded = withPending('intake_logs', data.map((r) => ({ ...r, amount: Number(r.amount) })) as (IntakeRow & { id: string })[],
            (x) => ({ id: x.id as string, kind: x.kind as IntakeRow['kind'], taken_at: x.taken_at as string, date: x.date as string, amount: Number(x.amount) }));
          emit(loaded);
        });
    }
    return () => { listeners = listeners.filter((l) => l !== setRows); };
  }, []);
  return rows;
}

export function addIntake(kind: IntakeRow['kind'], amount: number) {
  const now = new Date();
  const row: IntakeRow = { id: uuid(), kind, taken_at: now.toISOString(), date: localDate(now), amount };
  save('intake_logs', { ...row });
  emit([...read(), row]);
}

export function undoIntake(id: string) {
  softDelete('intake_logs', id);
  emit(read().filter((r) => r.id !== id));
}
