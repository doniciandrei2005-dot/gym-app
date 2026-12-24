// Pump and joints after each exercise (idea 71, from RP Hypertrophy's feedback): two taps when an exercise is done.
// Saved per session as { exerciseId: { pump: 0-2, joints: 'ok' | 'achy' } } (0033). Pure.

export type Pump = 0 | 1 | 2;
export type Joints = 'ok' | 'achy';
export interface ExFeedback { pump?: Pump; joints?: Joints }
export type SessionFeedback = Record<string, ExFeedback>;

export const PUMP_WORD = ['Low', 'OK', 'Great'] as const;

/** The session's feedback from its items, or null when nothing was tapped. */
export function feedbackOf(items: { exerciseId: string; pump?: Pump; joints?: Joints }[]): SessionFeedback | null {
  const out: SessionFeedback = {};
  for (const i of items) {
    if (i.pump === undefined && i.joints === undefined) continue;
    out[i.exerciseId] = { ...(i.pump !== undefined ? { pump: i.pump } : {}), ...(i.joints !== undefined ? { joints: i.joints } : {}) };
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Average pump (0-2) per muscle over sessions from `from`, counting each exercise's main muscle.
 * Needs 2+ answers for a muscle.
 */
export function pumpByMuscle(sessions: { date: string; feedback?: SessionFeedback | null }[], muscleOf: (exerciseId: string) => string | null, from: string): Map<string, { avg: number; n: number }> {
  const acc = new Map<string, number[]>();
  for (const s of sessions) {
    if (s.date < from || !s.feedback) continue;
    for (const [id, f] of Object.entries(s.feedback)) {
      const m = muscleOf(id);
      if (!m || f.pump === undefined) continue;
      acc.set(m, [...(acc.get(m) ?? []), f.pump]);
    }
  }
  const out = new Map<string, { avg: number; n: number }>();
  for (const [m, v] of acc) if (v.length >= 2) out.set(m, { avg: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10, n: v.length });
  return out;
}

/** Lifts whose joints felt achy in at least `min` of their last 4 answers (newest sessions last in the list). */
export function achyLifts(sessions: { date: string; feedback?: SessionFeedback | null }[], min = 3): { exerciseId: string; achy: number; of: number }[] {
  const per = new Map<string, Joints[]>();
  for (const s of [...sessions].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const [id, f] of Object.entries(s.feedback ?? {})) if (f.joints) per.set(id, [...(per.get(id) ?? []), f.joints]);
  }
  const out: { exerciseId: string; achy: number; of: number }[] = [];
  for (const [id, v] of per) {
    const last = v.slice(-4);
    const achy = last.filter((j) => j === 'achy').length;
    if (achy >= min && last.at(-1) === 'achy') out.push({ exerciseId: id, achy, of: last.length });
  }
  return out;
}

const corr = (a: number[], b: number[]) => {
  const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
};

/**
 * Idea 76: on sessions where you said how you felt, which tracked that day's strength better: your feeling (1-5)
 * or the recovery score? Pearson r of each with session strength against your usual. Needs 8 such sessions.
 */
export function feelVsScore(rows: { feel: number | null; score: number | null; formPct: number }[]): { n: number; feel: number; score: number; winner: 'feel' | 'score' | 'tie' } | null {
  const ok = rows.filter((r) => r.feel !== null && r.score !== null);
  if (ok.length < 8) return null;
  const f = corr(ok.map((r) => r.feel!), ok.map((r) => r.formPct));
  const sc = corr(ok.map((r) => r.score!), ok.map((r) => r.formPct));
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return { n: ok.length, feel: r2(f), score: r2(sc), winner: Math.abs(f - sc) < 0.1 ? 'tie' : f > sc ? 'feel' : 'score' };
}

/** A whole session's feedback from the odd ones only (idea 149): the rest had an OK pump and fine joints; a lift stopped for pain counts as achy. */
export function sessionFelt(lifts: { id: string; pain?: boolean }[], odd: SessionFeedback): SessionFeedback {
  return Object.fromEntries(lifts.map((l) => [l.id, { pump: 1 as Pump, joints: (l.pain ? 'achy' : 'ok') as Joints, ...odd[l.id] }]));
}
