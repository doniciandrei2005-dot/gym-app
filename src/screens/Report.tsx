// Monthly report (idea 54): one page per month to keep or share. "Save as PDF" uses the phone's print sheet;
// "Share picture" sends a one-image summary. A switch hides weight and waist from both.
import { useMemo, useState } from 'preact/hooks';
import { useSettings } from '../lib/settings';
import { useTraining } from '../data/training';
import { useBody } from '../data/body';
import { useFood } from '../data/food';
import { useBodyLog } from '../data/bodylog';
import { monthReport, reportMonths, type MonthReport } from '../data/report';
import { drawReportCard, headline, hoursText } from '../lib/reportcard';
import { shareImage } from '../lib/sharecard';
import { localDate, fmtDay } from '../lib/dates';
import { Loading, Switch } from './ui';

const HIDE_KEY = 'gym:report-hide-body';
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
  const r = useMemo(() => (s && t ? monthReport(month, today, t, b, f, log, s) : null), [s, t, b, f, log, month, today]);
  if (!s || !t || !r) return <Loading err={err} />;

  const i = months.indexOf(month);
  const older = i >= 0 ? months[i + 1] : months.find((m) => m < month);
  const newer = i > 0 ? months[i - 1] : [...months].reverse().find((m) => m > month);

  async function share() {
    setState('…');
    const blob = await drawReportCard(r!, hide);
    const res = blob ? await shareImage(blob, `report-${month}.png`) : 'failed';
    setState(res === 'saved' ? 'Saved' : res === 'failed' ? 'Could not share' : '');
    setTimeout(() => setState(''), 2500);
  }

  return (
    <div class="report">
      <section class="card report-actions no-print">
        <div class="month-pick">
          <button class="icon-btn" aria-label="Previous month" disabled={!older} onClick={() => older && setMonth(older)}>‹</button>
          <strong>{r.range.label}</strong>
          <button class="icon-btn" aria-label="Next month" disabled={!newer} onClick={() => newer && setMonth(newer)}>›</button>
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
  const empty = !tr.sessions && !r.weight && !r.food && !r.sleep;
  return (
    <>
      <header class="report-head">
        <span class="muted small">Monthly report{r.range.partial ? `, so far (to ${day(r.range.to)})` : ''}</span>
        <h1>{r.range.label}</h1>
      </header>
      {empty && <section class="card empty">Nothing logged in this month.</section>}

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
          <p class="muted small">Estimated 1-rep max: the last session before the month (or its first) against the best of its last two.</p>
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

      {!hide && (r.weight || r.waist) && (
        <section class="card">
          <h2 class="card-title">Body</h2>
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
          <h2 class="card-title">Food</h2>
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
          <h2 class="card-title">Sleep and recovery</h2>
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

      {(r.best || r.helped.length > 0 || r.held.length > 0) && (
        <section class="card">
          <h2 class="card-title">Highlights</h2>
          {r.best && <p><strong>Best week:</strong> {day(r.best.start)} to {day(r.best.end)}, {r.best.sessions} session{r.best.sessions === 1 ? '' : 's'}
            {r.best.formPct !== null ? `, lifts ${pct(r.best.formPct / 100)} against your usual` : ''}.</p>}
          {r.helped.length > 0 && <p><strong>Helped most:</strong> {r.helped.slice(0, 2).map((d) => `${d.label} (${pct(d.pct / 100)})`).join(', ')}.</p>}
          {r.held.length > 0 && <p><strong>Held you back:</strong> {r.held.slice(0, 2).map((d) => `${d.label} (${pct(d.pct / 100)})`).join(', ')}.</p>}
          {(r.helped.length > 0 || r.held.length > 0) && <p class="muted small">From your own strength model: each factor's average effect on this month's sessions, against your usual days.</p>}
        </section>
      )}
      <p class="muted small report-foot">From my gym app · {fmtDay(localDate(), false)}</p>
    </>
  );
}
