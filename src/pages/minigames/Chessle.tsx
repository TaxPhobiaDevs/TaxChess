import { useCallback, useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Board } from '@/chess/Board';
import { MoveText } from '@/chess/MoveList';
import { useSettings } from '@/lib/settings';
import { playMove } from '@/lib/sound';
import { IconCheck, IconClose, IconPrev, IconRestart } from '@/ui/icons';
import { legalDests } from '@shared/game-rules';
import { chessleHints, type Hint, type OpeningRow } from '@shared/guess';
import { GuessError, GuessPage, loadGuessData, Loading, randomOf } from './guess';

const TRIES = 6;
const HINT_TEXT: Record<Hint, string> = { right: 'al posto giusto', present: 'nella linea, ma in un altro punto', absent: 'non nella linea' };

/** Wordle with an opening: find the line in six tries, each try a full sequence of moves from the start. */
export default function Chessle() {
  const { settings } = useSettings();
  const quiet = useMemo(() => ({ ...settings, premoves: false }), [settings]);
  const [lines, setLines] = useState<OpeningRow[] | null>(null);
  const [target, setTarget] = useState<{ name: string; san: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState<string[][]>([]);
  const [current, setCurrent] = useState<string[]>([]);

  const start = useCallback((list: OpeningRow[]) => {
    const pool = list.filter(([, san]) => { const length = san.split(' ').length; return length >= 6 && length <= 10; });
    const [name, san] = randomOf(pool);
    setTarget({ name, san: san.split(' ') });
    setTries([]);
    setCurrent([]);
  }, []);
  useEffect(() => {
    loadGuessData<OpeningRow>('openings').then((list) => { setLines(list); start(list); }).catch((failure: Error) => setError(failure.message));
  }, [start]);

  const chess = useMemo(() => { const board = new Chess(); current.forEach((san) => board.move(san)); return board; }, [current]);
  const won = !!target && tries.some((line) => line.join(' ') === target.san.join(' '));
  const over = won || tries.length >= TRIES;
  const playing = !!target && !over;
  const dests = useMemo(() => (playing ? legalDests(chess) : null), [chess, playing]);
  const turn = chess.turn() === 'w' ? 'white' : 'black';
  const history = chess.history({ verbose: true });
  const last = history[history.length - 1];

  const onMove = useCallback((from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => {
    if (!target || !playing) return;
    const move = new Chess(chess.fen()).move({ from, to, promotion });
    void playMove(move.san, settings);
    const line = [...current, move.san];
    if (line.length < target.san.length) { setCurrent(line); return; }
    // A full line is a try: it goes on the grid and the board goes back to the start.
    setTries((done) => [...done, line]);
    setCurrent([]);
  }, [target, playing, chess, current, settings]);

  if (error) return <GuessError message={error} />;
  const length = target?.san.length ?? 0;
  return (
    <GuessPage title="Chessle" status={<span className="pill tnum">{Math.min(tries.length + (over ? 0 : 1), TRIES)}/{TRIES}</span>}
      board={<Board chess={chess} orientation="white" lastMove={last ? [last.from, last.to] : null} dests={dests} playerColor={playing ? turn : null} settings={quiet} onMove={onMove} />}
      foot={over ? (
        <button type="button" className="btn btn-lg btn-block btn-primary" onClick={() => lines && start(lines)}><IconRestart size={22} />Nuova apertura</button>
      ) : (
        <button type="button" className="btn btn-lg btn-block" onClick={() => setCurrent(current.slice(0, -1))} disabled={!current.length}><IconPrev size={22} />Annulla mossa</button>
      )}>
      {!target ? <Loading /> : (
        <>
          {over ? (
            <div className={`puzzle-state ${won ? 'good' : 'bad'}`}>{won ? <IconCheck size={28} /> : <IconClose size={28} />}{won ? `Trovata in ${tries.length}!` : 'Tentativi finiti'}</div>
          ) : <p className="guess-text muted">Gioca entrambi i colori: trova un'apertura di <b className="tnum">{length}</b> semimosse.</p>}
          {over && <p className="guess-text"><b>{target.name}</b></p>}
          <ol className="chessle-grid" style={{ '--n': length } as React.CSSProperties} aria-label="Tentativi">
            {tries.map((line, row) => {
              const hints = chessleHints(line, target.san);
              return (
                <li key={row} className="chessle-row">
                  {line.map((san, at) => <span key={at} className={`chessle-cell hint-${hints[at]}`} title={HINT_TEXT[hints[at]]}><MoveText san={san} /><span className="visually-hidden">: {HINT_TEXT[hints[at]]}</span></span>)}
                </li>
              );
            })}
            {!over && (
              <li className="chessle-row is-current">
                {Array.from({ length }, (_, at) => <span key={at} className="chessle-cell">{current[at] ? <MoveText san={current[at]} /> : null}</span>)}
              </li>
            )}
            {over && !won && (
              <li className="chessle-row">
                {target.san.map((san, at) => <span key={at} className="chessle-cell hint-right"><MoveText san={san} /></span>)}
              </li>
            )}
          </ol>
          <p className="chessle-legend"><span className="chessle-cell hint-right" />giusta <span className="chessle-cell hint-present" />altro posto <span className="chessle-cell hint-absent" />assente</p>
        </>
      )}
    </GuessPage>
  );
}
