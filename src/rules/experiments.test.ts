import { describe, expect, it } from 'vitest';
import { armOn, compare, defaultStart, dinnerTimes, drawOrder, enough, judgeTest, lastEvening, nightsOf, stateOf, timesProblem, verdictText, verdictTitle, type Night, type TestRow } from './experiments';
import { addDays } from '../lib/dates';
import type { RecoveryDay } from './recovery';

function rng(seed: number) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const row = (o: Partial<TestRow> = {}): TestRow => ({ id: 'x', kind: 'dinner', start_date: '2027-01-02', last_date: addDays('2027-01-02', 59), config: { a: '19:45', b: '21:45', bed: '22:45' },
  draw: 'abba'.repeat(15), nights: 20, marks: {}, remind_at: null, ended_on: null, end_reason: null, result: null, seen: false, ...o });
const day = (date: string, o: Partial<RecoveryDay> = {}): RecoveryDay => ({ date, sleep_h: 8, hrv_ms: 80, resting_hr: 42, alcohol: null, away: null, illness: null, soreness: null, rhr_samples: 150, ...o });
const days = (n: number, f: (i: number) => Partial<RecoveryDay> = () => ({})) => Array.from({ length: n }, (_, i) => day(addDays('2027-01-03', i), f(i)));
const none = { trips: [], partyDates: [] };
const nights = (n: number, r: () => number, effect: number, drift = 0): Night[] => [...drawOrder(n, r)].map((arm, i) => ({ date: addDays('2027-01-02', i), arm: arm as 'a' | 'b', block: Math.floor(i / 4),
  hr: 42 + normal(r) * 2.3 + (arm === 'b' ? effect : 0) + drift * i, sleep_h: 8.5, hrv: 80, skip: null, followed: true }));

describe('the draw', () => {
  it('gives two of each version in every four evenings, in changing order', () => {
    const d = drawOrder(60, rng(5));
    expect(d).toHaveLength(60);
    for (let i = 0; i < 60; i += 4) expect([...d.slice(i, i + 4)].sort().join('')).toBe('aabb');
    expect(new Set(d.match(/.{4}/g))).not.toHaveLength(1);
  });
  it('says the version of an evening, and nothing outside the test', () => {
    expect(armOn(row(), '2027-01-01')).toBeNull();
    expect(armOn(row(), '2027-01-02')).toBe('a');
    expect(armOn(row(), '2027-01-03')).toBe('b');
    expect(armOn(row(), addDays('2027-01-02', 60))).toBeNull();
  });
});

describe('setting it up', () => {
  it('takes the dinner times from when you usually fall asleep, also around midnight', () => {
    expect(dinnerTimes([22 * 60 + 40, 22 * 60 + 45, 23 * 60 + 30])).toEqual({ a: '19:45', b: '21:45', bed: '22:45' });
    expect(dinnerTimes([23 * 60 + 50, 10, 30])).toEqual({ a: '21:15', b: '23:15', bed: '00:15' });
  });
  it('refuses two times that are too close', () => {
    expect(timesProblem({ a: '19:45', b: '21:45' })).toBeNull();
    expect(timesProblem({ a: '22:30', b: '00:15' })).toBeNull();
    expect(timesProblem({ a: '20:00', b: '21:00' })).toMatch(/hour and a half/);
    expect(timesProblem({ a: '21:00', b: '19:00' })).toMatch(/hour and a half/);
    expect(timesProblem({ a: '', b: '19:00' })).toMatch(/both/);
  });
  it('starts tomorrow, but not in the holidays', () => {
    expect(defaultStart('2026-12-24')).toBe('2027-01-02');
    expect(defaultStart('2026-12-31')).toBe('2027-01-02');
    expect(defaultStart('2027-01-01')).toBe('2027-01-02');
    expect(defaultStart('2027-01-10')).toBe('2027-01-11');
  });
});

describe('which nights count', () => {
  it('reads the morning after, and leaves out drinks, illness, trips and nights without the Watch', () => {
    const xs = days(8, (i) => [{ resting_hr: 45 }, { alcohol: true }, { illness: 'cold_above_neck' }, { illness: 'none' }, { sleep_h: null, resting_hr: 60 }, { rhr_samples: null, resting_hr: 57 }, {}, {}][i]);
    const ns = nightsOf(row({ marks: { '2027-01-02': true } }), xs, { trips: [{ start_date: '2027-01-09', end_date: '2027-01-10' }], partyDates: ['2027-01-08'] }, '2027-01-10');
    expect(ns.map((n) => n.skip)).toEqual([null, 'drinks', 'ill', null, 'no sleep data', 'no sleep data', 'drinks', 'away']);
    expect(ns[0]).toMatchObject({ date: '2027-01-02', arm: 'a', hr: 45, followed: true });
  });
  it('replaces them at the end, and ends on the count alone', () => {
    const x = row();
    expect(enough(x, nightsOf(x, days(19), none, '2027-02-20'))).toBe(false);
    expect(enough(x, nightsOf(x, days(20), none, '2027-02-20'))).toBe(true);
    expect(enough(x, nightsOf(x, days(20, (i) => (i === 3 ? { alcohol: true } : {})), none, '2027-02-20'))).toBe(false);
    expect(enough(x, nightsOf(x, days(21, (i) => (i === 3 ? { alcohol: true } : {})), none, '2027-02-20'))).toBe(true);
  });
});

describe('where it stands', () => {
  it('waits, asks about last night, and has no version once there are enough nights', () => {
    const x = row();
    expect(stateOf(x, [], none, '2027-01-01')).toEqual({ state: 'waiting' });
    expect(stateOf(x, [], none, '2027-01-02')).toMatchObject({ state: 'running', counted: 0, tonight: 'a', ask: null });
    expect(stateOf(x, days(1), none, '2027-01-03')).toMatchObject({ state: 'running', counted: 1, tonight: 'b', ask: '2027-01-02' });
    expect(stateOf(row({ marks: { '2027-01-02': false } }), days(1), none, '2027-01-03')).toMatchObject({ ask: null });
    // The 20th morning is in, but may still change with a late sync: no more versions, the verdict comes tomorrow.
    expect(stateOf(x, days(20), none, '2027-01-22')).toMatchObject({ state: 'running', counted: 20, tonight: null });
    expect(stateOf(x, days(20), none, '2027-01-23')).toMatchObject({ state: 'finished', result: { n: 20 } });
    // Opened days later: the same 20 nights.
    expect(stateOf(x, days(30), none, '2027-02-01')).toMatchObject({ state: 'finished', result: { n: 20 } });
    expect(lastEvening(x, stateOf(x, days(20), none, '2027-01-22'), '2027-01-22')).toBe('2027-01-21');
    expect(lastEvening(x, stateOf(x, days(5), none, '2027-01-07'), '2027-01-07')).toBe('2027-03-02');
  });
  it('gives up after 60 evenings with what there is', () => {
    expect(stateOf(row(), days(5), none, '2027-03-03')).toMatchObject({ state: 'running' });
    expect(stateOf(row(), days(5), none, '2027-03-04')).toMatchObject({ state: 'finished', result: { outcome: 'not_followed' } });
    expect(stateOf(row({ ended_on: '2027-01-05' }), [], none, '2027-01-06')).toEqual({ state: 'ended' });
  });
});

describe('the verdict', () => {
  const rate = (effect: number, drift: number, hit: (o: string) => boolean, runs = 200) => {
    let k = 0;
    for (let i = 0; i < runs; i++) if (hit(judgeTest(nights(20, rng(1000 + i * 77), effect, drift)).outcome)) k++;
    return k / runs;
  };
  it('rarely cries wolf, also with a slow drift in heart rate', () => {
    expect(rate(0, 0, (o) => o === 'higher' || o === 'lower')).toBeLessThan(0.09);
    expect(rate(0, 0.3, (o) => o === 'higher' || o === 'lower')).toBeLessThan(0.09);
  }, 60_000);
  it('usually finds 3 bpm and hardly ever gets the direction wrong', () => {
    const p = rate(3, 0, (o) => o === 'higher');
    expect(p).toBeGreaterThan(0.65);
    expect(rate(3, 0, (o) => o === 'lower')).toBe(0);
  }, 60_000);
  it('has a range that holds the truth about 9 times in 10', () => {
    let k = 0;
    for (let i = 0; i < 200; i++) { const d = compare(nights(20, rng(50 + i * 31), 1.5).map((n) => ({ y: n.hr!, arm: n.arm, block: n.block })))!; if (d.lo <= 1.5 && d.hi >= 1.5) k++; }
    expect(k / 200).toBeGreaterThan(0.84);
    expect(k / 200).toBeLessThan(0.96);
  }, 60_000);
  it('tells no difference apart from not knowing', () => {
    const flat = nights(20, rng(3), 0).map((n, i) => ({ ...n, hr: 42 + (i % 2 ? 0.2 : -0.2) }));
    expect(judgeTest(flat).outcome).toBe('same');
    const few = nights(8, rng(3), 0);
    expect(judgeTest(few)).toMatchObject({ outcome: 'unclear', hr: null });
    expect(verdictText(judgeTest(few))).toMatch(/Too few/);
  });
  it('keeps evenings that went wrong in, and says so when there are too many', () => {
    const ns = nights(20, rng(9), 6);
    expect(judgeTest(ns.map((n, i) => ({ ...n, followed: i > 2 })))).toMatchObject({ outcome: 'higher', n: 20, followed: 17 });
    const r = judgeTest(ns.map((n, i) => ({ ...n, followed: i > 9 })));
    expect(r.outcome).toBe('not_followed');
    expect(verdictTitle(r)).toBe('Too few evenings went to plan');
  });
  it('gives the same answer every time and never leaves the groups', () => {
    const ns = nights(20, rng(9), 3);
    expect(judgeTest(ns)).toEqual(judgeTest(ns));
    // Group averages far apart don't count as an effect.
    const steps = nights(20, rng(9), 0).map((n) => ({ ...n, hr: 40 + n.block * 5 }));
    expect(judgeTest(steps).hr!.diff).toBeCloseTo(0);
  });
});
