import { useEffect, useRef, type ComponentType } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { IconBlitz, IconBrain, IconCup, IconMedal, IconRefresh, IconStar, IconStopwatch, IconTarget } from '@/ui/icons';
import { displayRating, INITIAL_RATING } from '@shared/glicko';

interface Mode { to: string; title: string; text: string; Icon: ComponentType<{ size?: number }>; login?: boolean }

// New minigames are one more entry here and one more route in App.tsx.
const MODES: Mode[] = [
  { to: 'puzzle', title: 'Puzzle', text: 'Tattiche al tuo livello, con rating', Icon: IconTarget },
  { to: 'giornaliero', title: 'Puzzle del giorno', text: 'Lo stesso per tutti, ogni giorno', Icon: IconStar },
  { to: 'difficili', title: 'Puzzle difficili', text: '300 punti sopra il tuo rating', Icon: IconBrain },
  { to: 'streak', title: 'Puzzle Streak', text: 'Sempre più difficili, al primo errore finisce', Icon: IconBlitz },
  { to: 'storm', title: 'Puzzle Storm', text: '3 minuti, quanti ne risolvi?', Icon: IconStopwatch },
  { to: 'ripasso', title: 'Ripasso errori', text: 'I puzzle che hai sbagliato', Icon: IconRefresh, login: true },
  { to: 'statistiche', title: 'Statistiche', text: 'Rating, temi forti e deboli', Icon: IconMedal, login: true },
  { to: 'classifiche', title: 'Classifiche', text: 'Storm, Streak e rating puzzle', Icon: IconCup },
];

export default function Hub() {
  useDocumentTitle('Minigiochi · TaxChess');
  const { profile, loading, refreshProfile } = useAuth();
  // The puzzle rating changes while playing; the profile in memory is from page load.
  const refresh = useRef(refreshProfile);
  refresh.current = refreshProfile;
  useEffect(() => { if (!loading) void refresh.current(); }, [loading]);
  const rating = profile ? displayRating(profile.ratings.puzzle ?? INITIAL_RATING) : null;
  return (
    <div className="page minigames">
      <div className="page-head">
        <h1 className="page-title">Minigiochi</h1>
        {rating && <span className="pill tnum">Rating puzzle {rating.value}{rating.provisional ? '?' : ''}</span>}
      </div>
      <h2 className="list-title">Puzzle</h2>
      <div className="mode-grid">
        {MODES.map(({ to, title, text, Icon, login }) => (
          <Link key={to} to={to} className="btn mode-card">
            <Icon size={30} />
            <span className="mode-text"><strong>{title}</strong><span>{login && !profile ? 'Accedi per usarlo' : text}</span></span>
          </Link>
        ))}
      </div>
    </div>
  );
}
