// Today: a day without food gets an estimate in one tap (idea 178), one day at a time.
import { useState } from 'preact/hooks';
import type { Settings } from '../../config/defaults';
import { saveDay, type FoodData } from '../../data/food';
import { foodGaps, gapEstimate, usualDay } from '../../rules/foodgaps';
import { addDays, fmtDay, localDate } from '../../lib/dates';
import { goFood } from '../../lib/route';

const KEY = 'gym:food-gap-skip';
const skipped = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const store = (xs: string[]) => localStorage.setItem(KEY, JSON.stringify(xs.filter((d) => d >= addDays(localDate(), -10))));

export function FoodGap({ f, s, update }: { f: FoodData; s: Settings; update: (f: FoodData) => void }) {
  const today = localDate();
  const [last, setLast] = useState<{ date: string; kcal: number | null } | null>(null);
  const skip = skipped();
  const date = foodGaps(today, f.entries, f.days, s.nutrition, (d) => skip.includes(d))[0];
  const usual = usualDay(today, f.entries, f.days, s.nutrition);
  const fill = async (d: string, more: boolean) => {
    const e = gapEstimate(usual!, more);
    update(await saveDay(f, d, e)); setLast({ date: d, kcal: e.kcal! });
  };
  const undo = async () => {
    if (!last) return;
    if (last.kcal === null) store(skipped().filter((d) => d !== last.date));
    else update(await saveDay(f, last.date, { status: null, kcal: null, protein: null, carbs: null, fat: null }));
    setLast(null);
  };
  if (!last && (!date || !usual)) return null;
  const kcal = (more: boolean) => gapEstimate(usual!, more).kcal!.toLocaleString('en-GB');
  return (
    <section class="card food-gap">
      {last && <p class="small">{fmtDay(last.date, false)}: {last.kcal === null ? 'left empty' : `saved as about ${last.kcal.toLocaleString('en-GB')} kcal`}. <button class="link inline" onClick={undo}>Undo</button></p>}
      {date && usual && (
        <>
          <p><strong>No food logged on {fmtDay(date, false)}.</strong> <span class="muted">How much was it, roughly?</span></p>
          <div class="row-gap">
            <button class="secondary" onClick={() => fill(date, false)}>About usual<small class="muted">{kcal(false)} kcal</small></button>
            <button class="secondary" onClick={() => fill(date, true)}>More<small class="muted">{kcal(true)} kcal</small></button>
          </div>
          <div class="row-gap">
            <button class="link" onClick={() => goFood(date)}>Log the foods</button>
            <button class="link" onClick={() => { store([...skipped(), date]); setLast({ date, kcal: null }); }}>Leave empty</button>
          </div>
        </>
      )}
    </section>
  );
}
