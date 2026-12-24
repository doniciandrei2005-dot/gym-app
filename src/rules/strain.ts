// Session strain from your Watch's heart rate (idea 60). Edwards' TRIMP (kept for tests and as a fallback), minutes in each heart-rate zone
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

/** Your max heart rate: the higher of the 2nd highest reading (the top one may be a glitch) and 211 − 0.64 × age (Nes 2013):
 *  readings alone are too low for someone who never went all out. */
export function hrMaxOf(hr: { v: number }[], age: number | null): number | null {
  const top = hr.map((x) => x.v).filter((v) => v < 230).sort((a, b) => b - a);
  const seen = top.length >= 20 ? top[1] : 0;
  return Math.max(seen, age ? Math.round(211 - 0.64 * age) : 0) || null;
}

/** Strain per set against your usual as a recovery multiplier: 0.9 to 1.15, 1 when unknown. */
export function strainFactor(strain: number | null, sets: number, usualPerSet: number | null): number {
  if (strain === null || !sets || !usualPerSet) return 1;
  const r = strain / sets / usualPerSet;
  return Math.round(Math.min(1.15, Math.max(0.9, 1 + (r - 1) * 0.5)) * 100) / 100;
}

/**
 * Session strain, Banister's TRIMP (17 Dec): minutes × HRr × 0.64·e^(1.92·HRr) (women 0.86·e^(1.67·HRr)), where
 * HRr = (HR − resting) / (max − resting), the share of your heart-rate reserve. Hard minutes count far more than easy
 * ones, on a smooth curve instead of five steps (Banister 1991; Morton, Fitz-Clarke & Banister 1990).
 * Each reading stands for the time to the next one (at most 2 min, as readings come about once a minute).
 */
export function banister(hr: { t: number; v: number }[], from: number, to: number, hrMax: number, hrRest: number, sex: 'male' | 'female' = 'male'): number | null {
  const xs = hr.filter((x) => x.t >= from && x.t <= to).sort((a, b) => a.t - b.t);
  if (xs.length < 5 || hrMax - hrRest < 40) return null;
  const [a, b] = sex === 'female' ? [0.86, 1.67] : [0.64, 1.92];
  let s = 0;
  for (let i = 0; i < xs.length; i++) {
    const next = i + 1 < xs.length ? xs[i + 1].t : Math.min(to, xs[i].t + 60000);
    const min = Math.min(2, Math.max(0, (next - xs[i].t) / 60000));
    const r = Math.min(1, Math.max(0, (xs[i].v - hrRest) / (hrMax - hrRest)));
    s += min * r * a * Math.exp(b * r);
  }
  return Math.round(s);
}

/** Resting HR for the reserve: the median of the Watch's own (awake) resting HR readings, else 60. */
export function restOf(rhr: number[]): number {
  const xs = rhr.filter((v) => v >= 30 && v <= 100).sort((a, b) => a - b);
  return xs.length ? xs[Math.floor(xs.length / 2)] : 60;
}

/**
 * Session RPE load (Foster 2001): how hard the session felt (0-10) × its minutes. Weekly monotony = mean daily load ÷
 * its SD over 7 days (rest days count as 0); weekly strain = weekly load × monotony. Monotony over 2 with a high load
 * went with more illness in Foster 1998.
 */
export function srpeWeek(days: { date: string; load: number }[], end: string, addDays: (d: string, n: number) => string) {
  const daily = [...Array(7).keys()].map((i) => days.filter((x) => x.date === addDays(end, -i)).reduce((n, x) => n + x.load, 0));
  const total = daily.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const m = total / 7;
  const sdv = Math.sqrt(daily.reduce((a, x) => a + (x - m) ** 2, 0) / 7);
  const monotony = sdv > 0 ? m / sdv : null;
  return { load: Math.round(total), monotony: monotony === null ? null : Math.round(monotony * 10) / 10, strain: monotony === null ? null : Math.round(total * monotony) };
}
