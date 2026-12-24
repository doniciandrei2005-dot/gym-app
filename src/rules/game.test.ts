import { describe, it, expect } from 'vitest';
import { DEFAULTS, type Settings } from '../config/defaults';
import { addDays } from '../lib/dates';
import { computeGame, levelFrom, muscleLevel, monthRecap, titleFor, chapters, planBeatsBest, xpByDay, type GameInput, type GSet } from './game';
import type { Exercise } from './types';
import type { DayTotals, Target } from './nutrition';
import type { RecoveryDay } from './recovery';

const START = '2026-11-02'; // a Monday
const S: Settings = { ...DEFAULTS, body: { ...DEFAULTS.body, startDate: START } };
const EX: Exercise = { id: 'bench', name: 'Bench', muscle: 'chest', day_type: 'push', rep_min: 6, rep_max: 10, weight_step: 2.5, loading: 'barbell', active: true };
const SLOTS = [{ day_type: 'push', exercise_id: 'bench', sets: 3, backup_for: null, abs_rotation: false }];
const T: Target = { id: 't', start_date: '2026-10-01', kcal: 2700, kcal_low: 2550, kcal_high: 2850, protein: 180, protein_floor: 170, net_carbs: null, fat: null, fat_low: null, fat_high: null, reason: null };
const tot = (kcal: number, protein = 180): DayTotals => ({ kcal, protein, carbs: 0, fat: 0, fibre: null, sugar: null, salt: null, sat_fat: null, alcohol_g: 0, basis: 'entries', status: 'logged', carbsAreTotal: false });
const rec = (date: string, x: Partial<RecoveryDay> = {}): RecoveryDay => ({ date, sleep_h: 7.5, hrv_ms: 60, resting_hr: 55, alcohol: false, away: false, illness: 'none', soreness: null, ...x });

function input(over: Partial<GameInput> = {}): GameInput {
  return {
    today: addDays(START, 6), s: S, sessions: [], sets: [], slots: SLOTS, exercises: [EX],
    recovery: [], trips: [], partyDates: [], food: null, targets: [T], creatine: [], weighIns: [],
    checkins: [], cardio: [], vo2: [], ...over,
  };
}
const sets = (sid: string, w: number, reps: number[]): GSet[] => reps.map((r, i) => ({ session_id: sid, exercise_id: 'bench', set_number: i + 1, weight: w, reps: r, bodyweight: null }));
const dayXp = (g: ReturnType<typeof computeGame>, d: string, key: string) => g.days.find((x) => x.date === d)?.items.find((i) => i.key === key);

describe('levels', () => {
  it('level n needs first + step * (n-1)', () => {
    expect(levelFrom(0, 500, 100)).toMatchObject({ level: 1, into: 0, need: 500 });
    expect(levelFrom(499, 500, 100).level).toBe(1);
    expect(levelFrom(500, 500, 100)).toMatchObject({ level: 2, into: 0, need: 600 });
    expect(levelFrom(1150, 500, 100)).toMatchObject({ level: 3, into: 50, need: 700 });
  });
  it('muscle level: +1 per 5% stronger, never below 1', () => {
    expect(muscleLevel(null, 5)).toBeNull();
    expect(muscleLevel(-0.1, 5)!.level).toBe(1);
    expect(muscleLevel(0.12, 5)!.level).toBe(3);
  });
});

describe('XP only for following the plan', () => {
  it('a full session earns the session XP; extra sets earn nothing more', () => {
    const g = computeGame(input({ sessions: [{ id: 'a', date: START, day_type: 'push' }], sets: sets('a', 80, [8, 8, 8, 8, 8]) }));
    expect(dayXp(g, START, 'session')!.xp).toBe(S.game.xp.session);
  });
  it('a short session earns its share; a reduced or stopped session counts in full', () => {
    const short = computeGame(input({ sessions: [{ id: 'a', date: START, day_type: 'push' }], sets: sets('a', 80, [8]) }));
    expect(dayXp(short, START, 'session')!.xp).toBe(Math.round(S.game.xp.session / 3));
    const adj = computeGame(input({ sessions: [{ id: 'a', date: START, day_type: 'push', exclude_reason: 'Recovery: reduce' }], sets: sets('a', 80, [8, 8]) }));
    expect(dayXp(adj, START, 'session')!.xp).toBe(S.game.xp.session);
    const sleep = computeGame(input({ sessions: [{ id: 'a', date: START, day_type: 'push', exclude_reason: 'Recovery: short sleep' }], sets: sets('a', 80, [8]) }));
    expect(dayXp(sleep, START, 'session')!.xp).toBe(Math.round(S.game.xp.session / 3));
    const gate = computeGame(input({ sessions: [{ id: 'a', date: START, day_type: 'push', readiness: 'reduced' }], sets: sets('a', 80, [8, 8]) }));
    expect(dayXp(gate, START, 'session')!.xp).toBe(S.game.xp.session);
    const stop = computeGame(input({ sessions: [{ id: 'a', date: START, day_type: 'push', exclude_reason: 'Stop rule' }], sets: sets('a', 80, [8]) }));
    expect(dayXp(stop, START, 'session')!.xp).toBe(S.game.xp.session);
  });
  it('training on a Rest verdict earns 0, resting on it earns the full session XP', () => {
    const r = [rec(START, { illness: 'fever_aches_chest' }), rec(addDays(START, 1), { illness: 'fever_aches_chest' })];
    const g = computeGame(input({ recovery: r, sessions: [{ id: 'a', date: START, day_type: 'push' }], sets: sets('a', 80, [8, 8, 8]) }));
    expect(dayXp(g, START, 'session')!.xp).toBe(0);
    expect(dayXp(g, addDays(START, 1), 'rest')!.xp).toBe(S.game.xp.restAsTold);
    expect(g.exercise.get('bench')![0].xp).toBe(0);
  });
  it('a session past the days-in-a-row limit earns 0, and the rest day after it earns', () => {
    const ss = [0, 1, 2, 3].map((i) => ({ id: `s${i}`, date: addDays(START, i), day_type: 'push' }));
    const g = computeGame(input({ sessions: ss, sets: ss.flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    expect(dayXp(g, addDays(START, 2), 'session')!.xp).toBe(S.game.xp.session);
    expect(dayXp(g, addDays(START, 3), 'session')!.xp).toBe(0);
    const g2 = computeGame(input({ sessions: ss.slice(0, 3), sets: ss.slice(0, 3).flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    expect(dayXp(g2, addDays(START, 3), 'rest')!.xp).toBe(S.game.xp.restAsTold);
  });
  it('a second session on the same day earns nothing', () => {
    const g = computeGame(input({ sessions: [{ id: 'a', date: START, day_type: 'push' }, { id: 'b', date: START, day_type: 'push' }], sets: [...sets('a', 80, [8, 8, 8]), ...sets('b', 80, [8, 8, 8])] }));
    expect(g.days[0].items.filter((i) => i.key === 'session')).toHaveLength(1);
    expect(g.exercise.get('bench')!.find((e) => e.sessionId === 'b')!.xp).toBe(0);
  });
  it('food: on target earns, under the calorie range earns 0, protein floor counts on its own', () => {
    const g = computeGame(input({ food: [{ date: START, t: tot(2700) }, { date: addDays(START, 1), t: tot(2000) }] }));
    expect(dayXp(g, START, 'food')!.xp).toBe(S.game.xp.foodOnTarget);
    expect(dayXp(g, addDays(START, 1), 'food')!.xp).toBe(0);
    expect(dayXp(g, addDays(START, 1), 'protein')!.xp).toBe(S.game.xp.protein);
  });
  it('food on target earns 0 while losing weight faster than the target check allows', () => {
    const w = Array.from({ length: 14 }, (_, i) => ({ id: `${i}`, date: addDays(START, i - 13), measured_at: '', weight_kg: 85 - i * 0.15, not_fasted: false, source: 'x', flags: [], expected: null }));
    const g = computeGame(input({ weighIns: w, food: [{ date: START, t: tot(2700) }] }));
    expect(dayXp(g, START, 'food')!.xp).toBe(0);
  });
  it('a day is capped; the check-in comes on top', () => {
    const big = { ...S, game: { ...S.game, dailyCap: 100 } };
    const g = computeGame(input({ s: { ...big, body: { ...big.body, checkinEveryDays: 14 } }, sessions: [{ id: 'a', date: START, day_type: 'push' }], sets: sets('a', 80, [8, 8, 8]),
      food: [{ date: START, t: tot(2700) }], checkins: [{ id: 'c', date: START, skipped: false }] }));
    expect(g.days[0].xp).toBe(100 + S.game.xp.checkin + (g.days[0].items.filter((i) => i.key === 'quest').reduce((a, i) => a + i.xp, 0)));
  });
});

describe('exercise XP', () => {
  it('sets done, more reps, more weight and a new best', () => {
    const ss = [0, 2, 4].map((i) => ({ id: `s${i}`, date: addDays(START, i), day_type: 'push' }));
    const g = computeGame(input({ sessions: ss, sets: [...sets('s0', 80, [8, 8, 8]), ...sets('s2', 80, [9, 9, 8]), ...sets('s4', 82.5, [8, 8, 8])] }));
    const e = g.exercise.get('bench')!;
    const E = S.game.exercise;
    expect(e[0].xp).toBe(E.session);
    expect(e[1].parts.map((p) => p.key)).toEqual(['done', 'reps', 'best']);
    expect(e[1].xp).toBe(E.session + 2 * E.perRep + E.newBest);
    expect(e[2].parts.map((p) => p.key)).toContain('weight');
    expect(e[2].total).toBe(e[0].xp + e[1].xp + e[2].xp);
  });
});

describe('weeks, streak and quests', () => {
  const week = (mon: string, n: number) => [0, 2, 4].slice(0, n).map((i) => ({ id: `${mon}-${i}`, date: addDays(mon, i), day_type: 'push' }));
  it('streak counts weeks on plan; a paused week neither breaks nor counts', () => {
    const w1 = START, w2 = addDays(START, 7), w3 = addDays(START, 14), w4 = addDays(START, 21);
    const ss = [...week(w1, 3), ...week(w3, 3), ...week(w4, 3)];
    const away = [0, 1, 2, 3].map((i) => rec(addDays(w2, i), { away: true }));
    const g = computeGame(input({ today: addDays(w4, 6), s: { ...S, scorecard: { ...S.scorecard, plannedSessionsPerWeek: 3 } }, recovery: away,
      sessions: ss, sets: ss.flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    expect(g.weeks.map((w) => w.onPlan)).toEqual([true, null, true, true]);
    expect(g.streak).toBe(3);
    const missed = computeGame(input({ today: addDays(w4, 6), s: { ...S, scorecard: { ...S.scorecard, plannedSessionsPerWeek: 3 } },
      sessions: ss, sets: ss.flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    expect(missed.weeks[1].onPlan).toBe(false);
    expect(missed.streak).toBe(2);
    expect(missed.bestStreak).toBe(2);
  });
  it('the current week does not break the streak before it ends', () => {
    const g = computeGame(input({ today: addDays(START, 2), sessions: week(START, 1), sets: sets(`${START}-0`, 80, [8, 8, 8]) }));
    expect(g.weeks[0]).toMatchObject({ current: true, onPlan: null });
  });
  it('quests: sessions first, then last week\'s weakest areas; bonus XP when done', () => {
    const w2 = addDays(START, 7);
    const sleepBad = [0, 1, 2, 3, 4, 5, 6].map((i) => rec(addDays(START, i), { sleep_h: 6 }));
    const g = computeGame(input({ today: addDays(w2, 6), recovery: sleepBad, weighIns: [0, 1, 2, 3, 4].map((i) => ({ id: `${i}`, date: addDays(START, i), measured_at: '', weight_kg: 80, not_fasted: false, source: 'x', flags: [], expected: null })) }));
    const q = g.weeks[1].quests.map((x) => x.key);
    expect(q[0]).toBe('sessions');
    expect(q.indexOf('sleep')).toBeLessThan(q.includes('weigh') ? q.indexOf('weigh') : 99);
    const wk1 = g.weeks[0].quests.find((x) => x.key === 'weigh');
    if (wk1) expect(wk1.done).toBe(true);
  });
});

describe('badges, bank and recap', () => {
  it('first new best and 100 kg club get dates', () => {
    const ss = [0, 2].map((i) => ({ id: `s${i}`, date: addDays(START, i), day_type: 'push' }));
    const g = computeGame(input({ sessions: ss, sets: [...sets('s0', 95, [8, 8, 8]), ...sets('s2', 100, [8, 8, 8])] }));
    expect(g.badges.find((b) => b.id === 'bests-1')!.date).toBe(addDays(START, 2));
    expect(g.badges.find((b) => b.id === 'load-100')!.date).toBe(addDays(START, 2));
    expect(g.badges.find((b) => b.id === 'load-140')!.progress).toEqual([100, 140]);
    expect(g.newBadgesToBank['load-100']).toBe(addDays(START, 2));
  });
  it('closed weeks are offered to the bank and then read back from it', () => {
    const today = addDays(START, 60);
    const ss = week(START, 3);
    const live = computeGame(input({ today, sessions: ss, sets: ss.flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    expect(live.toBank[START]).toBeDefined();
    const bank = { weeks: { [START]: { ...live.toBank[START], xp: 1234 } }, badges: {} };
    const g = computeGame(input({ today, bank }));
    expect(g.weeks[0]).toMatchObject({ banked: true, xp: 1234 });
    expect(g.total).toBeGreaterThanOrEqual(1234);
    expect(g.exercise.get('bench') ?? []).toEqual([]);
  });
  it('year recap adds up the months, banked weeks included', () => {
    const today = addDays(START, 70);
    const ss = [...week(START, 3), ...week(addDays(START, 49), 3)];
    const live = computeGame(input({ today, sessions: ss, sets: ss.flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    expect(live.toBank[START].sessions).toBe(3);
    const bank = { weeks: Object.fromEntries(Object.entries(live.toBank)), badges: {} };
    const g = computeGame(input({ today, bank, sessions: ss, sets: ss.flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    expect(g.weeks[0].banked).toBe(true);
    const y = monthRecap(g, '2026');
    expect(y.sessions).toBe(6);
    expect(y.xp).toBe(monthRecap(g, '2026-11').xp + monthRecap(g, '2026-12').xp + monthRecap(g, '2026-10').xp);
  });
  it('monthly recap counts the month', () => {
    const ss = week(START, 3);
    const g = computeGame(input({ today: addDays(START, 20), sessions: ss, sets: ss.flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    const r = monthRecap(g, '2026-11');
    expect(r.sessions).toBe(3);
    expect(r.xp).toBeGreaterThan(0);
    expect(r.xpAfter - r.xpBefore).toBe(r.xp);
  });
});

describe('shield, titles, chapters, plan beats best', () => {
  it('a streak shield covers one missed week after 8 weeks on plan', () => {
    const s3 = { ...S, scorecard: { ...S.scorecard, plannedSessionsPerWeek: 3 } };
    const mons = [...Array(11).keys()].map((i) => addDays(START, 7 * i));
    const ss = mons.filter((_, i) => i !== 8).flatMap((m) => week(m, 3));
    const g = computeGame(input({ s: s3, today: addDays(mons[10], 6), sessions: ss, sets: ss.flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    expect(g.weeks[8]).toMatchObject({ onPlan: null, shielded: true });
    expect(g.streak).toBe(10);
    expect(g.shields).toMatchObject({ held: 0, towardsNext: 2 });
    const ss2 = mons.filter((_, i) => i !== 3).flatMap((m) => week(m, 3));
    const g2 = computeGame(input({ s: s3, today: addDays(mons[10], 6), sessions: ss2, sets: ss2.flatMap((q) => sets(q.id, 80, [8, 8, 8])) }));
    expect(g2.weeks[3].onPlan).toBe(false);
    expect(g2.streak).toBe(7);
  });
  it('titles by level', () => {
    expect(titleFor(1)).toEqual({ title: 'Rookie', next: [5, 'Regular'] });
    expect(titleFor(12).title).toBe('Committed');
    expect(titleFor(80)).toEqual({ title: 'Elite', next: null });
  });
  it('chapters are 8-week blocks from the start', () => {
    const c = chapters('2026-10-28', '2026-12-30', 56);
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ n: 1, start: '2026-10-28', end: '2026-12-22', current: false });
    expect(c[1]).toMatchObject({ n: 2, start: '2026-12-23', current: true });
  });
  it('plan beats best only when the planned sets give a higher e1RM', () => {
    const past = [{ sets: [{ weight: 80, reps: 8, bodyweight: null, set_number: 1 }] }];
    expect(planBeatsBest(EX, [{ weight: 80, reps: 9 }], past, 10, null)).toBe(true);
    expect(planBeatsBest(EX, [{ weight: 80, reps: 8 }], past, 10, null)).toBe(false);
    expect(planBeatsBest(EX, [{ weight: 80, reps: 9 }], [], 10, null)).toBe(false);
  });
  it('xp by day covers the range', () => {
    const g = computeGame(input({ sessions: week(START, 1), sets: sets(`${START}-0`, 80, [8, 8, 8]) }));
    expect(xpByDay(g, START, addDays(START, 6)).get(START)).toBeGreaterThan(0);
  });
});

function week(mon: string, n: number) { return [0, 2, 4].slice(0, n).map((i) => ({ id: `${mon}-${i}`, date: addDays(mon, i), day_type: 'push' })); }
