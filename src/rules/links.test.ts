import { describe, it, expect } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import { addDays } from '../lib/dates';
import {
  proteinNeed, onDeficit, proteinPerMeal, fibreFat, stepsShift, sleepWeek, alcoholAfterLifting, muscleLoad, programMuscles,
  hrvTrend, fullWeeks, daysOff, rhrRising, cardioMinutes, vo2Category, waistToHeight, ffmi, recompStatus, waterJump, creatineStart,
  recoveryPatterns, SOURCES,
} from './links';
import { sessionAdjust, type DayVerdict, type RecoveryDay } from './recovery';
import { buildTips } from './tips';
import type { Exercise } from './types';
import type { FlaggedWeighIn } from './weight';

const T = DEFAULTS.tips;
const day = (date: string, x: Partial<RecoveryDay> = {}): RecoveryDay => ({ date, sleep_h: 8, hrv_ms: 70, resting_hr: 55, alcohol: false, away: false, illness: null, soreness: null, ...x });
const ex = (id: string, muscle: string, sec: string[] = []): Exercise => ({ id, name: id, muscle, secondary_muscles: sec, day_type: 'push', rep_min: 5, rep_max: 10, weight_step: 2.5, loading: 'stack', active: true });
const w = (date: string, kg: number): FlaggedWeighIn => ({ id: date, date, measured_at: date + 'T07:00:00Z', weight_kg: kg, not_fasted: false, source: 'scale', flags: [], expected: null });

describe('food ← body', () => {
  it('protein: 1.6 g/kg, or 2.3 g/kg lean mass on a deficit when that is higher', () => {
    expect(proteinNeed(80, 68, false, T)).toEqual({ grams: 128, top: 176, fromLean: false });
    expect(proteinNeed(80, 68, true, T)).toEqual({ grams: 157, top: 176, fromLean: true });
  });
  it('deficit from target vs maintenance or a falling trend', () => {
    expect(onDeficit(2300, 2600, null)).toBe(true);
    expect(onDeficit(2550, 2600, 0)).toBe(false);
    expect(onDeficit(null, null, -0.3)).toBe(true);
  });
  it('protein per meal counts meals over 0.4 g/kg', () => {
    const e = [
      { date: 'd1', meal: 'breakfast', protein: 10 }, { date: 'd1', meal: 'lunch', protein: 40 }, { date: 'd1', meal: 'dinner', protein: 50 },
      { date: 'd2', meal: 'breakfast', protein: 35 }, { date: 'd2', meal: 'lunch', protein: 20 }, { date: 'd2', meal: 'dinner', protein: 40 },
    ];
    const r = proteinPerMeal(e, ['d1', 'd2'], 80, T)!;
    expect(r.dose).toBe(32);
    expect(r.mealsHit).toBe(2);
    expect(r.meals[0]).toEqual({ meal: 'breakfast', protein: 23 });
  });
  it('fibre per 1000 kcal and fat %', () => {
    const d = { kcal: 2500, fat: 50, fibre: 25 };
    expect(fibreFat([d, d, d])).toEqual({ days: 3, fibrePer1000: 10, fatPct: 18, fibreG: 25 });
    expect(fibreFat([d, d])).toBeNull();
  });
});

describe('body ← steps, sleep, alcohol', () => {
  it('steps shift moves maintenance by 0.4 kcal per kg per 1000 steps', () => {
    const rows = [...Array(28).keys()].map((i) => ({ date: addDays('2026-12-14', -i), steps: i < 14 ? 10000 : 7000 }));
    const r = stepsShift(rows, '2026-12-15', 80, T)!;
    expect(r).toMatchObject({ now: 10000, before: 7000, diff: 3000, kcal: 96, shifted: true, low: false });
  });
  it('sleep needs 4 nights', () => {
    expect(sleepWeek([day('2026-12-15', { sleep_h: 6 }), day('2026-12-14', { sleep_h: 6.5 }), day('2026-12-13', { sleep_h: 7 })], '2026-12-15')).toBeNull();
    expect(sleepWeek([6, 6.5, 7, 6.5].map((h, i) => day(addDays('2026-12-15', -i), { sleep_h: h })), '2026-12-15')).toEqual({ avg: 6.5, n: 4 });
  });
  it('alcohol on a lifting day or the day after', () => {
    expect(alcoholAfterLifting(['2026-12-05', '2026-12-08', '2026-12-12'], ['2026-12-04', '2026-12-12'], '2026-12-01', '2026-12-15')).toEqual(['2026-12-05', '2026-12-12']);
  });
});

describe('training', () => {
  it('sets per muscle and times per week over full weeks, helpers by their share', () => {
    const exs = [ex('bench', 'chest', ['triceps']), ex('fly', 'chest')];
    const sessions = [{ id: 's1', date: '2026-12-01' }, { id: 's2', date: '2026-12-04' }, { id: 's3', date: '2026-12-15' }];
    const sets = [
      ...[1, 2, 3].map(() => ({ session_id: 's1', exercise_id: 'bench' })), ...[1, 2, 3].map(() => ({ session_id: 's1', exercise_id: 'fly' })),
      ...[1, 2, 3].map(() => ({ session_id: 's2', exercise_id: 'bench' })),
      ...[1, 2, 3, 4].map(() => ({ session_id: 's3', exercise_id: 'bench' })),
    ];
    const pm = programMuscles([{ exercise_id: 'bench', backup_for: null, abs_rotation: false }], exs);
    expect(fullWeeks('2026-12-15', 2, [], 3)).toEqual(['2026-12-07', '2026-11-30']);
    expect(fullWeeks('2026-12-15', 2, [{ start_date: '2026-12-08', end_date: '2026-12-11' }], 3)).toEqual(['2026-11-30', '2026-11-23']);
    const r = muscleLoad(fullWeeks('2026-12-15', 2, [], 3), sessions, sets, exs, new Set([...pm, 'triceps']));
    expect(r.find((x) => x.muscle === 'chest')).toEqual({ muscle: 'chest', setsPerWeek: 4.5, timesPerWeek: 1 });
    expect(r.find((x) => x.muscle === 'triceps')).toEqual({ muscle: 'triceps', setsPerWeek: 1.7, timesPerWeek: 0 });
  });
  it('7-day HRV more than 0.5 SD under normal is low', () => {
    const rec = [...Array(40).keys()].map((i) => day(addDays('2026-12-15', -i), { hrv_ms: i < 7 ? 55 : i % 2 ? 66 : 74 }));
    const r = hrvTrend(rec, '2026-12-15', { trips: [], partyDates: [] }, T)!;
    expect(r.low).toBe(true);
    expect(r.week).toBe(55);
  });
  it('days off and the first session back has fewer sets', () => {
    expect(daysOff(['2026-12-01', '2026-12-05'], '2026-12-15')).toBe(10);
    const v = { verdict: 'train', reasons: [], score: 60 } as unknown as DayVerdict;
    expect(sessionAdjust(v, 8, DEFAULTS.recovery, 10, 7)).toMatchObject({ mode: 'reduced', exclude: 'Break: reduced sets' });
    expect(sessionAdjust(v, 8, DEFAULTS.recovery, 3, 7)).toMatchObject({ mode: 'normal', exclude: null });
  });
  it('rising resting HR: 3 mornings 5+ over normal', () => {
    const rec = [day('2026-12-13', { resting_hr: 61 }), day('2026-12-14', { resting_hr: 62 }), day('2026-12-15', { resting_hr: 60 })];
    expect(rhrRising(rec, '2026-12-15', 55, T)).toEqual([61, 62, 60]);
    expect(rhrRising(rec, '2026-12-15', 56, T)).toBeNull();
  });
});

describe('cardio and body markers', () => {
  it('WHO minutes, vigorous counts double, 4x4 uses the protocol length', () => {
    const r = cardioMinutes([{ date: '2026-12-14', kind: '4x4', minutes: null }, { date: '2026-12-15', kind: 'easy', minutes: 30 }], '2026-12-09', '2026-12-15', DEFAULTS.cardio.fourByFour, DEFAULTS.cardio.sprint);
    expect(r).toEqual({ moderate: 30, vigorous: 40, equivalent: 110 });
  });
  it('VO2max bands from FRIEND percentiles', () => {
    expect(vo2Category(50, 21, 'male')).toMatchObject({ band: 'above average', median: 48, next: 55.2 });
    expect(vo2Category(30, 45, 'female')).toMatchObject({ band: 'above average', median: 26.7 });
    expect(vo2Category(63, 25, 'male').band).toBe('very high');
  });
  it('waist ÷ height and FFMI', () => {
    expect(waistToHeight(84, 186)).toBe(0.45);
    expect(ffmi(70, 186)).toBe(19.9);
  });
  it('recomp status', () => {
    expect(recompStatus({ date: 'a', weight: 80, waist: 85, bf: 15 }, { date: 'b', weight: 80.2, waist: 84, bf: 14 }, 0).status).toBe('recomp');
    expect(recompStatus({ date: 'a', weight: 80, waist: 85, bf: 15 }, { date: 'b', weight: 81.5, waist: 86, bf: 16.5 }, 0.3).status).toBe('fat_gain');
    expect(recompStatus({ date: 'a', weight: 84.1, waist: 84, bf: 16.9 }, { date: 'b', weight: 85.2, waist: 84.6, bf: 16.2 }, 0).status).toBe('lean_gain');
  });
  it('a scale jump after a salty day is water', () => {
    const ws = [w('2026-12-10', 80), w('2026-12-12', 80.2), w('2026-12-14', 80), w('2026-12-15', 80.9)];
    const food = [...Array(15).keys()].map((i) => ({ date: addDays('2026-12-14', -i), salt: i === 0 ? 9 : 5, carbs: 250 }));
    expect(waterJump(ws, '2026-12-15', food, T)).toMatchObject({ jump: 0.8, salty: true, carby: false });
    expect(waterJump(ws, '2026-12-15', food.map((f) => ({ ...f, salt: 5 })), T)).toBeNull();
  });
  it('creatine start within 28 days', () => {
    const dates = [...Array(10).keys()].map((i) => addDays('2026-12-15', -i));
    expect(creatineStart(dates, '2026-12-15', 28)).toBe('2026-12-06');
    expect(creatineStart([...Array(40).keys()].map((i) => addDays('2026-12-15', -i)), '2026-12-15', 28)).toBeNull();
  });
});

describe('patterns and the tab', () => {
  it('alcohol and sleep effects on the score', () => {
    const rec = [...Array(30).keys()].map((i) => day(addDays('2026-12-15', -i), { sleep_h: 6 + (i % 3), alcohol: i % 7 === 0 }));
    const score = new Map(rec.map((r) => [r.date, r.alcohol ? 30 : 40 + (r.sleep_h! - 6) * 5]));
    const p = recoveryPatterns(rec, score, [], { trips: [], partyDates: [] });
    expect(p.find((x) => x.key === 'sleep')!.points).toBe(5);
    expect(p.find((x) => x.key === 'alcohol')!.points).toBe(-15);
    expect(p.find((x) => x.key === 'steps')!.points).toBeNull();
  });
  it('builds tips from empty data without throwing, and every source is known', () => {
    const tips = buildTips({ today: '2026-12-15', s: DEFAULTS, verdict: null, recovery: [], ctx: { trips: [], partyDates: [] }, weighIns: [], bw: null,
      sessions: [], sets: [], slots: [], exercises: [], perExercise: new Map(), food: null, steps: [], cardio: [], checkins: [], vo2: [], nextDay: null, weekActions: [] });
    expect(tips.map((t) => t.id)).toContain('cardio-minutes');
    for (const t of tips) for (const k of t.sources) expect(SOURCES[k]).toBeTruthy();
  });
});
