import { useEffect, type ComponentType } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { IconBlitz, IconBook, IconBrain, IconCrown, IconCup, IconEngine, IconEye, IconFlag, IconGame, IconMedal, IconPuzzle, IconRefresh, IconStar, IconStopwatch, IconTarget } from '@/ui/icons';
import { bandOf } from '@shared/puzzles';
import { loadBand, sessionLevel } from './data';

interface Mode { to: string; title: string; text: string; Icon: ComponentType<{ size?: number }>; login?: boolean }

// New minigames are one more entry here and one more route in App.tsx.
const MODES: Mode[] = [
  { to: 'puzzle', title: 'Puzzle', text: 'Tattiche al tuo livello di Chess.com', Icon: IconTarget },
  { to: 'giornaliero', title: 'Puzzle del giorno', text: 'Lo stesso per tutti, ogni giorno', Icon: IconStar },
  { to: 'difficili', title: 'Puzzle difficili', text: '300 punti sopra il tuo livello', Icon: IconBrain },
  { to: 'streak', title: 'Puzzle Streak', text: 'Sempre più difficili, al primo errore finisce', Icon: IconBlitz },
  { to: 'storm', title: 'Puzzle Storm', text: '3 minuti, quanti ne risolvi?', Icon: IconStopwatch },
  { to: 'racer', title: 'Puzzle Racer', text: 'Gara live con gli amici sugli stessi puzzle', Icon: IconFlag },
  { to: 'ripasso', title: 'Ripasso errori', text: 'I puzzle che hai sbagliato', Icon: IconRefresh, login: true },
  { to: 'statistiche', title: 'Statistiche', text: 'Temi forti e deboli, record', Icon: IconMedal, login: true },
  { to: 'classifiche', title: 'Classifiche', text: 'Storm e Streak', Icon: IconCup },
];

const GUESS: Mode[] = [
  { to: 'indovina-elo', title: "Indovina l'Elo", text: 'Guarda una partita vera e stima il livello', Icon: IconCrown },
  { to: 'indovina-mossa', title: 'Indovina la mossa', text: 'Gioca le mosse del vincitore di una partita forte', Icon: IconGame },
  { to: 'chessle', title: 'Chessle', text: "Trova l'apertura in sei tentativi", Icon: IconPuzzle },
  { to: 'indovina-apertura', title: "Indovina l'apertura", text: 'Dal finale della linea, il suo nome', Icon: IconBook },
  { to: 'indovina-valutazione', title: 'Indovina la valutazione', text: 'Chi sta meglio, e di quanto?', Icon: IconEngine },
  { to: 'cieca', title: 'Tattica alla cieca', text: "La mossa dell'avversario è solo scritta", Icon: IconEye },
];

export default function Hub() {
  useDocumentTitle('Minigiochi · TaxChess');
  const { profile } = useAuth();
  // While the player picks, fetch the puzzle page and its first puzzles, so opening one is instant.
  useEffect(() => {
    void import('./Training').catch(() => undefined);
    void import('./Run').catch(() => undefined);
    loadBand(bandOf(sessionLevel(profile))).catch(() => undefined);
  }, [profile]);
  return (
    <div className="page minigames">
      <div className="page-head">
        <h1 className="page-title">Minigiochi</h1>
        {profile && <span className="pill tnum" title="Parte dal tuo Elo rapid di Chess.com e segue i puzzle di oggi">Livello puzzle {sessionLevel(profile)}</span>}
      </div>
      <h2 className="list-title">Puzzle</h2>
      <ModeGrid modes={MODES} loggedIn={!!profile} />
      <h2 className="list-title">Indovina</h2>
      <ModeGrid modes={GUESS} loggedIn={!!profile} />
    </div>
  );
}

function ModeGrid({ modes, loggedIn }: { modes: Mode[]; loggedIn: boolean }) {
  return (
    <div className="mode-grid">
      {modes.map(({ to, title, text, Icon, login }) => (
        <Link key={to} to={to} className="btn mode-card">
          <Icon size={30} />
          <span className="mode-text"><strong>{title}</strong><span>{login && !loggedIn ? 'Accedi per usarlo' : text}</span></span>
        </Link>
      ))}
    </div>
  );
}
