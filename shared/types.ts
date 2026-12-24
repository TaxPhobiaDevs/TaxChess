import type { Category } from './time-controls.js';
import type { Rating } from './glicko.js';
import type { Result, Termination } from './game-rules.js';

export interface Profile {
  user_id: string;
  discord_id: string;
  username: string;
  avatar_url: string | null;
  // The linked Chess.com account's ratings by category, empty when none is linked: the site keeps no rating of its own.
  ratings: Partial<Record<Category, Rating>>;
  chesscom_username: string | null;
  chesscom_checked_at: string | null;
  created_at: string;
}

export type PublicProfile = Pick<Profile, 'user_id' | 'username' | 'avatar_url' | 'ratings'> & Partial<Pick<Profile, 'chesscom_username'>>;

export type GameStatus = 'active' | 'finished' | 'aborted';

export interface GameRow {
  id: string;
  white_id: string;
  black_id: string;
  category: Category;
  base_seconds: number;
  inc_seconds: number;
  rated: boolean;
  status: GameStatus;
  result: Result | null;
  termination: Termination | null;
  uci: string[];
  san: string[];
  clocks: number[];
  ply: number;
  fen: string;
  white_ms: number;
  black_ms: number;
  turn_started_at: string | null;
  draw_offer_by: 'white' | 'black' | null;
  white_rating: number | null;
  black_rating: number | null;
  white_delta: number | null;
  black_delta: number | null;
  rematch_by: string | null;
  rematch_game_id: string | null;
  created_at: string;
  ended_at: string | null;
}

export interface GameWithPlayers extends GameRow {
  white: PublicProfile;
  black: PublicProfile;
}

export interface SeekRow {
  id: string;
  user_id: string;
  category: Category;
  base_seconds: number;
  inc_seconds: number;
  rated: boolean;
  color: 'white' | 'black' | 'random';
  is_private: boolean;
  rating: number | null;
  game_id: string | null;
  created_at: string;
  expires_at: string;
  profile?: PublicProfile;
}

export interface UserSettings {
  pieceSet: string;
  boardTheme: string;
  sound: boolean;
  soundPack: string;
  volume: number;
  coordinates: boolean;
  highlights: boolean;
  premoves: boolean;
  autoQueen: boolean;
  confirmResign: boolean;
  animation: 'off' | 'fast' | 'normal' | 'slow';
  engine: 'lite' | 'full';
  analysisDepth: number;
  /** How the review judges moves: like Chess.com, or the model used before (fixed curve for every rating). */
  reviewModel: 'chesscom' | 'classic';
}

export const DEFAULT_SETTINGS: UserSettings = {
  pieceSet: 'cburnett',
  boardTheme: 'blue',
  sound: true,
  soundPack: 'default',
  volume: 0.7,
  coordinates: true,
  highlights: true,
  premoves: true,
  autoQueen: false,
  confirmResign: true,
  animation: 'off',
  engine: 'lite',
  analysisDepth: 16,
  reviewModel: 'chesscom',
};
