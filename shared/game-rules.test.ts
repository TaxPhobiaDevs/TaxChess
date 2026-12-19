import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { boardOutcome, hasMatingMaterial, replay } from './game-rules.js';

describe('game rules', () => {
  it('detects fool\'s mate', () => {
    const chess = replay(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(boardOutcome(chess)).toEqual({ result: '0-1', termination: 'checkmate' });
  });
  it('detects stalemate', () => {
    const chess = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    expect(boardOutcome(chess)).toEqual({ result: '1/2-1/2', termination: 'stalemate' });
  });
  it('detects threefold repetition', () => {
    const chess = replay(['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']);
    expect(boardOutcome(chess).termination).toBe('repetition');
  });
  it('rejects illegal replays', () => {
    expect(() => replay(['e2e5'])).toThrow();
  });
  it('treats a flag fall against a bare king as a draw', () => {
    expect(hasMatingMaterial('8/8/8/4k3/8/8/4K3/8 w - - 0 1', 'white')).toBe(false);
    expect(hasMatingMaterial('8/8/8/4k3/8/8/4KB2/8 w - - 0 1', 'white')).toBe(false);
    expect(hasMatingMaterial('8/8/8/4k3/8/8/4K1P1/8 w - - 0 1', 'white')).toBe(true);
    expect(hasMatingMaterial('8/8/8/4k3/8/8/3BK1B1/8 w - - 0 1', 'white')).toBe(true);
  });
});
