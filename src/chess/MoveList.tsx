import { useEffect, useRef } from 'react';

interface Props {
  san: string[];
  clocks?: number[];
  current: number;
  onSelect: (ply: number) => void;
  classes?: Array<string | null>;
}

const MARK: Record<string, string> = { inaccuracy: '?!', mistake: '?', blunder: '??', best: '★' };

export function MoveList({ san, current, onSelect, classes }: Props) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    container.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current, san.length]);

  const rows: React.ReactElement[] = [];
  for (let i = 0; i < san.length; i += 2) {
    rows.push(<div key={`n${i}`} className="no tnum">{i / 2 + 1}.</div>);
    for (const ply of [i + 1, i + 2]) {
      const text = san[ply - 1];
      if (text === undefined) { rows.push(<span key={`e${ply}`} />); continue; }
      const cls = classes?.[ply - 1];
      rows.push(
        <button key={ply} type="button" className="move" aria-current={current === ply} onClick={() => onSelect(ply)}>
          {text}{cls && MARK[cls] && <small className={`cls-text-${cls}`}>{MARK[cls]}</small>}
        </button>,
      );
    }
  }
  return (
    <div className="moves card" ref={container} role="list" aria-label="Mosse">
      {san.length === 0 ? <p className="muted" style={{ gridColumn: '1 / -1', padding: 10 }}>Nessuna mossa</p> : rows}
    </div>
  );
}
