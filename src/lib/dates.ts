/** Local calendar date yyyy-mm-dd (the phone's time zone). */
export function localDate(d: Date = new Date()): string {
  return d.toLocaleDateString('sv-SE');
}
export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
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
  const d = new Date(date + 'T12:00:00');
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
