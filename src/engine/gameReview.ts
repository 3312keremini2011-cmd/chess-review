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
import { isBookPosition, normalizeFenPosition } from './openingBook';
import {
  DEFAULT_ANALYSIS_DEPTH,
  DEFAULT_MULTIPV,
  StockfishClient,
} from './stockfishClient';
import type { SingleReviewDepth } from '../types/review';

export const SINGLE_REVIEW_DEPTHS: ReadonlyArray<{
  depth: SingleReviewDepth;
  label: string;
}> = [
  { depth: 12, label: 'Fast (12)' },
  { depth: 15, label: 'Deep (15)' },
];

export const DEFAULT_SINGLE_REVIEW_DEPTH: SingleReviewDepth = 12;

/**
 * Önbellek anahtarı:
 * - Tahta, hamle sırası, rok hakları ve en-passant karesini (ilk 4 FEN alanı) korur.
 * - 50 hamle kuralına yaklaşıldığında (halfmove clock >= 80) 5. alanı da dahil eder.
 */
export function normalizeFenCacheKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  const halfMoveClock = Number(parts[4] ?? 0);
  if (Number.isFinite(halfMoveClock) && halfMoveClock >= 80) {
    return parts.slice(0, 5).join(' ');
  }
  return parts.slice(0, 4).join(' ');
}

export function evaluateTerminalPosition(
  fen: string,
  repetitionCount = 1
): PositionEval | null {
  const chess = new Chess(fen);
  const halfMoveClock = Number(fen.trim().split(/\s+/)[4] ?? 0);
  const isFiftyMoveDraw = Number.isFinite(halfMoveClock) && halfMoveClock >= 100;
  const isThreefoldDraw = repetitionCount >= 3;

  if (!chess.isGameOver() && !isThreefoldDraw && !isFiftyMoveDraw) {
    return null;
  }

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
 * - Başlangıç + her hamle sonrası benzersiz konumu sırayla değerlendirir ve normalize edilmiş FEN anahtarıyla önbellekler.
 * - Mat, pat, yetersiz materyal, 3 kez konum tekrarı ve 50 hamle kuralı terminal durumlarını motora sormadan kesin skorlar.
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
    depth,
  });

  const client = new StockfishClient();

  try {
    await client.init(DEFAULT_MULTIPV, signal);
    // Match Autopsy always runs at full strength (UCI_LimitStrength = false, Skill Level = 20)
    await client.resetFullStrength(DEFAULT_MULTIPV, signal);

    const initialFen = moves.length > 0 ? moves[0].fenBefore : START_FEN;
    const fens: string[] = [initialFen, ...moves.map((m) => m.fenAfter)];
    const evalCache = new Map<string, PositionEval>();
    const positionCounts = new Map<string, number>();
    const evals: PositionEval[] = [];

    for (let i = 0; i < fens.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('Analysis cancelled', 'AbortError');
      }

      onProgress?.({
        status: 'analyzing',
        current: i,
        total: totalPositions,
        depth,
      });

      const fen = fens[i];
      const posKey = normalizeFenPosition(fen);
      const seenCount = (positionCounts.get(posKey) ?? 0) + 1;
      positionCounts.set(posKey, seenCount);

      // Terminal konum (3 kez konum tekrarı dahil) önbellekten önce kontrol edilir
      const terminal = evaluateTerminalPosition(fen, seenCount);
      if (terminal) {
        evals.push(terminal);
        continue;
      }

      const cacheKey = normalizeFenCacheKey(fen);
      const cached = evalCache.get(cacheKey);
      if (cached) {
        evals.push({ ...cached, fen });
        continue;
      }

      const evaluated = await client.evaluatePosition(fen, depth, signal);
      evalCache.set(cacheKey, evaluated);
      evals.push(evaluated);
    }

    let stillInBook =
      normalizeFenPosition(initialFen) === normalizeFenPosition(START_FEN);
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
      depth,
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
