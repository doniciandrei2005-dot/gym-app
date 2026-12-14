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
