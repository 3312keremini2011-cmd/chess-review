import type { RecordedMove } from './chess';

/** Daima Beyaz perspektifine normalize edilmiş motor skoru */
export type EvalScore =
  | { type: 'cp'; value: number }
  | { type: 'mate'; value: number };

export interface PvLine {
  multipv: number;
  depth: number;
  score: EvalScore;
  bestMoveUci: string;
  pv: string[];
}

export interface PositionEval {
  fen: string;
  depth: number;
  lines: PvLine[];
  bestMoveUci: string;
  score: EvalScore;
  /** Beyazın kazanma olasılığı [0, 100] */
  winPercentWhite: number;
}

export type MoveClassification =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export interface BadgeMeta {
  id: MoveClassification;
  symbol: string;
  label: string;
  shortLabel: string;
  color: string;
  bgColor: string;
}

export interface ReviewedMove {
  ply: number;
  move: RecordedMove;
  evalBefore: PositionEval;
  evalAfter: PositionEval;
  bestMoveUci: string;
  bestMoveSan?: string;
  classification: MoveClassification;
  winBeforeMover: number;
  winAfterMover: number;
  winLoss: number;
  accuracy: number;
}

export interface SideReviewStats {
  accuracy: number;
  counts: Record<MoveClassification, number>;
}

export interface GameReviewResult {
  depth: number;
  startEval: PositionEval;
  moves: ReviewedMove[];
  white: SideReviewStats;
  black: SideReviewStats;
}

export interface ReviewProgress {
  status: 'idle' | 'loading_engine' | 'analyzing' | 'done' | 'error';
  current: number;
  total: number;
  error?: string;
}
