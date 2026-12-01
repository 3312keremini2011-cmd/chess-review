import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PieceColor, RecordedMove } from './types/chess';
import { CapturedBar } from './components/CapturedBar';
import { ChessBoard } from './components/ChessBoard';
import { EvalBar } from './components/EvalBar';
import { PromotionDialog } from './components/PromotionDialog';
import {
  SidePanel,
  type BotPanelInfo,
  type OnlineRoomInfo,
} from './components/SidePanel';
import { movesToPgn, pgnToRecordedMoves } from './core/chessRules';
import { useChessGame, type BotGameConfig } from './core/useChessGame';
import {
  resolveBotPlayerColor,
  type BotElo,
  type BotSideChoice,
} from './engine/botPlayer';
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

interface BotMeta {
  elo: BotElo;
  sideChoice: BotSideChoice;
  playerColor: PieceColor;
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
  const [botMeta, setBotMeta] = useState<BotMeta | null>(null);
  const [preferredBotElo, setPreferredBotElo] = useState<BotElo>(1200);
  const [preferredBotSide, setPreferredBotSide] = useState<BotSideChoice>('w');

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

  const activeBotConfig: BotGameConfig | null = useMemo(
    () =>
      !onlineMeta && botMeta
        ? { elo: botMeta.elo, playerColor: botMeta.playerColor }
        : null,
    [onlineMeta, botMeta]
  );

  const game = useChessGame(transport, undefined, {
    initialMoves: initial.initialMoves,
    initialResignedBy: initial.initialResignedBy,
    botConfig: activeBotConfig,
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
    if (!onlineMeta && !botMeta) return;
    if (onlineMeta) {
      clearOnlineSession();
      setOnlineMeta(null);
      setConnectionError(null);
    }
    setBotMeta(null);
    setEnvWarning(
      supabaseConfigured
        ? null
        : (supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE)
    );
    game.hydrateGame([], null);
  }, [botMeta, game, onlineMeta, supabaseConfigured, supabaseConfigError]);

  const switchToBotMode = useCallback(() => {
    if (onlineMeta) {
      clearOnlineSession();
      setOnlineMeta(null);
      setConnectionError(null);
    }
    if (botMeta) return;
    const playerColor = resolveBotPlayerColor(preferredBotSide);
    setBotMeta({
      elo: preferredBotElo,
      sideChoice: preferredBotSide,
      playerColor,
    });
    game.hydrateGame([], null);
  }, [botMeta, game, onlineMeta, preferredBotElo, preferredBotSide]);

  const handleChangeBotElo = useCallback(
    (elo: BotElo) => {
      setPreferredBotElo(elo);
      setBotMeta((prev) => {
        const sideChoice = prev?.sideChoice ?? preferredBotSide;
        return {
          elo,
          sideChoice,
          playerColor: resolveBotPlayerColor(sideChoice),
        };
      });
      game.hydrateGame([], null);
    },
    [game, preferredBotSide]
  );

  const handleChangeBotSide = useCallback(
    (sideChoice: BotSideChoice) => {
      setPreferredBotSide(sideChoice);
      setBotMeta((prev) => ({
        elo: prev?.elo ?? preferredBotElo,
        sideChoice,
        playerColor: resolveBotPlayerColor(sideChoice),
      }));
      game.hydrateGame([], null);
    },
    [game, preferredBotElo]
  );

  const handleNewGame = useCallback(() => {
    if (botMeta) {
      setBotMeta((prev) =>
        prev
          ? {
              ...prev,
              playerColor: resolveBotPlayerColor(prev.sideChoice),
            }
          : null
      );
    }
    game.handleNewGame();
  }, [botMeta, game]);

  const handleCreateRoom = useCallback(() => {
    if (!supabaseConfigured) {
      setEnvWarning(supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE);
      return;
    }

    const roomCode = generateRoomCode(5);
    setBotMeta(null);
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

      setBotMeta(null);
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
  const gameMode: 'local' | 'bot' | 'online' = onlineMeta
    ? 'online'
    : botMeta
      ? 'bot'
      : 'local';
  const boardOrientation: PieceColor =
    onlineMeta?.playerColor ?? botMeta?.playerColor ?? 'w';
  const topColor: PieceColor = boardOrientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = boardOrientation === 'w' ? 'w' : 'b';

  const getPlayerLabel = (color: PieceColor): string => {
    const base = color === 'w' ? 'Beyaz' : 'Siyah';
    if (onlineMeta) {
      return onlineMeta.playerColor === color
        ? `${base} (Sen)`
        : `${base} (Rakip)`;
    }
    if (botMeta) {
      return botMeta.playerColor === color
        ? `${base} (Sen)`
        : `${base} (Bot · ${botMeta.elo})`;
    }
    return base;
  };

  const onlineRoomInfo: OnlineRoomInfo | null = onlineMeta
    ? {
        roomCode: onlineMeta.roomCode,
        playerColor: onlineMeta.playerColor,
        status: connectionStatus,
        errorMessage: connectionError,
      }
    : null;

  const botPanelInfo: BotPanelInfo | null =
    !onlineMeta && botMeta
      ? {
          elo: botMeta.elo,
          sideChoice: botMeta.sideChoice,
          playerColor: botMeta.playerColor,
          thinking: game.botThinking,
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
          gameMode={gameMode}
          supabaseConfigured={supabaseConfigured}
          envWarning={envWarning}
          onlineRoom={onlineRoomInfo}
          botInfo={botPanelInfo}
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
          onSelectBotMode={switchToBotMode}
          onChangeBotElo={handleChangeBotElo}
          onChangeBotSide={handleChangeBotSide}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onRetryConnection={handleRetryConnection}
          onLeaveRoom={switchToLocalMode}
          onSelectPly={game.setViewPly}
          onStartReview={game.startReview}
          onCancelReview={game.cancelReview}
          onResign={game.handleResign}
          onNewGame={handleNewGame}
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
