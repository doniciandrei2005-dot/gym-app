// The monthly report as one picture for chats (1080 × 1350, like the session card).
import type { MonthReport } from '../data/report';

const pct = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;
const sgn = (x: number, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`;
export const hoursText = (h: number) => `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const shortDay = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Headline tiles: shared by the page and the picture. */
export function headline(r: MonthReport): [string, string][] {
  const t = r.training;
  return [
    [String(t.sessions), t.sessions === 1 ? 'session' : 'sessions'],
    [String(t.bests), t.bests === 1 ? 'new best' : 'new bests'],
    t.formPct !== null ? [pct(t.formPct / 100), 'vs your usual'] : [String(t.sets), 'sets'],
    r.sleep?.hours != null ? [hoursText(r.sleep.hours), 'sleep a night'] : [r.food ? String(r.food.protein) + ' g' : '–', 'protein a day'],
  ];
}

export async function drawReportCard(r: MonthReport, hideBody: boolean): Promise<Blob | null> {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const font = (w: number, px: number) => `${w} ${px}px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`;
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#14121f'); bg.addColorStop(1, '#3a2466');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = '#a98bff'; g.fillRect(80, 90, 120, 10);
  g.fillStyle = '#a7a3b5'; g.font = font(500, 40); const title = r.range.kind === 'year' ? 'Year in review' : 'Monthly report';
  g.fillText(r.range.partial ? `${title} · so far` : title, 80, 170);
  g.fillStyle = '#ffffff'; g.font = font(800, 100); g.fillText(r.range.label, 80, 280);

  headline(r).forEach(([v, l], i) => {
    const x = 80 + i * 235;
    g.fillStyle = '#ffffff'; g.font = font(750, 64); g.fillText(v, x, 410);
    g.fillStyle = '#a7a3b5'; g.font = font(500, 30); g.fillText(l, x, 452);
  });
  g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(80, 500, W - 160, 2);

  // Strength per lift.
  g.fillStyle = '#a7a3b5'; g.font = font(600, 32); g.fillText('STRENGTH, MOST TRAINED LIFTS', 80, 570);
  // The six lifts you trained most this month, best change first.
  const lifts = [...r.lifts].sort((a, b) => b.sessions - a.sessions || b.pct - a.pct).slice(0, 6).sort((a, b) => b.pct - a.pct);
  lifts.forEach((l, i) => {
    const y = 640 + i * 66;
    g.fillStyle = '#eceff3'; g.font = font(600, 36);
    let name = l.name;
    while (g.measureText(name).width > 640 && name.length > 4) name = name.slice(0, -2);
    g.fillText(name === l.name ? name : name + '…', 80, y);
    g.textAlign = 'right';
    g.fillStyle = l.pct > 0.004 ? '#3fbf7f' : l.pct < -0.004 ? '#ff8a8a' : '#c7cdd6'; g.font = font(700, 36);
    g.fillText(pct(l.pct), W - 80, y);
    g.textAlign = 'left';
  });
  if (!lifts.length) { g.fillStyle = '#a7a3b5'; g.font = font(500, 34); g.fillText('No lifts to compare yet', 80, 640); }

  // Bottom facts.
  const facts: [string, string][] = [];
  if (!hideBody && r.weight?.change != null) facts.push([`${sgn(r.weight.change)} kg`, 'weight']);
  if (!hideBody && r.waist && r.waist.since < r.range.from) facts.push([`${sgn(r.waist.change)} cm`, 'waist']);
  if (r.food) facts.push([`${r.food.kcal}`, 'kcal a day']);
  if (r.food) facts.push([`${r.food.protein} g`, 'protein a day']);
  if (facts.length < 4 && r.cardio.sessions) facts.push([String(r.cardio.sessions), 'cardio']);
  if (facts.length < 4 && r.steps) facts.push([r.steps.toLocaleString('en-GB'), 'steps a day']);
  const fy = 1100;
  g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(80, fy - 80, W - 160, 2);
  facts.slice(0, 4).forEach(([v, l], i) => {
    const x = 80 + i * 235;
    g.fillStyle = '#ffffff'; g.font = font(700, 50); g.fillText(v, x, fy);
    g.fillStyle = '#a7a3b5'; g.font = font(500, 28); g.fillText(l, x, fy + 40);
  });
  if (r.bestMonth) {
    const m = new Date(`${r.bestMonth.month}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
    g.fillStyle = '#a98bff'; g.font = font(650, 34);
    g.fillText(`Best month ${m}${r.bestMonth.formPct !== null ? `, ${pct(r.bestMonth.formPct / 100)} strength` : `, ${r.bestMonth.sessions} sessions`}`, 80, H - 90);
  } else if (r.best) {
    g.fillStyle = '#a98bff'; g.font = font(650, 34);
    g.fillText(`Best week ${shortDay(r.best.start)}–${shortDay(r.best.end)}${r.best.formPct !== null ? `, ${pct(r.best.formPct / 100)} strength` : `, ${r.best.sessions} sessions`}`, 80, H - 90);
  }
  return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
}
