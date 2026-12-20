import type { EngineKind, SearchResult } from '@shared/analysis';
import { Engine, terminalResult } from './engine';

interface Options {
  kind: EngineKind;
  depth: number;
  /** Engines at work together, each on its own position. */
  count: number;
  signal: AbortSignal;
  /** Called after each position; the ones still to do are undefined. */
  onProgress: (results: Array<SearchResult | undefined>) => void;
}

/** Searches every position, sharing them among several engines. If some cannot run, the others do their part. */
export async function analysePositions(fens: string[], { kind, depth, count, signal, onProgress }: Options): Promise<SearchResult[]> {
  const results: Array<SearchResult | undefined> = fens.map((fen) => terminalResult(fen) ?? undefined);
  const queue = fens.map((_, i) => i).filter((i) => !results[i]);
  const engines = new Set<Engine>();
  let failure: unknown;

  const work = async (engine: Engine) => {
    while (queue.length && !signal.aborted) {
      const i = queue.shift()!;
      try {
        // Two lines: the gap between them tells an only move from an easy one.
        results[i] = await engine.search(fens[i], { depth, multipv: 2 });
      } catch (error) {
        // Too little memory, usually: leave the position to another engine.
        queue.unshift(i);
        engines.delete(engine);
        engine.terminate();
        throw error;
      }
      if (!signal.aborted) onProgress([...results]);
    }
  };
  const start = async () => {
    const engine = await Engine.create(kind);
    engines.add(engine);
    if (signal.aborted) return;
    await work(engine);
  };
  const stop = () => { for (const engine of engines) engine.terminate(); };
  signal.addEventListener('abort', stop);

  try {
    await Promise.all(Array.from({ length: Math.min(count, queue.length) }, () => start().catch((error: unknown) => { failure = error; })));
    // An engine may have given a position back after the others had finished.
    for (const engine of [...engines]) if (queue.length && !signal.aborted) await work(engine).catch((error: unknown) => { failure = error; });
    signal.throwIfAborted();
    if (queue.length) throw failure;
    return results as SearchResult[];
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}
