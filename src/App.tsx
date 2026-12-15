import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import type {
  AppSettings,
  BoardThemeId,
  GameMetadata,
  PieceColor,
  PromotionPiece,
  RecordedMove,
  TimeControlId,
} from './types/chess';
import type { PositionEval, ReviewedMove } from './types/review';
import { CapturedBar } from './components/CapturedBar';
import {
  ChessBoard,
  type BoardArrow,
  type PieceInteractInfo,
  type SquareBadgeOverlay,
} from './components/ChessBoard';
import { EvalBar } from './components/EvalBar';
import { PieceStyleContext } from './components/PieceIcon';
import { PromotionDialog } from './components/PromotionDialog';
import {
  SidePanel,
  type BotOpponentType,
  type BotPanelInfo,
  type EvilMittensPanelInfo,
  type OnlineRoomInfo,
  type PunishmentPanelInfo,
} from './components/SidePanel';
import { TopNav } from './components/TopNav';
import { PgnModal } from './components/PgnModal';
import { ChessComModal } from './components/ChessComModal';
import { AccountModal } from './components/AccountModal';
import { SettingsModal } from './components/SettingsModal';
import { PuzzlePanel, type PuzzleStatus } from './components/PuzzlePanel';
import {
  RedLaserOverlay,
  type LaserBeamCoords,
} from './components/RedLaserOverlay';
import {
  HorrorPunishmentOverlay,
  type HorrorOverlayBanner,
} from './components/HorrorPunishmentOverlay';
import {
  applyMove,
  exportGameToPgn,
  getMaterialSummary,
  getTurn,
  isPromotionMove,
  movesToPgn,
  parseUci,
  pgnToRecordedMoves,
  START_FEN,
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
  type EvilMittensMoveResult,
  type EvilMittensTelemetryUpdate,
} from './engine/botPlayer';
import {
  formatEvilMittensTelemetryBadge,
  resolveEvilMittensRuntimeConfig,
} from './engine/engineCapabilities';
import type { EvilMittensPlayStyle } from './engine/evilMittensBrain';
import {
  evaluatePlayerMoveDelta,
  pickEvilMittensTaunt,
  type EvilMittensEvent,
  type EvilMittensMood,
} from './engine/evilMittensTaunts';
import { BADGE_META } from './engine/badges';
import {
  inspectTouchedPieceDanger,
  LiveCoachController,
  selectPunishmentPuzzles,
  type RageTriggerReason,
} from './engine/coachLive';
import {
  buildCoachContextFromReviewedMove,
  evaluateTurkishCoachFeedback,
  getLaserBlunderPromptFeedback,
  getLiveCoachWelcomeFeedback,
  getPostRollbackFeedback,
  getRagePreviewFeedback,
  type CoachFeedback,
  type CoachMood,
} from './extensions/coach';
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
  playEvilMittensMeow,
  playEvilMittensPurr,
  playGameEndSound,
  playHorrorFailureStinger,
  playHorrorGreatStinger,
  playLaserVaporizeSound,
  playLightningSnapSound,
  playMoveFeedback,
  setSoundEnabled,
  startHorrorStaticLoop,
  stopHorrorStaticLoop,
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
import { CHESS_PUZZLES, type ChessPuzzle } from './data/puzzles';

interface OnlineMeta {
  roomCode: string;
  playerColor: PieceColor;
  rated: boolean;
  nonce: number;
}

interface BotMeta {
  opponentType: BotOpponentType;
  elo: BotElo;
  sideChoice: BotSideChoice;
  playerColor: PieceColor;
  evilMittensStyle: EvilMittensPlayStyle;
}

interface BlunderLaserFlow {
  stage: 'idle' | 'laser' | 'prompt';
  square: Square | null;
  moveSan: string;
  reason: RageTriggerReason | null;
  laserCoords: LaserBeamCoords | null;
}

interface PunishmentGauntletState {
  active: boolean;
  puzzles: ChessPuzzle[];
  index: number;
  fen: string;
  step: number;
  lastMove: { from: Square; to: Square } | null;
  banner: HorrorOverlayBanner;
  solvedCount: number;
}

const INITIAL_BLUNDER_FLOW: BlunderLaserFlow = {
  stage: 'idle',
  square: null,
  moveSan: '',
  reason: null,
  laserCoords: null,
};

const INITIAL_PUNISHMENT_STATE: PunishmentGauntletState = {
  active: false,
  puzzles: [],
  index: 0,
  fen: START_FEN,
  step: 0,
  lastMove: null,
  banner: 'none',
  solvedCount: 0,
};

/**
 * Koç Levy'nin ekrandaki avatar gözleri ile tahtadaki hedef karenin
 * piksel merkez koordinatlarını ölçer (kırmızı lazer ışını için).
 */
function measureLaserBeamCoords(targetSquare: Square): LaserBeamCoords | null {
  if (typeof document === 'undefined') return null;
  const sqEl = document.querySelector<HTMLElement>(
    `[data-square="${targetSquare}"]`
  );
  if (!sqEl) return null;
  const sqRect = sqEl.getBoundingClientRect();

  // Önce büyük Koç Kartındaki avatarı dene; görünür değilse tahta üstündeki mini avatarı kullan
  const mainAvatar = document.querySelector<HTMLElement>(
    '[data-coach-avatar="true"]'
  );
  const miniAvatar = document.querySelector<HTMLElement>(
    '[data-coach-mini-avatar="true"]'
  );

  const isVisible = (el: HTMLElement | null): el is HTMLElement => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.bottom > 0 &&
      r.top < window.innerHeight
    );
  };

  const avatarEl = isVisible(mainAvatar)
    ? mainAvatar
    : isVisible(miniAvatar)
      ? miniAvatar
      : mainAvatar ?? miniAvatar;

  if (!avatarEl) return null;
  const avRect = avatarEl.getBoundingClientRect();

  // gemini-svg(1).svg 400x400 içinde gözler: sol (165, 157), sağ (235, 157)
  return {
    leftEye: {
      x: avRect.left + avRect.width * 0.4125,
      y: avRect.top + avRect.height * 0.3925,
    },
    rightEye: {
      x: avRect.left + avRect.width * 0.5875,
      y: avRect.top + avRect.height * 0.3925,
    },
    target: {
      x: sqRect.left + sqRect.width / 2,
      y: sqRect.top + sqRect.height / 2,
    },
  };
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
  const [preferredBotOpponent, setPreferredBotOpponent] =
    useState<BotOpponentType>('coach');
  const [preferredEvilMittensStyle, setPreferredEvilMittensStyle] =
    useState<EvilMittensPlayStyle>('cat_and_mouse');
  const [preferredBotElo, setPreferredBotElo] = useState<BotElo>(1200);
  const [preferredBotSide, setPreferredBotSide] = useState<BotSideChoice>('w');
  const [timeControlId, setTimeControlId] =
    useState<TimeControlId>('unlimited');
  const [onlineRated, setOnlineRated] = useState<boolean>(true);
  const [gameMetadata, setGameMetadata] = useState<GameMetadata | null>(null);
  const [lastEloDelta, setLastEloDelta] = useState<number | null>(null);
  const [gameSessionId, setGameSessionId] = useState(1);

  // Evil Mittens (1 ELO) canlı replik, ruh hali ve motor telemetri durumları
  const evilMittensRecentTauntsRef = useRef<string[]>([]);
  const evilMittensGoodStreakRef = useRef<number>(0);
  const evilMittensPrevBotEvalRef = useRef<number | null>(null);
  const evilMittensPurrPlayedRef = useRef<boolean>(false);
  const evilMittensLowTimeTauntedRef = useRef<boolean>(false);
  const evilMittensEndTauntedSessionRef = useRef<number>(0);
  const [evilMittensTaunt, setEvilMittensTaunt] = useState<{
    text: string;
    mood: EvilMittensMood;
    event: EvilMittensEvent;
  }>(() => {
    const { pick } = pickEvilMittensTaunt('game_start');
    return { text: pick.text, mood: pick.mood, event: pick.event };
  });
  const [evilMittensTelemetry, setEvilMittensTelemetry] = useState<{
    badge: string;
    depth: number | null;
  }>(() => ({
    badge: formatEvilMittensTelemetryBadge(resolveEvilMittensRuntimeConfig()),
    depth: null,
  }));

  // Canlı Koç Levy maçı, sarı yıldırım önizleme, kırmızı lazer & 5 bulmaca ceza modu durumları
  const liveCoachCtrlRef = useRef<LiveCoachController | null>(null);
  const livePreEvalAbortRef = useRef<AbortController | null>(null);
  const liveMoveEvalAbortRef = useRef<AbortController | null>(null);
  const laserTimerRef = useRef<number | null>(null);
  const punishmentTimerRef = useRef<number | null>(null);
  const punishmentReplyTimerRef = useRef<number | null>(null);
  const prevRagePreviewRef = useRef<RageTriggerReason | null>(null);

  const [livePreEval, setLivePreEval] = useState<PositionEval | null>(null);
  const [liveReviewedMoves, setLiveReviewedMoves] = useState<ReviewedMove[]>([]);
  const [liveCoachFeedback, setLiveCoachFeedback] =
    useState<CoachFeedback | null>(null);
  const [liveCoachEvaluating, setLiveCoachEvaluating] = useState(false);
  const [ragePreviewReason, setRagePreviewReason] =
    useState<RageTriggerReason | null>(null);
  const [blunderFlow, setBlunderFlow] = useState<BlunderLaserFlow>(
    INITIAL_BLUNDER_FLOW
  );
  const [punishment, setPunishment] = useState<PunishmentGauntletState>(
    INITIAL_PUNISHMENT_STATE
  );
  const [punishmentPendingPromo, setPunishmentPendingPromo] = useState<{
    from: Square;
    to: Square;
    color: PieceColor;
  } | null>(null);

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
        ? {
            opponentType: botMeta.opponentType,
            elo: botMeta.elo,
            playerColor: botMeta.playerColor,
            evilMittensStyle: botMeta.evilMittensStyle,
          }
        : null,
    [onlineMeta, botMeta]
  );

  const isLiveCoachMode = !onlineMeta && botMeta?.opponentType === 'coach';
  const isEvilMittensMode =
    !onlineMeta && botMeta?.opponentType === 'evil_mittens';
  const livePreEvalRef = useRef<PositionEval | null>(null);
  livePreEvalRef.current = livePreEval;
  const botMetaRef = useRef<BotMeta | null>(null);
  botMetaRef.current = botMeta;
  const onlineMetaRef = useRef<OnlineMeta | null>(null);
  onlineMetaRef.current = onlineMeta;
  const detectedOpeningNameRef = useRef<string | null>(null);

  const triggerEvilMittensTaunt = useCallback(
    (
      event: EvilMittensEvent,
      sound: 'none' | 'cute' | 'eerie' | 'purr' = 'none'
    ) => {
      const { pick, nextRecentIds } = pickEvilMittensTaunt(
        event,
        evilMittensRecentTauntsRef.current
      );
      evilMittensRecentTauntsRef.current = nextRecentIds;
      setEvilMittensTaunt({
        text: pick.text,
        mood: pick.mood,
        event: pick.event,
      });
      if (sound === 'cute') {
        playEvilMittensMeow('cute');
      } else if (sound === 'eerie') {
        playEvilMittensMeow('eerie');
      } else if (sound === 'purr') {
        playEvilMittensPurr();
      }
    },
    []
  );

  const resetEvilMittensSession = useCallback(
    (activate: boolean) => {
      evilMittensGoodStreakRef.current = 0;
      evilMittensPrevBotEvalRef.current = null;
      evilMittensPurrPlayedRef.current = false;
      evilMittensLowTimeTauntedRef.current = false;
      setEvilMittensTelemetry({
        badge: formatEvilMittensTelemetryBadge(
          resolveEvilMittensRuntimeConfig()
        ),
        depth: null,
      });
      if (activate) {
        triggerEvilMittensTaunt('game_start', 'cute');
      }
    },
    [triggerEvilMittensTaunt]
  );

  const handleEvilMittensTelemetry = useCallback(
    (update: EvilMittensTelemetryUpdate) => {
      setEvilMittensTelemetry({
        badge: formatEvilMittensTelemetryBadge(update.runtimeConfig),
        depth: update.depth,
      });
    },
    []
  );

  const handleEvilMittensMoveResult = useCallback(
    (result: EvilMittensMoveResult) => {
      setEvilMittensTelemetry({
        badge: formatEvilMittensTelemetryBadge(result.runtimeConfig),
        depth: result.depth > 0 ? result.depth : null,
      });

      const prevEval = evilMittensPrevBotEvalRef.current;
      let goodStreakTriggered = false;
      if (result.botEvalCp !== null) {
        const delta = evaluatePlayerMoveDelta({
          prevBotEvalCp: prevEval,
          currBotEvalCp: result.botEvalCp,
          currentGoodStreak: evilMittensGoodStreakRef.current,
        });
        evilMittensGoodStreakRef.current = delta.nextGoodStreak;
        goodStreakTriggered = delta.goodStreakTriggered;
        evilMittensPrevBotEvalRef.current = result.botEvalCp;
      }

      if (result.eventTag === 'underpromotion_mate') {
        triggerEvilMittensTaunt('underpromotion_mate', 'eerie');
        return;
      }
      if (result.eventTag === 'extra_queen') {
        triggerEvilMittensTaunt('extra_queen', 'eerie');
        return;
      }
      if (result.eventTag === 'player_cheap_trick') {
        triggerEvilMittensTaunt('player_cheap_trick', 'eerie');
        return;
      }
      if (result.eventTag === 'player_blunder') {
        triggerEvilMittensTaunt('player_blunder', 'eerie');
        return;
      }
      if (result.eventTag === 'cat_and_mouse') {
        if (!evilMittensPurrPlayedRef.current) {
          evilMittensPurrPlayedRef.current = true;
          triggerEvilMittensTaunt('cat_and_mouse', 'purr');
        } else {
          triggerEvilMittensTaunt('cat_and_mouse');
        }
        return;
      }
      if (result.eventTag === 'troll_opening') {
        triggerEvilMittensTaunt('troll_opening');
        return;
      }
      if (goodStreakTriggered) {
        triggerEvilMittensTaunt('player_good_streak');
      }
    },
    [triggerEvilMittensTaunt]
  );

  const clearLiveCoachTimers = useCallback(() => {
    if (laserTimerRef.current !== null) {
      window.clearTimeout(laserTimerRef.current);
      laserTimerRef.current = null;
    }
    if (punishmentTimerRef.current !== null) {
      window.clearTimeout(punishmentTimerRef.current);
      punishmentTimerRef.current = null;
    }
    if (punishmentReplyTimerRef.current !== null) {
      window.clearTimeout(punishmentReplyTimerRef.current);
      punishmentReplyTimerRef.current = null;
    }
  }, []);

  const resetLiveCoachSession = useCallback(
    (nextBotMeta?: BotMeta | null) => {
      livePreEvalAbortRef.current?.abort();
      livePreEvalAbortRef.current = null;
      liveMoveEvalAbortRef.current?.abort();
      liveMoveEvalAbortRef.current = null;
      clearLiveCoachTimers();
      stopHorrorStaticLoop();
      setLivePreEval(null);
      setLiveReviewedMoves([]);
      setLiveCoachEvaluating(false);
      setRagePreviewReason(null);
      prevRagePreviewRef.current = null;
      setBlunderFlow(INITIAL_BLUNDER_FLOW);
      setPunishment(INITIAL_PUNISHMENT_STATE);
      setPunishmentPendingPromo(null);

      if (nextBotMeta && nextBotMeta.opponentType === 'coach') {
        setLiveCoachFeedback(
          getLiveCoachWelcomeFeedback(nextBotMeta.elo, nextBotMeta.playerColor)
        );
      } else {
        setLiveCoachFeedback(null);
      }
    },
    [clearLiveCoachTimers]
  );

  const handlePlayerMoveCommitted = useCallback((move: RecordedMove) => {
    const activeBot = botMetaRef.current;
    if (onlineMetaRef.current || !activeBot || activeBot.opponentType !== 'coach') {
      return;
    }
    if (move.color !== activeBot.playerColor) return;

    setRagePreviewReason(null);
    prevRagePreviewRef.current = null;

    liveMoveEvalAbortRef.current?.abort();
    const controller = new AbortController();
    liveMoveEvalAbortRef.current = controller;
    setLiveCoachEvaluating(true);

    if (!liveCoachCtrlRef.current) {
      liveCoachCtrlRef.current = new LiveCoachController();
    }

    const preEval = livePreEvalRef.current;
    liveCoachCtrlRef.current
      .evaluatePlayerMove(move, preEval, 10, controller.signal)
      .then(({ reviewedMove, rageReason }) => {
        if (controller.signal.aborted) return;

        setLiveReviewedMoves((prev) => [
          ...prev.filter((m) => m.ply < reviewedMove.ply),
          reviewedMove,
        ]);

        if (rageReason) {
          // KIRMIZI LAZER YOK ETME SEKANSINI BAŞLAT!
          const laserCoords = measureLaserBeamCoords(move.to);
          setBlunderFlow({
            stage: 'laser',
            square: move.to,
            moveSan: move.san,
            reason: rageReason,
            laserCoords,
          });
          setLiveCoachFeedback(
            getLaserBlunderPromptFeedback(rageReason, move.san, true)
          );
          playLaserVaporizeSound();

          if (laserTimerRef.current !== null) {
            window.clearTimeout(laserTimerRef.current);
          }
          laserTimerRef.current = window.setTimeout(() => {
            laserTimerRef.current = null;
            setBlunderFlow((prev) =>
              prev.stage === 'laser'
                ? { ...prev, stage: 'prompt', laserCoords: null }
                : prev
            );
            setLiveCoachFeedback(
              getLaserBlunderPromptFeedback(rageReason, move.san, false)
            );
            playLightningSnapSound();
          }, 560);
          return;
        }

        const fb = evaluateTurkishCoachFeedback(
          buildCoachContextFromReviewedMove(
            reviewedMove,
            detectedOpeningNameRef.current
          )
        );
        setLiveCoachFeedback(fb);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      })
      .finally(() => {
        if (liveMoveEvalAbortRef.current === controller) {
          liveMoveEvalAbortRef.current = null;
          setLiveCoachEvaluating(false);
        }
      });
  }, []);

  const pauseBotReply =
    isLiveCoachMode &&
    (liveCoachEvaluating || blunderFlow.stage !== 'idle' || punishment.active);

  const game = useChessGame(transport, undefined, {
    initialMoves: initial.initialMoves,
    initialResignedBy: initial.initialResignedBy,
    botConfig: activeBotConfig,
    clocks,
    incrementMs: tcConfig.incrementSeconds * 1000,
    pauseBotReply,
    autoQueenPromotion: settings.autoQueenPromotion,
    onMoveCommitted: handleMoveCommitted,
    onPlayerMoveCommitted: handlePlayerMoveCommitted,
    onBotMoveResult: handleEvilMittensMoveResult,
    onEvilMittensTelemetry: handleEvilMittensTelemetry,
    onStateChange: handleStateChange,
  });

  detectedOpeningNameRef.current = game.detectedOpening?.name ?? null;

  // Koç Levy modundan çıkıldığında veya uygulama kapanırken canlı motoru & korku sesini kapat
  useEffect(() => {
    if (!isLiveCoachMode || game.isReviewMode) {
      livePreEvalAbortRef.current?.abort();
      liveMoveEvalAbortRef.current?.abort();
      liveCoachCtrlRef.current?.terminate();
      liveCoachCtrlRef.current = null;
    }
  }, [isLiveCoachMode, game.isReviewMode]);

  useEffect(() => {
    return () => {
      clearLiveCoachTimers();
      stopHorrorStaticLoop();
      livePreEvalAbortRef.current?.abort();
      liveMoveEvalAbortRef.current?.abort();
      liveCoachCtrlRef.current?.terminate();
      liveCoachCtrlRef.current = null;
    };
  }, [clearLiveCoachTimers]);

  // Koç Levy canlı maçında sıra oyuncuya geçtiğinde konumu arka planda anında ön-değerlendir
  useEffect(() => {
    if (
      !isLiveCoachMode ||
      !botMeta ||
      game.isReviewMode ||
      game.gameResult.status !== 'playing' ||
      blunderFlow.stage !== 'idle' ||
      punishment.active ||
      game.liveTurn !== botMeta.playerColor
    ) {
      return undefined;
    }

    livePreEvalAbortRef.current?.abort();
    const controller = new AbortController();
    livePreEvalAbortRef.current = controller;

    if (!liveCoachCtrlRef.current) {
      liveCoachCtrlRef.current = new LiveCoachController();
    }

    const fenToEval = game.currentFen;
    liveCoachCtrlRef.current
      .evaluatePosition(fenToEval, 10, controller.signal)
      .then((evalRes) => {
        if (controller.signal.aborted) return;
        setLivePreEval(evalRes);
      })
      .catch(() => {
        // İptal sessizce geçilir
      });

    return () => {
      controller.abort();
    };
  }, [
    isLiveCoachMode,
    botMeta,
    game.isReviewMode,
    game.gameResult.status,
    game.liveTurn,
    game.currentFen,
    blunderFlow.stage,
    punishment.active,
  ]);

  // Taşa dokunma / sürükleme sırasında anlık sarı yıldırım öfke önizlemesi
  const handleBoardPieceInteract = useCallback(
    (info: PieceInteractInfo | null) => {
      if (
        !isLiveCoachMode ||
        !botMeta ||
        game.isReviewMode ||
        blunderFlow.stage !== 'idle' ||
        punishment.active ||
        game.liveTurn !== botMeta.playerColor
      ) {
        if (prevRagePreviewRef.current !== null) {
          prevRagePreviewRef.current = null;
          setRagePreviewReason(null);
        }
        return;
      }

      if (!info) {
        if (prevRagePreviewRef.current !== null) {
          prevRagePreviewRef.current = null;
          setRagePreviewReason(null);
        }
        return;
      }

      const danger = inspectTouchedPieceDanger(
        game.currentFen,
        info.square,
        info.hoverTarget,
        livePreEvalRef.current
      );
      if (danger !== prevRagePreviewRef.current) {
        if (danger !== null && prevRagePreviewRef.current === null) {
          playLightningSnapSound();
        }
        prevRagePreviewRef.current = danger;
        setRagePreviewReason(danger);
      }
    },
    [
      isLiveCoachMode,
      botMeta,
      game.isReviewMode,
      game.liveTurn,
      game.currentFen,
      blunderFlow.stage,
      punishment.active,
    ]
  );

  // Kırmızı lazer sonrası "Evet, Geri Dön"
  const handleAcceptBlunderRollback = useCallback(() => {
    const rolledBackPly = game.moves.length;
    setBlunderFlow(INITIAL_BLUNDER_FLOW);
    setLiveReviewedMoves((prev) => prev.filter((m) => m.ply < rolledBackPly));
    setLiveCoachFeedback(getPostRollbackFeedback(false));
    game.rollbackLastMove();
  }, [game]);

  // Ceza Bulmacasında Başarısızlık -> "YOU ARE FAILURE" + Site Bağlantı Hatası
  const triggerPunishmentFailure = useCallback(() => {
    clearLiveCoachTimers();
    playHorrorFailureStinger();
    setPunishmentPendingPromo(null);
    setPunishment((prev) => ({ ...prev, banner: 'failure' }));

    punishmentTimerRef.current = window.setTimeout(() => {
      punishmentTimerRef.current = null;
      stopHorrorStaticLoop();
      setPunishment((prev) => ({ ...prev, banner: 'connection_error' }));
    }, 2200);
  }, [clearLiveCoachTimers]);

  // Kırmızı lazer sonrası "Hayır" -> Siyah-beyaz yüksek kontrast + korkutucu cızırtı + 5 mat bulmacası!
  const handleRejectBlunderRollback = useCallback(() => {
    const selected = selectPunishmentPuzzles(5);
    if (selected.length === 0) {
      handleAcceptBlunderRollback();
      return;
    }
    setBlunderFlow(INITIAL_BLUNDER_FLOW);
    setPunishmentPendingPromo(null);
    setPunishment({
      active: true,
      puzzles: selected,
      index: 0,
      fen: selected[0].fen,
      step: 0,
      lastMove: null,
      banner: 'none',
      solvedCount: 0,
    });
    startHorrorStaticLoop();
  }, [handleAcceptBlunderRollback]);

  // Ceza Bulmacası hamle doğrulama
  const applyPunishmentAttempt = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece) => {
      if (!punishment.active || punishment.banner !== 'none') return;
      const activePz = punishment.puzzles[punishment.index];
      if (!activePz) return;
      const expectedUci = activePz.solutionUci[punishment.step];
      if (!expectedUci) return;

      const recorded = applyMove(
        punishment.fen,
        { from, to, promotion },
        punishment.step + 1
      );
      if (!recorded) return;

      const isFinalStep = punishment.step + 1 >= activePz.solutionUci.length;
      let deliveredCheckmate = false;
      try {
        deliveredCheckmate = new Chess(recorded.fenAfter).isCheckmate();
      } catch {
        deliveredCheckmate = false;
      }

      const isCorrect =
        recorded.uci === expectedUci || (isFinalStep && deliveredCheckmate);

      if (!isCorrect) {
        triggerPunishmentFailure();
        return;
      }

      playMoveFeedback(recorded, { status: 'playing' });
      const nextStep = punishment.step + 1;

      if (nextStep >= activePz.solutionUci.length || deliveredCheckmate) {
        // Bulmaca çözüldü! Korkutucu "GREAT" göster
        const nextSolved = punishment.index + 1;
        setPunishment((prev) => ({
          ...prev,
          fen: recorded.fenAfter,
          step: nextStep,
          lastMove: { from: recorded.from, to: recorded.to },
          banner: 'great',
          solvedCount: nextSolved,
        }));
        playHorrorGreatStinger();

        punishmentTimerRef.current = window.setTimeout(() => {
          punishmentTimerRef.current = null;
          if (nextSolved >= punishment.puzzles.length) {
            // 5/5 tamamlandı! Ceza bitti -> blunder öncesi pozisyona geri dön!
            stopHorrorStaticLoop();
            setPunishment(INITIAL_PUNISHMENT_STATE);
            setPunishmentPendingPromo(null);
            const rolledBackPly = game.moves.length;
            setLiveReviewedMoves((prev) =>
              prev.filter((m) => m.ply < rolledBackPly)
            );
            setLiveCoachFeedback(getPostRollbackFeedback(true));
            game.rollbackLastMove();
          } else {
            const nextPz = punishment.puzzles[nextSolved];
            setPunishment((prev) => ({
              ...prev,
              index: nextSolved,
              fen: nextPz.fen,
              step: 0,
              lastMove: null,
              banner: 'none',
            }));
          }
        }, 1150);
        return;
      }

      // 2 hamlede mat bulmacasında rakibin zorunlu cevabını otomatik oyna
      setPunishment((prev) => ({
        ...prev,
        fen: recorded.fenAfter,
        step: nextStep,
        lastMove: { from: recorded.from, to: recorded.to },
      }));

      const replyUci = activePz.solutionUci[nextStep];
      const parsedReply = parseUci(replyUci);
      if (parsedReply) {
        punishmentReplyTimerRef.current = window.setTimeout(() => {
          punishmentReplyTimerRef.current = null;
          const replyRec = applyMove(
            recorded.fenAfter,
            parsedReply,
            nextStep + 1
          );
          if (replyRec) {
            playMoveFeedback(replyRec, { status: 'playing' });
            setPunishment((prev) => ({
              ...prev,
              fen: replyRec.fenAfter,
              step: nextStep + 1,
              lastMove: { from: replyRec.from, to: replyRec.to },
            }));
          }
        }, 300);
      }
    },
    [punishment, triggerPunishmentFailure, game]
  );

  const handlePunishmentMoveAttempt = useCallback(
    (from: Square, to: Square) => {
      if (!punishment.active || punishment.banner !== 'none') return;
      if (isPromotionMove(punishment.fen, from, to)) {
        if (settings.autoQueenPromotion) {
          applyPunishmentAttempt(from, to, 'q');
          return;
        }
        setPunishmentPendingPromo({ from, to, color: getTurn(punishment.fen) });
        return;
      }
      applyPunishmentAttempt(from, to);
    },
    [punishment.active, punishment.banner, punishment.fen, settings.autoQueenPromotion, applyPunishmentAttempt]
  );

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

  // Evil Mittens: oyuncunun süresi 20 saniyenin altına düştüğünde özel replik tetikle
  useEffect(() => {
    if (
      !isEvilMittensMode ||
      !botMeta ||
      game.gameResult.status !== 'playing' ||
      game.isReviewMode ||
      !clocks ||
      evilMittensLowTimeTauntedRef.current
    ) {
      return;
    }
    const playerRemaining = clocks[botMeta.playerColor];
    if (playerRemaining > 0 && playerRemaining < 20_000) {
      evilMittensLowTimeTauntedRef.current = true;
      triggerEvilMittensTaunt('player_low_time');
    }
  }, [
    isEvilMittensMode,
    botMeta,
    game.gameResult.status,
    game.isReviewMode,
    clocks,
    triggerEvilMittensTaunt,
  ]);

  // Evil Mittens: maç sonu olay replikleri (mat, pes, beraberlik, şok yenilgi)
  useEffect(() => {
    if (!isEvilMittensMode || !botMeta || game.gameResult.status !== 'finished') {
      return;
    }
    if (evilMittensEndTauntedSessionRef.current === gameSessionId) {
      return;
    }
    evilMittensEndTauntedSessionRef.current = gameSessionId;

    if (
      game.gameResult.reason === 'resignation' &&
      game.gameResult.winner !== botMeta.playerColor
    ) {
      triggerEvilMittensTaunt('player_resign', 'eerie');
      return;
    }
    if (game.gameResult.winner === 'draw') {
      triggerEvilMittensTaunt('player_draw');
      return;
    }
    if (game.gameResult.winner === botMeta.playerColor) {
      triggerEvilMittensTaunt('player_win');
      return;
    }
    // Final Şov (at/fil terfisiyle mat) repliği az önce tetiklendiyse onu ezme
    setEvilMittensTaunt((prev) => {
      if (prev.event === 'underpromotion_mate') return prev;
      const { pick, nextRecentIds } = pickEvilMittensTaunt(
        'bot_win',
        evilMittensRecentTauntsRef.current
      );
      evilMittensRecentTauntsRef.current = nextRecentIds;
      playEvilMittensMeow('eerie');
      return { text: pick.text, mood: pick.mood, event: pick.event };
    });
  }, [
    isEvilMittensMode,
    botMeta,
    game.gameResult,
    gameSessionId,
    triggerEvilMittensTaunt,
  ]);

  // Oyun bittiğinde giriş yapmış kullanıcının ELO ve maç geçmişini güncelle
  const recordedGameRef = useRef<number>(0);
  useEffect(() => {
    if (game.gameResult.status !== 'finished') return;
    if (blunderFlow.stage !== 'idle' || punishment.active || liveCoachEvaluating) {
      return;
    }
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
        ? botMeta.opponentType === 'evil_mittens'
          ? 'Evil Mittens (1)'
          : botMeta.opponentType === 'coach'
            ? `Koç Levy (${botMeta.elo})`
            : `Bot (${botMeta.elo})`
        : 'Yerel Rakip';
    const opponentElo = isOnline
      ? (opponentProfile?.elo ?? DEFAULT_ELO)
      : isBot && botMeta
        ? botMeta.opponentType === 'evil_mittens'
          ? 1
          : botMeta.elo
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
      if (botMeta?.opponentType === 'evil_mittens') {
        resetEvilMittensSession(true);
      }
      game.hydrateGame([], null);
    },
    [botMeta?.opponentType, game, resetClocksFor, resetEvilMittensSession]
  );

  const switchToLocalMode = useCallback(() => {
    setActiveView('play');
    if (onlineMeta) {
      clearOnlineSession();
      setOnlineMeta(null);
      setConnectionError(null);
    }
    setBotMeta(null);
    resetLiveCoachSession(null);
    resetEvilMittensSession(false);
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
    resetLiveCoachSession,
    resetEvilMittensSession,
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
    const preserveCustomFen =
      game.startFen !== START_FEN && game.moves.length === 0;
    const playerColor = preserveCustomFen
      ? getTurn(game.startFen)
      : resolveBotPlayerColor(preferredBotSide);
    const nextMeta: BotMeta = {
      opponentType: preferredBotOpponent,
      elo: preferredBotElo,
      sideChoice: preserveCustomFen ? playerColor : preferredBotSide,
      playerColor,
      evilMittensStyle: preferredEvilMittensStyle,
    };
    setBotMeta(nextMeta);
    resetLiveCoachSession(nextMeta);
    resetEvilMittensSession(nextMeta.opponentType === 'evil_mittens');
    setGameMetadata(null);
    setLastEloDelta(null);
    setBoardFlipped(false);
    setGameSessionId((n) => n + 1);
    resetClocksFor(timeControlId);
    if (!preserveCustomFen) {
      game.hydrateGame([], null);
    }
  }, [
    botMeta,
    game,
    onlineMeta,
    preferredBotOpponent,
    preferredEvilMittensStyle,
    preferredBotElo,
    preferredBotSide,
    resetClocksFor,
    resetLiveCoachSession,
    resetEvilMittensSession,
    timeControlId,
  ]);

  const handleChangeBotOpponentType = useCallback(
    (opponentType: BotOpponentType) => {
      setPreferredBotOpponent(opponentType);
      const sideChoice = botMeta?.sideChoice ?? preferredBotSide;
      const elo = botMeta?.elo ?? preferredBotElo;
      const evilMittensStyle =
        botMeta?.evilMittensStyle ?? preferredEvilMittensStyle;
      const preserveCustomFen =
        game.startFen !== START_FEN && game.moves.length === 0;
      const playerColor = preserveCustomFen
        ? getTurn(game.startFen)
        : resolveBotPlayerColor(sideChoice);
      const nextMeta: BotMeta = {
        opponentType,
        elo,
        sideChoice,
        playerColor,
        evilMittensStyle,
      };
      setBotMeta(nextMeta);
      resetLiveCoachSession(nextMeta);
      resetEvilMittensSession(opponentType === 'evil_mittens');
      setGameMetadata(null);
      setLastEloDelta(null);
      setGameSessionId((n) => n + 1);
      resetClocksFor(timeControlId);
      if (!preserveCustomFen) {
        game.hydrateGame([], null);
      }
    },
    [
      botMeta,
      game,
      preferredBotElo,
      preferredBotSide,
      preferredEvilMittensStyle,
      resetClocksFor,
      resetLiveCoachSession,
      resetEvilMittensSession,
      timeControlId,
    ]
  );

  // Evil Mittens oyun tarzı yalnızca maç başlamadan önce (moves.length === 0) değiştirilebilir
  const handleChangeEvilMittensStyle = useCallback(
    (style: EvilMittensPlayStyle) => {
      if (game.moves.length > 0) return;
      setPreferredEvilMittensStyle(style);
      setBotMeta((prev) =>
        prev ? { ...prev, evilMittensStyle: style } : prev
      );
    },
    [game.moves.length]
  );

  const handleChangeBotElo = useCallback(
    (elo: BotElo) => {
      setPreferredBotElo(elo);
      const opponentType = botMeta?.opponentType ?? preferredBotOpponent;
      const sideChoice = botMeta?.sideChoice ?? preferredBotSide;
      const evilMittensStyle =
        botMeta?.evilMittensStyle ?? preferredEvilMittensStyle;
      const nextMeta: BotMeta = {
        opponentType,
        elo,
        sideChoice,
        playerColor: resolveBotPlayerColor(sideChoice),
        evilMittensStyle,
      };
      setBotMeta(nextMeta);
      resetLiveCoachSession(nextMeta);
      setGameMetadata(null);
      setLastEloDelta(null);
      setGameSessionId((n) => n + 1);
      resetClocksFor(timeControlId);
      game.hydrateGame([], null);
    },
    [
      botMeta,
      game,
      preferredBotOpponent,
      preferredBotSide,
      preferredEvilMittensStyle,
      resetClocksFor,
      resetLiveCoachSession,
      timeControlId,
    ]
  );

  const handleChangeBotSide = useCallback(
    (sideChoice: BotSideChoice) => {
      setPreferredBotSide(sideChoice);
      const opponentType = botMeta?.opponentType ?? preferredBotOpponent;
      const elo = botMeta?.elo ?? preferredBotElo;
      const evilMittensStyle =
        botMeta?.evilMittensStyle ?? preferredEvilMittensStyle;
      const nextMeta: BotMeta = {
        opponentType,
        elo,
        sideChoice,
        playerColor: resolveBotPlayerColor(sideChoice),
        evilMittensStyle,
      };
      setBotMeta(nextMeta);
      resetLiveCoachSession(nextMeta);
      resetEvilMittensSession(opponentType === 'evil_mittens');
      setGameMetadata(null);
      setLastEloDelta(null);
      setGameSessionId((n) => n + 1);
      resetClocksFor(timeControlId);
      game.hydrateGame([], null);
    },
    [
      botMeta,
      game,
      preferredBotOpponent,
      preferredBotElo,
      preferredEvilMittensStyle,
      resetClocksFor,
      resetLiveCoachSession,
      resetEvilMittensSession,
      timeControlId,
    ]
  );

  const handleNewGame = useCallback(() => {
    setGameMetadata(null);
    setLastEloDelta(null);
    setGameSessionId((n) => n + 1);
    resetClocksFor(timeControlId);
    if (botMeta) {
      const nextMeta: BotMeta = {
        ...botMeta,
        playerColor: resolveBotPlayerColor(botMeta.sideChoice),
        evilMittensStyle: preferredEvilMittensStyle,
      };
      setBotMeta(nextMeta);
      resetLiveCoachSession(nextMeta);
      resetEvilMittensSession(nextMeta.opponentType === 'evil_mittens');
    } else {
      resetLiveCoachSession(null);
      resetEvilMittensSession(false);
    }
    game.handleNewGame();
  }, [
    botMeta,
    game,
    preferredEvilMittensStyle,
    resetClocksFor,
    resetLiveCoachSession,
    resetEvilMittensSession,
    timeControlId,
  ]);

  const handleTakebackWithCoach = useCallback(() => {
    const prevLen = game.moves.length;
    game.handleTakeback();
    if (isLiveCoachMode) {
      const removeCount =
        botMeta && game.liveTurn === botMeta.playerColor && prevLen >= 2
          ? 2
          : 1;
      const keepPly = Math.max(0, prevLen - removeCount);
      setLiveReviewedMoves((prev) => prev.filter((m) => m.ply <= keepPly));
      setRagePreviewReason(null);
      prevRagePreviewRef.current = null;
    }
    if (isEvilMittensMode && prevLen > 0) {
      evilMittensPrevBotEvalRef.current = null;
      triggerEvilMittensTaunt('player_takeback');
    }
  }, [game, isLiveCoachMode, isEvilMittensMode, botMeta, triggerEvilMittensTaunt]);

  const handleRequestHint = useCallback(() => {
    if (
      isEvilMittensMode &&
      game.gameResult.status === 'playing' &&
      !game.isReviewMode
    ) {
      triggerEvilMittensTaunt('player_hint_used');
    }
    void game.requestHint();
  }, [game, isEvilMittensMode, triggerEvilMittensTaunt]);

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

  const showEvalBar =
    activeView === 'play' && game.isReviewMode && !punishment.active;
  const gameMode: 'local' | 'bot' | 'online' = onlineMeta
    ? 'online'
    : botMeta
      ? 'bot'
      : 'local';

  const activePunishmentPuzzle = punishment.active
    ? punishment.puzzles[punishment.index] ?? null
    : null;
  const punishmentPlayerColor: PieceColor = activePunishmentPuzzle
    ? getTurn(activePunishmentPuzzle.fen)
    : 'w';

  const baseOrientation: PieceColor = punishment.active
    ? punishmentPlayerColor
    : activeView === 'puzzles'
      ? getTurn(currentPuzzle.fen)
      : (onlineMeta?.playerColor ?? botMeta?.playerColor ?? 'w');
  const boardOrientation: PieceColor =
    boardFlipped && !punishment.active
      ? baseOrientation === 'w'
        ? 'b'
        : 'w'
      : baseOrientation;

  const topColor: PieceColor = boardOrientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = boardOrientation === 'w' ? 'w' : 'b';

  // Canlı Koç Levy görünür ruh hali & yorum önceliği:
  // 1) Kırmızı Lazer / Blunder Sorusu -> 2) Taş Dokunma Sarı Yıldırım Önizleme -> 3) Son Hamle Yorumu -> 4) Karşılama
  const displayedLiveCoachFeedback: CoachFeedback | null = useMemo(() => {
    if (!isLiveCoachMode || !botMeta) return null;
    if (blunderFlow.stage !== 'idle' && blunderFlow.reason) {
      return getLaserBlunderPromptFeedback(
        blunderFlow.reason,
        blunderFlow.moveSan,
        blunderFlow.stage === 'laser'
      );
    }
    if (ragePreviewReason) {
      return getRagePreviewFeedback(ragePreviewReason);
    }
    return (
      liveCoachFeedback ??
      getLiveCoachWelcomeFeedback(botMeta.elo, botMeta.playerColor)
    );
  }, [isLiveCoachMode, botMeta, blunderFlow, ragePreviewReason, liveCoachFeedback]);

  const liveCoachMood: CoachMood | null = useMemo(() => {
    if (punishment.active) return 'rage_lightning';
    if (!isLiveCoachMode) return null;
    return displayedLiveCoachFeedback?.mood ?? 'welcome';
  }, [punishment.active, isLiveCoachMode, displayedLiveCoachFeedback?.mood]);

  const liveActiveReviewedMove: ReviewedMove | null = useMemo(() => {
    if (!isLiveCoachMode || liveReviewedMoves.length === 0) return null;
    // Seçili hamleye göre ya da en son analiz edilen oyuncu hamlesine göre göster
    const exact = liveReviewedMoves.find((rm) => rm.ply === game.viewPly);
    if (exact) return exact;
    if (game.viewPly === game.moves.length) {
      return liveReviewedMoves[liveReviewedMoves.length - 1] ?? null;
    }
    return null;
  }, [isLiveCoachMode, liveReviewedMoves, game.viewPly, game.moves.length]);

  const liveMoveBadgeOverlay: SquareBadgeOverlay | null = useMemo(() => {
    if (!isLiveCoachMode || game.isReviewMode || blunderFlow.stage !== 'idle') {
      return null;
    }
    if (!liveActiveReviewedMove) return null;
    // Son 2 yarım-hamle içindeyse (oyuncu oynadıktan sonra Levy cevap verse bile) rozeti tahtada göster
    const plyDiff = game.viewPly - liveActiveReviewedMove.ply;
    if (plyDiff < 0 || plyDiff > 1) return null;
    return {
      square: liveActiveReviewedMove.move.to,
      badge: BADGE_META[liveActiveReviewedMove.classification],
      ply: liveActiveReviewedMove.ply,
    };
  }, [
    isLiveCoachMode,
    game.isReviewMode,
    blunderFlow.stage,
    liveActiveReviewedMove,
    game.viewPly,
  ]);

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
        coachMood: null as CoachMood | null,
        evilMittensMood: null as EvilMittensMood | null,
      };
    }

    if (onlineMeta) {
      const isMe = onlineMeta.playerColor === color;
      if (isMe) {
        return {
          label: `${user?.displayName ?? base} (Sen)`,
          rating: user ? user.ratings[tcConfig.category] : DEFAULT_ELO,
          eloDelta: lastEloDelta,
          coachMood: null as CoachMood | null,
          evilMittensMood: null as EvilMittensMood | null,
        };
      }
      return {
        label: opponentProfile?.username ?? `${base} (Rakip)`,
        rating: opponentProfile?.elo,
        eloDelta: null,
        coachMood: null as CoachMood | null,
        evilMittensMood: null as EvilMittensMood | null,
      };
    }

    if (botMeta) {
      const isMe = botMeta.playerColor === color;
      if (isMe) {
        return {
          label: `${user?.displayName ?? base} (Sen)`,
          rating: user ? user.ratings[tcConfig.category] : undefined,
          eloDelta: null,
          coachMood: null as CoachMood | null,
          evilMittensMood: null as EvilMittensMood | null,
        };
      }
      if (botMeta.opponentType === 'evil_mittens') {
        return {
          label: 'Evil Mittens',
          rating: 1,
          title: undefined,
          eloDelta: null,
          coachMood: null as CoachMood | null,
          evilMittensMood: evilMittensTaunt.mood,
        };
      }
      const isCoach = botMeta.opponentType === 'coach';
      return {
        label: isCoach ? 'Koç Levy' : 'Bot',
        rating: botMeta.elo,
        title: isCoach ? 'IM' : undefined,
        eloDelta: null,
        coachMood: isCoach ? (liveCoachMood ?? 'welcome') : null,
        evilMittensMood: null as EvilMittensMood | null,
      };
    }

    return {
      label: color === 'w' && user ? `${user.displayName} (Beyaz)` : base,
      rating:
        color === 'w' && user ? user.ratings[tcConfig.category] : undefined,
      eloDelta: null,
      coachMood: null as CoachMood | null,
      evilMittensMood: null as EvilMittensMood | null,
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
          opponentType: botMeta.opponentType,
          elo: botMeta.elo,
          sideChoice: botMeta.sideChoice,
          playerColor: botMeta.playerColor,
          thinking: game.botThinking,
          evilMittensStyle: botMeta.evilMittensStyle,
        }
      : null;

  const evilMittensPanelInfo: EvilMittensPanelInfo | null =
    isEvilMittensMode && botMeta
      ? {
          mood: evilMittensTaunt.mood,
          tauntText: evilMittensTaunt.text,
          playStyle: botMeta.evilMittensStyle,
          telemetryBadge: evilMittensTelemetry.badge,
          searchDepth: evilMittensTelemetry.depth,
          initializing: game.botThinking && evilMittensTelemetry.depth === null,
        }
      : null;

  const blunderPromptActions =
    blunderFlow.stage === 'prompt'
      ? {
          onAcceptRollback: handleAcceptBlunderRollback,
          onRejectRollback: handleRejectBlunderRollback,
        }
      : null;

  const punishmentPanelInfo: PunishmentPanelInfo | null =
    punishment.active && activePunishmentPuzzle
      ? {
          active: true,
          currentIndex: punishment.index,
          totalPuzzles: punishment.puzzles.length,
          puzzleTitle: activePunishmentPuzzle.title,
          puzzleTheme: activePunishmentPuzzle.theme,
          turnColor: punishmentPlayerColor,
          onGiveUp: triggerPunishmentFailure,
        }
      : null;

  const currentExportPgn = useMemo(() => {
    const botHeaders: Partial<GameMetadata> =
      !gameMetadata && isEvilMittensMode && botMeta
        ? {
            whiteName:
              botMeta.playerColor === 'w'
                ? (user?.displayName ?? 'Oyuncu')
                : 'Evil Mittens',
            blackName:
              botMeta.playerColor === 'b'
                ? (user?.displayName ?? 'Oyuncu')
                : 'Evil Mittens',
            whiteElo:
              botMeta.playerColor === 'w'
                ? user?.ratings[tcConfig.category]
                : 1,
            blackElo:
              botMeta.playerColor === 'b'
                ? user?.ratings[tcConfig.category]
                : 1,
          }
        : {};
    return exportGameToPgn(
      game.moves,
      {
        ...botHeaders,
        ...gameMetadata,
        opening: game.detectedOpening?.name ?? gameMetadata?.opening,
        eco: game.detectedOpening?.eco ?? gameMetadata?.eco,
        timeControl: tcConfig.label,
      },
      game.gameResult,
      game.startFen
    );
  }, [
    game.moves,
    gameMetadata,
    isEvilMittensMode,
    botMeta,
    user,
    tcConfig.category,
    game.detectedOpening,
    tcConfig.label,
    game.gameResult,
    game.startFen,
  ]);

  const puzzleMaterial = useMemo(
    () => getMaterialSummary(puzzleFen),
    [puzzleFen]
  );
  const puzzleTurn = useMemo(() => getTurn(puzzleFen), [puzzleFen]);
  const puzzlePlayerColor = getTurn(currentPuzzle.fen);

  const punishmentMaterial = useMemo(
    () => getMaterialSummary(punishment.fen),
    [punishment.fen]
  );
  const punishmentTurn = useMemo(
    () => getTurn(punishment.fen),
    [punishment.fen]
  );

  const topProps = getPlayerStripProps(topColor);
  const bottomProps = getPlayerStripProps(bottomColor);
  const whiteProps = getPlayerStripProps('w');
  const blackProps = getPlayerStripProps('b');

  const boardInteractive =
    game.interactive &&
    blunderFlow.stage === 'idle' &&
    !liveCoachEvaluating &&
    !punishment.active;

  return (
    <PieceStyleContext.Provider value={settings.pieceStyle}>
      <div
        className={`app-shell${
          punishment.active ? ' is-horror-punishment' : ''
        }`}
        data-board-theme={settings.boardTheme}
      >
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
            if (punishment.active) return;
            setActiveView(v);
            setBoardFlipped(false);
          }}
          onOpenPgn={() => {
            if (!punishment.active) setPgnModalOpen(true);
          }}
          onOpenChessCom={() => {
            if (punishment.active) return;
            setChessComDefaultUser(user?.chessComUsername);
            setChessComModalOpen(true);
          }}
          onOpenSettings={() => {
            if (!punishment.active) setSettingsModalOpen(true);
          }}
          onOpenAccount={() => {
            if (!punishment.active) setAccountModalOpen(true);
          }}
          onChangeBoardTheme={handleChangeBoardTheme}
          onChangeColorScheme={setColorScheme}
          onToggleCoordinates={handleToggleCoordinates}
          onToggleSound={handleToggleSound}
          onFlipBoard={() => {
            if (!punishment.active) setBoardFlipped((v) => !v);
          }}
        />

        <main className={`workspace${showEvalBar ? '' : ' no-eval'}`}>
          {showEvalBar && (
            <EvalBar
              evaluation={game.activeEvaluation}
              orientation={boardOrientation}
            />
          )}

          <section className="board-column" aria-label="Satranç alanı">
            {punishment.active && activePunishmentPuzzle ? (
              <>
                <CapturedBar
                  label="Koç Levy (Ceza Sınavı)"
                  color={topColor}
                  title="IM"
                  coachMood="rage_lightning"
                  isTurn={punishmentTurn === topColor}
                  capturedPieces={
                    topColor === 'w'
                      ? punishmentMaterial.capturedByWhite
                      : punishmentMaterial.capturedByBlack
                  }
                  advantage={
                    topColor === 'w'
                      ? Math.max(0, punishmentMaterial.whiteAdvantage)
                      : Math.max(0, -punishmentMaterial.whiteAdvantage)
                  }
                />

                <ChessBoard
                  fen={punishment.fen}
                  interactive={punishment.banner === 'none'}
                  controllableSides={[punishmentPlayerColor]}
                  orientation={boardOrientation}
                  showCoordinates={settings.showCoordinates}
                  showLegalMoves={settings.showLegalMoves}
                  highlightLastMove={settings.highlightLastMove}
                  animationSpeed={settings.animationSpeed}
                  pieceStyle={settings.pieceStyle}
                  lastMove={punishment.lastMove}
                  onMoveAttempt={handlePunishmentMoveAttempt}
                />

                <CapturedBar
                  label={`${user?.displayName ?? 'Sen'} — Bulmaca ${punishment.index + 1}/${punishment.puzzles.length}`}
                  color={bottomColor}
                  isTurn={punishmentTurn === bottomColor}
                  capturedPieces={
                    bottomColor === 'w'
                      ? punishmentMaterial.capturedByWhite
                      : punishmentMaterial.capturedByBlack
                  }
                  advantage={
                    bottomColor === 'w'
                      ? Math.max(0, punishmentMaterial.whiteAdvantage)
                      : Math.max(0, -punishmentMaterial.whiteAdvantage)
                  }
                />
              </>
            ) : activeView === 'play' ? (
              <>
                <CapturedBar
                  label={topProps.label}
                  color={topColor}
                  rating={topProps.rating}
                  title={topProps.title}
                  eloDelta={topProps.eloDelta}
                  coachMood={topProps.coachMood}
                  evilMittensMood={topProps.evilMittensMood}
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
                  interactive={boardInteractive}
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
                  moveBadge={
                    game.isReviewMode
                      ? game.moveBadgeOverlay
                      : liveMoveBadgeOverlay
                  }
                  vaporizingSquare={
                    blunderFlow.stage === 'laser' ? blunderFlow.square : null
                  }
                  hiddenPieceSquare={
                    blunderFlow.stage === 'prompt' ? blunderFlow.square : null
                  }
                  onPieceInteract={
                    isLiveCoachMode && !game.isReviewMode
                      ? handleBoardPieceInteract
                      : undefined
                  }
                  onMoveAttempt={game.handleMoveAttempt}
                />

                <CapturedBar
                  label={bottomProps.label}
                  color={bottomColor}
                  rating={bottomProps.rating}
                  title={bottomProps.title}
                  eloDelta={bottomProps.eloDelta}
                  coachMood={bottomProps.coachMood}
                  evilMittensMood={bottomProps.evilMittensMood}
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
                    onClick={() =>
                      game.setViewPly(Math.max(0, game.viewPly - 1))
                    }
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
                  isTurn={
                    puzzleStatus !== 'solved' && puzzleTurn === bottomColor
                  }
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

          {activeView === 'play' || punishment.active ? (
            <SidePanel
              gameMode={gameMode}
              supabaseConfigured={supabaseConfigured}
              envWarning={envWarning}
              onlineRoom={onlineRoomInfo}
              botInfo={botPanelInfo}
              evilMittensInfo={evilMittensPanelInfo}
              timeControlId={timeControlId}
              onlineRated={onlineRated}
              gameMetadata={gameMetadata}
              detectedOpening={game.detectedOpening}
              whiteName={whiteProps.label}
              blackName={blackProps.label}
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
              liveReviewedMoves={isLiveCoachMode ? liveReviewedMoves : null}
              liveActiveReviewedMove={
                isLiveCoachMode ? liveActiveReviewedMove : null
              }
              liveCoachFeedback={displayedLiveCoachFeedback}
              liveCoachEvaluating={liveCoachEvaluating}
              blunderPrompt={blunderPromptActions}
              punishmentPanel={punishmentPanelInfo}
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
              onChangeBotOpponentType={handleChangeBotOpponentType}
              onChangeEvilMittensStyle={handleChangeEvilMittensStyle}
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
              onTakeback={handleTakebackWithCoach}
              onRequestHint={handleRequestHint}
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

        {/* Kırmızı Göz Lazeri Işını Portalı */}
        <RedLaserOverlay
          coords={
            blunderFlow.stage === 'laser' ? blunderFlow.laserCoords : null
          }
        />

        {/* Siyah-Beyaz Korku Atmosferi, GREAT / YOU ARE FAILURE & Site Bağlantı Hatası */}
        <HorrorPunishmentOverlay
          punishmentActive={punishment.active}
          banner={punishment.banner}
          solvedCount={punishment.solvedCount}
          totalPuzzles={punishment.puzzles.length || 5}
        />

        <PromotionDialog
          open={
            game.pendingPromotion !== null ||
            puzzlePendingPromo !== null ||
            punishmentPendingPromo !== null
          }
          color={
            punishmentPendingPromo?.color ??
            game.pendingPromotion?.color ??
            puzzlePendingPromo?.color ??
            'w'
          }
          onSelect={(piece) => {
            if (punishmentPendingPromo) {
              const { from, to } = punishmentPendingPromo;
              setPunishmentPendingPromo(null);
              applyPunishmentAttempt(from, to, piece);
            } else if (puzzlePendingPromo) {
              const { from, to } = puzzlePendingPromo;
              setPuzzlePendingPromo(null);
              applyPuzzleAttempt(from, to, piece);
            } else {
              game.handleSelectPromotion(piece);
            }
          }}
          onCancel={() => {
            setPunishmentPendingPromo(null);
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
