// Original anatomy-chart figure, front and back, in a lean athletic build: the whole body is divided into muscles
// drawn as line art on a light body colour, like a textbook chart. Muscles with a strength change are tinted
// (deeper = bigger change). Tap a muscle for its name and change.
// Shapes are drawn for one half (x 0-140, body centre at x 140) and mirrored for the other half.
import { useState } from 'preact/hooks';

/** A muscle: its group key (settings.muscles), its outline, and optional inner lines (fibres, heads). */
type M = [muscle: string, d: string, lines?: string[]];

/** Body outline, one half, viewed from the front (the back view uses the same outline). */
const OUTLINE = [
  // head and neck
  'M140 8 C121 8 112 24 112 44 C112 62 119 76 124 84 L122 92 L120 112',
  // shoulder, arm
  'C108 116 92 118 80 120 C64 122 54 132 54 150 C52 168 50 190 47 211 C40 236 30 262 22 281',
  // hand, palm forward, thumb out, fingers down
  'C14 284 6 290 4 296 C3 300 8 301 12 297 C10 306 7 316 7 323 C8 330 14 334 20 334 C28 335 35 330 38 322 C41 312 42 300 42 289',
  // inner arm up to the armpit
  'C50 260 62 232 71 211 C74 196 78 178 84 160',
  // torso
  'C86 180 88 200 90 224 C92 236 92 246 91 252 C88 262 84 270 81 280',
  // leg and foot
  'C78 300 76 330 77 358 C78 380 82 400 84 418 C80 436 76 452 77 466 C78 490 82 520 84 545',
  'C80 556 68 572 62 580 C58 586 64 590 72 589 C86 590 100 590 104 584 C106 576 104 562 104 548',
  'C108 520 116 490 117 466 C118 450 119 430 121 418 C126 390 134 350 136 330 C137 324 138 320 140 318 Z',
].join(' ');
/** The same half, pushed 3 units past the centre line so the two filled halves overlap without a seam. */
const OUTLINE_FILL = OUTLINE.replace('M140 8', 'M143 8').replace('140 318 Z', '143 318 L143 8 Z');

const FOREARMS: M[] = [
  ['forearms', 'M47 211 C40 236 30 262 22 281 L32 284 C40 262 50 238 60 214 C56 212 51 211 47 211 Z', ['M42 232 C36 248 30 264 26 278']],
  ['forearms', 'M60 214 C50 238 40 262 32 284 L42 288 C50 260 62 232 71 211 C67 212 63 213 60 214 Z', ['M60 230 C52 248 44 266 38 284']],
];

const FRONT: M[] = [
  ['upper_back', 'M120 104 C110 112 94 118 80 120 L98 123 C108 118 115 112 120 104 Z'],
  ['side_delts', 'M80 120 C64 122 54 132 54 150 C53 162 54 172 58 178 C60 160 66 140 76 128 Z', ['M66 128 C60 140 58 154 58 166']],
  ['front_delts', 'M80 120 L76 128 C66 140 60 160 58 178 C64 168 72 158 80 150 C86 140 92 130 98 123 Z', ['M84 128 C76 140 70 152 66 164']],
  ['chest', 'M140 124 L98 123 C92 132 86 142 80 150 C82 162 90 174 100 178 C112 182 128 180 140 178 Z',
    ['M92 140 C106 146 122 148 140 148', 'M86 158 C102 166 122 168 140 166']],
  ['triceps', 'M54 150 C52 170 50 192 48 208 L54 210 C52 200 54 188 58 178 C56 170 55 160 54 150 Z'],
  ['biceps', 'M58 178 C54 190 52 202 54 210 C60 214 68 214 72 210 C76 196 80 176 82 156 C72 162 64 170 58 178 Z', ['M66 184 C64 194 63 202 63 210']],
  ...FOREARMS,
  ['abs', 'M84 160 C86 180 88 200 90 224 C92 240 91 250 91 252 C96 262 104 270 112 278 L112 200 C108 190 104 182 100 178 C94 174 88 168 84 160 Z',
    ['M88 182 L100 188', 'M89 196 L104 202', 'M90 212 L108 216', 'M92 236 C98 244 104 250 112 254']],
  ['abs', 'M113 182 C120 180 132 180 139 181 L139 204 L114 205 C112 196 112 188 113 182 Z'],
  ['abs', 'M114 208 L139 207 L139 229 L114 230 C113 222 113 215 114 208 Z'],
  ['abs', 'M114 233 L139 232 L139 253 L115 254 C114 246 114 240 114 233 Z'],
  ['abs', 'M115 257 L139 256 L139 312 C130 300 120 284 115 257 Z'],
  ['quads', 'M81 280 C78 300 76 330 77 358 C78 380 82 400 86 412 C90 396 92 370 92 340 C92 316 88 296 81 280 Z', ['M82 310 C82 340 84 370 86 400']],
  ['quads', 'M92 270 C92 320 93 360 96 404 C100 408 104 408 108 404 C110 376 110 340 108 300 C104 288 98 278 92 270 Z', ['M100 304 C100 340 101 376 102 402']],
  ['quads', 'M88 266 C100 300 112 360 118 412 L122 410 C118 360 106 300 94 268 Z'],
  ['quads', 'M112 370 C110 390 108 404 106 414 C112 420 118 420 121 414 C121 400 118 384 112 370 Z'],
  ['adductors', 'M106 284 C112 300 112 330 112 350 C114 372 118 392 121 412 C126 390 132 356 136 330 C137 324 138 320 140 318 C128 306 118 294 106 284 Z', ['M114 300 C120 320 124 340 126 360']],
  ['calves', 'M84 430 C78 446 76 466 80 488 C84 474 86 452 86 432 Z'],
  ['calves', 'M118 430 C122 448 120 470 116 488 C112 470 112 450 118 430 Z'],
];

const BACK: M[] = [
  ['upper_back', 'M140 92 L140 236 C132 214 124 190 116 170 C108 150 100 136 92 126 L80 120 C96 116 112 108 122 96 C128 94 134 92 140 92 Z',
    ['M140 122 C126 124 110 126 96 126', 'M138 170 C130 158 120 146 108 138']],
  ['rear_delts', 'M80 120 C64 122 54 132 54 150 C53 162 54 172 58 178 C66 168 74 156 82 146 C88 138 92 130 92 126 Z',
    ['M76 128 C68 140 62 154 60 168', 'M66 126 C60 136 57 148 56 160']],
  ['upper_back', 'M92 130 C86 144 86 160 94 168 C104 170 112 166 116 160 C112 150 104 140 96 132 Z', ['M92 148 C100 156 108 160 114 160']],
  ['upper_back', 'M86 164 C84 172 86 178 92 182 C100 180 106 174 110 168 C102 170 94 168 86 164 Z'],
  ['lats', 'M84 166 C86 200 90 226 92 252 C104 250 120 242 138 236 L138 230 C126 214 120 196 117 170 C112 176 104 182 94 182 C90 178 86 172 84 166 Z',
    ['M90 196 C100 212 112 224 130 234', 'M91 222 C100 234 108 242 116 246']],
  ['lower_back', 'M122 232 C120 250 120 270 122 292 L139 294 L139 238 C134 234 128 232 122 232 Z', ['M131 240 L131 290']],
  ['abs', 'M91 252 C89 262 86 270 82 280 C96 284 110 288 122 290 C120 276 120 262 121 248 C112 250 100 252 91 252 Z'],
  ['triceps', 'M58 178 C52 186 49 198 49 210 C56 214 66 214 72 210 C76 196 80 176 82 156 C74 162 64 170 58 178 Z',
    ['M70 170 C66 182 64 194 66 202 C68 206 72 206 74 202', 'M58 190 C57 198 57 204 58 210']],
  ['triceps', 'M54 150 C52 170 50 192 48 208 L54 210 C52 200 54 188 58 178 C56 170 55 160 54 150 Z'],
  ...FOREARMS,
  ['glutes', 'M82 280 C80 290 78 298 78 306 C90 300 104 294 118 290 C108 286 94 282 82 280 Z'],
  ['glutes', 'M78 306 C76 326 84 342 102 346 C118 348 132 344 140 338 L140 294 C128 292 116 294 104 298 C94 302 86 304 78 306 Z', ['M86 322 C100 330 118 332 138 328']],
  ['hamstrings', 'M78 346 C78 370 80 396 86 416 C92 398 96 372 98 350 C90 350 84 348 78 346 Z'],
  ['hamstrings', 'M98 350 C96 374 94 398 92 418 C104 420 114 420 121 416 C124 394 128 370 130 346 C118 350 108 352 98 350 Z', ['M112 354 C111 378 110 398 108 418']],
  ['calves', 'M84 432 C78 448 76 470 82 492 C90 490 96 484 100 474 C100 458 96 444 90 434 Z'],
  ['calves', 'M100 436 C106 432 114 434 118 440 C122 458 120 480 114 496 C108 492 102 484 100 474 C100 460 100 448 100 436 Z'],
];

/** Lines for detail only (ear, neck, collarbone, knee, shin, hand, toes), not muscles. */
const HAND_FEET = [
  'M14 312 L17 326', 'M21 314 L24 330', 'M29 312 L31 327', 'M12 297 C16 300 20 302 26 300',
  'M70 584 L71 589', 'M78 585 L79 590', 'M86 586 L87 590', 'M94 585 L95 590',
];
const FRONT_LINES = [
  'M112 44 C108 42 107 56 113 60', 'M126 90 L134 112', 'M140 116 C126 116 110 118 98 122',
  'M104 414 C96 416 94 432 104 436 C112 432 112 416 104 414 Z', 'M96 440 C100 470 102 510 102 540', ...HAND_FEET,
];
const BACK_LINES = [
  'M112 44 C108 42 107 56 113 60', 'M88 424 C98 428 110 428 120 424', 'M104 500 C106 516 106 530 106 546', 'M140 236 L140 300', ...HAND_FEET,
];

const mirror = 'translate(280 0) scale(-1 1)';

export function MuscleFigure({ change, labels }: { change: Record<string, number | null>; labels: Record<string, string> }) {
  const [sel, setSel] = useState<string | null>(null);
  const shape = ([m, d, lines]: M) => {
    const pct = change[m];
    const has = pct !== null && pct !== undefined;
    const dir = !has ? 'none' : pct > 0.005 ? 'up' : pct < -0.005 ? 'down' : 'flat';
    // Deeper colour for a bigger change: 25% of the colour near 0, full colour from a 40% change.
    const mix = has ? Math.round(25 + Math.min(75, Math.abs(pct) * 190)) : 0;
    const fill = dir === 'up' || dir === 'down' ? `color-mix(in srgb, var(--fig-${dir}) ${mix}%, var(--fig-base))` : undefined;
    return (
      <g class={`mg${sel === m ? ' sel' : ''}`} onClick={() => setSel(sel === m ? null : m)}>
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
      <path class="outline-fill" d={OUTLINE_FILL} /><path class="outline-fill" d={OUTLINE_FILL} transform={mirror} />
      {muscles.map(shape)}
      <g transform={mirror}>{muscles.map(shape)}</g>
      {lines.map((d) => <path class="detail" d={d} />)}
      <g transform={mirror}>{lines.map((d) => <path class="detail" d={d} />)}</g>
    </>
  );
  const v = sel ? change[sel] : null;
  return (
    <>
      <svg class="figure" viewBox="0 0 560 612" role="img" aria-label="Muscle figure, front and back. The list below gives each muscle's change.">
        <g>{body(FRONT, FRONT_LINES)}</g>
        <g transform="translate(280 0)">{body(BACK, BACK_LINES)}</g>
        <text class="axis" x="140" y="610" text-anchor="middle">Front</text>
        <text class="axis" x="420" y="610" text-anchor="middle">Back</text>
      </svg>
      <p class="figure-readout" aria-live="polite">
        {sel ? <><strong>{labels[sel] ?? sel}</strong> {v === null || v === undefined ? 'no data yet' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`}</> : <span class="muted">Tap a muscle to see its change.</span>}
      </p>
    </>
  );
}
