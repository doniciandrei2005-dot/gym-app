// @vitest-environment node
// Ideas 172-177 (27 Dec): numbers and advice that were wrong.
import { describe, expect, it } from 'vitest';
import { exerciseRecords } from './stats';
import { steadyTrend, targetCheck } from './target';
import { creatineStart } from './links';
import { verdictFor, type RecoveryDay } from './recovery';
import { todayAdjust } from '../data/plan';
import { openPain } from '../data/pain';
import { DEFAULTS } from '../config/defaults';
import { addDays } from '../lib/dates';
import type { Exercise } from './types';
import type { Target } from './nutrition';

const c = { ...DEFAULTS.nutrition.targetCheck };
const target = { id: 'a', start_date: '2026-11-01', kcal: 2700, kcal_low: 2550, kcal_high: 2850, protein: 180, protein_floor: 170, net_carbs: 320, fat: 80, maintenance: 2800, reason: '' } as unknown as Target;
const weigh = (f: (i: number) => number) => [...Array(14).keys()].map((i) => ({ id: `${i}`, date: addDays('2026-12-01', i), measured_at: '', weight_kg: f(i), not_fasted: false, source: 'x', flags: [], expected: null })) as never;
const days = [...Array(14).keys()].map((i) => ({ date: addDays('2026-12-01', i), t: { kcal: 2700, protein: 180, status: 'logged', basis: 'entries' } })) as never;

describe('maintenance (172)', () => {
  it('a steady trend gives one, a jumpy one keeps the last', () => {
    expect(steadyTrend({ low: -0.3, high: 0.3 }, 7700)).toBe(true);
    expect(steadyTrend({ low: -0.74, high: 2.15 }, 7700)).toBe(false);
    expect(targetCheck('2026-12-15', weigh((i) => 80 + (i % 2) * 0.2), days, target, [], c).maintenance).toBeGreaterThan(2500);
    const jumpy = targetCheck('2026-12-15', weigh((i) => 80 + (i % 3) * 1.4), days, target, [], c);
    expect(jumpy.maintenance).toBeNull();
    expect(jumpy.proposed!.maintenance).toBe(2800);
  });
  it('creatine water: no new maintenance, and the reason says so', () => {
    const r = targetCheck('2026-12-15', weigh((i) => 80 + i * 0.07), days, target, [], c, null, '2026-12-02');
    expect(r.maintenance).toBeNull();
    expect(r.reasons.join(' ')).toContain('Creatine since 02/12');
  });
});

it('a few missed creatine ticks do not end the run (173)', () => {
  const d = ['14', '15', '16', '17', '18', '19', '20', '21', '24', '25'].map((x) => `2026-12-${x}`);
  expect(creatineStart(d, '2026-12-27', 28)).toBe('2026-12-14');
  expect(creatineStart(d, '2027-01-02', 28)).toBeNull();
});

it('a painful lift stays open until it is trained again, or planned around (174)', () => {
  const t = { exercises: [{ id: 'p', name: 'Press', movement: 'vertical_press' }], slots: [], sessions: [{ id: 's', date: '2026-12-01' }], sets: [{ session_id: 's', exercise_id: 'p', pain: true }] } as never;
  const store: Record<string, string> = {};
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } };
  expect(openPain(t, DEFAULTS, [], '2026-12-27')).toEqual([{ exerciseId: 'p', date: '2026-12-01' }]);
  expect(openPain(t, DEFAULTS, [{ status: 'active', avoid_movements: ['vertical_press'], avoid_exercises: [] }] as never, '2026-12-27')).toEqual([]);
  store['gym:pain-ok'] = '["p:2026-12-01"]';
  expect(openPain(t, DEFAULTS, [], '2026-12-27')).toEqual([]);
});

describe('before the night is in (175) and after a break (176)', () => {
  const row = (date: string, resting_hr: number, rhr_samples: number, night = true) => ({ date, sleep_h: night ? 8 : null, hrv_ms: night ? 70 : null, resting_hr, rhr_samples, alcohol: null, illness: null, away: null }) as unknown as RecoveryDay;
  const rec = [...Array(20).keys()].map((i) => row(addDays('2026-12-01', i), 43, 110)).concat([...Array(8).keys()].map((i) => row(addDays('2026-11-20', i), 55, 10, false)));
  const ctx = { trips: [], partyDates: [] };
  it('normal resting HR is the one of whole nights', () => {
    expect(verdictFor(rec, '2026-12-21', ctx, DEFAULTS.recovery).normal.restingHr).toBe(43);
    expect(verdictFor([...rec, row('2026-12-21', 58, 0, false)], '2026-12-21', ctx, DEFAULTS.recovery).normal.restingHr).toBe(43);
  });
  it('first session after a break has fewer sets, for Train and the coach alike', () => {
    const a = todayAdjust({ sessions: [{ date: '2026-12-12' }] } as never, { recovery: rec, trips: [], partyDates: [] } as never, DEFAULTS, '2026-12-20');
    expect(a).toMatchObject({ mode: 'reduced', exclude: 'Break: reduced sets' });
  });
});

it('more reps at the same weight is the best set (177)', () => {
  const ex = { id: 'x', loading: 'stack', rep_min: 5, rep_max: 10 } as unknown as Exercise;
  const s = (date: string, reps: number) => ({ id: date, date, counted: true, sets: [{ weight: 80, reps, bodyweight: null, set_number: 1 }] }) as never;
  expect(exerciseRecords(ex, [s('2026-12-11', 10), s('2026-12-17', 11), s('2026-12-20', 10)], 10).best).toMatchObject({ date: '2026-12-17', reps: 11 });
});
