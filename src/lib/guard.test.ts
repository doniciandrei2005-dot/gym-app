import { beforeEach, describe, expect, it, vi } from 'vitest';
import { job, jobAllowed, watcher } from './guard';

const run = () => { const out: [number, string][] = []; const w = watcher(5, (n, s) => out.push([n, s])); return { out, w, ticks: (n: number) => { for (let i = 0; i < n; i++) w.tick(); } }; };

describe('freeze guard', () => {
  it('says nothing while the app gives signs of life', () => {
    const { out, w, ticks } = run();
    for (let i = 0; i < 20; i++) { w.hear({ t: 'on', step: 'today' }); ticks(4); }
    expect(out).toEqual([]);
  });
  it('writes down where it hung, and for how long', () => {
    const { out, w, ticks } = run();
    w.hear({ t: 'on', step: 'today' }); w.hear({ t: 'on', step: 'coach numbers' }); w.hear({ t: 'on' }); ticks(7);
    expect(out).toEqual([[5, 'coach numbers'], [6, 'coach numbers'], [7, 'coach numbers']]);
  });
  it('is quiet before the start and while the app is in the background', () => {
    const { out, w, ticks } = run();
    ticks(10); w.hear({ t: 'on' }); w.hear({ t: 'pause' }); ticks(10);
    expect(out).toEqual([]);
  });
  it('works from its own text, as the worker runs it', () => {
    const made = new Function(`return ${watcher.toString()}`)() as typeof watcher;
    let n = 0; const w = made(2, () => { n++; }); w.hear({ t: 'on' }); w.tick(); w.tick();
    expect(n).toBe(1);
  });
});

describe('heavy background work', () => {
  const mem = new Map<string, string>();
  beforeEach(() => { mem.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } }); });
  it('runs again after it finished, also after an error', async () => {
    let n = 0;
    await job(async () => { n++; });
    await job(async () => { n++; throw new Error('x'); }).catch(() => {});
    await job(async () => { n++; });
    expect(n).toBe(3);
  });
  it('rests for a day when it never finished', () => {
    mem.set('gym:job', JSON.stringify({ on: 1 }));
    expect(jobAllowed(1000)).toBe(false);
    expect(jobAllowed(1000 + 23 * 3600_000)).toBe(false);
    expect(jobAllowed(1001 + 24 * 3600_000)).toBe(true);
  });
});
