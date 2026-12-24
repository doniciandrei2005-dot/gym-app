import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../lib/supabase', () => ({ supabase: null }));
const saveSettings = vi.hoisted(() => vi.fn(async (_: unknown) => undefined));
vi.mock('../lib/settings', () => ({ saveSettings }));
vi.stubGlobal('dispatchEvent', vi.fn());
const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
import { DEFAULTS, type GateRule, type Settings } from '../config/defaults';
import type { TrainingData, Slot } from './training';
import { withPending } from './outbox';
import { applyDraft, applySplit, gatesFor, splitBack, splitFor, beforeAfter, exerciseFor, labInputs, nextName, programRows } from './programlab';
import { programOf } from '../rules/programlab';
import { addDays } from '../lib/dates';

const ex = (id: string, muscle: string) => ({ id, name: id, muscle, day_type: 'push', rep_min: 5, rep_max: 10, weight_step: 2.5, loading: 'stack' as const, active: true, secondary_muscles: [] });
const slot = (id: string, exercise_id: string, o: Partial<Slot> = {}): Slot => ({ id, day_type: 'push', position: 1, label: null, exercise_id, sets: 3, start_weight: null, backup_for: null, abs_rotation: false, ...o });
const data = (o: Partial<TrainingData> = {}): TrainingData => ({
  loadedAt: 0, programVersionId: 'v1id', versions: [{ id: 'v1id', name: 'v2', start_date: '2026-11-17', active: true }, { id: 'v0id', name: 'v1', start_date: '2026-10-26', active: false }],
  exercises: [ex('press', 'chest'), ex('fly', 'chest'), ex('situp', 'abs')],
  slots: [slot('s1', 'press', { start_weight: 105, label: '1a' }), slot('b1', 'fly', { backup_for: 's1' }), slot('a1', 'situp', { day_type: 'abs', abs_rotation: true })],
  sessions: [], sets: [], weighIns: [], ...o });
const s = { ...DEFAULTS, training: { ...DEFAULTS.training, rotation: ['push'] } };

describe('program lab: a draft becomes a version', () => {
  beforeEach(() => store.clear());
  it('writes new rows and leaves the old slots alone', () => {
    const t = data(), p = programOf(t.slots, ['push']);
    p.days.push[0].sets = 4;
    const n = programRows(t, p, 'Evener', [], '2026-12-24');
    expect(n.version).toMatchObject({ name: 'v3 · Evener', active: true, start_date: '2026-12-24' });
    const main = n.slots.find((x) => x.exercise_id === 'press')!;
    expect(main).toMatchObject({ sets: 4, start_weight: 105, label: '1a' });
    expect(n.slots.find((x) => x.exercise_id === 'fly')!.backup_for).toBe(main.id);
    expect(n.slots.find((x) => x.exercise_id === 'situp')!.abs_rotation).toBe(true);
    expect(n.slots.some((x) => ['s1', 'b1', 'a1'].includes(x.id))).toBe(false);
    expect(t.slots[0].sets).toBe(3);
  });
  it('is the active program before the database has it', () => {
    const t = data(), next = applyDraft(t, programOf(t.slots, ['push']), 'Shorter', []);
    const vs = withPending('program_versions', t.versions!, (x) => x as never);
    expect(vs.filter((v) => v.active).map((v) => v.id)).toEqual([next.programVersionId]);
    expect(next.versions!.filter((v) => v.active)).toHaveLength(1);
  });
  it('saves a library exercise as one of yours', () => {
    const e = exerciseFor(data(), 'calves')!;
    expect(e.isNew).toBe(true);
    const n = programRows(data(), { rotation: ['push'], days: { push: [{ slotId: null, exerciseId: e.ex.id, sets: 3 }] } }, 'Focus', [e.ex]);
    expect(n.exercises[0].id).not.toContain('lib:');
    expect(n.slots[0].exercise_id).toBe(n.exercises[0].id);
  });
  it('numbers versions on from the highest', () => {
    expect(nextName([], 'Evener')).toBe('v1 · Evener');
    expect(nextName([{ id: 'x', name: 'v7 · Focus', start_date: '', active: true }], 'Evener')).toBe('v8 · Evener');
  });
});

describe('program lab: your numbers', () => {
  const today = '2026-12-24';
  const sessions = Array.from({ length: 24 }, (_, i) => ({ id: `x${i}`, date: addDays(today, -2 * (24 - i)), day_type: 'push', started_at: null, ended_at: null }));
  const sets = sessions.flatMap((x) => [1, 2].map((n) => ({ session_id: x.id, exercise_id: 'press', set_number: n, weight: 100, reps: 8, bodyweight: null })));
  it('reads your pace and what hurts', () => {
    const t = data({ sessions, sets: sets.map((x) => (x.session_id === 'x22' ? { ...x, pain: true } : x)) });
    const i = labInputs(t, s, null, null, today);
    expect(i.perWeek).toBeGreaterThan(3); expect(i.perWeek).toBeLessThan(4);
    expect(i.hurting).toEqual(['chest']);
    expect(labInputs(data({ sessions, sets }), s, null, null, today).hurting).toEqual([]);
  });
  it('works with no sessions at all', () => {
    expect(labInputs(data(), s, null, null, today)).toMatchObject({ perWeek: 3, perSetMin: 5, ownPace: false });
  });
  it('compares before and since only after 4 weeks, and not after going back', () => {
    const t = data({ sessions, sets });
    expect(beforeAfter(t, s, today)?.ready).toBe(true);
    expect(beforeAfter(t, s, '2026-12-01')?.ready).toBe(false);
    expect(beforeAfter({ ...t, versions: t.versions!.map((v) => ({ ...v, active: !v.active })) }, s, today)).toBeNull();
  });
});

describe('program lab: other days', () => {
  const gate = (exercise: string, goHome: string): GateRule => ({ exercise, mode: 'absolute', full: 7, goHome: { exercise: goHome, mode: 'absolute', threshold: 5 } });
  const ppl: Settings = { ...DEFAULTS, training: { ...DEFAULTS.training, gates: { push: gate('Press', 'fly'), pull: gate('pullup', 'row') } } };
  const p = { rotation: ['upper', 'lower'], days: { upper: [{ slotId: 's1', exerciseId: 'press', sets: 3 }], lower: [] } };
  it('moves the cardio days to the same half', () => {
    expect(splitFor(ppl, ['upper', 'lower'])).toEqual({ rotation: ['upper', 'lower'], notOnOrBeforeDay: 'lower', afterDays: ['upper'] });
  });
  it('moves the first-set check with its lift, and go home only when that lift comes along', () => {
    const t = data(), g = gatesFor(ppl, p, (id) => t.exercises.find((e) => e.id === id));
    expect(g.upper).toMatchObject({ exercise: 'Press', full: 7, goHome: null });
    expect(g.lower).toBeNull();
  });
  it('saves the days with both versions, and brings the old ones back', async () => {
    store.clear();
    const t = data(), next = await applySplit(t, ppl, p, 'Upper/lower', []);
    const ch = saveSettings.mock.calls[0][0] as { training: { rotation: string[]; splits: Record<string, { rotation: string[] }> } };
    expect(ch.training.rotation).toEqual(['upper', 'lower']);
    const s2 = { ...ppl, training: { ...ppl.training, ...ch.training } } as Settings;
    expect(splitBack(s2, t.slots, 'v1id').rotation).toEqual(['push', 'pull', 'legs']);
    expect(splitBack(s2, next.slots, next.programVersionId!).rotation).toEqual(['upper', 'lower']);
    // A version from before the lab has no saved days: the first split its days fit.
    const old = ['push', 'pull', 'legs'].map((d) => slot(d, 'press', { day_type: d }));
    expect(splitBack(s2, old, 'v0id').rotation).toEqual(['push', 'pull', 'legs']);
  });
  it('changes nothing when the settings cannot be saved', async () => {
    store.clear(); saveSettings.mockRejectedValueOnce(new Error('offline'));
    await expect(applySplit(data(), ppl, p, 'Upper/lower', [])).rejects.toThrow();
    expect(store.size).toBe(0);
  });
});
