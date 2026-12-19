export type EngineKind = 'lite' | 'full';

/** Version of the Stockfish build served by the site. Raise it when the engine files change. */
export const ENGINE_VERSION = 19;
export const MIN_DEPTH = 10;
export const MAX_DEPTH = 24;
/** Moves kept for each engine line. */
export const PV_LENGTH = 8;

/** Evaluation from White's point of view. */
export interface Score { cp?: number; mate?: number }

export interface EngineLine { multipv: number; depth: number; score: Score; pv: string[] }

export interface SearchResult { best: string | null; lines: EngineLine[] }

export interface EngineSetup { engine: EngineKind; version: number; depth: number }

export interface StoredAnalysis extends EngineSetup {
  /** One search per position: index 0 is the start, index n is after ply n. */
  results: SearchResult[];
}

/**
 * One number to compare analyses made with different settings. Depth counts most; the full network is worth about
 * four plies of the light one, and a newer Stockfish about two.
 */
export function analysisStrength({ engine, version, depth }: EngineSetup): number {
  return depth + (engine === 'full' ? 4 : 0) + (version - ENGINE_VERSION) * 2;
}
