import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Mark } from '@/chess/BoardMarks';
import { useSettings } from '@/lib/settings';
import { playMove } from '@/lib/sound';
import { legalDests } from '@shared/game-rules';
import { fromUci, judgeMove, type Puzzle } from '@shared/puzzles';

export type PuzzleStatus = 'loading' | 'playing' | 'solved' | 'failed';

/** The position before the opponent's move, with the player to move: what the board shows when playing blind. */
function beforeReply(fen: string) {
  const fields = fen.split(' ');
  fields[1] = fields[1] === 'w' ? 'b' : 'w';
  fields[3] = '-';
  return fields.join(' ');
}

/**
 * Plays one puzzle on the board: the opponent's moves come by themselves, the player's are checked as they land.
 * `onFinish` is called once, at the first wrong move or when the puzzle is solved.
 * `blind`: the opponent's moves are only written (`heard`), the board stays on the position before them until the end.
 * `retry`: a wrong move is taken back without showing the answer, and the player tries again or gives up (`giveUp`) to see it.
 */
export function usePuzzle(puzzle: Puzzle | null, onFinish: (solved: boolean) => void, replyMs = 450, blind = false, retry = false) {
  const { settings } = useSettings();
  const [fen, setFen] = useState(puzzle?.fen ?? new Chess().fen());
  const [step, setStep] = useState(0);
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [status, setStatus] = useState<PuzzleStatus>('loading');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  const [heard, setHeard] = useState<string[]>([]);
  const [missed, setMissed] = useState(false);
  // A wrong move on the board for a moment, before it is taken back: no moves meanwhile.
  const [pause, setPause] = useState(false);
  const reported = useRef(false);
  const finish = useRef(onFinish);
  finish.current = onFinish;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // Pending replies and resets, dropped when the puzzle changes so they never land on the next one.
  const timers = useRef<number[]>([]);
  const later = useCallback((run: () => void, ms: number) => { timers.current.push(window.setTimeout(run, ms)); }, []);
  const clear = useCallback(() => { timers.current.forEach((id) => window.clearTimeout(id)); timers.current = []; }, []);
  // Puzzles expect the exact promotion, so the picker always shows (premoves would promote to a queen).
  const puzzleSettings = useMemo(() => ({ ...settings, autoQueen: false, premoves: false }), [settings]);

  const play = useCallback((from: string, uci: string) => {
    const chess = new Chess(from);
    const move = chess.move(fromUci(uci));
    void playMove(move.san, settingsRef.current);
    setFen(chess.fen());
    setLastMove([move.from, move.to]);
    return chess.fen();
  }, []);

  // The opponent's move: on the board, or only in words when blind.
  const reply = useCallback((from: string, uci: string) => {
    const after = play(from, uci);
    if (blind) {
      setShown(beforeReply(from));
      setHeard((current) => [...current, new Chess(from).move(fromUci(uci)).san]);
      setLastMove(null);
    }
    return after;
  }, [play, blind]);

  // A new puzzle: show its position, then the opponent's first move.
  useEffect(() => {
    clear();
    if (!puzzle) { setStatus('loading'); return clear; }
    setFen(puzzle.fen);
    setLastMove(null);
    setMarks([]);
    setShown(null);
    setHeard([]);
    setStep(0);
    setMissed(false);
    setPause(false);
    reported.current = false;
    setStatus('loading');
    later(() => { reply(puzzle.fen, puzzle.moves[0]); setStep(1); setStatus('playing'); }, replyMs);
    return clear;
  }, [puzzle, reply, later, clear, replyMs]);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const display = useMemo(() => (shown ? new Chess(shown) : chess), [shown, chess]);
  const playerColor = puzzle ? (puzzle.fen.split(' ')[1] === 'w' ? 'black' : 'white') : 'white';
  const myTurn = status === 'playing' && !pause && step % 2 === 1 && (chess.turn() === 'w') === (playerColor === 'white');
  const dests = useMemo(() => (myTurn ? legalDests(chess) : null), [chess, myTurn]);

  const onMove = useCallback((from: string, to: string, promotion?: string) => {
    if (!puzzle || !myTurn) return;
    const uci = `${from}${to}${promotion ?? ''}`;
    const verdict = judgeMove(puzzle, step, uci);
    if (verdict === 'wrong' && retry) {
      const before = fen;
      const hidden = shown;
      setShown(null);
      play(before, uci);
      setPause(true);
      setMarks([{ orig: to, color: 'red' }]);
      later(() => { setFen(before); setShown(hidden); setLastMove(null); setMarks([]); setPause(false); }, 600);
      setMissed(true);
      if (!reported.current) { reported.current = true; finish.current(false); }
      return;
    }
    if (verdict === 'wrong') {
      const before = fen;
      const expected = fromUci(puzzle.moves[step]);
      setShown(null);
      play(before, uci);
      setStatus('failed');
      setMarks([{ orig: to, color: 'red' }]);
      // Back to the position before the mistake, with the right move shown.
      later(() => { setFen(before); setLastMove(null); setMarks([{ orig: expected.from, dest: expected.to, color: 'green' }]); }, 600);
      reported.current = true;
      finish.current(false);
      return;
    }
    setShown(null);
    const after = play(fen, uci);
    if (verdict === 'solved') {
      setStatus('solved');
      setMarks([{ orig: to, color: 'green' }]);
      if (!reported.current) { reported.current = true; finish.current(true); }
      return;
    }
    setStep(step + 2);
    later(() => reply(after, puzzle.moves[step + 1]), replyMs);
  }, [puzzle, myTurn, step, fen, shown, retry, play, reply, later, replyMs]);

  /** Shows the solution: the rest of the line plays by itself, each move with its arrow. Counts as a miss. */
  const giveUp = useCallback(() => {
    if (!puzzle || status !== 'playing' || pause) return;
    clear();
    if (!reported.current) { reported.current = true; finish.current(false); }
    setStatus('failed');
    setShown(null);
    // On the player's turn the line goes on from `step`; while the opponent's reply is pending, from the move before.
    const playerToMove = (chess.turn() === 'w') === (playerColor === 'white');
    let position = fen;
    puzzle.moves.slice(playerToMove ? step : step - 1).forEach((uci, index) => {
      later(() => {
        const move = fromUci(uci);
        position = play(position, uci);
        setMarks([{ orig: move.from, dest: move.to, color: 'green' }]);
      }, 250 + index * 700);
    });
  }, [puzzle, status, pause, clear, chess, playerColor, fen, step, play, later]);

  return { chess: display, heard, lastMove, dests, onMove, status, marks, missed, giveUp, playerColor: playerColor as 'white' | 'black', settings: puzzleSettings };
}
