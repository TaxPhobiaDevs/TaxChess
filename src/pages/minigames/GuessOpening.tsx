import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Board } from '@/chess/Board';
import { MoveText } from '@/chess/MoveList';
import { useSettings } from '@/lib/settings';
import { IconCheck, IconClose } from '@/ui/icons';
import { openingFamily, type OpeningRow } from '@shared/guess';
import { GuessError, GuessPage, loadGuessData, Loading, NextButton, randomOf, replay, RoundPill, RoundPoints, useRounds } from './guess';

const ROUNDS = 10;
const CHOICES = 4;

export default function GuessOpening() {
  const { settings } = useSettings();
  // Lines of 3 to 7 moves: shorter ones are too easy, longer ones hard to follow.
  const game = useRounds<OpeningRow>('openings', ROUNDS, ([, san]) => { const length = san.split(' ').length; return length >= 6 && length <= 14; });
  const [all, setAll] = useState<OpeningRow[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const plies = useMemo(() => (game.item ? replay(game.item[1].split(' ')) : []), [game.item]);
  const end = plies[plies.length - 1];
  const chess = useMemo(() => new Chess(end?.fen), [end]);

  // Three wrong names from other families, so the right one is not given away by its prefix alone.
  const options = useMemo(() => {
    if (!game.item || !all.length) return [];
    const family = openingFamily(game.item[0]);
    const names = new Set([game.item[0]]);
    for (let tries = 0; names.size < CHOICES && tries < 200; tries += 1) {
      const [name] = randomOf(all);
      if (openingFamily(name) !== family && ![...names].some((other) => openingFamily(other) === openingFamily(name))) names.add(name);
    }
    return [...names].sort(() => Math.random() - 0.5);
  }, [game.item, all]);

  // The same cached file as the rounds: the full list gives the wrong answers.
  useEffect(() => { loadGuessData<OpeningRow>('openings').then(setAll).catch(() => undefined); }, []);
  if (game.error) return <GuessError message={game.error} />;

  const choose = (name: string) => {
    if (game.revealed || !game.item) return;
    setPicked(name);
    game.score(name === game.item[0] ? 1 : 0);
  };
  const next = () => { setPicked(null); game.next(); };
  return (
    <GuessPage title="Indovina l'apertura" status={<RoundPill round={game.round} rounds={ROUNDS} total={game.total} />}
      board={<Board chess={chess} orientation="white" lastMove={end?.from ? [end.from, end.to] : null} dests={null} playerColor={null} settings={settings} onMove={() => undefined} />}
      foot={game.revealed ? <NextButton over={game.over} onNext={next} /> : <p className="guess-text muted">Scegli il nome giusto tra i quattro.</p>}>
      {!game.item || !options.length ? <Loading /> : (
        <>
          <p className="guess-line">{plies.slice(1).map(({ san }, index) => <span key={index}>{index % 2 === 0 && <i className="tnum">{index / 2 + 1}.</i>}<MoveText san={san} /></span>)}</p>
          <div className="choices guess-choices">
            {options.map((name) => {
              const right = game.revealed && name === game.item![0];
              const wrong = game.revealed && name === picked && !right;
              return (
                <button key={name} type="button" className={`btn guess-choice${right ? ' is-right' : ''}${wrong ? ' is-wrong' : ''}`} onClick={() => choose(name)} aria-disabled={game.revealed}>
                  {right && <IconCheck size={20} />}{wrong && <IconClose size={20} />}{name}
                </button>
              );
            })}
          </div>
          <RoundPoints points={game.points} over={game.over} max={1} />
        </>
      )}
    </GuessPage>
  );
}
