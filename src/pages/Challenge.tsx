import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CATEGORY_LABEL, formatControl } from '@shared/time-controls';
import type { SeekRow } from '@shared/types';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { Avatar, Spinner, useToast } from '@/ui/common';
import { CategoryIcon } from '@/ui/CategoryIcon';
import { IconLogin } from '@/ui/icons';
import { watchSeek } from '@/lib/seeks';

export default function Challenge() {
  const { seekId = '' } = useParams();
  const { profile, session, signIn, loading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [seek, setSeek] = useState<SeekRow | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [busy, setBusy] = useState(false);
  useDocumentTitle('Sfida · TaxChess');

  useEffect(() => {
    let cancelled = false;
    api<{ seek: SeekRow }>(`seeks/${seekId}`, { auth: false })
      .then(({ seek: row }) => { if (!cancelled) { setSeek(row); setState('ready'); } })
      .catch(() => { if (!cancelled) setState('missing'); });
    return () => { cancelled = true; };
  }, [seekId]);

  // The host waits on this page too: when the friend accepts, both land in the game.
  useEffect(() => {
    if (!seek || seek.user_id !== profile?.user_id || seek.game_id) return;
    return watchSeek(seekId, (gameId) => navigate(`/game/${gameId}`));
  }, [seek, profile, seekId, navigate]);

  if (state === 'loading' || loading) return <div className="page empty"><Spinner /></div>;
  if (state === 'missing' || !seek) return <div className="page empty"><h1 className="page-title">Sfida non trovata</h1><p>Il link è scaduto o è sbagliato.</p><Link className="btn btn-primary" to="/">Vai alla lobby</Link></div>;

  const mine = seek.user_id === profile?.user_id;
  const taken = Boolean(seek.game_id);
  const expired = Date.parse(seek.expires_at) < Date.now();

  const accept = async () => {
    setBusy(true);
    try {
      const { gameId } = await api<{ gameId: string }>(`seeks/${seek.id}/accept`, { method: 'POST', body: {} });
      navigate(`/game/${gameId}`);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'Non riesco ad accettare la sfida.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 520 }}>
      <div className="card panel" style={{ display: 'grid', gap: 18, justifyItems: 'center', textAlign: 'center', padding: 32 }}>
        <Avatar url={seek.profile?.avatar_url} name={seek.profile?.username ?? '?'} size={72} />
        <h1 className="page-title" style={{ fontSize: 28 }}>{mine ? 'La tua sfida' : `${seek.profile?.username ?? 'Un giocatore'} ti sfida`}</h1>
        <div className="strip-name"><CategoryIcon category={seek.category} />{formatControl({ base: seek.base_seconds, inc: seek.inc_seconds })} · {CATEGORY_LABEL[seek.category]} · {seek.rated ? 'classificata' : 'amichevole'}</div>
        {taken ? (
          <>
            <p className="muted">Questa sfida è già stata accettata.</p>
            <Link className="btn" to={`/game/${seek.game_id}`}>Guarda la partita</Link>
          </>
        ) : expired ? <p className="muted">La sfida è scaduta.</p> : mine ? (
          <><p className="muted">Mandi il link a un amico: la partita parte appena lo apre.</p><div style={{ display: 'flex', alignItems: 'center', gap: 10 }} className="muted"><Spinner label="In attesa" />In attesa dell'avversario</div></>
        ) : !session ? (
          <button type="button" className="btn btn-primary btn-lg" onClick={() => void signIn()}><IconLogin size={20} />Accedi con Discord per giocare</button>
        ) : (
          <button type="button" className="btn btn-primary btn-lg" disabled={busy || !profile} onClick={() => void accept()}>Accetta la sfida</button>
        )}
      </div>
    </div>
  );
}
