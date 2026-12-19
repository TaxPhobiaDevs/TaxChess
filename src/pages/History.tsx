import { Link } from 'react-router';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { Spinner } from '@/ui/common';
import { Scene } from '@/ui/Sprite';
import { IconLogin } from '@/ui/icons';
import { GameList } from './GameList';

export default function History() {
  useDocumentTitle('Cronologia · TaxChess');
  const { profile, session, signIn, loading } = useAuth();
  if (loading) return <div className="page empty"><Spinner /></div>;
  if (!session) return (
    <div className="page empty"><Scene name="gate" /><h1 className="page-title">La tua cronologia</h1><p>Accedi con Discord per ritrovare e rivedere le tue partite.</p>
      <button type="button" className="btn btn-primary btn-lg" onClick={() => void signIn()}><IconLogin size={20} />Accedi con Discord</button></div>
  );
  if (!profile) return <div className="page empty"><Spinner /></div>;
  return (
    <div className="page">
      <div className="page-head"><h1 className="page-title">Cronologia</h1><Link className="btn" to={`/u/${profile.user_id}`}>Il mio profilo</Link></div>
      <GameList userId={profile.user_id} />
    </div>
  );
}
