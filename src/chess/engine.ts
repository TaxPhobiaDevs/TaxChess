import { Chess } from 'chess.js';
import { PV_LENGTH, type EngineKind, type EngineLine, type SearchResult } from '@shared/analysis';

interface EngineFiles { label: string; js: string; wasm: string; size: number; megabytes: string;
  /** Memory one running engine takes, in MB, as measured with the default hash. */
  memory: number }

export const ENGINES: Record<EngineKind, EngineFiles> = {
  lite: { label: 'Stockfish 19 Lite', js: '/engines/stockfish-19-lite-single.js', wasm: '/engines/stockfish-19-lite-single.wasm', size: 1_845_971, megabytes: '1,8 MB', memory: 135 },
  // The full network is ~95 MB, too big to ship with the site: it is fetched once from the npm CDN and kept in the browser.
  full: { label: 'Stockfish 19 Full', js: '/engines/stockfish-19-single.js', wasm: 'https://unpkg.com/stockfish@19.0.2/bin/stockfish-19-single.wasm', size: 99_169_054, megabytes: '95 MB', memory: 420 },
};

/** Shallower evaluations jump around too much to be shown. */
const LIVE_MIN_DEPTH = 6;

const CACHE_NAME = 'taxchess-engines-v1';

async function cache() {
  return caches.open(CACHE_NAME);
}

export function engineStorageAvailable(): boolean {
  return typeof caches !== 'undefined' && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';
}

export async function isInstalled(kind: EngineKind): Promise<boolean> {
  if (!engineStorageAvailable()) return false;
  return Boolean(await (await cache()).match(ENGINES[kind].wasm));
}

/** Downloads the engine once and keeps it in Cache Storage. Reports progress between 0 and 1. */
export async function installEngine(kind: EngineKind, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  const files = ENGINES[kind];
  const response = await fetch(files.wasm, { signal });
  if (!response.ok || !response.body) throw new Error(`Download non riuscito (${response.status})`);
  const total = Number(response.headers.get('content-length')) || files.size;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(Math.min(1, received / total));
  }
  const blob = new Blob(chunks as BlobPart[], { type: 'application/wasm' });
  await (await cache()).put(files.wasm, new Response(blob, { headers: { 'Content-Type': 'application/wasm' } }));
  onProgress(1);
  // Ask the browser not to evict the engine when storage runs low. Best effort.
  void navigator.storage?.persist?.();
}

export async function removeEngine(kind: EngineKind): Promise<void> {
  await (await cache()).delete(ENGINES[kind].wasm);
}

/** The result of a finished position, which the engine cannot search. */
export function terminalResult(fen: string): SearchResult | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) {
    const loserIsWhite = chess.turn() === 'w';
    return { best: null, lines: [{ multipv: 1, depth: 0, score: { cp: loserIsWhite ? -10_000 : 10_000 }, pv: [] }] };
  }
  if (chess.isDraw()) return { best: null, lines: [{ multipv: 1, depth: 0, score: { cp: 0 }, pv: [] }] };
  return null;
}

export class Engine {
  private worker: Worker;
  private listeners = new Set<(line: string) => void>();
  private objectUrl: string;
  private fail: (error: Error) => void = () => undefined;
  /** Never resolves; rejects when the engine crashes or is closed, so nobody waits for an answer that will not come. */
  private gone = new Promise<never>((_, reject) => { this.fail = reject; });

  private constructor(worker: Worker, objectUrl: string, readonly kind: EngineKind) {
    this.worker = worker;
    this.objectUrl = objectUrl;
    this.gone.catch(() => undefined);
    worker.onerror = () => this.fail(new Error('Il motore si è fermato, forse per poca memoria.'));
    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data !== 'string') return;
      for (const listener of this.listeners) listener(event.data);
    };
  }

  static async create(kind: EngineKind): Promise<Engine> {
    const files = ENGINES[kind];
    const cached = await (await cache()).match(files.wasm);
    if (!cached) throw new Error('Motore non installato');
    const objectUrl = URL.createObjectURL(await cached.blob());
    const worker = new Worker(`${files.js}#${encodeURIComponent(objectUrl)}`);
    const engine = new Engine(worker, objectUrl, kind);
    try {
      await Promise.race([engine.handshake(), engine.gone]);
    } catch (error) {
      engine.terminate();
      throw error;
    }
    return engine;
  }

  private waitFor(match: (line: string) => boolean, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => { this.listeners.delete(listener); reject(new Error('Il motore non risponde')); }, timeoutMs);
      const listener = (line: string) => {
        if (!match(line)) return;
        window.clearTimeout(timer);
        this.listeners.delete(listener);
        resolve();
      };
      this.listeners.add(listener);
    });
  }

  private async handshake() {
    const ready = this.waitFor((line) => line === 'uciok', 60_000);
    this.worker.postMessage('uci');
    await ready;
    const isReady = this.waitFor((line) => line === 'readyok', 60_000);
    this.worker.postMessage('isready');
    await isReady;
  }

  /** Searches one position. The score is always from White's point of view. */
  search(fen: string, options: { depth: number; multipv?: number; onUpdate?: (result: SearchResult) => void }): Promise<SearchResult> {
    const multipv = options.multipv ?? 1;
    const whiteToMove = new Chess(fen).turn() === 'w';
    const answer = new Promise<SearchResult>((resolve) => {
      const lines = new Map<number, EngineLine>();
      const sorted = () => [...lines.values()].sort((a, b) => a.multipv - b.multipv);
      let reportedDepth = LIVE_MIN_DEPTH - 1;
      const listener = (text: string) => {
        if (text.startsWith('info ') && text.includes(' score ') && text.includes(' pv ')) {
          const tokens = text.split(' ');
          const at = (key: string) => tokens.indexOf(key);
          const depth = Number(tokens[at('depth') + 1]);
          const index = at('multipv') >= 0 ? Number(tokens[at('multipv') + 1]) : 1;
          const kind = tokens[at('score') + 1];
          const value = Number(tokens[at('score') + 2]) * (whiteToMove ? 1 : -1);
          lines.set(index, { multipv: index, depth, score: kind === 'mate' ? { mate: value } : { cp: value }, pv: tokens.slice(at('pv') + 1, at('pv') + 1 + PV_LENGTH) });
          // Once per depth is enough to follow the search.
          if (options.onUpdate && depth > reportedDepth) {
            reportedDepth = depth;
            options.onUpdate({ best: lines.get(1)?.pv[0] ?? null, lines: sorted() });
          }
        } else if (text.startsWith('bestmove')) {
          this.listeners.delete(listener);
          const best = text.split(' ')[1];
          resolve({ best: best && best !== '(none)' ? best : null, lines: sorted() });
        }
      };
      this.listeners.add(listener);
      this.worker.postMessage(`setoption name MultiPV value ${multipv}`);
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage(`go depth ${options.depth}`);
    });
    return Promise.race([answer, this.gone]);
  }

  stop() {
    this.worker.postMessage('stop');
  }

  terminate() {
    this.fail(new Error('Motore chiuso'));
    this.listeners.clear();
    this.worker.terminate();
    URL.revokeObjectURL(this.objectUrl);
  }
}
