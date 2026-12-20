import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_POSITION } from 'chess.js';
import { Link, useNavigate } from 'react-router';
import { categoryOf, CATEGORY_LABEL, formatControl, isValidControl, PRESETS, type TimeControl } from '@shared/time-controls';
import { displayRating, INITIAL_RATING } from '@shared/glicko';
import type { GameWithPlayers, SeekRow } from '@shared/types';
import { Board } from '@/chess/Board';
import { formatClock } from '@/chess/format';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { useOpenSeeks, watchSeek } from '@/lib/seeks';
import { useSettings } from '@/lib/settings';
import { CategoryIcon } from '@/ui/CategoryIcon';
import { Slider } from '@/ui/Slider';
import { RunnerScene, Scene, Stroller } from '@/ui/Sprite';
import { Avatar, Dialog, Spinner, useToast } from '@/ui/common';
import { IconCopy, IconLink, IconLogin } from '@/ui/icons';
import { fetchLiveGames } from './live-games';

type Tab = 'new' | 'seeks' | 'live';
type Mode = 'rated' | 'friendly';
type Waiting = { control: TimeControl; seekId: string; link?: string } | null;

export default function Home() {
  useDocumentTitle('TaxChess · Scacchi online');
  const { profile, session, signIn, loading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { settings } = useSettings();
  const seeks = useOpenSeeks();
  const liveGames = useLiveGames();
  const [tab, setTab] = useState<Tab>('new');
  const [control, setControl] = useState<TimeControl>({ base: 600, inc: 0 });
  const [mode, setMode] = useState<Mode>('rated');
  const [color, setColor] = useState<'random' | 'white' | 'black'>('random');
  const [waiting, setWaiting] = useState<Waiting>(null);
  const [starting, setStarting] = useState(false);
  const [myGames, setMyGames] = useState<GameWithPlayers[] | null>(null);
  const stopWatching = useRef<() => void>(() => undefined);
  const canPlay = Boolean(profile);

  const fail = useCallback((error: unknown) => {
    toast(error instanceof ApiError ? error.message : 'Qualcosa è andato storto.', 'error');
  }, [toast]);

  useEffect(() => () => stopWatching.current(), []);
  useEffect(() => {
    if (!profile) { setMyGames(null); return; }
    let cancelled = false;
    void fetchLiveGames(profile.user_id).then((rows) => { if (!cancelled) setMyGames(rows); }).catch(fail);
    return () => { cancelled = true; };
  }, [profile, fail]);

  const createSeek = async (isPrivate: boolean) => {
    if (!isValidControl(control)) { toast('Controllo del tempo non valido.', 'error'); return; }
    setStarting(true);
    try {
      const result = await api<{ gameId?: string; seekId?: string }>('seeks', {
        body: { base: control.base, inc: control.inc, rated: mode === 'rated', color, private: isPrivate },
      });
      if (result.gameId) { navigate(`/game/${result.gameId}`); return; }
      if (!result.seekId) return;
      const link = isPrivate ? `${window.location.origin}/c/${result.seekId}` : undefined;
      setWaiting({ control, seekId: result.seekId, link });
      stopWatching.current();
      stopWatching.current = watchSeek(result.seekId, (gameId) => { setWaiting(null); navigate(`/game/${gameId}`); });
    } catch (error) {
      fail(error);
    } finally {
      setStarting(false);
    }
  };

  const cancelWaiting = async () => {
    const current = waiting;
    stopWatching.current();
    setWaiting(null);
    if (current) await api(`seeks/${current.seekId}`, { method: 'DELETE' }).catch(() => undefined);
  };

  const acceptSeek = async (seek: SeekRow) => {
    if (!canPlay) { void signIn(); return; }
    try {
      const { gameId } = await api<{ gameId: string }>(`seeks/${seek.id}/accept`, { method: 'POST', body: {} });
      navigate(`/game/${gameId}`);
    } catch (error) { fail(error); }
  };

  const resumable = myGames?.[0] ?? null;
  const resumeColor = resumable?.black_id === profile?.user_id ? 'black' : 'white';
  const opponent = resumable ? (resumeColor === 'white' ? resumable.black : resumable.white) : null;
  const liveCount = liveGames?.length ?? 0;
  const category = categoryOf(control);
  const myRating = profile ? displayRating(profile.ratings[category] ?? INITIAL_RATING).value : null;

  return (
    <div className="table home">
      <section className={`board-col ${resumable ? 'has-game' : ''}`} aria-label="Scacchiera">
        <PreviewStrip name={opponent?.username ?? 'Avversario'} avatar={opponent?.avatar_url} ms={resumable ? (resumeColor === 'white' ? resumable.black_ms : resumable.white_ms) : control.base * 1000} />
        <div className="board-wrap">
          <Board
            fen={resumable?.fen ?? DEFAULT_POSITION} orientation={resumable ? resumeColor : color === 'black' ? 'black' : 'white'}
            check={false} dests={null} playerColor={null} turn="white" settings={settings} onMove={() => undefined}
          />
          {resumable && (
            <div className="resume">
              <div className="resume-card">
                <p>Hai una partita in corso</p>
                <Link className="btn btn-primary btn-lg" to={`/game/${resumable.id}`}>Riprendi</Link>
              </div>
            </div>
          )}
        </div>
        <PreviewStrip name={profile?.username ?? 'Tu'} avatar={profile?.avatar_url} rating={myRating} ms={resumable ? (resumeColor === 'white' ? resumable.white_ms : resumable.black_ms) : control.base * 1000} />
      </section>

      <section className="side" aria-labelledby="play-title">
        <div className="side-head play-head"><h1 id="play-title">Gioca a scacchi</h1><Stroller who="hero" tile={72} seconds={9} /></div>
        <div className="play-tabs">
          <div className="seg seg-fill" role="tablist" aria-label="Sezioni">
            <button type="button" role="tab" aria-selected={tab === 'new'} onClick={() => setTab('new')}>Nuova partita</button>
            <button type="button" role="tab" aria-selected={tab === 'seeks'} onClick={() => setTab('seeks')}>Sfide{seeks && seeks.length > 0 && <span className="count">{seeks.length}</span>}</button>
            <button type="button" role="tab" aria-selected={tab === 'live'} onClick={() => setTab('live')}>In corso{liveCount > 0 && <span className={`count ${resumable ? 'hot' : ''}`}>{liveCount}</span>}</button>
          </div>
        </div>

        {tab === 'new' && (
          <>
            <div className="side-body">
              <div className="times">
                {PRESETS.map((group) => (
                  <div key={group.category} className="time-group" role="group" aria-label={CATEGORY_LABEL[group.category]}>
                    <div className="time-title"><CategoryIcon category={group.category} size={20} />{CATEGORY_LABEL[group.category]}
                      {profile && <span className="tnum">{displayRating(profile.ratings[group.category] ?? INITIAL_RATING).value}</span>}
                    </div>
                    <div className="time-tiles">
                      {group.items.map((item) => (
                        <button key={formatControl(item)} type="button" className="tile" aria-pressed={item.base === control.base && item.inc === control.inc} onClick={() => setControl(item)}>{formatControl(item)}</button>
                      ))}
                    </div>
                  </div>
                ))}
                <div className="sliders">
                  <Slider label="Minuti" value={control.base / 60} min={1} max={180} format={String} onChange={(minutes) => setControl({ ...control, base: minutes * 60 })} />
                  <Slider label="Incremento" value={control.inc} min={0} max={60} format={(seconds) => `${seconds} s`} onChange={(inc) => setControl({ ...control, inc })} />
                </div>
              </div>
            </div>
            <div className="side-foot">
              <div className="choices">
                <div className="seg seg-fill" role="group" aria-label="Tipo di partita">
                  <button type="button" aria-pressed={mode === 'rated'} onClick={() => setMode('rated')}>Classificata</button>
                  <button type="button" aria-pressed={mode === 'friendly'} onClick={() => setMode('friendly')}>Amichevole</button>
                </div>
                <div className="seg seg-fill" role="group" aria-label="Colore">
                  <button type="button" aria-pressed={color === 'random'} onClick={() => setColor('random')}><i className="color-dot random" />Casuale</button>
                  <button type="button" aria-pressed={color === 'white'} onClick={() => setColor('white')}><i className="color-dot" />Bianco</button>
                  <button type="button" aria-pressed={color === 'black'} onClick={() => setColor('black')}><i className="color-dot black" />Nero</button>
                </div>
              </div>
              {!loading && !session ? (
                <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void signIn()}><IconLogin size={22} />Accedi con Discord</button>
              ) : (
                <div className="cta">
                  <button type="button" className="btn btn-primary btn-lg" disabled={!canPlay || starting} onClick={() => void createSeek(false)}>Gioca {formatControl(control)} {CATEGORY_LABEL[category]}</button>
                  <button type="button" className="btn btn-lg" disabled={!canPlay || starting} onClick={() => void createSeek(true)} aria-label="Sfida un amico con un link"><IconLink size={22} />Amico</button>
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'seeks' && (
          <div className="side-body">
            {seeks === null ? <div className="empty"><Spinner /></div> : seeks.length === 0 ? (
              <div className="empty"><Scene name="patrol" tile={60} /><p>Nessuno in attesa. Crea una partita e sarai il primo.</p><button type="button" className="btn" onClick={() => setTab('new')}>Nuova partita</button></div>
            ) : (
              <div className="list">
                {seeks.map((seek) => (
                  <button key={seek.id} type="button" className="row" disabled={seek.user_id === profile?.user_id} onClick={() => void acceptSeek(seek)}>
                    <Avatar url={seek.profile?.avatar_url} name={seek.profile?.username ?? '?'} size={40} />
                    <div className="row-main"><strong>{seek.profile?.username ?? 'Giocatore'}</strong><span className="muted row-info"><CategoryIcon category={seek.category} size={16} />{formatControl({ base: seek.base_seconds, inc: seek.inc_seconds })} · {seek.rated ? 'classificata' : 'amichevole'}</span></div>
                    <span className="pill tnum">{seek.rating ?? '?'}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'live' && (
          <div className="side-body">
            {liveGames === null ? <div className="empty"><Spinner /></div> : liveGames.length === 0 && !resumable ? (
              <div className="empty"><Scene name="asleep" tile={60} /><p>Nessuno sta giocando in questo momento.</p><button type="button" className="btn" onClick={() => setTab('new')}>Nuova partita</button></div>
            ) : (
              <>
                {resumable && <><h2 className="list-title">Le tue partite</h2><GameRows games={myGames ?? []} myId={profile?.user_id ?? null} /></>}
                {liveGames.length > 0 && <><h2 className="list-title">Da guardare</h2><GameRows games={liveGames} myId={null} /></>}
              </>
            )}
          </div>
        )}
      </section>

      {waiting && <WaitingDialog waiting={waiting} onCancel={() => void cancelWaiting()} />}
    </div>
  );
}

function PreviewStrip({ name, avatar, rating, ms }: { name: string; avatar?: string | null; rating?: number | null; ms: number }) {
  return (
    <div className="strip">
      <Avatar url={avatar} name={name} size={42} />
      <div className="strip-info"><div className="strip-name"><span>{name}</span>{rating != null && <span className="muted tnum">{rating}</span>}</div></div>
      <div className="clock">{formatClock(ms)}</div>
    </div>
  );
}

/** Games in progress. With `myId` the row names the opponent and whose turn it is. */
function GameRows({ games, myId }: { games: GameWithPlayers[]; myId: string | null }) {
  return (
    <div className="list">
      {games.map((game) => {
        const opponent = game.white_id === myId ? game.black : game.white;
        const myTurn = (game.ply % 2 === 0 ? game.white_id : game.black_id) === myId;
        return (
          <Link key={game.id} className="row" to={`/game/${game.id}`}>
            <Avatar url={opponent.avatar_url} name={opponent.username} size={40} />
            <div className="row-main">
              <strong>{myId ? opponent.username : `${game.white.username} vs ${game.black.username}`}</strong>
              <span className="muted row-info"><CategoryIcon category={game.category} size={16} />{formatControl({ base: game.base_seconds, inc: game.inc_seconds })} · {myId ? (myTurn ? 'tocca a te' : 'attendi') : `mossa ${Math.ceil(game.ply / 2)}`}</span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function WaitingDialog({ waiting, onCancel }: { waiting: NonNullable<Waiting>; onCancel: () => void }) {
  const toast = useToast();
  const copy = async () => {
    if (!waiting.link) return;
    try { await navigator.clipboard.writeText(waiting.link); toast('Link copiato'); } catch { toast('Copia non riuscita, selezionalo a mano.', 'error'); }
  };
  return (
    <Dialog title={waiting.link ? 'Manda il link al tuo amico' : 'Cerco un avversario…'} onClose={onCancel}>
      <RunnerScene />
      <div className="strip-name"><CategoryIcon category={categoryOf(waiting.control)} /> {formatControl(waiting.control)} · {CATEGORY_LABEL[categoryOf(waiting.control)]}</div>
      {waiting.link ? (
        <div className="link-box">
          <input readOnly value={waiting.link} aria-label="Link della sfida" onFocus={(event) => event.currentTarget.select()} />
          <button type="button" className="btn btn-primary" onClick={() => void copy()}><IconCopy size={18} />Copia</button>
        </div>
      ) : null}
      <p className="muted" role="status">{waiting.link ? 'La partita parte appena lo apre.' : 'Appena qualcuno accetta, la partita inizia.'}</p>
      <div className="dialog-actions"><button type="button" className="btn" onClick={onCancel}>Annulla</button></div>
    </Dialog>
  );
}

/** Games anyone can watch, refreshed every ten seconds. */
function useLiveGames() {
  const [games, setGames] = useState<GameWithPlayers[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () => fetchLiveGames(null).then((rows) => { if (!cancelled) setGames(rows); }).catch(() => { if (!cancelled) setGames((current) => current ?? []); });
    void load();
    const poll = window.setInterval(() => { if (!document.hidden) void load(); }, 10_000);
    return () => { cancelled = true; window.clearInterval(poll); };
  }, []);
  return games;
}
