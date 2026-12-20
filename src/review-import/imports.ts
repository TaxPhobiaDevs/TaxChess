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

export function parseChesscomLink(text: string): string | null {
  return /chess\.com\/(?:[a-z]{2}\/)?(?:game\/(?:live|daily)\/|live\/game\/|daily\/game\/|analysis\/game\/(?:live|daily)\/|game\/)(\d+)/i.exec(text)?.[1] ?? null;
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

export async function chesscomMonth(archive: string): Promise<ListedGame[]> {
  const response = await request(archive, 'application/json', 'Mese non trovato su Chess.com.');
  return mapChesscomMonth(((await response.json()) as { games?: ChesscomGame[] }).games ?? []);
}

/** Chess.com has no public "PGN of a game" endpoint: the game is looked for in its players' recent months. */
const liveId = (game: ListedGame) => (game.url.includes('/live/') ? Number(game.key.slice('chesscom-'.length)) : NaN);

/** Whether a month without the game proves it is not in older months: live ids grow over time, so a live game older than it ends the search. */
export const passedLiveGame = (id: string, month: ListedGame[]) => month.some((game) => liveId(game) < Number(id));

export async function findChesscomGame(id: string, username: string, months = 12): Promise<ListedGame | null> {
  let passed = false;
  for (const archive of (await chesscomArchives(username)).slice(0, months)) {
    const month = await chesscomMonth(archive);
    const found = month.find((game) => game.key === `chesscom-${id}`);
    if (found) return found;
    // One more month after the stop: archives go by end date, so a game across midnight can sit in the month before.
    // shortcut: daily ids are a separate, much smaller sequence, so a daily link never stops early and reads every month.
    if (passed) return null;
    passed = passedLiveGame(id, month);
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
