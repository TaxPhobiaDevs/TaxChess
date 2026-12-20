import type { SearchResult } from '@shared/analysis';
import { winPercent, type MoveClass } from './review';

const DOTS: MoveClass[] = ['brilliant', 'great', 'tricky', 'inaccuracy', 'mistake', 'miss', 'blunder'];

interface Props {
  results: Array<SearchResult | undefined>;
  /** Positions in the game, also while only some are analysed. */
  total: number;
  index: number;
  classes?: MoveClass[];
  onSelect: (index: number) => void;
}

export function EvalGraph({ results, total, index, classes, onSelect }: Props) {
  const x = (i: number) => (total > 1 ? (i / (total - 1)) * 100 : 0);
  const y = (i: number) => { const line = results[i]?.lines[0]; return 100 - (line ? winPercent(line.score) : 50); };
  // Several engines work at once, so positions may be ready out of order.
  const ready = results.flatMap((result, i) => (result ? [i] : []));
  const area = ready.length > 1 ? `M${x(ready[0]).toFixed(2)},100 ${ready.map((i) => `L${x(i).toFixed(2)},${y(i).toFixed(2)}`).join(' ')} L${x(ready[ready.length - 1]).toFixed(2)},100 Z` : '';
  const pick = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onSelect(Math.round(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * (total - 1)));
  };
  return (
    <div className="graph" onPointerDown={pick} role="img" aria-label="Grafico della valutazione">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={area} fill="#fafafa" />
        <line x1="0" x2="100" y1="50" y2="50" stroke="#737373" vectorEffect="non-scaling-stroke" />
      </svg>
      <i className="graph-cursor" style={{ left: `${x(index)}%` }} />
      {classes?.map((value, i) => DOTS.includes(value) && <i key={i} className={`graph-dot cls-${value}`} style={{ left: `${x(i + 1)}%`, top: `${y(i + 1)}%` }} />)}
    </div>
  );
}
