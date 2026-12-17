// A picture of a finished session to send to friends: day, time, sets, volume, new bests and each exercise's best set.

export interface ShareData {
  title: string; date: string; minutes: number | null; sets: number; volume: number; bests: number; xp: number | null;
  /** The session story's first line (idea 74), under the title. */
  story?: string | null;
  exercises: { name: string; best: string; up: boolean }[];
}

/** Numbers for the card from the logged sets (volume = kg × reps of every working set). */
export function shareData(input: {
  title: string; date: string; startedAt: string; finishedAt?: string | null; xp?: number | null; story?: string | null;
  items: { name: string; logged: { weight: number; reps: number; newBest?: boolean }[]; trend?: string }[];
}): ShareData {
  const done = input.items.filter((i) => i.logged.length);
  const mins = input.finishedAt ? Math.round((Date.parse(input.finishedAt) - Date.parse(input.startedAt)) / 60000) : null;
  const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
  return {
    title: input.title, date: input.date,
    minutes: mins !== null && mins > 0 && mins < 400 ? mins : null,
    sets: done.reduce((n, i) => n + i.logged.length, 0),
    volume: Math.round(done.reduce((n, i) => n + i.logged.reduce((m, x) => m + x.weight * x.reps, 0), 0)),
    bests: done.reduce((n, i) => n + i.logged.filter((x) => x.newBest).length, 0),
    xp: input.xp ?? null, story: input.story ?? null,
    exercises: done.map((i) => {
      const top = [...i.logged].sort((a, b) => b.weight - a.weight || b.reps - a.reps)[0];
      return { name: i.name, best: `${fmt(top.weight)} kg × ${top.reps}`, up: i.trend === '↑' };
    }),
  };
}

/** Draws the card (1080 × 1350, portrait for phone stories and chats) and returns it as a PNG. */
export async function drawShareCard(d: ShareData): Promise<Blob | null> {
  const W = 1080, rows = Math.min(d.exercises.length, 8), H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const font = (w: number, px: number) => `${w} ${px}px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`;
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#101521'); bg.addColorStop(1, '#1d2b5c');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = '#6e8eff'; g.fillRect(80, 96, 120, 10);
  g.fillStyle = '#9aa3af'; g.font = font(500, 40); g.fillText(d.date, 80, 180);
  g.fillStyle = '#ffffff'; g.font = font(800, 110); g.fillText(d.title, 80, 300);
  if (d.story) {
    g.fillStyle = '#a9b8ff'; g.font = font(600, 34);
    let line = d.story;
    while (g.measureText(line).width > W - 160 && line.length > 8) line = line.slice(0, -2);
    g.fillText(line === d.story ? line : line.trimEnd() + '…', 80, 360);
  }
  // Headline numbers.
  const stats: [string, string][] = [
    [d.minutes !== null ? `${d.minutes}` : '–', 'minutes'], [String(d.sets), 'sets'],
    [d.volume >= 10000 ? `${(d.volume / 1000).toFixed(1)}t` : `${d.volume.toLocaleString('en-GB')}`, d.volume >= 10000 ? 'lifted' : 'kg lifted'],
    [String(d.bests), d.bests === 1 ? 'new best' : 'new bests'],
  ];
  stats.forEach(([v, l], i) => {
    const x = 80 + i * 235;
    g.fillStyle = '#ffffff'; g.font = font(750, 72); g.fillText(v, x, 440);
    g.fillStyle = '#9aa3af'; g.font = font(500, 32); g.fillText(l, x, 485);
  });
  g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(80, 540, W - 160, 2);
  // Exercises with their top set.
  d.exercises.slice(0, rows).forEach((e, i) => {
    const y = 620 + i * 82;
    g.fillStyle = '#eceff3'; g.font = font(600, 38);
    let name = e.name;
    while (g.measureText(name).width > 560 && name.length > 4) name = name.slice(0, -2);
    g.fillText(name === e.name ? name : name + '…', 80, y);
    g.textAlign = 'right';
    g.fillStyle = e.up ? '#3fbf7f' : '#c7cdd6'; g.font = font(650, 38);
    g.fillText(`${e.up ? '↑ ' : ''}${e.best}`, W - 80, y);
    g.textAlign = 'left';
  });
  if (d.exercises.length > rows) { g.fillStyle = '#9aa3af'; g.font = font(500, 32); g.fillText(`+ ${d.exercises.length - rows} more`, 80, 620 + rows * 82); }
  if (d.xp) { g.fillStyle = '#6e8eff'; g.font = font(700, 40); g.fillText(`+${d.xp.toLocaleString('en-GB')} XP`, 80, H - 90); }
  return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
}

/** Opens the phone's share sheet with the picture, or downloads it where sharing files isn't possible. */
export async function shareCard(d: ShareData): Promise<'shared' | 'saved' | 'failed'> {
  const blob = await drawShareCard(d);
  if (!blob) return 'failed';
  return shareImage(blob, `session-${d.date.replace(/\W+/g, '-')}.png`);
}

/** Share sheet for any PNG; downloads it where sharing files isn't possible. */
export async function shareImage(blob: Blob, name: string): Promise<'shared' | 'saved' | 'failed'> {
  const file = new File([blob], name, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (x: { files: File[] }) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file] }); return 'shared'; } catch { return 'failed'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'saved';
}
