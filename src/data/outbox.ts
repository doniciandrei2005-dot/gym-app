// Offline-first writes. Every change is queued on the phone first, then sent to the database.
// Rows carry their own ids, so sending one twice is harmless (upsert on id).
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase';

interface Item { table: string; row: Record<string, unknown>; queuedAt: number; op?: 'upsert' | 'update'; tries?: number; error?: string }
const KEY = 'gym:outbox';
const FAILED = 'gym:outbox-failed';
/** A change the database refuses this many times (not a network problem) is set aside, so it can't block the rest. */
const MAX_TRIES = 5;
const listeners = new Set<(n: number) => void>();
const failedListeners = new Set<(xs: Item[]) => void>();

function read(): Item[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
function write(items: Item[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  listeners.forEach((l) => l(items.length));
}
export function failedItems(): Item[] {
  try { return JSON.parse(localStorage.getItem(FAILED) || '[]'); } catch { return []; }
}
function writeFailed(items: Item[]) {
  localStorage.setItem(FAILED, JSON.stringify(items));
  failedListeners.forEach((l) => l(items));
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

/**
 * Rows fresh from the database with this phone's unsent changes laid on top, so a reload that lands before
 * the outbox has been sent does not undo what you just logged. Soft-deleted rows are dropped; rows the
 * database doesn't have yet are added (`fill` completes a partial row).
 */
export function withPending<T extends { id: string }>(table: string, rows: T[], fill?: (row: Record<string, unknown>) => T | null): T[] {
  const items = read().filter((i) => i.table === table);
  if (!items.length) return rows;
  const out = new Map(rows.map((r) => [r.id, r]));
  for (const it of items) {
    const id = it.row.id as string;
    if (it.row.deleted_at) { out.delete(id); continue; }
    const old = out.get(id);
    if (old) out.set(id, { ...old, ...it.row } as T);
    else if (it.op !== 'update') { const r = fill ? fill(it.row) : (it.row as unknown as T); if (r) out.set(id, r); }
  }
  return [...out.values()];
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
      const same = (i: Item) => i.table === it.table && i.row.id === it.row.id && i.queuedAt === it.queuedAt;
      if (error) {
        // Network trouble: stop and retry later.
        if (/fetch|network|Failed|timeout/i.test(error.message)) break;
        console.error('outbox', it.table, error.message);
        const tries = (it.tries ?? 0) + 1;
        const rest = read().filter((i) => !same(i));
        if (tries >= MAX_TRIES) {
          // Refused again and again (e.g. a duplicate name): set it aside so the queue keeps moving.
          writeFailed([...failedItems(), { ...it, tries, error: error.message }]);
          write(rest);
          continue;
        }
        // A rejected row would block the queue, so move it to the end.
        write([...rest, { ...it, tries, error: error.message }]);
        break;
      }
      write(read().filter((i) => !same(i)));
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

/** Changes the database refused, set aside. */
export function useFailed(): [Item[], () => void] {
  const [xs, setXs] = useState(failedItems());
  useEffect(() => { failedListeners.add(setXs); return () => { failedListeners.delete(setXs); }; }, []);
  return [xs, () => writeFailed([])];
}

if (typeof window !== 'undefined') {
  addEventListener('online', () => void flush());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void flush(); });
  setInterval(() => void flush(), 30_000);
}
