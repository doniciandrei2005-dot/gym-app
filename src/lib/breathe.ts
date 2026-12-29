/** The last time the screen was touched or scrolled. */
let touched = -1e9;
if (typeof window !== 'undefined') for (const e of ['touchstart', 'touchmove', 'pointerdown', 'scroll']) window.addEventListener(e, () => { touched = performance.now(); }, { passive: true, capture: true });

/** A calculation in the background waits until the screen was left alone this long, but never longer than MAX_MS. */
const CALM_MS = 400, MAX_MS = 4000;
const pause = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });

/** Lets the phone handle taps, scrolling and drawing before a long background calculation goes on (0.80.0: also waits while you touch or scroll). */
export async function breathe() {
  await pause(16);
  if (typeof window === 'undefined') return;
  const from = performance.now();
  while (performance.now() - touched < CALM_MS && performance.now() - from < MAX_MS) await pause(100);
}
