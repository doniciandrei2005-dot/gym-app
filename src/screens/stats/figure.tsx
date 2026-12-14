// Original anatomy-chart figure, front and back: the whole body is divided into muscles drawn as line art on a
// light body colour, like a textbook chart. Muscles with a strength change are tinted (deeper = bigger change).
// Tap a muscle for its name and change. Shapes are drawn for one half (x 0-120, body centre at x 120) and mirrored.
import { useState } from 'preact/hooks';

/** A muscle: its group key (settings.muscles), its outline, and optional inner lines (fibres, heads). */
type M = [muscle: string, d: string, lines?: string[]];

/** Body outline, one half, viewed from the front (the back view uses the same outline). */
const OUTLINE = [
  'M120 8 C103 8 95 21 95 38 C95 52 100 64 108 72 L107 86 C96 94 84 98 72 102 C58 106 50 118 50 136',
  'C48 156 46 178 46 200 C44 214 42 224 40 236 C36 256 32 276 32 292',
  // hand, palm forward, thumb outward
  'C27 296 22 302 22 309 C22 314 27 313 29 309 C28 318 28 327 31 334 C34 341 44 343 49 339 C53 335 55 325 55 315 C55 306 55 300 54 294',
  'C56 280 60 256 62 236 C64 220 66 200 68 176 C68 162 70 150 72 142',
  // torso
  'C74 160 76 180 78 200 C80 216 82 228 82 240 C80 252 78 262 76 272 C72 284 70 296 70 310',
  // leg and foot
  'C68 340 70 372 74 400 C76 414 78 424 80 436 C76 452 76 470 80 488 C84 506 90 520 94 532',
  'C94 540 88 548 92 552 C98 556 112 556 114 550 C116 544 112 536 112 530',
  'C114 512 116 494 114 476 C112 460 112 446 112 436 C114 410 116 380 116 350 C116 330 118 312 120 304 Z',
].join(' ');
/** The same half, pushed 3 units past the centre line so the two filled halves overlap without a seam. */
const OUTLINE_FILL = OUTLINE.replace('M120 8', 'M123 8').replace('120 304 Z', '123 304 L123 8 Z');

const FOREARMS: M[] = [
  ['forearms', 'M44 222 C40 244 36 266 33 290 L44 293 C46 270 50 246 56 228 C52 222 48 220 44 222 Z', ['M40 250 C42 262 42 276 40 288']],
  ['forearms', 'M56 228 C50 246 46 270 44 293 L54 294 C56 276 60 252 62 236 C60 230 58 228 56 228 Z'],
];

const FRONT: M[] = [
  ['upper_back', 'M107 86 C96 94 84 98 72 102 C82 105 94 105 106 103 C107 97 107 91 107 86 Z'],
  ['side_delts', 'M72 102 C58 106 50 118 50 136 C50 146 52 154 55 160 C56 146 58 130 64 116 C66 110 69 105 72 102 Z', ['M60 112 C56 124 54 138 54 150']],
  ['front_delts', 'M72 102 C69 105 66 110 64 116 C58 130 56 146 55 160 L60 163 C64 150 70 136 78 122 C80 114 78 107 72 102 Z', ['M70 112 C66 124 62 138 59 152']],
  ['chest', 'M118 106 L78 106 C80 113 80 119 78 124 C72 136 68 148 70 160 C80 172 98 178 118 175 Z',
    ['M76 132 C90 140 104 144 118 144', 'M73 148 C88 156 104 160 118 160', 'M80 118 C92 122 106 124 118 124']],
  ['triceps', 'M50 140 C46 160 46 184 48 204 C51 207 54 207 56 204 C53 186 54 170 60 160 C56 152 53 146 50 140 Z'],
  ['biceps', 'M60 162 C54 176 52 196 56 214 C60 218 64 218 66 214 C68 196 70 178 70 158 C66 156 62 157 60 162 Z', ['M62 170 C60 184 60 198 61 210']],
  ...FOREARMS,
  ['abs', 'M76 176 C78 200 82 228 80 250 C84 262 92 272 101 281 L101 206 C94 192 86 182 76 176 Z',
    ['M80 214 C86 220 92 224 100 226', 'M81 236 C87 242 93 246 100 248']],
  ['abs', 'M75 178 L86 183 L78 189 Z'], ['abs', 'M77 191 L88 196 L80 202 Z'], ['abs', 'M78 204 L89 209 L81 214 Z'],
  ['abs', 'M101 180 C108 178 114 178 118 179 L118 204 L102 205 C100 196 100 188 101 180 Z'],
  ['abs', 'M102 208 L118 207 L118 233 L102 234 C101 225 101 216 102 208 Z'],
  ['abs', 'M102 237 L118 236 L118 262 L103 264 C102 255 102 246 102 237 Z'],
  ['abs', 'M103 267 L118 266 L118 304 C112 296 106 284 103 267 Z'],
  ['quads', 'M76 274 C70 296 68 330 70 360 C72 384 76 410 82 426 C86 410 86 380 84 350 C82 322 80 296 76 274 Z', ['M74 320 C76 350 78 380 81 410']],
  ['quads', 'M84 288 C80 304 82 330 84 352 C86 380 88 404 92 422 C97 404 100 380 100 352 C100 324 94 302 84 288 Z', ['M92 300 C92 340 93 380 93 414']],
  ['quads', 'M101 372 C98 392 95 410 92 424 C98 430 106 430 110 422 C112 406 110 390 104 376 Z'],
  ['quads', 'M78 272 C92 300 104 350 109 400 L113 401 C108 350 96 298 84 274 Z'],
  ['adductors', 'M100 296 C106 318 110 340 113 362 L116 352 C116 332 118 314 120 304 C113 302 106 299 100 296 Z', ['M108 308 C112 324 114 338 115 350']],
  ['calves', 'M80 446 C75 462 75 482 81 502 C84 488 85 466 81 446 Z'],
  ['calves', 'M110 446 C116 462 116 484 112 502 C108 488 106 466 110 446 Z'],
];

const BACK: M[] = [
  ['upper_back', 'M120 76 L120 222 C112 198 104 172 96 152 C90 138 84 126 78 114 L72 102 C84 98 96 94 107 86 C112 82 116 79 120 76 Z',
    ['M120 104 C106 106 92 108 80 110', 'M118 150 C110 140 102 130 92 122']],
  ['rear_delts', 'M72 102 C58 106 50 118 50 136 C52 148 56 156 60 162 C64 148 68 132 76 120 C78 112 76 106 72 102 Z', ['M66 110 C60 122 57 136 56 150', 'M58 112 C54 122 52 134 52 146']],
  ['upper_back', 'M78 122 C72 136 72 150 79 160 C89 163 97 159 100 151 C96 140 90 130 82 122 Z', ['M80 136 C86 144 92 150 98 152']],
  ['upper_back', 'M74 160 C72 167 74 173 80 177 C86 174 91 169 93 162 C86 164 80 163 74 160 Z'],
  ['lats', 'M74 172 C76 200 80 230 84 256 C94 252 106 241 118 233 L118 226 C108 212 100 197 96 184 C89 177 82 173 74 172 Z',
    ['M80 190 C88 206 98 220 112 230', 'M82 214 C90 228 98 238 106 242']],
  ['lower_back', 'M106 220 C104 240 104 260 106 282 L118 284 L118 224 C114 221 110 220 106 220 Z', ['M112 228 L112 280']],
  ['abs', 'M82 238 C81 250 79 262 76 272 C88 274 98 276 105 277 C104 263 104 250 105 238 C97 240 89 240 82 238 Z'],
  ['triceps', 'M60 156 C50 170 46 190 48 210 C54 216 62 216 68 210 C70 192 70 174 68 156 C66 152 62 152 60 156 Z',
    ['M64 160 C60 176 58 190 60 200 C62 204 66 204 68 200', 'M54 172 C52 186 52 198 54 208']],
  ...FOREARMS,
  ['glutes', 'M76 272 C72 282 70 292 72 300 C80 296 92 290 104 283 C96 278 86 274 76 272 Z'],
  ['glutes', 'M72 300 C70 318 76 336 92 340 C104 342 116 338 120 332 L120 285 C110 283 100 286 92 292 C84 296 78 298 72 300 Z', ['M80 312 C92 320 106 322 118 318']],
  ['hamstrings', 'M72 340 C70 370 74 400 82 428 C86 410 88 380 90 350 C84 346 78 343 72 340 Z'],
  ['hamstrings', 'M90 350 C88 380 88 410 92 432 C100 430 108 428 112 422 C114 400 116 370 116 340 C108 345 98 350 90 350 Z', ['M102 352 C101 380 101 404 102 428']],
  ['calves', 'M80 442 C74 458 74 480 82 500 C88 498 94 492 98 484 C98 468 95 454 89 443 Z'],
  ['calves', 'M98 446 C104 443 110 446 112 452 C116 468 116 488 110 504 C104 500 100 494 98 484 C98 470 98 457 98 446 Z'],
];

/** Lines for detail only (face side, collarbone, hand, knee, shin, ankle), not muscles. */
const FRONT_LINES = [
  'M96 34 C90 32 89 46 96 50', 'M118 104 C104 104 90 104 78 106', 'M80 252 C92 270 104 288 116 300',
  'M98 428 C90 430 88 446 98 450 C106 446 106 430 98 428 Z', 'M94 452 C97 476 100 502 103 528',
  'M37 328 L38 337', 'M43 330 L44 339', 'M49 328 L49 336',
];
const BACK_LINES = [
  'M96 34 C90 32 89 46 96 50', 'M84 434 C94 438 104 438 112 434', 'M98 500 C100 512 101 522 101 530',
  'M37 328 L38 337', 'M43 330 L44 339', 'M49 328 L49 336', 'M120 222 L120 300',
];

const mirror = 'translate(240 0) scale(-1 1)';

// "Muscular build": the shapes above are drawn at a lean build; this widens every point of them in one place.
// Torso and legs widen around the body's centre line by a factor that depends on height (broad shoulders and
// back, a narrower waist, big thighs and calves); arm points thicken around the arm's own axis and move out.
const WIDTH: [y: number, k: number][] = [
  [0, 1], [74, 1], [90, 1.18], [110, 1.22], [150, 1.16], [200, 1.0], [240, 0.88], [268, 0.9], [300, 0.96],
  [340, 1.04], [400, 1.0], [440, 0.96], [470, 1.06], [530, 0.96], [560, 1],
];
const widthAt = (y: number) => {
  const i = WIDTH.findIndex(([wy]) => wy >= y);
  if (i <= 0) return WIDTH[Math.max(0, i)][1];
  const [y0, k0] = WIDTH[i - 1], [y1, k1] = WIDTH[i];
  return k0 + ((y - y0) / (y1 - y0)) * (k1 - k0);
};
const armAxis = (y: number) => 60 - (Math.max(140, y) - 140) * (16 / 152);
function bulkPoint(x: number, y: number): [number, number] {
  const ax = armAxis(y);
  if (y >= 120 && y <= 360 && x < ax + 12) return [ax - 8 + (x - ax) * (y < 225 ? 1.2 : y < 300 ? 1.02 : 0.92), y];
  return [120 - (120 - x) * widthAt(y), y];
}
/** Applies bulkPoint to every x y pair of a path (all paths here use absolute M, L, C and Z only). */
function bulk(d: string): string {
  const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  let i = 0;
  return d.replace(/-?\d+(\.\d+)?\s+-?\d+(\.\d+)?/g, () => {
    const [x, y] = bulkPoint(nums[i], nums[i + 1]); i += 2;
    return `${x.toFixed(1)} ${y}`;
  });
}
const bulkAll = (ms: M[]): M[] => ms.map(([m, d, l]) => [m, bulk(d), l?.map(bulk)]);
const OUTLINE_B = bulk(OUTLINE), OUTLINE_FILL_B = bulk(OUTLINE_FILL);
const FRONT_B = bulkAll(FRONT), BACK_B = bulkAll(BACK);
const FRONT_LINES_B = FRONT_LINES.map(bulk), BACK_LINES_B = BACK_LINES.map(bulk);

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
      <path class="outline-stroke" d={OUTLINE_B} /><path class="outline-stroke" d={OUTLINE_B} transform={mirror} />
      <path class="outline-fill" d={OUTLINE_FILL_B} /><path class="outline-fill" d={OUTLINE_FILL_B} transform={mirror} />
      {muscles.map(shape)}
      <g transform={mirror}>{muscles.map(shape)}</g>
      {lines.map((d) => <path class="detail" d={d} />)}
      <g transform={mirror}>{lines.map((d) => <path class="detail" d={d} />)}</g>
    </>
  );
  const v = sel ? change[sel] : null;
  return (
    <>
      <svg class="figure" viewBox="0 0 500 578" role="img" aria-label="Muscle figure, front and back. The list below gives each muscle's change.">
        <g>{body(FRONT_B, FRONT_LINES_B)}</g>
        <g transform="translate(260 0)">{body(BACK_B, BACK_LINES_B)}</g>
        <text class="axis" x="120" y="576" text-anchor="middle">Front</text>
        <text class="axis" x="380" y="576" text-anchor="middle">Back</text>
      </svg>
      <p class="figure-readout" aria-live="polite">
        {sel ? <><strong>{labels[sel] ?? sel}</strong> {v === null || v === undefined ? 'no data yet' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`}</> : <span class="muted">Tap a muscle to see its change.</span>}
      </p>
    </>
  );
}
