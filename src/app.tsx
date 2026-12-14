import { useSession } from './lib/auth';
import { supabaseConfigured } from './lib/supabase';
import { useRoute, go, type Route } from './lib/route';
import { Login } from './screens/Login';
import { Today } from './screens/Today';
import { Train } from './screens/Train';
import { Body } from './screens/Body';
import { Stats } from './screens/Stats';
import { Settings } from './screens/Settings';
import { Program } from './screens/Program';

const TABS: { id: Route; label: string; icon: string }[] = [
  { id: 'today', label: 'Today', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
  { id: 'train', label: 'Train', icon: 'M2 10h3v4H2zM19 10h3v4h-3zM5 7h3v10H5zM16 7h3v10h-3zM8 11h8v2H8z' },
  { id: 'body', label: 'Body', icon: 'M12 3a3 3 0 110 6 3 3 0 010-6zM7 10h10l-1.5 6H14l-.5 5h-3l-.5-5H8.5z' },
  { id: 'stats', label: 'Stats', icon: 'M4 20V10h3v10zM10.5 20V4h3v16zM17 20v-7h3v7z' },
];

export function App() {
  const session = useSession();
  const route = useRoute();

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
        <span class="title">{route === 'settings' ? 'Settings' : route === 'program' ? 'Program' : TABS.find((t) => t.id === route)?.label}</span>
        <button class="icon-btn" aria-label="Settings" onClick={() => go('settings')}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <circle cx="12" cy="8" r="4" fill="currentColor" />
            <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z" fill="currentColor" />
          </svg>
        </button>
      </header>
      <main class="content">
        {route === 'today' && <Today />}
        {route === 'train' && <Train />}
        {route === 'body' && <Body />}
        {route === 'stats' && <Stats />}
        {route === 'settings' && <Settings email={session.user.email ?? ''} />}
        {route === 'program' && <Program />}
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
