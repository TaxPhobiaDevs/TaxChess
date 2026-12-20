import { useEffect, useRef } from 'react';
import { useSettings } from '@/lib/settings';
import { play } from '@/lib/sound';
import type { Position } from './positions';

/** Sounds the move whenever another position is shown: a new move, or a step through the game in either direction. */
export function useMoveSound(positions: Position[], index: number) {
  const { settings } = useSettings();
  const fen = positions[index]?.fen;
  const previous = useRef({ fen, index });
  useEffect(() => {
    const from = previous.current;
    previous.current = { fen, index };
    if (!from.fen || !fen || from.fen === fen) return;
    // Stepping back sounds the move taken back.
    const move = positions[Math.max(from.index, index)]?.move;
    if (move) void play(move.san.includes('x') ? 'Capture' : 'Move', settings.sound, settings.volume);
    // Only a change of position makes a sound, not a change of settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen]);
}
