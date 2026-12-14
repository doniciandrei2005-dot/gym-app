// Offline-first writes. Every change is queued on the phone first, then sent to the database.
// Rows carry their own ids, so sending one twice is harmless (upsert on id).
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';

interface Item { table: string; row: Record<string, unknown>; queuedAt: number; op?: 'upsert' | 'update' }
const KEY = 'gym:outbox';
const listeners = new Set<(n: number) => void>();

function read(): Item[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
function write(items: Item[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  listeners.forEach((l) => l(items.length));
}

/** Queue a full row (insert or full update) and try to send it right away. */
export function save(table: string, row: Record<string, unknown>) {
  const items = read().filter((i) => !(i.table === table && i.row.id === row.id && i.op !== 'update')); // keep only the latest version
  items.push({ table, row, queuedAt: Date.now(), op: 'upsert' });
  write(items);
  void flush();
}

/** Queue a partial change to an existing row (e.g. a soft delete). */
export function patch(table: string, id: string, changes: Record<string, unknown>) {
  write([...read(), { table, row: { id, ...changes }, queuedAt: Date.now(), op: 'update' }]);
  void flush();
}

/** Soft delete: the row stays in the database (with its history) but is hidden everywhere. */
export function softDelete(table: string, id: string) {
  patch(table, id, { deleted_at: new Date().toISOString() });
}

let flushing = false;
export async function flush(): Promise<void> {
  if (flushing || !supabase || !navigator.onLine) return;
  flushing = true;
  try {
    for (;;) {
      const items = read();
      if (!items.length) break;
      const it = items[0];
      const { id, ...changes } = it.row;
      const { error } = it.op === 'update'
        ? await supabase.from(it.table).update(changes).eq('id', id as string)
        : await supabase.from(it.table).upsert(it.row, { onConflict: 'id', defaultToNull: false });
      if (error) {
        // Network trouble: stop and retry later. A rejected row would block the queue, so move it to the end.
        if (/fetch|network|Failed/i.test(error.message)) break;
        console.error('outbox', it.table, error.message);
        write([...read().slice(1), { ...it, queuedAt: Date.now() }]);
        break;
      }
      write(read().filter((i) => !(i.table === it.table && i.row.id === it.row.id && i.queuedAt === it.queuedAt)));
    }
  } finally {
    flushing = false;
  }
}

export function pendingCount(): number { return read().length; }

export function usePending(): number {
  const [n, setN] = useState(pendingCount());
  useEffect(() => { listeners.add(setN); return () => { listeners.delete(setN); }; }, []);
  return n;
}

if (typeof window !== 'undefined') {
  addEventListener('online', () => void flush());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void flush(); });
  setInterval(() => void flush(), 30_000);
}
