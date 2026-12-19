// The coach's side of the app (coach list ideas 6, 8, 10): suggestions to apply or dismiss, the coach's notes,
// and the log of everything it proposed or added. Tables from migration 0034.
import { supabase } from '../lib/supabase';
import { save, softDelete } from './outbox';
import { cached as cachedTraining, loadTraining, storeCache } from './training';
import { cachedFood, loadFood, saveTarget } from './food';
import { saveSettings } from '../lib/settings';
import { targetFor } from '../rules/nutrition';
import { localDate } from '../lib/dates';
import { planProposal, type Proposal } from './coachplan';

export interface CoachNote { id: string; created_at: string; text: string; topic: string | null }
export interface CoachLogRow { id: string; at: string; tool: string; summary: string; target_table: string | null; target_id: string | null; undone_at: string | null }

/** Tables the coach may add rows to; Undo soft-deletes the row. */
const UNDOABLE = ['weigh_ins', 'food_entries', 'intake_logs'];
export const canUndo = (r: CoachLogRow) => !r.undone_at && !!r.target_id && !!r.target_table && UNDOABLE.includes(r.target_table);

let listeners: ((n: number) => void)[] = [];
/** Pending suggestions count, for the Today card. */
export function onPending(f: (n: number) => void) { listeners.push(f); return () => { listeners = listeners.filter((l) => l !== f); }; }

export async function loadProposals(all = false): Promise<Proposal[]> {
  if (!supabase) return [];
  let q = supabase.from('coach_proposals').select('id,created_at,kind,summary,reason,payload,status,decided_at').is('deleted_at', null);
  if (!all) q = q.eq('status', 'pending');
  const { data, error } = await q.order('created_at', { ascending: false }).limit(all ? 50 : 20);
  if (error) return [];
  const rows = (data ?? []) as Proposal[];
  if (!all) listeners.forEach((l) => l(rows.length));
  return rows;
}

async function decide(p: Proposal, status: 'applied' | 'dismissed') {
  const { error } = await supabase!.from('coach_proposals').update({ status, decided_at: new Date().toISOString() }).eq('id', p.id);
  if (error) throw new Error(error.message);
}

/** Checks the suggestion against your data now and writes it. Throws with a plain reason when it no longer fits. */
export async function applyProposal(p: Proposal): Promise<void> {
  const today = localDate();
  const t = cachedTraining() ?? await loadTraining();
  const needsFood = p.kind === 'set_target';
  const f = needsFood ? cachedFood() ?? await loadFood() : null;
  const plan = planProposal(p, t, f ? targetFor(today, f.targets) : null, today);
  if (!plan.ok) throw new Error(plan.error);
  for (const e of plan.exercises) {
    save('exercises', { ...e });
    const i = t.exercises.findIndex((x) => x.id === e.id);
    if (i >= 0) t.exercises[i] = e; else t.exercises.push(e);
  }
  for (const sl of plan.slots) {
    save('template_slots', { ...sl, program_version_id: t.programVersionId });
    const i = t.slots.findIndex((x) => x.id === sl.id);
    if (i >= 0) t.slots[i] = sl; else t.slots.push(sl);
  }
  for (const id of plan.removeSlots) softDelete('template_slots', id);
  t.slots = t.slots.filter((x) => !plan.removeSlots.includes(x.id));
  storeCache(t);
  if (plan.settings) await saveSettings(plan.settings);
  if (plan.target && f) saveTarget(f, plan.target);
  await decide(p, 'applied');
  await loadProposals();
}

export async function dismissProposal(p: Proposal) { await decide(p, 'dismissed'); await loadProposals(); }

export async function loadNotes(): Promise<CoachNote[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('coach_notes').select('id,created_at,text,topic').is('deleted_at', null).order('created_at', { ascending: false }).limit(100);
  return error ? [] : (data ?? []) as CoachNote[];
}
export async function deleteNote(id: string) {
  const { error } = await supabase!.from('coach_notes').update({ deleted_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function loadCoachLog(): Promise<CoachLogRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('coach_log').select('id,at,tool,summary,target_table,target_id,undone_at').order('at', { ascending: false }).limit(50);
  return error ? [] : (data ?? []) as CoachLogRow[];
}
/** Undo something the coach logged: the row is soft-deleted (kept in its history), the log line marked undone. */
export async function undoCoachLog(r: CoachLogRow) {
  if (!canUndo(r)) return;
  const { error } = await supabase!.from(r.target_table!).update({ deleted_at: new Date().toISOString() }).eq('id', r.target_id!);
  if (error) throw new Error(error.message);
  await supabase!.from('coach_log').update({ undone_at: new Date().toISOString() }).eq('id', r.id);
}
