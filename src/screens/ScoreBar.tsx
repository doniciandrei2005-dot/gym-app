/** Recovery score on a red → yellow → green bar, with a tick at your normal morning (the score's centre, 58 since 0.26). */
export function ScoreBar({ score, centre = 50, compact = false }: { score: number | null; centre?: number; compact?: boolean }) {
  const pos = score === null ? null : Math.min(100, Math.max(0, score));
  return (
    <div class={compact ? 'scorebar compact' : 'scorebar'} role="img" aria-label={score === null ? 'No recovery score yet' : `Recovery score ${score} of 100, normal is ${centre}`}>
      <div class="scorebar-track">
        <span class="scorebar-normal" style={{ left: `${centre}%` }} />
        {pos !== null && <span class="scorebar-marker" style={{ left: `${pos}%` }} />}
      </div>
      {!compact && (
        <div class="scorebar-legend"><span>Low</span><span>Your normal</span><span>High</span></div>
      )}
    </div>
  );
}

/** Score bands around your normal: green from your normal up, yellow up to 15 under it, red below (35 / 50 at a centre of 50). */
export function scoreBand(score: number | null, centre = 50): 'none' | 'bad' | 'warn' | 'good' {
  if (score === null) return 'none';
  return score < centre - 15 ? 'bad' : score < centre ? 'warn' : 'good';
}

/** The colour the bar has at a score, for numbers shown next to it. */
export function scoreColor(score: number | null, centre = 50): string {
  const b = scoreBand(score, centre);
  return b === 'none' ? 'var(--muted)' : b === 'bad' ? 'var(--red)' : b === 'warn' ? 'var(--yellow)' : 'var(--green)';
}
