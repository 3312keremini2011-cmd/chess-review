import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PieceColor, RecordedMove } from './types/chess';
import { CapturedBar } from './components/CapturedBar';
import { ChessBoard } from './components/ChessBoard';
import { EvalBar } from './components/EvalBar';
import { PromotionDialog } from './components/PromotionDialog';
import { SidePanel, type OnlineRoomInfo } from './components/SidePanel';
import { movesToPgn, pgnToRecordedMoves } from './core/chessRules';
import { useChessGame } from './core/useChessGame';
import {
  clearOnlineSession,
  loadOnlineSession,
  saveOnlineSession,
} from './core/sessionPersistence';
import {
  defaultTransport,
  generateRoomCode,
  getSupabaseConfigError,
  isSupabaseConfigured,
  isValidRoomCode,
  MISSING_SUPABASE_ENV_MESSAGE,
  normalizeRoomCode,
  SupabaseGameTransport,
  type GameTransport,
  type TransportConnectionStatus,
} from './extensions/transport';
import { isSoundEnabled, setSoundEnabled } from './audio/chessSounds';

interface OnlineMeta {
  roomCode: string;
  playerColor: PieceColor;
  nonce: number;
}

interface InitialBootstrap {
  onlineMeta: OnlineMeta | null;
  initialMoves: RecordedMove[];
  initialResignedBy: PieceColor | null;
  warning: string | null;
}

function createPendingOnlineTransport(playerColor: PieceColor): GameTransport {
  return {
    mode: 'online',
    getControllableSides: () => [playerColor],
    submitMove: () => false,
    resign: () => {},
    onRemoteMove: () => () => {},
    onRemoteResign: () => () => {},
  };
}

function bootstrapInitialSession(
  supabaseConfigured: boolean,
  configError: string | null
): InitialBootstrap {
  const saved = loadOnlineSession();

  if (saved && supabaseConfigured) {
    const restoredMoves = pgnToRecordedMoves(saved.pgn) ?? [];
    return {
      onlineMeta: {
        roomCode: saved.roomCode,
        playerColor: saved.playerColor,
        nonce: 0,
      },
      initialMoves: restoredMoves,
      initialResignedBy: saved.resignedBy,
      warning: null,
    };
  }

  if (saved && !supabaseConfigured) {
    clearOnlineSession();
  }

  return {
    onlineMeta: null,
    initialMoves: [],
    initialResignedBy: null,
    warning: supabaseConfigured
      ? null
      : (configError ?? MISSING_SUPABASE_ENV_MESSAGE),
  };
}

export function App() {
  const supabaseConfigError = useMemo(() => getSupabaseConfigError(), []);
  const supabaseConfigured = useMemo(() => isSupabaseConfigured(), []);
  const initialRef = useRef<InitialBootstrap | null>(null);
  if (!initialRef.current) {
    initialRef.current = bootstrapInitialSession(
      supabaseConfigured,
      supabaseConfigError
    );
  }
  const initial = initialRef.current;

  const [onlineMeta, setOnlineMeta] = useState<OnlineMeta | null>(
    () => initial.onlineMeta
  );
  const [transport, setTransport] = useState<GameTransport>(() =>
    initial.onlineMeta
      ? createPendingOnlineTransport(initial.onlineMeta.playerColor)
      : defaultTransport
  );
  const [connectionStatus, setConnectionStatus] =
    useState<TransportConnectionStatus>(() =>
      initial.onlineMeta ? 'connecting' : 'local'
    );
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [envWarning, setEnvWarning] = useState<string | null>(
    () => initial.warning
  );
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() =>
    isSoundEnabled()
  );

  // StrictMode uyumlu Supabase Realtime yaşam döngüsü
  useEffect(() => {
    if (!onlineMeta) {
      setTransport(defaultTransport);
      setConnectionStatus('local');
      setConnectionError(null);
      return undefined;
    }

    if (!supabaseConfigured) {
      clearOnlineSession();
      setOnlineMeta(null);
      setTransport(defaultTransport);
      setConnectionStatus('local');
      setConnectionError(null);
      setEnvWarning(supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE);
      return undefined;
    }

    let nextTransport: SupabaseGameTransport;
    try {
      nextTransport = new SupabaseGameTransport({
        roomCode: onlineMeta.roomCode,
        playerColor: onlineMeta.playerColor,
      });
    } catch (err) {
      clearOnlineSession();
      setOnlineMeta(null);
      setTransport(defaultTransport);
      setConnectionStatus('local');
      setConnectionError(null);
      setEnvWarning(
        err instanceof Error
          ? err.message
          : (supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE)
      );
      return undefined;
    }

    setTransport(nextTransport);
    const unsubStatus = nextTransport.onStatusChange((status, errMsg) => {
      setConnectionStatus(status);
      setConnectionError(errMsg ?? null);
    });

    return () => {
      unsubStatus();
      nextTransport.dispose();
    };
  }, [onlineMeta, supabaseConfigured, supabaseConfigError]);

  const handleStateChange = useCallback(
    (state: { moves: RecordedMove[]; resignedBy: PieceColor | null }) => {
      if (!onlineMeta) return;
      saveOnlineSession({
        mode: 'online',
        roomCode: onlineMeta.roomCode,
        playerColor: onlineMeta.playerColor,
        pgn: movesToPgn(state.moves),
        resignedBy: state.resignedBy,
      });
    },
    [onlineMeta]
  );

  const game = useChessGame(transport, undefined, {
    initialMoves: initial.initialMoves,
    initialResignedBy: initial.initialResignedBy,
    onStateChange: handleStateChange,
  });

  const handleToggleSound = useCallback(() => {
    setSoundEnabledState((prev) => {
      const next = !prev;
      setSoundEnabled(next);
      return next;
    });
  }, []);

  const switchToLocalMode = useCallback(() => {
    if (!onlineMeta) return;
    clearOnlineSession();
    setOnlineMeta(null);
    setConnectionError(null);
    setEnvWarning(
      supabaseConfigured
        ? null
        : (supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE)
    );
    game.hydrateGame([], null);
  }, [game, onlineMeta, supabaseConfigured, supabaseConfigError]);

  const handleCreateRoom = useCallback(() => {
    if (!supabaseConfigured) {
      setEnvWarning(supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE);
      return;
    }

    const roomCode = generateRoomCode(5);
    setEnvWarning(null);
    setConnectionError(null);
    setConnectionStatus('connecting');
    setTransport(createPendingOnlineTransport('w'));
    setOnlineMeta({
      roomCode,
      playerColor: 'w',
      nonce: Date.now(),
    });
    saveOnlineSession({
      mode: 'online',
      roomCode,
      playerColor: 'w',
      pgn: '',
      resignedBy: null,
    });
    game.hydrateGame([], null);
  }, [game, supabaseConfigured, supabaseConfigError]);

  const handleJoinRoom = useCallback(
    (rawCode: string) => {
      if (!supabaseConfigured) {
        setEnvWarning(supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE);
        return;
      }

      const roomCode = normalizeRoomCode(rawCode);
      if (!isValidRoomCode(roomCode)) return;

      setEnvWarning(null);
      setConnectionError(null);
      setConnectionStatus('connecting');
      setTransport(createPendingOnlineTransport('b'));
      setOnlineMeta({
        roomCode,
        playerColor: 'b',
        nonce: Date.now(),
      });
      saveOnlineSession({
        mode: 'online',
        roomCode,
        playerColor: 'b',
        pgn: '',
        resignedBy: null,
      });
      game.hydrateGame([], null);
    },
    [game, supabaseConfigured, supabaseConfigError]
  );

  const handleRetryConnection = useCallback(() => {
    setOnlineMeta((prev) => {
      if (!prev) return prev;
      setConnectionError(null);
      setConnectionStatus('connecting');
      return {
        ...prev,
        nonce: Date.now(),
      };
    });
  }, []);

  const showEvalBar = game.isReviewMode;
  const boardOrientation: PieceColor = onlineMeta?.playerColor ?? 'w';
  const topColor: PieceColor = boardOrientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = boardOrientation === 'w' ? 'w' : 'b';

  const getPlayerLabel = (color: PieceColor): string => {
    const base = color === 'w' ? 'Beyaz' : 'Siyah';
    if (!onlineMeta) return base;
    return onlineMeta.playerColor === color
      ? `${base} (Sen)`
      : `${base} (Rakip)`;
  };

  const onlineRoomInfo: OnlineRoomInfo | null = onlineMeta
    ? {
        roomCode: onlineMeta.roomCode,
        playerColor: onlineMeta.playerColor,
        status: connectionStatus,
        errorMessage: connectionError,
      }
    : null;

  return (
    <main className="app-shell">
      <div className={`workspace${showEvalBar ? '' : ' no-eval'}`}>
        {showEvalBar && (
          <EvalBar
            evaluation={game.activeEvaluation}
            orientation={boardOrientation}
          />
        )}

        <section className="board-column" aria-label="Satranç alanı">
          <CapturedBar
            label={getPlayerLabel(topColor)}
            color={topColor}
            isTurn={
              game.gameResult.status === 'playing' &&
              game.displayedTurn === topColor
            }
            capturedPieces={
              topColor === 'w'
                ? game.material.capturedByWhite
                : game.material.capturedByBlack
            }
            advantage={
              topColor === 'w'
                ? Math.max(0, game.material.whiteAdvantage)
                : Math.max(0, -game.material.whiteAdvantage)
            }
          />

          <ChessBoard
            fen={game.displayedFen}
            interactive={game.interactive}
            controllableSides={game.controllableSides}
            orientation={boardOrientation}
            lastMove={game.displayedLastMove}
            bestMoveArrow={game.bestMoveArrow}
            moveBadge={game.moveBadgeOverlay}
            onMoveAttempt={game.handleMoveAttempt}
          />

          <CapturedBar
            label={getPlayerLabel(bottomColor)}
            color={bottomColor}
            isTurn={
              game.gameResult.status === 'playing' &&
              game.displayedTurn === bottomColor
            }
            capturedPieces={
              bottomColor === 'w'
                ? game.material.capturedByWhite
                : game.material.capturedByBlack
            }
            advantage={
              bottomColor === 'w'
                ? Math.max(0, game.material.whiteAdvantage)
                : Math.max(0, -game.material.whiteAdvantage)
            }
          />
        </section>

        <SidePanel
          gameMode={onlineMeta ? 'online' : 'local'}
          supabaseConfigured={supabaseConfigured}
          envWarning={envWarning}
          onlineRoom={onlineRoomInfo}
          soundEnabled={soundEnabled}
          turn={game.liveTurn}
          resignSide={game.resignSide}
          gameResult={game.gameResult}
          moves={game.moves}
          activePly={game.viewPly}
          isReviewMode={game.isReviewMode}
          reviewProgress={game.reviewProgress}
          reviewResult={game.reviewResult}
          activeReviewedMove={game.activeReviewedMove}
          coachComment={game.coachComment}
          onToggleSound={handleToggleSound}
          onSelectLocalMode={switchToLocalMode}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onRetryConnection={handleRetryConnection}
          onLeaveRoom={switchToLocalMode}
          onSelectPly={game.setViewPly}
          onStartReview={game.startReview}
          onCancelReview={game.cancelReview}
          onResign={game.handleResign}
          onNewGame={game.handleNewGame}
        />
      </div>

      <PromotionDialog
        open={game.pendingPromotion !== null}
        color={game.pendingPromotion?.color ?? 'w'}
        onSelect={game.handleSelectPromotion}
        onCancel={game.handleCancelPromotion}
      />
    </main>
  );
}

export default App;
