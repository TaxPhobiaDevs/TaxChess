import type { Color } from '@shared/clock';
import type { Score, SearchResult } from './engine';

export type MoveClass = 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export const CLASS_LABEL: Record<MoveClass, string> = {
  best: 'Migliore', excellent: 'Ottima', good: 'Buona', inaccuracy: 'Imprecisione', mistake: 'Errore', blunder: 'Grave errore',
};

const CLASS_SYMBOL: Record<MoveClass, string> = { best: '★', excellent: '!', good: '✓', inaccuracy: '?!', mistake: '?', blunder: '??' };
export const symbolOf = (value: MoveClass) => CLASS_SYMBOL[value];

/** Win probability for White, 0 to 100 (Lichess curve). */
export function winPercent(score: Score): number {
  if (score.mate !== undefined) return score.mate > 0 ? 100 : score.mate < 0 ? 0 : 50;
  const cp = score.cp ?? 0;
  if (Math.abs(cp) >= 10_000) return cp > 0 ? 100 : 0;
  const clamped = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

export function formatScore(score: Score): string {
  if (score.mate !== undefined) return score.mate === 0 ? '#' : `${score.mate > 0 ? '' : '-'}M${Math.abs(score.mate)}`;
  if (Math.abs(score.cp ?? 0) >= 10_000) return '#';
  const value = (score.cp ?? 0) / 100;
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
}

export interface Review {
  classes: MoveClass[];
  losses: number[];
  accuracy: Record<Color, number>;
  counts: Record<Color, Record<MoveClass, number>>;
}

const emptyCounts = (): Record<MoveClass, number> => ({ best: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 });

/** `results[i]` is the search of the position after ply i (index 0 is the start). `uci[i]` is the move that leads to results[i + 1]. */
export function reviewGame(uci: string[], results: SearchResult[]): Review {
  const classes: MoveClass[] = [];
  const losses: number[] = [];
  const counts = { white: emptyCounts(), black: emptyCounts() };
  const accuracySums = { white: 0, black: 0 };
  const moves = { white: 0, black: 0 };
  uci.forEach((played, i) => {
    const color: Color = i % 2 === 0 ? 'white' : 'black';
    const before = results[i];
    const after = results[i + 1];
    const score = (result: SearchResult | undefined) => result?.lines[0]?.score ?? { cp: 0 };
    const beforeWin = winPercent(score(before));
    const afterWin = winPercent(score(after));
    const loss = Math.max(0, color === 'white' ? beforeWin - afterWin : afterWin - beforeWin);
    let value: MoveClass;
    if (before?.best === played) value = 'best';
    else if (loss >= 20) value = 'blunder';
    else if (loss >= 10) value = 'mistake';
    else if (loss >= 5) value = 'inaccuracy';
    else if (loss >= 2) value = 'good';
    else value = 'excellent';
    classes.push(value);
    losses.push(loss);
    counts[color][value] += 1;
    moves[color] += 1;
    accuracySums[color] += Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
  });
  return {
    classes, losses, counts,
    accuracy: {
      white: moves.white ? accuracySums.white / moves.white : 100,
      black: moves.black ? accuracySums.black / moves.black : 100,
    },
  };
}
