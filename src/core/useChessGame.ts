import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Square } from 'chess.js';
import type {
  GameResult,
  MoveAttempt,
  PieceColor,
  PromotionPiece,
  RecordedMove,
} from '../types/chess';
import type {
  GameReviewResult,
  PositionEval,
  ReviewedMove,
  ReviewProgress,
} from '../types/review';
import {
  applyMove,
  evaluateGameResult,
  getMaterialSummary,
  getTurn,
  isPromotionMove,
  movesToPgn,
  parseUci,
  pgnToRecordedMoves,
  START_FEN,
} from './chessRules';
import { runGameReview } from '../engine/gameReview';
import { BADGE_META } from '../engine/badges';
import {
  defaultTransport,
  SupabaseGameTransport,
  type GameTransport,
} from '../extensions/transport';
import {
  nullCoachProvider,
  type CoachCommentaryProvider,
} from '../extensions/coach';
import { playGameEndSound, playMoveFeedback } from '../audio/chessSounds';
import type { BoardArrow, SquareBadgeOverlay } from '../components/ChessBoard';

export interface PendingPromotion {
  from: Square;
  to: Square;
  color: PieceColor;
}

export interface UseChessGameOptions {
  initialMoves?: RecordedMove[];
  initialResignedBy?: PieceColor | null;
  onStateChange?: (state: {
    moves: RecordedMove[];
    resignedBy: PieceColor | null;
  }) => void;
}

export function useChessGame(
  transport: GameTransport = defaultTransport,
  coachProvider: CoachCommentaryProvider = nullCoachProvider,
  options?: UseChessGameOptions
) {
  const [moves, setMoves] = useState<RecordedMove[]>(
    () => options?.initialMoves ?? []
  );
  const [resignedBy, setResignedBy] = useState<PieceColor | null>(
    () => options?.initialResignedBy ?? null
  );
  const [viewPly, setViewPly] = useState<number>(
    () => options?.initialMoves?.length ?? 0
  );
  const [pendingPromotion, setPendingPromotion] =
    useState<PendingPromotion | null>(null);

  const [reviewProgress, setReviewProgress] = useState<ReviewProgress>({
    status: 'idle',
    current: 0,
    total: 0,
  });
  const [reviewResult, setReviewResult] = useState<GameReviewResult | null>(
    null
  );
  const [coachComment, setCoachComment] = useState<string | null>(null);

  const reviewAbortRef = useRef<AbortController | null>(null);
  const onStateChangeRef = useRef(options?.onStateChange);
  onStateChangeRef.current = options?.onStateChange;

  const controllableSides = useMemo(
    () => transport.getControllableSides(),
    [transport]
  );

  const currentFen = useMemo(
    () => (moves.length === 0 ? START_FEN : moves[moves.length - 1].fenAfter),
    [moves]
  );

  const historyFens = useMemo(
    () => [START_FEN, ...moves.map((m) => m.fenAfter)],
    [moves]
  );

  const displayedFen = historyFens[viewPly] ?? currentFen;
  const liveTurn = useMemo(() => getTurn(currentFen), [currentFen]);
  const displayedTurn = useMemo(() => getTurn(displayedFen), [displayedFen]);

  const gameResult: GameResult = useMemo(
    () => evaluateGameResult(currentFen, resignedBy, historyFens),
    [currentFen, resignedBy, historyFens]
  );

  const material = useMemo(
    () => getMaterialSummary(displayedFen),
    [displayedFen]
  );

  const isReviewMode = reviewResult !== null;
  const isViewingLatest = viewPly === moves.length;
  const interactive =
    gameResult.status === 'playing' && isViewingLatest && !isReviewMode;

  const displayedLastMove = useMemo(() => {
    if (viewPly <= 0) return null;
    const m = moves[viewPly - 1];
    return m ? { from: m.from, to: m.to } : null;
  }, [moves, viewPly]);

  const activeReviewedMove: ReviewedMove | null = useMemo(() => {
    if (!reviewResult || viewPly <= 0) return null;
    return reviewResult.moves[viewPly - 1] ?? null;
  }, [reviewResult, viewPly]);

  const activeEvaluation: PositionEval | null = useMemo(() => {
    if (!reviewResult) return null;
    if (viewPly <= 0) return reviewResult.startEval;
    return reviewResult.moves[viewPly - 1]?.evalAfter ?? null;
  }, [reviewResult, viewPly]);

  const moveBadgeOverlay: SquareBadgeOverlay | null = useMemo(() => {
    if (!activeReviewedMove) return null;
    return {
      square: activeReviewedMove.move.to,
      badge: BADGE_META[activeReviewedMove.classification],
    };
  }, [activeReviewedMove]);

  const bestMoveArrow: BoardArrow | null = useMemo(() => {
    if (!activeReviewedMove) return null;
    const { bestMoveUci, move, classification } = activeReviewedMove;
    if (!bestMoveUci || bestMoveUci === move.uci || classification === 'book') {
      return null;
    }
    const parsed = parseUci(bestMoveUci);
    if (!parsed) return null;
    return {
      from: parsed.from,
      to: parsed.to,
    };
  }, [activeReviewedMove]);

  // Taşıyıcı dinleyicilerinin güncel oyun durumuna abonelik yenilemeden erişmesi için ref
  const latestStateRef = useRef({
    moves,
    currentFen,
    historyFens,
    liveTurn,
    resignedBy,
    gameResult,
    viewPly,
    controllableSides,
  });
  latestStateRef.current = {
    moves,
    currentFen,
    historyFens,
    liveTurn,
    resignedBy,
    gameResult,
    viewPly,
    controllableSides,
  };

  useEffect(() => {
    onStateChangeRef.current?.({ moves, resignedBy });
  }, [moves, resignedBy]);

  // İleride bağlanacak Türkçe koç yorum motoru kancası
  useEffect(() => {
    if (!activeReviewedMove) {
      setCoachComment(null);
      return;
    }

    let cancelled = false;
    const ctx = {
      ply: activeReviewedMove.ply,
      san: activeReviewedMove.move.san,
      uci: activeReviewedMove.move.uci,
      fenBefore: activeReviewedMove.move.fenBefore,
      fenAfter: activeReviewedMove.move.fenAfter,
      bestMoveUci: activeReviewedMove.bestMoveUci,
      bestMoveSan: activeReviewedMove.bestMoveSan,
      classification: activeReviewedMove.classification,
      winLoss: activeReviewedMove.winLoss,
      evalBefore: activeReviewedMove.evalBefore.score,
      evalAfter: activeReviewedMove.evalAfter.score,
    };

    Promise.resolve(coachProvider.getComment(ctx)).then((comment) => {
      if (!cancelled) setCoachComment(comment);
    });

    return () => {
      cancelled = true;
    };
  }, [activeReviewedMove, coachProvider]);

  const commitLocalMove = useCallback(
    (attempt: MoveAttempt) => {
      const state = latestStateRef.current;
      if (state.gameResult.status !== 'playing') return;
      if (!state.controllableSides.includes(state.liveTurn)) return;

      const recorded = applyMove(
        state.currentFen,
        attempt,
        state.moves.length + 1
      );
      if (!recorded) return;

      const nextHistory = [...state.historyFens, recorded.fenAfter];
      const nextResult = evaluateGameResult(
        recorded.fenAfter,
        state.resignedBy,
        nextHistory
      );

      void transport.submitMove(attempt);
      setMoves((prev) => [...prev, recorded]);
      setViewPly(state.moves.length + 1);
      playMoveFeedback(recorded, nextResult);
    },
    [transport]
  );

  // Online multiplayer için uzak hamle, pes ve PGN senkronizasyon dinleyicileri
  useEffect(() => {
    const unsubMove = transport.onRemoteMove((attempt) => {
      const state = latestStateRef.current;
      if (state.gameResult.status !== 'playing') return;
      // Online modda yalnızca rakibin sırasındaki hamle kabul edilir
      if (
        transport.mode === 'online' &&
        state.controllableSides.includes(state.liveTurn)
      ) {
        return;
      }

      // Gelen her hamle yerel chess.js kurallarıyla doğrulanır
      const recorded = applyMove(
        state.currentFen,
        attempt,
        state.moves.length + 1
      );
      if (!recorded) return;

      const nextHistory = [...state.historyFens, recorded.fenAfter];
      const nextResult = evaluateGameResult(
        recorded.fenAfter,
        state.resignedBy,
        nextHistory
      );

      const wasAtLatest = state.viewPly === state.moves.length;
      setMoves((prev) => [...prev, recorded]);
      if (wasAtLatest) {
        setViewPly(state.moves.length + 1);
      }
      playMoveFeedback(recorded, nextResult);
    });

    const unsubResign = transport.onRemoteResign((side) => {
      const state = latestStateRef.current;
      if (state.gameResult.status !== 'playing') return;
      setResignedBy(side);
      playGameEndSound();
    });

    let unsubSyncReq: (() => void) | undefined;
    let unsubSyncState: (() => void) | undefined;

    if (transport instanceof SupabaseGameTransport) {
      unsubSyncReq = transport.onSyncRequest(() => {
        const state = latestStateRef.current;
        if (state.moves.length === 0 && !state.resignedBy) return;
        void transport.sendSyncState({
          pgn: movesToPgn(state.moves),
          resignedBy: state.resignedBy,
        });
      });

      unsubSyncState = transport.onSyncState((remote) => {
        const state = latestStateRef.current;
        const parsedMoves = pgnToRecordedMoves(remote.pgn);
        if (!parsedMoves) return;

        const hasNewerMoves = parsedMoves.length > state.moves.length;
        const hasNewResign =
          parsedMoves.length === state.moves.length &&
          remote.resignedBy !== null &&
          state.resignedBy === null;

        if (!hasNewerMoves && !hasNewResign) return;

        if (hasNewerMoves) {
          setMoves(parsedMoves);
          setViewPly(parsedMoves.length);
          const lastMove = parsedMoves[parsedMoves.length - 1];
          if (lastMove) {
            const nextFens = [START_FEN, ...parsedMoves.map((m) => m.fenAfter)];
            const nextRes = evaluateGameResult(
              lastMove.fenAfter,
              remote.resignedBy,
              nextFens
            );
            playMoveFeedback(lastMove, nextRes);
          }
        }
        if (remote.resignedBy && !state.resignedBy) {
          setResignedBy(remote.resignedBy);
          if (!hasNewerMoves) {
            playGameEndSound();
          }
        }
      });
    }

    return () => {
      unsubMove();
      unsubResign();
      unsubSyncReq?.();
      unsubSyncState?.();
    };
  }, [transport]);

  const handleMoveAttempt = useCallback(
    (from: Square, to: Square) => {
      if (!interactive) return;
      if (!controllableSides.includes(liveTurn)) return;

      if (isPromotionMove(currentFen, from, to)) {
        setPendingPromotion({ from, to, color: liveTurn });
        return;
      }

      commitLocalMove({ from, to });
    },
    [interactive, controllableSides, currentFen, liveTurn, commitLocalMove]
  );

  const handleSelectPromotion = useCallback(
    (piece: PromotionPiece) => {
      if (!pendingPromotion) return;
      const { from, to } = pendingPromotion;
      setPendingPromotion(null);
      commitLocalMove({ from, to, promotion: piece });
    },
    [pendingPromotion, commitLocalMove]
  );

  const handleCancelPromotion = useCallback(() => {
    setPendingPromotion(null);
  }, []);

  const resignSide: PieceColor =
    transport.mode === 'online'
      ? (controllableSides[0] ?? liveTurn)
      : liveTurn;

  const handleResign = useCallback(() => {
    if (gameResult.status !== 'playing') return;
    void transport.resign(resignSide);
    setResignedBy(resignSide);
    playGameEndSound();
  }, [gameResult.status, resignSide, transport]);

  const cancelReview = useCallback(() => {
    reviewAbortRef.current?.abort();
    reviewAbortRef.current = null;
    setReviewProgress({ status: 'idle', current: 0, total: 0 });
  }, []);

  const hydrateGame = useCallback(
    (nextMoves: RecordedMove[], nextResignedBy: PieceColor | null = null) => {
      reviewAbortRef.current?.abort();
      reviewAbortRef.current = null;
      setMoves(nextMoves);
      setResignedBy(nextResignedBy);
      setViewPly(nextMoves.length);
      setPendingPromotion(null);
      setReviewResult(null);
      setReviewProgress({ status: 'idle', current: 0, total: 0 });
      setCoachComment(null);
    },
    []
  );

  const handleNewGame = useCallback(() => {
    hydrateGame([], null);
  }, [hydrateGame]);

  const startReview = useCallback(async () => {
    if (moves.length === 0) return;

    reviewAbortRef.current?.abort();
    const controller = new AbortController();
    reviewAbortRef.current = controller;

    try {
      const result = await runGameReview({
        moves,
        signal: controller.signal,
        onProgress: setReviewProgress,
      });
      setReviewResult(result);
      // Analiz bitince ilk hamleden veya son hamleden gezinmeye hazır tut
      setViewPly(1);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setReviewProgress({ status: 'idle', current: 0, total: 0 });
        return;
      }
      setReviewProgress({
        status: 'error',
        current: 0,
        total: moves.length + 1,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (reviewAbortRef.current === controller) {
        reviewAbortRef.current = null;
      }
    }
  }, [moves]);

  // Klavye ok tuşları ile hamleler arasında gezinme
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (moves.length === 0 || pendingPromotion) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setViewPly((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setViewPly((p) => Math.min(moves.length, p + 1));
      } else if (e.key === 'Home' || e.key === 'ArrowUp') {
        e.preventDefault();
        setViewPly(0);
      } else if (e.key === 'End' || e.key === 'ArrowDown') {
        e.preventDefault();
        setViewPly(moves.length);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moves.length, pendingPromotion]);

  useEffect(() => {
    return () => {
      reviewAbortRef.current?.abort();
    };
  }, []);

  return {
    moves,
    displayedFen,
    liveTurn,
    displayedTurn,
    gameResult,
    material,
    viewPly,
    setViewPly,
    interactive,
    controllableSides,
    resignSide,
    displayedLastMove,
    pendingPromotion,
    handleMoveAttempt,
    handleSelectPromotion,
    handleCancelPromotion,
    handleResign,
    handleNewGame,
    hydrateGame,
    isReviewMode,
    reviewProgress,
    reviewResult,
    activeReviewedMove,
    activeEvaluation,
    moveBadgeOverlay,
    bestMoveArrow,
    coachComment,
    startReview,
    cancelReview,
  };
}
