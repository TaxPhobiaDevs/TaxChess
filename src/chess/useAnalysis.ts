import { useCallback, useEffect, useRef, useState } from 'react';
import { analysisStrength, ENGINE_VERSION, type EngineKind, type SearchResult, type StoredAnalysis } from '@shared/analysis';
import type { Color } from '@shared/clock';
import type { GameWithPlayers, PublicProfile } from '@shared/types';
import { useAuth } from '@/lib/auth';
import { useSettings } from '@/lib/settings';
import { loadImport, type ImportedGame } from '@/review-import/imports';
import { useToast } from '@/ui/common';
import { fetchSharedAnalysis, loadOwnAnalysis, saveOwnAnalysis, shareAnalysis, type SharedAnalysis } from './analyses';
import { Engine, engineStorageAvailable, installEngine, isInstalled, terminalResult } from './engine';
import { buildPositions } from './positions';
import { fetchGame } from './useGame';

export type Source = 'shared' | 'own';

type Player = Pick<PublicProfile, 'username' | 'avatar_url'>;
/** What the review needs of a game, a TaxChess one or one imported from elsewhere. */
export type ReviewGame = Pick<GameWithPlayers, 'id' | 'status' | 'black_id' | 'uci' | 'san' | 'white_rating' | 'black_rating'> & {
  white: Player; black: Player;
  /** Imported games only: the side of the viewer's linked account. */
  viewerColor?: Color;
};

function fromImport(game: ImportedGame): ReviewGame {
  return {
    id: game.key, status: 'finished', black_id: '', uci: game.uci, san: game.san, viewerColor: game.viewerColor,
    white: { username: game.white.name, avatar_url: null }, black: { username: game.black.name, avatar_url: null },
    white_rating: game.white.rating, black_rating: game.black.rating,
  };
}

/** Imported games keep their analysis apart from TaxChess game ids. */
const ownKey = (game: ReviewGame, imported: boolean) => (imported ? `import-${game.id}` : game.id);

export type Run =
  | { step: 'installing'; progress: number }
  | { step: 'analysing'; results: SearchResult[] };

/**
 * A game with its analyses: the shared one, which is the most precise anyone made, and the viewer's own.
 * The engine starts by itself only when nobody has analysed the game yet.
 * An imported game (`imported`, `id` is its key) lives only in this browser: no shared analysis, nothing uploaded.
 */
export function useAnalysis(id: string, imported = false) {
  const { session, profile, loading: authLoading } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const [game, setGame] = useState<ReviewGame | null>(null);
  const [state, setState] = useState<'loading' | 'missing' | 'ready' | 'error'>('loading');
  const [shared, setShared] = useState<SharedAnalysis | null>(null);
  const [own, setOwn] = useState<StoredAnalysis | null>(null);
  const [source, setSource] = useState<Source>('shared');
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stopRun = useRef<(() => void) | null>(null);
  const supported = engineStorageAvailable();

  const { engine: wantedEngine, analysisDepth: depth } = settings;
  const analyse = useCallback(async (target: ReviewGame) => {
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
      await saveOwnAnalysis(ownKey(target, imported), analysis);
    } catch (caught) {
      if (!stopped) setError(caught instanceof Error ? caught.message : 'Analisi non riuscita.');
    } finally {
      engine?.terminate();
      if (!stopped) setRun(null);
    }
  }, [wantedEngine, depth, imported]);
  const analyseRef = useRef(analyse);
  analyseRef.current = analyse;

  useEffect(() => {
    let cancelled = false;
    setState('loading'); setShared(null); setOwn(null); setSource('shared'); setError(null);
    (async () => {
      const saved = imported ? loadImport(id) : null;
      const row = imported ? saved && fromImport(saved) : await fetchGame(id);
      if (cancelled) return;
      if (!row) { setState('missing'); return; }
      const [everyone, mine] = await Promise.all([
        imported ? null : fetchSharedAnalysis(id).catch((caught: unknown) => {
          console.error(caught);
          if (!cancelled) toast('Non riesco a leggere l\'analisi condivisa.', 'error');
          return null;
        }),
        supported ? loadOwnAnalysis(ownKey(row, imported)) : null,
      ]);
      if (cancelled) return;
      setGame(row); setShared(everyone); setOwn(mine); setSource(everyone ? 'shared' : 'own'); setState('ready');
      if (!everyone && !mine && supported && row.status !== 'active') void analyseRef.current(row);
    })().catch(() => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; stopRun.current?.(); stopRun.current = null; };
  }, [id, imported, supported, toast]);

  // Publish the viewer's analysis whenever it beats the shared one, including one made before signing in.
  const offered = useRef<StoredAnalysis | null>(null);
  useEffect(() => {
    if (imported || authLoading || !session || !own || game?.status !== 'finished' || offered.current === own) return;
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
  }, [imported, authLoading, session?.user.id, own, shared, game?.id, game?.status, toast]);

  const ownIsShared = Boolean(own && shared && shared.user_id === session?.user.id && analysisStrength(own) === analysisStrength(shared));
  const shownSource: Source = ownIsShared ? 'shared' : source;
  return {
    game, state, supported, run, error, shared, source: shownSource, setSource,
    own: ownIsShared ? null : own,
    shown: shownSource === 'own' ? own : shared,
    analyse: () => { if (game) void analyse(game); },
    stop: () => { stopRun.current?.(); },
    /** True when the viewer's engine settings would give a more precise analysis than the shared one. */
    canImprove: !imported && (!shared || analysisStrength({ engine: wantedEngine, version: ENGINE_VERSION, depth }) > analysisStrength(shared)),
  };
}
