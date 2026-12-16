// Trend lines for charts: least-squares line through dated values, and how it reads per week.

export interface Fit { perDay: number; perWeek: number; at: (date: string) => number; n: number; days: number; r2: number }

const T = (d: string) => Date.parse(d + 'T12:00:00Z') / 864e5;

/** Straight line through the points; null under 4 points or 7 days. */
export function linFit(pts: { date: string; y: number }[]): Fit | null {
  const xs = pts.filter((p) => Number.isFinite(p.y));
  if (xs.length < 4) return null;
  const t = xs.map((p) => T(p.date)), y = xs.map((p) => p.y);
  const days = Math.max(...t) - Math.min(...t);
  if (days < 7) return null;
  const mt = t.reduce((a, b) => a + b, 0) / t.length, my = y.reduce((a, b) => a + b, 0) / y.length;
  const sxx = t.reduce((a, v) => a + (v - mt) ** 2, 0), syy = y.reduce((a, v) => a + (v - my) ** 2, 0);
  const sxy = t.reduce((a, v, i) => a + (v - mt) * (y[i] - my), 0);
  if (!sxx) return null;
  const b = sxy / sxx;
  return { perDay: b, perWeek: b * 7, at: (d: string) => my + b * (T(d) - mt), n: xs.length, days: Math.round(days), r2: syy ? (sxy * sxy) / (sxx * syy) : 0 };
}

/**
 * The trend in words: "+0.32 kg/week" when the line explains enough of the movement, else "flat" (the change over the
 * whole span is under `flat`, in the chart's units) or "no clear trend".
 */
export function trendText(f: Fit | null, unit: string, fmt: (v: number) => string, flat: number): string | null {
  if (!f) return null;
  const span = Math.abs(f.perDay * f.days);
  if (span < flat) return 'flat';
  if (f.r2 < 0.1) return 'no clear trend';
  if (fmt(Math.abs(f.perWeek)) === fmt(0)) return 'flat';
  const u = unit ? ` ${unit}` : '';
  return `${f.perWeek > 0 ? '+' : '−'}${fmt(Math.abs(f.perWeek))}${u}/week`;
}
