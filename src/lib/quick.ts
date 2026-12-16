// The "+" button (log anything): it remembers what to open, the screen opens it once on arrival.
export type QuickAction = 'food' | 'scan' | 'weight' | 'cardio' | 'checkin';
const KEY = 'gym:quick';

export function setQuick(a: QuickAction) {
  try { sessionStorage.setItem(KEY, a); } catch { /* private mode: just navigate */ }
}

/** True once if `a` was asked for; clears it. */
export function takeQuick(a: QuickAction): boolean {
  try {
    if (sessionStorage.getItem(KEY) !== a) return false;
    sessionStorage.removeItem(KEY);
    return true;
  } catch { return false; }
}
