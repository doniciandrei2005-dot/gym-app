import { describe, it, expect } from 'vitest';
import { yearRange, monthsOf } from './report';
import { sessionStory, type StoryInput } from './story';
import { verdictFor, askFeel, type RecoveryDay, type RecoveryRules } from './recovery';
import { feedbackOf, pumpByMuscle, achyLifts, feelVsScore } from './feedback';
import { setsByResponse } from './links3';
import { fibreSaltDay, fibreTarget, saltWeek } from './fibresalt';
import { gapLoss } from './gap';
import { todayLayout, moveCard, TODAY_CARDS, weighReminder } from './todaycards';
import { addDays } from '../lib/dates';

describe('83 year in review', () => {
  it('year range: partial this year, whole year before', () => {
    expect(yearRange('2026', '2026-12-17')).toMatchObject({ from: '2026-01-01', to: '2026-12-17', partial: true, kind: 'year', label: '2026' });
    expect(yearRange('2025', '2026-12-17')).toMatchObject({ to: '2025-12-31', partial: false });
  });
  it('months: every month listed, best by strength with 3+ sessions', () => {
    const s = [
      ...['2026-03-02', '2026-03-09', '2026-03-16'].map((date) => ({ date, formPct: 1 })),
      ...['2026-05-04', '2026-05-11', '2026-05-18', '2026-05-25'].map((date) => ({ date, formPct: 3 })),
      { date: '2026-06-01', formPct: 9 }, // one session: not enough for the month's strength
    ];
    const r = monthsOf(s, '2026-01-01', '2026-12-17');
    expect(r.months).toHaveLength(12);
    expect(r.months.find((m) => m.month === '2026-05')!.sessions).toBe(4);
    expect(r.months.find((m) => m.month === '2026-06')!.formPct).toBeNull();
    expect(r.best!.month).toBe('2026-05');
  });
  it('without strength data the busiest month wins', () => {
    const r = monthsOf([{ date: '2026-02-01', formPct: null }, { date: '2026-04-01', formPct: null }, { date: '2026-04-02', formPct: null }], '2026-01-01', '2026-12-31');
    expect(r.best!.month).toBe('2026-04');
  });
});

describe('74 session story', () => {
  const base: StoryInput = { date: '2026-12-17', dayLabel: 'Push', exercises: [], reps: 60, prevReps: null, minutes: null, usualMinutes: null, score: null, lowScore: 40 };
  it('new best over everything loaded comes first', () => {
    const lines = sessionStory({ ...base, exercises: [{ name: 'Bench press', now: 105, before: [{ date: '2026-11-01', best: 100 }, { date: '2026-11-20', best: 101 }, { date: '2026-12-10', best: 102 }] }] });
    expect(lines[0]).toBe('New best on Bench press: about 105 kg for one rep.');
  });
  it('best in N weeks, reps against last time, held on a low score, pace', () => {
    const lines = sessionStory({ ...base, exercises: [{ name: 'Squat', now: 140, before: [{ date: '2026-10-01', best: 142 }, { date: '2026-11-05', best: 135 }, { date: '2026-12-10', best: 136 }] }],
      reps: 70, prevReps: 62, minutes: 45, usualMinutes: 60, score: 35 });
    expect(lines).toEqual(['Best Squat in 11 weeks.', 'Held your strength on a recovery score of 35.', '8 more reps than your last Push session.']);
  });
  it('a clear drop is said plainly', () => {
    const lines = sessionStory({ ...base, exercises: [{ name: 'Row', now: 90, before: [{ date: '2026-12-10', best: 96 }] }], reps: 50, prevReps: 52 });
    expect(lines).toEqual(['Row was 6% under last time.']);
  });
  it('nothing notable: no lines', () => {
    expect(sessionStory({ ...base, exercises: [{ name: 'Row', now: 96, before: [{ date: '2026-12-10', best: 96 }] }], prevReps: 59 })).toEqual([]);
  });
});

const RR: RecoveryRules = { baselineDays: 30, weights: { hrv: 0.5, restingHr: 0.3, sleep: 0.2 }, sleepTargetH: 8, scoreScale: 15, shortSleepH: 7,
  restScoreBelow: 40, restRestingHrAbove: null, reduceHrvBelow: 72, reduceRestingHrAboveMean: 3, reduceClearRestingHrWithin: 2, restAfterReduceMornings: 3 };
const day = (date: string, hrv: number, rhr: number, sleep = 8, extra: Partial<RecoveryDay> = {}): RecoveryDay =>
  ({ date, sleep_h: sleep, hrv_ms: hrv, resting_hr: rhr, alcohol: false, away: false, illness: null, soreness: null, ...extra });
const normal = (end: string) => [...Array(20).keys()].map((i) => day(addDays(end, -20 + i), i % 2 ? 78 : 82, i % 2 ? 47 : 49, i % 2 ? 7.6 : 8.2));
const ctx = { trips: [], partyDates: [] };

describe('76 how you feel', () => {
  const reduceDays = (feel: number | null) => [...normal('2026-12-12'), day('2026-12-12', 70, 49), day('2026-12-13', 69, 52, 8, { feel })];
  it('good or great lifts a reduce day to normal, as your call', () => {
    expect(verdictFor(reduceDays(null), '2026-12-13', ctx, RR).verdict).toBe('reduce');
    const v = verdictFor(reduceDays(5), '2026-12-13', ctx, RR);
    expect(v.verdict).toBe('train');
    expect(v.feelOverride).toBe('up');
    expect(v.reasons[0]).toMatch(/^You feel great, so train normally: your call\. The numbers said: /);
    expect(askFeel(v, 8, RR)).toBe(true);
  });
  it('okay changes nothing; low makes a normal day lighter', () => {
    expect(verdictFor(reduceDays(3), '2026-12-13', ctx, RR).verdict).toBe('reduce');
    const fine = [...normal('2026-12-14'), day('2026-12-14', 80, 48, 7.9, { feel: 2 })];
    const v = verdictFor(fine, '2026-12-14', ctx, RR);
    expect(v.verdict).toBe('reduce');
    expect(v.feelOverride).toBe('down');
  });
  it('rest rules are not overridden', () => {
    const d = [...normal('2026-12-14'), day('2026-12-14', 80, 48, 7.9, { illness: 'fever_aches_chest', feel: 5 })];
    expect(verdictFor(d, '2026-12-14', ctx, RR).verdict).toBe('rest');
  });
  it('asked only when the numbers look off', () => {
    const ok = verdictFor([...normal('2026-12-14'), day('2026-12-14', 80, 48, 7.9)], '2026-12-14', ctx, RR);
    expect(askFeel(ok, 7.9, RR)).toBe(false);
    expect(askFeel(ok, 6.2, RR)).toBe(true);
  });
  it('feeling against the score: which tracks strength better', () => {
    const rows = [...Array(10).keys()].map((i) => ({ feel: 1 + (i % 5), score: 50 + ((i * 7) % 11), formPct: (i % 5) - 2 }));
    const r = feelVsScore(rows)!;
    expect(r.n).toBe(10);
    expect(r.winner).toBe('feel');
    expect(feelVsScore(rows.slice(0, 7))).toBeNull();
  });
});

describe('71 pump and joints', () => {
  it('feedback from items, null when nothing tapped', () => {
    expect(feedbackOf([{ exerciseId: 'a' }])).toBeNull();
    expect(feedbackOf([{ exerciseId: 'a', pump: 2 }, { exerciseId: 'b', joints: 'achy' }, { exerciseId: 'c' }])).toEqual({ a: { pump: 2 }, b: { joints: 'achy' } });
  });
  it('pump per muscle needs 2 answers', () => {
    const m = pumpByMuscle([
      { date: '2026-12-01', feedback: { bench: { pump: 0 }, fly: { pump: 1 }, row: { pump: 2 } } },
      { date: '2026-12-08', feedback: { bench: { pump: 0 } } },
      { date: '2026-10-01', feedback: { row: { pump: 2 } } },
    ], (id) => ({ bench: 'chest', fly: 'chest', row: 'back' } as Record<string, string>)[id] ?? null, '2026-11-19');
    expect(m.get('chest')).toEqual({ avg: 0.3, n: 3 });
    expect(m.has('back')).toBe(false);
  });
  it('achy 3 of the last 4, the last one achy', () => {
    const s = (date: string, j: 'ok' | 'achy') => ({ date, feedback: { dip: { joints: j } } });
    expect(achyLifts([s('2026-12-01', 'achy'), s('2026-12-03', 'achy'), s('2026-12-05', 'ok'), s('2026-12-08', 'achy')])).toEqual([{ exerciseId: 'dip', achy: 3, of: 4 }]);
    expect(achyLifts([s('2026-12-01', 'achy'), s('2026-12-03', 'achy'), s('2026-12-05', 'achy'), s('2026-12-08', 'ok')])).toEqual([]);
  });
  it('low pump adds a set at 75%+ recovered; a great pump holds it back', () => {
    const row = { muscle: 'chest', setsPerWeek: 10, progressPct: 0, freshBefore: 80 };
    expect(setsByResponse([row])).toEqual([]);
    expect(setsByResponse([{ ...row, pump: 0.3 }])[0]).toMatchObject({ change: 1 });
    expect(setsByResponse([{ ...row, freshBefore: 90, pump: 1.8 }])).toEqual([]);
    expect(setsByResponse([{ ...row, freshBefore: 90 }])[0]).toMatchObject({ change: 1 });
  });
});

describe('79 fibre and salt', () => {
  it('day totals with coverage', () => {
    const x = fibreSaltDay([{ kcal: 600, fibre: 8, salt: 1.2 }, { kcal: 400, fibre: 4, salt: null }, { kcal: 0, fibre: null, salt: null }]);
    expect(x).toEqual({ fibre: 12, salt: 1.2, fibreKnown: 1, saltKnown: 0.6 });
    expect(fibreTarget(2500, 14)).toBe(35);
  });
  it('salt week scales up partly known days, needs 3', () => {
    expect(saltWeek([{ kcal: 2000, salt: 4, saltKnown: 0.8 }, { kcal: 2000, salt: 6, saltKnown: 1 }, { kcal: 2000, salt: 6, saltKnown: 1 }])).toEqual({ avg: 5.7, days: 3 });
    expect(saltWeek([{ kcal: 2000, salt: 4, saltKnown: 0.5 }, { kcal: 2000, salt: 6, saltKnown: 1 }, { kcal: 2000, salt: 6, saltKnown: 1 }])).toBeNull();
  });
  it('close the gap leans to fibre only when short', () => {
    const g = { kcal: 500, protein: 30, proteinFloor: 0, carbs: null, fat: null, fatMax: null, fibre: 10 };
    const t = { kcal: 500, protein: 30, net_carbs: 50, fat: 15 };
    expect(gapLoss({ ...t, fibre: 2 }, g)).toBeGreaterThan(gapLoss({ ...t, fibre: 10 }, g));
    expect(gapLoss({ ...t, fibre: 12 }, g)).toBe(gapLoss({ ...t, fibre: 10 }, g));
    expect(gapLoss(t, { ...g, fibre: null })).toBe(gapLoss(t, g));
  });
});

describe('84 Today cards', () => {
  it('default order, saved order, new cards slot in, hidden left out unless needed', () => {
    expect(todayLayout(undefined, undefined)).toEqual([...TODAY_CARDS]);
    expect(todayLayout(['cardio', 'sleep', 'bogus'], [])).not.toContain('bogus');
    const l = todayLayout(['cardio', 'game', 'sleep'], []);
    expect(l.slice(0, 4)).toEqual(['cardio', 'game', 'weigh', 'sleep']); // weigh is new since this order was saved
    expect(l).toHaveLength(TODAY_CARDS.length);
    expect(l.indexOf('next')).toBe(l.indexOf('sleep') + 1);
    expect(todayLayout(undefined, ['drinks', 'checkin'])).not.toContain('drinks');
    expect(todayLayout(undefined, ['drinks', 'checkin'], ['checkin'])).toContain('checkin');
  });
  it('move up and down', () => {
    expect(moveCard(['game', 'sleep', 'next'], 'next', -1)).toEqual(['game', 'next', 'sleep']);
    expect(moveCard(['game', 'sleep'], 'game', -1)).toEqual(['game', 'sleep']);
  });
});

import { cardioSets } from './cardioload';
import { hoursNeeded, muscleFreshness } from './freshness';
describe('0.52.1 walks and light loads in leg recovery', () => {
  it('an everyday walk loads no muscle, a long one a little', () => {
    expect(cardioSets({ kind: 'easy', minutes: 45, modality: 'walk' })).toEqual([]);
    expect(cardioSets({ kind: 'easy', minutes: 45, note: 'Outdoor Walk' })).toEqual([]);
    expect(cardioSets({ kind: 'easy', minutes: 120, modality: 'walk' })[0][1]).toBeLessThan(1);
    expect(cardioSets({ kind: 'easy', minutes: 45, modality: 'bike' })[0][0]).toBe('quads');
  });
  it('a light load needs less time than a hard leg day', () => {
    expect(hoursNeeded('quads', 4)).toBe(60);
    expect(hoursNeeded('quads', 0.7)).toBeCloseTo(60 * (0.35 + 0.65 * 0.175));
    // One easy set's worth 15 h ago: about 80% recovered, not about 50% as before.
    const q = { muscle: 'quads', secondary_muscles: [] as string[] };
    const now = Date.parse('2026-12-17T08:00:00Z');
    expect(muscleFreshness([{ endedAt: now - 15 * 3600000, easy: true, sets: [{ exercise: q }] }], now).quads).toBeGreaterThanOrEqual(78);
  });
});

describe('morning weigh-in reminder', () => {
  const base = { hour: 7, weighedToday: false, untilHour: 12, skippedToday: false, onTrip: false };
  it('shows in the morning until you weigh in', () => {
    expect(weighReminder(base)).toBe(true);
    expect(weighReminder({ ...base, weighedToday: true })).toBe(false);
  });
  it('goes away at the cut-off hour, on "Not today" and on a trip', () => {
    expect(weighReminder({ ...base, hour: 11 })).toBe(true);
    expect(weighReminder({ ...base, hour: 12 })).toBe(false);
    expect(weighReminder({ ...base, skippedToday: true })).toBe(false);
    expect(weighReminder({ ...base, onTrip: true })).toBe(false);
  });
  it('a new card lands after the level card in a saved order', () => {
    const l = todayLayout(['game', 'sleep', 'next', 'glance', 'outlook', 'drinks', 'checkin', 'due', 'movement', 'cardio'], []);
    expect(l.indexOf('weigh')).toBe(1);
  });
});
