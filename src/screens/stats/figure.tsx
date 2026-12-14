// Original front and back figure: each muscle sized and coloured by its strength change.
import { figureScale } from '../../rules/stats';

type Shape = [muscle: string, cx: number, cy: number, rx: number, ry: number];
// Front view at x 0-120, back view drawn at x 140-260 (mirrored pairs).
const FRONT: Shape[] = [
  ['front_delts', 37, 62, 6, 6], ['front_delts', 83, 62, 6, 6],
  ['side_delts', 30, 67, 4, 7], ['side_delts', 90, 67, 4, 7],
  ['chest', 49, 73, 10, 8], ['chest', 71, 73, 10, 8],
  ['biceps', 29, 92, 5, 11], ['biceps', 91, 92, 5, 11],
  ['forearms', 25, 121, 4.5, 12], ['forearms', 95, 121, 4.5, 12],
  ['abs', 60, 104, 9, 19],
  ['quads', 51, 168, 8, 25], ['quads', 69, 168, 8, 25],
  ['adductors', 58.5, 160, 2.5, 11], ['adductors', 61.5, 160, 2.5, 11],
];
const BACK: Shape[] = [
  ['upper_back', 200, 68, 17, 9],
  ['rear_delts', 177, 63, 5.5, 5.5], ['rear_delts', 223, 63, 5.5, 5.5],
  ['triceps', 169, 91, 5, 11], ['triceps', 231, 91, 5, 11],
  ['lats', 187, 91, 8, 15], ['lats', 213, 91, 8, 15],
  ['lower_back', 200, 110, 8, 8],
  ['forearms', 165, 121, 4.5, 12], ['forearms', 235, 121, 4.5, 12],
  ['glutes', 191, 138, 9.5, 9], ['glutes', 209, 138, 9.5, 9],
  ['hamstrings', 191, 172, 7, 22], ['hamstrings', 209, 172, 7, 22],
  ['calves', 191, 216, 6, 14], ['calves', 209, 216, 6, 14],
];

function Silhouette({ x }: { x: number }) {
  return (
    <g class="silhouette" transform={`translate(${x} 0)`}>
      <circle cx="60" cy="30" r="13" />
      <rect x="40" y="46" width="40" height="8" rx="4" />
      <path d="M33 56 Q60 50 87 56 L84 128 Q60 136 36 128 Z" />
      <rect x="22" y="58" width="13" height="80" rx="6.5" />
      <rect x="85" y="58" width="13" height="80" rx="6.5" />
      <rect x="42" y="128" width="17" height="110" rx="8" />
      <rect x="61" y="128" width="17" height="110" rx="8" />
    </g>
  );
}

export function MuscleFigure({ change, labels }: { change: Record<string, number | null>; labels: Record<string, string> }) {
  const shape = ([m, cx, cy, rx, ry]: Shape) => {
    const pct = change[m];
    const k = pct === null || pct === undefined ? 1 : figureScale(pct);
    const cls = pct === null || pct === undefined ? 'm none' : pct > 0.005 ? 'm up' : pct < -0.005 ? 'm down' : 'm flat';
    const op = pct === null || pct === undefined ? 1 : 0.45 + Math.min(0.55, Math.abs(pct) * 5);
    return <ellipse class={cls} cx={cx} cy={cy} rx={rx * k} ry={ry * k} style={{ opacity: op }}>
      <title>{labels[m] ?? m}: {pct === null || pct === undefined ? 'no data' : `${pct > 0 ? '+' : ''}${(pct * 100).toFixed(1)}%`}</title>
    </ellipse>;
  };
  return (
    <svg class="figure" viewBox="0 0 260 250" role="img" aria-label="Muscle figure, front and back. The list below gives each muscle's change.">
      <Silhouette x={0} />
      <Silhouette x={140} />
      {FRONT.map(shape)}
      {BACK.map(shape)}
      <text class="axis" x="60" y="248" text-anchor="middle">Front</text>
      <text class="axis" x="200" y="248" text-anchor="middle">Back</text>
    </svg>
  );
}
