import { describe, expect, it } from 'vitest';
import { read } from '@lichess-org/chessground/fen';
import { afterPremoves, castlingOf } from '../src/chess/board-moves.js';

const FEN = 'r3k2r/pP6/8/8/8/8/8/R3K2R w KQkq - 0 1';

describe('board moves', () => {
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
