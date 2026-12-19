import { describe, expect, it } from 'vitest';
import {
  estimateEloFromMetrics,
  generateBulkGameRoast,
  generateSingleGameRoast,
} from '../utils/roastEngine';
import type {
  BatchAggregateReport,
  BatchGameSummary,
  EvalScore,
  GameReviewResult,
  MoveClassification,
  PositionEval,
  ReviewedMove,
} from '../types/review';
import { START_FEN } from '../core/chessRules';

function makeCounts(overrides: Partial<Record<MoveClassification, number>> = {}) {
  return {
    book: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
    ...overrides,
  };
}

function makePositionEval(score: EvalScore = { type: 'cp', value: 30 }): PositionEval {
  return {
    fen: START_FEN,
    depth: 12,
    lines: [],
    bestMoveUci: 'e2e4',
    score,
    winPercentWhite: 52,
  };
}

function makeMove(params: {
  ply: number;
  moveNumber: number;
  color: 'w' | 'b';
  san: string;
  from: string;
  to: string;
  piece: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  fenAfter?: string;
  accuracy: number;
  winLoss: number;
  classification: MoveClassification;
  evalBefore?: EvalScore;
  evalAfter?: EvalScore;
}): ReviewedMove {
  return {
    ply: params.ply,
    move: {
      ply: params.ply,
      san: params.san,
      uci: `${params.from}${params.to}`,
      from: params.from as ReviewedMove['move']['from'],
      to: params.to as ReviewedMove['move']['to'],
      color: params.color,
      piece: params.piece,
      fenBefore: START_FEN,
      fenAfter: params.fenAfter ?? START_FEN,
      flags: 'n',
      moveNumber: params.moveNumber,
    },
    evalBefore: makePositionEval(params.evalBefore ?? { type: 'cp', value: 30 }),
    evalAfter: makePositionEval(params.evalAfter ?? { type: 'cp', value: 30 }),
    winBeforeMover: 52,
    winAfterMover: Math.max(0, 52 - params.winLoss),
    winLoss: params.winLoss,
    accuracy: params.accuracy,
    classification: params.classification,
    bestMoveUci: `${params.from}${params.to}`,
    bestMoveSan: params.san,
  };
}

describe('roastEngine (deterministic, zero-LLM)', () => {
  it('estimates Elo monotonically and stays within [200, 2850]', () => {
    const low = estimateEloFromMetrics(42, 4);
    const mid = estimateEloFromMetrics(75, 1);
    const high = estimateEloFromMetrics(95, 0);

    expect(low).toBeGreaterThanOrEqual(200);
    expect(high).toBeLessThanOrEqual(2850);
    expect(low).toBeLessThan(mid);
    expect(mid).toBeLessThan(high);
  });

  it('flags Opening GM / Middlegame collapse and detects hung rook', () => {
    // Black pawn on g5 attacks White rook on h4
    const hungRookFen = 'rnbqkbnr/pppppp1p/8/6p1/7R/8/PPPPPPP1/RNBQKBN1 b Qkq - 0 11';

    const moves: ReviewedMove[] = [
      makeMove({ ply: 1, moveNumber: 1, color: 'w', san: 'e4', from: 'e2', to: 'e4', piece: 'p', accuracy: 98, winLoss: 0, classification: 'best' }),
      makeMove({ ply: 3, moveNumber: 2, color: 'w', san: 'Nf3', from: 'g1', to: 'f3', piece: 'n', accuracy: 97, winLoss: 0, classification: 'best' }),
      makeMove({ ply: 5, moveNumber: 3, color: 'w', san: 'Bb5', from: 'f1', to: 'b5', piece: 'b', accuracy: 96, winLoss: 1, classification: 'great' }),
      makeMove({ ply: 7, moveNumber: 4, color: 'w', san: 'O-O', from: 'e1', to: 'g1', piece: 'k', accuracy: 99, winLoss: 0, classification: 'best' }),
      makeMove({ ply: 17, moveNumber: 9, color: 'w', san: 'd3', from: 'd2', to: 'd3', piece: 'p', accuracy: 62, winLoss: 12, classification: 'mistake' }),
      makeMove({ ply: 19, moveNumber: 10, color: 'w', san: 'c3', from: 'c2', to: 'c3', piece: 'p', accuracy: 58, winLoss: 14, classification: 'mistake' }),
      makeMove({
        ply: 21,
        moveNumber: 11,
        color: 'w',
        san: 'Rh4',
        from: 'h1',
        to: 'h4',
        piece: 'r',
        fenAfter: hungRookFen,
        accuracy: 10,
        winLoss: 42,
        classification: 'blunder',
        evalBefore: { type: 'cp', value: 120 },
        evalAfter: { type: 'cp', value: -520 },
      }),
    ];

    const review: GameReviewResult = {
      depth: 12,
      startEval: makePositionEval(),
      moves,
      white: { accuracy: 74.3, counts: makeCounts({ best: 3, great: 1, mistake: 2, blunder: 1 }) },
      black: { accuracy: 81.0, counts: makeCounts() },
    };

    const receipt = generateSingleGameRoast({
      review,
      side: 'w',
      playerName: 'Tester',
      opponentName: 'Evil Coach',
      actualElo: 1400,
    });

    expect(receipt.larpTitle).toMatch(/Opening GM, Middlegame \d+ Elo/);
    expect(receipt.biggestThrow).not.toBeNull();
    expect(receipt.biggestThrow?.moveNumber).toBe(11);
    expect(receipt.biggestThrow?.hungPieceName).toBe('rook');
    expect(receipt.roastLines[0]).toContain('rook');
    expect(receipt.roastLines[0]).toContain('move 11');
    expect(receipt.larpIndexPct).toBeGreaterThanOrEqual(50);
  });

  it('detects missed forced mate as Mate-Blind Speedrunner', () => {
    const moves: ReviewedMove[] = [
      makeMove({
        ply: 39,
        moveNumber: 20,
        color: 'w',
        san: 'Kh1',
        from: 'g1',
        to: 'h1',
        piece: 'k',
        accuracy: 15,
        winLoss: 38,
        classification: 'blunder',
        evalBefore: { type: 'mate', value: 2 },
        evalAfter: { type: 'cp', value: 40 },
      }),
    ];

    const review: GameReviewResult = {
      depth: 12,
      startEval: makePositionEval(),
      moves,
      white: { accuracy: 65, counts: makeCounts({ blunder: 1 }) },
      black: { accuracy: 70, counts: makeCounts() },
    };

    const receipt = generateSingleGameRoast({
      review,
      side: 'w',
      playerName: 'MateMiss',
      opponentName: 'Rival',
    });

    expect(receipt.missedMates).toBe(1);
    expect(receipt.larpTitle).toBe('Mate-Blind Speedrunner');
    expect(receipt.roastLines[0]).toContain('20. Kh1');
  });

  it('rewards high accuracy with zero blunders and low LARP Index', () => {
    const moves: ReviewedMove[] = [
      makeMove({ ply: 1, moveNumber: 1, color: 'w', san: 'e4', from: 'e2', to: 'e4', piece: 'p', accuracy: 96, winLoss: 0, classification: 'best' }),
      makeMove({ ply: 3, moveNumber: 2, color: 'w', san: 'Nf3', from: 'g1', to: 'f3', piece: 'n', accuracy: 94, winLoss: 1, classification: 'great' }),
    ];

    const review: GameReviewResult = {
      depth: 15,
      startEval: makePositionEval(),
      moves,
      white: { accuracy: 94.5, counts: makeCounts({ best: 1, great: 1 }) },
      black: { accuracy: 78, counts: makeCounts() },
    };

    const receipt = generateSingleGameRoast({
      review,
      side: 'w',
      playerName: 'CleanPlayer',
      opponentName: 'ClubGrinder',
    });

    expect(receipt.larpTitle).toBe('Cold-Blooded Technician');
    expect(receipt.larpIndexPct).toBeLessThanOrEqual(12);
    expect(receipt.estimatedElo).toBeGreaterThanOrEqual(2000);
  });

  it('generates bulk receipt with worst blunder snapshot across multiple games', () => {
    const summaries: BatchGameSummary[] = [
      {
        id: 'g1',
        gameIndex: 0,
        playerColor: 'w',
        playerName: 'BulkHero',
        opponentName: 'OppA',
        playerElo: 1250,
        opponentElo: 1240,
        outcome: 'loss',
        timeControlLabel: 'Blitz 3+2',
        playedAt: 1700000000000,
        movesCount: 30,
        playerAccuracy: 64.2,
        opponentAccuracy: 79.1,
        counts: makeCounts({ blunder: 3, mistake: 2 }),
        pgn: '',
        source: 'chesscom',
        worstBlunder: {
          moveNumber: 14,
          color: 'w',
          san: 'Qf3',
          from: 'd1',
          to: 'f3',
          fenAfter: START_FEN,
          evalBeforeLabel: '+2.4',
          evalAfterLabel: '-5.1',
          winLoss: 41,
          classification: 'blunder',
          missedMate: false,
        },
      },
      {
        id: 'g2',
        gameIndex: 1,
        playerColor: 'b',
        playerName: 'BulkHero',
        opponentName: 'OppB',
        playerElo: 1230,
        opponentElo: 1260,
        outcome: 'win',
        timeControlLabel: 'Blitz 3+2',
        playedAt: 1700000500000,
        movesCount: 28,
        playerAccuracy: 78.4,
        opponentAccuracy: 66.2,
        counts: makeCounts({ blunder: 1, mistake: 1 }),
        pgn: '',
        source: 'chesscom',
      },
    ];

    const aggregate: BatchAggregateReport = {
      analyzedGames: 2,
      averageAccuracy: 71.3,
      wins: 1,
      losses: 1,
      draws: 0,
      totalCounts: makeCounts({ blunder: 4, mistake: 3 }),
      bestGames: [summaries[1]],
      worstGames: [summaries[0]],
    };

    const receipt = generateBulkGameRoast({
      playerName: 'BulkHero',
      aggregate,
      summaries,
      depth: 12,
    });

    expect(receipt.mode).toBe('bulk');
    expect(receipt.gamesAnalyzed).toBe(2);
    expect(receipt.blunders).toBe(4);
    expect(receipt.biggestThrow).not.toBeNull();
    expect(receipt.biggestThrow?.moveLabel).toBe('14. Qf3');
    expect(receipt.actualElo).toBe(1240);
  });
});
