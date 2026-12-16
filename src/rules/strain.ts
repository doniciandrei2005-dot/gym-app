// Session strain from your Watch's heart rate (idea 60): Edwards' TRIMP, minutes in each heart-rate zone
// (50-60% of max = 1 ... 90-100% = 5) added up. Health keeps readings from 100 bpm (migration 0009).

/** Strain of one session from readings inside it: each reading stands for the time to the next (at most 5 min). */
export function trimp(hr: { t: number; v: number }[], from: number, to: number, hrMax: number): number | null {
  const xs = hr.filter((x) => x.t >= from && x.t <= to).sort((a, b) => a.t - b.t);
  if (xs.length < 5 || hrMax < 120) return null;
  let s = 0;
  for (let i = 0; i < xs.length; i++) {
    const next = i + 1 < xs.length ? xs[i + 1].t : Math.min(to, xs[i].t + 60000);
    const min = Math.min(5, Math.max(0, (next - xs[i].t) / 60000));
    const p = xs[i].v / hrMax;
    const z = p >= 0.9 ? 5 : p >= 0.8 ? 4 : p >= 0.7 ? 3 : p >= 0.6 ? 2 : p >= 0.5 ? 1 : 0;
    s += z * min;
  }
  return Math.round(s);
}

/** Your max heart rate: the highest reading of the last 90 days (2nd highest, to skip a glitch), else 208 − 0.7 × age. */
export function hrMaxOf(hr: { v: number }[], age: number | null): number | null {
  const top = hr.map((x) => x.v).filter((v) => v < 230).sort((a, b) => b - a);
  if (top.length >= 20) return top[1];
  return age ? Math.round(208 - 0.7 * age) : null;
}

/** Strain per set against your usual as a recovery multiplier: 0.9 to 1.15, 1 when unknown. */
export function strainFactor(strain: number | null, sets: number, usualPerSet: number | null): number {
  if (strain === null || !sets || !usualPerSet) return 1;
  const r = strain / sets / usualPerSet;
  return Math.round(Math.min(1.15, Math.max(0.9, 1 + (r - 1) * 0.5)) * 100) / 100;
}
