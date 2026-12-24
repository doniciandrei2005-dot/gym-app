// The coach's side of the app (coach list ideas 6, 8, 10): suggestions to apply or dismiss, the coach's notes,
// and the log of everything it proposed or added. Tables from migration 0034.
import { supabase } from '../lib/supabase';
import { save, softDelete, withPending } from './outbox';
import { cached as cachedTraining, loadTraining, storeCache } from './training';
import { cachedFood, loadFood, saveTarget } from './food';
import { saveSettings } from '../lib/settings';
import { targetFor } from '../rules/nutrition';
import { localDate } from '../lib/dates';
import { planProposal, planTemp, planRevert, type Proposal, type ApplyPlan, type Restore } from './coachplan';
import type { Injury, Goal, CoachMessage, SessionPlan } from './coachday';
import { withCheck } from './coachday';
import { addDays } from '../lib/dates';
import type { TrainingData } from './training';
import type { FoodData } from './food';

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

async function decide(p: Proposal, status: 'approved' | 'applied' | 'dismissed' | 'failed', fail_reason: string | null = null) {
  const { error } = await supabase!.from('coach_proposals').update({ status, decided_at: new Date().toISOString(), ...(status === 'failed' ? { fail_reason } : {}) }).eq('id', p.id);
  if (error) throw new Error(error.message);
}

/** Writes a plan's rows (exercises, slots, removed slots, settings, target) and keeps the local copy in step. */
async function writePlan(plan: ApplyPlan, t: TrainingData, f: FoodData | null) {
  for (const e of plan.exercises) {
    save('exercises', { ...e });
    const i = t.exercises.findIndex((x) => x.id === e.id);
    if (i >= 0) t.exercises[i] = e; else t.exercises.push(e);
  }
  for (const sl of plan.slots) {
    // deleted_at: null brings back a slot a temporary plan had removed.
    save('template_slots', { ...sl, program_version_id: t.programVersionId, deleted_at: null });
    const i = t.slots.findIndex((x) => x.id === sl.id);
    if (i >= 0) t.slots[i] = sl; else t.slots.push(sl);
  }
  for (const id of plan.removeSlots) softDelete('template_slots', id);
  t.slots = t.slots.filter((x) => !plan.removeSlots.includes(x.id));
  storeCache(t);
  if (plan.settings) await saveSettings(plan.settings);
  if (plan.target && f) saveTarget(f, plan.target);
}

/** Checks the suggestion against your data now and writes it. Throws with a plain reason when it no longer fits. */
export async function applyProposal(p: Proposal): Promise<void> {
  const today = localDate();
  // Today's session from the chat: Train uses it (it is marked applied when you start the session).
  if (p.kind === 'session_plan') { if (p.status !== 'approved') await decide(p, 'approved'); await loadProposals(); return; }
  const t = cachedTraining() ?? await loadTraining();
  const needsFood = p.kind === 'set_target' || (p.kind === 'temp_plan' && (p.payload?.changes ?? []).some((c: { kind: string }) => c.kind === 'set_target'));
  const f = needsFood ? cachedFood() ?? await loadFood() : null;
  const target = f ? targetFor(today, f.targets) : null;
  if (p.kind === 'temp_plan') {
    const { plan, restore } = planTemp(p, t, target, today);
    if (!plan.ok) throw new Error(plan.error);
    const ends = typeof p.payload.ends_on === 'string' ? p.payload.ends_on : addDays(today, 13);
    const { error } = await supabase!.from('coach_temp_plans').insert({ proposal_id: p.id, name: String(p.payload.name ?? 'Temporary plan').slice(0, 80), starts_on: today, ends_on: ends, restore });
    if (error) throw new Error(error.message);
    await writePlan(plan, t, f);
  } else {
    const plan = planProposal(p, t, target, today);
    if (!plan.ok) throw new Error(plan.error);
    await writePlan(plan, t, f);
  }
  await decide(p, 'applied');
  await loadProposals();
}

/**
 * Suggestions you approved in the Claude chat (Apply on the chat card): applied here, since only the app can check
 * and write program changes. One that no longer fits is marked failed with the reason (the coach sees it).
 */
export async function applyApproved(): Promise<{ applied: string[]; failed: string[] }> {
  const out = { applied: [] as string[], failed: [] as string[] };
  if (!supabase) return out;
  const { data, error } = await supabase.from('coach_proposals').select('id,created_at,kind,summary,reason,payload,status').eq('status', 'approved').neq('kind', 'session_plan').is('deleted_at', null).order('created_at');
  if (error) return out;
  for (const p of (data ?? []) as Proposal[]) {
    try { await applyProposal(p); out.applied.push(p.summary); }
    catch (e) { await decide(p, 'failed', (e as Error).message.slice(0, 300)).catch(() => {}); out.failed.push(p.summary); }
  }
  return out;
}

// ------------------------------------------------------------------ temporary plans (idea 21)
export interface TempPlan { id: string; proposal_id: string | null; name: string; starts_on: string; ends_on: string; restore: Restore; status: 'active' | 'ended' }

export async function loadTempPlans(): Promise<TempPlan[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('coach_temp_plans').select('id,proposal_id,name,starts_on,ends_on,restore,status').eq('status', 'active').is('deleted_at', null).order('starts_on');
  return error ? [] : (data ?? []) as TempPlan[];
}

/** Puts the program back as it was before the temporary plan. */
export async function endTempPlan(tp: TempPlan): Promise<void> {
  const t = cachedTraining() ?? await loadTraining();
  const f = tp.restore.target ? cachedFood() ?? await loadFood() : null;
  await writePlan(planRevert(tp.restore, localDate(), tp.name), t, f);
  const { error } = await supabase!.from('coach_temp_plans').update({ status: 'ended', ended_at: new Date().toISOString() }).eq('id', tp.id);
  if (error) throw new Error(error.message);
}

/** Ends the temporary plans whose last day has passed. Returns their names. */
export async function endDueTempPlans(today = localDate()): Promise<string[]> {
  const due = (await loadTempPlans()).filter((tp) => tp.ends_on < today);
  for (const tp of due) await endTempPlan(tp).catch(() => {});
  return due.map((tp) => tp.name);
}

// ------------------------------------------------------------------ today's session from the chat (idea 12)
/** The coach's plan for today's session, if you approved it in the chat or tapped Apply on its card. */
export async function loadSessionPlan(today = localDate()): Promise<(SessionPlan & { proposalId: string; status: string; summary: string }) | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('coach_proposals').select('id,summary,payload,status').eq('kind', 'session_plan').in('status', ['pending', 'approved'])
    .is('deleted_at', null).order('created_at', { ascending: false }).limit(5);
  if (error) return null;
  const p = (data ?? []).find((x: any) => x.payload?.date === today);
  return p ? { ...(p.payload as SessionPlan), proposalId: p.id, status: p.status, summary: p.summary } : null;
}
export async function markSessionPlanUsed(id: string) {
  await supabase?.from('coach_proposals').update({ status: 'applied', decided_at: new Date().toISOString() }).eq('id', id);
}

// ------------------------------------------------------------------ injuries, goals, messages (ideas 18, 19, 20, 23)
const INJ_KEY = 'gym:injuries';
/** The phone's last copy of your active injuries, for screens that can't wait for the network. */
export const phoneInjuries = (): Injury[] => { try { return JSON.parse(localStorage.getItem(INJ_KEY) || '[]'); } catch { return []; } };
/** Active injuries; without signal, the phone's copy. */
export async function loadInjuries(): Promise<Injury[]> {
  if (!supabase) return [];
  if (!navigator.onLine) return phoneInjuries();
  const { data, error } = await supabase.from('injuries').select('id,area,side,started_on,status,healed_on,avoid_movements,avoid_exercises,ladder,checks,note,see_doctor_by')
    .eq('status', 'active').is('deleted_at', null).order('started_on');
  if (error) return phoneInjuries();
  const rows = withPending('injuries', (data ?? []) as Injury[]).filter((i) => i.status === 'active');
  localStorage.setItem(INJ_KEY, JSON.stringify(rows));
  return rows;
}
/** A new or changed injury, from the pain question in a session (idea 148); goes through the outbox, so it works offline. */
export function saveInjury(i: Injury) {
  save('injuries', { ...i });
  localStorage.setItem(INJ_KEY, JSON.stringify([...phoneInjuries().filter((x) => x.id !== i.id), i]));
}
export async function savePainCheck(i: Injury, pain: number, date = localDate()): Promise<Injury> {
  const checks = withCheck(i, date, pain);
  const { error } = await supabase!.from('injuries').update({ checks, updated_at: new Date().toISOString() }).eq('id', i.id);
  if (error) throw new Error(error.message);
  return { ...i, checks };
}
export async function markStepDone(i: Injury, step: number, date = localDate()): Promise<Injury> {
  const ladder = i.ladder.map((s) => (s.step === step ? { ...s, done_on: date } : s));
  const { error } = await supabase!.from('injuries').update({ ladder, updated_at: new Date().toISOString() }).eq('id', i.id);
  if (error) throw new Error(error.message);
  return { ...i, ladder };
}
export async function markHealed(i: Injury, date = localDate()) {
  const { error } = await supabase!.from('injuries').update({ status: 'healed', healed_on: date, updated_at: new Date().toISOString() }).eq('id', i.id);
  if (error) throw new Error(error.message);
  localStorage.setItem(INJ_KEY, JSON.stringify(phoneInjuries().filter((x) => x.id !== i.id)));
}

export async function loadGoals(): Promise<Goal[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('coach_goals').select('id,kind,title,exercise_id,habit,start_value,target_value,start_date,by_date,status,note')
    .eq('status', 'active').is('deleted_at', null).order('by_date');
  return error ? [] : (data ?? []) as Goal[];
}
export async function setGoalStatus(g: Goal, status: 'done' | 'dropped') {
  const { error } = await supabase!.from('coach_goals').update({ status, updated_at: new Date().toISOString() }).eq('id', g.id);
  if (error) throw new Error(error.message);
}

export async function loadMessages(): Promise<CoachMessage[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('coach_messages').select('id,kind,text,session_id,show_until,read_at,created_at')
    .is('deleted_at', null).gte('created_at', new Date(Date.now() - 60 * 864e5).toISOString()).order('created_at', { ascending: false }).limit(60);
  return error ? [] : (data ?? []) as CoachMessage[];
}
export async function markRead(m: CoachMessage) {
  const { error } = await supabase!.from('coach_messages').update({ read_at: new Date().toISOString() }).eq('id', m.id);
  if (error) throw new Error(error.message);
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

// ------------------------------------------------------------------ photo review (idea 25, opt-in)
/**
 * Small copies (512 px, "<user id>/coach/<photo id>.jpg") of your latest progress photos, for the coach to look at.
 * Only while Settings > Ask a coach > "Let the coach see my progress photos" is on; the coach reads only these copies.
 */
export async function ensureCoachThumbs(sets = 2): Promise<number> {
  if (!supabase) return 0;
  const { data: u } = await supabase.auth.getSession();
  const uid = u.session?.user.id; if (!uid) return 0;
  const { data: rows, error } = await supabase.from('photos').select('id,date,path').is('deleted_at', null).order('date', { ascending: false }).limit(40);
  if (error || !rows?.length) return 0;
  const dates = [...new Set(rows.map((r) => r.date))].slice(0, sets);
  const want = rows.filter((r) => dates.includes(r.date));
  const { data: have } = await supabase.storage.from('photos').list(`${uid}/coach`, { limit: 200 });
  const done = new Set((have ?? []).map((f) => f.name));
  let n = 0;
  for (const r of want) {
    if (done.has(`${r.id}.jpg`)) continue;
    const { data: file } = await supabase.storage.from('photos').download(r.path);
    if (!file) continue;
    const { shrink } = await import('../lib/photo');
    const small = await shrink(file, 512, 0.75);
    const { error: upErr } = await supabase.storage.from('photos').upload(`${uid}/coach/${r.id}.jpg`, small.blob, { contentType: 'image/jpeg', upsert: false });
    if (!upErr) n++;
  }
  return n;
}
