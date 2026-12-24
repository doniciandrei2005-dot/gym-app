// Experiments (table from migration 0038), kept on the phone too so tonight's version shows without signal.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';
import { addDays, localDate, uuid } from '../lib/dates';
import { patch, save, withPending } from './outbox';
import type { BodyData } from './body';
import { cryptoRandom, drawOrder, lastEvening, MAX_NIGHTS, NIGHTS, stateOf, type State, type TestRow } from '../rules/experiments';

interface Store { /** False until migration 0038 has been run. */ ready: boolean; rows: TestRow[] }
const KEY = 'gym:experiments';
const read = (): Store => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') ?? { ready: false, rows: [] }; } catch { return { ready: false, rows: [] }; } };
const listeners = new Set<(s: Store) => void>();
const emit = (s: Store) => { localStorage.setItem(KEY, JSON.stringify(s)); listeners.forEach((l) => l(s)); };

async function load() {
  if (!supabase) return;
  const { data, error } = await supabase.from('experiments').select('id,kind,start_date,last_date,config,draw,nights,marks,remind_at,ended_on,end_reason,result,seen').is('deleted_at', null).order('start_date').limit(200);
  if (error || !data) return; // before the migration, or offline: the phone's copy
  emit({ ready: true, rows: withPending('experiments', data as TestRow[]).sort((a, b) => a.start_date.localeCompare(b.start_date)) });
}

/** Changes one test here and in the database. What is locked at the start is never sent again. */
export function changeTest(id: string, c: Partial<Pick<TestRow, 'marks' | 'remind_at' | 'last_date' | 'ended_on' | 'end_reason' | 'result' | 'seen'>>) {
  const s = read();
  patch('experiments', id, { ...c });
  emit({ ...s, rows: s.rows.map((x) => (x.id === id ? { ...x, ...c } : x)) });
}
/** Answers "did you follow it" for one evening. */
export function mark(id: string, date: string, yes: boolean) {
  const x = read().rows.find((r) => r.id === id);
  if (x) changeTest(id, { marks: { ...x.marks, [date]: yes } });
}
/** Draws the evenings and starts the test. */
export function startDinnerTest(config: TestRow['config'], start: string, remindAt: string | null) {
  const s = read();
  if (s.rows.some((x) => !x.ended_on)) return;
  const row: TestRow = { id: uuid(), kind: 'dinner', start_date: start, last_date: addDays(start, MAX_NIGHTS - 1), config, draw: drawOrder(MAX_NIGHTS, cryptoRandom), nights: NIGHTS,
    marks: {}, remind_at: remindAt, ended_on: null, end_reason: null, result: null, seen: false };
  save('experiments', { ...row });
  emit({ ...s, rows: [...s.rows, row] });
}

export interface Experiments { ready: boolean; rows: TestRow[]; current: TestRow | null; state: State | null }

/** Your tests, with the running one worked out; writes the result down once there are enough nights. */
export function useExperiments(b: BodyData | null): Experiments {
  const [s, setS] = useState<Store>(read);
  useEffect(() => { listeners.add(setS); void load(); return () => { listeners.delete(setS); }; }, []);
  const today = localDate();
  const current = s.rows.find((x) => !x.ended_on) ?? null;
  const state = useMemo(() => (current && b ? stateOf(current, b.recovery, { trips: b.trips, partyDates: b.partyDates }, today) : null), [current, b, today]);
  // Only on fresh mornings: an old copy on the phone must not decide a result.
  const fresh = !!b && b.loadedAt > 0 && localDate(new Date(b.loadedAt)) === today;
  useEffect(() => {
    if (!current || !state || !fresh) return;
    if (state.state === 'finished') { changeTest(current.id, { ended_on: today, end_reason: 'done', result: state.result }); return; }
    const last = lastEvening(current, state, today);
    if (state.state === 'running' && last !== current.last_date) changeTest(current.id, { last_date: last });
  }, [current, state, fresh]);
  return { ...s, current, state };
}
