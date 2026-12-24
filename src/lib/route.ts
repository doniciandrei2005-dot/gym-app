import { useEffect, useState } from 'preact/hooks';

export type Route = 'today' | 'train' | 'food' | 'body' | 'stats' | 'settings' | 'program' | 'cardio' | 'game' | 'tips' | 'report' | 'lab' | 'programlab';
const ROUTES: Route[] = ['today', 'train', 'food', 'body', 'stats', 'settings', 'program', 'cardio', 'game', 'tips', 'report', 'lab', 'programlab'];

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

const TOPIC = 'gym:stats-topic';
/** Opens Progress on one of its topics (Training, Body, Food, Recovery, Cardio). */
export function goStats(topic: string) { sessionStorage.setItem(TOPIC, topic); go('stats'); }
/** The topic to open on, once; null for the overview. */
export function takeTopic(): string | null { const v = sessionStorage.getItem(TOPIC); sessionStorage.removeItem(TOPIC); return v; }
