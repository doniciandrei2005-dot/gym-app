/** Local calendar date yyyy-mm-dd (the phone's time zone). */
export function localDate(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function addDays(date: string, n: number): string {
  let m = steps.get(date);
  if (!m) { if (steps.size > 2000) steps.clear(); m = new Map(); steps.set(date, m); }
  let r = m.get(n);
  if (r === undefined) {
    const d = new Date(date + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    r = d.toISOString().slice(0, 10);
    m.set(n, r);
  }
  return r;
}
/** Dates already worked out: recovery walks the same days over and over (0.78.1). */
const steps = new Map<string, Map<number, string>>();
export function uuid(): string {
  return crypto.randomUUID();
}
/** "Mon 14 Dec" for a yyyy-mm-dd date; "Today" and "Yesterday" when they apply. */
export function fmtDay(date: string, relative = true): string {
  if (relative) {
    const t = localDate();
    if (date === t) return 'Today';
    if (date === addDays(t, -1)) return 'Yesterday';
  }
  return DAY_FMT.format(new Date(date + 'T12:00:00Z'));
}
/** Made once: building a formatter for every date is slow. In UTC, so a trip to another time zone doesn't matter. */
const DAY_FMT = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
