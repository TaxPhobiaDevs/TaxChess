import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Link, useParams } from 'react-router';
import type { Color } from '@shared/clock';
import { CATEGORY_LABEL, formatControl } from '@shared/time-controls';
import type { GameWithPlayers } from '@shared/types';
import { Board } from '@/chess/Board';
import { Engine, ENGINES, installEngine, isInstalled, engineStorageAvailable, type EngineKind, type SearchResult } from '@/chess/engine';
import { MoveList } from '@/chess/MoveList';
import { buildPositions } from '@/chess/positions';
import { CLASS_LABEL, formatScore, reviewGame, winPercent, type MoveClass } from '@/chess/review';
import { fetchGame } from '@/chess/useGame';
import { useDocumentTitle } from '@/lib/hooks';
import { useSettings } from '@/lib/settings';
import { Spinner } from '@/ui/common';
import { IconFirst, IconLast, IconNext, IconPrev, IconFlip, IconEngine } from '@/ui/icons';

type Phase = 'loading' | 'missing' | 'unsupported' | 'installing' | 'analysing' | 'done' | 'error';

const CLASS_ORDER: MoveClass[] = ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'];

function terminalResult(fen: string): SearchResult | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) {
    const loserIsWhite = chess.turn() === 'w';
    return { best: null, lines: [{ multipv: 1, depth: 0, score: { cp: loserIsWhite ? -10_000 : 10_000 }, pv: [] }] };
  }
  if (chess.isDraw() || chess.isStalemate()) return { best: null, lines: [{ multipv: 1, depth: 0, score: { cp: 0 }, pv: [] }] };
  return null;
}

export default function Analysis() {
  const { id = '' } = useParams();
  const { settings } = useSettings();
  useDocumentTitle('Analisi · TaxChess');
  const [game, setGame] = useState<GameWithPlayers | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [download, setDownload] = useState(0);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [engineKind, setEngineKind] = useState<EngineKind>('lite');
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [message, setMessage] = useState('');
  const cancelled = useRef(false);

  const positions = useMemo(() => (game ? buildPositions(game.uci) : []), [game]);

  useEffect(() => {
    cancelled.current = false;
    let engine: Engine | null = null;
    (async () => {
      try {
        const row = await fetchGame(id);
        if (cancelled.current) return;
        if (!row) { setPhase('missing'); return; }
        setGame(row);
        if (!engineStorageAvailable()) { setPhase('unsupported'); return; }
        let kind: EngineKind = settings.engine;
        if (!(await isInstalled(kind))) kind = 'lite';
        if (!(await isInstalled(kind))) {
          setPhase('installing');
          await installEngine(kind, setDownload);
        }
        if (cancelled.current) return;
        setEngineKind(kind);
        engine = await Engine.create(kind);
        setPhase('analysing');
        const list = buildPositions(row.uci);
        const collected: SearchResult[] = [];
        for (const position of list) {
          if (cancelled.current) return;
          collected.push(terminalResult(position.fen) ?? await engine.search(position.fen, { depth: settings.analysisDepth, multipv: 1 }));
          setResults([...collected]);
        }
        setPhase('done');
      } catch (error) {
        if (cancelled.current) return;
        setMessage(error instanceof Error ? error.message : 'Errore sconosciuto');
        setPhase('error');
      }
    })();
    return () => { cancelled.current = true; engine?.terminate(); };
    // The engine choice and depth are read once at start: changing them mid-run would invalidate the evaluations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!positions.length) return;
      if (event.key === 'ArrowLeft') setIndex((value) => Math.max(0, value - 1));
      else if (event.key === 'ArrowRight') setIndex((value) => Math.min(positions.length - 1, value + 1));
      else if (event.key === 'Home' || event.key === 'ArrowUp') setIndex(0);
      else if (event.key === 'End' || event.key === 'ArrowDown') setIndex(positions.length - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [positions.length]);

  const review = useMemo(() => (phase === 'done' && game ? reviewGame(game.uci, results) : null), [phase, game, results]);

  if (phase === 'loading') return <div className="page empty"><Spinner /></div>;
  if (phase === 'missing' || !game) return <div className="page empty"><h1 className="page-title">Partita non trovata</h1><Link className="btn" to="/">Torna alla lobby</Link></div>;
  if (game.status === 'active') return <div className="page empty"><h1 className="page-title">Partita in corso</h1><p>L'analisi è disponibile a partita finita.</p><Link className="btn btn-primary" to={`/game/${game.id}`}>Vai alla partita</Link></div>;
  if (phase === 'unsupported') return <div className="page empty"><h1 className="page-title">Browser non supportato</h1><p>Per analizzare servono WebAssembly e Cache Storage.</p></div>;

  const here = results[index];
  const bestLine = here?.lines[0];
  const winWhite = bestLine ? winPercent(bestLine.score) : 50;
  const orientation: Color = flipped ? 'black' : 'white';
  const position = positions[index];
  const chessHere = new Chess(position.fen);
  const arrow = here?.best
    ? [{ orig: here.best!.slice(0, 2), dest: here.best!.slice(2, 4), brush: 'green' }] : [];

  const sanLine = (() => {
    if (!bestLine) return '';
    const chess = new Chess(position.fen);
    const out: string[] = [];
    for (const uci of bestLine.pv.slice(0, 8)) {
      try {
        const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        out.push(move.san);
      } catch { break; }
    }
    return out.join(' ');
  })();

  const analysed = results.length;
  const total = positions.length;

  return (
    <div className="page">
      <div className="analysis">
        <div className="evalbar" aria-label={bestLine ? `Valutazione ${formatScore(bestLine.score)}` : 'Valutazione in corso'} role="img">
          <div className="evalbar-fill" style={{ height: `${orientation === 'white' ? 100 - winWhite : winWhite}%`, [orientation === 'white' ? 'top' : 'bottom']: 0 }} />
          {bestLine && <span className="evalbar-label" style={{ [orientation === 'white' ? 'bottom' : 'top']: 0, color: '#17151d' }}>{formatScore(bestLine.score)}</span>}
        </div>

        <section className="board-col" aria-label="Scacchiera">
          <div className="strip" style={{ minHeight: 40 }}><div className="strip-info"><div className="strip-name">{orientation === 'white' ? game.black.username : game.white.username}</div></div></div>
          <Board
            fen={position.fen} orientation={orientation} lastMove={position.move ? [position.move.from, position.move.to] : null}
            check={chessHere.inCheck()} dests={null} playerColor={null} turn={chessHere.turn() === 'w' ? 'white' : 'black'}
            settings={settings} onMove={() => undefined} shapes={arrow}
          />
          <div className="strip" style={{ minHeight: 40 }}><div className="strip-info"><div className="strip-name">{orientation === 'white' ? game.white.username : game.black.username}</div></div></div>
        </section>

        <aside className="side-col">
          <div className="card game-meta">
            <div className="strip-name"><IconEngine size={20} color="var(--violet-light)" />{ENGINES[engineKind].label}</div>
            <span className="muted">{formatControl({ base: game.base_seconds, inc: game.inc_seconds })} · {CATEGORY_LABEL[game.category]} · profondità {settings.analysisDepth}</span>
            {phase === 'installing' && (
              <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                <span>Scarico il motore (una volta sola)…</span>
                <div className="progress" role="progressbar" aria-valuenow={Math.round(download * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${download * 100}%` }} /></div>
              </div>
            )}
            {phase === 'analysing' && (
              <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
                <span>Analizzo la partita… {analysed}/{total}</span>
                <div className="progress" role="progressbar" aria-valuenow={analysed} aria-valuemin={0} aria-valuemax={total}><i style={{ width: `${(analysed / total) * 100}%` }} /></div>
              </div>
            )}
            {phase === 'error' && <p style={{ color: 'var(--red)', marginTop: 8 }}>{message || 'Analisi non riuscita.'} <button type="button" className="btn" onClick={() => window.location.reload()}>Riprova</button></p>}
          </div>

          {review && (
            <div className="card">
              {(['white', 'black'] as const).map((color) => (
                <div className="review-row" key={color}>
                  <span><strong>{color === 'white' ? game.white.username : game.black.username}</strong><br /><span className="muted">{color === 'white' ? 'Bianco' : 'Nero'}</span></span>
                  <span className="acc tnum" title="Precisione">{review.accuracy[color].toFixed(1)}</span>
                </div>
              ))}
              <div style={{ padding: '10px 14px', display: 'grid', gap: 6 }}>
                {CLASS_ORDER.map((value) => (
                  <div key={value} style={{ display: 'grid', gridTemplateColumns: '1fr 40px 40px', alignItems: 'center', gap: 8, fontSize: 14 }}>
                    <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><i className={`cls cls-${value}`} />{CLASS_LABEL[value]}</span>
                    <span className="tnum" style={{ textAlign: 'right' }}>{review.counts.white[value]}</span>
                    <span className="tnum" style={{ textAlign: 'right' }}>{review.counts.black[value]}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card">
            <EvalGraph results={results} total={total} index={index} onSelect={setIndex} />
            {bestLine && (
              <div className="eng-line"><b className="tnum">{formatScore(bestLine.score)}</b><span title={sanLine}>{sanLine || 'Posizione finale'}</span></div>
            )}
          </div>

          <MoveList san={game.san} current={index} onSelect={setIndex} classes={review?.classes ?? undefined} />
          <div className="card">
            <div className="controls">
              <button type="button" className="btn btn-icon" style={{ width: 'auto' }} onClick={() => setIndex(0)} disabled={index === 0} aria-label="Inizio"><IconFirst size={20} /></button>
              <button type="button" className="btn btn-icon" style={{ width: 'auto' }} onClick={() => setIndex(Math.max(0, index - 1))} disabled={index === 0} aria-label="Indietro"><IconPrev size={20} /></button>
              <button type="button" className="btn btn-icon" style={{ width: 'auto' }} onClick={() => setIndex(Math.min(total - 1, index + 1))} disabled={index >= total - 1} aria-label="Avanti"><IconNext size={20} /></button>
              <button type="button" className="btn btn-icon" style={{ width: 'auto' }} onClick={() => setIndex(total - 1)} disabled={index >= total - 1} aria-label="Fine"><IconLast size={20} /></button>
            </div>
            <div className="game-actions">
              <button type="button" className="btn" onClick={() => setFlipped((value) => !value)}><IconFlip size={18} />Ruota</button>
              <Link className="btn" to={`/game/${game.id}`}>Torna alla partita</Link>
            </div>
          </div>
          {engineKind === 'lite' && <p className="muted" style={{ fontSize: 14 }}>Stai usando il motore leggero. Per un'analisi più forte scarica Stockfish Full dalle <Link to="/settings" style={{ color: 'var(--violet-light)' }}>impostazioni</Link>.</p>}
        </aside>
      </div>
    </div>
  );
}

function EvalGraph({ results, total, index, onSelect }: { results: SearchResult[]; total: number; index: number; onSelect: (index: number) => void }) {
  const width = 100;
  const height = 40;
  const step = total > 1 ? width / (total - 1) : width;
  const points = results.map((result, i) => {
    const win = result.lines[0] ? winPercent(result.lines[0].score) : 50;
    return `${(i * step).toFixed(2)},${(height - (win / 100) * height).toFixed(2)}`;
  });
  const area = points.length > 1 ? `M0,${height} L${points.join(' L')} L${((points.length - 1) * step).toFixed(2)},${height} Z` : '';
  const pick = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onSelect(Math.round(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * (total - 1)));
  };
  return (
    <svg className="graph" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" onPointerDown={pick} role="img" aria-label="Grafico della valutazione">
      <rect width={width} height={height} fill="#17151d" />
      <path d={area} fill="#f3eee4" />
      <line x1="0" x2={width} y1={height / 2} y2={height / 2} stroke="#8f45ff" strokeWidth="0.3" opacity="0.7" />
      <line x1={index * step} x2={index * step} y1="0" y2={height} stroke="#ffd43b" strokeWidth="0.7" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
