import { useSession } from './lib/auth';
import { supabaseConfigured } from './lib/supabase';
import { useRoute, go, type Route } from './lib/route';
import { Login } from './screens/Login';
import { Today } from './screens/Today';
import { Train } from './screens/Train';
import { Body } from './screens/Body';
import { Food } from './screens/Food';
import { Stats } from './screens/Stats';
import { Settings } from './screens/Settings';
import { Program } from './screens/Program';
import { ProgramLab } from './screens/ProgramLab';
import { Cardio } from './screens/Cardio';
import { Game } from './screens/Game';
import { Tips } from './screens/Tips';
import { Report } from './screens/Report';
import { Lab } from './screens/Lab';
import { NetBar, usePullToRefresh } from './screens/shell';
import { LogSheet } from './screens/LogSheet';
import { mark } from './lib/guard';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';

/** Five places (idea 1): Train holds cardio, Progress holds body, charts and tips. Each area has its own colour (idea 5). */
type Area = 'today' | 'train' | 'food' | 'progress';
const AREA_OF: Partial<Record<Route, Area>> = { today: 'today', game: 'today', train: 'train', program: 'train', programlab: 'train', cardio: 'train', food: 'food', body: 'progress', stats: 'progress', tips: 'progress', report: 'progress', lab: 'progress' };
const TABS: { id: Route; area: Area; label: string; icon: string }[] = [
  { id: 'today', area: 'today', label: 'Today', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
  { id: 'train', area: 'train', label: 'Train', icon: 'M2 10h3v4H2zM19 10h3v4h-3zM5 7h3v10H5zM16 7h3v10h-3zM8 11h8v2H8z' },
  { id: 'food', area: 'food', label: 'Food', icon: 'M7 2v8a2 2 0 01-2 2v10H3V12a2 2 0 01-2-2V2h1.5v6h1V2h1v6h1V2zM16 2c2.5 0 4 2.5 4 6 0 2.2-1 3.6-2.5 4V22h-2.5V2z' },
  { id: 'stats', area: 'progress', label: 'Progress', icon: 'M4 20V10h3v10zM10.5 20V4h3v16zM17 20v-7h3v7z' },
];
/** Sub-pages inside an area, shown as a switch under the title. */
const SUBS: Partial<Record<Area, { id: Route; label: string }[]>> = {
  train: [{ id: 'train', label: 'Weights' }, { id: 'cardio', label: 'Cardio' }],
  progress: [{ id: 'stats', label: 'Numbers' }, { id: 'lab', label: 'Lab' }, { id: 'body', label: 'Body' }, { id: 'tips', label: 'Tips' }, { id: 'report', label: 'Report' }],
};
const TITLE: Partial<Record<Route, string>> = { today: 'Today', train: 'Train', cardio: 'Train', food: 'Food', body: 'Progress', stats: 'Progress', tips: 'Progress', report: 'Progress', lab: 'Progress', settings: 'Settings', program: 'Program', programlab: 'Program lab', game: 'Level' };
/** Last sub-page opened in an area, so the tab returns there. */
const lastSub: Partial<Record<Area, Route>> = {};

export function App() {
  const session = useSession();
  const route = useRoute();
  const { key, pull } = usePullToRefresh();
  const [logOpen, setLogOpen] = useState(false);
  const [nonce, setNonce] = useState(0);
  // A tab opens at its top: it shows at once now, so the last tab's scroll position would carry over (0.78.1).
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [route]);
  const [settingsNonce, setSettingsNonce] = useState(0);
  useEffect(() => {
    const on = () => setSettingsNonce((n) => n + 1);
    addEventListener('gym:settings-new', on);
    return () => removeEventListener('gym:settings-new', on);
  }, []);
  useEffect(() => mark(`screen ${route}`), [route, settingsNonce]);
  const area = AREA_OF[route] ?? null;
  if (area && SUBS[area]?.some((x) => x.id === route)) lastSub[area] = route;
  const subs = area ? SUBS[area] : undefined;

  if (!supabaseConfigured) {
    return (
      <main class="center">
        <h1>Setup needed</h1>
        <p class="muted">
          The database address is not set. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the
          hosting settings and redeploy.
        </p>
      </main>
    );
  }
  if (session === undefined) return <main class="center muted">Loading…</main>;
  if (session === null) return <Login />;

  return (
    <div class={'shell' + (area ? ` area-${area}` : '')}>
      <header class="top">
        {(route === 'settings' || route === 'program' || route === 'programlab' || route === 'game') && (
          <button class="icon-btn back-btn" aria-label="Back" onClick={() => (history.length > 1 ? history.back() : go(route === 'programlab' ? 'program' : route === 'program' ? 'train' : 'today'))}>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
        )}
        <span class="title">
          {route === 'today' && <span class="subtitle">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}
          {TITLE[route]}
        </span>
        {route !== 'settings' && (
          <button class="icon-btn" aria-label="Settings" onClick={() => go('settings')}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
            </svg>
          </button>
        )}
      </header>
      <NetBar />
      {pull > 0 && <div class="ptr" style={{ height: `${Math.min(pull, 90)}px` }} aria-hidden="true"><span class={pull >= 70 ? 'ptr-dot ready' : 'ptr-dot'}>{pull >= 70 ? 'Release to refresh' : 'Pull to refresh'}</span></div>}
      {subs && (
        <div class="segmented subnav" role="tablist" aria-label={TITLE[route]}>
          {subs.map((x) => <button role="tab" class={x.id === route ? 'seg on' : 'seg'} aria-selected={x.id === route} onClick={() => go(x.id)}>{x.label}</button>)}
        </div>
      )}
      <main class="content" key={`${key}-${nonce}-${settingsNonce}`}>
        {route === 'today' && <Today />}
        {route === 'train' && <Train />}
        {route === 'food' && <Food />}
        {route === 'body' && <Body />}
        {route === 'stats' && <Stats />}
        {route === 'settings' && <Settings email={session.user.email ?? ''} />}
        {route === 'program' && <Program />}
        {route === 'programlab' && <ProgramLab />}
        {route === 'cardio' && <Cardio />}
        {route === 'game' && <Game />}
        {route === 'tips' && <Tips />}
        {route === 'report' && <Report />}
        {route === 'lab' && <Lab />}
      </main>
      <nav class="tabs">
        {TABS.map((t, i) => [
          i === 2 && (
            <button class="tab log-tab" aria-label="Log something" onClick={() => setLogOpen(true)}>
              <span class="log-plus" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="26" height="26"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z" fill="currentColor" /></svg>
              </span>
            </button>
          ),
          <button class={area === t.area ? `tab active tab-${t.area}` : `tab tab-${t.area}`} aria-current={area === t.area ? 'page' : undefined}
            onClick={() => go(area === t.area ? t.id : lastSub[t.area] ?? t.id)}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d={t.icon} fill="currentColor" />
            </svg>
            <span>{t.label}</span>
          </button>,
        ])}
      </nav>
      {logOpen && <LogSheet onClose={() => setLogOpen(false)} onPick={(r) => { go(r); setNonce((n) => n + 1); }} />}
    </div>
  );
}
