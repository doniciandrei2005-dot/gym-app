// Why a lift stalled (idea 58) and when you'll reach a number (idea 59).

export interface Factor { key: string; label: string; stall: number; progress: number; diff: number; unit: string; size: number }

/**
 * Compares the weeks a lift was stuck with the weeks it progressed, on whatever was measured before each session
 * (sleep, score, kcal, protein, sets a week, days between outings). Each difference is scaled by what counts as a
 * real change for it (`scale`), and the two biggest are named. Needs 2+ sessions on each side.
 */
export function whyStalled(stallDates: string[], progressDates: string[],
  metrics: { key: string; label: string; unit: string; scale: number; at: (date: string) => number | null }[]): Factor[] {
  if (stallDates.length < 2 || progressDates.length < 2) return [];
  const mean = (dates: string[], f: (d: string) => number | null) => {
    const v = dates.map(f).filter((x): x is number => x !== null && Number.isFinite(x));
    return v.length >= 2 ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const out: Factor[] = [];
  for (const m of metrics) {
    const a = mean(stallDates, m.at), b = mean(progressDates, m.at);
    if (a === null || b === null) continue;
    const diff = a - b;
    out.push({ key: m.key, label: m.label, unit: m.unit, stall: a, progress: b, diff, size: Math.abs(diff) / m.scale });
  }
  return out.filter((f) => f.size >= 1).sort((x, y) => y.size - x.size).slice(0, 2);
}

/** Splits a lift's sessions (oldest first, with e1RM) into the current stall and the progress before it. */
export function stallSplit(points: { date: string; e1rm: number }[], stallCount: number, lookback = 10): { stall: string[]; progress: string[] } {
  if (points.length < stallCount + 3 || stallCount < 1) return { stall: [], progress: [] };
  const stall = points.slice(-stallCount).map((p) => p.date);
  const before = points.slice(0, -stallCount).slice(-lookback);
  // Progress sessions: ones that beat every earlier session in that stretch.
  const progress: string[] = [];
  let best = -Infinity;
  for (const p of before) { if (p.e1rm > best) { if (best > -Infinity) progress.push(p.date); best = p.e1rm; } }
  return { stall, progress };
}

/** Linear trend per week of a series over the last `days` (least squares), or null under 4 points or 3 weeks. */
export function trendPerWeek(points: { date: string; value: number }[], days = 56): number | null {
  if (!points.length) return null;
  const end = Date.parse(points[points.length - 1].date);
  const xs = points.filter((p) => Date.parse(p.date) >= end - days * 864e5);
  if (xs.length < 4) return null;
  const t = xs.map((p) => (Date.parse(p.date) - end) / (7 * 864e5)), y = xs.map((p) => p.value);
  if (Math.max(...t) - Math.min(...t) < 3) return null;
  const mt = t.reduce((a, b) => a + b, 0) / t.length, my = y.reduce((a, b) => a + b, 0) / y.length;
  const sxx = t.reduce((a, v) => a + (v - mt) ** 2, 0);
  return sxx ? t.reduce((a, v, i) => a + (v - mt) * (y[i] - my), 0) / sxx : null;
}

/**
 * When the trend reaches the next round numbers: the next two multiples of `step` above `now`, with the date at
 * `perWeek`. Null when not rising, or the first is over a year away.
 */
export function whenHit(now: number, perWeek: number | null, from: string, step = 5): { target: number; date: string }[] | null {
  if (perWeek === null || perWeek <= 0.05) return null;
  const first = Math.floor(now / step) * step + step;
  const out = [first, first + step].map((target) => {
    const weeks = (target - now) / perWeek;
    return { target, date: new Date(Date.parse(from) + weeks * 7 * 864e5).toISOString().slice(0, 10), weeks };
  }).filter((x) => x.weeks <= 52);
  return out.length ? out.map(({ target, date }) => ({ target, date })) : null;
}
