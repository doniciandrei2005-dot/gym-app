import { describe, it, expect } from 'vitest';
import { flagWeighIns, cleanAverage, trend, type WeighInRow, type BodyRules } from './weight';
import { verdictFor, score, baseline, sessionAdjust, STOP_SHORT_PREFIX, GATE_SHORT_REASON, isStopShort, type RecoveryDay, type RecoveryRules, type DayVerdict } from './recovery';
import { DEFAULTS } from '../config/defaults';
import { addDays } from '../lib/dates';

const BR: BodyRules = { noiseMedianDeltaKg: 0.5, noiseMedianWindowDays: 7, noiseMedianMode: 'trailing', postTripNoisyWeighIns: 2, avgWindowDays: 7, minCleanForConfidence: 4, startDate: '2026-10-28' };
const w = (date: string, kg: number, extra: Partial<WeighInRow> = {}): WeighInRow =>
  ({ id: date + kg, date, measured_at: date + 'T07:00:00Z', weight_kg: kg, not_fasted: false, source: 'health', ...extra });

describe('weigh-ins', () => {
  it('flags post-trip, not fasted, off median and before start', () => {
    const rows = [w('2026-10-27', 87), w('2026-12-01', 84.0), w('2026-12-02', 84.2), w('2026-12-03', 84.1),
      w('2026-12-07', 85.5), w('2026-12-08', 85.0), w('2026-12-09', 84.2), w('2026-12-10', 84.1, { not_fasted: true }), w('2026-12-11', 83.4)];
    const f = flagWeighIns(rows, [{ start_date: '2026-12-04', end_date: '2026-12-06' }], BR);
    const by = (d: string) => f.find((x) => x.date === d)!.flags;
    expect(by('2026-10-27')).toContain('before_start');
    expect(by('2026-12-07')).toContain('post_trip');
    expect(by('2026-12-08')).toContain('post_trip');
    expect(by('2026-12-09')).toEqual([]);
    expect(by('2026-12-10')).toEqual(['not_fasted']);
    expect(by('2026-12-11')).toContain('off_median');
  });
  it('calendar-week median', () => {
    // Week Mon 30 Nov - Sun 6 Dec: median 85.9, so 86.7 on Monday is off by 0.8.
    const rows = [w('2026-11-30', 86.7), w('2026-12-02', 85.8), w('2026-12-03', 85.9), w('2026-12-04', 85.6), w('2026-12-05', 85.9), w('2026-12-06', 86.3)];
    const f = flagWeighIns(rows, [], { ...BR, noiseMedianMode: 'calendarWeek' });
    expect(f[0].flags).toEqual(['off_median']);
    expect(f.slice(1).every((x) => x.flags.length === 0)).toBe(true);
  });
  it('average uses clean weigh-ins in 7 days; low confidence under 4', () => {
    const f = flagWeighIns([w('2026-12-10', 84), w('2026-12-12', 84.2), w('2026-12-14', 84.4)], [], BR);
    const a = cleanAverage(f, '2026-12-14', BR);
    expect(a.avg).toBeCloseTo(84.2);
    expect(a.n).toBe(3);
    expect(a.lowConfidence).toBe(true);
  });
  it('trend in kg per week', () => {
    const rows = [...Array(14).keys()].map((i) => w(addDays('2026-12-01', i), 85 - i * 0.05));
    const t = trend(flagWeighIns(rows, [], BR), '2026-12-14')!;
    expect(t.perWeek).toBeCloseTo(-0.35, 2);
  });
});

const RR: RecoveryRules = { baselineDays: 30, weights: { hrv: 0.5, restingHr: 0.3, sleep: 0.2 }, sleepTargetH: 8, scoreScale: 15, shortSleepH: 7,
  restScoreBelow: 40, restRestingHrAbove: 50, reduceHrvBelow: 72, reduceRestingHrAboveMean: 3, reduceClearRestingHrWithin: 2, restAfterReduceMornings: 3 };
const day = (date: string, hrv: number, rhr: number, sleep = 8, extra: Partial<RecoveryDay> = {}): RecoveryDay =>
  ({ date, sleep_h: sleep, hrv_ms: hrv, resting_hr: rhr, alcohol: false, away: false, illness: null, soreness: null, ...extra });
// 20 normal mornings: HRV ~80, RHR ~48, alternating a little.
const normal = (end: string) => [...Array(20).keys()].map((i) => day(addDays(end, -20 + i), i % 2 ? 78 : 82, i % 2 ? 47 : 49, i % 2 ? 7.6 : 8.2));
const ctx = { trips: [], partyDates: [] };

describe('recovery', () => {
  it('a normal morning scores about 50 and says train', () => {
    const days = [...normal('2026-12-14'), day('2026-12-14', 80, 48, 7.9)];
    const v = verdictFor(days, '2026-12-14', ctx, RR);
    expect(v.score).toBeGreaterThan(40);
    expect(v.score).toBeLessThan(60);
    expect(v.verdict).toBe('train');
  });
  it('short sleep: train, not counted', () => {
    const v = verdictFor([...normal('2026-12-14'), day('2026-12-14', 80, 48, 6.2)], '2026-12-14', ctx, RR);
    expect(v.verdict).toBe('train_excluded');
  });
  it('high resting HR and low score: rest', () => {
    const v = verdictFor([...normal('2026-12-14'), day('2026-12-14', 60, 53, 6)], '2026-12-14', ctx, RR);
    expect(v.score!).toBeLessThan(40);
    expect(v.verdict).toBe('rest');
  });
  it('two low-HRV mornings with resting HR up: reduce; third morning: rest', () => {
    const base = normal('2026-12-12');
    const d1 = [...base, day('2026-12-12', 70, 49), day('2026-12-13', 69, 52, 8)];
    expect(verdictFor(d1, '2026-12-13', ctx, { ...RR, restRestingHrAbove: null }).verdict).toBe('reduce');
    // Weekly HRV under the range for 3+ mornings: still reduce while resting HR is normal, rest once it is up.
    const d3 = [...d1, day('2026-12-14', 70, 51), day('2026-12-15', 71, 51)];
    expect(verdictFor(d3, '2026-12-15', ctx, { ...RR, restRestingHrAbove: null }).verdict).toBe('reduce');
    const d4 = [...d1, day('2026-12-14', 70, 51), day('2026-12-15', 71, 55)];
    expect(verdictFor(d4, '2026-12-15', ctx, { ...RR, restRestingHrAbove: null }).verdict).toBe('rest');
  });
  it('HRV range: weekly average against mean ± 0.5 SD of the 60 days before', () => {
    const base = normal('2026-12-12');
    const v = verdictFor([...base, day('2026-12-12', 80, 48)], '2026-12-12', ctx, { ...RR, reduceHrvBelow: null });
    expect(v.band!.status).toBe('normal');
    expect(v.band!.lo).toBeGreaterThan(78);
    expect(v.band!.hi).toBeLessThan(82);
    expect(v.verdict).toBe('train');
    // One low morning moves the weekly average only a little.
    const one = verdictFor([...base, day('2026-12-12', 60, 48)], '2026-12-12', ctx, { ...RR, reduceHrvBelow: null, restRestingHrAbove: null });
    expect(one.band!.avg7).toBeGreaterThan(75);
    // A week of low readings is.
    const low = [...base.slice(0, 13), ...[...Array(7).keys()].map((i) => day(addDays('2026-12-06', i), 66, 49))];
    const vl = verdictFor(low, '2026-12-12', ctx, { ...RR, reduceHrvBelow: null, restRestingHrAbove: null });
    expect(vl.band!.status).toBe('low');
    expect(vl.verdict).toBe('reduce');
  });
  it('alcohol morning is not used for the flags or the baseline', () => {
    const days = [...normal('2026-12-14'), day('2026-12-14', 60, 53, 6, { alcohol: true })];
    const v = verdictFor(days, '2026-12-14', ctx, RR);
    expect(v.eligible).toBe(false);
    expect(v.verdict).not.toBe('rest');
    const b = baseline(new Map(days.map((d) => [d.date, d])), '2026-12-15', ctx, RR);
    expect(b.n).toBe(20);
  });
  it('HRV artifact is ignored', () => {
    const days = [...normal('2026-12-14'), day('2026-12-14', 165, 48)];
    const v = verdictFor(days, '2026-12-14', ctx, RR);
    expect(v.hrvIgnored).toBe(true);
    expect(v.parts.hrv).toBeUndefined();
  });
  it('no data yet', () => {
    expect(verdictFor(normal('2026-12-14'), '2026-12-14', ctx, RR).verdict).toBe('unknown');
    expect(score(day('x', 80, 48), { n: 0, lnHrv: null, rhr: null, sleepSd: 0.75, resp: null, temp: null, spo2: null }, RR).value).toBeNull();
  });
});

describe('session adjust from recovery (decided 14 Dec: fewer sets or stop short, same weights)', () => {
  const R = DEFAULTS.recovery;
  const v = (verdict: DayVerdict['verdict'], score: number | null) => ({ verdict, score } as DayVerdict);
  it('reduce verdict: fewer sets, excluded', () => {
    const a = sessionAdjust(v('reduce', 45), 7.5, R);
    expect(a.mode).toBe('reduced'); expect(a.exclude).toBe('Recovery: reduce'); expect(a.rest).toBe(false);
  });
  it('rest verdict: fewer sets and a rest warning', () => {
    expect(sessionAdjust(v('rest', 30), 8, R)).toMatchObject({ mode: 'reduced', rest: true });
  });
  it('short sleep: normal plan, not counted for stalls (2 short is up to the first set since 15 Dec)', () => {
    expect(sessionAdjust(v('train_excluded', 55), 6.4, R)).toMatchObject({ mode: 'normal', exclude: 'Recovery: short sleep' });
  });
  it('low score with good sleep: normal', () => {
    expect(sessionAdjust(v('train', 35), 8, R)).toMatchObject({ mode: 'normal', exclude: null });
  });
  it('old and new 2-short sessions are both skipped as a reps base', () => {
    expect(isStopShort(`${STOP_SHORT_PREFIX} (low score)`)).toBe(true);
    expect(isStopShort(GATE_SHORT_REASON)).toBe(true);
    expect(isStopShort('Recovery: reduce')).toBe(false);
  });
  it('score 40 and 7 h sleep: normal', () => {
    expect(sessionAdjust(v('train', 40), 7, R)).toMatchObject({ mode: 'normal', exclude: null });
  });
  it('cold: normal plan but excluded', () => {
    expect(sessionAdjust(v('train_excluded', 60), 8, R)).toMatchObject({ mode: 'normal', exclude: 'Recovery: cold' });
  });
  it('no data: normal', () => {
    expect(sessionAdjust(v('unknown', null), null, R).mode).toBe('normal');
  });
});

describe('HRV in another unit (15 Dec)', () => {
  it('ignores mornings with HRV in the thousands for the baseline', () => {
    const days: RecoveryDay[] = [];
    for (let i = 1; i <= 20; i++) days.push({ date: `2026-11-${String(i).padStart(2, '0')}`, sleep_h: 8, hrv_ms: i % 2 ? 4000 + i * 100 : 70 + (i % 5), resting_hr: 50, alcohol: null, away: null, illness: null, soreness: null });
    days.push({ date: '2026-11-21', sleep_h: 8, hrv_ms: 66, resting_hr: 50, alcohol: null, away: null, illness: null, soreness: null });
    const v = verdictFor(days, '2026-11-21', { trips: [], partyDates: [] }, DEFAULTS.recovery);
    expect(v.normal.hrv!).toBeLessThan(100);
    expect(v.score!).toBeGreaterThan(20);
  });
});

describe('very short night (decided 14 Dec: rest under 5 h)', () => {
  it('2 h of sleep means rest; 6 h means train, not counted', () => {
    const R = { ...DEFAULTS.recovery };
    const day = (date: string, sleep_h: number): RecoveryDay => ({ date, sleep_h, hrv_ms: null, resting_hr: null, alcohol: null, away: null, illness: null, soreness: null });
    const ctx = { trips: [], partyDates: [] };
    expect(verdictFor([day('2026-12-01', 2)], '2026-12-01', ctx, R).verdict).toBe('rest');
    expect(verdictFor([day('2026-12-01', 6)], '2026-12-01', ctx, R).verdict).toBe('train_excluded');
    expect(verdictFor([day('2026-12-01', 2)], '2026-12-01', ctx, { ...R, restSleepBelowH: null }).verdict).toBe('train_excluded');
  });
});
