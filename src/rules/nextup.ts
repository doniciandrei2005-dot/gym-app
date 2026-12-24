// "Next up" on Today: what is left to do, the most pressing first, and what is already done. Pure.

export type TodoKey = 'weigh' | 'checkin' | 'due' | 'session' | 'ride' | 'target' | 'plan' | 'creatine' | 'finish';
export interface Todo {
  key: TodoKey; label: string; /** Short line under the label. */ detail?: string;
  /** done = finished today; todo = still open; soft = there if you want it, never pushed (a session on a rest day). */
  state: 'todo' | 'done' | 'soft';
}

/** These cards have nothing left to show once they are done. */
export const EMPTY_WHEN_DONE: TodoKey[] = ['weigh', 'due', 'ride'];

/** Which one shows whole: the one you tapped while it still has something to show, else the first open one. */
export function openTodo(tapped: TodoKey | null, x: { first: Todo | null; then: Todo[]; done: Todo[] }): TodoKey | null {
  const has = !!tapped && ([x.first, ...x.then].some((t) => t?.key === tapped) || (x.done.some((t) => t.key === tapped) && !EMPTY_WHEN_DONE.includes(tapped)));
  return has ? tapped : x.first?.key ?? null;
}

/** The day's order: scale and check-in in the morning, then training, then the evening's odds and ends. */
const ORDER: TodoKey[] = ['weigh', 'checkin', 'due', 'session', 'ride', 'target', 'plan', 'creatine', 'finish'];

export function nextUp(items: (Todo | null | undefined | false)[], o: { hour: number; /** The morning check-in matters today (numbers look off). */ ask: boolean; /** A session is running. */ running: boolean }): { first: Todo | null; then: Todo[]; done: Todo[] } {
  const rank = (t: Todo) => {
    if (t.key === 'session' && o.running) return -2;
    if (t.key === 'checkin' && o.ask) return -1;
    // Nobody fills in the morning in the evening: it moves to the end.
    if (t.key === 'checkin' && o.hour >= 15) return 20;
    return ORDER.indexOf(t.key) + (t.state === 'soft' ? 30 : 0);
  };
  const xs = items.filter((x): x is Todo => !!x);
  const open = xs.filter((x) => x.state !== 'done').sort((a, b) => rank(a) - rank(b));
  const first = open[0]?.state === 'todo' ? open[0] : null;
  return { first, then: open.filter((x) => x !== first), done: xs.filter((x) => x.state === 'done').sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key)) };
}
