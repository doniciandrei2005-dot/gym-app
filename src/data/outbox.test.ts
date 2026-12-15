import { beforeEach, describe, expect, it, vi } from 'vitest';

// The outbox keeps its queue in localStorage; give it an in-memory one and no database.
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
});
vi.mock('../lib/supabase', () => ({ supabase: null }));
const { save, patch, softDelete, withPending, pendingCount } = await import('./outbox');

describe('withPending: unsent changes stay visible after a reload', () => {
  beforeEach(() => mem.clear());

  it('adds rows the database does not have yet and lets edits win', () => {
    save('weigh_ins', { id: 'b', date: '2026-12-15', weight_kg: 80 });
    patch('weigh_ins', 'a', { not_fasted: true });
    const rows = withPending('weigh_ins', [{ id: 'a', date: '2026-12-14', weight_kg: 81, not_fasted: false }]);
    expect(pendingCount()).toBe(2);
    expect(rows).toEqual([
      { id: 'a', date: '2026-12-14', weight_kg: 81, not_fasted: true },
      { id: 'b', date: '2026-12-15', weight_kg: 80 },
    ]);
  });

  it('drops rows deleted on the phone, and ignores other tables', () => {
    softDelete('food_entries', 'x');
    save('sets', { id: 'y' });
    expect(withPending('food_entries', [{ id: 'x' }, { id: 'z' }])).toEqual([{ id: 'z' }]);
  });

  it('completes a partial new row with fill, and a patch alone never makes a row', () => {
    save('recovery_days', { id: 'r', date: '2026-12-15', alcohol: true });
    patch('recovery_days', 'q', { away: true });
    const rows = withPending('recovery_days', [] as { id: string; date?: string; sleep_h?: number | null }[], (x) => ({ sleep_h: null, ...x }) as unknown as { id: string });
    expect(rows).toEqual([{ sleep_h: null, id: 'r', date: '2026-12-15', alcohol: true }]);
  });
});
