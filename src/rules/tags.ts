// What your own day tags do: mornings after a tagged day against the other mornings, for recovery score and sleep.

export interface TagEffect { tag: string; n: number; scoreDiff: number | null; sleepDiffMin: number | null }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Tags used on at least minN mornings, biggest score effect first. Untagged mornings (for that tag) are the baseline. */
export function tagEffects(days: { tags?: string[] | null; score: number | null; sleep_h: number | null }[], minN = 3): TagEffect[] {
  const all = new Set(days.flatMap((d) => d.tags ?? []));
  const out: TagEffect[] = [];
  for (const tag of all) {
    const on = days.filter((d) => d.tags?.includes(tag)), off = days.filter((d) => !d.tags?.includes(tag));
    if (on.length < minN || off.length < minN) continue;
    const s1 = mean(on.map((d) => d.score).filter((x): x is number => x !== null)), s0 = mean(off.map((d) => d.score).filter((x): x is number => x !== null));
    const h1 = mean(on.map((d) => d.sleep_h).filter((x): x is number => x !== null)), h0 = mean(off.map((d) => d.sleep_h).filter((x): x is number => x !== null));
    out.push({ tag, n: on.length, scoreDiff: s1 !== null && s0 !== null ? Math.round(s1 - s0) : null, sleepDiffMin: h1 !== null && h0 !== null ? Math.round((h1 - h0) * 60) : null });
  }
  return out.sort((a, b) => Math.abs(b.scoreDiff ?? 0) - Math.abs(a.scoreDiff ?? 0));
}
