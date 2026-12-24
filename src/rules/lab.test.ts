import { describe, it, expect } from 'vitest';
import { analyse, findLinks, isSearch, lagsFor, moveBy, pairsOf, pairUp, sentence, type LabSeries } from './lab';
import { addDays } from '../lib/dates';
import type { P } from './metrics';

const D0 = '2026-01-05'; // a Monday
let seed = 5;
const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const noise = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const days = (n: number, f: (i: number) => number): P[] => [...Array(n).keys()].map((i) => ({ date: addDays(D0, i), y: f(i) }));
const ser = (key: string, pts: P[], x: Partial<LabSeries> = {}): LabSeries => ({ key, topic: 'Food', label: key, unit: '', fmt: String, pts, when: 'day', more: `more ${key}`, less: `less ${key}`, fams: [key], ...x });

describe('pairing with a delay', () => {
  it('day: the second number a day later, both dates must be allowed', () => {
    const a = days(5, (i) => i), b = days(5, (i) => i * 10);
    expect(pairUp(a, b, { unit: 'day', lag: 1 }).map((r) => [r.a, r.b])).toEqual([[0, 10], [1, 20], [2, 30], [3, 40]]);
    expect(pairUp(a, b, { unit: 'day', lag: 1, keep: (d) => d !== addDays(D0, 2) }).map((r) => r.a)).toEqual([0, 3]);
  });
  it('session: the next session of the chosen kind, however many days later', () => {
    const at = [0, 4, 9].map((i) => addDays(D0, i));
    expect(pairUp(days(10, (i) => i), days(10, (i) => i), { unit: 'session', lag: 1, sessions: at }).map((r) => [r.a, r.b])).toEqual([[0, 4], [4, 9]]);
  });
  it('week: full weeks only', () => {
    const p = days(21, (i) => i);
    expect(pairUp(p, p, { unit: 'week', lag: 0, today: addDays(D0, 16) }).map((r) => r.a)).toEqual([3, 10]);
    expect(pairUp(p, p, { unit: 'week', lag: 1, today: addDays(D0, 21) }).map((r) => [r.a, r.b])).toEqual([[3, 10], [10, 17]]);
  });
  it('a day is first seen the next morning', () => {
    expect(lagsFor('day', 'morning', 'day')[0]).toEqual({ lag: 1, label: 'Next morning' });
    expect(lagsFor('morning', 'day', 'day')[0]).toEqual({ lag: 0, label: 'That day' });
  });
});

describe('analysing a pair', () => {
  it('two numbers that only climb together are no link once trends are out', () => {
    const rows = pairUp(days(120, (i) => i / 10 + noise()), days(120, (i) => i / 10 + noise()), { unit: 'day', lag: 0 });
    expect(analyse(rows, { unit: 'day', detrend: false }).says).toBe('up');
    expect(Math.abs(analyse(rows, { unit: 'day', detrend: true }).link!.r)).toBeLessThan(0.3);
  });
  it('finds a real link and shows it in the thirds', () => {
    const a = days(90, () => noise()), b = a.map((p) => ({ date: p.date, y: -2 * p.y + noise() }));
    const x = analyse(pairUp(a, b, { unit: 'day', lag: 0 }), { unit: 'day', detrend: true });
    expect(x.says).toBe('down');
    expect(x.groups.map((g) => g.label)).toEqual(['least', 'middle', 'most']);
    expect(x.groups[0].d).toBeGreaterThan(x.groups[2].d);
  });
  it('one wild day does not make a link', () => {
    const rows = pairUp(days(60, (i) => (i === 30 ? 100 : noise())), days(60, (i) => (i === 30 ? 100 : noise())), { unit: 'day', lag: 0 });
    expect(Math.abs(analyse(rows, { unit: 'day', detrend: true }).link!.r)).toBeLessThan(0.35);
  });
  it('says when there is too little, or nothing changes', () => {
    expect(analyse(pairUp(days(6, (i) => i), days(6, (i) => i), { unit: 'day', lag: 0 }), { unit: 'day', detrend: true }).says).toBe('few');
    expect(analyse(pairUp(days(60, () => 1), days(60, () => noise()), { unit: 'day', lag: 0 }), { unit: 'day', detrend: true }).says).toBe('few');
    expect(analyse([], { unit: 'week', detrend: true })).toMatchObject({ says: 'few', groups: [] });
  });
});

describe('the search', () => {
  it('splits time into two-week blocks', () => {
    const on = days(56, () => 0).map((p) => isSearch(addDays(p.date, 7))); // 12 January starts a block
    expect(on.filter(Boolean)).toHaveLength(28);
    expect(new Set(on.slice(0, 14)).size).toBe(1);
    expect(on[14]).toBe(!on[0]);
  });
  it('never pairs numbers of one family, and asks same-day pairs once', () => {
    const p = days(3, () => 0), xs = [ser('kcal', p, { fams: ['food'] }), ser('carbs', p, { fams: ['food'] }), ser('steps', p)];
    expect(pairsOf(xs).map((q) => `${q.a.key}>${q.b.key}+${q.lag}`)).toEqual(['kcal>steps+0', 'kcal>steps+1', 'carbs>steps+0', 'carbs>steps+1', 'steps>kcal+1', 'steps>carbs+1']);
    expect(pairsOf([ser('drink', p, { yesNo: true }), xs[0]]).every((q) => q.a.key === 'drink')).toBe(true);
  });
  it('a strong link holds up, noise does not, and this week is left out', () => {
    const n = 160, a = days(n, () => noise());
    const b = a.map((p) => ({ date: addDays(p.date, 1), y: p.y + noise() * 0.8 }));
    const others = ['p', 'q', 'r', 's', 't'].map((k) => ser(k, days(n, () => noise())));
    const res = findLinks([ser('a', a), ser('b', b), ...others], addDays(D0, n));
    const held = res.found.filter((x) => x.state === 'held');
    expect(held.map((x) => [x.a, x.b, x.lag])).toEqual([['a', 'b', 1]]);
    expect(held[0].all.r).toBeGreaterThan(0.6);
    expect(res.to < addDays(D0, n)).toBe(true);
  });
  it('a link that only exists in the search weeks is not called proven', () => {
    const a = days(168, () => noise()), b = a.map((p) => ({ date: p.date, y: isSearch(p.date) ? p.y : noise() }));
    const res = findLinks([ser('a', a), ser('b', b)], addDays(D0, 168));
    expect(res.found.filter((x) => x.state === 'held')).toHaveLength(0);
    expect(res.failed).toBeGreaterThan(0);
  });
  it('random numbers rarely give a proven link', () => {
    let wrong = 0;
    for (let k = 0; k < 20; k++) if (findLinks([...'abcdefgh'].map((x) => ser(x, days(120, () => noise()))), addDays(D0, 120)).found.some((x) => x.state === 'held')) wrong++;
    expect(wrong).toBeLessThanOrEqual(2);
  });
});

it('sentences and moving cards', () => {
  const p = days(1, () => 0), a = ser('sleep', p, { more: 'longer sleep' }), b = ser('hrv', p, { more: 'higher HRV', less: 'lower HRV' });
  expect(sentence(a, b, -0.4, 'Next morning')).toBe('Longer sleep, lower HRV next morning');
  expect(moveBy([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
  expect(moveBy([1, 2, 3], 2, 1)).toEqual([1, 2, 3]);
});
