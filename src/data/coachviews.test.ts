import { describe, expect, it, vi } from 'vitest';
// No database in tests: every loader fails, and the views still come out from what the app holds.
vi.mock('./bodylog', async (orig) => ({ ...(await orig<typeof import('./bodylog')>()), loadHr: () => Promise.reject(new Error('offline')) }));
vi.mock('./strain', async (orig) => ({ ...(await orig<typeof import('./strain')>()), loadWorkouts: () => Promise.reject(new Error('offline')), loadRestHr: () => Promise.reject(new Error('offline')) }));
vi.mock('./micros', async (orig) => ({ ...(await orig<typeof import('./micros')>()), loadMicros: () => Promise.reject(new Error('offline')) }));
vi.mock('./sleep', async (orig) => ({ ...(await orig<typeof import('./sleep')>()), loadNight: () => Promise.reject(new Error('offline')) }));
vi.mock('./lab', async (orig) => ({ ...(await orig<typeof import('./lab')>()), loadLabHistory: () => Promise.reject(new Error('offline')) }));
import { coachViews } from './coachviews';
import { coachSnapshot } from './coachsnap';
import { DEFAULTS } from '../config/defaults';
import type { TrainingData } from './training';
import type { BodyData } from './body';
import type { Exercise } from '../rules/types';
import { addDays } from '../lib/dates';

const today = '2026-12-28';
const bench = { id: 'e1', name: 'Machine Chest Press', muscle: 'chest', day_type: 'push', rep_min: 6, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true } as Exercise;
const row = { id: 'e2', name: 'Seated Cable Row', muscle: 'lats', day_type: 'pull', rep_min: 8, rep_max: 12, weight_step: 2.5, loading: 'stack', active: true } as Exercise;
function training(): TrainingData {
  const sessions = [], sets = [];
  for (let i = 0; i < 16; i++) {
    const date = addDays(today, -47 + i * 3), push = i % 2 === 0;
    sessions.push({ id: `s${i}`, date, day_type: push ? 'push' : 'pull', exclude_reason: null, started_at: `${date}T17:00:00Z`, ended_at: `${date}T18:00:00Z` });
    for (let n = 1; n <= 3; n++) sets.push({ session_id: `s${i}`, exercise_id: push ? 'e1' : 'e2', set_number: n, weight: 60 + i * 1.25, reps: 8, bodyweight: null });
  }
  return { loadedAt: 0, exercises: [bench, row], programVersionId: 'pv', sessions, sets, weighIns: [],
    slots: [{ id: 'p1', day_type: 'push', position: 1, label: null, exercise_id: 'e1', sets: 3, start_weight: null, backup_for: null, abs_rotation: false },
      { id: 'p2', day_type: 'pull', position: 1, label: null, exercise_id: 'e2', sets: 3, start_weight: null, backup_for: null, abs_rotation: false }] } as unknown as TrainingData;
}
function body(): BodyData {
  const recovery = [], weighIns = [];
  for (let i = 0; i < 50; i++) recovery.push({ id: `r${i}`, date: addDays(today, -49 + i), sleep_h: 7 + (i % 3) * 0.3, hrv_ms: 60 + (i % 5), resting_hr: 55 - (i % 3), alcohol: false, away: false, illness: null, soreness: null } as BodyData['recovery'][number]);
  for (let i = 0; i < 30; i++) weighIns.push({ id: `w${i}`, date: addDays(today, -29 + i), measured_at: `${addDays(today, -29 + i)}T07:00:00Z`, weight_kg: 80 - i * 0.05, not_fasted: false, source: 'manual' } as unknown as BodyData['weighIns'][number]);
  return { loadedAt: 0, userId: 'u', weighIns, trips: [], partyDates: [], recovery };
}

describe('coach views', () => {
  it('works out the other screens without the database, and fits in the snapshot', async () => {
    const t = training(), b = body();
    const v = await coachViews(DEFAULTS, t, b, null, null, today);
    const progress = v.progress as { key: string; latest: { value: number } | null; points: unknown[] }[];
    expect(progress.length).toBeGreaterThan(3);
    expect(progress.find((m) => m.key === 'strength')?.latest?.value).toBeGreaterThan(100);
    expect(v.statsLab).toBeTruthy();
    expect((v.statsLab as { history: string }).history).toMatch(/short/);
    expect(v.game).toBeTruthy();
    expect(v.cardio).toBeTruthy();
    expect(v.programLab).toBeTruthy();
    expect(v.year).toBeTruthy();
    expect(v.micros).toBeUndefined(); // no food data and no vitamin list
    expect(v.lastNight).toBeNull();
    const snap = coachSnapshot(DEFAULTS, t, b, null, null, today, Date.parse(`${today}T08:00:00Z`), [], [], v);
    const size = JSON.stringify(snap).length;
    expect(snap.views).toBe(v);
    expect(size).toBeLessThan(900_000);
  });
});
