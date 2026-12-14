// Original front and back anatomy figure: each muscle is drawn at its place, grows or shrinks with its strength
// change, and is coloured by it (stronger / weaker, deeper colour = bigger change). Tap a muscle for its number.
// Shapes are drawn for one half (x 0-100, body centre at x 100) and mirrored for the other half.
import { useState } from 'preact/hooks';
import { figureScale } from '../../rules/stats';

/** A muscle: its group key, its outline, and optional inner lines (fibres, heads) that grow with it. */
type M = [muscle: string, d: string, lines?: string[]];

/** Body outline, one half: head, neck, arm and hand, torso, leg and foot. */
const OUTLINE = 'M100 10 C89 10 83 18 83 31 C83 42 87 50 93 55 L92 66 C84 70 74 73 64 75 C51 77 43 87 43 101 C41 119 43 137 47 156 '
  + 'C43 176 37 200 37 228 C33 236 29 250 31 262 C34 267 41 264 43 257 L45 246 C49 238 50 233 50 228 C54 205 60 182 62 162 '
  + 'C64 150 66 132 68 118 C68 140 71 164 74 182 C72 194 65 206 63 230 C61 260 63 290 69 322 C69 340 65 362 69 386 '
  + 'C73 401 77 413 75 424 C75 433 92 435 94 428 C96 418 92 408 92 395 C94 370 96 346 92 325 C96 300 98 272 99 246 L100 242 Z';

const FRONT: M[] = [
  ['upper_back', 'M90 63 C86 68 78 72 70 75 L94 77 C92 72 91 68 90 63 Z'],
  ['front_delts', 'M67 77 C58 76 50 81 48 90 C50 97 56 100 63 104 C66 95 68 85 67 77 Z', ['M60 80 C57 88 58 96 61 102', 'M54 82 C52 88 53 94 56 99']],
  ['side_delts', 'M52 79 C45 84 42 93 44 104 L48 103 C47 96 48 88 55 80 Z'],
  ['chest', 'M98 82 L71 80 C65 86 64 99 67 110 C75 121 90 123 98 119 Z', ['M70 108 C78 114 88 117 97 116', 'M72 90 C80 92 90 94 97 94', 'M71 99 C80 103 89 106 97 106']],
  ['biceps', 'M50 106 C46 118 46 136 52 152 C57 151 61 150 64 147 C66 131 65 116 61 106 C57 104 53 104 50 106 Z', ['M56 108 C54 122 55 138 57 150']],
  ['forearms', 'M50 160 C44 180 40 204 40 227 L48 228 C53 205 59 183 61 163 C57 160 53 159 50 160 Z'],
  ['abs', 'M71 122 C70 142 72 164 76 184 L84 194 L84 125 C79 125 75 124 71 122 Z', ['M73 136 C77 140 81 141 84 141', 'M74 152 C78 156 81 157 84 157', 'M75 168 C78 172 81 173 84 173']],
  ['abs', 'M66 106 C65 112 67 118 71 121 L70 112 Z'],
  ['abs', 'M87 125 L98 125 L98 145 L87 145 Q86 135 87 125 Z'],
  ['abs', 'M87 148 L98 148 L98 168 L87 168 Q86 158 87 148 Z'],
  ['abs', 'M87 171 L98 171 L98 192 L88 192 Q86 181 87 171 Z'],
  ['abs', 'M88 195 L98 195 L98 226 Q92 220 89 210 Z'],
  ['quads', 'M67 222 C61 250 63 290 72 320 C77 324 84 324 88 320 C92 292 92 258 86 232 C80 228 73 224 67 222 Z', ['M76 230 C78 255 78 290 80 318', 'M88 286 C84 296 82 308 83 320', 'M70 250 C71 275 73 298 76 316']],
  ['adductors', 'M89 230 C93 250 96 270 97 292 L99 288 L99 238 C96 234 92 232 89 230 Z'],
  ['calves', 'M70 344 C66 360 67 378 74 393 C77 380 77 360 74 346 C73 343 71 342 70 344 Z'],
  ['calves', 'M90 338 C95 350 95 370 90 386 C87 372 87 352 90 338 Z'],
];

const BACK: M[] = [
  ['upper_back', 'M100 58 C96 66 88 70 70 76 C80 82 88 92 92 104 C95 114 98 124 100 132 Z', ['M100 76 C92 78 84 80 76 79', 'M99 100 C95 94 90 88 84 84']],
  ['upper_back', 'M72 86 C67 96 70 106 78 111 C84 107 88 100 87 92 C83 87 77 85 72 86 Z', ['M74 96 C78 100 82 102 86 100']],
  ['rear_delts', 'M67 77 C57 76 49 83 46 96 C53 99 60 100 66 98 C70 92 70 84 67 77 Z', ['M60 80 C56 86 55 92 56 98', 'M53 84 C51 89 51 93 52 97']],
  ['triceps', 'M48 104 C45 118 46 137 51 153 C56 152 60 151 63 148 C65 133 63 116 60 104 C56 102 51 102 48 104 Z', ['M54 106 C52 118 53 130 56 138 C58 142 61 142 63 140', 'M50 124 C51 134 53 142 56 146']],
  ['forearms', 'M50 160 C44 180 40 204 40 227 L48 228 C53 205 59 183 61 163 C57 160 53 159 50 160 Z'],
  ['lats', 'M70 104 C69 124 73 152 83 178 L97 188 L97 142 C91 128 82 112 70 104 Z', ['M74 120 C80 134 87 148 94 160', 'M76 140 C81 154 87 166 94 176']],
  ['lower_back', 'M91 150 L99 146 L99 206 L88 206 C86 190 87 168 91 150 Z'],
  ['glutes', 'M68 212 C63 228 69 248 86 251 C95 252 99 246 99 238 L99 214 C90 208 78 206 68 212 Z', ['M72 224 C80 232 88 236 96 236']],
  ['hamstrings', 'M69 256 C65 280 68 304 74 324 L90 324 C94 300 96 276 94 257 C86 254 76 254 69 256 Z', ['M82 258 C81 280 81 302 82 322']],
  ['calves', 'M72 340 C64 355 65 379 75 392 C81 393 88 386 90 373 C92 359 89 346 85 338 C81 335 76 336 72 340 Z', ['M80 340 C79 356 80 372 82 390']],
];

/** Lines for detail only (collarbone, kneecap, elbow, spine), not muscles. */
const FRONT_LINES = ['M83 28 C79 28 79 38 83 40', 'M75 188 C81 204 89 218 98 228', 'M66 214 C68 220 70 226 70 232', 'M93 71 C84 72 76 74 67 77', 'M91 52 C93 58 95 64 97 72', 'M82 350 C84 370 85 388 86 402', 'M56 168 C51 186 47 206 45 226', 'M80 326 C74 330 74 342 80 346 C86 342 86 330 80 326 Z', 'M100 64 L100 82'];
const BACK_LINES = ['M83 28 C79 28 79 38 83 40', 'M100 132 L100 212', 'M56 168 C51 186 47 206 45 226', 'M88 384 C86 394 86 404 87 414', 'M74 333 C79 336 86 336 90 333', 'M55 156 C57 158 59 158 61 156'];

const mirror = 'translate(200 0) scale(-1 1)';

export function MuscleFigure({ change, labels }: { change: Record<string, number | null>; labels: Record<string, string> }) {
  const [sel, setSel] = useState<string | null>(null);
  const shape = ([m, d, lines]: M) => {
    const pct = change[m];
    const has = pct !== null && pct !== undefined;
    // Visual growth stays within ±12% so muscles keep their place; the number is in the list below.
    const k = has ? 1 + (figureScale(pct) - 1) * 0.5 : 1;
    const dir = !has ? 'none' : pct > 0.005 ? 'up' : pct < -0.005 ? 'down' : 'flat';
    // Deeper colour for a bigger change: 30% of the colour near 0, full colour from a 40% change.
    const mix = has ? Math.round(30 + Math.min(70, Math.abs(pct) * 175)) : 0;
    const fill = dir === 'up' || dir === 'down' ? `color-mix(in srgb, var(--${dir}) ${mix}%, var(--fig-base))` : undefined;
    return (
      <g class={`mg${sel === m ? ' sel' : ''}`} style={{ transform: `scale(${k})` }} onClick={() => setSel(sel === m ? null : m)}>
        <path d={d} class={`m ${dir}`} style={{ fill }}>
          <title>{labels[m] ?? m}: {has ? `${pct > 0 ? '+' : ''}${(pct * 100).toFixed(1)}%` : 'no data'}</title>
        </path>
        {lines?.map((l) => <path class="fibre" d={l} />)}
      </g>
    );
  };
  const body = (muscles: M[], lines: string[]) => (
    <>
      {/* Outline: stroke both halves first, then fill over them, so only the outer edge shows. */}
      <path class="outline-stroke" d={OUTLINE} /><path class="outline-stroke" d={OUTLINE} transform={mirror} />
      <path class="outline-fill" d={OUTLINE} /><path class="outline-fill" d={OUTLINE} transform={mirror} />
      {lines.map((d) => <path class="detail" d={d} />)}
      <g transform={mirror}>{lines.map((d) => <path class="detail" d={d} />)}</g>
      {muscles.map(shape)}
      <g transform={mirror}>{muscles.map(shape)}</g>
    </>
  );
  const v = sel ? change[sel] : null;
  return (
    <>
      <svg class="figure" viewBox="0 0 420 452" role="img" aria-label="Muscle figure, front and back. The list below gives each muscle's change.">
        <g>{body(FRONT, FRONT_LINES)}</g>
        <g transform="translate(220 0)">{body(BACK, BACK_LINES)}</g>
        <text class="axis" x="100" y="450" text-anchor="middle">Front</text>
        <text class="axis" x="320" y="450" text-anchor="middle">Back</text>
      </svg>
      <p class="figure-readout" aria-live="polite">
        {sel ? <><strong>{labels[sel] ?? sel}</strong> {v === null || v === undefined ? 'no data yet' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`}</> : <span class="muted">Tap a muscle to see its change.</span>}
      </p>
    </>
  );
}
