import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Square } from 'chess.js';
import type {
  AppSettings,
  BoardThemeId,
  GameMetadata,
  PieceColor,
  PromotionPiece,
  RecordedMove,
  TimeControlId,
} from './types/chess';
import { CapturedBar } from './components/CapturedBar';
import { ChessBoard, type BoardArrow } from './components/ChessBoard';
import { EvalBar } from './components/EvalBar';
import { PieceStyleContext } from './components/PieceIcon';
import { PromotionDialog } from './components/PromotionDialog';
import {
  SidePanel,
  type BotPanelInfo,
  type OnlineRoomInfo,
} from './components/SidePanel';
import { TopNav } from './components/TopNav';
import { PgnModal } from './components/PgnModal';
import { ChessComModal } from './components/ChessComModal';
import { AccountModal } from './components/AccountModal';
import { SettingsModal } from './components/SettingsModal';
import { PuzzlePanel, type PuzzleStatus } from './components/PuzzlePanel';
import {
  applyMove,
  exportGameToPgn,
  getMaterialSummary,
  getTurn,
  isPromotionMove,
  movesToPgn,
  parseUci,
  pgnToRecordedMoves,
  type ParsedPgnGame,
} from './core/chessRules';
import { DEFAULT_ELO, getTimeControlConfig } from './core/eloRating';
import { useChessGame, type BotGameConfig } from './core/useChessGame';
import { useColorScheme } from './core/useColorScheme';
import {
  FirstMoveIcon,
  FlipIcon,
  LastMoveIcon,
  NextMoveIcon,
  PrevMoveIcon,
} from './components/Icons';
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
  type OnlineChatMessage,
  type OnlinePlayerPresence,
  type TransportConnectionStatus,
} from './extensions/transport';
import {
  playGameEndSound,
  playMoveFeedback,
  setSoundEnabled,
} from './audio/chessSounds';
import {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  saveAppSettings,
} from './services/settingsStore';
import {
  ensureInitialEloResetMigration,
  getCurrentUser,
  recordGameForUser,
  recordPuzzleResultForUser,
  updateUserSettings,
  type UserProfile,
} from './services/userStore';
import { CHESS_PUZZLES } from './data/puzzles';

interface OnlineMeta {
  roomCode: string;
  playerColor: PieceColor;
  rated: boolean;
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
        rated: true,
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
    ensureInitialEloResetMigration();
    initialRef.current = bootstrapInitialSession(
      supabaseConfigured,
      supabaseConfigError
    );
  }
  const initial = initialRef.current;

  // Kullanıcı, görünüm ve modal durumları
  const [user, setUser] = useState<UserProfile | null>(() => getCurrentUser());
  const [activeView, setActiveView] = useState<'play' | 'puzzles'>('play');
  const {
    preference: colorScheme,
    systemScheme,
    setPreference: setColorScheme,
  } = useColorScheme();
  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadAppSettings(getCurrentUser()?.settings);
    setSoundEnabled(loaded.soundEnabled);
    return loaded;
  });
  const [boardFlipped, setBoardFlipped] = useState(false);

  const [pgnModalOpen, setPgnModalOpen] = useState(false);
  const [chessComModalOpen, setChessComModalOpen] = useState(false);
  const [chessComDefaultUser, setChessComDefaultUser] = useState<
    string | undefined
  >(undefined);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  // Oyun modu & süre & üst veri durumları
  const [onlineMeta, setOnlineMeta] = useState<OnlineMeta | null>(
    () => initial.onlineMeta
  );
  const [botMeta, setBotMeta] = useState<BotMeta | null>(null);
  const [preferredBotElo, setPreferredBotElo] = useState<BotElo>(1200);
  const [preferredBotSide, setPreferredBotSide] = useState<BotSideChoice>('w');
  const [timeControlId, setTimeControlId] =
    useState<TimeControlId>('unlimited');
  const [onlineRated, setOnlineRated] = useState<boolean>(true);
  const [gameMetadata, setGameMetadata] = useState<GameMetadata | null>(null);
  const [lastEloDelta, setLastEloDelta] = useState<number | null>(null);
  const [gameSessionId, setGameSessionId] = useState(1);

  // Online oda etkileşimleri
  const [opponentProfile, setOpponentProfile] =
    useState<OnlinePlayerPresence | null>(null);
  const [incomingDrawOffer, setIncomingDrawOffer] = useState(false);
  const [outgoingDrawOffer, setOutgoingDrawOffer] = useState(false);
  const [incomingRematchOffer, setIncomingRematchOffer] = useState(false);
  const [outgoingRematchOffer, setOutgoingRematchOffer] = useState(false);
  const [chatMessages, setChatMessages] = useState<OnlineChatMessage[]>([]);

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

  // Satranç saati (ms)
  const tcConfig = useMemo(
    () => getTimeControlConfig(timeControlId),
    [timeControlId]
  );
  const [clocks, setClocks] = useState<{ w: number; b: number } | null>(null);

  const resetClocksFor = useCallback((tcId: TimeControlId) => {
    const cfg = getTimeControlConfig(tcId);
    if (cfg.baseSeconds <= 0) {
      setClocks(null);
    } else {
      const ms = cfg.baseSeconds * 1000;
      setClocks({ w: ms, b: ms });
    }
  }, []);

  // Taktik bulmaca modu durumları
  const [puzzleIdx, setPuzzleIdx] = useState(0);
  const [puzzleFen, setPuzzleFen] = useState(() => CHESS_PUZZLES[0].fen);
  const [puzzleStep, setPuzzleStep] = useState(0);
  const [puzzleStatus, setPuzzleStatus] = useState<PuzzleStatus>('solving');
  const [puzzleLastMove, setPuzzleLastMove] = useState<{
    from: Square;
    to: Square;
  } | null>(null);
  const [puzzleHintArrow, setPuzzleHintArrow] = useState<BoardArrow | null>(
    null
  );
  const [puzzleShowHintText, setPuzzleShowHintText] = useState(false);
  const [puzzleHadMistake, setPuzzleHadMistake] = useState(false);
  const [puzzleRatedRecorded, setPuzzleRatedRecorded] = useState(false);
  const [puzzleGuestElo, setPuzzleGuestElo] = useState(DEFAULT_ELO);
  const [puzzleGuestStreak, setPuzzleGuestStreak] = useState(0);
  const [puzzleEloDelta, setPuzzleEloDelta] = useState<number | null>(null);
  const [puzzlePendingPromo, setPuzzlePendingPromo] = useState<{
    from: Square;
    to: Square;
    color: PieceColor;
  } | null>(null);
  const puzzleReplyTimerRef = useRef<number | null>(null);

  const currentPuzzle = CHESS_PUZZLES[puzzleIdx];

  const loadPuzzleAt = useCallback((idx: number) => {
    if (puzzleReplyTimerRef.current !== null) {
      window.clearTimeout(puzzleReplyTimerRef.current);
      puzzleReplyTimerRef.current = null;
    }
    const safeIdx =
      ((idx % CHESS_PUZZLES.length) + CHESS_PUZZLES.length) %
      CHESS_PUZZLES.length;
    const pz = CHESS_PUZZLES[safeIdx];
    setPuzzleIdx(safeIdx);
    setPuzzleFen(pz.fen);
    setPuzzleStep(0);
    setPuzzleStatus('solving');
    setPuzzleLastMove(null);
    setPuzzleHintArrow(null);
    setPuzzleShowHintText(false);
    setPuzzleHadMistake(false);
    setPuzzleRatedRecorded(false);
    setPuzzleEloDelta(null);
    setPuzzlePendingPromo(null);
  }, []);

  const userProfileRef = useRef(user);
  userProfileRef.current = user;
  const tcConfigRef = useRef(tcConfig);
  tcConfigRef.current = tcConfig;

  // StrictMode uyumlu Supabase Realtime yaşam döngüsü
  useEffect(() => {
    if (!onlineMeta) {
      setTransport(defaultTransport);
      setConnectionStatus('local');
      setConnectionError(null);
      setOpponentProfile(null);
      setIncomingDrawOffer(false);
      setOutgoingDrawOffer(false);
      setIncomingRematchOffer(false);
      setOutgoingRematchOffer(false);
      setChatMessages([]);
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

    const activeUser = userProfileRef.current;
    const activeTc = tcConfigRef.current;
    const myElo =
      activeUser?.ratings[activeTc.category] ?? DEFAULT_ELO;

    let nextTransport: SupabaseGameTransport;
    try {
      nextTransport = new SupabaseGameTransport({
        roomCode: onlineMeta.roomCode,
        playerColor: onlineMeta.playerColor,
        playerProfile: {
          username: activeUser?.displayName ?? 'Misafir',
          elo: myElo,
          timeControlId: activeTc.id,
          rated: onlineMeta.rated,
        },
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
    const unsubOpp = nextTransport.onOpponentProfile((profile) => {
      setOpponentProfile(profile);
      if (profile && onlineMeta.playerColor === 'b') {
        if (profile.timeControlId) {
          setTimeControlId(profile.timeControlId);
          resetClocksFor(profile.timeControlId);
        }
        if (typeof profile.rated === 'boolean') {
          setOnlineMeta((prev) =>
            prev ? { ...prev, rated: profile.rated! } : prev
          );
        }
      }
    });
    const unsubChat = nextTransport.onChatMessage((msg) => {
      setChatMessages((prev) => [...prev.slice(-49), msg]);
    });

    return () => {
      unsubStatus();
      unsubOpp();
      unsubChat();
      nextTransport.dispose();
    };
  }, [onlineMeta?.roomCode, onlineMeta?.playerColor, onlineMeta?.nonce, supabaseConfigured, supabaseConfigError, resetClocksFor]);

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

  const handleMoveCommitted = useCallback((moverColor: PieceColor) => {
    setIncomingDrawOffer(false);
    setOutgoingDrawOffer(false);
    const incMs = tcConfigRef.current.incrementSeconds * 1000;
    if (incMs > 0) {
      setClocks((prev) =>
        prev
          ? { ...prev, [moverColor]: prev[moverColor] + incMs }
          : prev
      );
    }
  }, []);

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
    autoQueenPromotion: settings.autoQueenPromotion,
    onMoveCommitted: handleMoveCommitted,
    onStateChange: handleStateChange,
  });

  // Online beraberlik & rövanş olay dinleyicileri
  useEffect(() => {
    if (!(transport instanceof SupabaseGameTransport)) return undefined;

    const unsubDrawOffer = transport.onDrawOffer(() => {
      setIncomingDrawOffer(true);
    });
    const unsubDrawResp = transport.onDrawResponse((accepted) => {
      setOutgoingDrawOffer(false);
      if (accepted) {
        game.handleAgreeDraw();
      }
    });
    const unsubRematchOffer = transport.onRematchOffer(() => {
      setIncomingRematchOffer(true);
    });
    const unsubRematchAccept = transport.onRematchAccept(() => {
      setOutgoingRematchOffer(false);
      setIncomingRematchOffer(false);
      setLastEloDelta(null);
      setGameSessionId((n) => n + 1);
      resetClocksFor(tcConfigRef.current.id);
      game.hydrateGame([], null);
    });

    return () => {
      unsubDrawOffer();
      unsubDrawResp();
      unsubRematchOffer();
      unsubRematchAccept();
    };
  }, [transport, game, resetClocksFor]);

  // Canlı satranç saati geri sayımı
  const isClockRunning =
    activeView === 'play' &&
    clocks !== null &&
    game.gameResult.status === 'playing' &&
    !game.isReviewMode &&
    game.moves.length > 0 &&
    gameMetadata?.source !== 'pgn' &&
    gameMetadata?.source !== 'chesscom';

  useEffect(() => {
    if (!isClockRunning) return undefined;
    let lastTick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const elapsed = now - lastTick;
      lastTick = now;
      const side = game.liveTurn;

      setClocks((prev) => {
        if (!prev) return prev;
        const nextRemaining = Math.max(0, prev[side] - elapsed);
        if (nextRemaining <= 0) {
          window.setTimeout(() => game.handleTimeout(side), 0);
        }
        return { ...prev, [side]: nextRemaining };
      });
    }, 100);

    return () => window.clearInterval(timer);
  }, [isClockRunning, game.liveTurn, game.handleTimeout]);

  // Oyun bittiğinde giriş yapmış kullanıcının ELO ve maç geçmişini güncelle
  const recordedGameRef = useRef<number>(0);
  useEffect(() => {
    if (game.gameResult.status !== 'finished') return;
    if (recordedGameRef.current === gameSessionId) return;
    if (
      gameMetadata?.source === 'pgn' ||
      gameMetadata?.source === 'chesscom'
    ) {
      return;
    }
    if (!user || game.moves.length === 0) return;

    recordedGameRef.current = gameSessionId;
    const isOnline = Boolean(onlineMeta);
    const isBot = Boolean(botMeta && !onlineMeta);
    const playerColor: PieceColor = onlineMeta
      ? onlineMeta.playerColor
      : botMeta
        ? botMeta.playerColor
        : 'w';

    const outcome: 'win' | 'loss' | 'draw' =
      game.gameResult.winner === 'draw'
        ? 'draw'
        : game.gameResult.winner === playerColor
          ? 'win'
          : 'loss';

    const opponentName = isOnline
      ? (opponentProfile?.username ?? 'Online Rakip')
      : isBot && botMeta
        ? `Bot (${botMeta.elo})`
        : 'Yerel Rakip';
    const opponentElo = isOnline
      ? (opponentProfile?.elo ?? DEFAULT_ELO)
      : isBot && botMeta
        ? botMeta.elo
        : undefined;

    const rated = isOnline && Boolean(onlineMeta?.rated);
    const savedPgn = exportGameToPgn(
      game.moves,
      {
        whiteName:
          playerColor === 'w' ? user.displayName : opponentName,
        blackName:
          playerColor === 'b' ? user.displayName : opponentName,
        whiteElo:
          playerColor === 'w'
            ? user.ratings[tcConfig.category]
            : opponentElo,
        blackElo:
          playerColor === 'b'
            ? user.ratings[tcConfig.category]
            : opponentElo,
        opening: game.detectedOpening?.name,
        eco: game.detectedOpening?.eco,
        timeControl: tcConfig.label,
      },
      game.gameResult,
      game.startFen
    );

    const res = recordGameForUser({
      userId: user.id,
      mode: isOnline ? 'online' : isBot ? 'bot' : 'local',
      rated,
      category: tcConfig.category,
      timeControlLabel: tcConfig.label,
      playerColor,
      opponentName,
      opponentElo,
      outcome,
      reason: game.gameResult.reason,
      opening: game.detectedOpening?.name,
      movesCount: Math.ceil(game.moves.length / 2),
      pgn: savedPgn,
    });

    if (res) {
      setUser(res.user);
      if (typeof res.eloDelta === 'number') {
        setLastEloDelta(res.eloDelta);
      }
    }
  }, [
    game.gameResult,
    gameSessionId,
    gameMetadata?.source,
    user,
    game.moves,
    game.detectedOpening,
    game.startFen,
    onlineMeta,
    botMeta,
    opponentProfile,
    tcConfig,
  ]);

  // 'F' kısayolu ile tahtayı çevir
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'f' && e.key !== 'F') return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        document.querySelector('dialog[open]')
      ) {
        return;
      }
      setBoardFlipped((v) => !v);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next: AppSettings = { ...prev, ...patch };
      saveAppSettings(next);
      const activeUser = userProfileRef.current;
      if (activeUser) {
        const updatedProfile = updateUserSettings(activeUser.id, next);
        if (updatedProfile) {
          setUser(updatedProfile);
        }
      }
      return next;
    });
  }, []);

  const handleResetSettings = useCallback(() => {
    handleUpdateSettings({ ...DEFAULT_APP_SETTINGS });
  }, [handleUpdateSettings]);

  const handleToggleSound = useCallback(() => {
    setSettings((prev) => {
      const next: AppSettings = { ...prev, soundEnabled: !prev.soundEnabled };
      saveAppSettings(next);
      const activeUser = userProfileRef.current;
      if (activeUser) {
        const updatedProfile = updateUserSettings(activeUser.id, next);
        if (updatedProfile) setUser(updatedProfile);
      }
      return next;
    });
  }, []);

  const handleChangeBoardTheme = useCallback(
    (boardTheme: BoardThemeId) => {
      handleUpdateSettings({ boardTheme });
    },
    [handleUpdateSettings]
  );

  const handleToggleCoordinates = useCallback(() => {
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        showCoordinates: !prev.showCoordinates,
      };
      saveAppSettings(next);
      const activeUser = userProfileRef.current;
      if (activeUser) {
        const updatedProfile = updateUserSettings(activeUser.id, next);
        if (updatedProfile) setUser(updatedProfile);
      }
      return next;
    });
  }, []);

  const handleChangeTimeControl = useCallback(
    (nextTc: TimeControlId) => {
      setTimeControlId(nextTc);
      resetClocksFor(nextTc);
      setLastEloDelta(null);
      setGameMetadata(null);
      setGameSessionId((n) => n + 1);
      game.hydrateGame([], null);
    },
    [game, resetClocksFor]
  );

  const switchToLocalMode = useCallback(() => {
    setActiveView('play');
    if (onlineMeta) {
      clearOnlineSession();
      setOnlineMeta(null);
      setConnectionError(null);
    }
    setBotMeta(null);
    setGameMetadata(null);
    setLastEloDelta(null);
    setBoardFlipped(false);
    setGameSessionId((n) => n + 1);
    resetClocksFor(timeControlId);
    setEnvWarning(
      supabaseConfigured
        ? null
        : (supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE)
    );
    game.hydrateGame([], null);
  }, [
    game,
    onlineMeta,
    supabaseConfigured,
    supabaseConfigError,
    resetClocksFor,
    timeControlId,
  ]);

  const switchToBotMode = useCallback(() => {
    setActiveView('play');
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
    setGameMetadata(null);
    setLastEloDelta(null);
    setBoardFlipped(false);
    setGameSessionId((n) => n + 1);
    resetClocksFor(timeControlId);
    game.hydrateGame([], null);
  }, [
    botMeta,
    game,
    onlineMeta,
    preferredBotElo,
    preferredBotSide,
    resetClocksFor,
    timeControlId,
  ]);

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
      setGameMetadata(null);
      setLastEloDelta(null);
      setGameSessionId((n) => n + 1);
      resetClocksFor(timeControlId);
      game.hydrateGame([], null);
    },
    [game, preferredBotSide, resetClocksFor, timeControlId]
  );

  const handleChangeBotSide = useCallback(
    (sideChoice: BotSideChoice) => {
      setPreferredBotSide(sideChoice);
      setBotMeta((prev) => ({
        elo: prev?.elo ?? preferredBotElo,
        sideChoice,
        playerColor: resolveBotPlayerColor(sideChoice),
      }));
      setGameMetadata(null);
      setLastEloDelta(null);
      setGameSessionId((n) => n + 1);
      resetClocksFor(timeControlId);
      game.hydrateGame([], null);
    },
    [game, preferredBotElo, resetClocksFor, timeControlId]
  );

  const handleNewGame = useCallback(() => {
    setGameMetadata(null);
    setLastEloDelta(null);
    setGameSessionId((n) => n + 1);
    resetClocksFor(timeControlId);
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
  }, [botMeta, game, resetClocksFor, timeControlId]);

  const handleCreateRoom = useCallback(() => {
    setActiveView('play');
    if (!supabaseConfigured) {
      setEnvWarning(supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE);
      return;
    }

    const roomCode = generateRoomCode(5);
    setBotMeta(null);
    setGameMetadata(null);
    setLastEloDelta(null);
    setBoardFlipped(false);
    setEnvWarning(null);
    setConnectionError(null);
    setConnectionStatus('connecting');
    setTransport(createPendingOnlineTransport('w'));
    setGameSessionId((n) => n + 1);
    resetClocksFor(timeControlId);
    setOnlineMeta({
      roomCode,
      playerColor: 'w',
      rated: onlineRated,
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
  }, [
    game,
    supabaseConfigured,
    supabaseConfigError,
    onlineRated,
    resetClocksFor,
    timeControlId,
  ]);

  const handleJoinRoom = useCallback(
    (rawCode: string) => {
      setActiveView('play');
      if (!supabaseConfigured) {
        setEnvWarning(supabaseConfigError ?? MISSING_SUPABASE_ENV_MESSAGE);
        return;
      }

      const roomCode = normalizeRoomCode(rawCode);
      if (!isValidRoomCode(roomCode)) return;

      setBotMeta(null);
      setGameMetadata(null);
      setLastEloDelta(null);
      setBoardFlipped(false);
      setEnvWarning(null);
      setConnectionError(null);
      setConnectionStatus('connecting');
      setTransport(createPendingOnlineTransport('b'));
      setGameSessionId((n) => n + 1);
      resetClocksFor(timeControlId);
      setOnlineMeta({
        roomCode,
        playerColor: 'b',
        rated: onlineRated,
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
    [
      game,
      supabaseConfigured,
      supabaseConfigError,
      onlineRated,
      resetClocksFor,
      timeControlId,
    ]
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

  // Online beraberlik / rövanş / sohbet işleyicileri
  const handleOfferDraw = useCallback(() => {
    if (!(transport instanceof SupabaseGameTransport)) return;
    setOutgoingDrawOffer(true);
    void transport.sendDrawOffer();
  }, [transport]);

  const handleRespondDraw = useCallback(
    (accepted: boolean) => {
      if (!(transport instanceof SupabaseGameTransport)) return;
      setIncomingDrawOffer(false);
      void transport.sendDrawResponse(accepted);
      if (accepted) {
        game.handleAgreeDraw();
      }
    },
    [transport, game]
  );

  const handleOfferRematch = useCallback(() => {
    if (!(transport instanceof SupabaseGameTransport)) return;
    setOutgoingRematchOffer(true);
    void transport.sendRematchOffer();
  }, [transport]);

  const handleAcceptRematch = useCallback(() => {
    if (!(transport instanceof SupabaseGameTransport)) return;
    setIncomingRematchOffer(false);
    setOutgoingRematchOffer(false);
    setLastEloDelta(null);
    setGameSessionId((n) => n + 1);
    resetClocksFor(timeControlId);
    void transport.sendRematchAccept();
    game.hydrateGame([], null);
  }, [transport, game, resetClocksFor, timeControlId]);

  const handleSendChat = useCallback(
    (text: string) => {
      if (!(transport instanceof SupabaseGameTransport)) return;
      const senderName = user?.displayName ?? 'Misafir';
      void transport.sendChatMessage(senderName, text).then((msg) => {
        if (msg) {
          setChatMessages((prev) => [...prev.slice(-49), msg]);
        }
      });
    },
    [transport, user?.displayName]
  );

  // PGN / Chess.com / Geçmiş Maç yükleme işleyicisi
  const handleLoadExternalGame = useCallback(
    (
      parsed: ParsedPgnGame,
      perspective: PieceColor = 'w',
      autoReview = false
    ) => {
      setActiveView('play');
      if (onlineMeta) {
        clearOnlineSession();
        setOnlineMeta(null);
        setConnectionError(null);
      }
      setBotMeta(null);
      setClocks(null);
      setLastEloDelta(null);
      setGameMetadata(parsed.metadata);
      setBoardFlipped(perspective === 'b');
      setGameSessionId((n) => n + 1);
      game.hydrateGame(
        parsed.moves,
        null,
        parsed.startFen,
        parsed.headerOverrideEnd
      );
      if (autoReview && parsed.moves.length > 0) {
        void game.startReview(parsed.moves);
      }
    },
    [game, onlineMeta]
  );

  const handleImportFen = useCallback(
    (fen: string) => {
      setActiveView('play');
      if (onlineMeta) {
        clearOnlineSession();
        setOnlineMeta(null);
        setConnectionError(null);
      }
      setBotMeta(null);
      setClocks(null);
      setLastEloDelta(null);
      setGameMetadata({ source: 'pgn', event: 'Özel FEN Konumu' });
      setBoardFlipped(getTurn(fen) === 'b');
      setGameSessionId((n) => n + 1);
      game.hydrateGame([], null, fen, null);
    },
    [game, onlineMeta]
  );

  // Taktik Bulmaca hamle işleyicisi
  const applyPuzzleAttempt = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece) => {
      if (puzzleStatus === 'solved') return;
      const expectedUci = currentPuzzle.solutionUci[puzzleStep];
      if (!expectedUci) return;

      const recorded = applyMove(
        puzzleFen,
        { from, to, promotion },
        puzzleStep + 1
      );
      if (!recorded) return;

      if (recorded.uci !== expectedUci) {
        setPuzzleStatus('wrong');
        setPuzzleHadMistake(true);
        if (!puzzleRatedRecorded) {
          setPuzzleRatedRecorded(true);
          if (user) {
            const res = recordPuzzleResultForUser(
              user.id,
              currentPuzzle.rating,
              false
            );
            if (res) {
              setUser(res.user);
              setPuzzleEloDelta(res.delta);
            }
          } else {
            setPuzzleGuestElo((e) => Math.max(100, e - 10));
            setPuzzleGuestStreak(0);
            setPuzzleEloDelta(-10);
          }
        }
        return;
      }

      // Doğru hamle!
      setPuzzleHintArrow(null);
      setPuzzleFen(recorded.fenAfter);
      setPuzzleLastMove({ from: recorded.from, to: recorded.to });
      playMoveFeedback(recorded, { status: 'playing' });

      const nextStep = puzzleStep + 1;
      if (nextStep >= currentPuzzle.solutionUci.length) {
        setPuzzleStep(nextStep);
        setPuzzleStatus('solved');
        playGameEndSound();

        if (!puzzleRatedRecorded) {
          setPuzzleRatedRecorded(true);
          const cleanSolve = !puzzleHadMistake && !puzzleShowHintText;
          if (user) {
            const res = recordPuzzleResultForUser(
              user.id,
              currentPuzzle.rating,
              cleanSolve
            );
            if (res) {
              setUser(res.user);
              setPuzzleEloDelta(res.delta);
            }
          } else if (cleanSolve) {
            setPuzzleGuestElo((e) => e + 14);
            setPuzzleGuestStreak((s) => s + 1);
            setPuzzleEloDelta(14);
          }
        }
        return;
      }

      // Rakibin otomatik cevabını kısa gecikmeyle oyna
      setPuzzleStep(nextStep);
      setPuzzleStatus('solving');
      const replyUci = currentPuzzle.solutionUci[nextStep];
      const parsedReply = parseUci(replyUci);
      if (parsedReply) {
        puzzleReplyTimerRef.current = window.setTimeout(() => {
          const replyRec = applyMove(
            recorded.fenAfter,
            parsedReply,
            nextStep + 1
          );
          if (replyRec) {
            setPuzzleFen(replyRec.fenAfter);
            setPuzzleLastMove({ from: replyRec.from, to: replyRec.to });
            setPuzzleStep(nextStep + 1);
            playMoveFeedback(replyRec, { status: 'playing' });
          }
        }, 320);
      }
    },
    [
      currentPuzzle,
      puzzleFen,
      puzzleStep,
      puzzleStatus,
      puzzleHadMistake,
      puzzleShowHintText,
      puzzleRatedRecorded,
      user,
    ]
  );

  const handlePuzzleMoveAttempt = useCallback(
    (from: Square, to: Square) => {
      if (puzzleStatus === 'solved') return;
      if (isPromotionMove(puzzleFen, from, to)) {
        if (settings.autoQueenPromotion) {
          applyPuzzleAttempt(from, to, 'q');
          return;
        }
        setPuzzlePendingPromo({ from, to, color: getTurn(puzzleFen) });
        return;
      }
      applyPuzzleAttempt(from, to);
    },
    [puzzleFen, puzzleStatus, settings.autoQueenPromotion, applyPuzzleAttempt]
  );

  const handlePuzzleHint = useCallback(() => {
    setPuzzleShowHintText(true);
    const expected = currentPuzzle.solutionUci[puzzleStep];
    const parsed = parseUci(expected);
    if (parsed) {
      setPuzzleHintArrow({
        from: parsed.from,
        to: parsed.to,
        color: 'rgba(240, 164, 32, 0.92)',
      });
    }
  }, [currentPuzzle, puzzleStep]);

  const handlePuzzleShowSolution = useCallback(() => {
    setPuzzleHadMistake(true);
    setPuzzleShowHintText(true);
    const expected = currentPuzzle.solutionUci[puzzleStep];
    const parsed = parseUci(expected);
    if (parsed) {
      applyPuzzleAttempt(parsed.from, parsed.to, parsed.promotion);
    }
  }, [currentPuzzle, puzzleStep, applyPuzzleAttempt]);

  const showEvalBar = activeView === 'play' && game.isReviewMode;
  const gameMode: 'local' | 'bot' | 'online' = onlineMeta
    ? 'online'
    : botMeta
      ? 'bot'
      : 'local';

  const baseOrientation: PieceColor =
    activeView === 'puzzles'
      ? getTurn(currentPuzzle.fen)
      : (onlineMeta?.playerColor ?? botMeta?.playerColor ?? 'w');
  const boardOrientation: PieceColor = boardFlipped
    ? baseOrientation === 'w'
      ? 'b'
      : 'w'
    : baseOrientation;

  const topColor: PieceColor = boardOrientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = boardOrientation === 'w' ? 'w' : 'b';

  const getPlayerStripProps = (color: PieceColor) => {
    const base = color === 'w' ? 'Beyaz' : 'Siyah';

    if (gameMetadata?.source === 'chesscom' || gameMetadata?.source === 'pgn') {
      return {
        label:
          color === 'w'
            ? (gameMetadata.whiteName ?? base)
            : (gameMetadata.blackName ?? base),
        rating: color === 'w' ? gameMetadata.whiteElo : gameMetadata.blackElo,
        title:
          color === 'w' ? gameMetadata.whiteTitle : gameMetadata.blackTitle,
        eloDelta: null,
      };
    }

    if (onlineMeta) {
      const isMe = onlineMeta.playerColor === color;
      if (isMe) {
        return {
          label: `${user?.displayName ?? base} (Sen)`,
          rating: user ? user.ratings[tcConfig.category] : DEFAULT_ELO,
          eloDelta: lastEloDelta,
        };
      }
      return {
        label: opponentProfile?.username ?? `${base} (Rakip)`,
        rating: opponentProfile?.elo,
        eloDelta: null,
      };
    }

    if (botMeta) {
      const isMe = botMeta.playerColor === color;
      if (isMe) {
        return {
          label: `${user?.displayName ?? base} (Sen)`,
          rating: user ? user.ratings[tcConfig.category] : undefined,
          eloDelta: null,
        };
      }
      return {
        label: `Bot`,
        rating: botMeta.elo,
        eloDelta: null,
      };
    }

    return {
      label:
        color === 'w' && user ? `${user.displayName} (Beyaz)` : base,
      rating: color === 'w' && user ? user.ratings[tcConfig.category] : undefined,
      eloDelta: null,
    };
  };

  const onlineRoomInfo: OnlineRoomInfo | null = onlineMeta
    ? {
        roomCode: onlineMeta.roomCode,
        playerColor: onlineMeta.playerColor,
        status: connectionStatus,
        errorMessage: connectionError,
        rated: onlineMeta.rated,
        opponentName: opponentProfile?.username,
        opponentElo: opponentProfile?.elo,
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

  const currentExportPgn = useMemo(
    () =>
      exportGameToPgn(
        game.moves,
        {
          ...gameMetadata,
          opening: game.detectedOpening?.name ?? gameMetadata?.opening,
          eco: game.detectedOpening?.eco ?? gameMetadata?.eco,
          timeControl: tcConfig.label,
        },
        game.gameResult,
        game.startFen
      ),
    [game.moves, gameMetadata, game.detectedOpening, tcConfig.label, game.gameResult, game.startFen]
  );

  const puzzleMaterial = useMemo(
    () => getMaterialSummary(puzzleFen),
    [puzzleFen]
  );
  const puzzleTurn = useMemo(() => getTurn(puzzleFen), [puzzleFen]);
  const puzzlePlayerColor = getTurn(currentPuzzle.fen);

  const topProps = getPlayerStripProps(topColor);
  const bottomProps = getPlayerStripProps(bottomColor);

  return (
    <PieceStyleContext.Provider value={settings.pieceStyle}>
      <div className="app-shell" data-board-theme={settings.boardTheme}>
        <TopNav
          activeView={activeView}
          user={user}
          activeRatingCategory={tcConfig.category}
          boardTheme={settings.boardTheme}
          colorScheme={colorScheme}
          systemScheme={systemScheme}
          showCoordinates={settings.showCoordinates}
          soundEnabled={settings.soundEnabled}
          onSelectView={(v) => {
            setActiveView(v);
            setBoardFlipped(false);
          }}
          onOpenPgn={() => setPgnModalOpen(true)}
          onOpenChessCom={() => {
            setChessComDefaultUser(user?.chessComUsername);
            setChessComModalOpen(true);
          }}
          onOpenSettings={() => setSettingsModalOpen(true)}
          onOpenAccount={() => setAccountModalOpen(true)}
          onChangeBoardTheme={handleChangeBoardTheme}
          onChangeColorScheme={setColorScheme}
          onToggleCoordinates={handleToggleCoordinates}
          onToggleSound={handleToggleSound}
          onFlipBoard={() => setBoardFlipped((v) => !v)}
        />

        <main className={`workspace${showEvalBar ? '' : ' no-eval'}`}>
          {showEvalBar && (
            <EvalBar
              evaluation={game.activeEvaluation}
              orientation={boardOrientation}
            />
          )}

          <section className="board-column" aria-label="Satranç alanı">
            {activeView === 'play' ? (
              <>
                <CapturedBar
                  label={topProps.label}
                  color={topColor}
                  rating={topProps.rating}
                  title={topProps.title}
                  eloDelta={topProps.eloDelta}
                  clockMs={clocks ? clocks[topColor] : null}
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
                  showCoordinates={settings.showCoordinates}
                  showLegalMoves={settings.showLegalMoves}
                  highlightLastMove={settings.highlightLastMove}
                  animationSpeed={settings.animationSpeed}
                  pieceStyle={settings.pieceStyle}
                  lastMove={game.displayedLastMove}
                  bestMoveArrow={game.bestMoveArrow}
                  hintArrow={game.hintArrow}
                  moveBadge={game.moveBadgeOverlay}
                  onMoveAttempt={game.handleMoveAttempt}
                />

                <CapturedBar
                  label={bottomProps.label}
                  color={bottomColor}
                  rating={bottomProps.rating}
                  title={bottomProps.title}
                  eloDelta={bottomProps.eloDelta}
                  clockMs={clocks ? clocks[bottomColor] : null}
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

                {/* Mobil / Tablet Ergonomik Hamle Gezinme Çubuğu — tahtanın hemen altında */}
                <div
                  className="mobile-move-dock"
                  role="group"
                  aria-label="Hızlı hamle gezinme"
                >
                  <button
                    type="button"
                    className="btn btn-nav mobile-nav-btn"
                    onClick={() => game.setViewPly(0)}
                    disabled={game.moves.length === 0 || game.viewPly <= 0}
                    aria-label="İlk konuma git"
                    title="Başlangıç"
                  >
                    <FirstMoveIcon size={17} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-nav mobile-nav-btn mobile-nav-step"
                    onClick={() => game.setViewPly(Math.max(0, game.viewPly - 1))}
                    disabled={game.moves.length === 0 || game.viewPly <= 0}
                    aria-label="Önceki hamle"
                    title="Önceki hamle"
                  >
                    <PrevMoveIcon size={19} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-nav mobile-nav-btn mobile-nav-step"
                    onClick={() =>
                      game.setViewPly(
                        Math.min(game.moves.length, game.viewPly + 1)
                      )
                    }
                    disabled={
                      game.moves.length === 0 ||
                      game.viewPly >= game.moves.length
                    }
                    aria-label="Sonraki hamle"
                    title="Sonraki hamle"
                  >
                    <NextMoveIcon size={19} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-nav mobile-nav-btn"
                    onClick={() => game.setViewPly(game.moves.length)}
                    disabled={
                      game.moves.length === 0 ||
                      game.viewPly >= game.moves.length
                    }
                    aria-label="Son hamleye git"
                    title="Son hamle"
                  >
                    <LastMoveIcon size={17} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-nav mobile-nav-btn"
                    onClick={() => setBoardFlipped((v) => !v)}
                    aria-label="Tahtayı çevir"
                    title="Tahtayı çevir"
                  >
                    <FlipIcon size={16} />
                  </button>
                </div>
              </>
            ) : (
              <>
                <CapturedBar
                  label={topColor === 'w' ? 'Beyaz' : 'Siyah'}
                  color={topColor}
                  isTurn={puzzleStatus !== 'solved' && puzzleTurn === topColor}
                  capturedPieces={
                    topColor === 'w'
                      ? puzzleMaterial.capturedByWhite
                      : puzzleMaterial.capturedByBlack
                  }
                  advantage={
                    topColor === 'w'
                      ? Math.max(0, puzzleMaterial.whiteAdvantage)
                      : Math.max(0, -puzzleMaterial.whiteAdvantage)
                  }
                />

                <ChessBoard
                  fen={puzzleFen}
                  interactive={puzzleStatus !== 'solved'}
                  controllableSides={[puzzlePlayerColor]}
                  orientation={boardOrientation}
                  showCoordinates={settings.showCoordinates}
                  showLegalMoves={settings.showLegalMoves}
                  highlightLastMove={settings.highlightLastMove}
                  animationSpeed={settings.animationSpeed}
                  pieceStyle={settings.pieceStyle}
                  lastMove={puzzleLastMove}
                  hintArrow={puzzleHintArrow}
                  onMoveAttempt={handlePuzzleMoveAttempt}
                />

                <CapturedBar
                  label={
                    bottomColor === puzzlePlayerColor
                      ? `${user?.displayName ?? 'Sen'} (${bottomColor === 'w' ? 'Beyaz' : 'Siyah'})`
                      : bottomColor === 'w'
                        ? 'Beyaz'
                        : 'Siyah'
                  }
                  color={bottomColor}
                  rating={
                    bottomColor === puzzlePlayerColor
                      ? (user?.ratings.puzzle ?? puzzleGuestElo)
                      : currentPuzzle.rating
                  }
                  isTurn={puzzleStatus !== 'solved' && puzzleTurn === bottomColor}
                  capturedPieces={
                    bottomColor === 'w'
                      ? puzzleMaterial.capturedByWhite
                      : puzzleMaterial.capturedByBlack
                  }
                  advantage={
                    bottomColor === 'w'
                      ? Math.max(0, puzzleMaterial.whiteAdvantage)
                      : Math.max(0, -puzzleMaterial.whiteAdvantage)
                  }
                />
              </>
            )}
          </section>

          {activeView === 'play' ? (
            <SidePanel
              gameMode={gameMode}
              supabaseConfigured={supabaseConfigured}
              envWarning={envWarning}
              onlineRoom={onlineRoomInfo}
              botInfo={botPanelInfo}
              timeControlId={timeControlId}
              onlineRated={onlineRated}
              gameMetadata={gameMetadata}
              detectedOpening={game.detectedOpening}
              turn={game.liveTurn}
              resignSide={game.resignSide}
              gameResult={game.gameResult}
              moves={game.moves}
              activePly={game.viewPly}
              isReviewMode={game.isReviewMode}
              reviewDepth={game.reviewDepth}
              reviewProgress={game.reviewProgress}
              reviewResult={game.reviewResult}
              activeReviewedMove={game.activeReviewedMove}
              coachFeedback={game.coachFeedback}
              hintLoading={game.hintLoading}
              incomingDrawOffer={incomingDrawOffer}
              outgoingDrawOffer={outgoingDrawOffer}
              incomingRematchOffer={incomingRematchOffer}
              outgoingRematchOffer={outgoingRematchOffer}
              chatMessages={chatMessages}
              onChangeTimeControl={handleChangeTimeControl}
              onToggleOnlineRated={() => setOnlineRated((v) => !v)}
              onSelectLocalMode={switchToLocalMode}
              onSelectBotMode={switchToBotMode}
              onChangeBotElo={handleChangeBotElo}
              onChangeBotSide={handleChangeBotSide}
              onCreateRoom={handleCreateRoom}
              onJoinRoom={handleJoinRoom}
              onRetryConnection={handleRetryConnection}
              onLeaveRoom={switchToLocalMode}
              onSelectPly={game.setViewPly}
              onSelectReviewDepth={game.selectReviewDepth}
              onStartReview={() => void game.startReview()}
              onCancelReview={game.cancelReview}
              onTakeback={game.handleTakeback}
              onRequestHint={() => void game.requestHint()}
              onOfferDraw={handleOfferDraw}
              onRespondDraw={handleRespondDraw}
              onOfferRematch={handleOfferRematch}
              onAcceptRematch={handleAcceptRematch}
              onSendChat={handleSendChat}
              onResign={game.handleResign}
              onNewGame={handleNewGame}
              onOpenPgn={() => setPgnModalOpen(true)}
            />
          ) : (
            <PuzzlePanel
              puzzle={currentPuzzle}
              puzzleIndex={puzzleIdx}
              totalPuzzles={CHESS_PUZZLES.length}
              puzzleElo={user?.ratings.puzzle ?? puzzleGuestElo}
              puzzleStreak={user?.stats.puzzleStreak ?? puzzleGuestStreak}
              lastEloDelta={puzzleEloDelta}
              status={puzzleStatus}
              showHintText={puzzleShowHintText}
              turnColor={puzzlePlayerColor}
              onRequestHint={handlePuzzleHint}
              onShowSolution={handlePuzzleShowSolution}
              onRetry={() => loadPuzzleAt(puzzleIdx)}
              onNextPuzzle={() => loadPuzzleAt(puzzleIdx + 1)}
              onPrevPuzzle={() => loadPuzzleAt(puzzleIdx - 1)}
              onBackToPlay={() => setActiveView('play')}
            />
          )}
        </main>

        <PromotionDialog
          open={
            game.pendingPromotion !== null || puzzlePendingPromo !== null
          }
          color={
            game.pendingPromotion?.color ?? puzzlePendingPromo?.color ?? 'w'
          }
          onSelect={(piece) => {
            if (puzzlePendingPromo) {
              const { from, to } = puzzlePendingPromo;
              setPuzzlePendingPromo(null);
              applyPuzzleAttempt(from, to, piece);
            } else {
              game.handleSelectPromotion(piece);
            }
          }}
          onCancel={() => {
            setPuzzlePendingPromo(null);
            game.handleCancelPromotion();
          }}
        />

        <PgnModal
          open={pgnModalOpen}
          currentPgn={currentExportPgn}
          currentFen={game.displayedFen}
          hasMoves={game.moves.length > 0}
          onClose={() => setPgnModalOpen(false)}
          onImportPgn={(parsed, autoReview) =>
            handleLoadExternalGame(parsed, 'w', autoReview)
          }
          onImportFen={handleImportFen}
        />

        <ChessComModal
          open={chessComModalOpen}
          defaultUsername={chessComDefaultUser}
          onClose={() => setChessComModalOpen(false)}
          onLoadGame={(parsed, perspective, autoReview) =>
            handleLoadExternalGame(parsed, perspective, autoReview)
          }
        />

        <AccountModal
          open={accountModalOpen}
          user={user}
          onClose={() => setAccountModalOpen(false)}
          onUserChange={(nextUser) => {
            setUser(nextUser);
            if (nextUser?.settings) {
              const merged = loadAppSettings(nextUser.settings);
              saveAppSettings(merged);
              setSettings(merged);
            }
          }}
          onOpenChessComUser={(ccUser) => {
            setChessComDefaultUser(ccUser);
            setChessComModalOpen(true);
          }}
          onLoadSavedGame={(parsed, perspective, autoReview) =>
            handleLoadExternalGame(parsed, perspective, autoReview)
          }
        />

        <SettingsModal
          open={settingsModalOpen}
          settings={settings}
          colorScheme={colorScheme}
          onClose={() => setSettingsModalOpen(false)}
          onUpdateSettings={handleUpdateSettings}
          onResetSettings={handleResetSettings}
          onChangeColorScheme={setColorScheme}
        />
      </div>
    </PieceStyleContext.Provider>
  );
}

export default App;
