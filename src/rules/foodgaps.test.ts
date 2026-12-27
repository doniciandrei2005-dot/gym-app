// @vitest-environment node
import { expect, it } from 'vitest';
import { foodGaps, gapEstimate, usualDay } from './foodgaps';
import { dayTotals, type Entry, type NutritionDay } from './nutrition';
import { targetCheck } from './target';
import { drinksIdle } from '../screens/today/Drinks';
import { DEFAULTS } from '../config/defaults';
import { addDays } from '../lib/dates';

const s = DEFAULTS.nutrition, today = '2026-12-27';
const e = (date: string, kcal: number) => ({ date, kcal, protein: 180, net_carbs: 270, fat: 80 }) as unknown as Entry;
const logged = [2400, 2600, 2700, 2600, 3600, 2500].map((k, i) => e(addDays(today, -3 - i), k)); // 19 to 24 Dec

it('lists the empty days of the last three, newest first, and stops asking when told (178)', () => {
  expect(foodGaps(today, logged, [], s)).toEqual(['2026-12-26', '2026-12-25']);
  expect(foodGaps(today, logged, [], s, (d) => d === '2026-12-26')).toEqual(['2026-12-25']);
  expect(foodGaps(today, logged, [{ date: '2026-12-25', status: 'partly', kcal: null } as NutritionDay], s)).toEqual(['2026-12-26']);
  expect(foodGaps('2027-01-20', logged, [], s)).toEqual([]); // not logging these weeks
});

it('the estimate is your middle day, a fifth more on request, and never enters the maintenance', () => {
  const u = usualDay(today, logged, [], s)!;
  expect(u).toEqual({ kcal: 2600, protein: 180, carbs: 270, fat: 80 });
  expect(usualDay(today, logged.slice(0, 4), [], s)).toBeNull();
  expect(gapEstimate(u, true).kcal).toBe(3100);
  const day = { id: 'x', date: '2026-12-26', creatine: null, ...gapEstimate(u, false) } as NutritionDay;
  const t = dayTotals('2026-12-26', today, logged, day, s);
  expect(t).toMatchObject({ status: 'estimated', basis: 'estimate', kcal: 2600 });
  expect(targetCheck(today, [], [{ date: '2026-12-26', t }], { kcal: 2700 } as never, [], s.targetCheck).intake).toBeNull();
});

it('Drinks folds after a week without a tap (179)', () => {
  expect(drinksIdle([{ date: '2026-12-18' }], today)).toContain('18');
  expect(drinksIdle([{ date: '2026-12-21' }, { date: '2026-12-18' }], today)).toBeNull();
});
