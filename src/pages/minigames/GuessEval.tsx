import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Board } from '@/chess/Board';
import { useSettings } from '@/lib/settings';
import { Slider } from '@/ui/Slider';
import { EVAL_LIMIT, evalPawns, evalPoints, type EvalRow } from '@shared/guess';
import { GuessError, GuessPage, Loading, NextButton, RoundPill, RoundPoints, useRounds } from './guess';

const ROUNDS = 10;
const format = (pawns: number) => (pawns >= EVAL_LIMIT ? 'Matto Bianco' : pawns <= -EVAL_LIMIT ? 'Matto Nero' : `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`);
const said = (score: string) => (score.startsWith('#') ? `matto in ${score.replace(/[#-]/g, '')} per il ${score.includes('-') ? 'Nero' : 'Bianco'}` : format(evalPawns(score)));

export default function GuessEval() {
  const { settings } = useSettings();
  const game = useRounds<EvalRow>('eval', ROUNDS);
  const [guess, setGuess] = useState(0);
  useEffect(() => setGuess(0), [game.item]);
  const chess = useMemo(() => new Chess(game.item?.[0]), [game.item]);
  if (game.error) return <GuessError message={game.error} />;

  const white = chess.turn() === 'w';
  const actual = game.item ? evalPawns(game.item[1]) : 0;
  return (
    <GuessPage title="Indovina la valutazione" status={<RoundPill round={game.round} rounds={ROUNDS} total={game.total} />}
      board={<Board chess={chess} orientation={white ? 'white' : 'black'} dests={null} playerColor={null} settings={settings} onMove={() => undefined} />}
      foot={game.revealed ? <NextButton over={game.over} onNext={game.next} /> : (
        <>
          <Slider label="Valutazione (pedoni, + per il Bianco)" value={guess} min={-EVAL_LIMIT} max={EVAL_LIMIT} step={0.5} format={format} onChange={setGuess} />
          <button type="button" className="btn btn-lg btn-block btn-primary" disabled={!game.item} onClick={() => game.score(evalPoints(guess, actual))}>Conferma</button>
        </>
      )}>
      {!game.item ? <Loading /> : (
        <>
          <div className="puzzle-state"><span className={`turn-dot ${white ? 'white' : 'black'}`} />Muove il {white ? 'Bianco' : 'Nero'}</div>
          {game.revealed ? (
            <dl className="puzzle-facts guess-answer">
              <div><dt>Il motore dice</dt><dd className="tnum">{said(game.item[1])} <small>(hai detto {format(guess)})</small></dd></div>
              <div><dt>Giocatori</dt><dd className="tnum">{game.item[2]} · {game.item[3]}</dd></div>
              <div><dt>Punti</dt><dd className="tnum">{game.points[game.round]}</dd></div>
            </dl>
          ) : <p className="guess-text muted">Chi sta meglio, e di quanto? Da una partita vera analizzata da Stockfish.</p>}
          <RoundPoints points={game.points} over={game.over} />
        </>
      )}
    </GuessPage>
  );
}
