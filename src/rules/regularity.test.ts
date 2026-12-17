import { describe, it, expect } from 'vitest';
import { sri } from './regularity';
import { addDays } from '../lib/dates';

const night = (date: string, bed: string, wake: string) =>
  ({ date, sleep_start: new Date(`${addDays(date, -1)}T${bed}:00`).toISOString(), sleep_end: new Date(`${date}T${wake}:00`).toISOString() });
const nightAfterMidnight = (date: string, bed: string, wake: string) =>
  ({ date, sleep_start: new Date(`${date}T${bed}:00`).toISOString(), sleep_end: new Date(`${date}T${wake}:00`).toISOString() });

describe('sleep regularity index', () => {
  it('same times every night = 100', () => {
    const rows = [...Array(8).keys()].map((i) => night(addDays('2026-12-17', -i), '23:00', '07:00'));
    expect(sri(rows, '2026-12-17')).toBe(100);
  });
  it('bedtime swinging by 2 h lowers it', () => {
    const rows = [...Array(8).keys()].map((i) => (i % 2 ? night(addDays('2026-12-17', -i), '23:00', '07:00') : nightAfterMidnight(addDays('2026-12-17', -i), '01:00', '09:00')));
    // 2 h of bed and 2 h of wake differ each day: 4 of 24 h = 1/6 differ -> 200 * 5/6 - 100 = 67.
    expect(sri(rows, '2026-12-17')).toBe(67);
  });
  it('needs 4 day pairs', () => {
    const rows = [...Array(4).keys()].map((i) => night(addDays('2026-12-17', -i), '23:00', '07:00'));
    expect(sri(rows, '2026-12-17')).toBeNull();
  });
});
