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
  /** Pozitifse Beyaz önde, negatifse Siyah önde */
  whiteAdvantage: number;
}
