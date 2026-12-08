import type {
  BatchAggregateReport,
  BatchGameInput,
  BatchGameSummary,
  BatchReviewDepth,
  BatchReviewProgress,
  BatchReviewResult,
  PositionEval,
  ReviewedMove,
} from '../types/review';
import { parsePgnGame, START_FEN } from '../core/chessRules';
import { createEmptyBadgeCounts } from './badges';
import { classifyMove, computeSideStats } from './classification';
import { evaluateTerminalPosition, normalizeFenCacheKey } from './gameReview';
import { isBookPosition, normalizeFenPosition } from './openingBook';
import { StockfishClient } from './stockfishClient';

export const MIN_BATCH_GAMES = 2;
export const MAX_BATCH_GAMES = 1000;
export const BATCH_QUICK_COUNTS = [10, 25, 50, 100] as const;

export const BATCH_REVIEW_DEPTHS: ReadonlyArray<{
  depth: BatchReviewDepth;
  label: string;
}> = [
  { depth: 8, label: 'Hızlı (8)' },
  { depth: 12, label: 'Derin (12)' },
];

export const DEFAULT_BATCH_REVIEW_DEPTH: BatchReviewDepth = 8;
/** Toplu analizde hız için daima MultiPV 1 kullanılır */
export const BATCH_MULTIPV = 1;
/** 1000 maçta bellek taşmasını önlemek için ortak FEN önbelleği üst sınırı */
export const MAX_BATCH_FEN_CACHE_SIZE = 15_000;

export function clampBatchGameCount(raw: number): number {
  if (!Number.isFinite(raw)) return 10;
  return Math.max(MIN_BATCH_GAMES, Math.min(MAX_BATCH_GAMES, Math.round(raw)));
}

/**
 * Modern Web Guidance: Uzun iş parçacığı bloklanmasını önlemek için
 * `scheduler.yield()` (varsa) veya `setTimeout(0)` yedeğiyle ana iş parçacığına nefes aldırır.
 */
export async function yieldToMain(): Promise<void> {
  if (typeof window !== 'undefined') {
    const win = window as Window & {
      scheduler?: { yield?: () => Promise<void> };
    };
    if (typeof win.scheduler?.yield === 'function') {
      await win.scheduler.yield();
      return;
    }
  }
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/**
 * Tahmini kalan süreyi okunabilir Türkçe biçime çevirir.
 */
export function formatEtaMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return 'Hesaplanıyor...';
  }
  const totalSeconds = Math.max(1, Math.round(ms / 1000));
  if (totalSeconds < 60) {
    return `~${totalSeconds} sn`;
  }
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return minutes > 0 ? `~${hours} sa ${minutes} dk` : `~${hours} sa`;
  }
  return seconds > 0 ? `~${minutes} dk ${seconds} sn` : `~${minutes} dk`;
}

/**
 * Toplu analiz oturumu boyunca paylaşılan sınırlı boyutlu FEN önbelleği.
 * Yalnızca sınıflandırma için gerekli kompakt değerlendirme alanlarını saklar.
 */
export class SharedBatchFenCache {
  private readonly map = new Map<string, PositionEval>();
  private readonly maxSize: number;
  hits = 0;

  constructor(maxSize = MAX_BATCH_FEN_CACHE_SIZE) {
    this.maxSize = Math.max(100, maxSize);
  }

  get size(): number {
    return this.map.size;
  }

  get(fen: string): PositionEval | undefined {
    const key = normalizeFenCacheKey(fen);
    const cached = this.map.get(key);
    if (!cached) return undefined;
    this.hits++;
    return { ...cached, fen };
  }

  set(fen: string, evaluation: PositionEval): void {
    const key = normalizeFenCacheKey(fen);
    if (this.map.has(key)) return;

    if (this.map.size >= this.maxSize) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }

    // Uzun PV dizilerini keserek RAM tüketimini minimumda tut
    const primaryLine = evaluation.lines[0]
      ? {
          ...evaluation.lines[0],
          pv: evaluation.lines[0].bestMoveUci
            ? [evaluation.lines[0].bestMoveUci]
            : [],
        }
      : undefined;

    this.map.set(key, {
      fen: '',
      depth: evaluation.depth,
      lines: primaryLine ? [primaryLine] : [],
      bestMoveUci: evaluation.bestMoveUci,
      score: evaluation.score,
      winPercentWhite: evaluation.winPercentWhite,
    });
  }

  clear(): void {
    this.map.clear();
  }
}

/**
 * Tamamlanan maç özetlerinden toplu performans karnesi üretir:
 * - Genel ortalama Accuracy%
 * - Toplam rozet dağılımı (Brilliant / Great / Mistake / Blunder dahil)
 * - En iyi ve en kötü performans gösterilen ilk 5 maç
 */
export function computeBatchAggregate(
  summaries: ReadonlyArray<BatchGameSummary>,
  topListLimit = 5
): BatchAggregateReport {
  const totalCounts = createEmptyBadgeCounts();
  const analyzedGames = summaries.length;

  if (analyzedGames === 0) {
    return {
      analyzedGames: 0,
      averageAccuracy: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      totalCounts,
      bestGames: [],
      worstGames: [],
    };
  }

  let accSum = 0;
  let wins = 0;
  let draws = 0;
  let losses = 0;

  for (const s of summaries) {
    accSum += s.playerAccuracy;
    if (s.outcome === 'win') wins++;
    else if (s.outcome === 'draw') draws++;
    else losses++;

    for (const cls of Object.keys(totalCounts) as Array<keyof typeof totalCounts>) {
      totalCounts[cls] += s.counts[cls] ?? 0;
    }
  }

  const averageAccuracy = Math.round((accSum / analyzedGames) * 10) / 10;

  const sortedDesc = [...summaries].sort(
    (a, b) =>
      b.playerAccuracy - a.playerAccuracy ||
      b.counts.brilliant - a.counts.brilliant ||
      a.counts.blunder - b.counts.blunder ||
      b.playedAt - a.playedAt
  );

  const sortedAsc = [...summaries].sort(
    (a, b) =>
      a.playerAccuracy - b.playerAccuracy ||
      b.counts.blunder - a.counts.blunder ||
      b.counts.mistake - a.counts.mistake ||
      b.playedAt - a.playedAt
  );

  return {
    analyzedGames,
    averageAccuracy,
    wins,
    draws,
    losses,
    totalCounts,
    bestGames: sortedDesc.slice(0, topListLimit),
    worstGames: sortedAsc.slice(0, topListLimit),
  };
}

export interface BatchPositionEvaluator {
  init(multipv: number, signal?: AbortSignal): Promise<void>;
  evaluatePosition(
    fen: string,
    depth: number,
    signal?: AbortSignal
  ): Promise<PositionEval>;
  terminate(): void;
}

function createDefaultBatchEvaluator(): BatchPositionEvaluator {
  const client = new StockfishClient();
  return {
    async init(multipv, signal) {
      await client.init(multipv, signal);
      await client.resetFullStrength(multipv, signal);
    },
    evaluatePosition(fen, depth, signal) {
      return client.evaluatePosition(fen, depth, signal);
    },
    terminate() {
      client.terminate();
    },
  };
}

export interface RunBatchGameReviewOptions {
  games: ReadonlyArray<BatchGameInput>;
  depth?: BatchReviewDepth;
  signal?: AbortSignal;
  onProgress?: (progress: BatchReviewProgress) => void;
  /** Testler için özel motor enjeksiyonu; varsayılan olarak Stockfish 19 Lite (MultiPV 1) kullanılır */
  evaluator?: BatchPositionEvaluator;
  /** Testler için özel main-thread yield enjeksiyonu */
  yieldFn?: () => Promise<void>;
  /** Ortak FEN önbelleği üst boyutu */
  maxCacheSize?: number;
}

/**
 * Oyuncunun son 2–1000 maçını hız ve bellek optimizasyonlarıyla toplu analiz eder:
 * - Tek Stockfish Web Worker oturumu + `MultiPV = 1` + tam güç (`Skill Level 20`)
 * - Oturum boyu paylaşılan sınırlı boyutlu FEN önbelleği
 * - Maç aralarında (ve uzun maçlarda ara noktalarda) ana iş parçacığına nefes aldırma (`yieldToMain`)
 * - Her maç tamamlandığında detaylı hamle/eval dizileri atılır, bellekte yalnızca `BatchGameSummary` tutulur
 * - Durdurma (`AbortSignal`) halinde o ana kadar tamamlanan maçların istatistiklerini döndürür
 */
export async function runBatchGameReview({
  games,
  depth = DEFAULT_BATCH_REVIEW_DEPTH,
  signal,
  onProgress,
  evaluator,
  yieldFn = yieldToMain,
  maxCacheSize = MAX_BATCH_FEN_CACHE_SIZE,
}: RunBatchGameReviewOptions): Promise<BatchReviewResult> {
  const targetGames = games.slice(0, MAX_BATCH_GAMES);
  const totalGames = targetGames.length;
  const startedAt =
    typeof performance !== 'undefined' ? performance.now() : Date.now();
  const nowMs = () =>
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  const summaries: BatchGameSummary[] = [];
  const sharedCache = new SharedBatchFenCache(maxCacheSize);
  let skippedGames = 0;

  const emitProgress = (
    status: BatchReviewProgress['status'],
    completedGames: number,
    currentGameMove: number,
    currentGameTotalMoves: number
  ) => {
    const elapsedMs = Math.max(0, nowMs() - startedAt);
    const currentFrac =
      currentGameTotalMoves > 0
        ? Math.min(0.99, currentGameMove / currentGameTotalMoves)
        : 0;
    const effectiveDone = completedGames + currentFrac;
    const estimatedRemainingMs =
      effectiveDone >= 0.5 && completedGames < totalGames
        ? (elapsedMs / effectiveDone) * Math.max(0, totalGames - effectiveDone)
        : null;

    onProgress?.({
      status,
      completedGames,
      totalGames,
      skippedGames,
      currentGameMove,
      currentGameTotalMoves,
      cacheHits: sharedCache.hits,
      cacheSize: sharedCache.size,
      elapsedMs,
      estimatedRemainingMs,
      aggregate: computeBatchAggregate(summaries),
      summaries: [...summaries],
    });
  };

  if (totalGames === 0) {
    const emptyAgg = computeBatchAggregate(summaries);
    return {
      status: 'done',
      depth,
      totalRequested: 0,
      analyzedGames: 0,
      skippedGames: 0,
      cacheHits: 0,
      cacheSize: 0,
      elapsedMs: 0,
      summaries: [],
      aggregate: emptyAgg,
    };
  }

  emitProgress('loading_engine', 0, 0, 0);

  const engine = evaluator ?? createDefaultBatchEvaluator();
  let stopped = false;

  try {
    await engine.init(BATCH_MULTIPV, signal);

    for (let gIdx = 0; gIdx < totalGames; gIdx++) {
      if (signal?.aborted) {
        stopped = true;
        break;
      }

      const item = targetGames[gIdx];
      const parsed = parsePgnGame(item.pgn, item.source);
      if (!parsed || parsed.moves.length === 0) {
        skippedGames++;
        emitProgress('analyzing', gIdx + 1, 0, 0);
        await yieldFn();
        continue;
      }

      const moves = parsed.moves;
      const initialFen = moves[0].fenBefore || parsed.startFen || START_FEN;
      const fens: string[] = [initialFen, ...moves.map((m) => m.fenAfter)];
      const positionCounts = new Map<string, number>();
      const evals: PositionEval[] = [];
      let gameAborted = false;

      for (let i = 0; i < fens.length; i++) {
        if (signal?.aborted) {
          gameAborted = true;
          stopped = true;
          break;
        }

        const fen = fens[i];
        const posKey = normalizeFenPosition(fen);
        const seenCount = (positionCounts.get(posKey) ?? 0) + 1;
        positionCounts.set(posKey, seenCount);

        const terminal = evaluateTerminalPosition(fen, seenCount);
        if (terminal) {
          evals.push(terminal);
        } else {
          const cached = sharedCache.get(fen);
          if (cached) {
            evals.push(cached);
          } else {
            try {
              const evaluated = await engine.evaluatePosition(fen, depth, signal);
              sharedCache.set(fen, evaluated);
              evals.push(evaluated);
            } catch (err) {
              if (
                signal?.aborted ||
                (err instanceof DOMException && err.name === 'AbortError')
              ) {
                gameAborted = true;
                stopped = true;
                break;
              }
              throw err;
            }
          }
        }

        // Uzun maçlarda arayüzün akıcı kalması için her 16 yarı-hamlede bir ilerleme bildir + nefes al
        if (i > 0 && i % 16 === 0) {
          emitProgress('analyzing', gIdx, i, fens.length);
          await yieldFn();
        }
      }

      if (gameAborted) {
        break;
      }

      // Geçici sınıflandırma yap, yalnızca özet sonucu çıkar ve hamle/eval dizilerini GC'ye bırak
      let stillInBook =
        normalizeFenPosition(initialFen) === normalizeFenPosition(START_FEN);
      const tempReviewed: ReviewedMove[] = moves.map((move, idx) => {
        const evalBefore = evals[idx];
        const evalAfter = evals[idx + 1];
        const inBookNow =
          stillInBook && move.ply <= 12 && isBookPosition(move.fenAfter);
        if (!inBookNow) {
          stillInBook = false;
        }
        const cls = classifyMove({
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
          classification: cls.classification,
          winBeforeMover: cls.winBeforeMover,
          winAfterMover: cls.winAfterMover,
          winLoss: cls.winLoss,
          accuracy: cls.accuracy,
        };
      });

      const whiteStats = computeSideStats(tempReviewed, 'w');
      const blackStats = computeSideStats(tempReviewed, 'b');
      const playerStats = item.playerColor === 'w' ? whiteStats : blackStats;
      const oppStats = item.playerColor === 'w' ? blackStats : whiteStats;

      summaries.push({
        id: item.id,
        gameIndex: gIdx,
        playerColor: item.playerColor,
        playerName: item.playerName,
        opponentName: item.opponentName,
        playerElo: item.playerElo,
        opponentElo: item.opponentElo,
        outcome: item.outcome,
        timeControlLabel: item.timeControlLabel,
        playedAt: item.playedAt,
        opening: item.opening ?? parsed.metadata.opening,
        movesCount: Math.ceil(moves.length / 2),
        playerAccuracy: playerStats.accuracy,
        opponentAccuracy: oppStats.accuracy,
        counts: playerStats.counts,
        pgn: item.pgn,
        source: item.source,
      });

      emitProgress('analyzing', gIdx + 1, fens.length, fens.length);

      // Maçlar arasında ana iş parçacığına nefes aldır (UI donmasını engelle)
      await yieldFn();
    }
  } catch (err) {
    if (
      signal?.aborted ||
      (err instanceof DOMException && err.name === 'AbortError')
    ) {
      stopped = true;
    } else {
      throw err;
    }
  } finally {
    engine.terminate();
  }

  const finalStatus: 'done' | 'stopped' = stopped ? 'stopped' : 'done';
  const elapsedMs = Math.max(0, nowMs() - startedAt);
  const finalAggregate = computeBatchAggregate(summaries);

  onProgress?.({
    status: finalStatus,
    completedGames: summaries.length + skippedGames,
    totalGames,
    skippedGames,
    currentGameMove: 0,
    currentGameTotalMoves: 0,
    cacheHits: sharedCache.hits,
    cacheSize: sharedCache.size,
    elapsedMs,
    estimatedRemainingMs: 0,
    aggregate: finalAggregate,
    summaries: [...summaries],
  });

  return {
    status: finalStatus,
    depth,
    totalRequested: totalGames,
    analyzedGames: summaries.length,
    skippedGames,
    cacheHits: sharedCache.hits,
    cacheSize: sharedCache.size,
    elapsedMs,
    summaries,
    aggregate: finalAggregate,
  };
}
