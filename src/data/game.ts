// Puts the loaded data together for the game rules (src/rules/game.ts), and keeps closed weeks in the bank.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Settings } from '../config/defaults';
import type { TrainingData } from './training';
import type { BodyData } from './body';
import type { FoodData } from './food';
import type { BodyLog } from './bodylog';
import { addDays, localDate } from '../lib/dates';
import { dayTotals } from '../rules/nutrition';
import { flagWeighIns } from '../rules/weight';
import { computeGame, type GameState, type GameBank } from '../rules/game';
import { saveSettings, stable } from '../lib/settings';

const FOOD_DAYS = 59; // food data on the phone reaches back 60 days

export function gameFrom(s: Settings, t: TrainingData, b: BodyData | null, f: FoodData | null, log: BodyLog | null,
  extra?: { sessions?: TrainingData['sessions']; sets?: TrainingData['sets'] }, bank?: GameBank | null): GameState {
  const today = localDate();
  let food: { date: string; t: ReturnType<typeof dayTotals> }[] | null = null;
  if (f) {
    const byDate = new Map(f.days.map((x) => [x.date, x]));
    food = [];
    for (let d = addDays(today, -FOOD_DAYS); d <= today; d = addDays(d, 1)) food.push({ date: d, t: dayTotals(d, today, f.entries, byDate.get(d) ?? null, s.nutrition) });
  }
  const sessions = extra?.sessions ? [...t.sessions.filter((x) => !extra.sessions!.some((y) => y.id === x.id)), ...extra.sessions] : t.sessions;
  const sets = extra?.sets ? [...t.sets.filter((x) => !extra.sets!.some((y) => y.session_id === x.session_id)), ...extra.sets] : t.sets;
  return computeGame({
    today, s, sessions, sets, slots: t.slots, exercises: t.exercises,
    recovery: b?.recovery ?? [], trips: b?.trips ?? [], partyDates: b?.partyDates ?? [],
    food, targets: f?.targets ?? [], creatine: f ? f.days.filter((x) => x.creatine).map((x) => x.date) : [],
    weighIns: b ? flagWeighIns(b.weighIns, b.trips, s.body) : [],
    checkins: log?.ready ? log.checkins : [], cardio: log?.ready ? log.cardio : [], vo2: log?.ready ? log.vo2 : [],
    bank: bank === undefined ? s.gameBank : bank,
  });
}

let banking = false;
/** Saves closed weeks and new badges into the user's settings (once per app start; needs a connection). */
export function bankGame(g: GameState) {
  if (banking || (!Object.keys(g.toBank).length && !Object.keys(g.newBadgesToBank).length)) return;
  banking = true;
  saveSettings({ gameBank: { weeks: g.toBank, badges: g.newBadgesToBank } }).catch(() => { banking = false; });
}

let lastStatus = '';
/** Saves this week's line for the Monday 9:00 notification (level, streak, quests) when it changed. */
export function saveStatus(s: Settings, g: GameState) {
  const w = g.weeks[g.weeks.length - 1];
  if (!w) return;
  const st = { week: w.start, level: g.level.level, streak: g.streak, met: w.onPlan === true, quests: `${w.quests.filter((q) => q.done).length}/${w.quests.length}` };
  const key = JSON.stringify(st);
  if (key === lastStatus || stable(st) === stable(s.gameStatus)) return;
  lastStatus = key;
  saveSettings({ gameStatus: st }).catch(() => { lastStatus = ''; });
}

/** The game state from data already loaded by the screen. Only for screens that have all four. */
export function useGame(s: Settings | null, t: TrainingData | null, b: BodyData | null, f: FoodData | null, log: BodyLog | null): GameState | null {
  const g = useMemo(() => (s && t ? gameFrom(s, t, b, f, log) : null), [s, t, b, f, log]);
  // Bank only once the body and food data are in, so a week is never saved with parts missing.
  useEffect(() => { if (g && b && f && log) { bankGame(g); if (s) saveStatus(s, g); } }, [g]);
  return g;
}

// ---------------------------------------------------------------- what the user has already seen (celebrations)

const SEEN = 'gym:game-seen';
export interface Seen { level: number; badges: string[] }
export function readSeen(): Seen | null { try { return JSON.parse(localStorage.getItem(SEEN) || 'null'); } catch { return null; } }
export function writeSeen(x: Seen) { localStorage.setItem(SEEN, JSON.stringify(x)); }

/** Level-ups and new badges since the user last looked. The first time, only a short welcome. */
export function useNews(g: GameState | null): { level: number | null; first: boolean; badges: string[]; dismiss: () => void } {
  const [seen, setSeen] = useState<Seen | null>(readSeen);
  const earned = g ? g.badges.filter((x) => x.date).map((x) => x.id) : [];
  const dismiss = () => { if (!g) return; const n = { level: g.level.level, badges: earned }; writeSeen(n); setSeen(n); };
  if (!g) return { level: null, first: false, badges: [], dismiss };
  if (!seen) return { level: g.level.level, first: true, badges: [], dismiss };
  return {
    level: g.level.level > seen.level ? g.level.level : null,
    first: false,
    badges: earned.filter((id) => !seen.badges.includes(id)),
    dismiss,
  };
}
