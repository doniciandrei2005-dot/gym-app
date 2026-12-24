// Pick your Today cards (idea 84, from Gentler Streak 6.0's customisable Today): which cards show and in what order.
// The headline card (score and verdict) always stays first. Pure.

export const TODAY_CARDS = ['game', 'weigh', 'sleep', 'next', 'glance', 'outlook', 'drinks', 'checkin', 'due', 'movement', 'cardio'] as const;
export type TodayCard = typeof TODAY_CARDS[number];
/** Cards that ask something of you: they live in Next up, in the order of the day (rules/nextup.ts). */
export const NEXT_CARDS: TodayCard[] = ['weigh', 'checkin', 'due', 'next', 'cardio'];
export const TODAY_LABEL: Record<TodayCard, string> = {
  game: 'Level and quests', weigh: 'Morning weigh-in reminder', sleep: 'Sleep', next: 'Next session', glance: 'Food, steps and weight', outlook: 'Next 7 days',
  drinks: 'Drinks', checkin: 'This morning (check-in)', due: 'Check-in due', movement: 'Movement and fitness', cardio: 'Cardio',
};

/**
 * The cards in your order: saved keys first (unknown ones dropped), then any card added since, in its default place.
 * Hidden cards are left out, except `due` and `checkin` while they need you (passed in `needed`).
 */
export function todayLayout(order: string[] | undefined, hidden: string[] | undefined, needed: TodayCard[] = []): TodayCard[] {
  const known = new Set<string>(TODAY_CARDS);
  const saved = (order ?? []).filter((k): k is TodayCard => known.has(k));
  const out: TodayCard[] = [...new Set(saved)];
  for (const k of TODAY_CARDS) {
    if (out.includes(k)) continue;
    // A card new since you last saved goes after the card before it in the default order.
    const i = TODAY_CARDS.indexOf(k);
    const prev = TODAY_CARDS.slice(0, i).reverse().find((p) => out.includes(p));
    out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, k);
  }
  const hide = new Set(hidden ?? []);
  return out.filter((k) => !hide.has(k) || needed.includes(k));
}

/** Moves one card up (-1) or down (+1) in the full order. */
export function moveCard(order: TodayCard[], key: TodayCard, dir: -1 | 1): TodayCard[] {
  const i = order.indexOf(key), j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return order;
  const out = [...order];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/**
 * Morning weigh-in reminder: shows until you weigh in, until `untilHour` (local), unless you said "Not today"
 * or you are away on a trip (no scale; the first weigh-ins after it are flagged anyway).
 */
export function weighReminder(o: { hour: number; weighedToday: boolean; untilHour: number; skippedToday: boolean; onTrip: boolean }): boolean {
  return !o.weighedToday && !o.skippedToday && !o.onTrip && o.hour < o.untilHour;
}
