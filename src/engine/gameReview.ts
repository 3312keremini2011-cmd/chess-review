import { Chess } from 'chess.js';
import type { RecordedMove } from '../types/chess';
import type {
  EvalScore,
  GameReviewResult,
  PositionEval,
  ReviewedMove,
  ReviewProgress,
} from '../types/review';
import { START_FEN, uciToSan } from '../core/chessRules';
import {
  classifyMove,
  computeSideStats,
  scoreToWinPercentWhite,
} from './classification';
import { isBookPosition } from './openingBook';
import {
  DEFAULT_ANALYSIS_DEPTH,
  DEFAULT_MULTIPV,
  StockfishClient,
} from './stockfishClient';

function evaluateTerminalPosition(fen: string): PositionEval | null {
  const chess = new Chess(fen);
  if (!chess.isGameOver()) return null;

  let score: EvalScore;
  if (chess.isCheckmate()) {
    // Sıra kendinde olan taraf mat olmuştur: value > 0 Beyaz kazandı, < 0 Siyah kazandı
    const loser = chess.turn();
    score = { type: 'mate', value: loser === 'w' ? -1 : 1 };
  } else {
    score = { type: 'cp', value: 0 };
  }

  return {
    fen,
    depth: 0,
    lines: [],
    bestMoveUci: '',
    score,
    winPercentWhite: scoreToWinPercentWhite(score),
  };
}

export interface RunGameReviewOptions {
  moves: RecordedMove[];
  depth?: number;
  signal?: AbortSignal;
  onProgress?: (progress: ReviewProgress) => void;
}

/**
 * Oyun sonu analiz orkestratörü:
 * - Başlangıç + her hamle sonrası benzersiz FEN'i sırayla tek kez değerlendirir.
 * - Açılış kitabı sürekliliğini izler (kitaptan çıkıldıktan sonra tekrar Book atanmaz).
 * - Tüm hamleleri 8 rozetten biriyle sınıflandırır ve Beyaz/Siyah doğruluk yüzdesini üretir.
 */
export async function runGameReview({
  moves,
  depth = DEFAULT_ANALYSIS_DEPTH,
  signal,
  onProgress,
}: RunGameReviewOptions): Promise<GameReviewResult> {
  const totalPositions = moves.length + 1;
  onProgress?.({
    status: 'loading_engine',
    current: 0,
    total: totalPositions,
  });

  const client = new StockfishClient();

  try {
    await client.init(DEFAULT_MULTIPV);

    const initialFen = moves.length > 0 ? moves[0].fenBefore : START_FEN;
    const fens: string[] = [initialFen, ...moves.map((m) => m.fenAfter)];
    const evalCache = new Map<string, PositionEval>();
    const evals: PositionEval[] = [];

    for (let i = 0; i < fens.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('Analiz iptal edildi', 'AbortError');
      }

      onProgress?.({
        status: 'analyzing',
        current: i,
        total: totalPositions,
      });

      const fen = fens[i];
      const cached = evalCache.get(fen);
      if (cached) {
        evals.push(cached);
        continue;
      }

      const terminal = evaluateTerminalPosition(fen);
      if (terminal) {
        evalCache.set(fen, terminal);
        evals.push(terminal);
      } else {
        const evaluated = await client.evaluatePosition(fen, depth, signal);
        evalCache.set(fen, evaluated);
        evals.push(evaluated);
      }
    }

    let stillInBook = true;
    const reviewedMoves: ReviewedMove[] = moves.map((move, idx) => {
      const evalBefore = evals[idx];
      const evalAfter = evals[idx + 1];

      const inBookNow = stillInBook && move.ply <= 12 && isBookPosition(move.fenAfter);
      if (!inBookNow) {
        stillInBook = false;
      }

      const result = classifyMove({
        move,
        evalBefore,
        evalAfter,
        isInOpeningBook: inBookNow,
      });

      return {
        ply: move.ply,
        move,
        evalBefore,
        evalAfter,
        bestMoveUci: evalBefore.bestMoveUci,
        bestMoveSan: uciToSan(move.fenBefore, evalBefore.bestMoveUci),
        classification: result.classification,
        winBeforeMover: result.winBeforeMover,
        winAfterMover: result.winAfterMover,
        winLoss: result.winLoss,
        accuracy: result.accuracy,
      };
    });

    onProgress?.({
      status: 'done',
      current: totalPositions,
      total: totalPositions,
    });

    return {
      depth,
      startEval: evals[0],
      moves: reviewedMoves,
      white: computeSideStats(reviewedMoves, 'w'),
      black: computeSideStats(reviewedMoves, 'b'),
    };
  } finally {
    client.terminate();
  }
}
