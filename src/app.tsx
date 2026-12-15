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
import { Cardio } from './screens/Cardio';
import { Game } from './screens/Game';
import { Tips } from './screens/Tips';
import { NetBar, usePullToRefresh } from './screens/shell';

const TABS: { id: Route; label: string; icon: string }[] = [
  { id: 'today', label: 'Today', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
  { id: 'train', label: 'Train', icon: 'M2 10h3v4H2zM19 10h3v4h-3zM5 7h3v10H5zM16 7h3v10h-3zM8 11h8v2H8z' },
  { id: 'cardio', label: 'Cardio', icon: 'M12 21l-1.5-1.3C5.4 15.1 2 12.1 2 8.4 2 5.4 4.4 3 7.4 3c1.7 0 3.4.8 4.6 2.1C13.2 3.8 14.9 3 16.6 3 19.6 3 22 5.4 22 8.4c0 3.7-3.4 6.7-8.5 11.3z' },
  { id: 'food', label: 'Food', icon: 'M7 2v8a2 2 0 01-2 2v10H3V12a2 2 0 01-2-2V2h1.5v6h1V2h1v6h1V2zM16 2c2.5 0 4 2.5 4 6 0 2.2-1 3.6-2.5 4V22h-2.5V2z' },
  { id: 'body', label: 'Body', icon: 'M12 3a3 3 0 110 6 3 3 0 010-6zM7 10h10l-1.5 6H14l-.5 5h-3l-.5-5H8.5z' },
  { id: 'stats', label: 'Stats', icon: 'M4 20V10h3v10zM10.5 20V4h3v16zM17 20v-7h3v7z' },
  { id: 'tips', label: 'Tips', icon: 'M9 21h6v-1.5H9zM12 2a7 7 0 00-4 12.7V18h8v-3.3A7 7 0 0012 2z' },
];

export function App() {
  const session = useSession();
  const route = useRoute();
  const { key, pull } = usePullToRefresh();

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
    <div class="shell">
      <header class="top">
        {(route === 'settings' || route === 'program' || route === 'game') && (
          <button class="icon-btn back-btn" aria-label="Back" onClick={() => (history.length > 1 ? history.back() : go(route === 'program' ? 'train' : 'today'))}>
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
        )}
        <span class="title">
          {route === 'today' && <span class="subtitle">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>}
          {route === 'settings' ? 'Settings' : route === 'program' ? 'Program' : route === 'game' ? 'Level' : TABS.find((t) => t.id === route)?.label}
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
      <main class="content" key={key}>
        {route === 'today' && <Today />}
        {route === 'train' && <Train />}
        {route === 'food' && <Food />}
        {route === 'body' && <Body />}
        {route === 'stats' && <Stats />}
        {route === 'settings' && <Settings email={session.user.email ?? ''} />}
        {route === 'program' && <Program />}
        {route === 'cardio' && <Cardio />}
        {route === 'game' && <Game />}
        {route === 'tips' && <Tips />}
      </main>
      <nav class="tabs">
        {TABS.map((t) => (
          <button class={route === t.id || (t.id === 'train' && route === 'program') ? 'tab active' : 'tab'} onClick={() => go(t.id)}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d={t.icon} fill="currentColor" />
            </svg>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
