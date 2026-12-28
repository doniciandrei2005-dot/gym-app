// What cardio costs your muscles (0.77.0): sets per muscle from time × intensity × the machine's muscles, how fast that
// clears, and a factor per muscle learned from your own lifts after cardio. Pure functions; times are ms.
//
// Sources (read 28 Dec 2026)
// - Muscle by muscle: 4 and 8 h after cardio lifters did fewer leg press reps, at 24 h as many as without it, and the loss
//   was in the muscles the cardio used (PMID 14636098).
// - Size: strength in the front of the thigh falls about 8-13% right after, and one study still found 6% after 6 h.
//   Cycling costs it more than running (effect 0.79 against 0.28), over 30 min more than under (1.02 against 0.59)
//   (Markov 2022, PMC9124655).
// - Running clears slower: 8.1% weaker after six 800 m repeats, 3.2% still after 24 h (Riazati 2022, PMC9201250).
// - Muscles, bike and walking: muscle activity from Bouillon 2016 (PMC4827362). Steep walking works the glutes 15-24% and
//   the hamstrings 7-11% more than jogging at the same oxygen use (Krieger 2025, PMC12510700).
// - Intensity: Banister's training impulse (see strain.ts), so hard minutes count far more than easy ones.
// The shares of the other machines, SETS_PER_POINT and the walking cost are my own estimates.
import { FORMATS, isHardKind, isMaxTest } from './cardio';
import { share } from './cardiofit';
import { typeOf, type TypeKey } from './cardiotypes';
import { cardioDepth, hoursNeeded, recovered, WINDOW_HOURS, type FreshSession } from './freshness';

export interface LoadRow {
  date?: string; kind: string; minutes: number | null; modality?: string | null; note?: string | null;
  hr_avg?: number | null; hr_peak?: number | null; intervals?: { peak_hr: number | null }[];
  details?: { incline?: number; target?: number } | null; started_at?: string | null; ended_at?: string | null;
}
export interface LoadCtx { max: number | null; rest: number; sex: 'male' | 'female'; /** Intervals of a full 4x4. */ intervals?: number; /** Learned factor per muscle, 1 = like the studies. */ factors?: Record<string, number> }
export const PLAIN: LoadCtx = { max: null, rest: 60, sex: 'male' };

/** Points to working sets: a full 4x4 on the bike (about 55 points) is six sets over your legs, as before 0.77. */
export const SETS_PER_POINT = 0.11;
/** Less than this on a muscle is not worth counting (an everyday walk). */
export const MIN_SETS = 0.25;

/** Share of the work per muscle (adds up to 1), and `clock`: how long it takes to clear against the same sets lifted. */
export const MACHINE: Record<TypeKey, { muscles: [string, number][]; clock: number }> = {
  bike: { muscles: [['quads', 0.5], ['glutes', 0.25], ['calves', 0.15], ['hamstrings', 0.1]], clock: 0.6 },
  run: { muscles: [['calves', 0.4], ['quads', 0.2], ['hamstrings', 0.2], ['glutes', 0.2]], clock: 1 },
  walk: { muscles: [['calves', 0.35], ['glutes', 0.25], ['hamstrings', 0.2], ['quads', 0.2]], clock: 0.6 },
  stairs: { muscles: [['quads', 0.35], ['glutes', 0.35], ['calves', 0.2], ['hamstrings', 0.1]], clock: 0.6 },
  elliptical: { muscles: [['quads', 0.4], ['glutes', 0.25], ['calves', 0.2], ['hamstrings', 0.15]], clock: 0.6 },
  row: { muscles: [['quads', 0.3], ['upper_back', 0.3], ['glutes', 0.15], ['lats', 0.15], ['lower_back', 0.1]], clock: 0.6 },
  ski: { muscles: [['lats', 0.5], ['abs', 0.25], ['triceps', 0.25]], clock: 0.6 },
  swim: { muscles: [['lats', 0.6], ['front_delts', 0.2], ['triceps', 0.2]], clock: 0.6 },
  rope: { muscles: [['calves', 0.8], ['quads', 0.2]], clock: 1 },
  other: { muscles: [['quads', 0.5], ['glutes', 0.25], ['calves', 0.15], ['hamstrings', 0.1]], clock: 0.6 },
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const isWalk = (c: LoadRow) => c.modality === 'walk' || (!c.modality && /walk|hik/i.test(c.note ?? ''));
export const machineOf = (c: LoadRow): TypeKey => (isWalk(c) ? 'walk' : typeOf(c.modality).key);

/** Share of the heart-rate range assumed for the hard minutes when no heart rate was measured. Short bursts lag behind. */
const HARD_SHARE: Record<string, number> = { '4x4': 0.8, one: 0.8, ten: 0.75, eight: 0.75, short: 0.8 };
const EASY_SHARE = 0.45;
/** Whole session, no heart rate. */
const GUESS: Record<string, number> = { sprint: 0.6, easy: 0.3, other: 0.4 };

/**
 * Banister points. Intervals are counted as hard and easy minutes, because an average hides the hard ones: hard minutes
 * at their peaks (a little under, heart rate climbs into them), the rest at what is left of the average.
 */
export function loadPoints(c: LoadRow, x: LoadCtx): number {
  if (c.kind === 'check') return 0; // part of the ride around it
  const max = x.max ?? 190, [a, k] = x.sex === 'female' ? [0.86, 1.67] : [0.64, 1.92];
  const pts = (min: number, s: number) => min * s * a * Math.exp(k * s);
  const avg = c.hr_avg ? share(c.hr_avg, max, x.rest) : null;
  if (!isHardKind(c.kind)) {
    if (isMaxTest(c as { kind: string })) return pts(c.minutes ?? 0, Math.max(avg ?? 0, 0.6));
    return pts(c.minutes ?? 0, avg ?? GUESS[c.kind] ?? 0.4);
  }
  const f = FORMATS[c.kind], n = c.intervals?.length || (c.kind === '4x4' ? x.intervals ?? f.n : f.n);
  const total = c.minutes ?? n * (f.hardMin + f.easyMin) + 10;
  const hardMin = Math.min(total, n * f.hardMin), easyMin = total - hardMin;
  const peaks = (c.intervals ?? []).map((i) => i.peak_hr).filter((p): p is number => !!p);
  const peak = peaks.length ? mean(peaks) : c.hr_peak ?? null;
  const hard = peak ? clamp(share(peak, max, x.rest) * 0.93, 0.5, 1) : HARD_SHARE[c.kind];
  const easy = avg !== null && easyMin > 0 ? clamp((avg * total - hard * hardMin) / easyMin, 0.2, hard) : EASY_SHARE;
  return pts(hardMin, hard) + pts(easyMin, easy);
}

/** Muscles of this session: uphill moves work from the quads and calves to the glutes and hamstrings. */
function musclesOf(c: LoadRow): [string, number][] {
  const key = machineOf(c), base = MACHINE[key].muscles;
  if (key !== 'walk' && key !== 'run') return base;
  const up = Math.min(1, inclineOf(c) / 20);
  const w = base.map(([m, s]): [string, number] => [m, s * (1 + up * (m === 'glutes' ? 0.2 : m === 'hamstrings' ? 0.1 : 0))]);
  const sum = w.reduce((n, [, s]) => n + s, 0);
  return w.map(([m, s]) => [m, s / sum]);
}
const inclineOf = (c: LoadRow) => Math.max(0, c.details?.incline ?? (isHardKind(c.kind) && machineOf(c) === 'walk' ? c.details?.target ?? 10 : 0));
/** Flat walking is what your legs do all day, so it costs less than its heart rate says; at 10% it counts in full. */
const costOf = (c: LoadRow) => (machineOf(c) === 'walk' ? 0.4 + 0.6 * Math.min(1, inclineOf(c) / 10) : 1);

/** Working sets this session costs each muscle, biggest first. Empty when it is too light to matter. */
export function cardioSets(c: LoadRow, x: LoadCtx = PLAIN): [string, number][] {
  const sets = loadPoints(c, x) * SETS_PER_POINT * costOf(c);
  return musclesOf(c).map(([m, s]): [string, number] => [m, sets * s]).filter(([, n]) => n >= MIN_SETS)
    .map(([m, n]): [string, number] => [m, Math.round(n * (x.factors?.[m] ?? 1) * 100) / 100]).sort((p, q) => q[1] - p[1]);
}

export const cardioEnd = (c: LoadRow): number => (c.ended_at ? Date.parse(c.ended_at) : c.started_at ? Date.parse(c.started_at) + (c.minutes ?? 30) * 60000 : Date.parse(`${c.date}T19:00:00`));

/** The session for the recovery model; null when it costs nothing. */
export function cardioFresh(c: LoadRow, x: LoadCtx = PLAIN): FreshSession | null {
  const loads = cardioSets(c, x);
  return loads.length ? { endedAt: cardioEnd(c), sets: [], loads: Object.fromEntries(loads), clock: MACHINE[machineOf(c)].clock } : null;
}

/** Tiredness still left (0-1) on a muscle `h` hours after `sets` sets of cardio. */
export const tiredLeft = (muscle: string, sets: number, h: number, clock: number, scale = 1) => cardioDepth(sets) * (1 - recovered(h, hoursNeeded(muscle, sets, scale) * clock));

/** Hours until a muscle is 90% recovered from this session alone. */
export function hoursTo90(muscle: string, sets: number, clock: number, scale = 1): number {
  const depth = cardioDepth(sets);
  return depth <= 0.1 ? 0 : (hoursNeeded(muscle, sets, scale) * clock * Math.log(depth / 0.1)) / 3;
}

/** Tiredness from cardio alone (0-1) on a muscle at a moment. */
export function cardioLeft(sessions: FreshSession[], muscle: string, at: number, scale = 1): number {
  let fresh = 1;
  for (const s of sessions) {
    const h = (at - s.endedAt) / 3600000, sets = s.loads?.[muscle];
    if (sets && h >= 0 && h <= WINDOW_HOURS) fresh *= 1 - tiredLeft(muscle, sets, h, s.clock ?? 1, scale);
  }
  return 1 - fresh;
}

// ---------------------------------------------------------------- learning from your lifts
/** Strength lost, in %, with a muscle completely tired from cardio, before your own data: right after cycling it is 8-13%. */
export const STUDY_LOSS = 12;
/** How far people are expected to differ from that (SD, %): my own guess. */
const SPREAD = 6;
/** From this much tiredness left, a lifting session tells something about cardio. */
export const COUNT_FROM = 0.05;

/** One lifting session for one muscle: tiredness left from cardio, and strength against your usual, in %. */
export interface AfterCardio { date: string; muscle: string; left: number; strength: number }
export interface CardioFactor { muscle: string; /** 1 = like the studies, 2 = costs you twice as much. */ factor: number; /** Sessions after cardio, and without. */ after: number; without: number;
  /** Average strength after cardio against without, %. */ diff: number | null; /** 0-1: how much of the factor is your own data. */ own: number; loss: number }

/**
 * How much cardio costs you per muscle: the strength of lifting sessions with cardio still in the muscle against those
 * without. Bayesian: it starts at the studies' loss and moves to yours as sessions add up; a session with more tiredness
 * left says more. Between half and twice the studies.
 */
export function learnCardio(rows: AfterCardio[]): CardioFactor[] {
  const out: CardioFactor[] = [];
  for (const muscle of [...new Set(rows.map((r) => r.muscle))]) {
    const xs = rows.filter((r) => r.muscle === muscle), none = xs.filter((r) => r.left < 0.03), after = xs.filter((r) => r.left >= COUNT_FROM);
    if (!after.length) continue;
    const base = mean(none.map((r) => r.strength));
    const sd = none.length >= 5 ? clamp(Math.sqrt(mean(none.map((r) => (r.strength - base) ** 2))), 2, 8) : 4;
    const ok = none.length >= 4;
    // The usual level is itself an average of a few sessions, so it adds its own doubt.
    const noise = sd ** 2 * (1 + (ok ? after.length / none.length : 0)), prior = noise / SPREAD ** 2;
    const xx = after.reduce((n, r) => n + r.left ** 2, 0), xy = after.reduce((n, r) => n + r.left * (base - r.strength), 0);
    const loss = ok ? (xy + prior * STUDY_LOSS) / (xx + prior) : STUDY_LOSS;
    out.push({ muscle, factor: Math.round(clamp(loss / STUDY_LOSS, 0.5, 2) * 100) / 100, after: after.length, without: none.length,
      diff: ok ? Math.round((mean(after.map((r) => r.strength)) - base) * 10) / 10 : null, own: ok ? xx / (xx + prior) : 0, loss: Math.round(loss * 10) / 10 });
  }
  return out.sort((a, b) => b.own - a.own || b.after - a.after);
}
