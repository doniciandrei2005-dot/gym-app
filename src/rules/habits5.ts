// Sleep consistency (idea 68) and the weekly outlook (idea 70).
import { addDays } from '../lib/dates';

const sd = (xs: number[]) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

/**
 * How regular your sleep is over 14 nights: the spread (SD, min) of bedtime and wake time, your usual bedtime, and
 * what an irregular night (bedtime 60+ min off your usual) did to the next morning's score against a regular one
 * (within 30 min). Bed minutes are minutes after 18:00 so midnight doesn't split them.
 */
export function sleepConsistency(nights: { date: string; bed: number | null; wake: number | null; score: number | null }[], today: string) {
  const recent = nights.filter((n) => n.date > addDays(today, -15) && n.date <= today && n.bed !== null && n.wake !== null);
  if (recent.length < 7) return null;
  const beds = recent.map((n) => n.bed!), wakes = recent.map((n) => n.wake!);
  const usual = med(beds);
  const all = nights.filter((n) => n.bed !== null && n.score !== null);
  const off = (n: { bed: number | null }) => Math.abs(n.bed! - usual);
  const reg = all.filter((n) => off(n) <= 30).map((n) => n.score!), irr = all.filter((n) => off(n) >= 60).map((n) => n.score!);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return {
    bedSd: Math.round(sd(beds)), wakeSd: Math.round(sd(wakes)), usualBed: usual, nights: recent.length,
    cost: reg.length >= 5 && irr.length >= 3 ? { diff: Math.round(mean(irr) - mean(reg)), n: irr.length } : null,
  };
}

export interface OutlookDay { date: string; kind: 'train' | 'rest' | 'away'; day: string | null; notes: string[] }

/**
 * The next `n` days from today: the rotation goes on one day type per training day, with a rest day after
 * `maxInARow` in a row (counting the run up to today) or on a day you marked as rest. Trips are away days.
 */
export function outlook(opts: { today: string; n?: number; rotation: string[]; next: string; inARow: number; maxInARow: number; trainedToday: boolean;
  plannedRest: string[]; tripDays: string[]; partyDays: string[]; checkinDue: string | null }): OutlookDay[] {
  const out: OutlookDay[] = [];
  let idx = Math.max(0, opts.rotation.indexOf(opts.next));
  let run = opts.inARow + (opts.trainedToday ? 1 : 0);
  for (let i = 0; i < (opts.n ?? 7); i++) {
    const date = addDays(opts.today, i);
    const notes: string[] = [];
    if (opts.partyDays.includes(date)) notes.push('party');
    if (opts.checkinDue === date) notes.push('check-in');
    if (i === 0 && opts.trainedToday) { out.push({ date, kind: 'train', day: 'done', notes }); continue; }
    if (opts.tripDays.includes(date)) { out.push({ date, kind: 'away', day: null, notes }); run = 0; continue; }
    if (opts.plannedRest.includes(date) || run >= opts.maxInARow) { out.push({ date, kind: 'rest', day: null, notes }); run = 0; continue; }
    out.push({ date, kind: 'train', day: opts.rotation[idx % opts.rotation.length], notes });
    idx++; run++;
  }
  return out;
}
