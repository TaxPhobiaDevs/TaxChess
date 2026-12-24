import { describe, expect, it } from 'vitest';
import { expectedPoints, reviewGame, winPercent } from '../src/chess/review.js';
import { reviewGameClassic } from '../src/chess/review-classic.js';
import { analysisStrength, ENGINE_VERSION, type SearchResult } from './analysis.js';

const result = (cp: number, best: string | null = null): SearchResult => ({ best, lines: [{ multipv: 1, depth: 10, score: { cp }, pv: [] }] });

describe('review', () => {
  it('maps equal positions to 50%', () => {
    expect(winPercent({ cp: 0 })).toBeCloseTo(50, 5);
    expect(winPercent({ mate: 3 })).toBeGreaterThan(99);
    expect(winPercent({ mate: -3 })).toBeLessThan(1);
  });
  it('flags a blunder by White and credits Black\'s best reply', () => {
    // White plays f2f3?? dropping from +0.3 to -4, Black then plays the engine move.
    const review = reviewGame(['f2f3', 'e7e5'], [result(30, 'e2e4'), result(-400, 'e7e5'), result(-410)]);
    expect(review.classes).toEqual(['blunder', 'best']);
    expect(review.accuracy.white).toBeLessThan(review.accuracy.black);
    // Like Chess.com, accuracy ignores the ratings, and one blunder in one move sinks it.
    const rated = reviewGame(['f2f3', 'e7e5'], [result(30, 'e2e4'), result(-400, 'e7e5'), result(-410)], {}, { white: 800, black: 2400 });
    expect(rated.accuracy).toEqual(review.accuracy);
    expect(review.accuracy.black).toBe(100);
    expect(review.accuracy.white).toBeLessThan(5);
  });
  it('does not punish a move that keeps the evaluation', () => {
    const review = reviewGame(['e2e4'], [result(30, 'd2d4'), result(20)]);
    expect(review.classes).toEqual(['excellent']);
  });
  it('tells a missed chance from a mistake', () => {
    // Black blunders with f6 and g5, White ignores the mate on h5.
    const uci = ['e2e4', 'f7f6', 'd2d4', 'g7g5', 'a2a3'];
    const review = reviewGame(uci, [result(30), result(30), result(90), result(90), { best: 'd1h5', lines: [{ multipv: 1, depth: 10, score: { mate: 1 }, pv: [] }] }, result(90)]);
    expect(review.classes.slice(3)).toEqual(['blunder', 'miss']);
  });
  it('calls a sound piece sacrifice brilliant', () => {
    // Legal's mate: Nxe5 leaves the queen on d1 to the bishop.
    const uci = ['e2e4', 'e7e5', 'g1f3', 'd7d6', 'f1c4', 'c8g4', 'b1c3', 'g7g6', 'f3e5'];
    const review = reviewGame(uci, [...uci.slice(0, 8).map(() => result(60)), result(200, 'f3e5'), result(200)]);
    expect(review.classes.at(-1)).toBe('brilliant');
  });
  it('calls walking into mate in one a blunder, even in a lost game or in the book', () => {
    const mated = (mate: number): SearchResult => ({ best: null, lines: [{ multipv: 1, depth: 10, score: { mate }, pv: [] }] });
    const fool = ['f2f3', 'e7e5', 'g2g4'];
    expect(reviewGame(fool, [result(0), result(-50), result(-60), mated(-1)]).classes[2]).toBe('blunder');
    expect(reviewGame(fool, [result(0), result(-1400), result(-1450), mated(-1)]).classes[2]).toBe('blunder');
    const book = { 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b': '', 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w': '', 'rnbqkbnr/pppppppp/8/8/8/5P2/PPPPP1PP/RNBQKBNR b': '' };
    expect(reviewGame(fool, [result(0), result(-50), result(-60), mated(-1)], book).classes).toEqual(['book', 'book', 'blunder']);
  });
  it('does not call an even trade or a piece lost anyway brilliant', () => {
    // Bxc6 gives a bishop for a knight.
    const trade = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5c6'];
    expect(reviewGame(trade, [...trade.slice(1).map(() => result(60)), result(60, 'b5c6'), result(60)]).classes.at(-1)).toBe('best');
    // The pawn on d4 forks the bishop and the knight: one falls whatever White plays.
    const fork = ['d2d3', 'd7d5', 'c1e3', 'e7e5', 'b1c3', 'd5d4', 'h2h3'];
    expect(reviewGame(fork, [...fork.slice(1).map(() => result(60)), result(60, 'h2h3'), result(60)]).classes.at(-1)).toBe('best');
  });
  it('flags engine-like play only with enough moves out of the book', () => {
    const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    const game = (rounds: number) => Array.from({ length: rounds }, () => shuffle).flat();
    const flat = (uci: string[]) => [...uci, null].map((best) => result(0, best));
    expect(reviewGame(game(5), flat(game(5))).suspicious).toEqual({ white: true, black: true });
    expect(reviewGame(game(4), flat(game(4))).suspicious).toEqual({ white: false, black: false });
  });
  it('weighs an advantage by rating: Lichess curve at 1500, steeper for strong players', () => {
    expect(expectedPoints({ cp: 300 }, 1500)).toBeCloseTo(winPercent({ cp: 300 }), 5);
    expect(expectedPoints({ cp: 300 }, 2200)).toBeGreaterThan(expectedPoints({ cp: 300 }, 1500));
    expect(expectedPoints({ cp: 300 }, 800)).toBeLessThan(expectedPoints({ cp: 300 }, 1500));
    expect(expectedPoints({ cp: 300 }, null)).toBeCloseTo(winPercent({ cp: 300 }), 5);
  });
  it('judges the same drop harder for a strong player', () => {
    // From +3.0 the two ratings straddle the blunder cutoff. Losing +4 crosses it for both.
    const drop = (rating: number, cp = 300) => reviewGame(['f2f3'], [result(cp, 'e2e4'), result(0)], {}, { white: rating }).classes[0];
    expect(drop(800, 400)).toBe('blunder');
    expect(drop(800)).toBe('mistake');
    expect(drop(2200)).toBe('blunder');
  });
  it('marks the only legal move as forced and leaves it out of the counts', () => {
    // After Qh5+ only g6 stops the check.
    const uci = ['e2e4', 'f7f5', 'd1h5', 'g7g6'];
    const review = reviewGame(uci, [...uci.map(() => result(0)), result(0)]);
    expect(review.classes[3]).toBe('forced');
    expect(review.losses[3]).toBe(0);
    expect(review.counts.black.forced).toBe(0);
  });
  it('calls a move great when only it keeps the win', () => {
    const lines = (best: number, second: number): SearchResult => ({ best: 'e2e4', lines: [{ multipv: 1, depth: 10, score: { cp: best }, pv: [] }, { multipv: 2, depth: 10, score: { cp: second }, pv: [] }] });
    // +3 against +1.45: winning against equal, a gap the classic model found too small.
    const positions = [lines(300, 145), result(300)];
    expect(reviewGame(['e2e4'], positions).classes[0]).toBe('great');
    expect(reviewGameClassic(['e2e4'], positions).classes[0]).toBe('best');
  });
  it('tells a great move from a routine capture', () => {
    const lines = (best: string, first: number, second: number): SearchResult => ({ best, lines: [{ multipv: 1, depth: 10, score: { cp: first }, pv: [] }, { multipv: 2, depth: 10, score: { cp: second }, pv: [] }] });
    // Gap of about 11 points: enough for a quiet move, not for a capture.
    const quiet = reviewGame(['e2e4'], [lines('e2e4', 30, -90), result(30)]);
    expect(quiet.classes).toEqual(['great']);
    const uci = ['e2e4', 'd7d5', 'e4d5'];
    const capture = reviewGame(uci, [result(0), result(0), lines('e4d5', 30, -90), result(30)]);
    expect(capture.classes[2]).toBe('best');
  });
  it('lets theory run past the last named position', () => {
    const uci = ['e2e4', 'e7e5', 'g1f3', 'b8c6'];
    const book = { 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b': 'King\'s pawn' };
    const positions = [...uci.map(() => result(30)), result(30)];
    expect(reviewGame(uci, positions, book).classes).toEqual(['book', 'book', 'book', 'book']);
    // A clear loss ends it for good.
    const slip = [result(30), result(30), result(30), result(-100), result(-100)];
    expect(reviewGame(uci, slip, book).classes.slice(2)).not.toContain('book');
  });
  it('calls a slightly worse move that sets up a mate threat tricky', () => {
    // Qh5 threatens Qxf7#, while the engine prefers the quiet Nf3.
    const uci = ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5'];
    const review = reviewGame(uci, [...uci.slice(0, 4).map(() => result(30)), result(30, 'g1f3'), result(-20)]);
    expect(review.classes.at(-1)).toBe('tricky');
    // A knight fork is a threat too: Nc7+ hits the king and the rook on a8.
    const fork = ['b1c3', 'e7e5', 'c3b5', 'g8f6', 'b5c7'];
    const forked = reviewGame(fork, [...fork.slice(0, 4).map(() => result(30)), result(30, 'e2e4'), result(-20)]);
    expect(forked.classes.at(-1)).toBe('tricky');
    // A shared analysis with an illegal engine move must not break the review.
    const broken = reviewGame(uci, [...uci.slice(0, 4).map(() => result(30)), result(30, 'h1h8'), result(-20)]);
    expect(broken.classes.at(-1)).toBe('tricky');
    // A knight hitting two loose pawns is no fork: Nd4 eyes b5 and f5.
    const pawns = ['g1f3', 'b7b5', 'e2e3', 'f7f5', 'f3d4'];
    const quiet = reviewGame(pawns, [...pawns.slice(0, 4).map(() => result(30)), result(30, 'e2e4'), result(0)]);
    expect(quiet.classes.at(-1)).not.toBe('tricky');
  });
  it('ranks analyses by depth, with a bonus for the full engine', () => {
    const strength = (engine: 'lite' | 'full', depth: number) => analysisStrength({ engine, depth, version: ENGINE_VERSION });
    expect(strength('full', 20)).toBeGreaterThan(strength('lite', 22));
    expect(strength('lite', 24)).toBeGreaterThan(strength('full', 12));
  });
});
