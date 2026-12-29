import { describe, expect, it } from 'vitest';
import { watcher } from './guard';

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
