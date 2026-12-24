import { describe, it, expect } from 'vitest';
import { LIBRARY, libraryFor } from './library';
import { DEFAULTS } from '../config/defaults';

describe('exercise library', () => {
  it('has unique names and only known muscles', () => {
    expect(new Set(LIBRARY.map((l) => l.key)).size).toBe(LIBRARY.length);
    const known = new Set(Object.keys(DEFAULTS.muscles));
    for (const l of LIBRARY) {
      expect(known.has(l.muscle!), l.name).toBe(true);
      for (const m of l.secondary_muscles ?? []) expect(known.has(m), `${l.name}: ${m}`).toBe(true);
      expect(l.rep_max).toBeGreaterThanOrEqual(l.rep_min);
    }
  });
  it('hides exercises you already have, by name', () => {
    const left = libraryFor([{ name: 'leg  press' }, { name: 'Pull-up' }]);
    expect(left.some((l) => l.name === 'Leg Press')).toBe(false);
    expect(left.some((l) => l.name === 'Pull-Up')).toBe(false);
    expect(left.length).toBe(LIBRARY.length - 2);
  });
});

import { MOVEMENTS, movementOf } from './library';
describe('movements', () => {
  it('every library row has a known movement', () => {
    for (const l of LIBRARY) expect(MOVEMENTS[l.movement ?? ''], l.name).toBeTruthy();
  });
  it('guesses the movement of exercises named differently', () => {
    expect(movementOf({ name: 'One hand machine shoulder press' })).toBe('vertical_press');
    expect(movementOf({ name: 'Cable Single Arm Tricep Pushdown' })).toBe('triceps_pushdown');
    expect(movementOf({ name: 'Cable Bent-Over Tricep Extension' })).toBe('triceps_overhead');
    expect(movementOf({ name: 'Cable Standing Incline Fly' })).toBe('chest_fly');
    expect(movementOf({ name: 'Machine Pec Deck Fly' })).toBe('chest_fly');
    expect(movementOf({ name: 'Cable straight one arm pulldown' })).toBe('lat_isolation');
    expect(movementOf({ name: 'Leg press calf raise' })).toBe('calf_raise');
    expect(movementOf({ name: 'Leg Press' })).toBe('squat');
    expect(movementOf({ name: 'Anything', movement: 'shrug' })).toBe('shrug');
    expect(movementOf({ name: 'Mystery move' })).toBeNull();
  });
});

import { swapOptions } from './library';
import type { Exercise } from '../rules/types';
describe('swap options', () => {
  const mk = (id: string, name: string, muscle: string, active = true): Exercise =>
    ({ id, name, muscle, day_type: 'pull', rep_min: 8, rep_max: 12, weight_step: 2.5, loading: 'stack', active });
  it('same movement first (mine, then library), then same muscle', () => {
    const cur = mk('a', 'Lat Pulldown (wide)', 'lats');
    const mine = [cur, mk('b', 'Assisted Pull-Up', 'lats'), mk('c', 'Seated Cable Row', 'upper_back'), mk('d', 'Straight-Arm Cable Pulldown', 'lats', false)];
    const r = swapOptions(cur, mine, libraryFor(mine));
    expect(r.movement).toBe('vertical_pull');
    expect(r.sameMine.map((e) => e.id)).toEqual(['b']);
    expect(r.sameLib.map((l) => l.name)).toContain('Chin-Up');
    expect(r.sameLib.some((l) => l.name === 'Lat Pulldown (wide)')).toBe(false);
    expect(r.muscleMine.map((e) => e.id)).toEqual(['d']);
  });
});

describe('movement guesses agree with the library', () => {
  it('a library name with its movement removed is guessed the same way', () => {
    const off = LIBRARY.filter((l) => movementOf({ name: l.name + ' x' }) !== l.movement).map((l) => l.name);
    // Rare names the keyword rules can't tell apart; the library itself sets these.
    expect(off.filter((n) => !['Upright Row (cable)', 'Turkish Get-Up', 'Cable Kickback', 'Copenhagen Plank (seconds/5)', 'Inverted Row'].includes(n))).toEqual([]);
  });
});
