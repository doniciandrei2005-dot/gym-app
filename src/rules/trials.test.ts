import { describe, expect, it } from 'vitest';
import { addTrial, growth, judge, type Trial } from './trials';
import { accuracy } from './model';
import { topTips, type Tip } from './tips';
import { addDays } from '../lib/dates';
import type { StatSession } from './stats';
import type { Exercise } from './types';

const ex = { id: 'a', name: 'A', muscle: 'chest', rep_min: 5, rep_max: 8, weight_step: 1, loading: 'stack', active: true } as unknown as Exercise;
const ses = (ys: number[], step = 4): StatSession[] => ys.map((w, i) => ({ id: 's' + i, date: addDays('2026-03-02', i * step), counted: true, sets: [{ weight: w, reps: 1, set_number: 1 }] })) as unknown as StatSession[];
const trial = (o: Partial<Trial> = {}): Trial => ({ id: 't', tip: 'x', title: 'X', at: '2026-04-01', lifts: ['a'], before: { pct: 1, se: 0.3, lifts: 1 }, undo: { slots: [] }, ...o });

describe('did it help', () => {
  it('measures strength growth per 4 weeks', () => {
    const g = growth(new Map([['a', ses([98, 99, 100, 101, 102])]]), [ex], ['a'], '2026-03-01', '2026-04-01', 10, null)!;
    expect(g.pct).toBeCloseTo(7, 0); // +1 kg every 4 days on 100 kg
    expect(g.se).toBe(0);
    expect(growth(new Map([['a', ses([98, 99, 100])]]), [ex], ['a'], '2026-03-01', '2026-04-01', 10, null)).toBeNull();
  });
  it('waits four weeks, longer without enough sessions, then says what the numbers show', () => {
    const a = (pct: number, se = 0.3) => ({ pct, se, lifts: 1 });
    expect(judge(trial(), a(9), '2026-04-28')).toEqual({ state: 'running', until: '2026-04-29' });
    expect(judge(trial(), a(3), '2026-04-29')).toMatchObject({ result: 'better' });
    expect(judge(trial(), a(-1), '2026-04-29')).toMatchObject({ result: 'worse' });
    expect(judge(trial(), a(1.8), '2026-04-29')).toMatchObject({ result: 'same' });
    expect(judge(trial(), a(3, 4), '2026-04-29')).toMatchObject({ result: 'same' }); // too noisy to call
    expect(judge(trial(), null, '2026-04-30')).toMatchObject({ state: 'running' });
    expect(judge(trial(), null, '2026-05-13')).toMatchObject({ state: 'due', result: 'unclear' });
  });
  it('keeps one open check per tip and the past answers', () => {
    const l = addTrial([trial({ id: '1' }), trial({ id: '2', done: { on: 'd', as: 'kept', after: null } }), trial({ id: '3', tip: 'y' })], trial({ id: '4' }));
    expect(l.map((x) => x.id)).toEqual(['2', '3', '4']);
  });
});

describe('prediction accuracy', () => {
  const rows = (y: (score: number, i: number) => number) => Array.from({ length: 60 }, (_, i) => { const score = 50 + ((i * 37) % 41); return { date: addDays('2026-01-01', i * 2), x: { score }, y: y(score, i) }; });
  it('is better than guessing when the score really drives strength', () => {
    const a = accuracy(rows((s) => (s - 70) * 0.2), ['score'])!;
    expect(a.rows).toHaveLength(10);
    expect(a.better).toBe(true);
  });
  it('is not better on noise, and needs enough sessions', () => {
    expect(accuracy(rows((s, i) => (i < 50 ? (s - 70) * 0.2 : (70 - s) * 0.2)), ['score'])!.better).toBe(false);
    expect(accuracy(rows((s) => s).slice(0, 9), ['score'])).toBeNull();
  });
});

it('puts the most pressing tips on top and leaves "all good" ones for the full list', () => {
  const t = (id: string, tone: Tip['tone'], group: Tip['group'], rank = 1) => ({ id, tone, group, rank }) as Tip;
  expect(topTips([t('ok', 'good', 'now', 100), t('info', 'info', 'week'), t('w2', 'warn', 'week', 5), t('w1', 'warn', 'now', 1), t('bad', 'bad', 'watch')]).map((x) => x.id)).toEqual(['bad', 'w1', 'w2']);
});
