import { memo, useEffect, useRef } from 'react';
import { ClassIcon } from './ClassIcon';
import type { MoveClass } from './review';

interface Props {
  san: string[];
  current: number;
  onSelect: (ply: number) => void;
  classes?: Array<MoveClass | undefined>;
  /** Moves after this ply are the viewer's own and stand apart from the game. */
  branchAt?: number;
}

/** Plain good moves stay quiet, so the ones worth a look stand out. */
const QUIET: MoveClass[] = ['excellent', 'good', 'forced'];

/** A move with its piece drawn as an icon, so it reads the same in every language. */
export function MoveText({ san }: { san: string }) {
  const piece = /^[KQRBN]/.exec(san)?.[0];
  return piece ? <span className="san" aria-label={san}><i className="figure" style={{ '--figure': `url(/pieces/cburnett/b${piece}.svg)` } as React.CSSProperties} />{san.slice(1)}</span> : <span className="san">{san}</span>;
}

export const MoveList = memo(function MoveList({ san, current, onSelect, classes, branchAt = Infinity }: Props) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Scroll the list only: scrollIntoView would also move the page on phones.
    const list = container.current;
    const move = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !move) return;
    const offset = move.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (offset < 0 || offset > list.clientHeight - move.offsetHeight) list.scrollTop += offset - list.clientHeight / 2;
  }, [current, san.length]);

  const cell = (ply: number) => {
    const text = san[ply - 1];
    if (text === undefined) return null;
    const value = classes?.[ply - 1];
    const marked = value && !QUIET.includes(value);
    return (
      <button type="button" className={`move ${ply > branchAt ? 'is-own' : ''} ${marked ? `cls-${value}` : ''}`} aria-current={current === ply} onClick={() => onSelect(ply)}>
        {classes && <span className="move-mark">{marked && <ClassIcon value={value} />}</span>}<MoveText san={text} />
      </button>
    );
  };

  return (
    <div className="moves" ref={container} aria-label="Mosse">
      {san.length === 0 ? <p className="muted">Nessuna mossa</p> : Array.from({ length: Math.ceil(san.length / 2) }, (_, row) => (
        <div className="move-row" key={row}><span className="no tnum">{row + 1}.</span>{cell(row * 2 + 1)}{cell(row * 2 + 2)}</div>
      ))}
    </div>
  );
});
