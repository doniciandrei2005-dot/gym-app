// Session story (idea 74): two or three plain lines after a session, from rules only (no AI), in the spirit of
// Strava's activity summaries. Pure: everything it needs is passed in.

export interface StoryExercise {
  name: string;
  /** Best estimated 1-rep max of this session. */
  now: number;
  /** The same lift's best per earlier session (oldest first). */
  before: { date: string; best: number }[];
}
export interface StoryInput {
  date: string;
  dayLabel: string;
  exercises: StoryExercise[];
  /** Total reps today and in the last session of the same day type (null when there is none). */
  reps: number; prevReps: number | null;
  /** Session minutes, and the usual for this many sets at your pace. */
  minutes: number | null; usualMinutes: number | null;
  /** This morning's recovery score, and the line under which it counts as low. */
  score: number | null; lowScore: number;
}

const weeksBetween = (a: string, b: string) => Math.floor((Date.parse(b) - Date.parse(a)) / (7 * 864e5));

export function sessionStory(x: StoryInput): string[] {
  const out: string[] = [];
  // 1. The strongest highlight: a new best over everything loaded, else the best in the most weeks (4+).
  let best: { line: string; rank: number } | null = null;
  let down: { name: string; pct: number } | null = null;
  let held = x.exercises.length > 0;
  for (const e of x.exercises) {
    const prior = e.before.filter((p) => p.date < x.date && p.best > 0);
    if (!prior.length || e.now <= 0) continue;
    const top = Math.max(...prior.map((p) => p.best));
    const last = prior[prior.length - 1].best;
    if (e.now < last * 0.98) held = false;
    if (e.now <= last * 0.96 && (!down || e.now / last - 1 < down.pct)) down = { name: e.name, pct: e.now / last - 1 };
    if (prior.length >= 3 && e.now > top * 1.001) {
      const c = { line: `New best on ${e.name}: about ${Math.round(e.now * 2) / 2} kg for one rep.`, rank: 1000 + e.now / top };
      if (!best || c.rank > best.rank) best = c;
      continue;
    }
    const higher = [...prior].reverse().find((p) => p.best >= e.now);
    if (!higher) continue;
    const w = weeksBetween(higher.date, x.date);
    if (w >= 4 && (!best || w > best.rank)) best = { line: `Best ${e.name} in ${w} weeks.`, rank: w };
  }
  if (best) out.push(best.line);

  // 2. Recovery context: strength held on a low score, or a good score that showed.
  if (x.score !== null && x.score < x.lowScore && held) out.push(`Held your strength on a recovery score of ${x.score}.`);

  // 3. Reps against the last session of the same day.
  if (x.prevReps !== null) {
    const d = x.reps - x.prevReps;
    if (d >= 3) out.push(`${d} more reps than your last ${x.dayLabel} session.`);
    else if (d <= -3 && !down) out.push(`${-d} fewer reps than your last ${x.dayLabel} session.`);
  }

  // 4. A lift clearly under last time (only one, said plainly).
  if (down) out.push(`${down.name} was ${Math.round(-down.pct * 100)}% under last time.`);

  // 5. Pace against your usual for this many sets.
  if (x.minutes !== null && x.usualMinutes !== null && x.usualMinutes > 0) {
    const d = Math.round(x.minutes - x.usualMinutes);
    if (Math.abs(d) >= 8 && Math.abs(d) / x.usualMinutes >= 0.15) out.push(`Done in ${x.minutes} min, ${Math.abs(d)} min ${d < 0 ? 'quicker' : 'longer'} than usual.`);
  }
  return out.slice(0, 3);
}
