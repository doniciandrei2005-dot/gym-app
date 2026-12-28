import { describe, expect, it } from 'vitest';
import { cardioFresh, cardioLeft, cardioSets, hoursTo90, learnCardio, loadPoints, MACHINE, PLAIN, tiredLeft, type AfterCardio, type LoadRow } from './cardioload';
import { muscleFreshness, personalScale } from './freshness';

const x = { max: 200, rest: 50, sex: 'male' as const };
const get = (c: LoadRow, m: string, ctx = x) => new Map(cardioSets(c, ctx)).get(m) ?? 0;
const end = '2026-01-05T18:00:00Z', H = 3600000;
const row = (o: Partial<LoadRow>): LoadRow => ({ date: '2026-01-05', kind: '4x4', minutes: 40, modality: 'bike', ended_at: end, ...o });

describe('what cardio costs', () => {
  it('shares add up to 1', () => { for (const m of Object.values(MACHINE)) expect(m.muscles.reduce((n, [, s]) => n + s, 0)).toBeCloseTo(1); });
  it('longer and harder cost more', () => {
    const e = (minutes: number, hr_avg: number) => loadPoints(row({ kind: 'easy', minutes, hr_avg }), x);
    expect(e(60, 130)).toBeCloseTo(2 * e(30, 130));
    expect(e(30, 170)).toBeGreaterThan(2 * e(30, 120));
    expect(loadPoints(row({ intervals: [178, 182, 185, 187].map((peak_hr) => ({ peak_hr })) }), x)).toBeGreaterThan(loadPoints(row({ intervals: [150, 152, 155, 155].map((peak_hr) => ({ peak_hr })) }), x));
    expect(loadPoints(row({ kind: 'check', minutes: 6 }), x)).toBe(0);
  });
  it('a stopped 4x4 costs less, and odd input never breaks it', () => {
    expect(loadPoints(row({ intervals: [{ peak_hr: 180 }, { peak_hr: 182 }] }), x)).toBeLessThan(loadPoints(row({ intervals: [180, 182, 182, 182].map((peak_hr) => ({ peak_hr })) }), x));
    for (const minutes of [null, 0, 3, 16]) for (const hr_avg of [null, 40, 128, 240]) for (const kind of ['4x4', 'one', 'ten', 'eight', 'short', 'sprint', 'easy', 'other']) {
      const p = loadPoints(row({ kind, minutes, hr_avg }), x); expect(Number.isFinite(p) && p >= 0).toBe(true);
    }
  });
  it('each machine its muscles', () => {
    expect(get(row({}), 'quads')).toBeGreaterThan(2 * get(row({ modality: 'run' }), 'quads'));
    expect(get(row({ modality: 'run' }), 'calves')).toBeGreaterThan(get(row({}), 'calves'));
    expect(get(row({ modality: 'ski' }), 'quads')).toBe(0);
    const walk = (incline: number) => row({ kind: 'easy', minutes: 40, modality: 'walk', hr_avg: 130, details: { incline } });
    expect(get(walk(12), 'glutes')).toBeGreaterThan(2 * get(walk(0), 'glutes'));
    expect(cardioSets(row({ kind: 'easy', minutes: 40, modality: 'walk', hr_avg: 95 }), x)).toEqual([]);
  });
  it('legs are less for 4 to 8 hours and back after a day on the bike, a run takes longer', () => {
    const at = (c: LoadRow, h: number, m = 'quads') => muscleFreshness([cardioFresh(c, x)!], Date.parse(end) + h * H)[m];
    expect(at(row({}), 6)).toBeLessThan(65);
    expect(at(row({}), 24)).toBeGreaterThanOrEqual(88);
    expect(at(row({ modality: 'run' }), 24, 'hamstrings')).toBeLessThan(at(row({}), 24, 'hamstrings'));
    // A light load never empties the muscle.
    expect(at(row({ kind: 'easy', minutes: 30, hr_avg: 115 }), 0.01)).toBeGreaterThan(25);
  });
  it('time to 90% agrees with the curve', () => {
    for (const n of [0.4, 1, 3, 6]) expect(tiredLeft('quads', n, hoursTo90('quads', n, 0.6), 0.6)).toBeCloseTo(0.1);
    expect(hoursTo90('quads', 0.05, 1)).toBe(0);
  });
  it('the learned factor scales the sets', () => expect(get(row({}), 'quads', { ...x, factors: { quads: 1.5 } } as typeof x)).toBeCloseTo(1.5 * get(row({}), 'quads'), 1));
  it('what is left stacks', () => {
    const a = cardioFresh(row({}), x)!, t = Date.parse(end) + 10 * H;
    expect(cardioLeft([a, a], 'quads', t)).toBeGreaterThan(cardioLeft([a], 'quads', t));
    expect(cardioLeft([a], 'quads', t - 20 * H)).toBe(0);
    expect(cardioLeft([a], 'chest', t)).toBe(0);
  });
});

describe('learning from your lifts', () => {
  const rows = (n: number, loss: number, left = 0.4): AfterCardio[] => [
    ...Array.from({ length: 12 }, (_, i) => ({ date: '2026-01-01', muscle: 'quads', left: 0, strength: 1 + (i % 2 ? 2 : -2) })),
    ...Array.from({ length: n }, (_, i) => ({ date: '2026-02-01', muscle: 'quads', left, strength: 1 - loss * left + (i % 2 ? 1 : -1) }))];
  it('starts at the studies and moves to you', () => {
    const f = (n: number, loss: number) => learnCardio(rows(n, loss))[0];
    expect(f(2, 12).factor).toBeCloseTo(1, 1);
    expect(f(2, 24).factor).toBeGreaterThan(1.1);
    expect(f(20, 24).factor).toBeGreaterThan(f(2, 24).factor);
    expect(f(20, 24).factor).toBeLessThanOrEqual(2);
    expect(f(20, 0).factor).toBeLessThan(0.7);
    expect(f(20, -30).factor).toBe(0.5);
    expect(f(20, 0).own).toBeGreaterThan(f(2, 0).own);
  });
  it('needs sessions of both sorts', () => {
    expect(learnCardio(rows(0, 0))).toEqual([]);
    expect(learnCardio(rows(5, 24).slice(10))[0]).toMatchObject({ factor: 1, diff: null, own: 0 });
  });
  it('lifts with cardio in the muscle do not change your recovery speed', () => {
    const o = (cardio: boolean) => Array.from({ length: 10 }, (_, i) => ({ exerciseId: 'a', muscle: 'quads', at: i * 72 * H, e1rm: i % 2 ? 80 : 100, counted: true, load: 4, cardio }));
    expect(personalScale(o(false)).quads).toBeDefined();
    expect(personalScale(o(true))).toEqual({});
  });
  it('PLAIN works without your numbers', () => expect(cardioSets(row({}), PLAIN).length).toBeGreaterThan(2));
});
