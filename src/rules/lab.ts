// Stats lab: two numbers day by day, session by session or week by week, with a delay, and the search for links that
// also hold in weeks it did not search. Pure functions: no database, no clock.
import { linFit } from './trendline';
import { weekStart } from './stats';
import { weekly, type P, type Topic } from './metrics';
import { addDays } from '../lib/dates';

/** `morning`: read when you wake up (the night before it, the scale, soreness). `day`: what happens during the day. */
export type When = 'morning' | 'day';
export interface LabSeries {
  key: string; topic: Topic; label: string; unit: string; fmt: (v: number) => string; pts: P[]; when: When;
  /** How "higher" and "lower" read in a sentence: "longer sleep", "shorter sleep". */ more: string; less: string;
  /** Numbers of one family are tied by arithmetic or measure the same thing, so the search never pairs them. */ fams: string[];
  /** Yes/no numbers (1 or 0). */ yesNo?: boolean;
  /** Read once per lifting session. */ session?: boolean;
  /** Left out of the search (still there to compare by hand). */ noSearch?: boolean;
}
export type Unit = 'day' | 'session' | 'week';
export interface Row { date: string; a: number; b: number }

const avg = (xs: number[]) => xs.reduce((n, x) => n + x, 0) / xs.length;
const DAY = 864e5;

/** The delays that make sense: what you do in a day is first seen the next morning. */
export function lagsFor(a: When, b: When, unit: Unit): { lag: number; label: string }[] {
  if (unit === 'week') return [{ lag: 0, label: 'Same week' }, { lag: 1, label: 'Next week' }];
  if (unit === 'session') return [{ lag: 0, label: 'Same session' }, { lag: 1, label: 'Next session' }, { lag: 2, label: '2 sessions on' }];
  if (b === 'morning') return a === 'day'
    ? [{ lag: 1, label: 'Next morning' }, { lag: 2, label: '2 mornings on' }]
    : [{ lag: 0, label: 'Same morning' }, { lag: 1, label: 'Next morning' }, { lag: 2, label: '2 mornings on' }];
  return [{ lag: 0, label: a === 'morning' ? 'That day' : 'Same day' }, { lag: 1, label: 'Next day' }, { lag: 2, label: '2 days on' }];
}

/** Pairs the first number on a day with the second one `lag` days (sessions, weeks) later. */
export function pairUp(a: P[], b: P[], o: { unit: Unit; lag: number; /** Dates that may be used. */ keep?: (date: string) => boolean; /** Dates of the sessions to read, for `session`. */ sessions?: string[]; /** Leave out the week in progress. */ today?: string }): Row[] {
  if (o.unit === 'week') {
    const x = weekly(a), y = weekly(b), now = o.today ? weekStart(o.today) : '9999';
    return [...x.keys()].filter((w) => addDays(w, 7 * o.lag) < now && y.has(addDays(w, 7 * o.lag))).sort().map((w) => ({ date: w, a: x.get(w)!, b: y.get(addDays(w, 7 * o.lag))! }));
  }
  const y = new Map(b.map((p) => [p.date, p.y])), ok = o.keep ?? (() => true);
  if (o.unit === 'session') {
    const x = new Map(a.map((p) => [p.date, p.y])), ds = [...new Set(o.sessions ?? [])].filter(ok).sort();
    return ds.flatMap((d, i) => { const e = ds[i + o.lag]; return e && x.has(d) && y.has(e) ? [{ date: d, a: x.get(d)!, b: y.get(e)! }] : []; });
  }
  return [...a].sort((p, q) => p.date.localeCompare(q.date)).flatMap((p) => { const e = addDays(p.date, o.lag); return ok(p.date) && ok(e) && y.has(e) ? [{ date: p.date, a: p.y, b: y.get(e)! }] : []; });
}

/** Two-week blocks counted from a fixed Monday, so a date always falls in the same block. */
export const blockOf = (date: string, days = 14) => Math.floor((Date.parse(date + 'T00:00:00Z') - Date.UTC(2024, 0, 1)) / DAY / days);
/** The search looks at every second block; the ones between are only used to check. */
export const isSearch = (date: string) => blockOf(date) % 2 === 0;
const MIN_BLOCK = 3;

const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Average of each block without its wild values (far outside the usual spread), which would shift every other day of it. */
function levels(blocks: number[][]): number[] {
  const mid = blocks.map(med), far = 7 * med(blocks.flatMap((xs, i) => xs.map((x) => Math.abs(x - mid[i]))));
  return blocks.map((xs, i) => avg(far ? xs.filter((x) => Math.abs(x - mid[i]) <= far) : xs));
}

/** Takes slow trends out: each value against the average of its own block (blocks with under 3 rows are left out). */
function within(rows: Row[], days: number): { rows: (Row & { ra: number; rb: number })[]; blocks: number } {
  const by = new Map<number, Row[]>();
  for (const r of rows) { const k = blockOf(r.date, days); (by.get(k) ?? by.set(k, []).get(k)!).push(r); }
  const kept = [...by.values()].filter((rs) => rs.length >= MIN_BLOCK);
  if (!kept.length) return { rows: [], blocks: 0 };
  const la = levels(kept.map((rs) => rs.map((r) => r.a))), lb = levels(kept.map((rs) => rs.map((r) => r.b)));
  const out = kept.flatMap((rs, i) => rs.map((r) => ({ ...r, ra: r.a - la[i], rb: r.b - lb[i] })));
  return { rows: out.sort((p, q) => p.date.localeCompare(q.date)), blocks: kept.length };
}

/** Ranks with ties averaged, centred on 0: one odd day cannot make a link by itself. */
function ranks(xs: number[]): number[] {
  const o = xs.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]), r = new Array<number>(xs.length), mid = (xs.length - 1) / 2;
  for (let i = 0; i < o.length;) { let j = i; while (j + 1 < o.length && o[j + 1][0] - o[i][0] < 1e-9) j++; for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2 - mid; i = j + 1; }
  return r;
}
const cos = (x: number[], y: number[]) => { let xy = 0, xx = 0, yy = 0; for (let i = 0; i < x.length; i++) { xy += x[i] * y[i]; xx += x[i] ** 2; yy += y[i] ** 2; } return xx && yy ? xy / Math.sqrt(xx * yy) : 0; };
/** How much a day looks like the day before it. */
const carry = (x: number[]) => (x.length < 3 ? 0 : cos(x.slice(1), x.slice(0, -1)));
/** Share of a normal distribution above z. */
export function tail(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989422804 * Math.exp((-z * z) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? p : 1 - p;
}

export interface Link {
  /** Rows used. */ n: number;
  /** −1 to +1, on ranks. */ r: number;
  /** 95% range of r. */ lo: number; hi: number;
  /** r in standard errors; days that resemble the day before count for less. */ z: number;
  /** Independent rows' worth of information. */ df: number;
}
function link(ra: number[], rb: number[], lost: number): Link | null {
  const n = ra.length, x = ranks(ra), y = ranks(rb);
  if (n < 5 || new Set(ra).size < 2 || new Set(rb).size < 2) return null;
  const r = cos(x, y), c = Math.max(0, Math.min(0.9, carry(x) * carry(y)));
  const df = n * ((1 - c) / (1 + c)) - lost;
  if (df < 5) return null;
  const f = Math.atanh(Math.max(-0.999, Math.min(0.999, r))), se = 1 / Math.sqrt(df - 2);
  return { n, r, lo: Math.tanh(f - 1.96 * se), hi: Math.tanh(f + 1.96 * se), z: f / se, df };
}

export interface Group { label: 'least' | 'middle' | 'most' | 'no' | 'yes'; n: number; /** Average of the first number. */ a: number; /** The second number against its usual level. */ d: number }
export interface Analysis { rows: (Row & { ra: number; rb: number })[]; link: Link | null; groups: Group[]; /** What the numbers allow you to say. */ says: 'up' | 'down' | 'none' | 'few' }
export const LAB_MIN = 12;

/** Everything Compare shows about one pair. `detrend` compares each value with its own weeks instead of the whole range. */
export function analyse(rows: Row[], o: { unit: Unit; detrend: boolean; yesNo?: boolean }): Analysis {
  let used: Analysis['rows'], lost = 1;
  if (o.detrend && o.unit !== 'week') {
    // Few rows a block (one kind of session): four-week blocks, or a third of the rows would go on the averages.
    const two = within(rows, 14), w = two.rows.length >= two.blocks * 5 && two.rows.length >= rows.length * 0.8 ? two : within(rows, 28);
    used = w.rows; lost = Math.max(1, w.blocks);
  } else {
    const fa = o.detrend ? linFit(rows.map((r) => ({ date: r.date, y: r.a }))) : null, fb = o.detrend ? linFit(rows.map((r) => ({ date: r.date, y: r.b }))) : null;
    const ma = rows.length ? avg(rows.map((r) => r.a)) : 0, mb = rows.length ? avg(rows.map((r) => r.b)) : 0;
    used = rows.map((r) => ({ ...r, ra: r.a - (fa ? fa.at(r.date) : ma), rb: r.b - (fb ? fb.at(r.date) : mb) }));
    lost = o.detrend ? 2 : 1;
  }
  const l = used.length >= (o.unit === 'week' ? 6 : LAB_MIN) ? link(used.map((r) => r.ra), used.map((r) => r.rb), lost) : null;
  return { rows: used, link: l, groups: groupsOf(used, !!o.yesNo), says: !l ? 'few' : l.lo > 0 ? 'up' : l.hi < 0 ? 'down' : 'none' };
}

/** The second number after a low, middle and high first number (or after no and yes), against its usual level. */
export function groupsOf(rows: Analysis['rows'], yesNo: boolean): Group[] {
  const g = (label: Group['label'], xs: typeof rows): Group[] => (xs.length ? [{ label, n: xs.length, a: avg(xs.map((r) => r.a)), d: avg(xs.map((r) => r.rb)) }] : []);
  if (yesNo) return [...g('no', rows.filter((r) => r.a < 0.5)), ...g('yes', rows.filter((r) => r.a >= 0.5))];
  if (rows.length < 9) return [];
  const s = [...rows].sort((p, q) => p.ra - q.ra), k = Math.round(s.length / 3);
  return [...g('least', s.slice(0, k)), ...g('middle', s.slice(k, s.length - k)), ...g('most', s.slice(s.length - k))];
}

// ---------------------------------------------------------------- the search
/** Search weeks: a pair is worth checking under this chance of a fluke (two-sided). */
const SEARCH_P = 0.01;
/** Check weeks: the chance that anything at all is called proven by luck, shared out over the pairs being checked. */
const CHECK_P = 0.01;
const SHOW_MAYBE = 6;
/** Beyond this it is not worth counting weeks. */
const MAX_WEEKS = 52;

export interface Found {
  a: string; b: string; lag: number; state: 'held' | 'maybe';
  /** Over all weeks, search and check together. */ all: Link; search: Link; check: Link | null; groups: Group[];
  /** Weeks until the check could settle it if the link is as strong as it looks; null when too weak to say. */ weeks: number | null;
}
export interface Search { found: Found[]; /** Pairs with enough data to search. */ pairs: number; /** Looked promising, then failed in the check weeks or turned out too weak to settle. */ failed: number; from: string | null; to: string }

const tied = (a: LabSeries, b: LabSeries) => a.key === b.key || a.fams.some((f) => b.fams.includes(f));

/** All pairs worth asking about: every number against every later one, at its two shortest delays. */
export function pairsOf(ss: LabSeries[]): { a: LabSeries; b: LabSeries; lag: number }[] {
  const xs = ss.filter((s) => !s.noSearch);
  return xs.flatMap((a, i) => xs.flatMap((b, j) => {
    if (tied(a, b) || b.yesNo) return []; // a yes/no number is a choice or an event: it is only looked at as a cause
    return lagsFor(a.when, b.when, 'day').slice(0, 2).filter(({ lag }) => !(lag === 0 && a.when === b.when && !a.yesNo && i > j)).map(({ lag }) => ({ a, b, lag }));
  }));
}

/** Searches full weeks before `today`'s week, so the list changes once a week and not with every glance. */
export function findLinks(ss: LabSeries[], today: string, keep?: (date: string) => boolean): Search {
  const end = weekStart(today), before = (d: string) => d < end && (keep ? keep(d) : true);
  let pairs = 0, failed = 0, from: string | null = null;
  const hits: { a: LabSeries; b: LabSeries; lag: number; rows: Row[]; search: Link }[] = [];
  const run = (rows: Row[]) => { const w = within(rows, 14); return link(w.rows.map((r) => r.ra), w.rows.map((r) => r.rb), w.blocks); };
  const enough = (rows: Row[], a: LabSeries) => rows.length >= LAB_MIN && (!a.yesNo || [0, 1].every((v) => rows.filter((r) => (r.a >= 0.5 ? 1 : 0) === v).length >= 4));
  for (const p of pairsOf(ss)) {
    const rows = pairUp(p.a.pts, p.b.pts, { unit: 'day', lag: p.lag, keep: before }), half = rows.filter((r) => isSearch(r.date));
    if (!enough(half, p.a)) continue;
    const search = run(half);
    if (!search) continue;
    pairs++;
    if (!from || rows[0].date < from) from = rows[0].date;
    if (2 * tail(Math.abs(search.z)) < SEARCH_P) hits.push({ ...p, rows, search });
  }
  const found: Found[] = [];
  const need = zOf(CHECK_P / Math.max(1, hits.length));
  for (const h of hits) {
    const half = h.rows.filter((r) => !isSearch(r.date)), check = enough(half, h.a) ? run(half) : null;
    const w = within(h.rows, 14), all = link(w.rows.map((r) => r.ra), w.rows.map((r) => r.rb), w.blocks);
    if (!all) continue;
    const s = Math.sign(h.search.r), held = !!check && s * check.z >= need;
    // Failed: the check weeks point the other way, or are precise enough to rule out half of what the search saw.
    if (!held && check && (s * check.z < 0 || s * (s > 0 ? check.hi : check.lo) < Math.abs(h.search.r) / 2)) { failed++; continue; }
    const perWeek = half.length / Math.max(1, new Set(half.map((r) => weekStart(r.date))).size);
    const guess = Math.abs(check ? check.r : h.search.r / 2), wantDf = (need / Math.atanh(Math.min(0.95, Math.max(0.05, guess)))) ** 2 + 2;
    const weeks = Math.ceil((2 * Math.max(0, wantDf - (check?.df ?? 0))) / Math.max(1, perWeek - 0.5));
    // Too weak to settle within a year of checking: not worth your attention.
    if (!held && check && weeks > MAX_WEEKS) { failed++; continue; }
    found.push({ a: h.a.key, b: h.b.key, lag: h.lag, state: held ? 'held' : 'maybe', all, search: h.search, check, groups: groupsOf(w.rows, !!h.a.yesNo), weeks: held ? 0 : weeks <= MAX_WEEKS ? Math.max(1, weeks) : null });
  }
  const strong = (x: Found) => Math.abs(x.all.z);
  const held = found.filter((x) => x.state === 'held').sort((p, q) => strong(q) - strong(p));
  const maybe = found.filter((x) => x.state === 'maybe').sort((p, q) => strong(q) - strong(p)).slice(0, SHOW_MAYBE);
  return { found: [...held, ...maybe], pairs, failed, from, to: addDays(end, -1) };
}
/** z with `p` of a normal distribution above it. */
function zOf(p: number): number { let lo = 0, hi = 8; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (tail(m) > p) lo = m; else hi = m; } return hi; }

/** "Longer sleep, higher HRV next morning". */
export function sentence(a: LabSeries, b: LabSeries, r: number, lagLabel: string): string {
  const t = `${a.more}, ${r > 0 ? b.more : b.less} ${lagLabel.toLowerCase()}`;
  return t[0].toUpperCase() + t.slice(1);
}

// ---------------------------------------------------------------- your dashboards
export interface Filter { /** Session kinds; empty = every day. */ types: string[]; noParty?: boolean; noTrips?: boolean }
export interface CompareSetup { a: string; b: string; unit: Unit; lag: number; f: Filter; detrend: boolean }
export type Card = { id: string; k: 'num' | 'chart'; m: string } | ({ id: string; k: 'cmp' } & CompareSetup);
export interface Board { id: string; name: string; /** Range of its numbers and charts, days. */ days: number; cards: Card[] }

export function moveBy<T>(xs: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (i < 0 || j < 0 || j >= xs.length) return xs;
  const out = [...xs]; [out[i], out[j]] = [out[j], out[i]];
  return out;
}
