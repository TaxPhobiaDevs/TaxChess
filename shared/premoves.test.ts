import { describe, expect, it, vi } from 'vitest';
import { read } from '@lichess-org/chessground/fen';
import { start } from '@lichess-org/chessground/api';
import { defaults, type State } from '@lichess-org/chessground/state';
import { Chess } from 'chess.js';
import { afterPremoves, boardPosition, castlingOf, premoveDests, syncBoard, type BoardMove } from '../src/chess/board-moves.js';

const FEN = 'r3k2r/pP6/8/8/8/8/8/R3K2R w KQkq - 0 1';

function ground() {
  vi.stubGlobal('window', {});
  const state = defaults() as State;
  vi.unstubAllGlobals();
  let painted = state.check;
  // Chessground queues redraw for the next frame, redrawNow paints immediately.
  const paint = () => { painted = state.check; };
  state.dom = { redraw() {}, redrawNow: paint } as State['dom'];
  const api = start(state, paint);
  const show = (chess: Chess, queue: BoardMove[] = []) => {
    const { shownFen, check } = boardPosition(chess, queue);
    // White can premove while Black is on turn.
    syncBoard(api, { fen: shownFen, check, animation: { enabled: false }, turnColor: 'white' });
    return painted;
  };
  return { api, show };
}

describe('board moves', () => {
  it('clears check after a local block', () => {
    const chess = new Chess('4r2k/8/8/8/8/8/8/4KQ2 w - - 0 1');
    const { api, show } = ground();
    expect(show(chess)).toBe('e1');
    api.selectSquare('f1');
    api.selectSquare('e2');
    chess.move('Qe2');
    expect(chess.attackers('e1', 'w')).toEqual(['e2']);
    expect(show(chess)).toBeUndefined();
  });
  it('tracks a countercheck through premoves and rollback', () => {
    const chess = new Chess('4r3/8/8/7k/8/8/8/4KQ2 w - - 0 1');
    const { show } = ground();
    expect(show(chess)).toBe('e1');
    chess.move('Qe2+');
    expect(show(chess)).toBe('h5');
    expect(show(chess, [{ from: 'e2', to: 'e3' }])).toBeUndefined();
    expect(show(chess)).toBe('h5');
    chess.undo();
    expect(show(chess)).toBe('e1');
  });
  it('keeps the friendly king out of queen premoves', () => {
    const { api } = ground();
    const dests = premoveDests(api.state, read('4r2k/8/8/8/8/8/4Q3/4K2R'), 'white');
    expect(dests.get('e2')).not.toContain('e1');
    expect(dests.get('h1')).toContain('e1');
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
