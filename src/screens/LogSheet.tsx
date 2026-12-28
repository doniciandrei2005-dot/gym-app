// The "+" in the middle of the tab bar (idea 2): one place to log anything, each opening the right form.
import { Sheet } from './ui';
import type { Route } from '../lib/route';
import { setQuick, type QuickAction } from '../lib/quick';

const ITEMS: { label: string; hint: string; route: Route; quick?: QuickAction; area: string; icon: string }[] = [
  { label: 'Food', hint: 'Search and add to the current meal', route: 'food', quick: 'food', area: 'food', icon: 'M7 2v8a2 2 0 01-2 2v10H3V12a2 2 0 01-2-2V2h1.5v6h1V2h1v6h1V2zM16 2c2.5 0 4 2.5 4 6 0 2.2-1 3.6-2.5 4V22h-2.5V2z' },
  { label: 'Scan a barcode', hint: 'Food from the package', route: 'food', quick: 'scan', area: 'food', icon: 'M3 5h2v14H3zM7 5h1v14H7zM10 5h2v14h-2zM14 5h1v14h-1zM17 5h1v14h-1zM20 5h1v14h-1z' },
  { label: 'Weight', hint: "This morning's weigh-in", route: 'body', quick: 'weight', area: 'progress', icon: 'M5 4h14l2 16H3zM12 7a3 3 0 00-3 3h2a1 1 0 112 0h2a3 3 0 00-3-3z' },
  { label: 'Workout', hint: 'Start the next session', route: 'train', area: 'train', icon: 'M2 10h3v4H2zM19 10h3v4h-3zM5 7h3v10H5zM16 7h3v10h-3zM8 11h8v2H8z' },
  { label: 'Cardio', hint: 'Walk, run, stairs, bike, rower', route: 'cardio', quick: 'cardio', area: 'train', icon: 'M12 21l-1.5-1.3C5.4 15.1 2 12.1 2 8.4 2 5.4 4.4 3 7.4 3c1.7 0 3.4.8 4.6 2.1C13.2 3.8 14.9 3 16.6 3 19.6 3 22 5.4 22 8.4c0 3.7-3.4 6.7-8.5 11.3z' },
  { label: 'Morning check-in', hint: 'How you feel, and tags for the day', route: 'today', area: 'today', icon: 'M12 7a5 5 0 110 10 5 5 0 010-10zM11 1h2v3h-2zM11 20h2v3h-2zM1 11h3v2H1zM20 11h3v2h-3z' },
];

/** onPick goes to the route and redraws the screen, so it opens the form even when already there. */
export function LogSheet({ onClose, onPick }: { onClose: () => void; onPick: (r: Route) => void }) {
  function pick(i: (typeof ITEMS)[number]) {
    if (i.quick) setQuick(i.quick);
    onClose();
    onPick(i.route);
  }
  return (
    <Sheet title="Log" onClose={onClose}>
      <div class="log-grid">
        {ITEMS.map((i) => (
          <button class={`log-item area-${i.area}`} onClick={() => pick(i)}>
            <span class="log-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path d={i.icon} fill="currentColor" /></svg></span>
            <strong>{i.label}</strong>
            <small class="muted">{i.hint}</small>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
