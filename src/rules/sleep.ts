// Last night's sleep stages from the Health sleep samples: a timeline (hypnogram) and minutes per stage.
// Pure: no database, no clock.

export type Stage = 'awake' | 'rem' | 'core' | 'deep' | 'asleep';
export interface SleepSample { start: string; end: string; category: string | null }
export interface Segment { stage: Stage; from: number; to: number }
export interface Night {
  /** First and last minute asleep (ms). */
  start: number; end: number;
  segments: Segment[];
  /** Minutes per stage between falling asleep and waking. */
  minutes: Record<Stage, number>;
  asleepMin: number;
  /** True when the night has stages (Core/Deep/REM), not only "Asleep". */
  staged: boolean;
}

/** Stage from the phone's name for it (English, plus the Romanian names Health uses). */
export function stageOf(category: string | null): Stage | null {
  const c = (category ?? '').toLowerCase();
  if (/in ?bed|în pat|in pat/.test(c)) return null;
  if (/awake|treaz/.test(c)) return 'awake';
  if (/deep|profund|adânc|adanc/.test(c)) return 'deep';
  if (/\brem\b/.test(c)) return 'rem';
  if (/core|principal|ușor|usor|light/.test(c)) return 'core';
  return 'asleep';
}

// When two writers cover the same minute, the more detailed stage wins.
const RANK: Record<Stage, number> = { deep: 5, rem: 4, core: 3, asleep: 2, awake: 1 };
const MIN = 60_000;

/** The night as one stage per minute, joined into segments. Null without any asleep sample. */
export function buildNight(samples: SleepSample[]): Night | null {
  let xs = samples
    .map((s) => ({ stage: stageOf(s.category), a: Date.parse(s.start), b: Date.parse(s.end) }))
    .filter((s): s is { stage: Stage; a: number; b: number } => s.stage !== null && s.b > s.a);
  // With a writer that has stages (the Watch), a plain "Asleep" block from another writer adds nothing and would hide
  // the Watch's awake minutes: leave it out.
  if (xs.some((s) => s.stage === 'core' || s.stage === 'deep' || s.stage === 'rem')) xs = xs.filter((s) => s.stage !== 'asleep');
  const asleep = xs.filter((s) => s.stage !== 'awake');
  if (!asleep.length) return null;
  const start = Math.min(...asleep.map((s) => s.a)), end = Math.max(...asleep.map((s) => s.b));
  const n = Math.min(24 * 60, Math.ceil((end - start) / MIN));
  const slot: (Stage | null)[] = new Array(n).fill(null);
  for (const s of xs) {
    const i0 = Math.max(0, Math.floor((s.a - start) / MIN)), i1 = Math.min(n, Math.ceil((s.b - start) / MIN));
    for (let i = i0; i < i1; i++) if (!slot[i] || RANK[s.stage] > RANK[slot[i]!]) slot[i] = s.stage;
  }
  // Gaps between samples inside the night count as awake.
  const minutes: Record<Stage, number> = { awake: 0, rem: 0, core: 0, deep: 0, asleep: 0 };
  const segments: Segment[] = [];
  for (let i = 0; i < n; i++) {
    const st = slot[i] ?? 'awake';
    minutes[st]++;
    const last = segments[segments.length - 1];
    if (last && last.stage === st) last.to = start + (i + 1) * MIN;
    else segments.push({ stage: st, from: start + i * MIN, to: start + (i + 1) * MIN });
  }
  const asleepMin = minutes.rem + minutes.core + minutes.deep + minutes.asleep;
  return { start, end, segments, minutes, asleepMin, staged: minutes.rem + minutes.core + minutes.deep > 0 };
}

/** Clock time of day in minutes after 18:00 (so 23:30 and 00:30 compare the right way round). */
export function eveningMinutes(ms: number): number {
  const d = new Date(ms);
  return (((d.getHours() - 18 + 24) % 24) * 60) + d.getMinutes();
}

/**
 * How last night's bedtime compares with your usual one: the median of up to 14 earlier nights (minutes after 18:00).
 * Regular bed and wake times go with better sleep and recovery, so the gap is worth seeing.
 */
export function bedtimeShift(tonight: number, earlier: number[]): number | null {
  const xs = earlier.filter((x) => Number.isFinite(x)).slice(-14);
  if (xs.length < 5) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  const med = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  return Math.round(tonight - med);
}

/** Minutes after midnight of a clock time. */
export function clockMinutes(ms: number): number {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
}

/**
 * Bedtime for tonight: your usual wake time (median of up to 14 recent wake-ups, at least 5) minus the sleep goal
 * and the time it takes to fall asleep (about 15 min for most adults). Minutes after midnight, or null.
 */
export function bedtimeTarget(wakes: number[], goalH: number, fallAsleepMin = 15): { bed: number; wake: number } | null {
  const xs = wakes.filter((x) => Number.isFinite(x)).slice(-14);
  if (xs.length < 5) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  const wake = Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
  const bed = (((wake - goalH * 60 - fallAsleepMin) % 1440) + 1440) % 1440;
  return { bed: Math.round(bed / 5) * 5 % 1440, wake };
}
