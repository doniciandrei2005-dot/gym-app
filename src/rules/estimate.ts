/**
 * Estimated workout length in minutes.
 * Per exercise: warm-up sets with warmupRest between them, then a full rest before set 1,
 * full rest between working sets and before the next exercise.
 */
export function estimateMinutes(
  exercises: { warmups: number; sets: number }[],
  t: { restSeconds: number; warmupRestSeconds: number; setSeconds: number },
): number {
  let sec = 0;
  exercises.forEach((e, i) => {
    sec += (e.warmups + e.sets) * t.setSeconds;
    if (e.warmups > 0) sec += (e.warmups - 1) * t.warmupRestSeconds + t.restSeconds;
    sec += Math.max(0, e.sets - 1) * t.restSeconds;
    if (i < exercises.length - 1) sec += t.restSeconds;
  });
  return Math.round(sec / 60);
}

/**
 * Your own pace: median minutes per working set over your last `last` timed sessions
 * (start to finish, so warm-ups, rests and walking are all included). Null if under `min` sessions.
 */
export function minutesPerSet(
  sessions: { id: string; started_at?: string | null; ended_at?: string | null }[],
  sets: { session_id: string }[], last = 10, min = 3,
): number | null {
  const count = new Map<string, number>();
  for (const x of sets) count.set(x.session_id, (count.get(x.session_id) ?? 0) + 1);
  const rates = sessions
    .filter((x) => x.started_at && x.ended_at && (count.get(x.id) ?? 0) >= 4)
    .map((x) => (Date.parse(x.ended_at!) - Date.parse(x.started_at!)) / 60000 / count.get(x.id)!)
    .filter((r) => r >= 1 && r <= 15)
    .slice(-last);
  if (rates.length < min) return null;
  const s = [...rates].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Working sets still to do in a session (exercises stopped for pain count as done). */
export function setsLeft(items: { plan: unknown[]; logged: unknown[]; stoppedForPain?: boolean }[]): number {
  return items.reduce((n, i) => n + (i.stoppedForPain ? 0 : Math.max(0, i.plan.length - i.logged.length)), 0);
}

/** Expected end time (ms) from now: sets left times your minutes per set. */
export function finishAt(now: number, left: number, perSetMin: number): number {
  return now + left * perSetMin * 60000;
}
