// Levels, XP, the weekly streak, quests, badges, exercise and muscle levels, and the monthly recap.
// The rules are in src/rules/game.ts: XP only for following the plan, never for doing more.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { useSettings } from '../lib/settings';
import { useTraining, bodyweightToday, type TrainingData } from '../data/training';
import { useBody } from '../data/body';
import { useFood } from '../data/food';
import { useBodyLog, siteValues, type BodyLog } from '../data/bodylog';
import { useGame, useNews } from '../data/game';
import type { BodyData } from '../data/body';
import { flagWeighIns, cleanAverage } from '../rules/weight';
import { Thumb } from './Photos';
import { byExercise } from '../data/stats';
import { levelFrom, muscleLevel, monthRecap, titleFor, chapters, xpByDay, type GameState, type Level, type Quest, type Badge } from '../rules/game';
import { series, change, muscleWeights } from '../rules/stats';
import { addDays, localDate, fmtDay } from '../lib/dates';
import { go } from '../lib/route';
import { Info, Loading } from './ui';

const n = (x: number) => x.toLocaleString('en-GB');

// ---------------------------------------------------------------- the bar

/**
 * XP bar: the level in a small pill, then a rounded bar in the app's accent colour.
 * With `from`, it fills up from there, filling and starting again once per level gained (the pill pops on a level-up).
 */
export function XpBar({ to, from, small, label }: { to: Level; from?: Level; small?: boolean; label?: string }) {
  const start = from ?? to;
  const [shown, setShown] = useState({ level: start.level, pct: pct(start), anim: false, pop: false });
  // With `from`, wait until the bar is on screen, so you see it fill.
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(!from);
  useEffect(() => {
    if (seen || !ref.current) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { threshold: 1 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!from || (from.level === to.level && from.into === to.into)) { setShown({ level: to.level, pct: pct(to), anim: false, pop: false }); return; }
    if (!seen) { setShown({ level: from.level, pct: pct(from), anim: false, pop: false }); return; }
    const steps: { level: number; pct: number; anim: boolean; pop: boolean; wait: number }[] = [];
    for (let l = from.level; l < to.level; l++) {
      steps.push({ level: l, pct: 100, anim: true, pop: false, wait: 1000 });
      steps.push({ level: l + 1, pct: 0, anim: false, pop: true, wait: 60 });
    }
    steps.push({ level: to.level, pct: pct(to), anim: true, pop: to.level > from.level, wait: 0 });
    const timers: number[] = [];
    let t = 450;
    for (const st of steps) { timers.push(window.setTimeout(() => setShown(st), t)); t += st.wait; }
    return () => timers.forEach(clearTimeout);
  }, [from?.level, from?.into, to.level, to.into, seen]);
  return (
    <div class={'xp' + (small ? ' small' : '')} ref={ref}>
      <span class={'xp-level' + (shown.pop ? ' pop' : '')} key={shown.level}>Lv {shown.level}</span>
      <div class="xp-bar" role="progressbar" aria-label={label ?? `Level ${to.level}`} aria-valuemin={0} aria-valuemax={to.need} aria-valuenow={to.into}>
        <span class={(shown.anim ? 'anim' : '') + (shown.pop ? ' glow' : '')} style={{ width: `${shown.pct}%` }} />
      </div>
    </div>
  );
}
const pct = (l: Level) => Math.max(0, Math.min(100, (l.into / Math.max(1, l.need)) * 100));

// ---------------------------------------------------------------- Today card

export function GameCard({ g }: { g: GameState }) {
  const today = localDate();
  const day = g.days.find((d) => d.date === today);
  const week = g.weeks[g.weeks.length - 1];
  const open = week ? week.quests.filter((q) => !q.done).length : 0;
  useEffect(() => { setIconBadge(open); }, [open]);
  return (
    <section class="card game-card" onClick={() => go('game')}>
      <News g={g} />
      <div class="card-head">
        <h2 class="card-title">Level {g.level.level} <span class="game-title">{titleFor(g.level.level).title}</span></h2>
        <span class="muted small">{n(g.level.into)} / {n(g.level.need)} XP</span>
      </div>
      <XpBar to={g.level} />
      <p class="game-sub">
        <span>{g.streak ? `${g.streak}-week streak` : 'No streak yet'}</span>
        <span>{day && day.xp ? `+${n(day.xp)} XP today` : 'No XP yet today'}</span>
      </p>
      {week && week.quests.length > 0 && <p class="muted small" style="margin:0.4rem 0 0">{week.quests.length - open} of {week.quests.length} quests done this week</p>}
    </section>
  );
}

function QuestList({ quests, compact }: { quests: Quest[]; compact?: boolean }) {
  return (
    <ul class={'quests' + (compact ? ' compact' : '')}>
      {quests.map((q) => (
        <li class={q.done ? 'done' : ''}>
          <span class="q-tick" aria-hidden="true">{q.done ? '✓' : ''}</span>
          <span class="q-text">{q.label}</span>
          <span class="q-count">{Math.min(q.value, q.target)}/{q.target}</span>
        </li>
      ))}
    </ul>
  );
}

/** Level-ups and new badges since last time, shown once. */
function News({ g }: { g: GameState }) {
  const news = useNews(g);
  if (!news.first && news.level === null && !news.badges.length) return null;
  const names = news.badges.map((id) => g.badges.find((b) => b.id === id)?.title).filter(Boolean);
  return (
    <div class="news" onClick={(e) => e.stopPropagation()}>
      <div class="news-glow" aria-hidden="true" />
      <strong>{news.first ? `You start at level ${g.level.level}` : news.level !== null ? `Level up! Level ${news.level}` : names.length === 1 ? 'New badge' : `${names.length} new badges`}</strong>
      <p class="small">{news.first ? `Worked out from everything you logged since ${fmtDay(g.start, false)}.` : names.join(', ')}</p>
      <button class="small-btn" onClick={news.dismiss}>Nice</button>
    </div>
  );
}

// ---------------------------------------------------------------- the Level screen

export function Game() {
  const s = useSettings();
  const [t] = useTraining(10 * 60_000);
  const [b] = useBody();
  const [f] = useFood();
  const [log] = useBodyLog();
  const g = useGame(s, t, b, f, log);
  if (!s || !t || !g) return <Loading err="" />;
  return <GameView g={g} s={s} t={t} b={b} log={log} />;
}

function GameView({ g, s, t, b, log }: { g: GameState; s: Settings; t: TrainingData; b: BodyData | null; log: BodyLog | null }) {
  const today = localDate();
  const day = g.days.find((d) => d.date === today);
  const week = g.weeks[g.weeks.length - 1];
  const last = g.weeks.length > 1 ? g.weeks[g.weeks.length - 2] : null;
  return (
    <>
      {!s.game.enabled && <div class="banner warn">The game is off: Today and sessions don't show it. XP still counts. Turn it on in Settings › Your numbers › Game.</div>}
      <section class="card game-card">
        <News g={g} />
        <div class="card-head"><h2 class="card-title">Level {g.level.level} <span class="game-title">{titleFor(g.level.level).title}</span></h2><span class="muted small">{n(g.total)} XP in all</span></div>
        <XpBar to={g.level} />
        <p class="game-sub"><span>{n(g.level.need - g.level.into)} XP to level {g.level.level + 1}</span>{titleFor(g.level.level).next && <span>"{titleFor(g.level.level).next![1]}" at level {titleFor(g.level.level).next![0]}</span>}</p>
        <div class="tiles">
          <div class="tile"><div class="tile-label">Streak</div><div class="tile-value">{g.streak}<small> wk</small></div><div class="tile-hint">best {g.bestStreak} · {g.shields.held} shield{g.shields.held === 1 ? '' : 's'}</div></div>
          <div class="tile"><div class="tile-label">Today</div><div class="tile-value">+{n(day?.xp ?? 0)}</div><div class="tile-hint">XP</div></div>
          <div class="tile"><div class="tile-label">This week</div><div class="tile-value">+{n(week?.xp ?? 0)}</div><div class="tile-hint">XP</div></div>
        </div>
      </section>

      {day && day.items.length > 0 && (
        <section class="card">
          <h2 class="card-title">Today's XP</h2>
          {day.items.map((i) => <div class="score-line"><div><span>{i.label}</span></div><strong class={'badge ' + (i.xp > 0 ? 'ok' : '')}>{i.xp > 0 ? `+${i.xp}` : '0'}</strong></div>)}
          {day.items.reduce((a, i) => a + i.xp, 0) > day.xp && <p class="note">Capped at {s.game.dailyCap} XP a day (check-ins and quests on top).</p>}
        </section>
      )}

      {week && (
        <section class="card">
          <div class="card-head"><h2 class="card-title">Quests this week</h2><span class="muted small">+{s.game.xp.quest} each, +{s.game.xp.allQuests} for all</span></div>
          <QuestList quests={week.quests} />
          <p class="hint">{week.onPlan ? 'This week is on plan: the streak goes on.' : `On plan = ${week.planned} sessions (rest days the app asks for count) and food on target on ${s.game.streak.foodDays} days. A week with ${s.game.streak.pauseDays}+ sick or away days pauses the streak.`}</p>
          <p class="hint">Streak shield: {g.shields.held ? `${g.shields.held} in hand. ` : ''}One more after {g.shields.every - g.shields.towardsNext} more week{g.shields.every - g.shields.towardsNext === 1 ? '' : 's'} on plan. A shield covers one missed week so the streak goes on.</p>
          <IconBadgeSetting />
          {last && !last.banked && last.quests.length > 0 && <p class="hint">Last week: {last.quests.filter((q) => q.done).length} of {last.quests.length} quests, {last.onPlan === true ? 'on plan' : last.onPlan === null ? 'paused' : 'not on plan'}.</p>}
        </section>
      )}

      <Calendar g={g} s={s} />
      <Chapters g={g} s={s} t={t} b={b} log={log} />
      <Recap g={g} s={s} />
      <CheckinReveal s={s} log={log} always />
      <Badges badges={g.badges} />
      <ExerciseLevels g={g} s={s} t={t} />
      <MuscleLevels s={s} t={t} />

      <section class="card">
        <h2 class="card-title">How XP works</h2>
        <p class="note">You earn XP for doing what the plan says, never for doing more. Extra sets, a second session in a day, training on a Rest day or past {s.training.maxSessionsInARow} days in a row, eating under your calorie range, or losing weight faster than the target check allows earn nothing. A reduced session, or a rest day the app asked for, counts in full. XP is never taken away.</p>
        <p class="note">Session {s.game.xp.session}, rest as advised {s.game.xp.restAsTold}, food on target {s.game.xp.foodOnTarget}, protein minimum {s.game.xp.protein}, sleep {s.recovery.shortSleepH} h+ {s.game.xp.sleep}, weigh-in {s.game.xp.weighIn}, creatine {s.game.xp.creatine}, 4x4 {s.game.xp.fourByFour} (once a week), sprint finisher {s.game.xp.sprint}, check-in {s.game.xp.checkin}. Up to {s.game.dailyCap} a day.</p>
      </section>
    </>
  );
}

function Recap({ g, s }: { g: GameState; s: Settings }) {
  const today = localDate();
  const [mode, setMode] = useState<'month' | 'year'>('month');
  const periods = useMemo(() => {
    const out: string[] = [];
    if (mode === 'year') for (let y = Number(g.start.slice(0, 4)); y <= Number(today.slice(0, 4)); y++) out.push(String(y));
    else for (let m = g.start.slice(0, 7); m <= today.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7)) out.push(m);
    return out;
  }, [g.start, today, mode]);
  // In the first week of a month (or of January), open on the period just finished.
  const early = mode === 'month' ? Number(today.slice(8)) <= 7 : today.slice(5) <= '01-07';
  const pick = () => Math.max(0, periods.length - (early && periods.length > 1 ? 2 : 1));
  const [i, setI] = useState(pick());
  useEffect(() => setI(pick()), [mode, periods.length]);
  const p = periods[Math.min(i, periods.length - 1)];
  const r = monthRecap(g, p);
  const lf = levelFrom(r.xpBefore, s.game.level.first, s.game.level.step).level, lt = levelFrom(r.xpAfter, s.game.level.first, s.game.level.step).level;
  const name = mode === 'year' ? p : new Date(`${p}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const partial = mode === 'year' ? p === today.slice(0, 4) : p === today.slice(0, 7);
  return (
    <section class="card">
      <div class="segmented small-seg" role="group" aria-label="Recap">
        <button class={mode === 'month' ? 'seg on' : 'seg'} onClick={() => setMode('month')}>Month</button>
        <button class={mode === 'year' ? 'seg on' : 'seg'} onClick={() => setMode('year')}>Year</button>
      </div>
      <div class="card-head">
        <button class="small-btn" disabled={i === 0} onClick={() => setI(i - 1)} aria-label={`Previous ${mode}`}>‹</button>
        <h2 class="card-title">{name}{partial ? ' so far' : ''}</h2>
        <button class="small-btn" disabled={i >= periods.length - 1} onClick={() => setI(i + 1)} aria-label={`Next ${mode}`}>›</button>
      </div>
      <div class="tiles">
        <div class="tile"><div class="tile-label">XP</div><div class="tile-value">+{n(r.xp)}</div><div class="tile-hint">level {lf} → {lt}</div></div>
        <div class="tile"><div class="tile-label">Sessions</div><div class="tile-value">{r.sessions}</div><div class="tile-hint">{r.restAsTold ? `+${r.restAsTold} rest as advised` : ''}</div></div>
        <div class="tile"><div class="tile-label">New bests</div><div class="tile-value">{r.newBests}</div><div class="tile-hint">e1RM</div></div>
      </div>
      <div class="score-line"><div><span>Weeks on plan</span></div><strong class="badge">{r.weeksOnPlan} of {r.weeksJudged}</strong></div>
      <div class="score-line"><div><span>Food on target</span></div><strong class="badge">{r.foodOn} of {r.foodDays} days</strong></div>
      <div class="score-line"><div><span>Nights {s.recovery.shortSleepH} h+</span></div><strong class="badge">{r.sleepOk} of {r.days}</strong></div>
      <div class="score-line"><div><span>Quests done</span></div><strong class="badge">{r.quests}</strong></div>
      {r.badges.length > 0 && <p class="hint">Badges: {r.badges.map((b) => b.title).join(', ')}</p>}
      {r.bankedWeeks > 0 && <p class="hint">Food and sleep counts cover the last 8 weeks or so; older weeks keep only their XP, sessions, bests and quests.</p>}
    </section>
  );
}

function Badges({ badges }: { badges: Badge[] }) {
  const [all, setAll] = useState(false);
  const earned = badges.filter((b) => b.date).sort((a, b) => b.date!.localeCompare(a.date!));
  // Locked: the next one in each group only, unless "show all".
  const next = badges.filter((b) => !b.date && (all || !badges.some((o) => !o.date && o.group === b.group && badges.indexOf(o) < badges.indexOf(b))));
  return (
    <section class="card">
      <div class="card-head"><h2 class="card-title">Badges</h2><span class="muted small">{earned.length} of {badges.length}</span></div>
      <div class="badge-grid">
        {earned.map((b) => <div class="bdg on"><strong>{b.title}</strong><small>{fmtDay(b.date!, false)}</small></div>)}
        {next.map((b) => (
          <div class="bdg">
            <strong>{b.title}</strong>
            <small>{b.need}</small>
            {b.progress && <div class="mini-bar"><span style={{ width: `${Math.min(100, (b.progress[0] / b.progress[1]) * 100)}%` }} /></div>}
          </div>
        ))}
      </div>
      <button class="link" onClick={() => setAll(!all)}>{all ? 'Show next ones only' : 'Show all locked badges'}</button>
    </section>
  );
}

function ExerciseLevels({ g, s, t }: { g: GameState; s: Settings; t: TrainingData }) {
  const e = s.game.exercise;
  const rows = t.exercises.filter((x) => x.active).map((ex) => {
    const list = g.exercise.get(ex.id) ?? [];
    return { ex, lv: levelFrom(list.at(-1)?.total ?? 0, e.levelFirst, e.levelStep) };
  }).filter((r) => r.lv.total > 0).sort((a, b) => b.lv.total - a.lv.total);
  if (!rows.length) return null;
  return (
    <section class="card">
      <h2 class="card-title">Exercise levels</h2>
      <p class="note">Each exercise earns XP for its sets done as planned, more reps or weight than last time, and new bests.</p>
      {rows.map(({ ex, lv }) => (
        <div class="lvl-row"><span>{ex.name}</span><XpBar to={lv} small label={`${ex.name} level ${lv.level}`} /></div>
      ))}
    </section>
  );
}

function MuscleLevels({ s, t }: { s: Settings; t: TrainingData }) {
  const ch = useMemo(() => muscleChanges(t, s), [t, s]);
  const rows = Object.entries(ch).map(([m, v]) => ({ m, lv: muscleLevel(v, s.game.muscleLevelPct) })).filter((r) => r.lv).sort((a, b) => b.lv!.level - a.lv!.level || b.lv!.into - a.lv!.into);
  if (!rows.length) return null;
  return (
    <section class="card">
      <h2 class="card-title">Muscle levels</h2>
      <p class="note">One level for every {s.game.muscleLevelPct}% stronger since {s.body.startDate ? fmtDay(s.body.startDate, false) : 'the start'}. The chart in Stats › Strength shows them too.</p>
      {rows.map(({ m, lv }) => (
        <div class="lvl-row"><span>{s.muscles[m] ?? m}</span><XpBar to={{ level: lv!.level, into: Math.round(lv!.into * 100), need: 100, total: 0 }} small label={`${s.muscles[m] ?? m} level ${lv!.level}`} /></div>
      ))}
    </section>
  );
}

/** Strength change per muscle since the start date (main muscle counts 1, others 0.5), as on Stats › Strength. */
export function muscleChanges(t: TrainingData, s: Settings): Record<string, number | null> {
  const per = byExercise(t, s.training.sore), bw = bodyweightToday(t), from = s.body.startDate;
  const acc: Record<string, { sum: number; w: number }> = {};
  for (const ex of t.exercises.filter((e) => e.active)) {
    const c = change(series(ex, per.get(ex.id) ?? [], s.training.maxRepsForProjection, bw), from);
    if (c) for (const [m, w] of muscleWeights(ex)) { const a = (acc[m] ??= { sum: 0, w: 0 }); a.sum += c.pct * w; a.w += w; }
  }
  const out: Record<string, number | null> = {};
  for (const m of Object.keys(s.muscles)) out[m] = acc[m] ? acc[m].sum / acc[m].w : null;
  return out;
}

// ---------------------------------------------------------------- app icon badge

/** Open quests on the home-screen icon (iPhone: needs notifications allowed for the app). Updated when the app opens. */
export function setIconBadge(count: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  if (!nav.setAppBadge || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  (count > 0 ? nav.setAppBadge(count) : nav.clearAppBadge?.())?.catch(() => {});
}

function IconBadgeSetting() {
  const has = typeof navigator !== 'undefined' && 'setAppBadge' in navigator && typeof Notification !== 'undefined';
  const [state, setState] = useState(has ? Notification.permission : 'unsupported');
  if (state === 'granted') return <p class="hint">Quests left show on the app icon (updated when you open the app).</p>;
  if (state === 'unsupported') return <p class="hint">To show quests left on the app icon, add the app to your Home Screen and open it from there.</p>;
  if (state === 'denied') return <p class="hint">Quests on the app icon need notifications: allow them in iPhone Settings › Notifications for this app.</p>;
  return <button class="link" onClick={() => Notification.requestPermission().then((p) => setState(p))}>Show quests left on the app icon</button>;
}

// ---------------------------------------------------------------- XP calendar

function Calendar({ g, s }: { g: GameState; s: Settings }) {
  const today = localDate();
  const weeks = 26;
  const first = addDays(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7) - 7 * (weeks - 1));
  const xp = xpByDay(g, first, today);
  const cap = s.game.dailyCap;
  const cols = [...Array(weeks).keys()].map((w) => [...Array(7).keys()].map((d) => addDays(first, 7 * w + d)));
  const active = [...xp.values()].filter((v) => v > 0).length;
  return (
    <section class="card">
      <div class="card-head"><h2 class="card-title">XP calendar</h2><span class="muted small">{active} active days</span></div>
      <div class="cal" role="img" aria-label={`XP per day for the last ${weeks} weeks`}>
        {cols.map((c) => (
          <div class="cal-col">
            {c.map((d) => {
              const v = xp.get(d);
              const lvl = d > today || d < g.start ? -1 : !v ? 0 : Math.min(4, 1 + Math.floor((v / cap) * 4));
              return <span class={`cal-d l${lvl}`} title={`${fmtDay(d, false)}: ${v ?? 0} XP`} />;
            })}
          </div>
        ))}
      </div>
      <p class="hint cal-legend">Less <span class="cal-d l0" /><span class="cal-d l1" /><span class="cal-d l2" /><span class="cal-d l3" /><span class="cal-d l4" /> More. Columns are weeks, Monday at the top.</p>
    </section>
  );
}

// ---------------------------------------------------------------- chapters

function Chapters({ g, s, t, b, log }: { g: GameState; s: Settings; t: TrainingData; b: BodyData | null; log: BodyLog | null }) {
  const today = localDate();
  const list = useMemo(() => chapters(g.start, today, s.game.chapterDays).reverse(), [g.start, today, s]);
  const [i, setI] = useState(0);
  const ch = list[i];
  const info = useMemo(() => {
    if (!ch) return null;
    const end = ch.current ? today : ch.end;
    const xp = [...xpByDay(g, ch.start, end).values()].reduce((a, v) => a + v, 0);
    const before = [...xpByDay(g, g.start, addDays(ch.start, -1)).values()].reduce((a, v) => a + v, 0);
    const L = s.game.level;
    const per = byExercise(t, s.training.sore), bw = bodyweightToday(t);
    const pcts = t.exercises.filter((e) => e.active).map((ex) => change(series(ex, per.get(ex.id) ?? [], s.training.maxRepsForProjection, bw), ch.start, end)?.pct).filter((x): x is number => x !== undefined);
    const strength = pcts.length ? pcts.reduce((a, x) => a + x, 0) / pcts.length : null;
    const fl = b ? flagWeighIns(b.weighIns, b.trips, s.body) : [];
    const w0 = cleanAverage(fl, addDays(ch.start, 6), s.body).avg, w1 = cleanAverage(fl, end, s.body).avg;
    const cis = (log?.checkins ?? []).filter((c) => !c.skipped).sort((a, c) => a.date.localeCompare(c.date));
    const atStart = [...cis].reverse().find((c) => c.date <= addDays(ch.start, 3)) ?? cis.find((c) => c.date >= ch.start && c.date <= end);
    const atEnd = [...cis].reverse().find((c) => c.date <= end && c.date >= ch.start);
    const waist = (c?: { id: string }) => (c && log ? siteValues(log.measurements, c.id).get('waist') ?? null : null);
    const pose = s.body.checkin.poses[0]?.key;
    const photo = (c?: { date: string }) => (c && log ? log.photos.find((p) => p.date === c.date && p.pose === pose) ?? null : null);
    const sessions = g.days.filter((d) => d.date >= ch.start && d.date <= end && d.items.some((x) => x.key === 'session' && x.xp > 0)).length;
    const weeks = g.weeks.filter((w) => w.start >= ch.start && w.end <= end);
    return {
      xp, lvFrom: levelFrom(before, L.first, L.step).level, lvTo: levelFrom(before + xp, L.first, L.step).level,
      strength, weight: w0 !== null && w1 !== null ? w1 - w0 : null,
      waist: atStart && atEnd && atStart.id !== atEnd.id && waist(atStart) !== null && waist(atEnd) !== null ? waist(atEnd)! - waist(atStart)! : null,
      photos: atStart && atEnd && atStart.id !== atEnd.id ? [photo(atStart), photo(atEnd), atStart.date, atEnd.date] as const : null,
      sessions, onPlan: weeks.filter((w) => w.onPlan === true).length, judged: weeks.filter((w) => w.onPlan !== null).length,
    };
  }, [ch, g, t, b, log, s]);
  if (!ch || !info) return null;
  const sg = (x: number, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x).toFixed(d)}`;
  return (
    <section class="card">
      <div class="card-head">
        <button class="small-btn" disabled={i >= list.length - 1} onClick={() => setI(i + 1)} aria-label="Earlier chapter">‹</button>
        <h2 class="card-title">Chapter {ch.n}{ch.current ? ' (now)' : ''} <Info>A chapter is {s.game.chapterDays / 7} weeks: four check-ins and four target checks.</Info></h2>
        <button class="small-btn" disabled={i === 0} onClick={() => setI(i - 1)} aria-label="Later chapter">›</button>
      </div>
      <p class="note" style="text-align:center">{fmtDay(ch.start, false)} to {fmtDay(ch.end, false)}{ch.current ? `, ${Math.round((Date.parse(ch.end) - Date.parse(today)) / 864e5) + 1} days left` : ''}</p>
      <div class="tiles">
        <div class="tile"><div class="tile-label">XP</div><div class="tile-value">+{n(info.xp)}</div><div class="tile-hint">level {info.lvFrom} → {info.lvTo}</div></div>
        <div class="tile"><div class="tile-label">Strength</div><div class="tile-value">{info.strength === null ? '–' : `${sg(info.strength * 100)}%`}</div><div class="tile-hint">avg e1RM</div></div>
        <div class="tile"><div class="tile-label">Sessions</div><div class="tile-value">{info.sessions}</div><div class="tile-hint">{info.onPlan} of {info.judged} wk on plan</div></div>
      </div>
      <div class="score-line"><div><span>Weight, 7-day average</span></div><strong class="badge">{info.weight === null ? '–' : `${sg(info.weight, 2)} kg`}</strong></div>
      <div class="score-line"><div><span>Waist</span></div><strong class="badge">{info.waist === null ? 'after 2 check-ins' : `${sg(info.waist)} cm`}</strong></div>
      {info.photos && (info.photos[0] || info.photos[1]) && (
        <div class="reveal-photos">
          {info.photos[0] && <Thumb p={info.photos[0]} caption={fmtDay(info.photos[2], false)} />}
          {info.photos[1] && <Thumb p={info.photos[1]} caption={fmtDay(info.photos[3], false)} />}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- check-in reveal

const REVEAL = 'gym:reveal-seen';

/** After a tape and photo check-in: the changes since the one before, shown once (for 3 days). */
export function CheckinReveal({ s, log, always }: { s: Settings; log: BodyLog | null; always?: boolean }) {
  const [seen, setSeen] = useState(() => localStorage.getItem(REVEAL) ?? '');
  if (!log?.ready) return null;
  const cis = log.checkins.filter((c) => !c.skipped).sort((a, b) => a.date.localeCompare(b.date));
  const now = cis.at(-1), prev = cis.at(-2);
  if (!now || !prev) return null;
  if (!always && (seen === now.id || now.date < addDays(localDate(), -3))) return null;
  const a = siteValues(log.measurements, prev.id), b = siteValues(log.measurements, now.id);
  const rows = s.body.checkin.sites.filter((x) => a.has(x.key) && b.has(x.key)).map((x) => ({ label: x.label, d: b.get(x.key)! - a.get(x.key)!, v: b.get(x.key)! }));
  const pose = s.body.checkin.poses[0]?.key;
  const p0 = log.photos.find((p) => p.date === prev.date && p.pose === pose), p1 = log.photos.find((p) => p.date === now.date && p.pose === pose);
  const sg = (x: number, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x).toFixed(d)}`;
  return (
    <section class="card reveal">
      <div class="card-head"><h2 class="card-title">Check-in reveal</h2><span class="muted small">{fmtDay(prev.date, false)} → {fmtDay(now.date, false)}</span></div>
      {(p0 || p1) && <div class="reveal-photos">{p0 && <Thumb p={p0} caption={fmtDay(prev.date, false)} />}{p1 && <Thumb p={p1} caption={fmtDay(now.date, false)} />}</div>}
      {now.weight_kg != null && prev.weight_kg != null && <div class="score-line"><div><span>Weight</span></div><strong class="badge">{now.weight_kg.toFixed(1)} kg ({sg(now.weight_kg - prev.weight_kg)})</strong></div>}
      {now.navy_bf != null && prev.navy_bf != null && <div class="score-line"><div><span>Body fat (Navy)</span></div><strong class="badge">{now.navy_bf.toFixed(1)}% ({sg(now.navy_bf - prev.navy_bf)})</strong></div>}
      {rows.map((r) => <div class="score-line"><div><span>{r.label}</span></div><strong class="badge">{r.v.toFixed(1)} cm ({sg(r.d)})</strong></div>)}
      <p class="hint">{s.game.enabled ? `+${s.game.xp.checkin} XP for the check-in. ` : ''}Tape and photos change slowly: look at the trend over a chapter, not one check-in.</p>
      {!always && <button class="small-btn" onClick={() => { localStorage.setItem(REVEAL, now.id); setSeen(now.id); }}>Seen</button>}
    </section>
  );
}
