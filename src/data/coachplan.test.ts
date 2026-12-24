import { describe, expect, it } from 'vitest';
import { planProposal, planTemp, planRevert } from './coachplan';
import type { Exercise } from '../rules/types';
import type { Slot } from './training';
import type { Target } from '../rules/nutrition';

const ex = (id: string, name: string, extra: Partial<Exercise> = {}): Exercise => ({
  id, name, muscle: 'chest', day_type: 'push', rep_min: 6, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true, ...extra,
} as Exercise);
const slot = (id: string, exercise_id: string, position: number, extra: Partial<Slot> = {}): Slot => ({
  id, day_type: 'push', position, label: null, exercise_id, sets: 3, start_weight: null, backup_for: null, abs_rotation: false, ...extra,
});
const data = () => ({
  exercises: [ex('a', 'Machine Chest Press'), ex('b', 'Cable Fly'), ex('c', 'Lateral Raise'), ex('d', 'Old Press', { active: false })],
  slots: [slot('s1', 'a', 1), slot('s2', 'b', 2), slot('s3', 'c', 3), slot('bk', 'd', 1, { backup_for: 's1' })],
  programVersionId: 'pv',
});
const today = '2026-12-19';
const plan = (kind: any, payload: any, target: Target | null = null) => planProposal({ kind, payload, reason: 'because' }, data(), target, today);

describe('coach suggestions', () => {
  it('swaps to one of yours and re-activates it', () => {
    const r = plan('swap_exercise', { day: 'push', from_id: 'b', to_id: 'd' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.slots).toEqual([expect.objectContaining({ id: 's2', exercise_id: 'd', start_weight: null })]);
    expect(r.exercises[0]).toMatchObject({ id: 'd', active: true });
  });
  it('swaps to a library exercise by making your own copy', () => {
    const r = plan('swap_exercise', { day: 'push', from_id: 'b', to_key: 'dumbbell fly' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.exercises).toHaveLength(1);
    expect(r.exercises[0].name).toBe('Dumbbell Fly');
    expect(r.slots[0].exercise_id).toBe(r.exercises[0].id);
  });
  it('refuses a swap when the exercise left the day or the new one is already there', () => {
    expect(plan('swap_exercise', { day: 'pull', from_id: 'b', to_id: 'd' }).ok).toBe(false);
    expect(plan('swap_exercise', { day: 'push', from_id: 'b', to_id: 'c' })).toMatchObject({ ok: false });
  });
  it('changes sets, reps and rest within limits', () => {
    expect(plan('set_sets', { day: 'push', exercise_id: 'a', sets: 4 })).toMatchObject({ ok: true, slots: [{ id: 's1', sets: 4 }] });
    expect(plan('set_sets', { day: 'push', exercise_id: 'a', sets: 12 }).ok).toBe(false);
    expect(plan('set_reps', { exercise_id: 'c', rep_min: 12, rep_max: 20 })).toMatchObject({ ok: true, exercises: [{ id: 'c', rep_min: 12, rep_max: 20 }] });
    expect(plan('set_reps', { exercise_id: 'c', rep_min: 12, rep_max: 10 }).ok).toBe(false);
    expect(plan('set_rest', { exercise_id: 'a', seconds: 180 })).toMatchObject({ ok: true, exercises: [{ rest_seconds: 180 }] });
  });
  it('adds after an exercise and moves the rest down', () => {
    const r = plan('add_exercise', { day: 'push', to_key: 'dumbbell fly', sets: 2, after_id: 'a' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.slots.map((s) => [s.id === 's2' || s.id === 's3' ? s.id : 'new', s.position])).toEqual([['new', 2], ['s2', 3], ['s3', 4]]);
  });
  it('removes with its backups and renumbers', () => {
    const r = plan('remove_exercise', { day: 'push', exercise_id: 'a' });
    expect(r).toMatchObject({ ok: true, removeSlots: ['s1', 'bk'] });
    if (!r.ok) return;
    expect(r.slots.map((s) => [s.id, s.position])).toEqual([['s2', 1], ['s3', 2]]);
  });
  it('reorders only when the day still has the same exercises', () => {
    const r = plan('reorder_day', { day: 'push', order: ['c', 'a', 'b'] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.slots.find((s) => s.id === 's3')!.position).toBe(1);
    expect(r.slots.find((s) => s.id === 'bk')!.position).toBe(2); // the backup follows its main slot
    expect(plan('reorder_day', { day: 'push', order: ['c', 'a'] }).ok).toBe(false);
  });
  it('sets a deload that has not ended', () => {
    expect(plan('deload', { until: '2026-12-25' })).toMatchObject({ ok: true, settings: { training: { deloadUntil: '2026-12-25' } } });
    expect(plan('deload', { until: '2026-12-01' }).ok).toBe(false);
  });
  it('makes a new target keeping your bands', () => {
    const cur: Target = { id: 't', start_date: '2026-12-01', kcal: 2500, kcal_low: 2400, kcal_high: 2650, protein: 180, protein_floor: 160, net_carbs: 250, fat: 80, fat_low: 60, fat_high: 100, reason: null, maintenance: 2700 };
    const r = plan('set_target', { kcal: 2300, protein: 190, fat: 70 }, cur);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.target).toMatchObject({ start_date: today, kcal: 2300, kcal_low: 2200, kcal_high: 2450, protein: 190, protein_floor: 169, net_carbs: 250, fat: 70, fat_low: 50, fat_high: 90, maintenance: 2700, reason: 'Coach: because' });
    expect(plan('set_target', { kcal: 900, protein: 190 }).ok).toBe(false);
  });
});

describe('temporary plans (round 2)', () => {
  const tg: Target = { id: 't0', start_date: '2026-12-01', kcal: 2500, kcal_low: 2400, kcal_high: 2600, protein: 180, protein_floor: 160, net_carbs: 250, fat: 70, fat_low: 60, fat_high: 80, reason: null, maintenance: 2800 } as Target;
  const temp = (changes: any[]) => planTemp({ payload: { name: 'Shoulder block', ends_on: '2027-01-02', changes }, reason: 'injury' }, data(), tg, today);
  it('chains changes and keeps what to put back', () => {
    const { plan: p, restore } = temp([
      { kind: 'remove_exercise', payload: { day: 'push', exercise_id: 'a', name: 'Machine Chest Press' } },
      { kind: 'set_sets', payload: { day: 'push', exercise_id: 'b', name: 'Cable Fly', sets: 4 } },
      { kind: 'add_exercise', payload: { day: 'push', to_key: 'dumbbell fly', sets: 2 } },
      { kind: 'set_target', payload: { kcal: 2300, protein: 190 } },
    ]);
    expect(p.ok).toBe(true);
    if (!p.ok || !restore) return;
    expect(p.removeSlots).toEqual(expect.arrayContaining(['s1', 'bk']));
    expect(p.slots.find((s) => s.id === 's2')).toMatchObject({ sets: 4 });
    expect(p.exercises.map((e) => e.name)).toContain('Dumbbell Fly');
    expect(p.target).toMatchObject({ kcal: 2300, protein: 190 });
    // Restore: the originals of every slot it touched, the slots it added, and the old target.
    expect(restore.slots.find((s) => s.id === 's1')).toMatchObject({ exercise_id: 'a', position: 1 });
    expect(restore.slots.find((s) => s.id === 's2')).toMatchObject({ sets: 3 });
    expect(restore.added).toHaveLength(1);
    expect(restore.target?.kcal).toBe(2500);
    const back = planRevert(restore, '2027-01-03', 'Shoulder block');
    expect(back.removeSlots).toEqual(restore.added);
    expect(back.slots.find((s) => s.id === 's1')).toMatchObject({ exercise_id: 'a' });
    expect(back.target).toMatchObject({ kcal: 2500, start_date: '2027-01-03' });
    expect(back.target?.id).not.toBe('t0');
  });
  it('says which change no longer fits', () => {
    const { plan: p } = temp([{ kind: 'set_sets', payload: { day: 'push', exercise_id: 'b', sets: 4 } }, { kind: 'set_sets', payload: { day: 'push', exercise_id: 'zz', sets: 2 } }]);
    expect(p).toMatchObject({ ok: false });
    if (!p.ok) expect(p.error).toMatch(/^Change 2/);
  });
  it('refuses deloads and nested plans', () => {
    expect(temp([{ kind: 'deload', payload: { until: '2027-01-01' } }]).plan.ok).toBe(false);
    expect(temp([]).plan.ok).toBe(false);
  });
});
