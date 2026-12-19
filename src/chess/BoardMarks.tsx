import type { Color } from '@shared/clock';

export type MarkColor = 'orange' | 'red' | 'green' | 'blue' | 'best';

/** An arrow when `dest` is set, a highlighted square otherwise. */
export interface Mark { orig: string; dest?: string; color: MarkColor }

type Point = [number, number];

/** Centre of a square in board units (0 to 8), from the viewer's side. */
export function squareCentre(square: string, orientation: Color): Point {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return orientation === 'white' ? [file + 0.5, 7.5 - rank] : [7.5 - file, rank + 0.5];
}

const SHAFT = 0.11;
const HEAD = 0.26;
const HEAD_LENGTH = 0.36;
const START_GAP = 0.36;

/** Arrow outline along the x axis, starting `START_GAP` away from the centre of the first square. */
function straightPath(length: number): string {
  const neck = length - HEAD_LENGTH;
  return `M${START_GAP},${-SHAFT} H${neck} V${-HEAD} L${length},0 L${neck},${HEAD} V${SHAFT} H${START_GAP} Z`;
}

/** Knight arrow: two squares along the x axis, then one square towards `side` (1 or -1). */
function knightPath(side: 1 | -1): string {
  const neck = 1 - HEAD_LENGTH;
  return `M${START_GAP},${-SHAFT * side} H${2 + SHAFT} V${neck * side} H${2 + HEAD} L2,${side} L${2 - HEAD},${neck * side} H${2 - SHAFT} V${SHAFT * side} H${START_GAP} Z`;
}

function Arrow({ from, to, color }: { from: Point; to: Point; color: MarkColor }) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const isKnightMove = Math.abs(dx * dy) === 2;
  let angle = Math.atan2(dy, dx);
  let path = straightPath(Math.hypot(dx, dy));
  if (isKnightMove) {
    const alongX = Math.abs(dx) === 2;
    angle = alongX ? Math.atan2(0, dx) : Math.atan2(dy, 0);
    const turnsClockwise = alongX ? dx * dy > 0 : dx * dy < 0;
    path = knightPath(turnsClockwise ? 1 : -1);
  }
  return <path className={`mark-${color}`} d={path} transform={`translate(${from[0]} ${from[1]}) rotate(${(angle * 180) / Math.PI})`} />;
}

/** Highlighted squares lie under the pieces, arrows above them. */
export function BoardMarks({ marks, orientation }: { marks: Mark[]; orientation: Color }) {
  return (
    <>
      <svg className="marks marks-squares" viewBox="0 0 8 8" aria-hidden="true">
        {marks.filter((mark) => !mark.dest).map((mark) => {
          const [x, y] = squareCentre(mark.orig, orientation);
          return <rect key={mark.orig} className={`mark-${mark.color}`} x={x - 0.5} y={y - 0.5} width="1" height="1" />;
        })}
      </svg>
      <svg className="marks marks-arrows" viewBox="0 0 8 8" aria-hidden="true">
        {marks.map((mark) => mark.dest && (
          <Arrow key={`${mark.orig}${mark.dest}${mark.color}`} from={squareCentre(mark.orig, orientation)} to={squareCentre(mark.dest, orientation)} color={mark.color} />
        ))}
      </svg>
    </>
  );
}
