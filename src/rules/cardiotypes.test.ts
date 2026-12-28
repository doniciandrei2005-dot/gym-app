import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../config/defaults';
import { isClean, isHardKind } from './cardio';
import { easySteps, rideAlerts, timerSteps, totalSec } from './cardioplan';
import { cardioLoad } from './freshness';
import { climbOf, metresPerBeat, nextTarget, paceText, parseSplit, splitWatts, steadyVo2, steadyVo2max, targetText, typeOf, typeRecords, typeSeries, typeTotals, TYPES, wattsSplit, type TypeRow } from './cardiotypes';

const fb = { ...DEFAULTS.cardio.fourByFour, startWatts: 180, hrBand: { min: 160, max: 180 } };
const iv = (n: number, hr: number | null = 170, arm = false) => [...Array(n).keys()].map((i) => ({ n: i + 1, watts: null, peak_hr: hr, arm_help: arm }));
const row = (x: Partial<TypeRow>): TypeRow => ({ date: '2026-05-01', kind: 'easy', minutes: 30, modality: 'run', hr_avg: 140, hard_watts: null, intervals: [], ...x });
const at = { fb, today: '2026-05-08', kg: 80, sex: 'male' as const };

describe('oxygen cost and pace', () => {
  it('ACSM walking and running', () => {
    expect(steadyVo2(row({ details: { km: 5 }, minutes: 30 }), 80, 'male')).toBeCloseTo(3.5 + 0.2 * 166.67, 1);
    expect(steadyVo2(row({ modality: 'walk', details: { km: 2.75, incline: 10 } }), 80, 'male')).toBeCloseTo(3.5 + 9.17 + 16.5, 1);
    expect(steadyVo2(row({ modality: 'walk', details: { km: 1 } }), 80, 'male')).toBeNull(); // too slow for the formula
  });
  it('stairs: 27 m in 116 s cost 33.5 when measured', () => {
    expect(steadyVo2(row({ modality: 'stairs', minutes: 116 / 60, details: { floors: 27 / 3.3 } }), 80, 'male')).toBeCloseTo(33.5, 0);
  });
  it('rowing split: 2:05 is 179 W, and back', () => {
    expect(parseSplit('2:05')).toBe(125);
    expect(parseSplit('2.05')).toBe(125);
    expect(parseSplit('abc')).toBeNull();
    expect(splitWatts(125)).toBeCloseTo(179.2, 1);
    expect(wattsSplit(179.2)).toBeCloseTo(125, 1);
    expect(targetText(typeOf('row'), 179.2)).toBe('2:05 /500 m');
  });
  it('pace the way each type shows it', () => {
    expect(paceText('run', 200)).toBe('5:00 /km');
    expect(paceText('row', 250)).toBe('2:00 /500 m');
    expect(paceText('swim', 50)).toBe('2:00 /100 m');
    expect(paceText('bike', 500)).toBe('30 km/h');
  });
  it('VO2max from a steady run, only at 50 to 85% of the range', () => {
    const c = row({ details: { km: 5 } }); // cost 36.8, share (140-60)/(190-60) = 0.615
    expect(steadyVo2max(c, 80, 190, 60, 'male')).toBeCloseTo((36.83 - 3.5) / 0.6154 + 3.5, 0);
    expect(steadyVo2max({ ...c, hr_avg: 110 }, 80, 190, 60, 'male')).toBeNull();
    expect(steadyVo2max({ ...c, hr_avg: null }, 80, 190, 60, 'male')).toBeNull();
    expect(metresPerBeat(c, 60)).toBe(2.08);
  });
  it('climb from floors or incline', () => {
    expect(climbOf(row({ details: { floors: 60 } }))).toBe(198);
    expect(climbOf(row({ details: { km: 3, incline: 10 } }))).toBe(300);
    expect(climbOf(row({}))).toBeNull();
  });
});

describe('the next hard target per machine', () => {
  const run = (x: Partial<TypeRow> = {}) => row({ kind: '4x4', details: { target: 10 }, intervals: iv(4), ...x });
  it('one step up after a clean one, the same when not or when heart rate went over', () => {
    expect(nextTarget([run()], 'run', '4x4', at).value).toBe(10.5);
    expect(nextTarget([run({ intervals: iv(4, 170, true) })], 'run', '4x4', at).value).toBe(10);
    expect(nextTarget([run({ intervals: iv(3) })], 'run', '4x4', at).value).toBe(10);
    expect(nextTarget([run({ intervals: iv(4, 185) })], 'run', '4x4', at).value).toBe(10);
    expect(nextTarget([run()], 'run', '4x4', { ...at, today: '2026-06-01' }).value).toBe(9.5);
  });
  it('first time: worked out from another machine, close to the same effort', () => {
    const bike = row({ kind: '4x4', modality: 'bike', hard_watts: 200, intervals: iv(4) });
    const v = nextTarget([bike], 'run', '4x4', at);
    expect(v.value).toBeGreaterThanOrEqual(8); expect(v.value).toBeLessThanOrEqual(9.5);
    expect(v.reason).toContain('bike 4x4 at 200 W');
    expect(nextTarget([bike], 'walk', '4x4', at).value).toBeGreaterThan(8);
    expect(nextTarget([bike], 'walk', '4x4', at).value).toBeLessThanOrEqual(15);
    expect(nextTarget([bike], 'row', '4x4', at).value).toBe(190);
    expect(nextTarget([bike], 'stairs', '4x4', at).value).toBeNull();
    expect(nextTarget([], 'rope', 'ten', at).value).toBeNull();
    expect(nextTarget([], 'row', '4x4', { ...at, kg: null }).value).toBeNull();
  });
  it('never slower than the pace you already hold when it is easy', () => {
    const bike = row({ kind: '4x4', modality: 'bike', hard_watts: 200, intervals: iv(4) });
    expect(nextTarget([bike, row({ details: { km: 5 } })], 'run', '4x4', at).value).toBe(10.5);
    expect(nextTarget([row({ details: { km: 5 } })], 'run', '4x4', { ...at, fb: { ...fb, startWatts: null } }).value).toBe(10.5);
  });
  it('another format on the same machine scales from it', () => {
    expect(nextTarget([run()], 'run', 'eight', at).value).toBe(9);
    expect(nextTarget([run()], 'run', 'ten', at).value).toBe(10.5);
  });
  it('bike and run never mix, and the incline stops at the top', () => {
    const bike = row({ kind: '4x4', modality: 'bike', hard_watts: 200, intervals: iv(4) });
    expect(nextTarget([bike, run({ date: '2026-05-05' })], 'bike', '4x4', at).value).toBe(200 + fb.wattsStep);
    expect(nextTarget([row({ kind: '4x4', modality: 'walk', details: { target: 15 }, intervals: iv(4) })], 'walk', '4x4', at)).toMatchObject({ value: 15 });
  });
});

describe('formats and timer', () => {
  it('lengths of each format', () => {
    const work = (k: Parameters<typeof timerSteps>[0]) => timerSteps(k, fb, null, null).filter((s) => s.kind === 'hard').reduce((n, s) => n + s.sec, 0) / 60;
    expect(work('one')).toBe(4); expect(work('ten')).toBe(10); expect(work('eight')).toBe(32);
    expect(work('4x4')).toBe(fb.intervals * fb.hardMin); expect(work('short')).toBe(19.5);
    expect(isHardKind('easy')).toBe(false); expect(isHardKind('eight')).toBe(true);
  });
  it('clean means every interval of that format', () => {
    expect(isClean({ date: '', kind: 'one', hard_watts: null, intervals: iv(1) }, fb)).toBe(true);
    expect(isClean({ date: '', kind: 'ten', hard_watts: null, intervals: iv(4) }, fb)).toBe(false);
  });
  it('shows the machine\'s own number, on screen and in the alerts', () => {
    const s = timerSteps('4x4', fb, null, null, { target: '10 km/h', light: 'Walk or jog' });
    expect(s.find((x) => x.kind === 'hard')!.show).toBe('10 km/h');
    expect(rideAlerts(s, 0, 0)[0].body).toBe('4 min, 10 km/h');
    expect(rideAlerts(s, 0, 0)[1].body).toBe('3 min, walk or jog');
  });
  it('an easy workout is exactly as long as you picked', () => {
    for (const m of [20, 30, 45, 60]) expect(totalSec(easySteps(m, { moderate: 110, hard: 135 }))).toBe(m * 60);
    expect(easySteps(30, { moderate: 110, hard: 135 })[1].show).toBe('110-134 bpm');
    expect(easySteps(30, null)[1].show).toBe('Talking pace');
  });
});

describe('stats per type', () => {
  const xs = [row({ details: { km: 5 } }), row({ date: '2026-05-04', km: 6, minutes: 36, kcal_active: 360 }), row({ date: '2026-05-06', modality: 'stairs', details: { floors: 50 }, hr_avg: null }), row({ date: '2026-05-07', modality: null, kind: '4x4', hard_watts: 190, intervals: iv(4) })];
  it('charts only what there is', () => {
    const o = { rest: 60, max: 190, sex: 'male' as const, kgOn: () => 80, fb };
    expect(typeSeries(xs, 'run', o).map((s) => s.key)).toEqual(['speed', 'beat', 'vo2', 'km', 'minutes', 'hr', 'kcalh']);
    expect(typeSeries(xs, 'stairs', o).map((s) => s.key)).toEqual(['climb', 'minutes']);
    expect(typeSeries(xs, 'bike', o).map((s) => s.key)).toEqual(['hard', 'minutes', 'hr']);
    expect(typeSeries(xs, 'swim', o)).toEqual([]);
  });
  it('totals and records', () => {
    expect(typeTotals(xs, '2026-01-01').find((t) => t.type.key === 'run')).toMatchObject({ sessions: 2, km: 11, kcalH: 600 });
    expect(typeRecords(xs).map((r) => `${r.label}: ${r.value}`)).toEqual(['Farthest run: 6.00 km', 'Fastest run, 15 min+: 6:00 /km', 'Most floors: 50']);
  });
  it('muscle load follows the machine', () => {
    const m = (modality: string, kind = '4x4', minutes = 40) => [...new Set(cardioLoad({ kind, minutes, modality }).map((x) => x.exercise!.muscle))];
    expect(m('row')).toContain('upper_back');
    expect(m('ski')).not.toContain('quads');
    expect(m('walk', 'easy')).toEqual([]);
    expect(m('bike', 'easy')).toEqual(['quads', 'calves']);
    for (const t of TYPES) expect(cardioLoad({ kind: 'easy', minutes: 20, modality: t.key })).toEqual([]);
  });
});
