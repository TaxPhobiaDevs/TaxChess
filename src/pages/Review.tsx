import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { timeAgo } from '@/chess/format';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import {
  chesscomArchives, chesscomMonth, findChesscomGame, formatTimeControl, importListed, importPgn, isUsername, lichessGame, lichessGames,
  listImports, loadAccounts, parseChesscomLink, type ChesscomLink, parseLichessLink, removeImport, saveAccounts, saveImport,
  type ImportedGame, type LinkedAccounts, type ListedGame,
} from '@/review-import/imports';
import { Spinner, useToast } from '@/ui/common';
import { BrandIcon } from '@/ui/brands';
import { IconLogin, IconRefresh, IconReview, IconTrash, IconUpload } from '@/ui/icons';
import { GameList } from './GameList';

type Site = 'chesscom' | 'lichess';
type Tab = 'pgn' | Site;

const SITES: Record<Site, string> = { chesscom: 'Chess.com', lichess: 'Lichess' };
const SOURCES: Record<ImportedGame['source'], string> = { pgn: 'PGN', ...SITES };

/** Scores a result for one side: 1 win, 0 loss, 0.5 draw, null unfinished. */
function scoreOf(result: string, color: 'white' | 'black'): number | null {
  if (result === '1/2-1/2') return 0.5;
  if (result !== '1-0' && result !== '0-1') return null;
  return (result === '1-0') === (color === 'white') ? 1 : 0;
}

function ResultChip({ score }: { score: number | null }) {
  if (score === null) return <span className="result-chip draw" title="Non conclusa">–</span>;
  return <span className={`result-chip ${score === 1 ? 'win' : score === 0 ? 'loss' : 'draw'}`}>{score === 1 ? 'V' : score === 0 ? 'S' : 'P'}</span>;
}

const rated = (player: { name: string; rating: number | null }) => (
  <>{player.name}{player.rating !== null && <> <span className="muted tnum">{player.rating}</span></>}</>
);

export default function Review() {
  useDocumentTitle('Game Review · TaxChess');
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState<LinkedAccounts>(loadAccounts);
  const [tab, setTab] = useState<Tab | null>(null);
  const [imports, setImports] = useState<ImportedGame[]>(listImports);

  const open = useCallback((game: ImportedGame) => {
    saveImport(game);
    navigate(`/review/${encodeURIComponent(game.key)}`);
  }, [navigate]);

  const link = (site: Site, name: string | null) => {
    const next = { ...accounts };
    if (name) next[site] = name; else delete next[site];
    saveAccounts(next);
    setAccounts(next);
  };

  return (
    <div className="page review-page">
      <div className="page-head"><h1 className="page-title">Game Review</h1></div>
      <div className="review-sources" role="group" aria-label="Da dove importare la partita">
        {(['pgn', 'chesscom', 'lichess'] as const).map((value) => (
          <button key={value} type="button" className="btn btn-lg" aria-pressed={tab === value} aria-controls="review-import" onClick={() => setTab(tab === value ? null : value)}>
            {value === 'pgn' ? <IconUpload size={22} /> : <BrandIcon site={value} size={22} />}{value === 'pgn' ? 'PGN' : SITES[value]}
          </button>
        ))}
      </div>
      <div id="review-import">
        {tab === 'pgn' && <PgnPanel onOpen={open} />}
        {(tab === 'chesscom' || tab === 'lichess') && <SitePanel key={tab} site={tab} account={accounts[tab] ?? null} onLink={(name) => link(tab, name)} onOpen={open} />}
      </div>

      {imports.length > 0 && (
        <section className="panel" aria-label="Importate di recente">
          <h2><IconReview size={22} />Importate di recente</h2>
          <div className="list">
            {imports.map((game) => (
              <div className="row" key={game.key}>
                <ResultChip score={game.viewerColor ? scoreOf(game.result, game.viewerColor) : null} />
                <Link to={`/review/${encodeURIComponent(game.key)}`} className="row-main row-link">
                  <div><strong>{rated(game.white)} – {rated(game.black)}</strong>
                    <span className="muted row-info">{SOURCES[game.source]} · {game.result} · {Math.ceil(game.uci.length / 2)} mosse · {timeAgo(game.importedAt)}</span></div>
                </Link>
                <button type="button" className="btn btn-icon" aria-label="Togli dalla lista" onClick={() => { removeImport(game.key); setImports(listImports()); }}><IconTrash size={20} /></button>
              </div>
            ))}
          </div>
        </section>
      )}

      <TaxChessGames />
    </div>
  );
}

function TaxChessGames() {
  const { profile, session, signIn, loading } = useAuth();
  return (
    <section className="review-section" aria-label="Le tue partite TaxChess">
      <h2 className="list-title">Le tue partite TaxChess</h2>
      {loading || (session && !profile) ? <div className="empty"><Spinner /></div> : !profile ? (
        <div className="panel empty"><p>Accedi con Discord per rivedere le partite giocate qui.</p>
          <button type="button" className="btn btn-primary" onClick={() => void signIn()}><IconLogin size={20} />Accedi con Discord</button></div>
      ) : <GameList userId={profile.user_id} />}
    </section>
  );
}

function PgnPanel({ onOpen }: { onOpen: (game: ImportedGame) => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      const { game, more } = importPgn(text);
      if (more) toast('Il file ha più partite: apro la prima.');
      onOpen(game);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'PGN non valido.');
    }
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2_000_000) { setError('File troppo grande: un PGN di una partita pesa pochi kB.'); return; }
    setText(await file.text());
    setError(null);
  };

  return (
    <form className="panel review-form" onSubmit={submit}>
      <label htmlFor="pgn-text" className="list-title">Incolla il PGN</label>
      <textarea id="pgn-text" className="field" rows={8} spellCheck={false} value={text} placeholder={'[White "…"]\n[Black "…"]\n\n1. e4 e5 2. Nf3 …'}
        aria-invalid={Boolean(error)} aria-describedby={error ? 'pgn-error' : undefined} onChange={(event) => { setText(event.target.value); setError(null); }} />
      {error && <p id="pgn-error" className="field-error" role="alert">{error}</p>}
      <div className="review-actions">
        <label className="btn"><IconUpload size={20} />Carica file<input type="file" accept=".pgn,.txt,application/x-chess-pgn,text/plain" className="visually-hidden" onChange={(event) => void readFile(event.target.files?.[0])} /></label>
        <button type="submit" className="btn btn-primary" disabled={!text.trim()}><IconReview size={20} />Game Review</button>
      </div>
    </form>
  );
}

interface SitePanelProps { site: Site; account: string | null; onLink: (name: string | null) => void; onOpen: (game: ImportedGame) => void }

function SitePanel({ site, account, onLink, onOpen }: SitePanelProps) {
  const name = SITES[site];
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [games, setGames] = useState<ListedGame[] | null>(null);
  /** Chess.com: archive URLs still to read, newest first. Lichess: the `until` cursor. null: nothing more. */
  const more = useRef<string[] | number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const loading = useRef(0);
  /** Chess.com link waiting for a player's name: the public API finds games only through a player's archive. */
  const [playerFor, setPlayerFor] = useState<ChesscomLink | null>(null);
  const [player, setPlayer] = useState('');
  /** The archive searched on its own: the player named in the link, else the linked account. */
  const [autoSearch, setAutoSearch] = useState<{ who: string; state: 'running' | 'missing' } | null>(null);
  const [searching, setSearching] = useState(false);
  const linkRun = useRef(0);

  const loadPage = useCallback(async (user: string, reset: boolean) => {
    const run = ++loading.current;
    setBusy(true);
    setError(null);
    try {
      let rows: ListedGame[] = [];
      if (site === 'lichess') {
        const page = await lichessGames(user, reset ? undefined : (more.current as number));
        rows = page.games;
        more.current = page.next;
      } else {
        let archives = reset ? await chesscomArchives(user) : (more.current as string[]);
        // Skips empty months, a few at a time, so a quiet month does not look like the end.
        for (let read = 0; archives.length && !rows.length && read < 3; read++) {
          rows = await chesscomMonth(archives[0]);
          archives = archives.slice(1);
        }
        more.current = archives.length ? archives : null;
      }
      if (run !== loading.current) return;
      setGames((old) => (reset || !old ? rows : [...old, ...rows.filter((row) => !old.some((game) => game.key === row.key))]));
      setHasMore(more.current !== null);
    } catch (caught) {
      if (run === loading.current) setError(caught instanceof Error ? caught.message : 'Non riesco a caricare le partite.');
    } finally {
      if (run === loading.current) setBusy(false);
    }
  }, [site]);

  useEffect(() => {
    if (account) void loadPage(account, true);
    else { loading.current++; setGames(null); setBusy(false); }
  }, [account, loadPage]);

  const fail = (caught: unknown) => setError(caught instanceof Error ? caught.message : 'Import non riuscito.');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = input.trim();
    setError(null);
    const lichess = site === 'lichess' ? parseLichessLink(value) : null;
    const chesscom = site === 'chesscom' ? parseChesscomLink(value) : null;
    if (lichess) {
      setSearching(true);
      try {
        const game = importListed(await lichessGame(lichess.id), account);
        onOpen(lichess.color ? { ...game, viewerColor: lichess.color } : game);
      } catch (caught) { fail(caught); } finally { setSearching(false); }
      return;
    }
    if (chesscom) {
      // A link from a player's game list names the player. Otherwise the name field shows at once while the linked account is tried.
      const who = chesscom.player ?? account;
      const run = ++linkRun.current;
      setPlayerFor(chesscom);
      if (!who) { setAutoSearch(null); return; }
      setAutoSearch({ who, state: 'running' });
      try {
        const row = await findChesscomGame(chesscom, who);
        if (run !== linkRun.current) return;
        if (row) onOpen(importListed(row, account)); else setAutoSearch({ who, state: 'missing' });
      } catch (caught) {
        if (run !== linkRun.current) return;
        setAutoSearch({ who, state: 'missing' });
        if (chesscom.player) fail(caught);
      }
      return;
    }
    if (isUsername(value)) { onLink(value); setInput(''); return; }
    setError(`Scrivi un nome utente ${name} o incolla il link di una partita.`);
  };

  const findByPlayer = async (event: FormEvent) => {
    event.preventDefault();
    const link = playerFor;
    const who = player.trim();
    if (!link || !isUsername(who)) { setError('Scrivi il nome utente Chess.com di uno dei due giocatori.'); return; }
    setError(null);
    setSearching(true);
    try {
      const row = await findChesscomGame(link, who);
      if (row) { linkRun.current++; onOpen(importListed(row, account)); }
      else setError(`Non trovo la partita nell'archivio di ${who}: controlla il nome.`);
    } catch (caught) { fail(caught); } finally { setSearching(false); }
  };

  const resetLink = () => { linkRun.current++; setPlayerFor(null); setAutoSearch(null); setError(null); };

  const me = account?.toLowerCase();
  return (
    <section className="panel review-form" aria-label={`Importa da ${name}`}>
      <form className="link-box" onSubmit={(event) => void submit(event)}>
        <label htmlFor={`${site}-input`} className="visually-hidden">Link della partita o nome utente {name}</label>
        <input id={`${site}-input`} className="field" value={input} autoComplete="off" spellCheck={false}
          placeholder={account ? `Link di una partita ${name}` : `Nome utente ${name} o link di una partita`}
          aria-invalid={Boolean(error)} aria-describedby={error ? `${site}-error` : undefined} onChange={(event) => { setInput(event.target.value); resetLink(); }} />
        <button type="submit" className="btn btn-primary" disabled={!input.trim() || searching}>{account ? 'Importa' : 'Collega'}</button>
      </form>
      {playerFor?.player && autoSearch?.state === 'running' && <p className="muted" role="status">Cerco la partita tra quelle di {autoSearch.who}…</p>}
      {playerFor && !(playerFor.player && autoSearch?.state === 'running') && (
        <form className="review-player" onSubmit={(event) => void findByPlayer(event)}>
          <label htmlFor="chesscom-player">
            {autoSearch?.state === 'running' && <span className="muted">Cerco tra le partite di {autoSearch.who}… </span>}
            {autoSearch?.state === 'missing' && <span className="muted">Non è tra le partite di {autoSearch.who}. </span>}
            Se è di un altro giocatore, scrivi il nome del bianco o del nero: Chess.com trova una partita solo dall'archivio di chi l'ha giocata.
          </label>
          <div className="link-box">
            <input id="chesscom-player" className="field" value={player} autoComplete="off" spellCheck={false} autoFocus placeholder="Nome utente del bianco o del nero"
              onChange={(event) => { setPlayer(event.target.value); setError(null); }} />
            <button type="submit" className="btn btn-primary" disabled={!player.trim() || searching}>{searching ? <Spinner /> : 'Cerca'}</button>
          </div>
        </form>
      )}
      {error && <p id={`${site}-error`} className="field-error" role="alert">{error}</p>}
      {account ? (
        <div className="review-account">
          <span>Account collegato: <strong>{account}</strong></span>
          <button type="button" className="btn btn-icon" aria-label="Ricarica le partite" disabled={busy} onClick={() => void loadPage(account, true)}><IconRefresh size={20} /></button>
          <button type="button" className="btn" onClick={() => onLink(null)}>Scollega</button>
        </div>
      ) : <p className="muted small">Collega il tuo nome utente per vedere qui le tue partite ogni volta che apri {name}. Resta solo in questo browser.</p>}

      {games && games.length === 0 && !busy && <p className="empty">Nessuna partita standard trovata.</p>}
      {games && games.length > 0 && (
        <div className="list">
          {games.map((game) => {
            const color = me === game.black.name.toLowerCase() ? 'black' : me === game.white.name.toLowerCase() ? 'white' : null;
            const opponent = color === 'white' ? game.black : color === 'black' ? game.white : null;
            return (
              <div className="row" key={game.key}>
                <ResultChip score={color ? scoreOf(game.result, color) : null} />
                <a className="row-main row-link" href={game.url} target="_blank" rel="noreferrer">
                  <div><strong>{opponent ? rated(opponent) : <>{rated(game.white)} – {rated(game.black)}</>}</strong>
                    <span className="muted row-info">{color && <span className={`color-dot ${color}`} aria-label={color === 'white' ? 'Bianco' : 'Nero'} />}{formatTimeControl(game.timeControl)} · {timeAgo(game.endedAt)}</span></div>
                </a>
                <button type="button" className="btn" onClick={() => onOpen(importListed(game, account))}><IconReview size={20} />Game Review</button>
              </div>
            );
          })}
        </div>
      )}
      {busy && <div className="empty"><Spinner /></div>}
      {account && hasMore && !busy && games && (
        <div className="pager"><button type="button" className="btn" onClick={() => void loadPage(account, false)}>{site === 'chesscom' ? 'Mesi precedenti' : 'Carica altre'}</button></div>
      )}
    </section>
  );
}
