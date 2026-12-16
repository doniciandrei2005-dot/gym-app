// Voice logging (idea 63): what was said, as a set. "100 for 8", "100 x 8", "100 kilos 8 reps", "8 reps", "same".

const WORDS: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };

export type Heard = { weight: number | null; reps: number | null; same?: boolean; undo?: boolean } | null;

export function parseSpoken(text: string): Heard {
  let t = text.toLowerCase().trim().replace(/,/g, '.').replace(/\b(and a half)\b/g, '.5');
  for (const [w, n] of Object.entries(WORDS)) t = t.replace(new RegExp(`\\b${w}\\b`, 'g'), String(n));
  if (/\b(undo|scratch that|delete)\b/.test(t)) return { weight: null, reps: null, undo: true };
  if (/\b(same|as planned|done|logged?)\b/.test(t) && !/\d/.test(t)) return { weight: null, reps: null, same: true };
  const nums = [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  if (!nums.length) return null;
  const repsWord = /\d+\s*(reps?|times)\b/.exec(t);
  // "8 reps at 100": the number said with "reps" is the reps, the other one the weight.
  if (nums.length >= 2 && repsWord) {
    const r = Number(/\d+(?:\.\d+)?/.exec(repsWord[0])![0]);
    const k = nums.indexOf(r);
    if (k > 0 || (k === 0 && nums.length === 2)) return { weight: nums[k === 0 ? 1 : 0], reps: Math.round(r) };
  }
  if (nums.length >= 2) return { weight: nums[0], reps: Math.round(nums[1]) };
  if (repsWord) return { weight: null, reps: Math.round(nums[0]) };
  if (/\b(kg|kilos?|kilograms?)\b/.test(t)) return { weight: nums[0], reps: null };
  return { weight: null, reps: Math.round(nums[0]) };
}
