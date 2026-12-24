// Usage: node scripts/calibration/analyse-games.mjs <folder>
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';
import stockfish from 'stockfish';
import { ENGINE_VERSION, PV_LENGTH } from '../../shared/analysis.ts';

const folder = process.argv[2];
const setup = { engine: 'lite', version: ENGINE_VERSION, depth: 16 };
const games = JSON.parse(readFileSync(`${folder}/games.json`, 'utf8'));
const path = id => `${folder}/analyses/${id}.json`;
mkdirSync(`${folder}/analyses`, { recursive: true });
const queue = games.filter(game => !existsSync(path(game.id)));
let done = games.length - queue.length;

async function worker() {
  const child = spawn(process.execPath, [stockfish.findEngine('lite-single')], {
    stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true,
  });
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function receive() {
    const line = await output.next();
    if (line.done) throw new Error('Stockfish stopped');
    return line.value;
  }

  async function search(fen) {
    // Like terminalResult, evaluate only the FEN, without repetition history.
    const position = new Chess(fen);
    const sign = position.turn() === 'w' ? 1 : -1;
    if (position.isGameOver()) {
      const cp = position.isCheckmate() ? -10000 * sign : 0;
      return { best: null, lines: [{ multipv: 1, depth: 0, score: { cp }, pv: [] }] };
    }

    child.stdin.write(`position fen ${fen}\ngo depth ${setup.depth}\n`);
    const lines = [];
    for (;;) {
      const text = await receive();
      if (text.startsWith('bestmove ')) {
        const best = text.split(' ')[1];
        if (!lines[0] || best === '(none)') throw new Error(`Missing evaluation for ${fen}`);
        return { best, lines };
      }
      if (!text.startsWith('info ') || !text.includes(' score ') || !text.includes(' pv ')) continue;
      const tokens = text.split(' ');
      const depth = Number(tokens[tokens.indexOf('depth') + 1]);
      const multipv = Number(tokens[tokens.indexOf('multipv') + 1]);
      const score = tokens.indexOf('score') + 1;
      const pv = tokens.indexOf('pv') + 1;
      lines[multipv - 1] = {
        multipv, depth, score: { [tokens[score]]: Number(tokens[score + 1]) * sign },
        pv: tokens.slice(pv, pv + PV_LENGTH),
      };
    }
  }

  try {
    child.stdin.write('uci\n');
    while (await receive() !== 'uciok') {}
    child.stdin.write('setoption name MultiPV value 2\nisready\n');
    while (await receive() !== 'readyok') {}
    while (queue.length) {
      const { id, uci } = queue.shift();
      child.stdin.write('ucinewgame\n');
      const chess = new Chess();
      const results = [await search(chess.fen())];
      for (const move of uci) {
        chess.move(move);
        results.push(await search(chess.fen()));
      }
      const file = path(id);
      writeFileSync(file + '.tmp', JSON.stringify({ ...setup, results }));
      renameSync(file + '.tmp', file);
      console.log(new Date().toISOString(), ++done, '/', games.length, id, results.length);
    }
  } finally {
    child.kill();
  }
}

await Promise.all(Array.from({ length: Math.min(10, queue.length) }, worker));
