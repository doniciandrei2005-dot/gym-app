import { cachedBody } from './body';
import { useEffect, useState } from 'preact/hooks';
// Loads what the Train screen needs and keeps a copy on the phone, so it also works offline.
import { supabase } from '../lib/supabase';
import { addDays, localDate } from '../lib/dates';
import type { Exercise, PastSession } from '../rules/types';
import { withPending } from './outbox';
import type { SessionFeedback } from '../rules/feedback';

export interface Slot {
  id: string; day_type: string; position: number; label: string | null; exercise_id: string;
  sets: number; start_weight: number | null; backup_for: string | null; abs_rotation: boolean;
}
export interface SessionRow { id: string; date: string; day_type: string; started_at?: string | null; ended_at?: string | null; exclude_reason?: string | null; readiness?: string | null; /** How hard it felt, 0-10 (0031). */ rpe?: number | null;
  /** Pump and joints per exercise (0033, idea 71). */ feedback?: SessionFeedback | null }
export interface HistSet { id?: string; session_id: string; exercise_id: string; set_number: number; weight: number; reps: number; bodyweight: number | null; /** When the set was logged (ms). */ at?: number }
export interface WeighIn { date: string; weight_kg: number }

export interface TrainingData {
  loadedAt: number;
  exercises: Exercise[];
  slots: Slot[];
  programVersionId: string | null;
  sessions: SessionRow[];
  sets: HistSet[];
  weighIns: WeighIn[];
}

const KEY = 'gym:training-cache';
const HISTORY_DAYS = 400; // enough for the e1RM window and abs/rotation history

export function cached(): TrainingData | null {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}
export function storeCache(d: TrainingData) {
  localStorage.setItem(KEY, JSON.stringify(d));
}

/** Every row of a query, page by page: one request returns at most 1,000 rows, whatever limit it asks for. */
export async function all<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export async function loadTraining(): Promise<TrainingData> {
  const sb = supabase!;
  const since = addDays(localDate(), -HISTORY_DAYS);
  const [exercises, pv, sessions, weighIns] = await Promise.all([
    all<Exercise>((a, b) => sb.from('exercises').select('id,name,muscle,secondary_muscles,day_type,rep_min,rep_max,weight_step,loading,bar_weight,movement,max_weight,rest_seconds,note,active').is('deleted_at', null).order('name').range(a, b)),
    sb.from('program_versions').select('id').eq('active', true).is('deleted_at', null).order('start_date', { ascending: false }).limit(1),
    all<SessionRow>((a, b) => sb.from('sessions').select('id,date,day_type,started_at,ended_at,exclude_reason,readiness,rpe,feedback').is('deleted_at', null).gte('date', since).order('date').range(a, b)),
    all<WeighIn>((a, b) => sb.from('weigh_ins').select('date,weight_kg').is('deleted_at', null).gte('date', since).order('date').range(a, b)),
  ]);
  const programVersionId = pv.data?.[0]?.id ?? null;
  const slots = programVersionId
    ? await all<Slot>((a, b) => sb.from('template_slots').select('id,day_type,position,label,exercise_id,sets,start_weight,backup_for,abs_rotation')
        .eq('program_version_id', programVersionId).is('deleted_at', null).order('position').range(a, b))
    : [];
  const ids = new Set(sessions.map((s) => s.id));
  const sets = (await all<HistSet & { kind: string; logged_at?: string }>((a, b) => sb.from('sets')
      .select('id,session_id,exercise_id,set_number,weight,reps,bodyweight,kind,logged_at,sessions!inner(date)')
      .is('deleted_at', null).eq('kind', 'working').gte('sessions.date', since).order('logged_at').range(a, b)))
    .filter((s) => ids.has(s.session_id))
    .map(({ id, session_id, exercise_id, set_number, weight, reps, bodyweight, logged_at }) => ({ id, session_id, exercise_id, set_number, weight: Number(weight), reps, bodyweight: bodyweight == null ? null : Number(bodyweight), at: logged_at ? Date.parse(logged_at) : undefined }));
  // Unsent changes from this phone (a session just finished, a fixed or deleted set) stay visible.
  const pendSessions = withPending('sessions', sessions, (x) => ({
    id: x.id as string, date: x.date as string, day_type: x.day_type as string, started_at: (x.started_at as string) ?? null,
    ended_at: (x.ended_at as string) ?? null, exclude_reason: (x.exclude_reason as string) ?? null, readiness: (x.readiness as string) ?? null,
  })).sort((a, b) => a.date.localeCompare(b.date) || (a.started_at ?? '').localeCompare(b.started_at ?? ''));
  const sessionIds = new Set(pendSessions.map((x) => x.id));
  const pendSets = withPending('sets', sets as (HistSet & { id: string })[], (x) => (x.kind && x.kind !== 'working' ? null : {
    id: x.id as string, session_id: x.session_id as string, exercise_id: x.exercise_id as string, set_number: Number(x.set_number),
    weight: Number(x.weight), reps: Number(x.reps), bodyweight: x.bodyweight == null ? null : Number(x.bodyweight),
    at: x.logged_at ? Date.parse(x.logged_at as string) : undefined,
  } as HistSet & { id: string })).filter((x) => sessionIds.has(x.session_id));
  const d: TrainingData = {
    loadedAt: Date.now(),
    exercises: exercises.map((e) => ({ ...e, weight_step: Number(e.weight_step), bar_weight: e.bar_weight == null ? null : Number(e.bar_weight), max_weight: e.max_weight == null ? null : Number(e.max_weight), secondary_muscles: e.secondary_muscles ?? [] })),
    slots: slots.map((s) => ({ ...s, start_weight: s.start_weight === null ? null : Number(s.start_weight) })),
    programVersionId, sessions: pendSessions, sets: pendSets,
    weighIns: weighIns.map((w) => ({ date: w.date, weight_kg: Number(w.weight_kg) })),
  };
  storeCache(d);
  return d;
}

/**
 * Bodyweight on a past day, for sets logged without one: that day's weigh-in, else the closest within a week.
 * Without this an old set would be read at today's bodyweight.
 */
export function bodyweightLookup(weighIns: WeighIn[]): (date: string) => number | null {
  const memo = new Map<string, number | null>();
  return (date) => {
    if (memo.has(date)) return memo.get(date)!;
    let best: number | null = null, gap = 7.5 * 864e5;
    for (const w of weighIns) {
      const g = Math.abs(Date.parse(w.date) - Date.parse(date));
      if (g < gap || (g === 0 && gap === 0)) { best = w.weight_kg; gap = g; }
    }
    memo.set(date, best);
    return best;
  };
}

/** Past sessions of one exercise, oldest first, for the rules. */
export function historyFor(d: TrainingData, exerciseId: string): PastSession[] {
  const byId = new Map(d.sessions.map((s) => [s.id, s]));
  const grouped = new Map<string, PastSession>();
  const bwOn = bodyweightLookup(d.weighIns);
  for (const s of d.sets) {
    if (s.exercise_id !== exerciseId) continue;
    const sess = byId.get(s.session_id);
    if (!sess) continue;
    let g = grouped.get(sess.id);
    if (!g) { g = { date: sess.date, day_type: sess.day_type, sets: [] }; grouped.set(sess.id, g); }
    g.sets.push({ set_number: s.set_number, weight: s.weight, reps: s.reps, bodyweight: s.bodyweight ?? bwOn(sess.date) });
  }
  return [...grouped.values()].map((g) => ({ ...g, sets: g.sets.sort((a, b) => a.set_number - b.set_number) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Bodyweight for today: this morning's weigh-in, else the 7-day average, else the latest known. */
export function bodyweightToday(d: TrainingData): number | null {
  const today = localDate();
  const t = d.weighIns.filter((w) => w.date === today);
  if (t.length) return t[t.length - 1].weight_kg;
  // Added on this phone a moment ago (or offline): the body copy has it before the training copy does.
  const fresh = cachedBody()?.weighIns.filter((w) => w.date === today) ?? [];
  if (fresh.length) return fresh[fresh.length - 1].weight_kg;
  const week = d.weighIns.filter((w) => w.date >= addDays(today, -6));
  if (week.length) return Math.round((week.reduce((a, w) => a + w.weight_kg, 0) / week.length) * 10) / 10;
  return d.weighIns.length ? d.weighIns[d.weighIns.length - 1].weight_kg : null;
}

/** Removes a session from the phone's copy (after a soft delete). */
export function dropSessionFromCache(sessionId: string): TrainingData | null {
  const c = cached();
  if (!c) return null;
  c.sessions = c.sessions.filter((s) => s.id !== sessionId);
  c.sets = c.sets.filter((s) => s.session_id !== sessionId);
  storeCache(c);
  return c;
}

/** Training data: the phone's copy first, then a fresh load. */
export function useTraining(maxAgeMs = 0): [TrainingData | null, string, () => void, (d: TrainingData) => void] {
  const [d, setD] = useState<TrainingData | null>(cached());
  const [err, setErr] = useState('');
  const reload = () => { loadTraining().then((x) => { storeCache(x); setD(x); setErr(''); }).catch((e) => setErr(navigator.onLine ? e.message : 'Offline: using the copy on this phone.')); };
  // maxAgeMs: skip the fresh load while the phone's copy is younger than this (Today uses it to stay light).
  useEffect(() => { const c = cached(); if (!maxAgeMs || !c || Date.now() - c.loadedAt > maxAgeMs) reload(); }, []);
  return [d, err, reload, setD];
}

