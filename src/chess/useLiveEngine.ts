import { useEffect, useRef, useState } from 'react';
import type { EngineKind, SearchResult } from '@shared/analysis';
import { Engine, installEngine, isInstalled, terminalResult } from './engine';

export const LIVE_LINES = 3;

/**
 * Evaluates one position at a time, updating as the search gets deeper. Pass null to pause.
 * Results are kept by position, so going back to one shows it at once.
 */
export function useLiveEngine(fen: string | null, wantedEngine: EngineKind, depth: number) {
  const [results, setResults] = useState<Record<string, SearchResult>>({});
  const [error, setError] = useState<string | null>(null);
  const wanted = useRef<string | null>(fen);
  const engine = useRef<Engine | null>(null);
  const running = useRef(false);
  const finished = useRef(new Set<string>());
  const disposed = useRef(false);

  useEffect(() => {
    wanted.current = fen;
    // The loop below picks up the new position as soon as the interrupted search returns.
    if (running.current) { engine.current?.stop(); return; }
    if (!fen) return;

    const loop = async () => {
      running.current = true;
      try {
        while (wanted.current && !finished.current.has(wanted.current)) {
          const target = wanted.current;
          const keep = (result: SearchResult) => setResults((current) => ({ ...current, [target]: result }));
          const terminal = terminalResult(target);
          if (terminal) { keep(terminal); finished.current.add(target); continue; }
          if (!engine.current) {
            const kind: EngineKind = await isInstalled(wantedEngine) ? wantedEngine : 'lite';
            if (!(await isInstalled(kind))) await installEngine(kind, () => undefined);
            const created = await Engine.create(kind);
            if (disposed.current) { created.terminate(); return; }
            engine.current = created;
            continue;
          }
          const result = await engine.current.search(target, { depth, multipv: LIVE_LINES, onUpdate: keep });
          if (wanted.current === target) { keep(result); finished.current.add(target); }
        }
        setError(null);
      } catch (caught) {
        console.error(caught);
        setError(caught instanceof Error ? caught.message : 'Il motore non risponde');
      } finally {
        running.current = false;
      }
    };
    void loop();
  }, [fen, wantedEngine, depth]);

  useEffect(() => {
    disposed.current = false;
    return () => {
      disposed.current = true;
      wanted.current = null;
      engine.current?.terminate();
      engine.current = null;
    };
  }, []);

  return { results, error };
}
