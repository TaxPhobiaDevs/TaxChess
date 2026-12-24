import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { Avatar, Spinner } from '@/ui/common';
import { fetchLeaderboard, type Board, type LeaderRow, type Period } from './data';

const BOARDS: Array<[Board, string]> = [['storm', 'Storm'], ['streak', 'Streak']];
const PERIODS: Array<[Period, string]> = [['day', '24 ore'], ['week', 'Settimana'], ['all', 'Sempre']];

export default function Leaderboard() {
  useDocumentTitle('Classifiche puzzle · TaxChess');
  const { profile } = useAuth();
  const [board, setBoard] = useState<Board>('storm');
  const [period, setPeriod] = useState<Period>('week');
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let live = true;
    setRows(null);
    setError(null);
    fetchLeaderboard(board, period).then((data) => live && setRows(data.rows)).catch((failure: Error) => live && setError(failure.message));
    return () => { live = false; };
  }, [board, period, retry]);

  return (
    <div className="page minigames">
      <div className="page-head"><h1 className="page-title">Classifiche</h1></div>
      <div className="seg" role="tablist" aria-label="Classifica">
        {BOARDS.map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={board === value} onClick={() => setBoard(value)}>{label}</button>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Periodo">
          {PERIODS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)}>{label}</button>
          ))}
      </div>
      {error ? <p className="empty">{error} <button type="button" className="btn" onClick={() => setRetry((value) => value + 1)}>Riprova</button></p> : !rows ? <div className="empty"><Spinner /></div> : rows.length === 0 ? (
        <p className="empty muted">Ancora nessuno in classifica. <Link to={`/minigiochi/${board}`}>Sii il primo</Link>.</p>
      ) : (
        <ol className="list leaderboard">
          {rows.map((row, index) => (
            <li key={row.user_id} className={`row${row.user_id === profile?.user_id ? ' me' : ''}`}>
              <span className="rank tnum">{index + 1}</span>
              <Link to={`/u/${row.user_id}`} className="row-main"><Avatar url={row.avatar_url} name={row.username} size={32} /><span>{row.username}</span></Link>
              <b className="tnum">{row.score}</b>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
