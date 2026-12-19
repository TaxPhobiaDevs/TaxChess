import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { categoryOf, CATEGORY_LABEL, formatControl, isValidControl, PRESETS, type Category, type TimeControl } from '@shared/time-controls';
import { displayRating, INITIAL_RATING } from '@shared/glicko';
import type { GameWithPlayers, SeekRow } from '@shared/types';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useDocumentTitle } from '@/lib/hooks';
import { useOpenSeeks, watchSeek } from '@/lib/seeks';
import { CategoryIcon } from '@/ui/CategoryIcon';
import { Sprite, type SpriteName } from '@/ui/Sprite';
import { Avatar, Dialog, Spinner, useToast } from '@/ui/common';
import { IconAdd, IconCheck, IconCopy, IconEye, IconLink, IconLogin, IconUsers } from '@/ui/icons';
import { fetchLiveGames } from './live-games';

const CATEGORY_SPRITE: Record<Category, SpriteName> = { bullet: 'high_voltage', blitz: 'fire', rapid: 'rocket', classical: 'hourglass_not_done' };

type Mode = 'rated' | 'friendly';
type Waiting = { control: TimeControl; seekId: string; link?: string } | null;

export default function Home() {
  useDocumentTitle('TaxChess · Scacchi online');
  const { profile, session, signIn, loading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const seeks = useOpenSeeks();
  const [mode, setMode] = useState<Mode>('rated');
  const [color, setColor] = useState<'random' | 'white' | 'black'>('random');
  const [waiting, setWaiting] = useState<Waiting>(null);
  const [starting, setStarting] = useState(false);
  const [custom, setCustom] = useState({ base: 10, inc: 0 });
  const [myGames, setMyGames] = useState<GameWithPlayers[] | null>(null);
  const stopWatching = useRef<() => void>(() => undefined);
  const canPlay = Boolean(profile);

  useEffect(() => () => stopWatching.current(), []);
  useEffect(() => {
    if (!profile) { setMyGames(null); return; }
    let cancelled = false;
    void fetchLiveGames(profile.user_id).then((rows) => { if (!cancelled) setMyGames(rows); });
    return () => { cancelled = true; };
  }, [profile]);

  const fail = useCallback((error: unknown) => {
    toast(error instanceof ApiError ? error.message : 'Qualcosa è andato storto.', 'error');
  }, [toast]);

  const createSeek = async (control: TimeControl, isPrivate: boolean) => {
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

  const customControl: TimeControl = { base: Math.round(custom.base * 60), inc: custom.inc };
  const customCategory = isValidControl(customControl) ? categoryOf(customControl) : null;

  return (
    <div className="page">
      {!loading && !session && (
      <section className="hero card">
        <div>
        <h1>Una scacchiera, nessun pensiero.</h1>
        <p>Partite veloci, orologio preciso, analisi Stockfish gratis sul tuo dispositivo. Accedi con Discord e gioca.</p>
        <button type="button" className="btn btn-primary btn-lg" style={{ marginTop: 20 }} onClick={() => void signIn()}><IconLogin size={20} />Accedi con Discord</button>
        </div>
        <div className="hero-sprites" aria-hidden="true">
          <Sprite name="chess_pawn" size={200} className="s1" />
          <Sprite name="crown" size={120} className="s2" />
          <Sprite name="trophy" size={110} className="s3" />
          <Sprite name="fire" size={90} className="s4" />
        </div>
      </section>
      )}

      <div className="lobby">
        <section className="card panel" aria-labelledby="play-title">
          <h2 id="play-title"><IconCheck size={22} color="var(--violet-light)" />Nuova partita</h2>
          <div className="options">
            <div className="seg" role="group" aria-label="Tipo di partita">
              <button type="button" aria-pressed={mode === 'rated'} onClick={() => setMode('rated')}>Classificata</button>
              <button type="button" aria-pressed={mode === 'friendly'} onClick={() => setMode('friendly')}>Amichevole</button>
            </div>
            <div className="seg" role="group" aria-label="Colore">
              <button type="button" aria-pressed={color === 'random'} onClick={() => setColor('random')}>Casuale</button>
              <button type="button" aria-pressed={color === 'white'} onClick={() => setColor('white')}>Bianco</button>
              <button type="button" aria-pressed={color === 'black'} onClick={() => setColor('black')}>Nero</button>
            </div>
          </div>
          {PRESETS.map((group) => (
            <div key={group.category}>
              <div className="cat-title"><Sprite name={CATEGORY_SPRITE[group.category]} size={28} />{CATEGORY_LABEL[group.category]}
                {profile && <span className="tnum" style={{ marginLeft: 'auto', textTransform: 'none', letterSpacing: 0 }}>{displayRating(profile.ratings[group.category] ?? INITIAL_RATING).value}</span>}
              </div>
              <div className="tiles">
                {group.items.map((control) => (
                  <button key={`${control.base}+${control.inc}`} type="button" className="tile" disabled={!canPlay || starting} onClick={() => void createSeek(control, false)}>
                    <strong>{formatControl(control)}</strong><span>{CATEGORY_LABEL[group.category]}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="custom">
            <label className="field"><span>Minuti: {custom.base}</span>
              <input type="range" min={1} max={180} value={custom.base} onChange={(event) => setCustom({ ...custom, base: Number(event.target.value) })} />
            </label>
            <label className="field"><span>Incremento: {custom.inc}s</span>
              <input type="range" min={0} max={60} value={custom.inc} onChange={(event) => setCustom({ ...custom, inc: Number(event.target.value) })} />
            </label>
            <button type="button" className="btn" disabled={!canPlay || starting} onClick={() => void createSeek(customControl, false)}>
              <IconAdd size={18} />Cerca {formatControl(customControl)}{customCategory ? ` · ${CATEGORY_LABEL[customCategory]}` : ''}
            </button>
            <button type="button" className="btn" disabled={!canPlay || starting} onClick={() => void createSeek(customControl, true)}>
              <IconLink size={18} />Sfida un amico con link
            </button>
          </div>
          {!canPlay && !loading && <p className="muted" style={{ marginTop: 14 }}>Accedi con Discord per giocare. Guardare le partite è sempre libero.</p>}
        </section>

        <div style={{ display: 'grid', gap: 24 }}>
          {myGames && myGames.length > 0 && (
            <section className="card panel" aria-labelledby="live-title">
              <h2 id="live-title"><span className="badge-live" />Le tue partite</h2>
              <div className="list">
                {myGames.map((game) => {
                  const opponent = game.white_id === profile?.user_id ? game.black : game.white;
                  const myTurn = (game.ply % 2 === 0 ? game.white_id : game.black_id) === profile?.user_id;
                  return (
                    <Link key={game.id} className="row" to={`/game/${game.id}`}>
                      <Avatar url={opponent.avatar_url} name={opponent.username} size={36} />
                      <div className="row-main"><strong>{opponent.username}</strong><span className="muted">{formatControl({ base: game.base_seconds, inc: game.inc_seconds })} · {myTurn ? 'tocca a te' : 'attendi'}</span></div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}
          <section className="card panel" aria-labelledby="lobby-title">
            <h2 id="lobby-title"><IconUsers size={22} color="var(--violet-light)" />Sfide aperte</h2>
            {seeks === null ? <div className="empty"><Spinner /></div> : seeks.length === 0 ? (
              <div className="empty"><Sprite name="eyes" size={72} /><p>Nessuno in attesa. Scegli un ritmo e sarai il primo.</p></div>
            ) : (
              <div className="list">
                {seeks.map((seek) => {
                  const mine = seek.user_id === profile?.user_id;
                  return (
                    <button key={seek.id} type="button" className="row" disabled={mine} onClick={() => void acceptSeek(seek)}>
                      <Avatar url={seek.profile?.avatar_url} name={seek.profile?.username ?? '?'} size={36} />
                      <div className="row-main"><strong>{seek.profile?.username ?? 'Giocatore'}</strong><span className="muted">{formatControl({ base: seek.base_seconds, inc: seek.inc_seconds })} · {seek.rated ? 'classificata' : 'amichevole'}</span></div>
                      <span className="pill tnum">{seek.rating ?? '?'}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
          <LiveWatch />
        </div>
      </div>

      {waiting && <WaitingDialog waiting={waiting} onCancel={() => void cancelWaiting()} />}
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
      <div className="strip-name"><CategoryIcon category={categoryOf(waiting.control)} /> {formatControl(waiting.control)} · {CATEGORY_LABEL[categoryOf(waiting.control) as Category]}</div>
      {waiting.link ? (
        <div className="link-box">
          <input readOnly value={waiting.link} aria-label="Link della sfida" onFocus={(event) => event.currentTarget.select()} />
          <button type="button" className="btn btn-violet" onClick={() => void copy()}><IconCopy size={18} />Copia</button>
        </div>
      ) : null}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }} className="muted"><Spinner label="In attesa" />{waiting.link ? 'La partita parte appena lo apre.' : 'Appena qualcuno accetta, la partita inizia.'}</div>
      <div className="dialog-actions"><button type="button" className="btn" onClick={onCancel}>Annulla</button></div>
    </Dialog>
  );
}

function LiveWatch() {
  const [games, setGames] = useState<GameWithPlayers[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = () => fetchLiveGames(null).then((rows) => { if (!cancelled) setGames(rows); }).catch(() => undefined);
    void load();
    const poll = window.setInterval(load, 10_000);
    return () => { cancelled = true; window.clearInterval(poll); };
  }, []);
  if (!games || games.length === 0) return null;
  return (
    <section className="card panel" aria-labelledby="watch-title">
      <h2 id="watch-title"><IconEye size={22} color="var(--violet-light)" />Partite in corso</h2>
      <div className="list">
        {games.slice(0, 6).map((game) => (
          <Link key={game.id} className="row" to={`/game/${game.id}`}>
            <div className="row-main"><strong>{game.white.username} vs {game.black.username}</strong><span className="muted">{formatControl({ base: game.base_seconds, inc: game.inc_seconds })} · mossa {Math.ceil(game.ply / 2)}</span></div>
          </Link>
        ))}
      </div>
    </section>
  );
}
