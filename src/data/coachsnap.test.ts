import { describe, expect, it } from 'vitest';
import { coachSnapshot, coachSnapshotSlowly } from './coachsnap';
import { DEFAULTS } from '../config/defaults';
import type { TrainingData } from './training';
import type { BodyData } from './body';
import type { Exercise } from '../rules/types';
import { addDays } from '../lib/dates';

const today = '2026-12-19';
const bench: Exercise = { id: 'e1', name: 'Machine Chest Press', muscle: 'chest', day_type: 'push', rep_min: 6, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true } as Exercise;
const legs: Exercise = { id: 'e3', name: 'Leg Press', muscle: 'quads', day_type: 'legs', rep_min: 8, rep_max: 12, weight_step: 5, loading: 'plates_total', active: true } as Exercise;
const row: Exercise = { id: 'e2', name: 'Seated Cable Row', muscle: 'lats', day_type: 'pull', rep_min: 8, rep_max: 12, weight_step: 2.5, loading: 'stack', active: true } as Exercise;

function training(): TrainingData {
  const sessions = [], sets = [];
  for (let i = 0; i < 8; i++) {
    const date = addDays(today, -26 + i * 3);
    const push = i % 2 === 0;
    sessions.push({ id: `s${i}`, date, day_type: push ? 'push' : 'pull', exclude_reason: null });
    for (let n = 1; n <= 3; n++) sets.push({ session_id: `s${i}`, exercise_id: push ? 'e1' : 'e2', set_number: n, weight: 60 + i * 2.5, reps: 8, bodyweight: null });
  }
  return {
    loadedAt: 0, exercises: [bench, row, legs], programVersionId: 'pv', sessions, sets, weighIns: [],
    slots: [
      { id: 'p1', day_type: 'push', position: 1, label: null, exercise_id: 'e1', sets: 3, start_weight: null, backup_for: null, abs_rotation: false },
      { id: 'p3', day_type: 'legs', position: 1, label: null, exercise_id: 'e3', sets: 3, start_weight: 100, backup_for: null, abs_rotation: false },
      { id: 'p2', day_type: 'pull', position: 1, label: null, exercise_id: 'e2', sets: 3, start_weight: null, backup_for: null, abs_rotation: false },
    ],
  };
}
function body(): BodyData {
  const recovery = [];
  for (let i = 0; i < 40; i++) recovery.push({ id: `r${i}`, date: addDays(today, -39 + i), sleep_h: 7 + (i % 3) * 0.3, hrv_ms: 60 + (i % 5), resting_hr: 55 - (i % 3), alcohol: false, away: false, illness: null, soreness: null } as BodyData['recovery'][number]);
  const weighIns = [];
  for (let i = 0; i < 14; i++) weighIns.push({ id: `w${i}`, date: addDays(today, -13 + i), measured_at: `${addDays(today, -13 + i)}T07:00:00Z`, weight_kg: 80 - i * 0.05, not_fasted: false, source: 'manual' } as unknown as BodyData['weighIns'][number]);
  return { loadedAt: 0, userId: 'u', weighIns, trips: [], partyDates: [], recovery };
}

describe('coach snapshot', () => {
  it("has the app's numbers, rules and library, and fits in a database row", () => {
    const s = coachSnapshot(DEFAULTS, training(), body(), null, null, today, Date.parse(`${today}T08:00:00Z`));
    expect(s.mornings?.length).toBe(14);
    expect(s.mornings?.at(-1)).toMatchObject({ date: today, verdict: expect.any(String) });
    expect(s.lifts?.map((l) => l.name).sort()).toEqual(['Machine Chest Press', 'Seated Cable Row']);
    expect(s.lifts?.find((l) => l.name === 'Machine Chest Press')?.e1rm).toBeGreaterThan(60);
    expect(s.nextSession?.exercises.length).toBeGreaterThan(0);
    expect(s.nextSession?.exercises[0].sets.length).toBe(3);
    expect(s.weight?.avg7).toBeCloseTo(79.5, 0);
    expect(s.week).toContain('My week');
    expect(s.library.length).toBeGreaterThan(100);
    // Round 2: chart series, the session with ids for the chat card, and the model/energy numbers.
    expect(s.series?.lifts['Machine Chest Press']?.length).toBeGreaterThan(1);
    expect(s.series?.weight.length).toBeGreaterThan(0);
    expect(s.nextSession?.dayType).toBeTruthy();
    expect(s.nextSession?.exercises[0].plan?.[0]).toEqual({ w: expect.any(Number), r: expect.any(Number) });
    expect(s.energy?.kcalPerKg).toBe(7700);
    expect(s.lifts?.every((l) => l.change4wPct === null || Math.abs(l.change4wPct) < 100)).toBe(true);
  });
  it('gives the same numbers in small steps', async () => {
    const t = training(), at = Date.parse(`${today}T08:00:00Z`);
    expect(JSON.stringify(await coachSnapshotSlowly(DEFAULTS, t, body(), null, null, today, at))).toBe(JSON.stringify(coachSnapshot(DEFAULTS, t, body(), null, null, today, at)));
  });
  it('leaves injured movements out of the next session and works out goals', () => {
    const t = training();
    const first = coachSnapshot(DEFAULTS, t, body(), null, null, today, Date.parse(`${today}T08:00:00Z`));
    const name = first.nextSession!.exercises[0].name;
    const id = first.nextSession!.exercises[0].id!;
    const s = coachSnapshot(DEFAULTS, t, body(), null, null, today, Date.parse(`${today}T08:00:00Z`), [{ id: 'i', area: 'x', side: null, started_on: today, status: 'active', healed_on: null,
      avoid_movements: [], avoid_exercises: [id], ladder: [], checks: [], note: null, see_doctor_by: null }],
      [{ id: 'g', kind: 'weight', title: 'w', exercise_id: null, habit: null, start_value: 82, target_value: 78, start_date: today, by_date: '2027-03-01', status: 'active', note: null }]);
    expect(s.nextSession?.skippedForInjury).toEqual([name]);
    expect(s.nextSession?.exercises.some((e) => e.name === name)).toBe(false);
    expect(s.goals?.g).toBeCloseTo(79.5, 0);
    expect(s.mine.find((m) => m.name === 'Seated Cable Row')?.movement).toBe('horizontal_row');
    expect(s.rules).not.toHaveProperty('pushBrief');
    expect(JSON.stringify(s).length).toBeLessThan(200_000);
  });
});
