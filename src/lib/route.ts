import { useEffect, useState } from 'preact/hooks';

export type Route = 'today' | 'train' | 'food' | 'body' | 'stats' | 'settings' | 'program' | 'cardio' | 'game' | 'tips' | 'report';
const ROUTES: Route[] = ['today', 'train', 'food', 'body', 'stats', 'settings', 'program', 'cardio', 'game', 'tips', 'report'];

function read(): Route {
  const h = location.hash.replace(/^#\/?/, '') as Route;
  return ROUTES.includes(h) ? h : 'today';
}

/** Tiny hash router: #/today, #/train, ... Keeps the app a static site with no server routes. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(read());
  useEffect(() => {
    const on = () => setRoute(read());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function go(r: Route) {
  location.hash = `/${r}`;
}
