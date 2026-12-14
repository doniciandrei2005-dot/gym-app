/** Recovery score on a red → yellow → green bar, with a tick at 50 (your normal morning). */
export function ScoreBar({ score, compact = false }: { score: number | null; compact?: boolean }) {
  const pos = score === null ? null : Math.min(100, Math.max(0, score));
  return (
    <div class={compact ? 'scorebar compact' : 'scorebar'} role="img" aria-label={score === null ? 'No recovery score yet' : `Recovery score ${score} of 100`}>
      <div class="scorebar-track">
        <span class="scorebar-normal" />
        {pos !== null && <span class="scorebar-marker" style={{ left: `${pos}%` }} />}
      </div>
      {!compact && (
        <div class="scorebar-legend"><span>Low</span><span>Your normal</span><span>High</span></div>
      )}
    </div>
  );
}

/** The colour the bar has at a score, for numbers shown next to it. */
export function scoreColor(score: number | null): string {
  if (score === null) return 'var(--muted)';
  if (score < 35) return 'var(--red)';
  if (score < 50) return 'var(--yellow)';
  return 'var(--green)';
}
