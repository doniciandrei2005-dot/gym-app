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
