import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { Mark } from '@/chess/BoardMarks';
import { useSettings } from '@/lib/settings';
import { playMove } from '@/lib/sound';
import { legalDests } from '@shared/game-rules';
import { fromUci, judgeMove, type Puzzle } from '@shared/puzzles';

export type PuzzleStatus = 'loading' | 'playing' | 'solved' | 'failed';

/**
 * Plays one puzzle on the board: the opponent's moves come by themselves, the player's are checked as they land.
 * `onFinish` is called once, at the first wrong move or when the puzzle is solved.
 */
export function usePuzzle(puzzle: Puzzle | null, onFinish: (solved: boolean) => void, replyMs = 450) {
  const { settings } = useSettings();
  const [fen, setFen] = useState(puzzle?.fen ?? new Chess().fen());
  const [step, setStep] = useState(0);
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [status, setStatus] = useState<PuzzleStatus>('loading');
  const [marks, setMarks] = useState<Mark[]>([]);
  const finish = useRef(onFinish);
  finish.current = onFinish;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // Pending replies and resets, dropped when the puzzle changes so they never land on the next one.
  const timers = useRef<number[]>([]);
  const later = useCallback((run: () => void, ms: number) => { timers.current.push(window.setTimeout(run, ms)); }, []);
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

  // A new puzzle: show its position, then the opponent's first move.
  useEffect(() => {
    const clear = () => { timers.current.forEach((id) => window.clearTimeout(id)); timers.current = []; };
    clear();
    if (!puzzle) { setStatus('loading'); return clear; }
    setFen(puzzle.fen);
    setLastMove(null);
    setMarks([]);
    setStep(0);
    setStatus('loading');
    later(() => { play(puzzle.fen, puzzle.moves[0]); setStep(1); setStatus('playing'); }, replyMs);
    return clear;
  }, [puzzle, play, later, replyMs]);

  const chess = useMemo(() => new Chess(fen), [fen]);
  const playerColor = puzzle ? (puzzle.fen.split(' ')[1] === 'w' ? 'black' : 'white') : 'white';
  const myTurn = status === 'playing' && step % 2 === 1 && (chess.turn() === 'w') === (playerColor === 'white');
  const dests = useMemo(() => (myTurn ? legalDests(chess) : null), [chess, myTurn]);

  const onMove = useCallback((from: string, to: string, promotion?: string) => {
    if (!puzzle || !myTurn) return;
    const uci = `${from}${to}${promotion ?? ''}`;
    const verdict = judgeMove(puzzle, step, uci);
    if (verdict === 'wrong') {
      const before = fen;
      const expected = fromUci(puzzle.moves[step]);
      play(before, uci);
      setStatus('failed');
      setMarks([{ orig: to, color: 'red' }]);
      // Back to the position before the mistake, with the right move shown.
      later(() => { setFen(before); setLastMove(null); setMarks([{ orig: expected.from, dest: expected.to, color: 'green' }]); }, 600);
      finish.current(false);
      return;
    }
    const after = play(fen, uci);
    if (verdict === 'solved') {
      setStatus('solved');
      setMarks([{ orig: to, color: 'green' }]);
      finish.current(true);
      return;
    }
    setStep(step + 2);
    later(() => play(after, puzzle.moves[step + 1]), replyMs);
  }, [puzzle, myTurn, step, fen, play, later, replyMs]);

  return { chess, lastMove, dests, onMove, status, marks, playerColor: playerColor as 'white' | 'black', settings: puzzleSettings };
}
