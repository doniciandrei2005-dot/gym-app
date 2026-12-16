import { describe, it, expect } from 'vitest';
import { travelPick, onTrip } from './travel';
import { LIBRARY, fromLibrary } from '../data/library';

const ex = (n: string) => fromLibrary(LIBRARY.find((l) => l.name === n)!, true);

describe('travel gym', () => {
  it('keeps what fits and swaps the rest', () => {
    expect(travelPick(ex('Dumbbell Bench Press'), [], LIBRARY, 'dumbbells')).toEqual({ keep: true });
    const p = travelPick(ex('Machine Chest Press'), [], LIBRARY, 'dumbbells');
    expect('lib' in p && p.lib.loading).toBe('dumbbell');
    const q = travelPick(ex('Barbell Bench Press'), [], LIBRARY, 'bodyweight');
    expect('lib' in q && q.lib.name).toBe('Push-Up');
  });
  it('prefers your own exercises', () => {
    const mine = ex('Incline Dumbbell Press');
    const p = travelPick(ex('Smith Machine Incline Press'), [mine], LIBRARY, 'dumbbells');
    expect(p).toEqual({ mine });
  });
  it('knows trips', () => {
    expect(onTrip('2026-12-16', [{ start_date: '2026-12-15', end_date: '2026-12-18' }])).toBe(true);
    expect(onTrip('2026-12-19', [{ start_date: '2026-12-15', end_date: '2026-12-18' }])).toBe(false);
  });
});
