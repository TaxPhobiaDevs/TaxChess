import { describe, expect, it, vi } from 'vitest';
import { read } from '@lichess-org/chessground/fen';
import { start } from '@lichess-org/chessground/api';
import { defaults, type State } from '@lichess-org/chessground/state';
import { Chess } from 'chess.js';
import { afterPremoves, castlingOf, syncBoard } from '../src/chess/board-moves.js';

const FEN = 'r3k2r/pP6/8/8/8/8/8/R3K2R w KQkq - 0 1';

describe('board moves', () => {
  it('clears check before the next premove', () => {
    const chess = new Chess('4r2k/8/8/8/8/8/8/3BK3 w - - 0 1');
    vi.stubGlobal('window', {});
    const state = defaults() as State;
    vi.unstubAllGlobals();
    let painted = state.check;
    // Chessground queues redraw for the next frame, redrawNow paints immediately.
    const paint = () => { painted = state.check; };
    state.dom = { redraw() {}, redrawNow: paint } as State['dom'];
    const api = start(state, paint);
    const config = { coordinates: true, animation: { enabled: false }, turnColor: 'white' as const };
    syncBoard(api, { ...config, fen: chess.fen(), check: 'white' });
    paint();
    expect(painted).toBe('e1');
    chess.move('Be2');
    syncBoard(api, { ...config, fen: chess.fen(), check: chess.inCheck() });
    expect(painted).toBeUndefined();
  });
  it('reads every castling gesture as the same king move', () => {
    const pieces = read(FEN);
    for (const move of [{ from: 'e1', to: 'g1' }, { from: 'e1', to: 'h1' }, { from: 'h1', to: 'e1' }]) {
      expect(castlingOf(pieces, move)?.king).toEqual({ from: 'e1', to: 'g1' });
    }
    expect(castlingOf(pieces, { from: 'a8', to: 'e8' })?.king).toEqual({ from: 'e8', to: 'c8' });
    expect(castlingOf(pieces, { from: 'e1', to: 'f1' })).toBeNull();
  });
  it('stacks premoves of the same piece, castling and promotion', () => {
    const queue = [{ from: 'e1', to: 'c1' }, { from: 'd1', to: 'd7' }, { from: 'd7', to: 'd2' }, { from: 'b7', to: 'b8' }];
    expect(afterPremoves(FEN, queue)).toBe('rQ2k2r/p7/8/8/8/8/3R4/2K4R');
  });
});
