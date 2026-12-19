import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { analysisStrength, ENGINE_VERSION, type EngineKind, type SearchResult, type StoredAnalysis } from '@shared/analysis';
import type { GameWithPlayers } from '@shared/types';
import { useAuth } from '@/lib/auth';
import { useSettings } from '@/lib/settings';
import { useToast } from '@/ui/common';
import { fetchSharedAnalysis, loadOwnAnalysis, saveOwnAnalysis, shareAnalysis, type SharedAnalysis } from './analyses';
import { Engine, engineStorageAvailable, installEngine, isInstalled } from './engine';
import { buildPositions } from './positions';
import { fetchGame } from './useGame';

export type Source = 'shared' | 'own';

export type Run =
  | { step: 'installing'; progress: number }
  | { step: 'analysing'; results: SearchResult[] };

function terminalResult(fen: string): SearchResult | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) {
    const loserIsWhite = chess.turn() === 'w';
    return { best: null, lines: [{ multipv: 1, depth: 0, score: { cp: loserIsWhite ? -10_000 : 10_000 }, pv: [] }] };
  }
  if (chess.isDraw()) return { best: null, lines: [{ multipv: 1, depth: 0, score: { cp: 0 }, pv: [] }] };
  return null;
}

/**
 * A game with its analyses: the shared one, which is the most precise anyone made, and the viewer's own.
 * The engine starts by itself only when nobody has analysed the game yet.
 */
export function useAnalysis(id: string) {
  const { session, profile, loading: authLoading } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const [game, setGame] = useState<GameWithPlayers | null>(null);
  const [state, setState] = useState<'loading' | 'missing' | 'ready' | 'error'>('loading');
  const [shared, setShared] = useState<SharedAnalysis | null>(null);
  const [own, setOwn] = useState<StoredAnalysis | null>(null);
  const [source, setSource] = useState<Source>('shared');
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stopRun = useRef<(() => void) | null>(null);
  const supported = engineStorageAvailable();

  const { engine: wantedEngine, analysisDepth: depth } = settings;
  const analyse = useCallback(async (target: GameWithPlayers) => {
    stopRun.current?.();
    let stopped = false;
    let engine: Engine | null = null;
    stopRun.current = () => { stopped = true; engine?.terminate(); setRun(null); };
    setError(null);
    try {
      let kind: EngineKind = wantedEngine;
      if (!(await isInstalled(kind))) kind = 'lite';
      if (!(await isInstalled(kind))) {
        setRun({ step: 'installing', progress: 0 });
        await installEngine(kind, (progress) => { if (!stopped) setRun({ step: 'installing', progress }); });
      }
      if (stopped) return;
      setRun({ step: 'analysing', results: [] });
      engine = await Engine.create(kind);
      if (stopped) { engine.terminate(); return; }
      const results: SearchResult[] = [];
      for (const { fen } of buildPositions(target.uci)) {
        // Two lines: the gap between them tells an only move from an easy one.
        results.push(terminalResult(fen) ?? await engine.search(fen, { depth, multipv: 2 }));
        if (stopped) return;
        setRun({ step: 'analysing', results: [...results] });
      }
      const analysis: StoredAnalysis = { engine: kind, version: ENGINE_VERSION, depth, results };
      setOwn(analysis);
      setSource('own');
      await saveOwnAnalysis(target.id, analysis);
    } catch (caught) {
      if (!stopped) setError(caught instanceof Error ? caught.message : 'Analisi non riuscita.');
    } finally {
      engine?.terminate();
      if (!stopped) setRun(null);
    }
  }, [wantedEngine, depth]);
  const analyseRef = useRef(analyse);
  analyseRef.current = analyse;

  useEffect(() => {
    let cancelled = false;
    setState('loading'); setShared(null); setOwn(null); setSource('shared'); setError(null);
    (async () => {
      const row = await fetchGame(id);
      if (cancelled) return;
      if (!row) { setState('missing'); return; }
      const [everyone, mine] = await Promise.all([
        fetchSharedAnalysis(id).catch((caught: unknown) => {
          console.error(caught);
          if (!cancelled) toast('Non riesco a leggere l\'analisi condivisa.', 'error');
          return null;
        }),
        supported ? loadOwnAnalysis(id) : null,
      ]);
      if (cancelled) return;
      setGame(row); setShared(everyone); setOwn(mine); setSource(everyone ? 'shared' : 'own'); setState('ready');
      if (!everyone && !mine && supported && row.status !== 'active') void analyseRef.current(row);
    })().catch(() => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; stopRun.current?.(); stopRun.current = null; };
  }, [id, supported, toast]);

  // Publish the viewer's analysis whenever it beats the shared one, including one made before signing in.
  const offered = useRef<StoredAnalysis | null>(null);
  useEffect(() => {
    if (authLoading || !session || !own || game?.status !== 'finished' || offered.current === own) return;
    if (shared && analysisStrength(own) <= analysisStrength(shared)) return;
    offered.current = own;
    let cancelled = false;
    shareAnalysis(game.id, own).then((saved) => {
      if (cancelled || !saved) return;
      setShared({ ...own, user_id: session.user.id, profile: { username: profile?.username ?? 'te' } });
      setSource('shared');
      toast('Analisi salvata: ora la vedono tutti');
    }).catch((caught: unknown) => {
      if (!cancelled) toast(caught instanceof Error ? caught.message : 'Analisi non condivisa.', 'error');
    });
    return () => { cancelled = true; };
    // The profile only gives the name to show: its late arrival must not cancel the upload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, session?.user.id, own, shared, game?.id, game?.status, toast]);

  const ownIsShared = Boolean(own && shared && shared.user_id === session?.user.id && analysisStrength(own) === analysisStrength(shared));
  const shownSource: Source = ownIsShared ? 'shared' : source;
  return {
    game, state, supported, run, error, shared, source: shownSource, setSource,
    own: ownIsShared ? null : own,
    shown: shownSource === 'own' ? own : shared,
    analyse: () => { if (game) void analyse(game); },
    stop: () => { stopRun.current?.(); },
    /** True when the viewer's engine settings would give a more precise analysis than the shared one. */
    canImprove: !shared || analysisStrength({ engine: wantedEngine, version: ENGINE_VERSION, depth }) > analysisStrength(shared),
  };
}
