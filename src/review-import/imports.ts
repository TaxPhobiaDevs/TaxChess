import { Chess } from 'chess.js';
import type { Color } from '@shared/clock';

export type ImportSource = 'pgn' | 'chesscom' | 'lichess';

/** A game from outside TaxChess, kept in this browser so its review can be opened again. */
export interface ImportedGame {
  key: string;
  source: ImportSource;
  url: string | null;
  white: { name: string; rating: number | null };
  black: { name: string; rating: number | null };
  result: string;
  date: string | null;
  timeControl: string | null;
  uci: string[];
  san: string[];
  /** The side of the linked account, to show the board from its side. */
  viewerColor?: Color;
  importedAt: string;
}

/** A row of an account's game list: what to show, plus the PGN to review. */
export interface ListedGame {
  key: string;
  source: Exclude<ImportSource, 'pgn'>;
  url: string;
  pgn: string;
  white: { name: string; rating: number | null };
  black: { name: string; rating: number | null };
  result: string;
  endedAt: string;
  timeControl: string;
}

// ---------------------------------------------------------------- PGN

/** Splits a PGN file into games: a new game starts where a tag follows a blank line. */
export function splitPgn(text: string): string[] {
  return text.trim().split(/(?:\r?\n[ \t]*){2,}(?=\[\w+\s+")/).map((part) => part.trim()).filter(Boolean);
}

export interface ParsedPgn {
  game: Omit<ImportedGame, 'key' | 'source' | 'url' | 'importedAt'>;
  /** True when the text held more than one game and only the first was taken. */
  more: boolean;
}

export function parsePgn(text: string): ParsedPgn {
  const games = splitPgn(text);
  if (!games.length) throw new Error('Incolla il PGN di una partita.');
  const chess = new Chess();
  try {
    chess.loadPgn(games[0]);
  } catch (caught) {
    const move = /Invalid move in PGN: (\S+)/.exec(caught instanceof Error ? caught.message : '')?.[1];
    throw new Error(move ? `PGN non valido: la mossa ${move} non è legale.` : 'PGN non valido: controlla intestazioni e mosse.');
  }
  const headers = chess.getHeaders();
  // shortcut: only games from the standard starting position, add FEN support if imports of variants are asked for.
  if (headers.SetUp === '1' || headers.FEN || (headers.Variant && headers.Variant.toLowerCase() !== 'standard')) {
    throw new Error('Solo partite dalla posizione iniziale standard: varianti e posizioni personalizzate non sono supportate.');
  }
  const moves = chess.history({ verbose: true });
  if (!moves.length) throw new Error('La partita non ha mosse.');
  const rating = (value: string | undefined) => (value && /^\d+$/.test(value) ? Number(value) : null);
  const name = (value: string | undefined, fallback: string) => (value && value !== '?' ? value : fallback);
  return {
    more: games.length > 1,
    game: {
      white: { name: name(headers.White, 'Bianco'), rating: rating(headers.WhiteElo) },
      black: { name: name(headers.Black, 'Nero'), rating: rating(headers.BlackElo) },
      result: headers.Result ?? '*',
      date: headers.Date && !headers.Date.includes('?') ? headers.Date : null,
      timeControl: headers.TimeControl && headers.TimeControl !== '-' ? headers.TimeControl : null,
      uci: moves.map((move) => move.lan),
      san: moves.map((move) => move.san),
    },
  };
}

/** A short stable hash, to give a pasted PGN the same key every time. */
export function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

/** Builds the stored game; `key` is left to the caller for games with an id of their own. */
export function importPgn(text: string, source: ImportSource = 'pgn', url: string | null = null, key?: string): { game: ImportedGame; more: boolean } {
  const { game, more } = parsePgn(text);
  return {
    more,
    game: { ...game, source, url, key: key ?? `pgn-${hashOf(`${game.white.name}|${game.black.name}|${game.date}|${game.uci.join(' ')}`)}`, importedAt: new Date().toISOString() },
  };
}

// ---------------------------------------------------------------- Links

export interface ChesscomLink { id: string; daily: boolean; player: string | null }

/** Reads a Chess.com game link; `?username=` (links opened from a player's game list) names whose archive holds it. */
export function parseChesscomLink(text: string): ChesscomLink | null {
  const match = /chess\.com\/(?:[a-z]{2}\/)?(?:game\/(live|daily)\/|live\/game\/|(daily)\/game\/|analysis\/game\/(live|daily)\/|game\/)(\d+)/i.exec(text);
  if (!match) return null;
  const player = /[?&]username=([^&#\s]+)/i.exec(text)?.[1];
  return { id: match[4], daily: (match[1] ?? match[2] ?? match[3])?.toLowerCase() === 'daily', player: player && isUsername(player) ? player : null };
}

export function parseLichessLink(text: string): { id: string; color: Color | null } | null {
  const match = /lichess\.org\/([a-z0-9]{8})(?:[a-z0-9]{4})?(?:\/(white|black))?\/?(?:[?#].*)?$/i.exec(text.trim());
  return match ? { id: match[1], color: (match[2]?.toLowerCase() as Color | undefined) ?? null } : null;
}

export const isUsername = (text: string) => /^[a-z0-9][a-z0-9_-]{1,29}$/i.test(text.trim());

// ---------------------------------------------------------------- API rows

interface ChesscomSide { username: string; rating?: number; result: string }
export interface ChesscomGame {
  url: string; pgn?: string; time_control: string; end_time: number; rules: string;
  white: ChesscomSide; black: ChesscomSide;
}

const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

/** Chess.com rows of one month, newest first; variants and games without a PGN are left out. */
export function mapChesscomMonth(games: ChesscomGame[]): ListedGame[] {
  return games.filter((game) => game.rules === 'chess' && game.pgn).map((game): ListedGame => ({
    key: `chesscom-${/(\d+)$/.exec(game.url)?.[1] ?? hashOf(game.url)}`,
    source: 'chesscom',
    url: game.url,
    pgn: game.pgn!,
    white: { name: game.white.username, rating: game.white.rating ?? null },
    black: { name: game.black.username, rating: game.black.rating ?? null },
    result: game.white.result === 'win' ? '1-0' : game.black.result === 'win' ? '0-1' : DRAWS.has(game.white.result) ? '1/2-1/2' : '*',
    endedAt: new Date(game.end_time * 1000).toISOString(),
    timeControl: game.time_control,
  })).reverse();
}

interface LichessSide { user?: { name: string }; rating?: number; aiLevel?: number }
export interface LichessGame {
  id: string; variant: string; status: string; winner?: Color; createdAt: number; lastMoveAt?: number;
  players: { white: LichessSide; black: LichessSide };
  clock?: { initial: number; increment: number };
  daysPerTurn?: number;
  pgn?: string;
}

const lichessName = (side: LichessSide) => side.user?.name ?? (side.aiLevel ? `Stockfish livello ${side.aiLevel}` : 'Anonimo');
const UNFINISHED = new Set(['created', 'started', 'aborted', 'unknownFinish']);

export function mapLichessGame(game: LichessGame): ListedGame | null {
  if (game.variant !== 'standard' || !game.pgn) return null;
  return {
    key: `lichess-${game.id}`,
    source: 'lichess',
    url: `https://lichess.org/${game.id}`,
    pgn: game.pgn,
    white: { name: lichessName(game.players.white), rating: game.players.white.rating ?? null },
    black: { name: lichessName(game.players.black), rating: game.players.black.rating ?? null },
    result: game.winner === 'white' ? '1-0' : game.winner === 'black' ? '0-1' : UNFINISHED.has(game.status) ? '*' : '1/2-1/2',
    endedAt: new Date(game.lastMoveAt ?? game.createdAt).toISOString(),
    timeControl: game.clock ? `${game.clock.initial}+${game.clock.increment}` : game.daysPerTurn ? `${game.daysPerTurn} g/mossa` : '-',
  };
}

/** Turns a game of the list into the stored game, facing the board towards the linked account. */
export function importListed(row: ListedGame, account: string | null): ImportedGame {
  const { game } = importPgn(row.pgn, row.source, row.url, row.key);
  const me = account?.toLowerCase();
  const viewerColor = me === row.black.name.toLowerCase() ? 'black' : me === row.white.name.toLowerCase() ? 'white' : undefined;
  // The list knows names and ratings even when the PGN of a bot or an anonymous player does not.
  return { ...game, white: row.white, black: row.black, result: row.result, viewerColor };
}

/** "600" → "10 min", "180+2" → "3+2", "1/86400" → "1 g/mossa". */
export function formatTimeControl(value: string | null): string {
  if (!value || value === '-') return '';
  const daily = /^1\/(\d+)$/.exec(value);
  if (daily) return `${Math.round(Number(daily[1]) / 86400)} g/mossa`;
  const match = /^(\d+)(?:\+(\d+))?$/.exec(value);
  if (!match) return value;
  const base = Number(match[1]);
  const minutes = base >= 60 ? `${+(base / 60).toFixed(1)}` : `${base}s`;
  return match[2] && match[2] !== '0' ? `${minutes}+${match[2]}` : base >= 60 ? `${minutes} min` : minutes;
}

// ---------------------------------------------------------------- Browser storage

const IMPORTS_KEY = 'taxchess-imports-v1';
const ACCOUNTS_KEY = 'taxchess-linked-accounts-v1';
export const MAX_IMPORTS = 50;

/** Puts `game` first, drops an older copy and keeps the newest `MAX_IMPORTS`. */
export function addImport(list: ImportedGame[], game: ImportedGame): ImportedGame[] {
  return [game, ...list.filter((item) => item.key !== game.key)].slice(0, MAX_IMPORTS);
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

export const listImports = () => readJson<ImportedGame[]>(IMPORTS_KEY, []);
export const loadImport = (key: string) => listImports().find((game) => game.key === key) ?? null;
export function saveImport(game: ImportedGame) {
  localStorage.setItem(IMPORTS_KEY, JSON.stringify(addImport(listImports(), game)));
}
export function removeImport(key: string) {
  localStorage.setItem(IMPORTS_KEY, JSON.stringify(listImports().filter((game) => game.key !== key)));
}

export type LinkedAccounts = Partial<Record<'chesscom' | 'lichess', string>>;
export const loadAccounts = () => readJson<LinkedAccounts>(ACCOUNTS_KEY, {});
export function saveAccounts(accounts: LinkedAccounts) {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

// ---------------------------------------------------------------- Network

async function request(url: string, accept: string, missing: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { Accept: accept } });
  } catch {
    throw new Error('Rete non raggiungibile: controlla la connessione.');
  }
  if (response.status === 404) throw new Error(missing);
  if (response.status === 429) throw new Error('Troppe richieste: riprova tra un minuto.');
  if (!response.ok) throw new Error(`Il sito ha risposto con un errore (${response.status}). Riprova più tardi.`);
  return response;
}

/** The monthly archive URLs of a Chess.com player, newest first. */
export async function chesscomArchives(username: string): Promise<string[]> {
  const response = await request(`https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/games/archives`, 'application/json', `Su Chess.com non esiste l'utente ${username}.`);
  return (((await response.json()) as { archives?: string[] }).archives ?? []).slice().reverse();
}

const MISSING_MONTH = 'Mese non trovato su Chess.com.';

export async function chesscomMonth(archive: string): Promise<ListedGame[]> {
  let response: Response;
  try {
    response = await request(archive, 'application/json', MISSING_MONTH);
  } catch (caught) {
    // Chess.com can list a month whose archive answers 404 (seen on magnuscarlsen, 2026/12): it holds no games we can read.
    if (caught instanceof Error && caught.message === MISSING_MONTH) return [];
    throw caught;
  }
  return mapChesscomMonth(((await response.json()) as { games?: ChesscomGame[] }).games ?? []);
}

const liveIds = (month: ListedGame[]) => month.filter((game) => game.url.includes('/live/')).map((game) => Number(game.key.slice('chesscom-'.length)));

/**
 * Chess.com has no public "PGN of a game" endpoint: the game is looked for in a player's monthly archives.
 * Live ids grow over time, so a live game is found by halving the months, from the newest.
 */
export async function findChesscomGame(link: Pick<ChesscomLink, 'id' | 'daily'>, username: string): Promise<ListedGame | null> {
  const archives = (await chesscomArchives(username)).reverse();
  const key = `chesscom-${link.id}`;
  const read = async (archive: string | undefined) => (archive ? (await chesscomMonth(archive)).find((game) => game.key === key) : undefined);
  if (link.daily) {
    // shortcut: daily ids follow a game's start, and a daily game can last months, so the last 24 months are read one by one.
    for (const archive of archives.slice(-24).reverse()) {
      const found = await read(archive);
      if (found) return found;
    }
    return null;
  }
  const id = Number(link.id);
  let low = 0;
  let high = archives.length - 1;
  let mid = high; // newest month first: most pasted links are recent games
  while (low <= high) {
    const month = await chesscomMonth(archives[mid]);
    const found = month.find((game) => game.key === key);
    if (found) return found;
    const ids = liveIds(month);
    if (!ids.length) { archives.splice(mid, 1); high--; }
    else if (id < Math.min(...ids)) high = mid - 1;
    else if (id > Math.max(...ids)) low = mid + 1;
    // Inside this month's ids: archives go by end time, so a game across midnight can sit in the month next to it.
    else return (await read(archives[mid - 1])) ?? (await read(archives[mid + 1])) ?? null;
    mid = Math.floor((low + high) / 2);
  }
  return null;
}

const LICHESS_PAGE = 30;

/** One page of a Lichess player's games, newest first; `next` is the cursor of the following page, null at the end. */
export async function lichessGames(username: string, until?: number): Promise<{ games: ListedGame[]; next: number | null }> {
  const query = new URLSearchParams({ max: String(LICHESS_PAGE), pgnInJson: 'true', opening: 'false', clocks: 'false', evals: 'false' });
  if (until) query.set('until', String(until));
  const response = await request(`https://lichess.org/api/games/user/${encodeURIComponent(username)}?${query}`, 'application/x-ndjson', `Su Lichess non esiste l'utente ${username}.`);
  const raw = (await response.text()).split('\n').filter(Boolean).map((line) => JSON.parse(line) as LichessGame);
  return {
    games: raw.map(mapLichessGame).filter((game): game is ListedGame => game !== null),
    next: raw.length < LICHESS_PAGE ? null : Math.min(...raw.map((game) => game.createdAt)) - 1,
  };
}

export async function lichessGame(id: string): Promise<ListedGame> {
  const response = await request(`https://lichess.org/game/export/${id}?pgnInJson=true&clocks=false&evals=false`, 'application/json', 'Partita Lichess non trovata.');
  const game = mapLichessGame((await response.json()) as LichessGame);
  if (!game) throw new Error('Su Lichess questa è una variante: si possono rivedere solo partite standard.');
  return game;
}
