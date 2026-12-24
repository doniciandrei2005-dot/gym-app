// Day types of a program. Push, pull and legs, or upper and lower (Program lab).
export const DAY_NAME: Record<string, string> = { push: 'Push', pull: 'Pull', legs: 'Legs', upper: 'Upper', lower: 'Lower', abs: 'Abs' };
export const dayLabel = (d: string) => DAY_NAME[d] ?? d.charAt(0).toUpperCase() + d.slice(1);

/** Which half of the body a day trains; null for a day that is neither. */
export const halfOf = (d: string): 'upper' | 'lower' | null => (d === 'legs' || d === 'lower' ? 'lower' : d === 'push' || d === 'pull' || d === 'upper' ? 'upper' : null);

/** A lifting session of any program, so your history still counts after the days changed. */
export const isLiftDay = (d: string, rotation: string[]) => rotation.includes(d) || halfOf(d) !== null;
