// Builds src/chess/openings.json from the TSV files of https://github.com/lichess-org/chess-openings (CC0).
// Usage: node scripts/build-openings.mjs <folder with a.tsv to e.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';

const folder = process.argv[2];
/** Position (pieces and side to move) to opening name; empty for positions on the way to a named one. */
const book = {};
for (const file of ['a', 'b', 'c', 'd', 'e']) {
  for (const line of readFileSync(`${folder}/${file}.tsv`, 'utf8').split('\n').slice(1)) {
    const [, name, pgn] = line.trim().split('\t');
    if (!pgn) continue;
    const chess = new Chess();
    let key = '';
    for (const san of pgn.replace(/\d+\.\s*/g, '').split(' ')) {
      chess.move(san);
      key = chess.fen().split(' ').slice(0, 2).join(' ');
      book[key] ??= '';
    }
    book[key] = name;
  }
}
writeFileSync('src/chess/openings.json', JSON.stringify(book));
console.log(`${Object.keys(book).length} positions`);
