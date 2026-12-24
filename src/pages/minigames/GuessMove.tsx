import { useCallback, useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Board } from '@/chess/Board';
import type { Mark } from '@/chess/BoardMarks';
import { MoveText } from '@/chess/MoveList';
import { useSettings } from '@/lib/settings';
import { playMove } from '@/lib/sound';
import { IconCheck, IconClose, IconNext, IconRestart } from '@/ui/icons';
import { legalDests } from '@shared/game-rules';
import type { GameRow } from '@shared/guess';
import { GuessError, GuessPage, loadGuessData, Loading, randomOf, replay, type Ply } from './guess';

const GUESSES = 10;
const START_PLY = 16;

/** A game between strong players: from move 9 you play the winner's moves and see how many you guess. */
export default function GuessMove() {
  const { settings } = useSettings();
  const quiet = useMemo(() => ({ ...settings, premoves: false }), [settings]);
  const [games, setGames] = useState<GameRow[] | null>(null);
  const [game, setGame] = useState<GameRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<boolean[]>([]);
  const [shown, setShown] = useState<{ mine: string; marks: Mark[] } | null>(null);

  const start = useCallback((list: GameRow[]) => {
    const next = randomOf(list);
    setGame(next);
    setIndex(START_PLY + (next[2] === '0-1' ? 1 : 0));
    setResults([]);
    setShown(null);
  }, []);
  useEffect(() => {
    loadGuessData<GameRow>('move').then((list) => { setGames(list); start(list); }).catch((failure: Error) => setError(failure.message));
  }, [start]);

  const plies = useMemo<Ply[]>(() => (game ? replay(game[4].split(' ')) : []), [game]);
  const ply = plies[index];
  const chess = useMemo(() => new Chess(ply?.fen), [ply]);
  const player = game?.[2] === '0-1' ? 'black' : 'white';
  // Over after ten guesses, or when the game has no move of the player's left to guess.
  const done = !!plies.length && (results.length >= GUESSES || !plies[index + (shown ? 2 : 1)]);
  const guessing = !!ply && !shown && !done;
  const dests = useMemo(() => (guessing ? legalDests(chess) : null), [chess, guessing]);

  const advance = useCallback(() => {
    const reply = plies[index + 1];
    setShown(null);
    if (!reply) return;
    void playMove(reply.san, settings);
    setIndex(index + 1);
  }, [plies, index, settings]);

  const onMove = useCallback((from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => {
    if (!guessing) return;
    const real = plies[index + 1];
    const mine = new Chess(ply.fen).move({ from, to, promotion }).san;
    const right = mine === real.san;
    void playMove(real.san, settings);
    setResults((current) => [...current, right]);
    setIndex(index + 1);
    setShown({ mine, marks: right ? [{ orig: real.to, color: 'green' }] : [{ orig: from, dest: to, color: 'red' }, { orig: real.from, dest: real.to, color: 'green' }] });
  }, [guessing, plies, index, ply, settings]);

  // A right guess goes on by itself; a wrong one waits, so the arrows can be read.
  const right = results[results.length - 1];
  useEffect(() => {
    if (!shown || !right || done) return;
    const timer = window.setTimeout(advance, 700);
    return () => window.clearTimeout(timer);
  }, [shown, right, done, advance]);

  if (error) return <GuessError message={error} />;
  const score = results.filter(Boolean).length;
  return (
    <GuessPage title="Indovina la mossa" status={<span className="pill tnum">{score}/{results.length}</span>}
      board={<Board chess={chess} orientation={player} lastMove={ply?.from ? [ply.from, ply.to] : null} dests={dests} playerColor={player} settings={quiet} onMove={onMove} marks={shown?.marks} />}
      foot={done ? (
        <button type="button" className="btn btn-lg btn-block btn-primary" onClick={() => games && start(games)}><IconRestart size={22} />Nuova partita</button>
      ) : shown && !right ? (
        <button type="button" className="btn btn-lg btn-block btn-primary" onClick={advance}>Continua<IconNext size={22} /></button>
      ) : <p className="guess-text muted">Mossa {results.length + 1} di {GUESSES}</p>}>
      {!game || !ply ? <Loading /> : (
        <>
          {done ? (
            <div className="puzzle-state good"><IconCheck size={28} />Hai indovinato {score} mosse su {results.length}</div>
          ) : shown ? (
            right
              ? <div className="puzzle-state good"><IconCheck size={28} />Giusta!</div>
              : <div className="puzzle-state bad"><IconClose size={28} /><span>Hai giocato <MoveText san={shown.mine} />, in partita <MoveText san={plies[index].san} /></span></div>
          ) : (
            <div className="puzzle-state"><span className={`turn-dot ${player}`} />Giochi col {player === 'white' ? 'Bianco' : 'Nero'}: che mossa ha fatto il vincitore?</div>
          )}
          <dl className="puzzle-facts">
            <div><dt>Bianco · Nero</dt><dd className="tnum">{game[0]} · {game[1]}</dd></div>
          </dl>
          <ol className="guess-marks" aria-label="Risultati">
            {results.map((value, at) => <li key={at} className={value ? 'is-right' : 'is-wrong'}>{value ? <IconCheck size={16} /> : <IconClose size={16} />}</li>)}
          </ol>
        </>
      )}
    </GuessPage>
  );
}
