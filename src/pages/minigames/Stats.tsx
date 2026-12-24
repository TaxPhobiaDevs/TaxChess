import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { Spinner } from '@/ui/common';
import { IconBlitz, IconRefresh, IconStar, IconStopwatch, IconTarget } from '@/ui/icons';
import { displayRating } from '@shared/glicko';
import { themeName } from '@shared/puzzles';
import { fetchMine, type MyPuzzles } from './data';
import { LoginNeeded } from './Training';

const percent = (solved: number, total: number) => (total ? Math.round((solved / total) * 100) : 0);

export default function Stats() {
  useDocumentTitle('Statistiche puzzle · TaxChess');
  const { session, signIn, loading } = useAuth();
  const [mine, setMine] = useState<MyPuzzles | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    fetchMine().then(setMine).catch((failure: Error) => setError(failure.message));
  }, [session]);

  if (!loading && !session) return <LoginNeeded onSignIn={signIn} />;
  if (error) return <div className="page empty"><p>{error}</p></div>;
  if (!mine) return <div className="page empty"><Spinner /></div>;

  const rating = displayRating(mine.rating);
  const themes = [...mine.stats.themes].sort((a, b) => a.solved / a.total - b.solved / b.total);
  return (
    <div className="page minigames">
      <div className="page-head"><h1 className="page-title">Statistiche puzzle</h1></div>
      <div className="stat-grid">
        <div className="panel stat"><IconTarget size={22} /><span className="muted">Rating</span><b className="tnum">{rating.value}{rating.provisional ? '?' : ''}</b></div>
        <div className="panel stat"><IconRefresh size={22} /><span className="muted">Risolti</span><b className="tnum">{percent(mine.stats.solved, mine.stats.total)}%</b><span className="muted tnum">{mine.stats.solved} su {mine.stats.total}</span></div>
        <div className="panel stat"><IconStar size={22} /><span className="muted">Serie giornaliera</span><b className="tnum">{mine.daily.streak}</b></div>
        <div className="panel stat"><IconStopwatch size={22} /><span className="muted">Record Storm</span><b className="tnum">{mine.records.storm ?? '–'}</b></div>
        <div className="panel stat"><IconBlitz size={22} /><span className="muted">Record Streak</span><b className="tnum">{mine.records.streak ?? '–'}</b></div>
      </div>
      <section className="panel">
        <h2>Temi, dal più debole</h2>
        {themes.length === 0 ? (
          <p className="muted">Servono almeno 5 puzzle per tema. <Link to="/minigiochi/puzzle">Gioca qualche puzzle</Link>.</p>
        ) : (
          <ul className="theme-list">
            {themes.map((theme) => (
              <li key={theme.theme}>
                <span>{themeName(theme.theme)}</span>
                <span className="progress" aria-hidden="true"><i style={{ transform: `scaleX(${theme.solved / theme.total})` }} /></span>
                <span className="tnum">{percent(theme.solved, theme.total)}% <span className="muted">({theme.total})</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {mine.stats.review.length > 0 && (
        <Link className="btn btn-primary btn-lg" to="/minigiochi/ripasso"><IconRefresh size={22} />Ripassa {mine.stats.review.length} puzzle sbagliati</Link>
      )}
    </div>
  );
}
