/** Plates per side for a per-side load, greedy from the biggest. Returns null if it can't be made exactly. */
export function platesPerSide(perSide: number, plates: number[]): number[] | null {
  const out: number[] = [];
  let left = Math.round(perSide * 100);
  for (const p of [...plates].sort((a, b) => b - a)) {
    const c = Math.round(p * 100);
    while (left >= c) { out.push(p); left -= c; }
  }
  return left === 0 ? out : null;
}
