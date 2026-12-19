import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { scoreFor } from '@shared/game-rules';
import { formatControl } from '@shared/time-controls';
import type { GameWithPlayers } from '@shared/types';
import { timeAgo } from '@/chess/format';
import { supabase } from '@/lib/supabase';
import { Avatar, Spinner } from '@/ui/common';
import { CategoryIcon } from '@/ui/CategoryIcon';
import { Sprite } from '@/ui/Sprite';
import { IconBrain, IconNext, IconPrev } from '@/ui/icons';

const SELECT = '*, white:chess_profiles!white_id(user_id,username,avatar_url,ratings), black:chess_profiles!black_id(user_id,username,avatar_url,ratings)';
const PAGE = 15;

type Filter = 'all' | 'win' | 'draw' | 'loss';

export function GameList({ userId }: { userId: string }) {
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [rows, setRows] = useState<GameWithPlayers[] | null>(null);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => { setPage(0); }, [filter, userId]);

  useEffect(() => {
    let cancelled = false;
    setRows(null);
    setFailed(false);
    let query = supabase.from('chess_games').select(SELECT, { count: 'exact' })
      .or(`white_id.eq.${userId},black_id.eq.${userId}`).eq('status', 'finished');
    if (filter === 'draw') query = query.eq('result', '1/2-1/2');
    if (filter === 'win') query = query.or(`and(white_id.eq.${userId},result.eq.1-0),and(black_id.eq.${userId},result.eq.0-1)`);
    if (filter === 'loss') query = query.or(`and(white_id.eq.${userId},result.eq.0-1),and(black_id.eq.${userId},result.eq.1-0)`);
    query.order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1).then(({ data, count, error }) => {
      if (cancelled) return;
      if (error) { setFailed(true); setRows([]); return; }
      setRows(data as unknown as GameWithPlayers[]);
      setTotal(count ?? 0);
    });
    return () => { cancelled = true; };
  }, [userId, filter, page]);

  const pages = Math.max(1, Math.ceil(total / PAGE));
  return (
    <section className="card panel" aria-label="Partite">
      <div className="options">
        <div className="seg" role="group" aria-label="Filtro risultato">
          {([['all', 'Tutte'], ['win', 'Vinte'], ['draw', 'Patte'], ['loss', 'Perse']] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
      </div>
      {rows === null ? <div className="empty"><Spinner /></div> : failed ? <div className="empty"><p>Non riesco a caricare le partite.</p></div> : rows.length === 0 ? (
        <div className="empty"><Sprite name="chess_pawn" size={80} /><p>Nessuna partita qui. Gioca la prima!</p><Link className="btn btn-primary" to="/">Vai alla lobby</Link></div>
      ) : (
        <div className="list">
          {rows.map((game) => {
            const color = game.white_id === userId ? 'white' : 'black';
            const opponent = color === 'white' ? game.black : game.white;
            const opponentRating = color === 'white' ? game.black_rating : game.white_rating;
            const delta = color === 'white' ? game.white_delta : game.black_delta;
            const score = game.result ? scoreFor(game.result, color) : 0.5;
            return (
              <div className="row" key={game.id}>
                <span className={`result-chip ${score === 1 ? 'win' : score === 0 ? 'loss' : 'draw'}`}>{score === 1 ? 'V' : score === 0 ? 'S' : 'P'}</span>
                <Link to={`/game/${game.id}`} className="row-main" style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <Avatar url={opponent.avatar_url} name={opponent.username} size={34} />
                  <div style={{ minWidth: 0 }}><strong>{opponent.username} <span className="muted tnum">{opponentRating}</span></strong>
                    <span className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><CategoryIcon category={game.category} size={14} />{formatControl({ base: game.base_seconds, inc: game.inc_seconds })} · {Math.ceil(game.ply / 2)} mosse · {timeAgo(game.created_at)}</span></div>
                </Link>
                {game.rated && delta !== null && <span className={`tnum ${delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : 'muted'}`}>{delta > 0 ? '+' : ''}{delta}</span>}
                <Link className="btn btn-icon btn-ghost" to={`/analysis/${game.id}`} aria-label="Analizza la partita"><IconBrain size={20} /></Link>
              </div>
            );
          })}
        </div>
      )}
      {total > PAGE && (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 14, marginTop: 14 }}>
          <button type="button" className="btn btn-icon" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Pagina precedente"><IconPrev size={20} /></button>
          <span className="muted tnum">{page + 1} / {pages}</span>
          <button type="button" className="btn btn-icon" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} aria-label="Pagina successiva"><IconNext size={20} /></button>
        </div>
      )}
    </section>
  );
}
