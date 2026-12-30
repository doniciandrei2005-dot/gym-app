// What the app works out on its other screens, for the Claude coach (coach_snapshots.data.views): Progress numbers,
// the stats lab's links, the game, vitamins and minerals, what cardio costs each muscle, session strain, last night's
// sleep stages, the program lab's reading of you and the year so far. Each part is best effort: one that fails is
// left out, so the rest still reaches the coach. Read-only: nothing here writes.
import type { Settings } from '../config/defaults';
import type { TrainingData } from './training';
import type { BodyData } from './body';
import type { FoodData } from './food';
import type { BodyLog } from './bodylog';
import { loadHr } from './bodylog';
import { buildMetrics } from './metrics';
import { loadWorkouts, loadRestHr, sessionStrains } from './strain';
import { gameFrom } from './game';
import { loadMicros, weekOf } from './micros';
import { cardioCost } from './model';
import { cardioPlanFor } from './cardioplan';
import { loadNight } from './sleep';
import { buildNight } from '../rules/sleep';
import { yearReport } from './report';
import { labInputs } from './programlab';
import { buildLab, labRows, loadLabHistory, starterBoards } from './lab';
import { analyse, findLinks, sentence, lagsFor } from '../rules/lab';
import { addDays } from '../lib/dates';
import { weekStart } from '../rules/stats';
import { breathe } from '../lib/breathe';
import { mark } from '../lib/guard';

const r1 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const part = <T>(f: () => T): T | null => { try { return f(); } catch { return null; } };
const later = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };

export interface CoachViews { madeAt: string; [part: string]: unknown }

/** Worked out again at most every 15 minutes (the stats lab's search takes a moment on a phone). */
let kept: { at: number; today: string; v: CoachViews } | null = null;
export async function coachViews(s: Settings, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null, today: string, now = Date.now()): Promise<CoachViews> {
  if (kept && kept.today === today && now - kept.at < 15 * 60_000) return kept.v;
  const v = await workOut(s, t, b, f, log, today);
  kept = { at: now, today, v };
  return v;
}

async function workOut(s: Settings, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null, today: string): Promise<CoachViews> {
  const since30 = addDays(today, -30);
  const [workouts, hr, restHr, micro, night, hist] = await Promise.all([
    later(loadWorkouts(addDays(weekStart(today), -7 * 26))), later(loadHr(since30)), later(loadRestHr(since30)),
    later(loadMicros()), later(loadNight(today)), later(loadLabHistory()),
  ]);
  const ready = log?.ready ? log : null;
  const strains = part(() => sessionStrains(t, hr ?? [], s.profile.birthYear, { workouts: (workouts ?? []).filter((w) => w.start_at >= since30), restHr: restHr ?? [], sex: s.profile.sex })) ?? new Map();
  const out: CoachViews = { madeAt: new Date().toISOString() };

  // Progress: every number the Stats screen charts, its latest value, the change over 4 weeks and its points.
  await breathe(); mark('coach numbers: stats numbers');
  out.progress = part(() => buildMetrics({ s, t, b, log: ready, f, workouts: workouts ?? [], strains, today }).map((m) => {
    const last = m.pts.at(-1), before = [...m.pts].reverse().find((p) => p.date <= addDays(last!.date, -28));
    return { key: m.key, topic: m.topic, section: m.section, label: m.label, unit: m.unit, better: m.good === 1 ? 'up' : m.good === -1 ? 'down' : 'neither',
      weeklySums: !!m.bars, hint: m.hint, latest: last ? { date: last.date, value: r1(last.y) } : null,
      change4w: last && before ? r1(last.y - before.y) : null, points: m.pts.slice(-60).map((p) => [p.date, r1(p.y)]) };
  }));

  // Stats lab: the links that held up (or may), and each comparison on your dashboards with its result.
  await breathe(); mark('coach numbers: stats lab');
  const lab = part(() => buildLab({ s, t, b, log: ready, f, h: hist, today }));
  if (lab) {
    const byKey = new Map(lab.series.map((x) => [x.key, x]));
    await breathe(); mark('coach numbers: stats links');
    out.statsLab = part(() => {
      const res = findLinks(lab.series, today);
      const links = res.found.map((x) => {
        const a = byKey.get(x.a)!, bb = byKey.get(x.b)!;
        const lag = lagsFor(a.when, bb.when, 'day').find((l) => l.lag === x.lag) ?? { label: `${x.lag} days on` };
        return { says: sentence(a, bb, x.all.r, lag.label), state: x.state, a: a.label, b: bb.label, lag: x.lag, r: r1(x.all.r), range: [r1(x.all.lo), r1(x.all.hi)], n: x.all.n, weeksToSettle: x.weeks };
      });
      const boards = (s.lab?.boards ?? starterBoards(t)).map((bd) => ({ name: bd.name, days: bd.days, cards: bd.cards.map((c) => {
        if (c.k !== 'cmp') return { kind: c.k, metric: c.m };
        const a = byKey.get(c.a), bb = byKey.get(c.b);
        const an = part(() => analyse(labRows(lab, c), { unit: c.unit, detrend: c.detrend, yesNo: a?.yesNo }));
        return { kind: 'compare', a: a?.label ?? c.a, b: bb?.label ?? c.b, unit: c.unit, lag: c.lag, filter: c.f, detrend: c.detrend,
          says: an?.says ?? null, r: r1(an?.link?.r), range: an?.link ? [r1(an.link.lo), r1(an.link.hi)] : null, n: an?.link?.n ?? an?.rows.length ?? 0 };
      }) }));
      return { history: hist ? 'full' : 'short (only what the phone keeps)', series: lab.series.map((x) => ({ key: x.key, topic: x.topic, label: x.label, unit: x.unit, days: x.pts.length })),
        links, pairsSearched: res.pairs, failedChecks: res.failed, from: res.from, boards };
    });
  }

  // The game: level, XP, streak, shields, this week's quests and the badges.
  await breathe(); mark('coach numbers: game');
  out.game = s.game.enabled === false ? { off: true } : part(() => {
    const g = gameFrom(s, t, b, f, ready);
    const wk = g.weeks.find((w) => w.current) ?? g.weeks.at(-1);
    return { level: g.level, streakWeeks: g.streak, bestStreak: g.bestStreak, shields: g.shields,
      thisWeek: wk ? { start: wk.start, onPlan: wk.onPlan, planned: wk.planned, xp: wk.xp, quests: wk.quests.map((q) => ({ label: q.label, value: q.value, target: q.target, done: q.done })) } : null,
      lastWeeks: g.weeks.slice(-8).map((w) => ({ start: w.start, onPlan: w.onPlan, xp: w.xp })),
      badges: g.badges.map((x) => ({ title: x.title, group: x.group, need: x.need, won: x.date, progress: x.progress })) };
  });

  // Vitamins, minerals and oils: the last whole logged days against your reference values.
  await breathe(); mark('coach numbers: vitamins');
  if (micro && f) out.micros = part(() => {
    const w = weekOf(micro, f, s, today, today);
    const line = (l: (typeof w.lines)[number]) => ({ key: l.def.key, name: l.def.label, unit: l.def.unit, group: l.def.group, perDay: r1(l.value), target: r1(l.target), pct: l.pct === null ? null : Math.round(l.pct * 100), max: l.max, status: l.status, estimatedPct: Math.round(l.est * 100) });
    return { days: w.days, covered: w.covered, known: w.known, low: w.low.map((l) => l.def.label), near: w.near.map((l) => l.def.label), high: w.high.map((l) => l.def.label), lines: w.lines.map(line) };
  });

  // Cardio: what it costs each of your muscles (learned from your lifts), sessions after cardio, and this week's plan.
  await breathe(); mark('coach numbers: cardio');
  out.cardio = part(() => {
    const c = cardioCost(t, ready?.cardio ?? [], s);
    const plan = part(() => cardioPlanFor(s, t, b, ready));
    return { costPerMuscle: c.learned.map((l) => ({ muscle: l.muscle, factor: r1(l.factor), sessionsAfterCardio: l.after, without: l.without, strengthDiffPct: r1(l.diff), ownShare: r1(l.own) })),
      liftsAfterCardio: c.rows.slice(-20).map((x) => ({ date: x.date, muscle: x.muscle, cardioLeft: r1(x.left), strengthVsUsualPct: r1(x.strength) })),
      thisWeek: plan ? { goal: plan.goal, done: plan.done, planned: plan.days, today: plan.today, text: plan.text } : null };
  });

  // Strain of each lifting session from the Watch's heart rate (factor 1 = your usual per set).
  out.sessionStrain = strains.size ? [...strains].map(([id, x]) => ({ date: t.sessions.find((y) => y.id === id)?.date ?? null, dayType: t.sessions.find((y) => y.id === id)?.day_type ?? null, strain: r1(x.strain), perSet: x.perSet, factor: r1(x.factor) }))
    .sort((p, q) => String(p.date).localeCompare(String(q.date))) : [];

  // Last night's sleep stages.
  out.lastNight = night ? part(() => {
    const n = buildNight(night);
    return n ? { asleepFrom: new Date(n.start).toISOString(), awake: new Date(n.end).toISOString(), asleepMin: n.asleepMin, minutesPerStage: n.minutes } : null;
  }) : null;

  // The program lab's reading of you: pace, minutes a set, recovery speed per muscle, lagging and stuck muscles, what hurts.
  await breathe(); mark('coach numbers: program lab');
  out.programLab = part(() => {
    const x = labInputs(t, s, b, ready, today);
    return { sessionsPerWeek: x.perWeek, minutesPerSet: x.perSetMin, fromYourSessions: x.ownPace, recoverySpeedPerMuscle: Object.fromEntries(Object.entries(x.scales ?? {}).map(([m, v]) => [m, r1(v)])),
      lagging: x.lagging, ahead: x.ahead, stuckWhenFresh: x.stuckFresh, stuckWhenTired: x.stuckTired, hurtingMuscles: x.hurting, hurtingLifts: x.hurtLifts };
  });

  // The year so far, like the report screen.
  await breathe(); mark('coach numbers: year');
  out.year = part(() => yearReport(today.slice(0, 4), today, t, b, f, ready, s));
  return out;
}
