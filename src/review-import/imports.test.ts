import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addImport, formatTimeControl, importListed, importPgn, isUsername, mapChesscomMonth, mapLichessGame, MAX_IMPORTS,
  parseChesscomLink, parseLichessLink, parsePgn, findChesscomGame, type ChesscomGame, type ImportedGame, type LichessGame,
} from './imports';

const SCHOLAR = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2024.03.05"]
[White "alice"]
[Black "bob"]
[Result "1-0"]
[WhiteElo "1500"]
[BlackElo "1420"]
[TimeControl "180+2"]

1. e4 {[%clk 0:03:00]} e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0`;

describe('parsePgn', () => {
  it('reads moves and headers', () => {
    const { game, more } = parsePgn(SCHOLAR);
    expect(more).toBe(false);
    expect(game.uci).toEqual(['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7']);
    expect(game.san.at(-1)).toBe('Qxf7#');
    expect(game.white).toEqual({ name: 'alice', rating: 1500 });
    expect(game.black).toEqual({ name: 'bob', rating: 1420 });
    expect(game).toMatchObject({ result: '1-0', date: '2024.03.05', timeControl: '180+2' });
  });

  it('takes the first game of many', () => {
    const { game, more } = parsePgn(`${SCHOLAR}\n\n[Event "Second"]\n[White "c"]\n[Black "d"]\n\n1. d4 d5 *`);
    expect(more).toBe(true);
    expect(game.white.name).toBe('alice');
  });

  it('reads bare movetext', () => {
    expect(parsePgn('1. d4 d5 2. c4').game).toMatchObject({ uci: ['d2d4', 'd7d5', 'c2c4'], white: { name: 'Bianco', rating: null } });
  });

  it('names the illegal move', () => {
    expect(() => parsePgn('1. e4 e5 2. Ke3 Nf9')).toThrow(/non valido/);
  });

  it('refuses empty text, games without moves and custom positions', () => {
    expect(() => parsePgn('  ')).toThrow(/Incolla/);
    expect(() => parsePgn('[White "a"]\n[Black "b"]\n\n*')).toThrow(/mosse/);
    expect(() => parsePgn('[SetUp "1"]\n[FEN "8/8/8/8/8/8/8/K6k w - - 0 1"]\n\n1. Kb1 *')).toThrow(/standard/);
  });

  it('gives a pasted game the same key every time', () => {
    expect(importPgn(SCHOLAR).game.key).toBe(importPgn(`  ${SCHOLAR}\n`).game.key);
    expect(importPgn(SCHOLAR).game.key).not.toBe(importPgn('1. d4 d5').game.key);
  });
});

describe('links', () => {
  it('reads Chess.com game links', () => {
    const id = (link: string) => parseChesscomLink(link)?.id ?? null;
    expect(id('https://www.chess.com/game/live/123456789')).toBe('123456789');
    expect(id('chess.com/live/game/42')).toBe('42');
    expect(id('https://www.chess.com/it/game/live/77')).toBe('77');
    expect(id('https://www.chess.com/analysis/game/live/55?tab=review')).toBe('55');
    expect(parseChesscomLink('https://www.chess.com/game/daily/987?move=3')).toEqual({ id: '987', daily: true, player: null });
    expect(parseChesscomLink('chess.com/daily/game/12')?.daily).toBe(true);
    expect(parseChesscomLink('https://www.chess.com/member/alice')).toBeNull();
  });

  it('reads the player named in a Chess.com link', () => {
    expect(parseChesscomLink('https://www.chess.com/game/live/190077965778?username=magnuscarlsen'))
      .toEqual({ id: '190077965778', daily: false, player: 'magnuscarlsen' });
    expect(parseChesscomLink('https://www.chess.com/game/live/1?move=4&username=Hikaru#x')?.player).toBe('Hikaru');
    expect(parseChesscomLink('https://www.chess.com/game/live/1?username=%3Cscript')?.player).toBeNull();
  });

  it('reads Lichess game links', () => {
    expect(parseLichessLink('https://lichess.org/AbCd1234')).toEqual({ id: 'AbCd1234', color: null });
    expect(parseLichessLink('https://lichess.org/AbCd1234wxyz')).toEqual({ id: 'AbCd1234', color: null });
    expect(parseLichessLink('lichess.org/AbCd1234/black#32')).toEqual({ id: 'AbCd1234', color: 'black' });
    expect(parseLichessLink('https://lichess.org/@/alice')).toBeNull();
    expect(parseLichessLink('https://lichess.org/study/AbCd1234')).toBeNull();
  });

  it('tells a username from a link', () => {
    expect(isUsername('Magnus_Carlsen')).toBe(true);
    expect(isUsername('https://lichess.org/AbCd1234')).toBe(false);
    expect(isUsername('a')).toBe(false);
  });
});

describe('API rows', () => {
  const side = (username: string, result: string) => ({ username, rating: 1200, result });
  const chesscom = (id: number, rules = 'chess', white = 'win', black = 'checkmated'): ChesscomGame => ({
    url: `https://www.chess.com/game/live/${id}`, pgn: SCHOLAR, time_control: '600', end_time: 1700000000 + id, rules,
    white: side('alice', white), black: side('Bob', black),
  });

  it('maps a Chess.com month, newest first, without variants', () => {
    const rows = mapChesscomMonth([chesscom(1), chesscom(2, 'chess960'), chesscom(3, 'chess', 'agreed', 'agreed'), chesscom(4, 'chess', 'resigned', 'win')]);
    expect(rows.map((row) => row.key)).toEqual(['chesscom-4', 'chesscom-3', 'chesscom-1']);
    expect(rows.map((row) => row.result)).toEqual(['0-1', '1/2-1/2', '1-0']);
    expect(rows[0]).toMatchObject({ source: 'chesscom', timeControl: '600', white: { name: 'alice', rating: 1200 } });
  });

  it('maps a Lichess row', () => {
    const game: LichessGame = {
      id: 'AbCd1234', variant: 'standard', status: 'mate', winner: 'black', createdAt: 1, lastMoveAt: 2,
      players: { white: { aiLevel: 3 }, black: { user: { name: 'Carol' }, rating: 1800 } }, clock: { initial: 300, increment: 3 }, pgn: SCHOLAR,
    };
    expect(mapLichessGame(game)).toMatchObject({
      key: 'lichess-AbCd1234', url: 'https://lichess.org/AbCd1234', result: '0-1', timeControl: '300+3',
      white: { name: 'Stockfish livello 3', rating: null }, black: { name: 'Carol', rating: 1800 },
    });
    expect(mapLichessGame({ ...game, winner: undefined, status: 'draw' })?.result).toBe('1/2-1/2');
    expect(mapLichessGame({ ...game, variant: 'chess960' })).toBeNull();
  });

  it('faces the board towards the linked account', () => {
    const [row] = mapChesscomMonth([chesscom(9)]);
    expect(importListed(row, 'bob')).toMatchObject({ key: 'chesscom-9', source: 'chesscom', viewerColor: 'black', black: { name: 'Bob' } });
    expect(importListed(row, null).viewerColor).toBeUndefined();
  });
});

describe('store', () => {
  const game = (key: string) => ({ key }) as ImportedGame;

  it('keeps the newest games, once each', () => {
    let list: ImportedGame[] = [];
    for (let i = 0; i < MAX_IMPORTS + 5; i++) list = addImport(list, game(`g${i}`));
    expect(list).toHaveLength(MAX_IMPORTS);
    expect(list[0].key).toBe(`g${MAX_IMPORTS + 4}`);
    list = addImport(list, game('g10'));
    expect(list[0].key).toBe('g10');
    expect(list.filter((item) => item.key === 'g10')).toHaveLength(1);
  });
});

describe('formatTimeControl', () => {
  it('reads both sites', () => {
    expect(formatTimeControl('600')).toBe('10 min');
    expect(formatTimeControl('180+2')).toBe('3+2');
    expect(formatTimeControl('1/86400')).toBe('1 g/mossa');
    expect(formatTimeControl('30')).toBe('30s');
    expect(formatTimeControl(null)).toBe('');
  });
});

describe('findChesscomGame', () => {
  afterEach(() => vi.unstubAllGlobals());
  const game = (id: number, kind = 'live'): ChesscomGame => ({
    url: `https://www.chess.com/game/${kind}/${id}`, pgn: '1. e4 e5', time_control: '60', end_time: id, rules: 'chess',
    white: { username: 'a', result: 'win' }, black: { username: 'b', result: 'resigned' },
  });
  // 24 months, oldest first, ten live games each: month m holds live ids m*100 .. m*100+9; month 5 has only daily games.
  const months = Array.from({ length: 24 }, (_, m) => (m === 5 ? [game(m, 'daily')] : Array.from({ length: 10 }, (_, i) => game(m * 100 + i))));
  const read: string[] = [];
  const stub = () => {
    read.length = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      read.push(url);
      const body = url.endsWith('/archives') ? { archives: months.map((_, m) => `month/${m}`) } : { games: months[Number(url.split('/').pop())] };
      return new Response(JSON.stringify(body));
    });
  };

  it('finds an old live game by halving the months', async () => {
    stub();
    expect((await findChesscomGame({ id: '304', daily: false }, 'a'))?.key).toBe('chesscom-304');
    expect(read.length).toBeLessThanOrEqual(8); // month by month it would be 22
    stub();
    expect((await findChesscomGame({ id: '2305', daily: false }, 'a'))?.key).toBe('chesscom-2305');
    expect(read).toHaveLength(2);
  });

  it('stops when the game is not there', async () => {
    stub();
    expect(await findChesscomGame({ id: '350', daily: false }, 'a')).toBeNull();
    expect(read.length).toBeLessThanOrEqual(9);
    stub();
    expect(await findChesscomGame({ id: '99999', daily: false }, 'a')).toBeNull();
    expect(read).toHaveLength(2);
  });

  it('skips a listed month that answers 404', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('/archives')) return new Response(JSON.stringify({ archives: ['month/0', 'month/1', 'month/missing'] }));
      if (url.endsWith('/missing')) return new Response('', { status: 404 });
      return new Response(JSON.stringify({ games: months[Number(url.split('/').pop())] }));
    });
    expect((await findChesscomGame({ id: '104', daily: false }, 'a'))?.key).toBe('chesscom-104');
  });

  it('reads daily games month by month', async () => {
    stub();
    expect((await findChesscomGame({ id: '5', daily: true }, 'a'))?.key).toBe('chesscom-5');
  });
});
