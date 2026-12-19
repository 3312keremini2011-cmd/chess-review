import type { Square } from 'chess.js';

export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

export interface BoardPiece {
  type: PieceType;
  color: PieceColor;
}

export interface MoveAttempt {
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
}

export interface RecordedMove {
  ply: number;
  moveNumber: number;
  color: PieceColor;
  from: Square;
  to: Square;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PromotionPiece;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  flags: string;
}

export type GameEndReason =
  | 'checkmate'
  | 'stalemate'
  | 'insufficient_material'
  | 'threefold_repetition'
  | 'fifty_move_rule'
  | 'draw'
  | 'draw_agreement'
  | 'timeout'
  | 'resignation';

export type GameResult =
  | { status: 'playing' }
  | {
      status: 'finished';
      winner: PieceColor | 'draw';
      reason: GameEndReason;
      message: string;
    };

export interface MaterialSummary {
  capturedByWhite: PieceType[];
  capturedByBlack: PieceType[];
  /** Positive = White ahead, negative = Black ahead */
  whiteAdvantage: number;
}

export type TimeCategory = 'bullet' | 'blitz' | 'rapid' | 'classical';

export type TimeControlId =
  | 'unlimited'
  | '1+0'
  | '2+1'
  | '3+0'
  | '3+2'
  | '5+0'
  | '10+0'
  | '15+10';

export interface TimeControlConfig {
  id: TimeControlId;
  label: string;
  /** Initial time in seconds (0 = unlimited) */
  baseSeconds: number;
  /** Seconds added after each move */
  incrementSeconds: number;
  category: TimeCategory;
}

export type BoardThemeId =
  | 'midnight'
  | 'emerald'
  | 'amber'
  | 'wood'
  | 'ocean'
  | 'slate';

export type BotOpponentType = 'bot' | 'coach' | 'demon';

export type PieceStyleId = 'neo' | 'classic' | 'wood' | 'high-contrast';

export type AnimationSpeed = 'off' | 'fast' | 'normal';

export type ColorSchemePreference = 'auto' | 'light' | 'dark';

export interface AppSettings {
  boardTheme: BoardThemeId;
  pieceStyle: PieceStyleId;
  showCoordinates: boolean;
  showLegalMoves: boolean;
  highlightLastMove: boolean;
  animationSpeed: AnimationSpeed;
  autoQueenPromotion: boolean;
  soundEnabled: boolean;
}

export interface GameMetadata {
  whiteName?: string;
  blackName?: string;
  whiteElo?: number;
  blackElo?: number;
  whiteTitle?: string;
  blackTitle?: string;
  event?: string;
  date?: string;
  eco?: string;
  opening?: string;
  timeControl?: string;
  resultHeader?: string;
  source?: 'local' | 'bot' | 'online' | 'pgn' | 'chesscom' | 'lichess';
}
