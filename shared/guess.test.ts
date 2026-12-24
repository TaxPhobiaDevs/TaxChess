import { describe, expect, it } from 'vitest';
import { chessleHints, eloPoints, evalPawns, evalPoints, openingFamily } from './guess';

describe('guess scoring', () => {
  it('scores ratings and evals by distance', () => {
    expect(eloPoints(1500, 1500)).toBe(100);
    expect(eloPoints(1600, 1500)).toBe(80);
    expect(eloPoints(900, 1500)).toBe(0);
    expect(evalPoints(1, 0)).toBe(75);
    expect(evalPoints(-10, 2)).toBe(0);
  });

  it('reads evals and mates', () => {
    expect(evalPawns('0.54')).toBe(0.54);
    expect(evalPawns('#-3')).toBe(-10);
    expect(evalPawns('#2')).toBe(10);
    expect(evalPawns('14')).toBe(10);
  });

  it('gives Wordle hints, counting repeated moves once', () => {
    expect(chessleHints(['e4', 'e5', 'Nf3', 'Nc6'], ['e4', 'c5', 'Nf3', 'e5'])).toEqual(['right', 'present', 'right', 'absent']);
    expect(chessleHints(['Nf3', 'Nf6', 'Nc3'], ['d4', 'Nf3', 'c4'])).toEqual(['present', 'absent', 'absent']);
    expect(chessleHints(['d4', 'd5'], ['d4', 'd5'])).toEqual(['right', 'right']);
  });

  it('finds the opening family', () => {
    expect(openingFamily('Sicilian Defense: Najdorf Variation')).toBe('Sicilian Defense');
    expect(openingFamily('Ware Opening')).toBe('Ware Opening');
  });
});
