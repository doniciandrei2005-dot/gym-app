import { describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
});
vi.stubGlobal('navigator', { onLine: true });
// A database that refuses one row (a duplicate name) and accepts the rest.
const sent: string[] = [];
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({
      upsert: async (row: { id: string }) => {
        if (row.id === 'dup') return { error: { message: 'duplicate key value violates unique constraint "exercises_name"' } };
        sent.push(row.id); return { error: null };
      },
    }),
  },
}));
const { save, flush, pendingCount, failedItems } = await import('./outbox');

describe('outbox: a row the database keeps refusing', () => {
  it('does not block the queue and is set aside after 5 tries', async () => {
    save('exercises', { id: 'dup', name: 'Bench' });
    save('exercises', { id: 'ok', name: 'Row' });
    for (let i = 0; i < 6; i++) await flush();
    expect(sent).toContain('ok');
    expect(pendingCount()).toBe(0);
    expect(failedItems().map((x) => x.row.id)).toEqual(['dup']);
    expect(failedItems()[0].error).toMatch(/duplicate/);
  });
});
