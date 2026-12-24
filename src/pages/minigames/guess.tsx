import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import { useDocumentTitle } from '@/lib/hooks';
import { Spinner } from '@/ui/common';
import { Scene } from '@/ui/Sprite';
import { IconNext, IconRestart } from '@/ui/icons';

// The files are 50-260 KB: loaded once per visit, then kept in memory.
const files = new Map<string, Promise<unknown[]>>();

export function loadGuessData<T>(name: 'elo' | 'move' | 'eval' | 'openings'): Promise<T[]> {
  if (!files.has(name)) {
    const loading = fetch(`/minigames/${name}.json`).then((response) => {
      if (!response.ok) throw new Error('Dati non disponibili, riprova.');
      return response.json() as Promise<unknown[]>;
    });
    loading.catch(() => files.delete(name));
    files.set(name, loading);
  }
  return files.get(name)! as Promise<T[]>;
}

export const randomOf = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

export interface Ply { fen: string; san: string; from: string; to: string }
/** Every position of a game in SAN; index 0 is the start. */
export function replay(san: string[], start?: string): Ply[] {
  const chess = new Chess(start);
  const plies: Ply[] = [{ fen: chess.fen(), san: '', from: '', to: '' }];
  for (const text of san) {
    const move = chess.move(text);
    plies.push({ fen: chess.fen(), san: move.san, from: move.from, to: move.to });
  }
  return plies;
}

/**
 * A game of a few rounds on one data file: each round gets an item not used yet this game,
 * `score` closes the round and the last round shows the total.
 */
export function useRounds<T>(file: Parameters<typeof loadGuessData>[0], rounds: number, accept: (item: T) => boolean = () => true) {
  const [data, setData] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<T[]>([]);
  const [points, setPoints] = useState<number[]>([]);

  const draw = useCallback((list: T[], used: T[]) => {
    const pool = list.filter((item) => !used.includes(item) && accept(item));
    return randomOf(pool.length ? pool : list);
    // `accept` is a fixed rule per page.
  }, []);

  useEffect(() => {
    let live = true;
    loadGuessData<T>(file).then((list) => {
      if (!live) return;
      setData(list);
      setItems([draw(list, [])]);
    }).catch((failure: Error) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [file, draw]);

  const round = items.length - 1;
  const revealed = points.length > round;
  const over = revealed && round + 1 >= rounds;
  const score = useCallback((value: number) => setPoints((current) => (current.length > round ? current : [...current, value])), [round]);
  const next = useCallback(() => {
    if (!data) return;
    if (over) { setPoints([]); setItems([draw(data, [])]); } else setItems((current) => [...current, draw(data, current)]);
  }, [data, over, draw]);

  return { item: items[round] ?? null, round, rounds, points, revealed, over, score, next, error, total: points.reduce((sum, value) => sum + value, 0) };
}

/** Board on the left, the game's panel on the right: the layout of the puzzle pages. */
export function GuessPage({ title, board, status, children, foot }: { title: string; board: ReactNode; status: ReactNode; children?: ReactNode; foot: ReactNode }) {
  useDocumentTitle(`${title} · TaxChess`);
  return (
    <div className="table puzzle guess">
      <section className="board-col" aria-label="Scacchiera">{board}</section>
      <aside className="side">
        <div className="side-head puzzle-head"><h1>{title}</h1>{status}</div>
        <div className="side-body puzzle-body" aria-live="polite">{children}</div>
        <div className="side-foot">{foot}</div>
      </aside>
    </div>
  );
}

export function GuessError({ message }: { message: string }) {
  return <div className="page empty"><Scene name="lost" /><h1 className="page-title">Qualcosa non va</h1><p>{message}</p><button type="button" className="btn btn-primary" onClick={() => location.reload()}>Riprova</button></div>;
}

export const Loading = () => <Spinner />;

/** "Round 2 di 5 · 140 punti". */
export function RoundPill({ round, rounds, total }: { round: number; rounds: number; total: number }) {
  return <span className="pill tnum">{round + 1}/{rounds} · {total} pt</span>;
}

/** The main button once a round is shown: next round, or a new game after the last. */
export function NextButton({ over, onNext, label = 'Avanti' }: { over: boolean; onNext: () => void; label?: string }) {
  return (
    <button type="button" className="btn btn-lg btn-block btn-primary" onClick={onNext}>
      {over ? <><IconRestart size={22} />Gioca ancora</> : <>{label}<IconNext size={22} /></>}
    </button>
  );
}

/** Per-round points as a small bar row, with the total at the end of the game. */
export function RoundPoints({ points, over, max = 100 }: { points: number[]; over: boolean; max?: number }) {
  const total = useMemo(() => points.reduce((sum, value) => sum + value, 0), [points]);
  if (!points.length) return null;
  return (
    <div className="guess-points">
      {over && <p className="guess-total tnum">Totale: <b>{total}</b> su {points.length * max}</p>}
      <ol className="guess-rounds">
        {points.map((value, index) => <li key={index} className="tnum" style={{ '--p': value / max } as React.CSSProperties}><span>{index + 1}</span><b>{value}</b></li>)}
      </ol>
    </div>
  );
}
