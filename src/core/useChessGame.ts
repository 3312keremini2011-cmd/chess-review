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
  SingleReviewDepth,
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
  type GameEndOverride,
} from './chessRules';
import {
  DEFAULT_SINGLE_REVIEW_DEPTH,
  runGameReview,
} from '../engine/gameReview';
import { BADGE_META } from '../engine/badges';
import {
  BotEngineController,
  type BotElo,
  type EvilMittensMoveResult,
  type EvilMittensTelemetryUpdate,
} from '../engine/botPlayer';
import type { EvilMittensPlayStyle } from '../engine/evilMittensBrain';
import { detectOpening, type OpeningInfo } from '../engine/openingBook';
import { StockfishClient } from '../engine/stockfishClient';
import {
  defaultTransport,
  SupabaseGameTransport,
  type GameTransport,
} from '../extensions/transport';
import {
  buildCoachContextFromReviewedMove,
  turkishCoachProvider,
  type CoachCommentaryProvider,
  type CoachFeedback,
} from '../extensions/coach';
import { playGameEndSound, playMoveFeedback } from '../audio/chessSounds';
import type { BoardArrow, SquareBadgeOverlay } from '../components/ChessBoard';
import type { BotOpponentType } from '../components/SidePanel';

export interface PendingPromotion {
  from: Square;
  to: Square;
  color: PieceColor;
}

export interface BotGameConfig {
  opponentType?: BotOpponentType;
  elo: BotElo;
  playerColor: PieceColor;
  evilMittensStyle?: EvilMittensPlayStyle;
}

export interface UseChessGameOptions {
  initialMoves?: RecordedMove[];
  initialResignedBy?: PieceColor | null;
  initialStartFen?: string;
  botConfig?: BotGameConfig | null;
  clocks?: { w: number; b: number } | null;
  incrementMs?: number;
  pauseBotReply?: boolean;
  autoQueenPromotion?: boolean;
  onMoveCommitted?: (moverColor: PieceColor) => void;
  onPlayerMoveCommitted?: (move: RecordedMove) => void;
  onBotMoveResult?: (
    result: EvilMittensMoveResult,
    move: RecordedMove
  ) => void;
  onEvilMittensTelemetry?: (update: EvilMittensTelemetryUpdate) => void;
  onStateChange?: (state: {
    moves: RecordedMove[];
    resignedBy: PieceColor | null;
  }) => void;
}

export function useChessGame(
  transport: GameTransport = defaultTransport,
  coachProvider: CoachCommentaryProvider = turkishCoachProvider,
  options?: UseChessGameOptions
) {
  const botConfig = options?.botConfig ?? null;
  const pauseBotReply = Boolean(options?.pauseBotReply);
  const autoQueenPromotion = Boolean(options?.autoQueenPromotion);

  const [startFen, setStartFen] = useState<string>(
    () => options?.initialStartFen ?? START_FEN
  );
  const [moves, setMoves] = useState<RecordedMove[]>(
    () => options?.initialMoves ?? []
  );
  const [resignedBy, setResignedBy] = useState<PieceColor | null>(
    () => options?.initialResignedBy ?? null
  );
  const [overrideEnd, setOverrideEnd] = useState<GameEndOverride | null>(null);
  const [viewPly, setViewPly] = useState<number>(
    () => options?.initialMoves?.length ?? 0
  );
  const [pendingPromotion, setPendingPromotion] =
    useState<PendingPromotion | null>(null);
  const [botThinking, setBotThinking] = useState(false);
  const [hintArrow, setHintArrow] = useState<BoardArrow | null>(null);
  const [hintLoading, setHintLoading] = useState(false);

  const [reviewDepth, setReviewDepth] = useState<SingleReviewDepth>(
    DEFAULT_SINGLE_REVIEW_DEPTH
  );
  const [reviewProgress, setReviewProgress] = useState<ReviewProgress>({
    status: 'idle',
    current: 0,
    total: 0,
  });
  const [reviewResult, setReviewResult] = useState<GameReviewResult | null>(
    null
  );
  const [coachComment, setCoachComment] = useState<string | null>(null);
  const [coachFeedback, setCoachFeedback] = useState<CoachFeedback | null>(null);

  const reviewAbortRef = useRef<AbortController | null>(null);
  const botAbortRef = useRef<AbortController | null>(null);
  const hintAbortRef = useRef<AbortController | null>(null);
  const botControllerRef = useRef<BotEngineController | null>(null);
  const prevBotOpponentRef = useRef<BotOpponentType | null>(null);
  const evilMittensPrevEvalCpRef = useRef<number | null>(null);
  const evilMittensStreakRef = useRef<number>(0);
  const reviewDepthRef = useRef<SingleReviewDepth>(reviewDepth);
  reviewDepthRef.current = reviewDepth;
  const clocksRef = useRef(options?.clocks ?? null);
  clocksRef.current = options?.clocks ?? null;
  const incrementMsRef = useRef(options?.incrementMs ?? 0);
  incrementMsRef.current = options?.incrementMs ?? 0;
  const onStateChangeRef = useRef(options?.onStateChange);
  onStateChangeRef.current = options?.onStateChange;
  const onMoveCommittedRef = useRef(options?.onMoveCommitted);
  onMoveCommittedRef.current = options?.onMoveCommitted;
  const onPlayerMoveCommittedRef = useRef(options?.onPlayerMoveCommitted);
  onPlayerMoveCommittedRef.current = options?.onPlayerMoveCommitted;
  const onBotMoveResultRef = useRef(options?.onBotMoveResult);
  onBotMoveResultRef.current = options?.onBotMoveResult;
  const onEvilMittensTelemetryRef = useRef(options?.onEvilMittensTelemetry);
  onEvilMittensTelemetryRef.current = options?.onEvilMittensTelemetry;

  const controllableSides = useMemo<PieceColor[]>(() => {
    if (botConfig && transport.mode === 'local') {
      return [botConfig.playerColor];
    }
    return transport.getControllableSides();
  }, [botConfig, transport]);

  const currentFen = useMemo(
    () => (moves.length === 0 ? startFen : moves[moves.length - 1].fenAfter),
    [moves, startFen]
  );

  const historyFens = useMemo(
    () => [startFen, ...moves.map((m) => m.fenAfter)],
    [moves, startFen]
  );

  const detectedOpening: OpeningInfo | null = useMemo(
    () => (startFen === START_FEN ? detectOpening(historyFens) : null),
    [historyFens, startFen]
  );

  const displayedFen = historyFens[viewPly] ?? currentFen;
  const liveTurn = useMemo(() => getTurn(currentFen), [currentFen]);
  const displayedTurn = useMemo(() => getTurn(displayedFen), [displayedFen]);

  const gameResult: GameResult = useMemo(
    () => evaluateGameResult(currentFen, resignedBy, historyFens, overrideEnd),
    [currentFen, resignedBy, historyFens, overrideEnd]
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
      ply: activeReviewedMove.ply,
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
    startFen,
    moves,
    currentFen,
    historyFens,
    liveTurn,
    resignedBy,
    overrideEnd,
    gameResult,
    viewPly,
    controllableSides,
  });
  latestStateRef.current = {
    startFen,
    moves,
    currentFen,
    historyFens,
    liveTurn,
    resignedBy,
    overrideEnd,
    gameResult,
    viewPly,
    controllableSides,
  };

  useEffect(() => {
    onStateChangeRef.current?.({ moves, resignedBy });
  }, [moves, resignedBy]);

  // Konum değiştiğinde eski ipucu okunu temizle
  useEffect(() => {
    setHintArrow(null);
  }, [currentFen, isReviewMode]);

  // Türkçe koç yorum ve mimik/video motoru kancası
  useEffect(() => {
    if (!activeReviewedMove) {
      setCoachComment(null);
      setCoachFeedback(null);
      return;
    }

    let cancelled = false;
    const ctx = buildCoachContextFromReviewedMove(
      activeReviewedMove,
      detectedOpening?.name ?? null
    );

    if (coachProvider.getFeedback) {
      Promise.resolve(coachProvider.getFeedback(ctx)).then((feedback) => {
        if (cancelled) return;
        setCoachFeedback(feedback);
        setCoachComment(feedback?.comment ?? null);
      });
    } else {
      Promise.resolve(coachProvider.getComment(ctx)).then((comment) => {
        if (cancelled) return;
        setCoachComment(comment);
        setCoachFeedback(
          comment
            ? {
                headline: BADGE_META[activeReviewedMove.classification].shortLabel,
                comment,
                mood: activeReviewedMove.classification,
                videoClip: null,
                isRookSacrifice: false,
              }
            : null
        );
      });
    }

    return () => {
      cancelled = true;
    };
  }, [activeReviewedMove, coachProvider, detectedOpening?.name]);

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
        nextHistory,
        state.overrideEnd
      );

      void transport.submitMove(attempt);
      setHintArrow(null);
      setMoves((prev) => [...prev, recorded]);
      setViewPly(state.moves.length + 1);
      onMoveCommittedRef.current?.(recorded.color);
      onPlayerMoveCommittedRef.current?.(recorded);
      playMoveFeedback(recorded, nextResult);
    },
    [transport]
  );

  // Online multiplayer için uzak hamle, pes, süre aşımı ve PGN senkronizasyon dinleyicileri
  useEffect(() => {
    const unsubMove = transport.onRemoteMove((attempt) => {
      const state = latestStateRef.current;
      if (state.gameResult.status !== 'playing') return;
      if (
        transport.mode === 'online' &&
        state.controllableSides.includes(state.liveTurn)
      ) {
        return;
      }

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
        nextHistory,
        state.overrideEnd
      );

      const wasAtLatest = state.viewPly === state.moves.length;
      setMoves((prev) => [...prev, recorded]);
      if (wasAtLatest) {
        setViewPly(state.moves.length + 1);
      }
      onMoveCommittedRef.current?.(recorded.color);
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
    let unsubTimeout: (() => void) | undefined;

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
            const nextFens = [
              state.startFen,
              ...parsedMoves.map((m) => m.fenAfter),
            ];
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

      unsubTimeout = transport.onRemoteTimeout((loser) => {
        const state = latestStateRef.current;
        if (state.gameResult.status !== 'playing') return;
        const winner: PieceColor = loser === 'w' ? 'b' : 'w';
        setOverrideEnd({
          winner,
          reason: 'timeout',
        });
        playGameEndSound();
      });
    }

    return () => {
      unsubMove();
      unsubResign();
      unsubSyncReq?.();
      unsubSyncState?.();
      unsubTimeout?.();
    };
  }, [transport]);

  const handleMoveAttempt = useCallback(
    (from: Square, to: Square) => {
      if (!interactive) return;
      if (!controllableSides.includes(liveTurn)) return;

      if (isPromotionMove(currentFen, from, to)) {
        if (autoQueenPromotion) {
          commitLocalMove({ from, to, promotion: 'q' });
          return;
        }
        setPendingPromotion({ from, to, color: liveTurn });
        return;
      }

      commitLocalMove({ from, to });
    },
    [
      interactive,
      controllableSides,
      currentFen,
      liveTurn,
      autoQueenPromotion,
      commitLocalMove,
    ]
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
    botConfig && transport.mode === 'local'
      ? botConfig.playerColor
      : transport.mode === 'online'
        ? (controllableSides[0] ?? liveTurn)
        : liveTurn;

  const handleResign = useCallback(() => {
    if (gameResult.status !== 'playing') return;
    botAbortRef.current?.abort();
    botAbortRef.current = null;
    setBotThinking(false);
    void transport.resign(resignSide);
    setResignedBy(resignSide);
    playGameEndSound();
  }, [gameResult.status, resignSide, transport]);

  const handleAgreeDraw = useCallback(() => {
    if (latestStateRef.current.gameResult.status !== 'playing') return;
    botAbortRef.current?.abort();
    botAbortRef.current = null;
    setBotThinking(false);
    setOverrideEnd({
      winner: 'draw',
      reason: 'draw_agreement',
    });
    playGameEndSound();
  }, []);

  const handleTimeout = useCallback(
    (loser: PieceColor) => {
      if (latestStateRef.current.gameResult.status !== 'playing') return;
      botAbortRef.current?.abort();
      botAbortRef.current = null;
      setBotThinking(false);
      const winner: PieceColor = loser === 'w' ? 'b' : 'w';
      if (transport instanceof SupabaseGameTransport) {
        void transport.sendTimeout(loser);
      }
      setOverrideEnd({
        winner,
        reason: 'timeout',
      });
      playGameEndSound();
    },
    [transport]
  );

  const handleTakeback = useCallback(() => {
    if (transport.mode === 'online' || isReviewMode) return;
    const state = latestStateRef.current;
    if (state.moves.length === 0) return;

    botAbortRef.current?.abort();
    botAbortRef.current = null;
    evilMittensPrevEvalCpRef.current = null;
    evilMittensStreakRef.current = 0;
    setBotThinking(false);
    setPendingPromotion(null);
    setHintArrow(null);
    setResignedBy(null);
    setOverrideEnd(null);

    let removeCount = 1;
    if (botConfig) {
      // Bot modunda oyuncunun kendi sırasına dön
      if (state.liveTurn === botConfig.playerColor && state.moves.length >= 2) {
        removeCount = 2;
      } else {
        removeCount = 1;
      }
    }

    const nextMoves = state.moves.slice(
      0,
      Math.max(0, state.moves.length - removeCount)
    );
    setMoves(nextMoves);
    setViewPly(nextMoves.length);
  }, [botConfig, isReviewMode, transport.mode]);

  const rollbackLastMove = useCallback(() => {
    const state = latestStateRef.current;
    if (state.moves.length === 0) return;

    botAbortRef.current?.abort();
    botAbortRef.current = null;
    evilMittensPrevEvalCpRef.current = null;
    evilMittensStreakRef.current = 0;
    setBotThinking(false);
    setPendingPromotion(null);
    setHintArrow(null);
    setResignedBy(null);
    setOverrideEnd(null);

    const nextMoves = state.moves.slice(0, -1);
    setMoves(nextMoves);
    setViewPly(nextMoves.length);
  }, []);

  const cancelReview = useCallback(() => {
    reviewAbortRef.current?.abort();
    reviewAbortRef.current = null;
    setReviewProgress({ status: 'idle', current: 0, total: 0 });
  }, []);

  const hydrateGame = useCallback(
    (
      nextMoves: RecordedMove[],
      nextResignedBy: PieceColor | null = null,
      nextStartFen: string = START_FEN,
      nextOverrideEnd: GameEndOverride | null = null
    ) => {
      reviewAbortRef.current?.abort();
      reviewAbortRef.current = null;
      botAbortRef.current?.abort();
      botAbortRef.current = null;
      hintAbortRef.current?.abort();
      hintAbortRef.current = null;
      evilMittensPrevEvalCpRef.current = null;
      evilMittensStreakRef.current = 0;
      setBotThinking(false);
      setHintArrow(null);
      setHintLoading(false);
      setStartFen(nextStartFen);
      setMoves(nextMoves);
      setResignedBy(nextResignedBy);
      setOverrideEnd(nextOverrideEnd);
      setViewPly(nextMoves.length);
      setPendingPromotion(null);
      setReviewResult(null);
      setReviewProgress({ status: 'idle', current: 0, total: 0 });
      setCoachComment(null);
    },
    []
  );

  const handleNewGame = useCallback(() => {
    hydrateGame([], null, START_FEN, null);
  }, [hydrateGame]);

  const requestHint = useCallback(async () => {
    const state = latestStateRef.current;
    if (
      transport.mode === 'online' ||
      state.gameResult.status !== 'playing' ||
      isReviewMode ||
      hintLoading
    ) {
      return;
    }

    hintAbortRef.current?.abort();
    const controller = new AbortController();
    hintAbortRef.current = controller;
    setHintLoading(true);

    const client = new StockfishClient();
    try {
      await client.init(1, controller.signal);
      await client.resetFullStrength(1, controller.signal);
      const evaluation = await client.evaluatePosition(
        state.currentFen,
        10,
        controller.signal
      );
      if (controller.signal.aborted) return;
      const parsed = parseUci(evaluation.bestMoveUci);
      if (parsed) {
        setHintArrow({
          from: parsed.from,
          to: parsed.to,
          color: 'rgba(92, 156, 230, 0.9)',
        });
      }
    } catch {
      // İptal veya motor hatası sessizce geçilir
    } finally {
      client.terminate();
      if (hintAbortRef.current === controller) {
        hintAbortRef.current = null;
        setHintLoading(false);
      }
    }
  }, [hintLoading, isReviewMode, transport.mode]);

  // Bot dışı moda veya Evil Mittens'tan başka rakibe geçildiğinde motoru kapatıp belleği iade et
  useEffect(() => {
    const nextOpponent: BotOpponentType | null =
      botConfig && transport.mode === 'local'
        ? (botConfig.opponentType ?? 'bot')
        : null;
    const prevOpponent = prevBotOpponentRef.current;
    prevBotOpponentRef.current = nextOpponent;

    if (!nextOpponent || (prevOpponent === 'evil_mittens' && nextOpponent !== 'evil_mittens')) {
      botAbortRef.current?.abort();
      botAbortRef.current = null;
      evilMittensPrevEvalCpRef.current = null;
      evilMittensStreakRef.current = 0;
      setBotThinking(false);
      void botControllerRef.current?.resetAndTerminate();
    }
  }, [botConfig, transport.mode]);

  // Bot modunda sıra bota geçtiğinde ELO profiline veya Evil Mittens beynine göre hamle üret
  useEffect(() => {
    if (
      !botConfig ||
      pauseBotReply ||
      transport.mode !== 'local' ||
      gameResult.status !== 'playing' ||
      isReviewMode ||
      liveTurn === botConfig.playerColor
    ) {
      setBotThinking(false);
      return undefined;
    }

    if (!botControllerRef.current) {
      botControllerRef.current = new BotEngineController();
    }

    const controller = new AbortController();
    botAbortRef.current = controller;
    setBotThinking(true);

    const fenAtRequest = currentFen;
    const nextPly = moves.length + 1;
    const isEvilMittens = botConfig.opponentType === 'evil_mittens';

    const commitBotAttempt = (
      attempt: MoveAttempt,
      evilResult?: EvilMittensMoveResult
    ) => {
      if (controller.signal.aborted) return;
      const state = latestStateRef.current;
      if (
        state.gameResult.status !== 'playing' ||
        state.currentFen !== fenAtRequest
      ) {
        return;
      }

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
        nextHistory,
        state.overrideEnd
      );

      const wasAtLatest = state.viewPly === state.moves.length;
      setMoves((prev) => [...prev, recorded]);
      if (wasAtLatest) {
        setViewPly(state.moves.length + 1);
      }
      onMoveCommittedRef.current?.(recorded.color);
      playMoveFeedback(recorded, nextResult);
      if (evilResult) {
        onBotMoveResultRef.current?.(evilResult, recorded);
      }
    };

    const requestPromise = isEvilMittens
      ? botControllerRef.current
          .selectEvilMittensMove({
            startFen: latestStateRef.current.startFen,
            fen: fenAtRequest,
            uciMoves: latestStateRef.current.moves.map((m) => m.uci),
            historyFens: latestStateRef.current.historyFens,
            nextPly,
            botColor: botConfig.playerColor === 'w' ? 'b' : 'w',
            playStyle: botConfig.evilMittensStyle ?? 'cat_and_mouse',
            clocks: clocksRef.current,
            incrementMs: incrementMsRef.current,
            prevBotEvalCp: evilMittensPrevEvalCpRef.current,
            catAndMouseStreak: evilMittensStreakRef.current,
            signal: controller.signal,
            onTelemetry: (update) => {
              onEvilMittensTelemetryRef.current?.(update);
            },
          })
          .then((result) => {
            if (controller.signal.aborted || !result) return;
            evilMittensPrevEvalCpRef.current = result.botEvalCp;
            evilMittensStreakRef.current = result.catAndMouseStreak;
            commitBotAttempt(result.attempt, result);
          })
      : botControllerRef.current
          .selectMove(fenAtRequest, nextPly, botConfig.elo, controller.signal)
          .then((attempt) => {
            if (controller.signal.aborted || !attempt) return;
            commitBotAttempt(attempt);
          });

    requestPromise
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        void botControllerRef.current?.resetAndTerminate();
      })
      .finally(() => {
        if (botAbortRef.current === controller) {
          botAbortRef.current = null;
          setBotThinking(false);
        }
      });

    return () => {
      controller.abort();
      if (botAbortRef.current === controller) {
        botAbortRef.current = null;
      }
      setBotThinking(false);
    };
  }, [
    botConfig,
    pauseBotReply,
    transport.mode,
    gameResult.status,
    isReviewMode,
    liveTurn,
    currentFen,
    moves.length,
  ]);

  const startReview = useCallback(
    async (
      movesOverride?: RecordedMove[],
      depthOverride?: SingleReviewDepth
    ) => {
      const targetMoves = movesOverride ?? latestStateRef.current.moves;
      if (targetMoves.length === 0) return;

      const targetDepth = depthOverride ?? reviewDepthRef.current;
      setReviewDepth(targetDepth);
      reviewDepthRef.current = targetDepth;

      reviewAbortRef.current?.abort();
      botAbortRef.current?.abort();
      botAbortRef.current = null;
      hintAbortRef.current?.abort();
      hintAbortRef.current = null;
      setBotThinking(false);
      setHintArrow(null);
      setHintLoading(false);

      // Kritik motor sıfırlama: Game Review başlamadan önce bot motorunu tam güce sıfırla ve kapat
      await botControllerRef.current?.resetAndTerminate();

      const controller = new AbortController();
      reviewAbortRef.current = controller;

      try {
        const result = await runGameReview({
          moves: targetMoves,
          depth: targetDepth,
          signal: controller.signal,
          onProgress: setReviewProgress,
        });
        setReviewResult((prev) => {
          if (!prev) {
            setViewPly(1);
          } else {
            setViewPly((p) => Math.max(0, Math.min(targetMoves.length, p)));
          }
          return result;
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setReviewProgress({ status: 'idle', current: 0, total: 0 });
          setReviewResult((existing) => {
            if (existing && (existing.depth === 12 || existing.depth === 15)) {
              setReviewDepth(existing.depth);
              reviewDepthRef.current = existing.depth;
            }
            return existing;
          });
          return;
        }
        setReviewProgress({
          status: 'error',
          current: 0,
          total: targetMoves.length + 1,
          depth: targetDepth,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        if (reviewAbortRef.current === controller) {
          reviewAbortRef.current = null;
        }
      }
    },
    []
  );

  const selectReviewDepth = useCallback(
    (nextDepth: SingleReviewDepth) => {
      setReviewDepth(nextDepth);
      reviewDepthRef.current = nextDepth;

      const isCurrentlyAnalyzing =
        reviewProgress.status === 'loading_engine' ||
        reviewProgress.status === 'analyzing';

      // Maç zaten analiz edildiyse veya başka derinlikte analiz sürüyorsa yeni derinlikle yeniden analiz başlat
      if (
        (reviewResult && reviewResult.depth !== nextDepth) ||
        (isCurrentlyAnalyzing && reviewProgress.depth !== nextDepth)
      ) {
        void startReview(undefined, nextDepth);
      }
    },
    [reviewProgress.depth, reviewProgress.status, reviewResult, startReview]
  );

  // Klavye ok tuşları ile hamleler arasında gezinme
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (moves.length === 0 || pendingPromotion) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLVideoElement ||
        e.target instanceof HTMLAudioElement
      ) {
        return;
      }
      if (document.querySelector('dialog[open]')) {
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
      botAbortRef.current?.abort();
      hintAbortRef.current?.abort();
      void botControllerRef.current?.resetAndTerminate();
    };
  }, []);

  return {
    startFen,
    moves,
    currentFen,
    displayedFen,
    liveTurn,
    displayedTurn,
    gameResult,
    material,
    detectedOpening,
    viewPly,
    setViewPly,
    interactive,
    controllableSides,
    resignSide,
    displayedLastMove,
    pendingPromotion,
    botThinking,
    hintArrow,
    hintLoading,
    requestHint,
    handleMoveAttempt,
    handleSelectPromotion,
    handleCancelPromotion,
    handleResign,
    handleAgreeDraw,
    handleTimeout,
    handleTakeback,
    rollbackLastMove,
    handleNewGame,
    hydrateGame,
    isReviewMode,
    reviewDepth,
    selectReviewDepth,
    reviewProgress,
    reviewResult,
    activeReviewedMove,
    activeEvaluation,
    moveBadgeOverlay,
    bestMoveArrow,
    coachComment,
    coachFeedback,
    startReview,
    cancelReview,
  };
}
