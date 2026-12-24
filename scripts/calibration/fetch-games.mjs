// Usage: node scripts/calibration/fetch-games.mjs <out folder>
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { Chess, DEFAULT_POSITION } from 'chess.js';

const folder = process.argv[2];
mkdirSync(folder, { recursive: true });
const games = new Map();
const outcomes = { '1-0': 'white', '0-1': 'black', '1/2-1/2': 'draw' };

async function get(path) {
  for (let delay = 5000; ; delay *= 2) {
    const response = await fetch('https://api.chess.com/pub/' + path, {
      headers: { 'User-Agent': 'TaxChessCalibration/1.0' }, redirect: 'error',
    });
    if (response.ok) return response.json();
    await response.body?.cancel();
    if (response.status === 404) return null;
    if (response.status !== 429 && response.status < 500) throw new Error(`API status ${response.status}`);
    const header = response.headers.get('retry-after');
    const retry = Number(header) * 1000 || Date.parse(header) - Date.now();
    await sleep(Math.max(delay, retry || 0));
  }
}

async function month(player, date) {
  const data = await get(`player/${player}/games/${date}`);
  return (data?.games ?? []).filter(({ rules, accuracies }) =>
    rules === 'chess' && Number.isFinite(accuracies?.white) && Number.isFinite(accuracies?.black)
  ).sort((a, b) => b.end_time - a.end_time);
}

function add(game, group) {
  const id = game.url.match(/\/([0-9]+)$/)[1];
  if (games.has(id)) return group !== 'control';
  const chess = new Chess();
  chess.loadPgn(game.pgn);
  const { FEN, Result } = chess.getHeaders();
  if (FEN && FEN !== DEFAULT_POSITION) return false;
  const result = outcomes[Result];
  if (Result === '*' && game.white.result === 'aborted') return false;
  if (!result) throw new Error(`Unknown outcome for ${id}`);
  const uci = chess.history({ verbose: true }).map(move => move.lan);
  // Chess.com game IDs have unevenly distributed last digits.
  const bucket = createHash('sha256').update(id).digest().readUInt32BE() % 10;
  const split = bucket < 7 ? 'train' : 'test';
  const ratings = { white: game.white.rating, black: game.black.rating };
  const { white, black } = game.accuracies;
  games.set(id, { id, group, split, timeClass: game.time_class, uci, ratings, accuracy: { white, black }, result });
  return true;
}

async function latest(player, group) {
  const { archives } = await get(`player/${player}/games/archives`);
  let count = 0;
  for (const archive of archives.reverse()) {
    for (const game of await month(player, archive.slice(-7))) {
      if (add(game, group) && ++count === 200) return;
    }
  }
  throw new Error(`Only ${count} games for ${group}`);
}

await latest('magnuscarlsen', 'magnus');
await latest('hikaru', 'hikaru');
console.log(games.size, 'unique elite games');

// Up to 19 games in each 200-point band of mean rating.
const bands = Array(8).fill(0);
const played = new Map();
const { players } = await get('country/IT/players');
const date = new Date();
for (const [index, name] of players.entries()) {
  if (index && index % 50 === 0) console.log(index, 'players checked', bands);
  const player = encodeURIComponent(name.toLowerCase());
  for (let offset = 0; offset < 2; offset++) {
    const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - offset, 1));
    for (const game of await month(player, start.toISOString().slice(0, 7).replace('-', '/'))) {
      const mean = (game.white.rating + game.black.rating) / 2;
      const band = Math.floor((mean - 600) / 200);
      if (!(bands[band] < 19)) continue;
      const names = [game.white.username.toLowerCase(), game.black.username.toLowerCase()];
      if (names.some(n => played.get(n) >= 3)) continue;
      if (!add(game, 'control')) continue;
      bands[band]++;
      for (const n of names) played.set(n, (played.get(n) ?? 0) + 1);
    }
    if (played.has(name.toLowerCase())) break;
  }
  if (bands.every(count => count === 19)) break;
}
console.log('Control bands', bands);
writeFileSync(`${folder}/games.tmp`, JSON.stringify([...games.values()]));
renameSync(`${folder}/games.tmp`, `${folder}/games.json`);
