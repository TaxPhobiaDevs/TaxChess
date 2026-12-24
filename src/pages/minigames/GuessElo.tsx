import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Board } from '@/chess/Board';
import { MoveList } from '@/chess/MoveList';
import { useSettings } from '@/lib/settings';
import { Slider } from '@/ui/Slider';
import { IconFirst, IconLast, IconNext, IconPrev } from '@/ui/icons';
import { eloPoints, type GameRow } from '@shared/guess';
import { GuessError, GuessPage, Loading, NextButton, replay, RoundPill, RoundPoints, useRounds } from './guess';

const ROUNDS = 5;
const RESULT: Record<string, string> = { '1-0': 'Vince il Bianco', '0-1': 'Vince il Nero', '1/2-1/2': 'Patta' };

/** Lichess time controls are in seconds: "300+3" is 5+3. */
const clock = (control: string) => { const [base, increment] = control.split('+').map(Number); return Number.isFinite(base) ? `${base / 60}+${increment ?? 0}` : 'Per corrispondenza'; };

export default function GuessElo() {
  const { settings } = useSettings();
  const game = useRounds<GameRow>('elo', ROUNDS);
  const plies = useMemo(() => (game.item ? replay(game.item[4].split(' ')) : []), [game.item]);
  const [index, setIndex] = useState(0);
  const [guess, setGuess] = useState(1500);
  useEffect(() => { setIndex(0); setGuess(1500); }, [game.item]);
  const ply = plies[index];
  const chess = useMemo(() => new Chess(ply?.fen), [ply]);
  if (game.error) return <GuessError message={game.error} />;

  const last = plies.length - 1;
  const [white, black, result, timeControl] = game.item ?? [0, 0, '', ''];
  const average = Math.round((white + black) / 2);
  const go = (to: number) => setIndex(Math.max(0, Math.min(last, to)));
  return (
    <GuessPage title="Indovina l'Elo" status={<RoundPill round={game.round} rounds={ROUNDS} total={game.total} />}
      board={<Board chess={chess} orientation="white" lastMove={ply?.from ? [ply.from, ply.to] : null} dests={null} playerColor={null} settings={settings} onMove={() => undefined} />}
      foot={game.revealed ? <NextButton over={game.over} onNext={game.next} label="Prossima partita" /> : (
        <>
          <div className="controls">
            <button type="button" className="btn btn-icon" onClick={() => go(0)} disabled={index === 0} aria-label="Inizio"><IconFirst size={20} /></button>
            <button type="button" className="btn btn-icon" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Indietro"><IconPrev size={20} /></button>
            <button type="button" className="btn btn-icon" onClick={() => go(index + 1)} disabled={index >= last} aria-label="Avanti di una mossa"><IconNext size={20} /></button>
            <button type="button" className="btn btn-icon" onClick={() => go(last)} disabled={index >= last} aria-label="Fine"><IconLast size={20} /></button>
          </div>
          <Slider label="Elo medio dei due giocatori" value={guess} min={600} max={2600} step={25} format={String} onChange={setGuess} />
          <button type="button" className="btn btn-lg btn-block btn-primary" disabled={!game.item} onClick={() => game.score(eloPoints(guess, average))}>Conferma</button>
        </>
      )}>
      {!game.item ? <Loading /> : (
        <>
          {game.revealed ? (
            <dl className="puzzle-facts guess-answer">
              <div><dt>Elo medio</dt><dd className="tnum">{average} <small>(hai detto {guess})</small></dd></div>
              <div><dt>Bianco · Nero</dt><dd className="tnum">{white} · {black}</dd></div>
              <div><dt>Partita</dt><dd>{RESULT[result] ?? result} · {clock(timeControl)}</dd></div>
              <div><dt>Punti</dt><dd className="tnum">{game.points[game.round]}</dd></div>
            </dl>
          ) : <p className="guess-text muted">Guarda la partita e indovina il livello dei giocatori.</p>}
          <MoveList san={plies.slice(1).map(({ san }) => san)} current={index} onSelect={go} />
          <RoundPoints points={game.points} over={game.over} />
        </>
      )}
    </GuessPage>
  );
}
