/**
 * Compare Chess.com Game Review labels against TaxChess reviewGame().
 *
 * Usage:
 *   node --experimental-strip-types scripts/calibration/compare-labels.ts <calFolder> [--train|--test]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StoredAnalysis } from '../../shared/analysis.ts';
import type { Color } from '../../shared/clock.ts';
import { CLASS_ORDER, reviewGame, type MoveClass, type OpeningBook } from '../../src/chess/review.ts';

interface CalibrationGame {
  id: string;
  group: string;
  split: 'train' | 'test';
  timeClass?: string;
  uci: string[];
  ratings?: Partial<Record<Color, number | null>>;
  accuracy?: Partial<Record<Color, number | null>>;
  result?: string;
}

interface LabelMove {
  ply: number;
  color: Color;
  san: string;
  classification: MoveClass | 'unknown';
  rawClassification?: string;
  eval?: string;
}

interface LabelFile {
  id: string;
  source: string;
  collectedAt: string;
  url: string;
  accuracy?: Partial<Record<Color, number | null>> | null;
  partial?: boolean;
  moves: LabelMove[];
}

interface MismatchExample {
  gameId: string;
  ply: number;
  color: Color;
  san: string;
  expected: MoveClass;
  predicted: MoveClass;
  loss: number;
  eval?: string;
}

const FOCUS_CLASSES: MoveClass[] = ['brilliant', 'great', 'tricky', 'miss'];
const MAX_EXAMPLES = 5;

function parseArgs(argv: string[]): { calFolder: string; split: 'train' | 'test' | 'all' } {
  const args = argv.slice(2);
  let calFolder: string | null = null;
  let split: 'train' | 'test' | 'all' = 'all';

  for (const arg of args) {
    if (arg === '--train') split = 'train';
    else if (arg === '--test') split = 'test';
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node --experimental-strip-types scripts/calibration/compare-labels.ts <calFolder> [--train|--test]');
      process.exit(0);
    } else if (!arg.startsWith('--') && !calFolder) {
      calFolder = arg;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!calFolder) {
    throw new Error('Missing required <calFolder> argument.');
  }

  return { calFolder: path.resolve(calFolder), split };
}

function loadOpeningBook(): OpeningBook {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const openingsPath = path.resolve(scriptDir, '../../src/chess/openings.json');
  if (!fs.existsSync(openingsPath)) return {};
  return JSON.parse(fs.readFileSync(openingsPath, 'utf8')) as OpeningBook;
}

function isMoveClass(value: string): value is MoveClass {
  return (CLASS_ORDER as string[]).includes(value);
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function padRight(text: string, width: number): string {
  return text.length >= width ? text : `${text}${' '.repeat(width - text.length)}`;
}

function padLeft(text: string, width: number): string {
  return text.length >= width ? text : `${' '.repeat(width - text.length)}${text}`;
}

function main(): void {
  const { calFolder, split } = parseArgs(process.argv);
  const gamesPath = path.join(calFolder, 'games.json');
  const analysesDir = path.join(calFolder, 'analyses');
  const labelsDir = path.join(calFolder, 'labels');

  if (!fs.existsSync(gamesPath)) {
    throw new Error(`games.json not found at ${gamesPath}`);
  }

  const games = (JSON.parse(fs.readFileSync(gamesPath, 'utf8')) as CalibrationGame[])
    .filter((g) => split === 'all' || g.split === split);
  const book = loadOpeningBook();

  const matrix = new Map<MoveClass, Map<MoveClass, number>>();
  for (const actual of CLASS_ORDER) {
    const row = new Map<MoveClass, number>();
    for (const pred of CLASS_ORDER) row.set(pred, 0);
    matrix.set(actual, row);
  }

  const examples = new Map<MoveClass, MismatchExample[]>();
  for (const cls of FOCUS_CLASSES) examples.set(cls, []);

  let comparedGames = 0;
  let totalPlies = 0;
  let agreedPlies = 0;
  let unknownPlies = 0;
  let accuracyDiffSum = 0;
  let accuracyAbsDiffSum = 0;
  let accuracyCount = 0;

  for (const game of games) {
    const analysisPath = path.join(analysesDir, `${game.id}.json`);
    const labelPath = path.join(labelsDir, `${game.id}.json`);
    if (!fs.existsSync(analysisPath) || !fs.existsSync(labelPath)) continue;

    const analysis = JSON.parse(fs.readFileSync(analysisPath, 'utf8')) as StoredAnalysis;
    const labelFile = JSON.parse(fs.readFileSync(labelPath, 'utf8')) as LabelFile;
    const review = reviewGame(game.uci, analysis.results, book, game.ratings ?? {});

    comparedGames += 1;

    const refAccuracy = labelFile.accuracy ?? game.accuracy;
    if (refAccuracy) {
      for (const side of ['white', 'black'] as Color[]) {
        const expected = refAccuracy[side];
        if (typeof expected === 'number' && Number.isFinite(expected)) {
          const diff = review.accuracy[side] - expected;
          accuracyDiffSum += diff;
          accuracyAbsDiffSum += Math.abs(diff);
          accuracyCount += 1;
        }
      }
    }

    for (const move of labelFile.moves) {
      const idx = move.ply - 1;
      if (idx < 0 || idx >= review.classes.length) continue;

      if (!isMoveClass(move.classification)) {
        unknownPlies += 1;
        continue;
      }

      const expected = move.classification;
      const predicted = review.classes[idx];
      totalPlies += 1;
      if (expected === predicted) agreedPlies += 1;

      const row = matrix.get(expected)!;
      row.set(predicted, (row.get(predicted) ?? 0) + 1);

      if (expected !== predicted && examples.has(expected)) {
        const list = examples.get(expected)!;
        if (list.length < MAX_EXAMPLES) {
          list.push({
            gameId: game.id,
            ply: move.ply,
            color: move.color,
            san: move.san,
            expected,
            predicted,
            loss: review.losses[idx],
            eval: move.eval,
          });
        }
      }
    }
  }

  console.log(`Calibration folder : ${calFolder}`);
  console.log(`Split filter       : ${split}`);
  console.log(`Games compared     : ${comparedGames}`);
  console.log(`Plies compared     : ${totalPlies} (unknown skipped: ${unknownPlies})`);

  if (comparedGames === 0 || totalPlies === 0) {
    console.log('No overlapping analysed and labelled moves found.');
    return;
  }

  console.log(`Overall agreement  : ${agreedPlies}/${totalPlies} (${pct(agreedPlies / totalPlies)})`);
  if (accuracyCount > 0) {
    console.log(
      `Accuracy error     : signed ${(accuracyDiffSum / accuracyCount).toFixed(2)}, MAE ${(accuracyAbsDiffSum / accuracyCount).toFixed(2)} (n=${accuracyCount} sides)`,
    );
  }

  console.log('\nPer-class metrics (actual = chess.com, predicted = taxchess):');
  console.log(
    `${padRight('class', 12)} ${padLeft('support', 7)} ${padLeft('pred', 7)} ${padLeft('tp', 6)} ${padLeft('prec', 8)} ${padLeft('recall', 8)} ${padLeft('f1', 8)}`,
  );

  for (const cls of CLASS_ORDER) {
    const row = matrix.get(cls)!;
    const tp = row.get(cls) ?? 0;
    let support = 0;
    let predTotal = 0;
    for (const other of CLASS_ORDER) {
      support += row.get(other) ?? 0;
      predTotal += matrix.get(other)!.get(cls) ?? 0;
    }
    const precision = predTotal > 0 ? tp / predTotal : 0;
    const recall = support > 0 ? tp / support : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

    console.log(
      `${padRight(cls, 12)} ${padLeft(String(support), 7)} ${padLeft(String(predTotal), 7)} ${padLeft(String(tp), 6)} ${padLeft(pct(precision), 8)} ${padLeft(pct(recall), 8)} ${padLeft(pct(f1), 8)}`,
    );
  }

  const shortNames: Record<MoveClass, string> = {
    brilliant: 'bri',
    great: 'grt',
    tricky: 'trk',
    book: 'bok',
    forced: 'frc',
    best: 'bst',
    excellent: 'exc',
    good: 'god',
    inaccuracy: 'ina',
    mistake: 'mis',
    miss: 'mss',
    blunder: 'bln',
  };

  console.log('\nConfusion matrix (rows = chess.com, cols = taxchess):');
  const header = `${padRight('actual\\pred', 12)} ${CLASS_ORDER.map((c) => padLeft(shortNames[c], 5)).join(' ')}`;
  console.log(header);
  for (const actual of CLASS_ORDER) {
    const row = matrix.get(actual)!;
    const cells = CLASS_ORDER.map((pred) => padLeft(String(row.get(pred) ?? 0), 5)).join(' ');
    console.log(`${padRight(actual, 12)} ${cells}`);
  }

  console.log('\nExample mismatches (focus classes):');
  for (const cls of FOCUS_CLASSES) {
    const list = examples.get(cls)!;
    if (list.length === 0) {
      console.log(`  ${cls}: none`);
      continue;
    }
    console.log(`  ${cls}:`);
    for (const ex of list) {
      const evalPart = ex.eval ? `, eval ${ex.eval}` : '';
      console.log(
        `    game ${ex.gameId} ply ${ex.ply} (${ex.color}) ${ex.san}: chess.com=${ex.expected}, taxchess=${ex.predicted} (loss ${ex.loss.toFixed(1)}${evalPart})`,
      );
    }
  }
}

main();
