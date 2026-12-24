// Builds the data of the "indovina" minigames in public/minigames/.
// Usage: node scripts/build-minigames.mjs [games.pgn.zst from https://database.lichess.org (CC0)]
// Openings come from src/chess/openings.json; games, ratings and evals from the Lichess file when given.
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createZstdDecompress } from 'node:zlib';
import { Chess } from 'chess.js';

mkdirSync('public/minigames', { recursive: true });
const write = (name, data) => {
  writeFileSync(`public/minigames/${name}.json`, JSON.stringify(data));
  console.log(`${name}: ${data.length}`);
};

// Openings: the shortest move order reaching each named position of the book.
const book = JSON.parse(readFileSync('src/chess/openings.json', 'utf8'));
const keyOf = (chess) => chess.fen().split(' ').slice(0, 2).join(' ');
const openings = [];
const visited = new Set();
let layer = [[]];
for (let depth = 0; layer.length && depth < 16; depth += 1) {
  const next = [];
  for (const line of layer) {
    const chess = new Chess();
    for (const san of line) chess.move(san);
    for (const move of chess.moves()) {
      chess.move(move);
      const key = keyOf(chess);
      chess.undo();
      if (!(key in book) || visited.has(key)) continue;
      visited.add(key);
      const moves = [...line, move];
      if (book[key] && moves.length <= 14) openings.push([book[key], moves.join(' ')]);
      next.push(moves);
    }
  }
  layer = next;
}
write('openings', openings);

const source = process.argv[2];
if (source) {
  const elo = [];
  const guess = [];
  const evals = [];
  const eloBuckets = new Map();
  const ELO_PER_BUCKET = 25;
  const plies = (text) => text.replace(/\{[^}]*\}/g, ' ').replace(/\d+\.(\.\.)?/g, ' ').replace(/(1-0|0-1|1\/2-1\/2|\*)\s*$/, '').trim().split(/\s+/).filter(Boolean);

  let headers = {};
  let body = '';
  const handle = () => {
    const white = Number(headers.WhiteElo);
    const black = Number(headers.BlackElo);
    const result = headers.Result;
    if (!white || !black || headers.Termination !== 'Normal' || !body.trim()) return;
    if (/Bullet/i.test(headers.Event ?? '')) return;
    const san = plies(body);
    const tc = headers.TimeControl ?? '-';
    const average = (white + black) / 2;
    if (san.length >= 40 && san.length <= 160 && Math.abs(white - black) <= 150) {
      const bucket = Math.floor(average / 100);
      const count = eloBuckets.get(bucket) ?? 0;
      if (count < ELO_PER_BUCKET && average >= 800) {
        eloBuckets.set(bucket, count + 1);
        elo.push([white, black, result, tc, san.slice(0, 120).join(' ')]);
      }
    }
    if (white >= 1900 && black >= 1900 && result !== '1/2-1/2' && san.length >= 40 && guess.length < 200) {
      guess.push([white, black, result, tc, san.join(' ')]);
    }
    // Analysed games carry the engine eval after each move: one position per game, from the middle game.
    if (body.includes('%eval') && evals.length < 1000) {
      const scores = [...body.matchAll(/\[%eval ([^\]]+)\]/g)].map((match) => match[1]);
      if (scores.length !== san.length || san.length < 24) return;
      // Up to four positions per game, ten plies apart, as analysed games are few.
      const chess = new Chess();
      san.forEach((move, ply) => {
        chess.move(move);
        const score = scores[ply];
        if (ply < 12 || ply % 10 !== 2 || ply > 52 || (!score.startsWith('#') && Math.abs(Number(score)) > 10)) return;
        evals.push([chess.fen(), score, white, black]);
      });
    }
  };

  const lines = createInterface({ input: createReadStream(source).pipe(createZstdDecompress()), crlfDelay: Infinity });
  for await (const line of lines) {
    if (line.startsWith('[')) {
      if (body) { try { handle(); } catch { /* broken game: skipped */ } headers = {}; body = ''; }
      const match = /^\[(\w+) "(.*)"\]$/.exec(line);
      if (match) headers[match[1]] = match[2];
    } else if (line.trim()) {
      body += ` ${line}`;
    }
  }
  try { handle(); } catch { /* broken game: skipped */ }
  write('elo', elo);
  write('move', guess);
  write('eval', evals);
}
