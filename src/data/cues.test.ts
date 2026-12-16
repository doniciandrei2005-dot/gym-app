import { describe, it, expect } from 'vitest';
import { cuesFor, CUE_NAMES } from './cues';
import { LIBRARY } from './library';

describe('cues', () => {
  it('cover every library exercise', () => {
    const missing = LIBRARY.filter((l) => !cuesFor(l.name)).map((l) => l.name);
    expect(missing).toEqual([]);
    expect(CUE_NAMES.length).toBe(LIBRARY.length);
  });
  it('match by name ignoring case and punctuation', () => {
    expect(cuesFor('barbell bench-press')?.how).toMatch(/Shoulder blades/);
    expect(cuesFor('My own thing')).toBeNull();
  });
});
