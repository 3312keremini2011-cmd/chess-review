import type { PieceColor, RecordedMove } from './chess';

/** Always normalized to White's perspective */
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
  /** White's win probability [0, 100] */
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

export type SingleReviewDepth = 12 | 15;
export type BatchReviewDepth = 8 | 12;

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
  depth?: number;
  error?: string;
}

export interface BatchGameInput {
  id: string;
  pgn: string;
  playerColor: PieceColor;
  playerName: string;
  opponentName: string;
  playerElo?: number;
  opponentElo?: number;
  outcome: 'win' | 'loss' | 'draw';
  timeControlLabel: string;
  /** Unix milliseconds */
  playedAt: number;
  opening?: string;
  source: 'chesscom' | 'lichess' | 'local' | 'bot' | 'online' | 'pgn';
}

export interface BlunderSnapshot {
  fenAfter: string;
  from: string;
  to: string;
  san: string;
  moveNumber: number;
  color: PieceColor;
  evalBeforeLabel: string;
  evalAfterLabel: string;
  winLoss: number;
  classification: MoveClassification;
  missedMate: boolean;
}

/**
 * Compact per-game summary for 2-1000 game bulk analysis to prevent RAM bloat;
 * per-move evaluation and PV arrays are never retained in memory.
 */
export interface BatchGameSummary {
  id: string;
  gameIndex: number;
  playerColor: PieceColor;
  playerName: string;
  opponentName: string;
  playerElo?: number;
  opponentElo?: number;
  outcome: 'win' | 'loss' | 'draw';
  timeControlLabel: string;
  playedAt: number;
  opening?: string;
  movesCount: number;
  playerAccuracy: number;
  opponentAccuracy: number;
  counts: Record<MoveClassification, number>;
  pgn: string;
  source: BatchGameInput['source'];
  worstBlunder?: BlunderSnapshot;
}

export interface BatchAggregateReport {
  analyzedGames: number;
  averageAccuracy: number;
  wins: number;
  draws: number;
  losses: number;
  totalCounts: Record<MoveClassification, number>;
  bestGames: BatchGameSummary[];
  worstGames: BatchGameSummary[];
}

export interface BatchReviewProgress {
  status: 'fetching' | 'loading_engine' | 'analyzing' | 'done' | 'stopped' | 'error';
  completedGames: number;
  totalGames: number;
  skippedGames: number;
  currentGameMove: number;
  currentGameTotalMoves: number;
  cacheHits: number;
  cacheSize: number;
  elapsedMs: number;
  estimatedRemainingMs: number | null;
  aggregate: BatchAggregateReport;
  summaries: BatchGameSummary[];
  error?: string;
}

export interface BatchReviewResult {
  status: 'done' | 'stopped';
  depth: BatchReviewDepth;
  totalRequested: number;
  analyzedGames: number;
  skippedGames: number;
  cacheHits: number;
  cacheSize: number;
  elapsedMs: number;
  summaries: BatchGameSummary[];
  aggregate: BatchAggregateReport;
}
