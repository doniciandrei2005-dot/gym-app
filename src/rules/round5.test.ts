import { describe, it, expect } from 'vitest';
import { trimToTime, rampBack, scaleSets, missedDays, tripDates, restAdvisedDates } from './plan5';
import { whyStalled, stallSplit, trendPerWeek, whenHit } from './stall5';
import { trimp, hrMaxOf, strainFactor } from './strain';
import { parseSpoken } from './voice';
import { usualMeals, cycledTarget, proteinSpread, shoppingList } from './food5';
import { sleepConsistency, outlook } from './habits5';
import { linFit, trendText } from './trendline';
import type { Entry, Target } from './nutrition';

const it3 = (key: string, n: number, isAbs = false) => ({ key, plan: Array(n).fill({}), isAbs });

describe('short on time (57)', () => {
  it('cuts accessory sets first, then drops the last accessory, mains stay whole', () => {
    const items = [it3('bench', 3), it3('ohp', 3), it3('fly', 3), it3('tri', 3)];
    const r = trimToTime(items, 20, 2); // 10 sets
    expect(r.sets).toBeLessThanOrEqual(10);
    expect(r.items.find((x) => x.key === 'bench')!.plan.length).toBe(3);
    expect(r.items.find((x) => x.key === 'ohp')!.plan.length).toBe(3);
    const r2 = trimToTime(items, 12, 2); // 6 sets
    expect(r2.items.map((x) => x.key)).toEqual(['bench', 'ohp']);
    expect(r2.cut).toContain('drop:tri');
  });
  it('focus (18 Dec): the session\'s weakest muscles keep their sets, the most-ahead accessory goes first', () => {
    // Bench, OHP mains; fly (chest, ahead), rear delt (lagging), tri (median).
    const items = [it3('bench', 3), it3('ohp', 3), it3('fly', 3), it3('rear', 3), it3('tri', 3)];
    const rank: Record<string, number> = { fly: 0.6, rear: -0.5, tri: 0 };
    const focus = { rank: (x: { key: string }) => rank[x.key] ?? 0, keep: (x: { key: string }) => x.key === 'rear' };
    const r = trimToTime(items, 24, 2, 2, focus); // 12 sets: 3 off
    const sets = Object.fromEntries(r.items.map((x) => [x.key, x.plan.length]));
    expect(sets).toEqual({ bench: 3, ohp: 3, fly: 1, rear: 3, tri: 2 });
    expect(r.kept).toEqual(['rear']);
    // Tighter: the most-ahead accessory drops out first, the lagging one stays whole.
    const r2 = trimToTime(items, 18, 2, 2, focus); // 9 sets
    expect(r2.items.map((x) => x.key)).toEqual(['bench', 'ohp', 'rear']);
    expect(r2.cut).toContain('drop:fly');
    // Tighter still: the lagging accessory loses sets before the mains do.
    const r3 = trimToTime(items, 14, 2, 2, focus); // 7 sets
    expect(r3.items.map((x) => [x.key, x.plan.length])).toEqual([['bench', 3], ['ohp', 3], ['rear', 1]]);
    // A session of mostly lagging accessories still fits: they go too, the least behind first.
    const many = [it3('row', 3), it3('pull', 3), it3('a', 3), it3('b', 3)];
    const r4 = trimToTime(many, 12, 2, 2, { rank: (x) => (x.key === 'a' ? -0.3 : x.key === 'b' ? -0.6 : 0), keep: (x) => x.key !== 'row' });
    expect(r4.items.map((x) => [x.key, x.plan.length])).toEqual([['row', 3], ['pull', 3]]);
    expect(r4.cut.filter((c) => c.startsWith('drop'))).toEqual(['drop:a', 'drop:b']);
  });
  it('without focus nothing changes', () => {
    const items = [it3('bench', 3), it3('ohp', 3), it3('fly', 3), it3('tri', 3)];
    expect(trimToTime(items, 20, 2).cut).toEqual(trimToTime(items, 20, 2, 2, { rank: () => 0, keep: () => false }).cut);
  });
  it('leaves a session that fits alone', () => {
    expect(trimToTime([it3('a', 3)], 60, 3).cut).toEqual([]);
  });
});

describe('back after illness or a break (61)', () => {
  it('70% then 85% after 2+ sick mornings', () => {
    expect(rampBack(['2026-12-01'], ['2026-12-08', '2026-12-09'], '2026-12-11', 7)!.frac).toBe(0.7);
    expect(rampBack(['2026-12-01', '2026-12-10'], ['2026-12-08', '2026-12-09'], '2026-12-11', 7)!.frac).toBe(0.85);
    expect(rampBack(['2026-12-10', '2026-12-11'], ['2026-12-08', '2026-12-09'], '2026-12-12', 7)).toBeNull();
  });
  it('85% on the second session after a break; nothing when still ill', () => {
    expect(rampBack(['2026-11-20', '2026-12-05'], [], '2026-12-07', 7)!.frac).toBe(0.85);
    expect(rampBack(['2026-12-01'], ['2026-12-10', '2026-12-11'], '2026-12-11', 7)).toBeNull();
  });
  it('scaleSets keeps at least 2 of 3+', () => {
    expect(scaleSets([{ plan: [1, 2, 3] }, { plan: [1] }], 0.5).map((x) => x.plan.length)).toEqual([2, 1]);
  });
});

describe('missed a session (62)', () => {
  it('counts days off past the planned rest, minus excused ones', () => {
    // 3 in a row ending on the 10th: the 11th is the planned rest, 12th and 13th missed.
    expect(missedDays(['2026-12-08', '2026-12-09', '2026-12-10'], '2026-12-14', [], 3)).toBe(2);
    expect(missedDays(['2026-12-08', '2026-12-09', '2026-12-10'], '2026-12-14', ['2026-12-12'], 3)).toBe(1);
    expect(missedDays(['2026-12-12'], '2026-12-13', [], 3)).toBe(0);
  });
  it('a day recovery said rest is not missed (17 Dec)', () => {
    const rest = restAdvisedDates('2026-12-13', '2026-12-16', (d) => d === '2026-12-15');
    expect(rest).toEqual(['2026-12-15']);
    // Trained 14th, told to rest on the 15th, back on the 16th: nothing missed.
    expect(missedDays(['2026-12-14'], '2026-12-16', rest, 3)).toBe(0);
    expect(missedDays(['2026-12-14'], '2026-12-16', [], 3)).toBe(1);
    // Two rest verdicts in a row after 3 in a row: still nothing missed.
    expect(missedDays(['2026-12-10', '2026-12-11', '2026-12-12'], '2026-12-15', ['2026-12-14'], 3)).toBe(0);
  });
  it('tripDates lists the days in range', () => {
    expect(tripDates([{ start_date: '2026-12-09', end_date: '2026-12-11' }], '2026-12-10', '2026-12-20')).toEqual(['2026-12-10', '2026-12-11']);
  });
});

describe('why a lift stalled (58) and when you hit a number (59)', () => {
  it('names the biggest difference', () => {
    const sleep: Record<string, number> = { a: 8, b: 7.9, c: 6.4, d: 6.5 };
    const f = whyStalled(['c', 'd'], ['a', 'b'], [
      { key: 'sleep', label: 'Sleep', unit: 'h', scale: 0.4, at: (x) => sleep[x] },
      { key: 'kcal', label: 'Kcal', unit: 'kcal', scale: 150, at: () => 2500 },
    ]);
    expect(f.map((x) => x.key)).toEqual(['sleep']);
    expect(f[0].diff).toBeCloseTo(-1.5, 1);
  });
  it('splits stall and progress sessions', () => {
    const pts = [100, 102, 101, 104, 106, 105, 106, 105].map((e1rm, i) => ({ date: `2026-11-${10 + i}`, e1rm }));
    const r = stallSplit(pts, 3);
    expect(r.stall).toHaveLength(3);
    expect(r.progress).toEqual(['2026-11-11', '2026-11-13', '2026-11-14']);
  });
  it('trend and dates for the next round numbers', () => {
    const pts = [0, 7, 14, 21, 28].map((d, i) => ({ date: new Date(Date.parse('2026-11-01') + d * 864e5).toISOString().slice(0, 10), value: 100 + i }));
    expect(trendPerWeek(pts)).toBeCloseTo(1, 5);
    const h = whenHit(104, 1, '2026-12-01')!;
    expect(h[0]).toEqual({ target: 105, date: '2026-12-08' });
    expect(whenHit(104, 0, '2026-12-01')).toBeNull();
  });
});

describe('strain (60)', () => {
  it('zone minutes', () => {
    const t0 = 0, hr = [...Array(10).keys()].map((i) => ({ t: t0 + i * 60000, v: 171 })); // 90% of 190
    expect(trimp(hr, 0, 10 * 60000, 190)).toBe(50);
    expect(trimp(hr.slice(0, 3), 0, 1e6, 190)).toBeNull();
  });
  it('max heart rate and factor', () => {
    expect(hrMaxOf([], 30)).toBe(192);
    expect(hrMaxOf(Array(30).fill({ v: 175 }), 30)).toBe(192);
    expect(hrMaxOf(Array(30).fill({ v: 199 }), 30)).toBe(199);
    expect(strainFactor(60, 20, 2)).toBe(1.15);
    expect(strainFactor(40, 20, 2)).toBe(1);
    expect(strainFactor(null, 20, 2)).toBe(1);
  });
});

describe('voice (63)', () => {
  it('parses what was said', () => {
    expect(parseSpoken('100 for 8')).toEqual({ weight: 100, reps: 8 });
    expect(parseSpoken('eight reps')).toEqual({ weight: null, reps: 8 });
    expect(parseSpoken('62.5 kilos')).toEqual({ weight: 62.5, reps: null });
    expect(parseSpoken('same')!.same).toBe(true);
    expect(parseSpoken('undo')!.undo).toBe(true);
    expect(parseSpoken('hello')).toBeNull();
  });
});

const E = (date: string, meal: string, food: string, grams: number, protein = 10): Entry => ({
  id: `${date}${meal}${food}`, date, meal, eaten_at: null, food_id: food, name: food, grams, serving_name: null, serving_qty: null,
  kcal: grams, protein, carbs: 0, fat: 0,
} as unknown as Entry);

describe('food (64-67)', () => {
  it('finds meals you repeat', () => {
    const es = ['01', '02', '03', '04'].flatMap((d) => [E(`2026-12-${d}`, 'breakfast', 'oats', 80), E(`2026-12-${d}`, 'breakfast', 'milk', 250), E(`2026-12-${d}`, 'breakfast', 'whey', 30)]);
    const u = usualMeals(es);
    expect(u[0].meal).toBe('breakfast');
    expect(u[0].foods.map((f) => f.foodId).sort()).toEqual(['milk', 'oats', 'whey']);
    expect(u[0].times).toBe(4);
  });
  it('cycles calories through carbs, same week', () => {
    const t = { kcal: 2500, kcal_low: 2400, kcal_high: 2600, protein: 170, protein_floor: 160, net_carbs: 300 } as unknown as Target;
    const up = cycledTarget(t, true, 200, 4), down = cycledTarget(t, false, 200, 4);
    expect(up.kcal).toBe(2700); expect(up.net_carbs).toBe(350); expect(up.protein).toBe(170);
    expect(down.kcal).toBe(2230);
    expect(4 * 200 + 3 * (down.kcal - 2500)).toBeLessThanOrEqual(30);
  });
  it('protein spread counts meals at 0.4 g/kg', () => {
    const p = proteinSpread([E('d', 'breakfast', 'a', 1, 40), E('d', 'lunch', 'b', 1, 20)], 85, [{ key: 'breakfast', label: 'Breakfast' }, { key: 'lunch', label: 'Lunch' }]);
    expect(p).toMatchObject({ dose: 34, hit: 1 });
  });
  it('shopping list scales to a week', () => {
    const es = ['01', '02', '03', '04'].map((d) => E(`2026-12-${d}`, 'lunch', 'rice', 100));
    es.push(E('2026-12-02', 'dinner', 'once', 300));
    const l = shoppingList(es, '2026-12-10');
    expect(l).toEqual([{ name: 'rice', grams: 700, days: 4 }]);
  });
});

describe('sleep consistency (68) and outlook (70)', () => {
  it('spread of bedtimes', () => {
    const nights = [...Array(10).keys()].map((i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, bed: 300 + (i % 2 ? 30 : -30), wake: 780, score: 60 }));
    const c = sleepConsistency(nights, '2026-12-10')!;
    expect(c.bedSd).toBe(30); expect(c.wakeSd).toBe(0); expect(c.nights).toBe(10);
  });
  it('rotation with rest after 3 in a row and marked rest', () => {
    const o = outlook({ today: '2026-12-14', rotation: ['push', 'pull', 'legs'], next: 'pull', inARow: 1, maxInARow: 3, trainedToday: false,
      plannedRest: ['2026-12-17'], tripDays: [], partyDays: ['2026-12-19'], checkinDue: null });
    expect(o.map((d) => d.day ?? d.kind)).toEqual(['pull', 'legs', 'rest', 'rest', 'push', 'pull', 'legs']);
    expect(o[5].notes).toContain('party');
  });
});

describe('trend lines', () => {
  it('fits a line and words it', () => {
    const pts = [0, 7, 14, 21].map((d, i) => ({ date: new Date(Date.parse('2026-11-01') + d * 864e5).toISOString().slice(0, 10), y: 80 - i * 0.5 }));
    const f = linFit(pts)!;
    expect(f.perWeek).toBeCloseTo(-0.5, 5);
    expect(trendText(f, 'kg', (v) => v.toFixed(1), 0.2)).toBe('−0.5 kg/week');
    expect(trendText(f, 'kg', (v) => v.toFixed(1), 5)).toBe('flat');
    expect(linFit(pts.slice(0, 3))).toBeNull();
  });
});
