// Levels, XP, the weekly streak, quests, badges, exercise and muscle levels, and the monthly recap.
// The rules are in src/rules/game.ts: XP only for following the plan, never for doing more.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import { useSettings } from '../lib/settings';
import { useTraining, bodyweightToday, type TrainingData } from '../data/training';
import { useBody } from '../data/body';
import { useFood } from '../data/food';
import { useBodyLog } from '../data/bodylog';
import { useGame, useNews } from '../data/game';
import { byExercise } from '../data/stats';
import { levelFrom, muscleLevel, monthRecap, type GameState, type Level, type Quest, type Badge } from '../rules/game';
import { series, change, muscleWeights } from '../rules/stats';
import { addDays, localDate, fmtDay } from '../lib/dates';
import { go } from '../lib/route';
import { Loading } from './ui';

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
  return (
    <section class="card game-card" onClick={() => go('game')}>
      <News g={g} />
      <div class="card-head">
        <h2 class="card-title">Level {g.level.level}</h2>
        <span class="muted small">{n(g.level.into)} / {n(g.level.need)} XP</span>
      </div>
      <XpBar to={g.level} />
      <p class="game-sub">
        <span>{g.streak ? `${g.streak}-week streak` : 'No streak yet'}</span>
        <span>{day && day.xp ? `+${n(day.xp)} XP today` : 'No XP yet today'}</span>
      </p>
      {week && week.quests.length > 0 && <QuestList quests={week.quests} compact />}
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
  return <GameView g={g} s={s} t={t} />;
}

function GameView({ g, s, t }: { g: GameState; s: Settings; t: TrainingData }) {
  const today = localDate();
  const day = g.days.find((d) => d.date === today);
  const week = g.weeks[g.weeks.length - 1];
  const last = g.weeks.length > 1 ? g.weeks[g.weeks.length - 2] : null;
  return (
    <>
      <section class="card game-card">
        <News g={g} />
        <div class="card-head"><h2 class="card-title">Level {g.level.level}</h2><span class="muted small">{n(g.total)} XP in all</span></div>
        <XpBar to={g.level} />
        <p class="game-sub"><span>{n(g.level.need - g.level.into)} XP to level {g.level.level + 1}</span></p>
        <div class="tiles">
          <div class="tile"><div class="tile-label">Streak</div><div class="tile-value">{g.streak}<small> wk</small></div><div class="tile-hint">best {g.bestStreak}</div></div>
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
          {last && !last.banked && last.quests.length > 0 && <p class="hint">Last week: {last.quests.filter((q) => q.done).length} of {last.quests.length} quests, {last.onPlan === true ? 'on plan' : last.onPlan === null ? 'paused' : 'not on plan'}.</p>}
        </section>
      )}

      <Recap g={g} s={s} />
      <Badges badges={g.badges} />
      <ExerciseLevels g={g} s={s} t={t} />
      <MuscleLevels s={s} t={t} />

      <section class="card">
        <h2 class="card-title">How XP works</h2>
        <p class="note">You earn XP for doing what the plan says, never for doing more. Extra sets, a second session in a day, training on a Rest day or past {s.training.maxSessionsInARow} days in a row, eating under your calorie range, or losing weight faster than the target check allows earn nothing. A reduced session, or a rest day the app asked for, counts in full. XP is never taken away.</p>
        <p class="note">Session {s.game.xp.session}, rest as advised {s.game.xp.restAsTold}, food on target {s.game.xp.foodOnTarget}, protein floor {s.game.xp.protein}, sleep {s.recovery.shortSleepH} h+ {s.game.xp.sleep}, weigh-in {s.game.xp.weighIn}, creatine {s.game.xp.creatine}, 4x4 {s.game.xp.fourByFour} (once a week), sprint finisher {s.game.xp.sprint}, check-in {s.game.xp.checkin}. Up to {s.game.dailyCap} a day.</p>
      </section>
    </>
  );
}

function Recap({ g, s }: { g: GameState; s: Settings }) {
  const today = localDate();
  const months = useMemo(() => {
    const out: string[] = [];
    for (let m = g.start.slice(0, 7); m <= today.slice(0, 7); m = addDays(`${m}-28`, 7).slice(0, 7)) out.push(m);
    return out;
  }, [g.start, today]);
  // In the first week of a month, open on the month just finished.
  const [i, setI] = useState(Math.max(0, months.length - (Number(today.slice(8)) <= 7 && months.length > 1 ? 2 : 1)));
  const m = months[i];
  const r = monthRecap(g, m);
  const lf = levelFrom(r.xpBefore, s.game.level.first, s.game.level.step).level, lt = levelFrom(r.xpAfter, s.game.level.first, s.game.level.step).level;
  const name = new Date(`${m}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const partial = m === today.slice(0, 7);
  return (
    <section class="card">
      <div class="card-head">
        <button class="small-btn" disabled={i === 0} onClick={() => setI(i - 1)} aria-label="Previous month">‹</button>
        <h2 class="card-title">{name}{partial ? ' so far' : ''}</h2>
        <button class="small-btn" disabled={i >= months.length - 1} onClick={() => setI(i + 1)} aria-label="Next month">›</button>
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
      <div class="badges">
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
  const per = byExercise(t), bw = bodyweightToday(t), from = s.body.startDate;
  const acc: Record<string, { sum: number; w: number }> = {};
  for (const ex of t.exercises.filter((e) => e.active)) {
    const c = change(series(ex, per.get(ex.id) ?? [], s.training.maxRepsForProjection, bw), from);
    if (c) for (const [m, w] of muscleWeights(ex)) { const a = (acc[m] ??= { sum: 0, w: 0 }); a.sum += c.pct * w; a.w += w; }
  }
  const out: Record<string, number | null> = {};
  for (const m of Object.keys(s.muscles)) out[m] = acc[m] ? acc[m].sum / acc[m].w : null;
  return out;
}
