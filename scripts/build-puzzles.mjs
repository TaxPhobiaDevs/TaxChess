// Builds public/puzzles/ from the Lichess puzzle database (CC0): https://database.lichess.org/#puzzles
// Usage: node scripts/build-puzzles.mjs <lichess_db_puzzle.csv.zst | lichess_db_puzzle.csv>
// One file per 100-point band, so the site only downloads the band it needs.
import { createReadStream, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createZstdDecompress } from 'node:zlib';

const MIN = 400;
const MAX = 2900;
const PER_BAND = 1500;
// Themes that only say how long the puzzle is or who played the game: no use for the statistics.
const DROP = new Set(['short', 'long', 'veryLong', 'oneMove', 'master', 'masterVsMaster', 'superGM']);

const file = process.argv[2];
if (!file) throw new Error('Usage: node scripts/build-puzzles.mjs <lichess_db_puzzle.csv[.zst]>');
let input = createReadStream(file);
if (file.endsWith('.zst')) input = input.pipe(createZstdDecompress());

/** band -> best candidates so far, as [score, row]. */
const bands = new Map();
let read = 0;
let kept = 0;
for await (const line of createInterface({ input, crlfDelay: Infinity })) {
  read += 1;
  if (read === 1 && line.startsWith('PuzzleId')) continue;
  const [id, fen, moves, rating, deviation, popularity, plays, themes] = line.split(',');
  const value = Number(rating);
  if (!(value >= MIN && value < MAX)) continue;
  // Well rated, liked and played often enough for the rating to mean something.
  if (Number(deviation) > 95 || Number(popularity) < 80 || Number(plays) < 150) continue;
  // Ids like "APIxx" next to a FEN look like API keys to the secret scanner: skip the few that do.
  if (/api|key|token|secret|pass/i.test(id)) continue;
  const list = moves.split(' ');
  if (list.length < 2 || list.length > 12) continue;
  kept += 1;
  const band = Math.floor(value / 100) * 100;
  if (!bands.has(band)) bands.set(band, []);
  const tags = themes.split(' ').filter((theme) => theme && !DROP.has(theme)).join(' ');
  bands.get(band).push([Number(plays), [id, fen, moves, value, tags]]);
}

mkdirSync('public/puzzles', { recursive: true });
for (const name of readdirSync('public/puzzles')) if (/^\d+\.json$/.test(name)) rmSync(`public/puzzles/${name}`);
const index = { version: new Date().toISOString().slice(0, 10), bands: {} };
let total = 0;
let bytes = 0;
for (const [band, list] of [...bands].sort((a, b) => a[0] - b[0])) {
  // The most played first, then a stable shuffle so a band does not start with one kind of puzzle.
  const rows = list.sort((a, b) => b[0] - a[0]).slice(0, PER_BAND).map(([, row]) => row)
    .sort((a, b) => hash(a[0]) - hash(b[0]));
  const text = JSON.stringify(rows);
  writeFileSync(`public/puzzles/${band}.json`, text);
  index.bands[band] = rows.length;
  total += rows.length;
  bytes += text.length;
}
writeFileSync('public/puzzles/index.json', JSON.stringify(index));
console.log(`${read} rows read, ${kept} good, ${total} kept in ${bands.size} bands, ${(bytes / 1e6).toFixed(1)} MB`);

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
