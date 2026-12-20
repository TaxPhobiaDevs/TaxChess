import { useCallback, useEffect, useRef, useState } from 'react';
import { applyMoveToClock, type Color } from '@shared/clock';
import { replay } from '@shared/game-rules';
import type { GameRow, GameWithPlayers } from '@shared/types';
import { api, ApiError } from '@/lib/api';
import { serverNow } from '@/lib/server-time';
import { supabase } from '@/lib/supabase';

const SELECT = '*, white:chess_profiles!white_id(user_id,username,avatar_url,ratings), black:chess_profiles!black_id(user_id,username,avatar_url,ratings)';

export type LoadState = 'loading' | 'ready' | 'missing' | 'error';

export async function fetchGame(id: string): Promise<GameWithPlayers | null> {
  const { data, error } = await supabase.from('chess_games').select(SELECT).eq('id', id).maybeSingle();
  if (error) throw error;
  return data as unknown as GameWithPlayers | null;
}

/** Keeps the newer of the current and incoming rows. Plies only grow, so a lower ply is a stale event. */
function merge(current: GameWithPlayers | null, incoming: Partial<GameRow>): GameWithPlayers | null {
  if (!current) return current;
  const incomingPly = incoming.ply ?? current.ply;
  const statusChanged = incoming.status !== undefined && incoming.status !== current.status;
  if (incomingPly < current.ply && !statusChanged) return current;
  return { ...current, ...incoming };
}

export function useGame(id: string, myId: string | null) {
  const [game, setGame] = useState<GameWithPlayers | null>(null);
  const [state, setState] = useState<LoadState>('loading');
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const gameRef = useRef<GameWithPlayers | null>(null);
  gameRef.current = game;

  const refresh = useCallback(async () => {
    try {
      const row = await fetchGame(id);
      if (!row) { setState('missing'); return; }
      setGame((current) => (current ? merge(current, row) : row));
      setState('ready');
    } catch {
      setState((current) => (current === 'ready' ? current : 'error'));
    }
  }, [id]);

  useEffect(() => {
    setGame(null);
    setState('loading');
    void refresh();
    let first = true;
    const channel = supabase.channel(`game:${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chess_games', filter: `id=eq.${id}` }, (payload) => {
        setGame((current) => merge(current, payload.new as Partial<GameRow>));
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConnected(true);
          // Events may have been missed while offline; the first subscribe is covered by the initial fetch.
          if (!first) void refresh();
          first = false;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setConnected(false);
        }
      });
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    // Safety net in case realtime is slow or blocked: a light poll while the game is live.
    const poll = window.setInterval(() => { if (gameRef.current?.status === 'active' && !document.hidden) void refresh(); }, 6000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      window.clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [id, refresh]);

  const apply = useCallback((row: GameRow) => setGame((current) => merge(current, row)), []);

  const act = useCallback(async (action: string, body?: unknown) => {
    setError(null);
    try {
      const { game: row } = await api<{ game: GameRow }>(`games/${id}/${action}`, { method: 'POST', body: body ?? {} });
      apply(row);
    } catch (caught) {
      const message = caught instanceof ApiError ? caught.message : 'Azione non riuscita.';
      setError(message);
      void refresh();
      throw caught;
    }
  }, [id, apply, refresh]);

  /** Plays on the board immediately, then confirms with the server. A rejection resyncs the real position. */
  const move = useCallback(async (from: string, to: string, promotion?: string) => {
    const current = gameRef.current;
    if (!current || !myId || current.status !== 'active') return;
    const color: Color = current.white_id === myId ? 'white' : 'black';
    const turn: Color = current.ply % 2 === 0 ? 'white' : 'black';
    if (color !== turn) return;
    const uci = `${from}${to}${promotion ?? ''}`;
    const moved = [...current.uci, uci];
    try {
      const chess = replay(current.uci);
      const played = chess.move({ from, to, promotion });
      const now = serverNow();
      const clock = applyMoveToClock({
        whiteMs: current.white_ms, blackMs: current.black_ms, incrementMs: current.inc_seconds * 1000, turn,
        turnStartedAt: current.turn_started_at ? Date.parse(current.turn_started_at) : null,
      }, color, current.ply, now);
      if (clock.ok) {
        setGame({
          ...current,
          uci: moved, san: [...current.san, played.san], fen: chess.fen(), ply: current.ply + 1,
          white_ms: clock.whiteMs, black_ms: clock.blackMs, turn_started_at: new Date(now).toISOString(), draw_offer_by: null,
        });
      }
    } catch {
      void refresh();
      return;
    }
    try {
      await act('move', { uci });
    } catch {
      // act() recorded the error. Take the move back; if the server did play it, the refresh brings it in again.
      setGame((latest) => (latest?.uci === moved ? current : latest));
      void refresh();
    }
  }, [act, myId, refresh]);

  return { game, state, connected, error, move, act, refresh, clearError: () => setError(null) };
}
