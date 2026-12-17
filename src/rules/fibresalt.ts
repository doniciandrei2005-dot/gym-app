// Fibre and salt (idea 79, Cronometer-style): targets, how much of the day's food has the numbers, and the week.
// Food data already carries both (barcode and USDA foods); foods typed in by hand often don't, so coverage is shown. Pure.

export interface FibreSaltDay {
  fibre: number | null; salt: number | null;
  /** Share of the day's calories from foods that list fibre / salt (0-1). */
  fibreKnown: number; saltKnown: number;
}

/** One day's fibre and salt from its entries, with how much of its calories they cover. */
export function fibreSaltDay(entries: { kcal: number | null; fibre?: number | null; salt?: number | null }[]): FibreSaltDay {
  const kcal = entries.reduce((a, e) => a + Math.max(0, Number(e.kcal) || 0), 0);
  const part = (k: 'fibre' | 'salt') => {
    const known = entries.filter((e) => e[k] !== null && e[k] !== undefined);
    const covered = known.reduce((a, e) => a + Math.max(0, Number(e.kcal) || 0), 0);
    return { total: known.length ? Math.round(known.reduce((a, e) => a + Number(e[k]), 0) * 10) / 10 : null, share: kcal > 0 ? covered / kcal : 0 };
  };
  const f = part('fibre'), s = part('salt');
  return { fibre: f.total, salt: s.total, fibreKnown: Math.round(f.share * 100) / 100, saltKnown: Math.round(s.share * 100) / 100 };
}

/** Fibre target for a day: g per 1000 kcal of the calorie target (Dietary Guidelines: 14). */
export const fibreTarget = (kcalTarget: number, per1000: number) => Math.round((kcalTarget / 1000) * per1000);

/**
 * Salt over complete days: average where at least 70% of the day's calories list salt, scaled up to the whole
 * day (a food without salt data is assumed as salty as the rest). Needs 3 such days.
 */
export function saltWeek(days: { kcal: number; salt: number | null; saltKnown: number }[]): { avg: number; days: number } | null {
  const ok = days.filter((d) => d.salt !== null && d.saltKnown >= 0.7 && d.kcal > 0);
  if (ok.length < 3) return null;
  const avg = ok.reduce((a, d) => a + d.salt! / d.saltKnown, 0) / ok.length;
  return { avg: Math.round(avg * 10) / 10, days: ok.length };
}
