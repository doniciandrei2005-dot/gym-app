// The phone's copy of a screen's data, then a fresh load. When the fresh load brings nothing new, the copy in use stays
// the same object, so the screen doesn't work all its numbers and charts out again (0.78.1).
import { useRef, useState, type Dispatch, type StateUpdater } from 'preact/hooks';
import { localDate } from './dates';

/** After this long (or on a new day) fresh data counts as new even when equal: many numbers depend on the time too. */
const KEEP_MS = 10 * 60_000;
/** In key order: a copy read from the phone can have its parts in another order than a fresh load (food did, so it never counted as the same). */
export const content = (d: object) => JSON.stringify(Object.entries({ ...d, loadedAt: 0 }).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Whether a fresh load can be skipped: same content as `raw`, taken into use at `at`. */
export function unchanged(raw: string, at: number, fresh: object, now = Date.now()): boolean {
  return now - at < KEEP_MS && localDate(new Date(at)) === localDate(new Date(now)) && content(fresh) === raw;
}

export function useKept<T extends { loadedAt: number }>(read: () => T | null): [T | null, (fresh: T) => void, Dispatch<StateUpdater<T | null>>] {
  const [d, setD] = useState<T | null>(read);
  const [, redraw] = useState(0);
  // The content is noted when the data comes into use: some screens change it in place, and then a fresh load must count.
  const used = useRef<{ d: T | null; raw: string; at: number }>({ d: null, raw: '', at: 0 });
  if (d !== used.current.d) used.current = { d, raw: d ? content(d) : '', at: Date.now() };
  const fresh = (x: T) => {
    const u = used.current;
    if (!u.d || !unchanged(u.raw, u.at, x)) { setD(x); return; }
    u.d.loadedAt = x.loadedAt;
    redraw((n) => n + 1);
  };
  return [d, fresh, setD];
}
