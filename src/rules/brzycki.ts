// Brzycki: E = 36 w / (37 - reps);  reps at weight w = floor(37 - 36 w / E)
export function e1rm(weight: number, reps: number): number {
  if (reps <= 0 || weight <= 0) return 0;
  const r = Math.min(reps, 36);
  return (36 * weight) / (37 - r);
}

export function projectedReps(weight: number, e: number): number {
  if (e <= 0 || weight <= 0) return 0;
  return Math.max(0, Math.floor(37 - (36 * weight) / e + 1e-9));
}

/** Round to the exercise's real weight step (e.g. 2.5 kg). */
export function roundToStep(w: number, step: number): number {
  if (step <= 0) return w;
  return Math.round(Math.round(w / step) * step * 100) / 100;
}
