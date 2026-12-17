// Monthly report (idea 54) and year in review (idea 83): one page per month or year to keep or share. "Save as PDF" uses the phone's print sheet;
// "Share picture" sends a one-image summary. A switch hides weight and waist from both.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { useTraining } from '../data/training';
import { useBody } from '../data/body';
import { useFood } from '../data/food';
import { useBodyLog } from '../data/bodylog';
import { monthReport, yearReport, reportMonths, reportYears, withYearHistory, type MonthReport } from '../data/report';
import type { BodyData } from '../data/body';
import type { FoodData } from '../data/food';
import { drawReportCard, headline, hoursText } from '../lib/reportcard';
import { shareImage } from '../lib/sharecard';
import { localDate, fmtDay } from '../lib/dates';
import { Loading, Switch } from './ui';
import { go } from '../lib/route';
import { balanceWord } from '../rules/strengthbalance';
import type { BalanceReview } from '../data/strengthbalance';

const HIDE_KEY = 'gym:report-hide-body';
const MODE_KEY = 'gym:report-mode';
const kg = (x: number) => x.toFixed(1);
const sgn = (x: number, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`;
const pct = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;
const day = (d: string) => fmtDay(d, false);

export function Report() {
  const s = useSettings();
  const [t, err] = useTraining(10 * 60_000);
  const [b] = useBody();
  const [f] = useFood();
  const [log] = useBodyLog();
  const today = localDate();
  const months = useMemo(() => (t ? reportMonths(today, t, b, f) : []), [t, b, f, today]);
  // Default: last month in the first week of a month (it has just finished), else this month.
  const [month, setMonth] = useState(() => (Number(today.slice(8)) <= 7 ? prevMonth(today) : today.slice(0, 7)));
  const [hide, setHide] = useState(() => localStorage.getItem(HIDE_KEY) === '1');
  const [state, setState] = useState('');
  // Year in review (idea 83). In January the year shown is the one just finished.
  const [mode, setMode] = useState<'month' | 'year'>(() => (localStorage.getItem(MODE_KEY) as 'month' | 'year') || 'month');
  const [year, setYear] = useState(() => (today.slice(5, 7) === '01' ? String(Number(today.slice(0, 4)) - 1) : today.slice(0, 4)));
  const years = useMemo(() => (t ? reportYears(today, t, b, f) : []), [t, b, f, today]);
  const [hist, setHist] = useState<{ year: string; b: BodyData | null; f: FoodData | null } | null>(null);
  useEffect(() => {
    if (mode !== 'year' || !b || !f || hist?.year === year) return;
    let live = true;
    withYearHistory(`${year}-01-01`, b, f).then((x) => { if (live) setHist({ year, ...x }); });
    return () => { live = false; };
  }, [mode, year, b, f]);
  const r = useMemo(() => {
    if (!s || !t) return null;
    if (mode === 'month') return monthReport(month, today, t, b, f, log, s);
    const h = hist?.year === year ? hist : null;
    return yearReport(year, today, t, h?.b ?? b, h?.f ?? f, log, s);
  }, [s, t, b, f, log, month, today, mode, year, hist]);
  if (!s || !t || !r) return <Loading err={err} />;

  const list = mode === 'month' ? months : years;
  const cur = mode === 'month' ? month : year;
  const i = list.indexOf(cur);
  const older = i >= 0 ? list[i + 1] : list.find((m) => m < cur);
  const newer = i > 0 ? list[i - 1] : [...list].reverse().find((m) => m > cur);
  const pick = (x: string) => (mode === 'month' ? setMonth(x) : setYear(x));
  const pickMode = (m: 'month' | 'year') => { setMode(m); localStorage.setItem(MODE_KEY, m); };

  async function share() {
    setState('…');
    const blob = await drawReportCard(r!, hide);
    const res = blob ? await shareImage(blob, `report-${cur}.png`) : 'failed';
    setState(res === 'saved' ? 'Saved' : res === 'failed' ? 'Could not share' : '');
    setTimeout(() => setState(''), 2500);
  }

  return (
    <div class="report">
      <section class="card report-actions no-print">
        <div class="segmented" role="group" aria-label="Report period">
          <button class={mode === 'month' ? 'seg on' : 'seg'} aria-pressed={mode === 'month'} onClick={() => pickMode('month')}>Month</button>
          <button class={mode === 'year' ? 'seg on' : 'seg'} aria-pressed={mode === 'year'} onClick={() => pickMode('year')}>Year in review</button>
        </div>
        <div class="month-pick">
          <button class="icon-btn" aria-label={`Previous ${mode}`} disabled={!older} onClick={() => older && pick(older)}>‹</button>
          <strong>{r.range.label}</strong>
          <button class="icon-btn" aria-label={`Next ${mode}`} disabled={!newer} onClick={() => newer && pick(newer)}>›</button>
        </div>
        <div class="report-buttons">
          <button class="primary pill" onClick={() => window.print()}>Save as PDF</button>
          <button class="secondary pill" onClick={share}>{state || 'Share picture'}</button>
        </div>
        <Switch label="Hide weight and waist" hint="For sharing: leaves body numbers out of the page, the PDF and the picture." checked={hide}
          onChange={(v) => { setHide(v); localStorage.setItem(HIDE_KEY, v ? '1' : '0'); }} />
        <p class="muted small">Save as PDF opens the print sheet: pick Save to Files (iPhone) or Save as PDF.</p>
      </section>
      <ReportBody r={r} hide={hide} />
    </div>
  );
}

function prevMonth(today: string) {
  const [y, m] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
}

export function ReportBody({ r, hide }: { r: MonthReport; hide: boolean }) {
  const tr = r.training;
  const yr = r.range.kind === 'year';
  const unit = yr ? 'year' : 'month';
  const from = r.dataFrom;
  const late = (d: string | null | undefined) => (d && d > addDaysStr(r.range.from, 20) ? ` (from ${day(d)})` : '');
  const empty = !tr.sessions && !r.weight && !r.food && !r.sleep;
  return (
    <>
      <header class="report-head">
        <span class="muted small">{yr ? 'Year in review' : 'Monthly report'}{r.range.partial ? `, so far (to ${day(r.range.to)})` : ''}</span>
        <h1>{r.range.label}</h1>
      </header>
      {empty && <section class="card empty">Nothing logged in this {unit}.</section>}

      <section class="card report-tiles">
        {headline(r).map(([v, l]) => <div class="tile"><strong>{v}</strong><span>{l}</span></div>)}
      </section>

      {tr.sessions > 0 && (
        <section class="card">
          <h2 class="card-title">Training</h2>
          <div class="facts">
            <div class="fact"><span>Sessions</span><strong>{tr.sessions}</strong><small>{tr.byType.map(([k, n]) => `${n} ${k.toLowerCase()}`).join(', ')}</small></div>
            <div class="fact"><span>Working sets</span><strong>{tr.sets}</strong>{tr.minutes !== null && <small>{tr.minutes} min a session</small>}</div>
            <div class="fact"><span>Lifted</span><strong>{tr.volume >= 10000 ? `${(tr.volume / 1000).toFixed(1)} t` : `${tr.volume.toLocaleString('en-GB')} kg`}</strong></div>
            <div class="fact"><span>New bests</span><strong>{tr.bests}</strong><small>estimated 1-rep max</small></div>
          </div>
          {tr.formPct !== null && <p class="muted small">On average your sessions were {pct(tr.formPct / 100)} against your usual strength for each lift.</p>}
        </section>
      )}

      {r.lifts.length > 0 && (
        <section class="card">
          <h2 class="card-title">Strength per lift</h2>
          <p class="muted small">Estimated 1-rep max: the last session before the {unit} (or its first) against the best of its last two.{yr ? ' Your 15 most trained lifts.' : ''}</p>
          <table class="report-table">
            <thead><tr><th>Lift</th><th>Start</th><th>End</th><th>Change</th></tr></thead>
            <tbody>
              {r.lifts.map((l) => (
                <tr>
                  <td>{l.name}</td><td>{kg(l.start)}</td><td>{kg(l.end)}</td>
                  <td class={l.pct > 0.004 ? 'up' : l.pct < -0.004 ? 'down' : ''}>{pct(l.pct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {r.balance && <BalanceCard v={r.balance} partial={r.range.partial} />}

      {!hide && (r.weight || r.waist) && (
        <section class="card">
          <h2 class="card-title">Body{late(from?.weight)}</h2>
          <div class="facts">
            {r.weight && <div class="fact"><span>Weight (7-day average)</span><strong>{r.weight.end !== null ? `${kg(r.weight.end)} kg` : '–'}</strong>
              <small>{r.weight.change !== null && r.weight.start !== null ? `${sgn(r.weight.change, 2)} kg from ${kg(r.weight.start)}` : `${r.weight.weighIns} weigh-ins`}</small></div>}
            {r.weight?.perWeek != null && <div class="fact"><span>Trend</span><strong>{sgn(r.weight.perWeek, 2)} kg/wk</strong><small>{r.weight.weighIns} weigh-ins</small></div>}
            {r.waist && <div class="fact"><span>Waist</span><strong>{r.waist.end} cm</strong>
              <small>{r.waist.since < r.range.from || r.waist.change !== 0 ? `${sgn(r.waist.change)} cm since ${day(r.waist.since)}` : `taped ${day(r.waist.since)}`}</small></div>}
            {r.waist?.bf != null && <div class="fact"><span>Body fat (Navy)</span><strong>{r.waist.bf}%</strong></div>}
          </div>
        </section>
      )}

      {r.food && (
        <section class="card">
          <h2 class="card-title">Food{late(from?.food)}</h2>
          <div class="facts">
            <div class="fact"><span>Calories a day</span><strong>{r.food.kcal}</strong>{r.food.target && <small>target {r.food.target.kcal}</small>}</div>
            <div class="fact"><span>Protein a day</span><strong>{r.food.protein} g</strong>{r.food.target && <small>floor {r.food.target.protein} g</small>}</div>
            {r.food.carbs !== null && <div class="fact"><span>Carbs / fat</span><strong>{r.food.carbs} / {r.food.fat} g</strong></div>}
            <div class="fact"><span>On target</span><strong>{r.food.rated ? `${r.food.on} of ${r.food.rated}` : '–'}</strong><small>{r.food.days} days logged</small></div>
          </div>
        </section>
      )}

      {(r.sleep || r.cardio.sessions > 0 || r.steps) && (
        <section class="card">
          <h2 class="card-title">Sleep and recovery{late(from?.sleep)}</h2>
          <div class="facts">
            {r.sleep?.hours != null && <div class="fact"><span>Sleep a night</span><strong>{hoursText(r.sleep.hours)}</strong><small>{r.sleep.short} short night{r.sleep.short === 1 ? '' : 's'}</small></div>}
            {r.sleep?.score != null && <div class="fact"><span>Recovery score</span><strong>{r.sleep.score}</strong><small>average</small></div>}
            {r.sleep?.hrv != null && <div class="fact"><span>HRV</span><strong>{r.sleep.hrv} ms</strong></div>}
            {r.sleep?.rhr != null && <div class="fact"><span>Resting HR</span><strong>{r.sleep.rhr}</strong></div>}
            {r.cardio.sessions > 0 && <div class="fact"><span>Cardio</span><strong>{r.cardio.sessions}</strong><small>{r.cardio.minutes} min</small></div>}
            {r.steps !== null && <div class="fact"><span>Steps a day</span><strong>{r.steps.toLocaleString('en-GB')}</strong></div>}
          </div>
        </section>
      )}

      {yr && r.months && r.months.some((m) => m.sessions > 0) && <MonthBars r={r} />}

      {(r.best || r.helped.length > 0 || r.held.length > 0) && (
        <section class="card">
          <h2 class="card-title">Highlights</h2>
          {r.bestMonth && <p><strong>Best month:</strong> {longMonth(r.bestMonth.month)}, {r.bestMonth.sessions} session{r.bestMonth.sessions === 1 ? '' : 's'}
            {r.bestMonth.formPct !== null ? `, lifts ${pct(r.bestMonth.formPct / 100)} against your usual` : ''}.</p>}
          {r.best && <p><strong>Best week:</strong> {day(r.best.start)} to {day(r.best.end)}, {r.best.sessions} session{r.best.sessions === 1 ? '' : 's'}
            {r.best.formPct !== null ? `, lifts ${pct(r.best.formPct / 100)} against your usual` : ''}.</p>}
          {r.helped.length > 0 && <p><strong>Helped most:</strong> {r.helped.slice(0, 2).map((d) => `${d.label} (${pct(d.pct / 100)})`).join(', ')}.</p>}
          {r.held.length > 0 && <p><strong>Held you back:</strong> {r.held.slice(0, 2).map((d) => `${d.label} (${pct(d.pct / 100)})`).join(', ')}.</p>}
          {(r.helped.length > 0 || r.held.length > 0) && <p class="muted small">From your own strength model: each factor's average effect on this {unit}'s sessions, against your usual days.</p>}
        </section>
      )}
      <p class="muted small report-foot">From my gym app · {fmtDay(localDate(), false)}</p>
    </>
  );
}

const longMonth = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
const addDaysStr = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Year in review: sessions per month as bars, the best month highlighted, strength against usual under each. */
function MonthBars({ r }: { r: MonthReport }) {
  const ms = r.months!;
  const top = Math.max(1, ...ms.map((m) => m.sessions));
  return (
    <section class="card">
      <h2 class="card-title">Month by month</h2>
      <div class="month-bars" role="img" aria-label={ms.map((m) => `${m.label} ${m.sessions} sessions`).join(', ')}>
        {ms.map((m) => (
          <div class={'mb' + (r.bestMonth?.month === m.month ? ' best' : '')}>
            <span class="mb-n">{m.sessions || ''}</span>
            <i style={{ height: `${(m.sessions / top) * 100}%` }} />
            <span class="mb-l">{m.label.slice(0, 1)}</span>
          </div>
        ))}
      </div>
      <p class="muted small">Sessions a month{r.bestMonth ? `; ${longMonth(r.bestMonth.month)} is highlighted as your best` : ''}.</p>
    </section>
  );
}

const MUSCLE: Record<string, string> = {
  chest: 'Chest', front_delts: 'Front delts', side_delts: 'Side delts', rear_delts: 'Rear delts', triceps: 'Triceps', biceps: 'Biceps', forearms: 'Forearms',
  upper_back: 'Upper back', lats: 'Lats', lower_back: 'Lower back', quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', adductors: 'Adductors', calves: 'Calves',
};
const mName = (m: string) => MUSCLE[m] ?? m;

const SITE: Record<string, string> = { shoulders: 'Shoulders', chest: 'Chest', biceps_flexed: 'Arm', forearm: 'Forearm', quad: 'Thigh', calf: 'Calf', neck: 'Neck' };

/** Muscle balance (0.53.2): how developed each muscle is now against the others (strength standards and tape proportions). */
function BalanceCard({ v, partial }: { v: BalanceReview; partial: boolean }) {
  const b = v.balance;
  const lag = new Map(b.lagging.map((l) => [l.muscle, l.why]));
  const ahead = new Set(b.ahead.map((l) => l.muscle));
  const change = (c: BalanceReview['changes'][number]) => {
    const n = mName(c.muscle);
    switch (c.kind) {
      case 'sets': return `${n}: one more set of ${c.exercise} (${c.from} to ${c.to}), about ${c.perWeek} more set${c.perWeek === 1 ? '' : 's'} a week.`;
      case 'move': return `${n}: one set moved from ${c.donor.exercise} (${mName(c.donor.muscle).toLowerCase()}, ${c.donor.from} to ${c.donor.to}) to ${c.exercise} (${c.from} to ${c.to})${c.sameDay ? `, both on ${c.day} day, same session length` : ', same sets a week'}.`;
      case 'less': return `${n} (ahead on strength and size): one set less of ${c.exercise} (${c.from} to ${c.to}).`;
      case 'first': return `${n}: do ${c.exercise} first on ${c.day} day.`;
      case 'swap': return `${n}: swap ${c.exercise} for ${c.toName}.`;
      default: return `${n}: ${c.why}`;
    }
  };
  const tag = (m: string) => (lag.get(m) === 'size' ? ' (size)' : lag.get(m) === 'both' ? ' (both)' : '');
  const shown = v.history.filter((h) => h.score !== null);
  return (
    <section class="card">
      <h2 class="card-title">Muscle balance</h2>
      <div class="balance-head">
        <strong class="balance-score">{b.score}</strong>
        <span><b>{balanceWord(b.score)}</b><small class="muted"> out of 100{partial ? ' · so far' : ''} · strength {b.strength}{b.sizeScore !== null ? ` · size ${b.sizeScore}` : ''}</small></span>
      </div>
      {shown.length > 1 && <p class="muted small">Month by month: {shown.map((h) => `${longMonth(h.month).slice(0, 3)} ${h.score}`).join(' · ')}</p>}
      <div class="balance-bars">
        {b.muscles.map((m) => (
          <div class={'bb' + (lag.has(m.muscle) ? ' lag' : ahead.has(m.muscle) ? ' ahead' : '')}>
            <span class="bb-name">{mName(m.muscle)}{tag(m.muscle)}</span>
            <span class="bb-track pct"><i style={{ width: `${m.pct}%`, left: 0 }} /><b style={{ left: `${b.medianPct}%` }} /></span>
            <span class="bb-val">{m.pct}th</span>
          </div>
        ))}
      </div>
      <p class="muted small">Strength percentile among men of your bodyweight (Strength Level standards; the line is your typical muscle). Machines differ, so read it between muscles more than against other people.</p>
      {b.size ? (
        <table class="report-table">
          <thead><tr><th>Tape</th><th>Now</th><th>In proportion</th><th></th></tr></thead>
          <tbody>{b.size.map((z) => (
            <tr><td>{SITE[z.site] ?? z.site}</td><td>{z.cm.toFixed(1)}</td><td>{z.ideal.toFixed(1)}</td>
              <td class={z.dev >= 5 ? 'up' : z.dev <= -5 ? 'down' : ''}>{Math.round(z.dev) > 0 ? '+' : Math.round(z.dev) < 0 ? '−' : ''}{Math.abs(Math.round(z.dev))}%</td></tr>
          ))}</tbody>
        </table>
      ) : <p class="muted small">Tape check-ins add a size part (3+ sites).</p>}
      {b.size && <p class="muted small">Classic proportions (McCallum): arm 36% of chest, forearm 29%, thigh 53%, calf 34%, neck 37%, shoulders 1.13 × chest, scaled to your typical site.</p>}
      {b.pairGaps.length > 0 && (
        <p class="small">{b.pairGaps.map((g) => `${g.label}: ${g.gap < 0.15 ? 'level' : `${g.ahead} stronger`}`).join(' · ')}</p>
      )}
      {v.changes.length > 0 ? (
        <>
          <p><strong>Suggested change for next month</strong></p>
          <ul class="small">{v.changes.map((c) => <li>{change(c)}</li>)}</ul>
          <button class="secondary no-print" onClick={() => go('tips')}>Apply in Tips</button>
        </>
      ) : <p class="small">No muscle is clearly behind the others: keep the program as it is.</p>}
    </section>
  );
}
