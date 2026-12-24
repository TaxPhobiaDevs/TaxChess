import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Chess, DEFAULT_POSITION } from 'chess.js';
import { MAX_DEPTH, MIN_DEPTH, type EngineKind } from '@shared/analysis';
import { legalDests } from '@shared/game-rules';
import type { UserSettings } from '@shared/types';
import { Board } from '@/chess/Board';
import { Engine, ENGINES, engineStorageAvailable, installEngine, isInstalled, removeEngine } from '@/chess/engine';
import { BOARD_THEMES, PIECE_SETS } from '@/lib/appearance';
import { automaticEngineCount, MAX_ENGINES, readEngineCount, saveEngineCount } from '@/lib/engine-count';
import { useDocumentTitle } from '@/lib/hooks';
import { useSettings } from '@/lib/settings';
import { play, playMove, soundPacks, unlockAudio, type SoundPack } from '@/lib/sound';
import { Slider } from '@/ui/Slider';
import { Stroller } from '@/ui/Sprite';
import { Spinner, useToast } from '@/ui/common';
import { BrandIcon } from '@/ui/brands';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CATEGORY_LABEL, type Category } from '@shared/time-controls';
import type { Profile } from '@shared/types';
import { IconCheck, IconCopy, IconCloudDownload, IconEngine, IconPlay, IconTrash, IconTuning, IconVolume } from '@/ui/icons';

/** How deep the preview opponent searches: Stockfish at this depth plays far above master level, around 3000. */
const PREVIEW_DEPTH = 16;

/** Playable preview from the starting position: move a white piece and Stockfish replies, so animation, sounds and highlights can be tried. */
function PreviewBoard() {
  const { settings, update } = useSettings();
  const [position, setPosition] = useState<{ fen: string; lastMove: [string, string] | null }>({ fen: DEFAULT_POSITION, lastMove: null });
  const [sample, setSample] = useState<typeof position | null>(null);
  const chess = useMemo(() => new Chess(position.fen), [position.fen]);
  const dests = useMemo(() => legalDests(chess), [chess]);
  const engine = useRef<Promise<Engine | null> | null>(null);

  // Show a legal move and return to the same position without starting an engine search.
  const previewAnimation = (animation: UserSettings['animation']) => {
    update({ animation });
    if (chess.turn() === 'b' || chess.isGameOver()) return;
    const next = new Chess(position.fen);
    const moves = next.moves({ verbose: true });
    const move = next.move(moves.find((candidate) => candidate.san === 'e4' && sample?.lastMove?.[1] !== 'e4')
      ?? moves.find((candidate) => candidate.to !== sample?.lastMove?.[1]) ?? moves[0]);
    setSample({ fen: next.fen(), lastMove: [move.from, move.to] });
  };
  useEffect(() => {
    if (!sample) return;
    const timer = window.setTimeout(() => setSample(null), 650);
    return () => window.clearTimeout(timer);
  }, [sample]);

  const apply = useCallback((move: { from: string; to: string; promotion?: string }) => {
    const next = new Chess(position.fen);
    const played = next.move(move);
    void playMove(played.san, settings);
    setPosition({ fen: next.fen(), lastMove: [played.from, played.to] });
  }, [position.fen, settings]);
  // Read through a ref, so a change of sound settings mid-search does not start a second search on the same engine.
  const applyRef = useRef(apply);
  applyRef.current = apply;

  // One engine for the life of the page, started on the first reply. Null when this browser cannot run it.
  const wantedEngine = useRef(settings.engine);
  wantedEngine.current = settings.engine;
  const getEngine = useCallback(() => {
    engine.current ??= (async () => {
      if (!engineStorageAvailable()) return null;
      const kind: EngineKind = await isInstalled(wantedEngine.current) ? wantedEngine.current : 'lite';
      if (!(await isInstalled(kind))) await installEngine(kind, () => undefined);
      return Engine.create(kind);
    })().catch(() => null);
    return engine.current;
  }, []);
  useEffect(() => () => {
    void engine.current?.then((created) => created?.terminate());
    engine.current = null;
  }, []);

  const over = chess.isGameOver();
  const replying = !over && chess.turn() === 'b';
  useEffect(() => {
    if (over) {
      const timer = window.setTimeout(() => setPosition({ fen: DEFAULT_POSITION, lastMove: null }), 2500);
      return () => window.clearTimeout(timer);
    }
    if (!replying) return;
    let cancelled = false;
    void (async () => {
      const created = await getEngine();
      const best = created ? await created.search(position.fen, { depth: PREVIEW_DEPTH }).then((result) => result.best).catch(() => null) : null;
      if (cancelled) return;
      // Without an engine the reply is random, as before.
      const moves = chess.moves({ verbose: true });
      const move = best ? { from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] } : moves[Math.floor(Math.random() * moves.length)];
      applyRef.current(move);
    })();
    return () => { cancelled = true; };
  }, [over, replying, chess, getEngine, position.fen]);

  const shown = sample ? new Chess(sample.fen) : chess;
  return (
    <div className="look-board">
      <Board chess={shown} orientation="white" lastMove={sample?.lastMove ?? position.lastMove}
        dests={sample ? null : dests} playerColor={sample ? null : 'white'}
        settings={settings} onMove={(from, to, promotion) => apply({ from, to, promotion })} />
      <strong>Animazione dei pezzi</strong>
      <div className="seg" role="radiogroup" aria-label="Animazione dei pezzi">
        {(['off', 'fast', 'normal', 'slow'] as const).map((value) => (
          <button key={value} type="button" role="radio" aria-checked={settings.animation === value} onClick={() => previewAnimation(value)}>{{ off: 'No', fast: 'Veloce', normal: 'Normale', slow: 'Lenta' }[value]}</button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="switch-row">
      <div><strong>{label}</strong>{hint && <div className="muted small">{hint}</div>}</div>
      <button type="button" role="switch" aria-checked={value} aria-label={label} className="switch" onClick={() => onChange(!value)} />
    </div>
  );
}

export default function Settings() {
  useDocumentTitle('Impostazioni · TaxChess');
  const { settings, update } = useSettings();
  const set = <K extends keyof UserSettings>(key: K, value: UserSettings[K]) => update({ [key]: value } as Partial<UserSettings>);

  return (
    <div className="settings">
      <h1 className="page-title">Impostazioni</h1>
      <div className="look">
        <PreviewBoard />
        <section className="panel look-panel" aria-label="Aspetto della scacchiera">
          <div className="pick">
            <span className="pick-title" id="theme-label">Scacchiera</span>
            <div className="swatches" role="radiogroup" aria-labelledby="theme-label">
              {BOARD_THEMES.map((theme) => (
                <button key={theme.id} type="button" role="radio" className="swatch" aria-checked={settings.boardTheme === theme.id} onClick={() => set('boardTheme', theme.id)} style={{ '--light': theme.light, '--dark': theme.dark } as CSSProperties}>
                  <i />{theme.name}
                </button>
              ))}
            </div>
          </div>
          <div className="pick">
            <span className="pick-title" id="pieces-label">Pezzi</span>
            <div className="swatches" role="radiogroup" aria-labelledby="pieces-label">
              {PIECE_SETS.map((pieces) => (
                <button key={pieces.id} type="button" role="radio" className="swatch" aria-checked={settings.pieceSet === pieces.id} onClick={() => set('pieceSet', pieces.id)} title={pieces.license}>
                  <img src={`/pieces/${pieces.id}/wN.svg`} alt="" />{pieces.name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <Toggle label="Coordinate" hint="Lettere e numeri sul bordo della scacchiera" value={settings.coordinates} onChange={(value) => set('coordinates', value)} />
            <Toggle label="Evidenzia mosse" hint="Ultima mossa e caselle raggiungibili" value={settings.highlights} onChange={(value) => set('highlights', value)} />
          </div>
        </section>
      </div>

      <ChesscomPanel />

      <div className="settings-row">
        <section className="panel" aria-labelledby="play">
          <h2 id="play"><IconTuning size={24} />Partita</h2>
          <Toggle label="Premosse" hint="Prepara una mossa mentre muove l'avversario" value={settings.premoves} onChange={(value) => set('premoves', value)} />
          <Toggle label="Promuovi sempre a donna" value={settings.autoQueen} onChange={(value) => set('autoQueen', value)} />
          <Toggle label="Conferma prima di abbandonare" value={settings.confirmResign} onChange={(value) => set('confirmResign', value)} />
        </section>

        <section className="panel sound-panel" aria-labelledby="audio">
          <h2 id="audio"><IconVolume size={24} />Suoni</h2>
          <Toggle label="Suoni attivi" value={settings.sound} onChange={(value) => { set('sound', value); unlockAudio(); }} />
          <Slider label="Volume" value={settings.volume} min={0} max={1} step={0.05} format={(value) => `${Math.round(value * 100)}%`} disabled={!settings.sound}
            onChange={(value) => set('volume', value)} onRelease={() => { unlockAudio(); void play('move', settings); }} />
          <SoundPacks />
          <Stroller who="snail" tile={60} seconds={40} />
        </section>

        <EnginePanel />
      </div>
    </div>
  );
}

function SoundPacks() {
  const { settings, update } = useSettings();
  const toast = useToast();
  const [packs, setPacks] = useState<SoundPack[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    void soundPacks().then(setPacks).catch(() => setFailed(true));
  };
  useEffect(load, []);

  const preview = async (id: string) => {
    unlockAudio();
    const files = packs?.find((pack) => pack.id === id)?.files;
    const sample = files?.includes('move') ? 'move' : files?.[0] ?? 'move';
    const played = await play(sample, { ...settings, soundPack: id });
    if (!played) toast('Audio non disponibile', 'error');
  };
  const selected = packs?.some(({ id }) => id === settings.soundPack) ? settings.soundPack : 'default';
  return (
    <div className="sound-packs" role="group" aria-label="Pacchetti audio">
      <strong>Pacchetti audio</strong>
      {[{ id: 'default', name: 'Standard' }, ...(packs ?? [])].map(({ id, name }) => (
        <div className="sound-pack" key={id}>
          <button type="button" className="btn" aria-pressed={selected === id} onClick={() => update({ soundPack: id })}>
            {selected === id && <IconCheck size={18} />}{name}
          </button>
          <button type="button" className="btn btn-icon" aria-label={`Ascolta ${name}`} disabled={!settings.sound || !settings.volume} onClick={() => void preview(id)}>
            <IconPlay size={18} />
          </button>
        </div>
      ))}
      {failed ? <button type="button" className="btn" onClick={load}>Ricarica pacchetti</button>
        : !packs && <span role="status" className="muted small">Caricamento pacchetti...</span>}
    </div>
  );
}

function EnginePanel() {
  const { settings, update } = useSettings();
  const toast = useToast();
  const [installed, setInstalled] = useState<Record<EngineKind, boolean>>({ lite: false, full: false });
  const [progress, setProgress] = useState<Record<EngineKind, number | null>>({ lite: null, full: null });
  const [count, setCount] = useState(readEngineCount);
  const running = count || automaticEngineCount(settings.engine);
  const memory = running * ENGINES[settings.engine].memory;
  const aborts = useRef<Partial<Record<EngineKind, AbortController>>>({});
  const supported = engineStorageAvailable();

  const refresh = async () => setInstalled({ lite: await isInstalled('lite'), full: await isInstalled('full') });
  useEffect(() => { if (supported) void refresh(); }, [supported]);
  useEffect(() => () => { for (const controller of Object.values(aborts.current)) controller?.abort(); }, []);

  const install = async (kind: EngineKind) => {
    const controller = new AbortController();
    aborts.current[kind] = controller;
    setProgress((current) => ({ ...current, [kind]: 0 }));
    try {
      await installEngine(kind, (fraction) => setProgress((current) => ({ ...current, [kind]: fraction })), controller.signal);
      toast(`${ENGINES[kind].label} installato`);
    } catch (error) {
      if (!controller.signal.aborted) toast(error instanceof Error ? error.message : 'Download non riuscito', 'error');
    } finally {
      setProgress((current) => ({ ...current, [kind]: null }));
      delete aborts.current[kind];
      await refresh();
    }
  };

  const remove = async (kind: EngineKind) => {
    await removeEngine(kind);
    if (settings.engine === kind) update({ engine: 'lite' });
    await refresh();
  };

  if (!supported) return <section className="panel"><h2><IconEngine size={22} />Motore di analisi</h2><p className="muted">Questo browser non supporta WebAssembly e Cache Storage: l'analisi non è disponibile.</p></section>;

  return (
    <section className="panel" aria-labelledby="engine">
      <h2 id="engine"><IconEngine size={22} />Motore di analisi</h2>
      <p className="muted small">Stockfish gira sul tuo dispositivo. Si scarica una volta sola e resta nel browser. Il Lite si installa da solo alla prima analisi.</p>
      {(['lite', 'full'] as const).map((kind) => (
        <div className="switch-row stack" key={kind}>
          <div className="engine-info">
            <strong>{ENGINES[kind].label}</strong> <span className="pill">{ENGINES[kind].megabytes}</span>
            <div className="muted small">{kind === 'lite' ? 'Leggero e veloce, più che sufficiente per rivedere le partite.' : 'Rete neurale completa: più forte, ma più lento a partire.'}</div>
            {progress[kind] !== null && <div className="progress engine-progress" role="progressbar" aria-label="Download" aria-valuenow={Math.round((progress[kind] ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${(progress[kind] ?? 0) * 100}%` }} /></div>}
          </div>
          <div className="engine-actions">
            {installed[kind] ? (
              <>
                <button type="button" className="btn" aria-pressed={settings.engine === kind} onClick={() => update({ engine: kind })}>{settings.engine === kind ? <><IconCheck size={18} />In uso</> : 'Usa'}</button>
                <button type="button" className="btn btn-icon btn-danger" onClick={() => void remove(kind)} aria-label={`Rimuovi ${ENGINES[kind].label}`}><IconTrash size={18} /></button>
              </>
            ) : progress[kind] !== null ? (
              <button type="button" className="btn" onClick={() => aborts.current[kind]?.abort()}>Annulla</button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => void install(kind)}><IconCloudDownload size={18} />Scarica</button>
            )}
          </div>
        </div>
      ))}
      <Slider label="Profondità di analisi" value={settings.analysisDepth} min={MIN_DEPTH} max={MAX_DEPTH} format={String} onChange={(value) => update({ analysisDepth: value })} />
      <Slider label="Motori in parallelo" value={count} min={0} max={MAX_ENGINES} format={(value) => (value ? String(value) : `Automatico (${automaticEngineCount(settings.engine)})`)}
        onChange={(value) => { setCount(value); saveEngineCount(value); }} />
      <p className="muted small">Analizzano più mosse insieme. Memoria durante l'analisi: circa {memory < 1000 ? `${memory} MB` : `${(memory / 1000).toFixed(1).replace('.', ',')} GB`}. Vale solo per questo dispositivo.</p>
      <div className="switch-row stack"><strong>Giudizio delle mosse</strong>
        <div className="seg" role="radiogroup" aria-label="Giudizio delle mosse">
          {(['chesscom', 'classic'] as const).map((value) => (
            <button key={value} type="button" role="radio" aria-checked={settings.reviewModel === value} onClick={() => update({ reviewModel: value })}>{{ chesscom: 'Come Chess.com', classic: 'Classico' }[value]}</button>
          ))}
        </div>
      </div>
    </section>
  );
}

const SHOWN: Category[] = ['bullet', 'blitz', 'rapid'];

/** Links the Chess.com account: its Elo replaces the site's own, so the code proves the account is yours. */
function ChesscomPanel() {
  const { session, profile, signIn, refreshProfile } = useAuth();
  const toast = useToast();
  const [code, setCode] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linked = profile?.chesscom_username ?? null;

  useEffect(() => {
    if (!session || linked || code) return;
    api<{ code: string }>('chesscom').then((result) => setCode(result.code)).catch((failure: Error) => setError(failure.message));
  }, [session, linked, code]);

  const send = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    setError(null);
    try {
      await api<{ profile: Profile }>('chesscom', { method, body: method === 'POST' ? { username: name.trim() } : undefined });
      await refreshProfile();
      toast(method === 'POST' ? 'Account Chess.com collegato. Ora puoi togliere il codice dalla Località.' : 'Account Chess.com scollegato.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Non riuscito, riprova.');
    } finally {
      setBusy(false);
    }
  };

  const copy = () => { if (code) void navigator.clipboard.writeText(code).then(() => toast('Codice copiato.')).catch(() => undefined); };

  return (
    <section className="panel chesscom-panel" aria-labelledby="chesscom">
      <h2 id="chesscom"><BrandIcon site="chesscom" size={24} />Account Chess.com</h2>
      {!session ? (
        <p className="muted">Accedi per collegare il tuo account: l'Elo di Chess.com è quello che il sito usa per le partite e i puzzle. <button type="button" className="btn" onClick={() => void signIn()}>Accedi</button></p>
      ) : linked ? (
        <div className="chesscom-linked">
          <p>Collegato come <strong>{linked}</strong></p>
          <dl className="chesscom-ratings">
            {SHOWN.map((category) => (
              <div key={category}><dt className="muted">{CATEGORY_LABEL[category]}</dt><dd className="tnum">{profile?.ratings[category] ? Math.round(profile.ratings[category].rating) : '–'}</dd></div>
            ))}
          </dl>
          <button type="button" className="btn" disabled={busy} onClick={() => void send('DELETE')}>Scollega</button>
        </div>
      ) : (
        <>
          <ol className="chesscom-steps">
            <li>Su chess.com apri Impostazioni → Profilo e incolla questo codice nel campo Località, poi salva.
              <span className="chesscom-code">{code ? <><code>{code}</code><button type="button" className="btn btn-icon" aria-label="Copia il codice" onClick={copy}><IconCopy size={20} /></button></> : !error && <Spinner />}</span>
            </li>
            <li>Scrivi qui il tuo nome utente e premi Verifica. Dopo puoi togliere il codice.</li>
          </ol>
          <form className="link-box" onSubmit={(event) => { event.preventDefault(); void send('POST'); }}>
            <label htmlFor="chesscom-name" className="visually-hidden">Nome utente Chess.com</label>
            <input id="chesscom-name" className="field" value={name} autoComplete="off" spellCheck={false} placeholder="Nome utente Chess.com"
              aria-invalid={Boolean(error)} aria-describedby={error ? 'chesscom-error' : undefined} onChange={(event) => { setName(event.target.value); setError(null); }} />
            <button type="submit" className="btn btn-primary" disabled={!name.trim() || !code || busy}>{busy ? 'Verifico…' : 'Verifica'}</button>
          </form>
        </>
      )}
      {error && <p id="chesscom-error" className="field-error" role="alert">{error}</p>}
    </section>
  );
}
