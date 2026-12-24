// Bugs found in the 24 Dec test of 0.61 to 0.64, one test each.
import { describe, expect, it } from 'vitest';
import { DEFAULTS, type Settings } from '../config/defaults';
import { addDays, localDate } from '../lib/dates';
import { buildSession } from '../data/plan';
import type { TrainingData } from '../data/training';
import type { Cardio } from '../data/bodylog';
import { watchParts, watchTwin } from '../data/cardioplan';
import { STOP_SHORT_PREFIX } from './recovery';
import { fillBegan, intervalWindows, rideEnd, timerSteps, totalSec } from './cardioplan';
import { keepMaxNote, isMaxTest, MAX_NOTE, nextWatts, ridePeak } from './cardio';
import { afterHardRides } from './cardiostats';
import { nextUp, openTodo, type Todo, type TodoKey } from './nextup';
import type { Exercise } from './types';

const fb = { ...DEFAULTS.cardio.fourByFour, startWatts: 190, hrBand: { min: 165, max: 180 } };

describe('ride timer after the phone was locked', () => {
  const steps = timerSteps('4x4', fb, 190, null), T = Date.parse('2026-05-01T10:00:00Z'), end = T + totalSec(steps) * 1000;
  it('ends when the last step ended, not when you tap Save', () => {
    expect(rideEnd({ steps, startedAt: T, offset: 0, pausedAt: null }, end + 3600e3)).toBe(end);
    expect(rideEnd({ steps, startedAt: T, offset: 60e3, pausedAt: null }, end + 3600e3)).toBe(end - 60e3); // a minute skipped
    expect(rideEnd({ steps, startedAt: T, offset: 0, pausedAt: null }, T + 600e3)).toBe(T + 600e3); // stopped early
    expect(rideEnd({ steps, startedAt: T, offset: 0, pausedAt: T + 600e3 }, T + 7200e3)).toBe(T + 600e3); // stopped during a pause
  });
  it('puts missed intervals at their real times', () => {
    const last = steps.length - 1;
    const began = fillBegan(steps, { 0: T }, T, last);
    const w = intervalWindows(steps, began, end, steps.length);
    expect(w).toHaveLength(4);
    expect(w[0].from).toBe(T + steps[0].sec * 1000);
    expect(w[3].to).toBe(end - steps[last].sec * 1000);
    expect(fillBegan(steps, { 0: T, 1: T + 5 }, T, 2)[1]).toBe(T + 5); // what was seen stays
  });
});

describe('cardio', () => {
  const iv = (hr: number | null) => [1, 2, 3, 4].map((n) => ({ n, watts: 190, peak_hr: hr, arm_help: false }));
  const ride = (date: string, w: number, hr: number | null) => ({ date, kind: '4x4', hard_watts: w, intervals: iv(hr) });
  it('no double step from an old ride when the last one has no heart rate yet', () => {
    expect(nextWatts([ride('2026-12-17', 190, 150), ride('2026-12-24', 200, null)], fb).watts).toBe(205);
  });
  it('a corrected peak corrects the ride, a Watch peak stays', () => {
    expect(ridePeak(165, { hr_peak: 195, source: 'app', health_ref: null }, true)).toBe(165);
    expect(ridePeak(165, { hr_peak: 172, source: 'app', health_ref: 'hae:x' }, true)).toBe(172);
    expect(ridePeak(0, { hr_peak: 172, source: 'app', health_ref: null }, true)).toBe(172);
    expect(ridePeak(0, null, true)).toBe(null);
  });
  it('a max test stays one when its note is edited', () => {
    expect(keepMaxNote('')).toBe(MAX_NOTE);
    expect(keepMaxNote('felt sick')).toBe(`${MAX_NOTE}. felt sick`);
    expect(keepMaxNote(`${MAX_NOTE}, good`)).toBe(`${MAX_NOTE}, good`);
    expect(isMaxTest({ kind: 'other', note: keepMaxNote('felt sick') })).toBe(true);
  });
  it('says when lifting sessions are missing, not hard rides', () => {
    const hard = [...Array(9).keys()].map((i) => addDays('2026-10-01', i * 7));
    expect(afterHardRides([], hard)).toEqual({ need: 5, rides: 9, sessions: 0 });
  });
});

describe('next up', () => {
  const t = (key: TodoKey, state: Todo['state'] = 'todo'): Todo => ({ key, label: key, state });
  const at = { hour: 9, ask: false, running: false };
  it('a finished weigh-in, ride or tape day never takes the open place', () => {
    const r = nextUp([t('weigh', 'done'), t('ride', 'done'), t('session')], at);
    expect(openTodo('weigh', r)).toBe('session');
    expect(openTodo('ride', r)).toBe('session');
    expect(openTodo('due', r)).toBe('session'); // gone from the list
    expect(openTodo(null, r)).toBe('session');
  });
  it('a finished check-in or session still opens', () => {
    expect(openTodo('checkin', nextUp([t('checkin', 'done'), t('session')], at))).toBe('checkin');
  });
});

describe('sore lifts', () => {
  const ex = (id: string): Exercise => ({ id, name: id, muscle: 'chest', day_type: 'push', rep_min: 5, rep_max: 8, weight_step: 2.5, loading: 'stack', active: true });
  const slot = (id: string, position: number) => ({ id: 's' + id, day_type: 'push', position, exercise_id: id, sets: 3, start_weight: 50, backup_for: null, abs_rotation: false });
  const day = (n: number) => addDays(localDate(), -n);
  const s = (sore: Settings['training']['sore']) => ({ ...DEFAULTS, training: { ...DEFAULTS.training, sore } }) as Settings;
  const data = (dates: { n: number; why?: string }[] = []) => ({
    exercises: ['a', 'b', 'c'].map(ex), slots: [slot('a', 0), slot('c', 1)], weighIns: [], programVersionId: 'p',
    sessions: dates.map((x) => ({ id: 'q' + x.n, date: day(x.n), day_type: 'push', exclude_reason: x.why ?? null })),
    sets: dates.flatMap((x) => [1, 2, 3].map((k) => ({ session_id: 'q' + x.n, exercise_id: 'a', set_number: k, weight: 50, reps: 8, bodyweight: null }))),
  }) as unknown as TrainingData;
  it('never swaps in a lift that hurts too', () => {
    const sore = [{ exerciseId: 'a', since: day(3), swapTo: 'b', backFrom: null }, { exerciseId: 'b', since: day(3), swapTo: null, backFrom: null }];
    expect(buildSession(data(), s(sore), 'push', false).items.map((i) => i.exerciseId)).toEqual(['c']);
  });
  it('a session stopped 2 short is a step back too', () => {
    const sore = [{ exerciseId: 'a', since: day(20), swapTo: null, backFrom: day(6) }];
    const d = data([{ n: 30 }, { n: 5, why: STOP_SHORT_PREFIX }, { n: 2 }]);
    expect(buildSession(d, s(sore), 'push', false).items[0].bwNote ?? '').not.toContain('Coming back');
  });
});

describe('a ride the Watch split in two', () => {
  const T = Date.parse('2026-05-01T10:00:00Z');
  const c = (id: string, min: number, o = {}) => ({ id, date: '2026-05-01', kind: 'easy', source: 'health', modality: 'bike', minutes: 20, hr_peak: 150, started_at: new Date(T + min * 60000).toISOString(), ...o }) as unknown as Cardio;
  it('takes both parts and nothing else', () => {
    const xs = [c('a', 0, { hr_peak: 170 }), c('b', 21), c('later', 90), c('walk', 21, { modality: 'walk' }), c('mine', 21, { kind: '4x4' })];
    const ride = { from: T, to: T + 45 * 60000 }, twin = watchTwin(xs, '2026-05-01', ride)!;
    expect(twin.id).toBe('a');
    expect(watchParts(xs, twin, ride).map((x) => x.id)).toEqual(['b']);
  });
});
