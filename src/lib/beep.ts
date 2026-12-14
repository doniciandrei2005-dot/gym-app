let ctx: AudioContext | null = null;
/** Call from a tap so iOS allows sound later. */
export function unlockAudio() {
  try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') void ctx.resume(); } catch { /* no audio */ }
}
export function beep() {
  if (!ctx) return;
  for (const t of [0, 0.25, 0.5]) {
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = 880; g.gain.value = 0.2;
    o.connect(g).connect(ctx.destination);
    o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15);
  }
  navigator.vibrate?.(300);
}
