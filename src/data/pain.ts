// Pain marks still waiting for an answer (ideas 148 and 174): shared by Today, Train and the tips.
import { recentPain } from '../rules/pain';
import { localDate } from '../lib/dates';
import type { Settings } from '../config/defaults';
import type { TrainingData } from './training';
import { injuredBy, type Injury } from './coachday';

const KEY = 'gym:pain-ok';
export interface PainMark { exerciseId: string; date: string }
const answered = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
/** "No, it's fine": this mark isn't asked about again. */
export function painFine(x: PainMark) { localStorage.setItem(KEY, JSON.stringify([...answered(), `${x.exerciseId}:${x.date}`].slice(-40))); }

/** Lifts marked painful the last time you did them, with no answer and no plan (sore lift or injury) yet. */
export function openPain(t: TrainingData, s: Settings, injuries: Injury[], today = localDate()): PainMark[] {
  const ok = answered(), dates = new Map(t.sessions.map((x) => [x.id, x.date]));
  return recentPain(t.sets, dates, today).filter((x) => {
    const ex = t.exercises.find((e) => e.id === x.exerciseId);
    return !!ex && !ok.includes(`${x.exerciseId}:${x.date}`) && !(s.training.sore ?? []).some((q) => q.exerciseId === x.exerciseId) && injuredBy(ex, injuries) === null;
  });
}
