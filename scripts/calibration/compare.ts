// node --experimental-strip-types scripts/calibration/compare.ts <folder> [--fit|--train|--test]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StoredAnalysis } from '../../shared/analysis.ts';
import { CLASS_ORDER, expectedPoints, reviewGame, type MoveClass } from '../../src/chess/review.ts';
import { baseline, fit, mean, outcomeError, type Sample } from './fit.ts';

type Side = 'white' | 'black';
interface Game {
  id: string;
  group: string;
  split: 'train' | 'test';
  uci: string[];
  ratings: Record<Side, number>;
  accuracy: Record<Side, number>;
  result: Side | 'draw';
}

const [folder, mode] = process.argv.slice(2);
if (!folder || (mode && !['--fit', '--train', '--test'].includes(mode))) {
  throw new Error('Expected <folder> [--fit|--train|--test]');
}
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const book = read('src/chess/openings.json');
const games: Game[] = read(join(folder, 'games.json'));
const groups = new Map<string, Sample[]>();
const counts = new Map<string, MoveClass[]>();
for (const game of games) {
  if (mode && game.split !== (mode === '--test' ? 'test' : 'train')) continue;
  const { id, group, split, uci, ratings, result, accuracy } = game;
  const { results }: StoredAnalysis = read(join(folder, 'analyses', id + '.json'));
  if (results.length !== uci.length + 1) throw new Error('Incomplete analysis ' + id);
  const review = reviewGame(uci, results, book, ratings);
  // Forced moves and the classes of the rating-free review feed the accuracy fit.
  const plain = reviewGame(uci, results, book);
  const key = group + '/' + split;
  if (!groups.has(key)) {
    groups.set(key, []);
    counts.set(key, []);
  }
  counts.get(key)!.push(...review.classes);
  const sides = (['white', 'black'] as const).map((side, parity) => {
    if (!Number.isFinite(accuracy[side]) || !Number.isFinite(ratings[side])) throw new Error('Missing data ' + id);
    return {
      actual: accuracy[side], current: review.accuracy[side],
      moves: plain.accuracyLosses.flatMap((loss, i) => i % 2 === parity ? [{ loss, kind: plain.classes[i] }] : []),
    };
  });
  const positions = results.slice(0, -1).flatMap(({ lines }, i) => {
    const score = lines[0]?.score;
    return score ? [{ score, rating: ratings[i % 2 ? 'black' : 'white'] }] : [];
  });
  if (!['white', 'draw', 'black'].includes(result)) throw new Error('Missing result ' + id);
  groups.get(key)!.push({ group, sides, positions, outcome: result === 'draw' ? 0.5 : Number(result === 'white') });
}

function report(samples: Sample[], before: boolean) {
  const players = samples.flatMap(s => s.sides);
  const x = players.map(p => before ? baseline(p.moves) : p.current);
  const y = players.map(p => p.actual);
  const diff = x.map((v, i) => v - y[i]);
  const center = (a: number[]) => {
    const avg = mean(a);
    return a.map(v => v - avg);
  };
  const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const a = center(x), b = center(y);
  const r = dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
  const within = (n: number) => 100 * mean(diff.map(d => Number(Math.abs(d) <= n)));
  console.log(before ? 'baseline' : 'current', players.length,
    ...[mean(diff.map(Math.abs)), mean(diff), r, within(3), within(5)].map(v => Number.isFinite(v) ? v.toFixed(4) : 'n/a'));
}

if (!groups.size) throw new Error('No matching games');
for (const [key, samples] of groups) {
  console.log(key, 'players MAE bias(predicted - actual) PearsonR within3% within5%');
  report(samples, true);
  report(samples, false);
  const mse = samples.map(game => mean(game.positions.map(({ score, rating }) =>
    (expectedPoints(score, rating) / 100 - game.outcome) ** 2)));
  console.log('Outcome MSE baseline/current', mean(samples.map(outcomeError(1, 2800))), mean(mse));
  const moves = counts.get(key)!;
  console.log('TaxChess per 100 moves', CLASS_ORDER.map(kind =>
    kind + '=' + (100 * moves.filter(m => m === kind).length / moves.length).toFixed(2)).join(' '));
}
if (mode === '--fit') fit([...groups.values()].flat());
