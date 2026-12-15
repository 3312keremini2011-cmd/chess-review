import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type {
  GameMetadata,
  GameResult,
  PieceColor,
  RecordedMove,
  TimeControlId,
} from '../types/chess';
import type {
  GameReviewResult,
  ReviewedMove,
  ReviewProgress,
  SingleReviewDepth,
} from '../types/review';
import {
  BOT_ELO_LEVELS,
  type BotElo,
  type BotSideChoice,
} from '../engine/botPlayer';
import { SINGLE_REVIEW_DEPTHS } from '../engine/gameReview';
import type { OpeningInfo } from '../engine/openingBook';
import { TIME_CONTROLS } from '../core/eloRating';
import {
  isValidRoomCode,
  normalizeRoomCode,
  type OnlineChatMessage,
  type TransportConnectionStatus,
} from '../extensions/transport';
import type { CoachFeedback } from '../extensions/coach';
import type { EvilMittensMood } from '../engine/evilMittensTaunts';
import type { EvilMittensPlayStyle } from '../engine/evilMittensBrain';
import { MoveList } from './MoveList';
import {
  EvalAdvantageGraph,
  ReviewBadgeBreakdown,
  ReviewSummary,
} from './ReviewSummary';
import { CoachCard, type BlunderPromptActions } from './CoachCard';
import { EvilMittensCard } from './EvilMittensCard';
import { GothamCoachAvatar } from './GothamCoachAvatar';
import {
  BookIcon,
  ChatIcon,
  CheckIcon,
  CopyIcon,
  FirstMoveIcon,
  FlagIcon,
  HintIcon,
  LastMoveIcon,
  NewGameIcon,
  NextMoveIcon,
  PgnIcon,
  PrevMoveIcon,
  ReviewIcon,
  UndoIcon,
} from './Icons';

export type BotOpponentType = 'bot' | 'coach' | 'evil_mittens';

export interface OnlineRoomInfo {
  roomCode: string;
  playerColor: PieceColor;
  status: TransportConnectionStatus;
  errorMessage?: string | null;
  rated: boolean;
  opponentName?: string;
  opponentElo?: number;
}

export interface BotPanelInfo {
  opponentType: BotOpponentType;
  elo: BotElo;
  sideChoice: BotSideChoice;
  playerColor: PieceColor;
  thinking: boolean;
  evilMittensStyle?: EvilMittensPlayStyle;
}

export interface EvilMittensPanelInfo {
  mood: EvilMittensMood;
  tauntText: string;
  playStyle: EvilMittensPlayStyle;
  telemetryBadge: string;
  searchDepth?: number | null;
  initializing?: boolean;
}

export interface PunishmentPanelInfo {
  active: boolean;
  currentIndex: number;
  totalPuzzles: number;
  puzzleTitle: string;
  puzzleTheme: string;
  turnColor: PieceColor;
  onGiveUp: () => void;
}

interface SidePanelProps {
  gameMode: 'local' | 'bot' | 'online';
  supabaseConfigured: boolean;
  envWarning: string | null;
  onlineRoom: OnlineRoomInfo | null;
  botInfo: BotPanelInfo | null;
  evilMittensInfo?: EvilMittensPanelInfo | null;
  timeControlId: TimeControlId;
  onlineRated: boolean;
  gameMetadata: GameMetadata | null;
  detectedOpening: OpeningInfo | null;
  whiteName?: string;
  blackName?: string;
  turn: PieceColor;
  resignSide: PieceColor;
  gameResult: GameResult;
  moves: RecordedMove[];
  activePly: number;
  isReviewMode: boolean;
  reviewDepth: SingleReviewDepth;
  reviewProgress: ReviewProgress;
  reviewResult: GameReviewResult | null;
  activeReviewedMove: ReviewedMove | null;
  coachFeedback?: CoachFeedback | null;
  // Canlı Koç Levy maç props'ları
  liveReviewedMoves?: ReviewedMove[] | null;
  liveActiveReviewedMove?: ReviewedMove | null;
  liveCoachFeedback?: CoachFeedback | null;
  liveCoachEvaluating?: boolean;
  blunderPrompt?: BlunderPromptActions | null;
  punishmentPanel?: PunishmentPanelInfo | null;
  hintLoading: boolean;
  // Online multiplayer actions
  incomingDrawOffer: boolean;
  outgoingDrawOffer: boolean;
  incomingRematchOffer: boolean;
  outgoingRematchOffer: boolean;
  chatMessages: OnlineChatMessage[];
  onChangeTimeControl: (tc: TimeControlId) => void;
  onToggleOnlineRated: () => void;
  onSelectLocalMode: () => void;
  onSelectBotMode: () => void;
  onChangeBotOpponentType: (type: BotOpponentType) => void;
  onChangeEvilMittensStyle?: (style: EvilMittensPlayStyle) => void;
  onChangeBotElo: (elo: BotElo) => void;
  onChangeBotSide: (side: BotSideChoice) => void;
  onCreateRoom: () => void;
  onJoinRoom: (roomCode: string) => void;
  onRetryConnection: () => void;
  onLeaveRoom: () => void;
  onSelectPly: (ply: number) => void;
  onSelectReviewDepth: (depth: SingleReviewDepth) => void;
  onStartReview: () => void;
  onCancelReview: () => void;
  onTakeback: () => void;
  onRequestHint: () => void;
  onOfferDraw: () => void;
  onRespondDraw: (accepted: boolean) => void;
  onOfferRematch: () => void;
  onAcceptRematch: () => void;
  onSendChat: (text: string) => void;
  onResign: () => void;
  onNewGame: () => void;
  onOpenPgn: () => void;
}

function legacyCopy(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

const CONNECTION_LABELS: Record<TransportConnectionStatus, string> = {
  local: 'Yerel',
  connecting: 'Bağlanıyor...',
  waiting: 'Rakip bekleniyor',
  connected: 'Rakip bağlı',
  error: 'Bağlantı hatası',
  disconnected: 'Bağlantı kesildi',
};

const BOT_SIDE_OPTIONS: ReadonlyArray<{ id: BotSideChoice; label: string }> = [
  { id: 'w', label: 'Beyaz' },
  { id: 'b', label: 'Siyah' },
  { id: 'random', label: 'Rastgele' },
];

const QUICK_CHAT_PHRASES = [
  'İyi oyunlar!',
  'Güzel hamle!',
  'Tebrikler!',
  'Rövanş?',
];

export function SidePanel({
  gameMode,
  supabaseConfigured,
  envWarning,
  onlineRoom,
  botInfo,
  evilMittensInfo,
  timeControlId,
  onlineRated,
  gameMetadata,
  detectedOpening,
  whiteName = 'Beyaz',
  blackName = 'Siyah',
  turn,
  resignSide,
  gameResult,
  moves,
  activePly,
  isReviewMode,
  reviewDepth,
  reviewProgress,
  reviewResult,
  activeReviewedMove,
  coachFeedback,
  liveReviewedMoves,
  liveActiveReviewedMove,
  liveCoachFeedback,
  liveCoachEvaluating = false,
  blunderPrompt,
  punishmentPanel,
  hintLoading,
  incomingDrawOffer,
  outgoingDrawOffer,
  incomingRematchOffer,
  outgoingRematchOffer,
  chatMessages,
  onChangeTimeControl,
  onToggleOnlineRated,
  onSelectLocalMode,
  onSelectBotMode,
  onChangeBotOpponentType,
  onChangeEvilMittensStyle,
  onChangeBotElo,
  onChangeBotSide,
  onCreateRoom,
  onJoinRoom,
  onRetryConnection,
  onLeaveRoom,
  onSelectPly,
  onSelectReviewDepth,
  onStartReview,
  onCancelReview,
  onTakeback,
  onRequestHint,
  onOfferDraw,
  onRespondDraw,
  onOfferRematch,
  onAcceptRematch,
  onSendChat,
  onResign,
  onNewGame,
  onOpenPgn,
}: SidePanelProps) {
  const roomInputId = useId();
  const roomHintId = useId();
  const roomErrorId = useId();
  const roomCodeDisplayId = useId();
  const chatInputId = useId();

  const [joinFormOpen, setJoinFormOpen] = useState(false);
  const [roomInput, setRoomInput] = useState('');
  const [roomInputTouched, setRoomInputTouched] = useState(false);
  const [roomSubmitError, setRoomSubmitError] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [reviewTab, setReviewTab] = useState<'overview' | 'moves' | 'badges'>(
    'moves'
  );

  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle'
  );
  const [copyMessage, setCopyMessage] = useState('');
  const copyTimerRef = useRef<number | null>(null);
  const lastCopyAnnouncementRef = useRef('');

  useEffect(() => {
    if (!isReviewMode) {
      setReviewTab('moves');
    } else {
      // İnceleme açıldığında ilk hamle seçiliyse doğrudan 2. görsel (İncele) görünümü
      setReviewTab(activePly > 0 ? 'moves' : 'overview');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReviewMode]);

  useEffect(() => {
    if (gameMode === 'online' || gameMode === 'bot') {
      setJoinFormOpen(false);
      setRoomInput('');
      setRoomInputTouched(false);
      setRoomSubmitError(null);
    }
    if (gameMode !== 'online') {
      setChatOpen(false);
    }
  }, [gameMode, onlineRoom?.roomCode]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Ceza Modu (Hayır denildiğinde 5 adet 1-2 hamlede mat bulmacası)
  if (punishmentPanel?.active) {
    const colorLabel = punishmentPanel.turnColor === 'w' ? 'Beyaz' : 'Siyah';
    return (
      <aside
        className="side-panel side-panel--punishment"
        aria-label="Koç Levy Ceza Bulmacaları"
      >
        <header className="panel-header punishment-header">
          <div className="panel-title-row">
            <h2 className="panel-title">CEZA SINAVI</h2>
            <span className="mode-pill punishment-pill">
              {punishmentPanel.currentIndex + 1} / {punishmentPanel.totalPuzzles}
            </span>
          </div>
          <div className="status-line">
            {colorLabel} oynar · 1-2 hamlede matı bul
          </div>
        </header>

        <div className="punishment-panel-body">
          <div className="punishment-avatar-stage">
            <div className="punishment-avatar-ring">
              <GothamCoachAvatar mood="rage_lightning" size={118} />
            </div>
            <div className="punishment-speech">
              <strong>BLUNDER&apos;IN BEDELİNİ ÖDE!</strong>
              <p>
                Önünde 5 mat bulmacası var. Hepsini hatasız çözersen önceki
                pozisyonuna dönersin. Tek bir yanlış hamle... affedilmez.
              </p>
            </div>
          </div>

          <div className="punishment-progress-dots" aria-label="Bulmaca ilerlemesi">
            {Array.from({ length: punishmentPanel.totalPuzzles }).map((_, i) => (
              <span
                key={i}
                className={`punishment-dot${
                  i < punishmentPanel.currentIndex
                    ? ' solved'
                    : i === punishmentPanel.currentIndex
                      ? ' current'
                      : ''
                }`}
              >
                {i + 1}
              </span>
            ))}
          </div>

          <div className="punishment-meta-card">
            <span className="punishment-meta-label">AKTİF BULMACA</span>
            <strong className="punishment-meta-title">
              {punishmentPanel.puzzleTitle}
            </strong>
            <span className="punishment-meta-theme">
              {punishmentPanel.puzzleTheme} · {colorLabel} taşlarla mat et
            </span>
          </div>
        </div>

        <div className="controls-bar">
          <button
            type="button"
            className="btn btn-danger"
            onClick={punishmentPanel.onGiveUp}
          >
            Çözemedim (Pes Et)
          </button>
        </div>
      </aside>
    );
  }

  const isFinished = gameResult.status === 'finished';
  const isAnalyzing =
    reviewProgress.status === 'loading_engine' ||
    reviewProgress.status === 'analyzing';
  const isPlayingCoach =
    !isReviewMode && gameMode === 'bot' && botInfo?.opponentType === 'coach';
  const isPlayingEvilMittens =
    !isReviewMode &&
    gameMode === 'bot' &&
    botInfo?.opponentType === 'evil_mittens';

  const statusText = (() => {
    if (blunderPrompt) return 'Blunder tespit edildi — kararını ver!';
    if (isFinished) return gameResult.message;
    if (gameMode === 'bot' && botInfo) {
      if (botInfo.opponentType === 'evil_mittens') {
        if (botInfo.thinking || turn !== botInfo.playerColor) {
          return 'Evil Mittens düşünüyor (1 ELO)...';
        }
        const colorLabel = botInfo.playerColor === 'w' ? 'Beyaz' : 'Siyah';
        return `Sıra sende (${colorLabel})`;
      }
      const oppName =
        botInfo.opponentType === 'coach' ? 'Koç Levy' : 'Bot';
      if (botInfo.thinking || turn !== botInfo.playerColor) {
        return `${oppName} düşünüyor (${botInfo.elo} ELO)...`;
      }
      const colorLabel = botInfo.playerColor === 'w' ? 'Beyaz' : 'Siyah';
      return `Sıra sende (${colorLabel})`;
    }
    if (gameMode === 'online' && onlineRoom) {
      const myTurn = turn === onlineRoom.playerColor;
      const colorLabel = turn === 'w' ? 'Beyaz' : 'Siyah';
      return myTurn
        ? `Sıra sende (${colorLabel})`
        : `Rakibin sırası (${colorLabel})`;
    }
    return turn === 'w' ? 'Sıra Beyazda' : 'Sıra Siyahta';
  })();

  const progressPercent =
    reviewProgress.total > 0
      ? Math.round((reviewProgress.current / reviewProgress.total) * 100)
      : 0;

  const normalizedInput = normalizeRoomCode(roomInput);
  const isInputInvalid = roomInputTouched && !isValidRoomCode(normalizedInput);
  const visibleError =
    roomSubmitError ??
    (isInputInvalid
      ? 'Oda kodu 5 harf veya rakamdan oluşmalıdır (ör. K7P3M).'
      : null);

  const handleOpenJoinForm = () => {
    if (!supabaseConfigured) {
      onJoinRoom('');
      return;
    }
    setJoinFormOpen((prev) => !prev);
    setRoomInputTouched(false);
    setRoomSubmitError(null);
  };

  const handleJoinSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setRoomInputTouched(true);
    const normalized = normalizeRoomCode(roomInput);
    if (!isValidRoomCode(normalized)) {
      setRoomSubmitError(
        'Oda kodu 5 harf veya rakamdan oluşmalıdır (ör. K7P3M).'
      );
      return;
    }
    setRoomSubmitError(null);
    onJoinRoom(normalized);
  };

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!chatDraft.trim()) return;
    onSendChat(chatDraft);
    setChatDraft('');
  };

  const reportCopy = (ok: boolean) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }

    let message = ok ? 'Kopyalandı' : 'Kopyalanamadı';
    if (message === lastCopyAnnouncementRef.current) {
      message += '\u00A0';
    }
    lastCopyAnnouncementRef.current = message;

    setCopyState(ok ? 'copied' : 'failed');
    setCopyMessage('');
    requestAnimationFrame(() => {
      setCopyMessage(message);
    });

    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      setCopyMessage('');
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleCopyRoomCode = async () => {
    const code = onlineRoom?.roomCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      reportCopy(true);
    } catch {
      reportCopy(legacyCopy(code));
    }
  };

  const modePillLabel = isReviewMode
    ? 'Game Review'
    : gameMetadata?.source === 'chesscom'
      ? 'Chess.com'
      : gameMetadata?.source === 'pgn'
        ? 'PGN Analiz'
        : gameMode === 'online'
          ? onlineRoom?.rated
            ? 'Online · ELO'
            : 'Online'
          : gameMode === 'bot' && botInfo
            ? botInfo.opponentType === 'evil_mittens'
              ? 'Evil Mittens · 1'
              : botInfo.opponentType === 'coach'
                ? `Koç Levy · ${botInfo.elo}`
                : `Bot · ${botInfo.elo}`
            : 'Yerel Oyun';

  const openingBanner = detectedOpening
    ? `${detectedOpening.eco} · ${detectedOpening.name}`
    : gameMetadata?.opening
      ? `${gameMetadata.eco ? `${gameMetadata.eco} · ` : ''}${gameMetadata.opening}`
      : null;

  const displayedReviewedMoves = isReviewMode
    ? (reviewResult?.moves ?? null)
    : isPlayingCoach
      ? (liveReviewedMoves ?? null)
      : null;

  return (
    <aside
      className={`side-panel${isReviewMode ? ' is-review-mode' : ''}${
        isPlayingCoach ? ' is-live-coach' : ''
      }${isPlayingEvilMittens ? ' is-evil-mittens' : ''}`}
      aria-label="Oyun ve analiz paneli"
    >
      <header className="panel-header">
        <div className="panel-title-row">
          <h2 className="panel-title">
            {isReviewMode
              ? 'Game Review'
              : isPlayingEvilMittens
                ? 'Evil Mittens'
                : isPlayingCoach
                  ? 'Koç Levy Maçı'
                  : 'Oyun Paneli'}
          </h2>
          <div className="panel-header-actions">
            <span
              className={`mode-pill${
                isReviewMode
                  ? ' review'
                  : gameMode === 'online'
                    ? ' online'
                    : isPlayingEvilMittens
                      ? ' bot evil-mittens'
                      : gameMode === 'bot'
                        ? ' bot'
                        : ''
              }`}
            >
              {modePillLabel}
            </span>
          </div>
        </div>
        {!isReviewMode && (
          <div className={`status-line${isFinished ? ' finished' : ''}`}>
            {statusText}
          </div>
        )}
      </header>

      {/* GAME REVIEW: 1. Görsel (Özet) ve 2. Görsel (İncele — Koça Geniş Alan!) */}
      {isReviewMode && reviewResult && (
        <ReviewSummary
          review={reviewResult}
          reviewDepth={reviewDepth}
          isReanalyzing={isAnalyzing}
          activeReviewedMove={activeReviewedMove}
          activePly={activePly}
          totalMoves={moves.length}
          coachFeedback={coachFeedback}
          openingName={openingBanner}
          whiteName={whiteName}
          blackName={blackName}
          activeTab={reviewTab}
          onSelectTab={setReviewTab}
          onSelectDepth={onSelectReviewDepth}
          onSelectPly={onSelectPly}
        />
      )}

      {/* CANLI KOÇ LEVY MAÇI: Koç konuşur, anlık analiz eder ve blunder sorusu sorar */}
      {isPlayingCoach && (
        <div className="live-coach-slot">
          <CoachCard
            activeReviewedMove={liveActiveReviewedMove ?? null}
            coachFeedback={liveCoachFeedback ?? null}
            openingName={openingBanner}
            variant="live"
            blunderPrompt={blunderPrompt}
            statusPillText={
              liveCoachEvaluating ? 'Analiz...' : undefined
            }
          />
        </div>
      )}

      {/* EVIL MITTENS (1 ELO): Canlı Boss kartı */}
      {isPlayingEvilMittens && evilMittensInfo && (
        <div className="live-evil-mittens-slot">
          <EvilMittensCard
            mood={evilMittensInfo.mood}
            tauntText={evilMittensInfo.tauntText}
            playStyle={evilMittensInfo.playStyle}
            thinking={Boolean(botInfo?.thinking)}
            initializing={evilMittensInfo.initializing}
            telemetryBadge={evilMittensInfo.telemetryBadge}
            searchDepth={evilMittensInfo.searchDepth}
          />
        </div>
      )}

      {!isReviewMode && (
        <div className="mode-section">
          <div className="mode-switcher" role="group" aria-label="Oyun modu">
            <button
              type="button"
              className={`mode-btn${
                gameMode === 'local' && !joinFormOpen ? ' active' : ''
              }`}
              aria-pressed={gameMode === 'local' && !joinFormOpen}
              onClick={() => {
                setJoinFormOpen(false);
                onSelectLocalMode();
              }}
            >
              Yerel
            </button>
            <button
              type="button"
              className={`mode-btn${
                gameMode === 'bot' && !joinFormOpen ? ' active' : ''
              }`}
              aria-pressed={gameMode === 'bot' && !joinFormOpen}
              onClick={() => {
                setJoinFormOpen(false);
                onSelectBotMode();
              }}
            >
              Bot / Koç
            </button>
            <button
              type="button"
              className={`mode-btn${
                gameMode === 'online' && onlineRoom?.playerColor === 'w'
                  ? ' active'
                  : ''
              }`}
              aria-pressed={
                gameMode === 'online' && onlineRoom?.playerColor === 'w'
              }
              onClick={onCreateRoom}
            >
              Oda Kur
            </button>
            <button
              type="button"
              className={`mode-btn${
                joinFormOpen ||
                (gameMode === 'online' && onlineRoom?.playerColor === 'b')
                  ? ' active'
                  : ''
              }`}
              aria-pressed={
                joinFormOpen ||
                (gameMode === 'online' && onlineRoom?.playerColor === 'b')
              }
              onClick={handleOpenJoinForm}
            >
              Katıl
            </button>
          </div>

          {gameMode === 'bot' && botInfo && !joinFormOpen && (
            <div className="bot-strip" aria-label="Bot ve Koç ayarları">
              <div className="bot-row">
                <span className="bot-label">Rakip</span>
                <div
                  className="bot-opponent-grid"
                  role="group"
                  aria-label="Bot, Koç Levy veya Evil Mittens seçimi"
                >
                  <button
                    type="button"
                    className={`bot-chip${
                      botInfo.opponentType === 'bot' ? ' active' : ''
                    }`}
                    aria-pressed={botInfo.opponentType === 'bot'}
                    onClick={() => onChangeBotOpponentType('bot')}
                  >
                    Standart Bot
                  </button>
                  <button
                    type="button"
                    className={`bot-chip bot-chip--coach${
                      botInfo.opponentType === 'coach' ? ' active' : ''
                    }`}
                    aria-pressed={botInfo.opponentType === 'coach'}
                    onClick={() => onChangeBotOpponentType('coach')}
                  >
                    Koç Levy
                  </button>
                  <button
                    type="button"
                    className={`bot-chip bot-chip--evil-mittens${
                      botInfo.opponentType === 'evil_mittens' ? ' active' : ''
                    }`}
                    aria-pressed={botInfo.opponentType === 'evil_mittens'}
                    onClick={() => onChangeBotOpponentType('evil_mittens')}
                  >
                    Evil Mittens
                  </button>
                </div>
              </div>
              {botInfo.opponentType !== 'evil_mittens' && (
                <div className="bot-row">
                  <span className="bot-label">ELO</span>
                  <div
                    className="bot-elo-grid"
                    role="group"
                    aria-label="Bot ELO seviyesi"
                  >
                    {BOT_ELO_LEVELS.map((elo) => (
                      <button
                        key={elo}
                        type="button"
                        className={`bot-chip${botInfo.elo === elo ? ' active' : ''}`}
                        aria-pressed={botInfo.elo === elo}
                        onClick={() => onChangeBotElo(elo)}
                      >
                        {elo}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {botInfo.opponentType === 'evil_mittens' &&
                moves.length === 0 &&
                onChangeEvilMittensStyle && (
                  <div className="bot-row">
                    <span className="bot-label">Tarz</span>
                    <div
                      className="evil-style-grid"
                      role="group"
                      aria-label="Evil Mittens oyun tarzı (yalnızca maç başında seçilebilir)"
                    >
                      <button
                        type="button"
                        className={`bot-chip bot-chip--evil-style${
                          (botInfo.evilMittensStyle ?? 'cat_and_mouse') ===
                          'cat_and_mouse'
                            ? ' active'
                            : ''
                        }`}
                        aria-pressed={
                          (botInfo.evilMittensStyle ?? 'cat_and_mouse') ===
                          'cat_and_mouse'
                        }
                        onClick={() =>
                          onChangeEvilMittensStyle('cat_and_mouse')
                        }
                      >
                        Kedi-Fare
                      </button>
                      <button
                        type="button"
                        className={`bot-chip bot-chip--evil-style${
                          botInfo.evilMittensStyle === 'ruthless'
                            ? ' active'
                            : ''
                        }`}
                        aria-pressed={botInfo.evilMittensStyle === 'ruthless'}
                        onClick={() => onChangeEvilMittensStyle('ruthless')}
                      >
                        Acımasız Hızlı Mat
                      </button>
                    </div>
                  </div>
                )}
              <div className="bot-row">
                <span className="bot-label">Taraf</span>
                <div
                  className="bot-side-grid"
                  role="group"
                  aria-label="Oyuncu tarafı"
                >
                  {BOT_SIDE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`bot-chip${
                        botInfo.sideChoice === opt.id ? ' active' : ''
                      }`}
                      aria-pressed={botInfo.sideChoice === opt.id}
                      onClick={() => onChangeBotSide(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Süre Kontrolü & Puanlı ELO ayarı (Koç Levy canlı modunda kompakt tutalım; Evil Mittens'ta açık kalır) */}
          {gameMode !== 'online' && !joinFormOpen && !isPlayingCoach && (
            <div className="time-control-strip">
              <div className="tc-row">
                <span className="bot-label">Süre</span>
                <div className="tc-grid" role="group" aria-label="Süre kontrolü">
                  {TIME_CONTROLS.map((tc) => (
                    <button
                      key={tc.id}
                      type="button"
                      className={`bot-chip${timeControlId === tc.id ? ' active' : ''}`}
                      aria-pressed={timeControlId === tc.id}
                      onClick={() => onChangeTimeControl(tc.id)}
                    >
                      {tc.id === 'unlimited' ? 'Süresiz' : tc.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="rated-toggle-row">
                <input
                  type="checkbox"
                  checked={onlineRated}
                  onChange={onToggleOnlineRated}
                />
                <span>Online odaları Puanlı (ELO) kur</span>
              </label>
            </div>
          )}

          {envWarning && gameMode !== 'bot' && (
            <div className="env-warning" role="status" aria-live="polite">
              {envWarning}
            </div>
          )}

          {joinFormOpen && supabaseConfigured && (
            <form className="join-form" onSubmit={handleJoinSubmit} noValidate>
              <div className="join-field-header">
                <label htmlFor={roomInputId} className="join-label">
                  Oda Kodu
                </label>
                <span id={roomHintId} className="field-hint">
                  5 haneli kod
                </span>
              </div>
              <div className="join-input-row">
                <input
                  id={roomInputId}
                  type="text"
                  className={`room-input${visibleError ? ' user-invalid-fallback' : ''}`}
                  value={roomInput}
                  onChange={(e) => {
                    const cleaned = normalizeRoomCode(e.target.value).slice(
                      0,
                      5
                    );
                    setRoomInput(cleaned);
                    if (roomSubmitError) setRoomSubmitError(null);
                  }}
                  onBlur={() => {
                    if (roomInput.length > 0) setRoomInputTouched(true);
                  }}
                  required
                  minLength={5}
                  maxLength={5}
                  pattern="[A-Za-z0-9]{5}"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="K7P3M"
                  aria-invalid={visibleError ? 'true' : 'false'}
                  aria-describedby={
                    visibleError ? `${roomHintId} ${roomErrorId}` : roomHintId
                  }
                />
                <button
                  type="submit"
                  className="btn btn-primary join-submit-btn"
                >
                  Katıl
                </button>
              </div>
              {visibleError && (
                <div id={roomErrorId} className="field-error" role="alert">
                  {visibleError}
                </div>
              )}
            </form>
          )}

          {gameMode === 'online' && onlineRoom && (
            <div className="room-strip" aria-label="Aktif oda bilgisi">
              <div className="room-strip-row">
                <div className="room-code-group">
                  <span className="room-label">Oda:</span>
                  <code id={roomCodeDisplayId} className="room-code-value">
                    {onlineRoom.roomCode}
                  </code>
                  <span className="copy-wrap">
                    <button
                      type="button"
                      className="icon-btn copy-btn"
                      aria-label="Oda kodunu kopyala"
                      data-copied={copyState === 'copied' ? '' : undefined}
                      data-failed={copyState === 'failed' ? '' : undefined}
                      onClick={handleCopyRoomCode}
                    >
                      {copyState === 'copied' ? (
                        <CheckIcon size={14} />
                      ) : (
                        <CopyIcon size={14} />
                      )}
                    </button>
                    <span
                      className={`copy-tip${copyMessage ? ' visible' : ''}${
                        copyState === 'failed' ? ' failed' : ''
                      }`}
                      role="status"
                    >
                      {copyMessage}
                    </span>
                  </span>
                </div>
                <button
                  type="button"
                  className={`chip-btn chip-with-icon${chatOpen ? ' active' : ''}`}
                  onClick={() => setChatOpen((v) => !v)}
                >
                  <ChatIcon size={12} />
                  <span>
                    Sohbet
                    {chatMessages.length > 0 ? ` (${chatMessages.length})` : ''}
                  </span>
                </button>
              </div>
              <div className="room-status-row">
                <span
                  className={`conn-dot ${onlineRoom.status}`}
                  aria-hidden="true"
                />
                <span className="room-conn-text">
                  {onlineRoom.status === 'connecting' && onlineRoom.errorMessage
                    ? onlineRoom.errorMessage
                    : CONNECTION_LABELS[onlineRoom.status]}
                  {onlineRoom.rated ? ' · Puanlı ELO' : ' · Dostluk'}
                </span>
              </div>
              {onlineRoom.status === 'error' && onlineRoom.errorMessage && (
                <div className="field-error" role="alert">
                  {onlineRoom.errorMessage}
                </div>
              )}
              {(onlineRoom.status === 'error' ||
                onlineRoom.status === 'disconnected') && (
                <button
                  type="button"
                  className="btn room-retry-btn"
                  onClick={onRetryConnection}
                >
                  Tekrar Dene
                </button>
              )}
            </div>
          )}

          {/* Gelen beraberlik veya rövanş teklifi */}
          {incomingDrawOffer && !isFinished && (
            <div className="offer-banner" role="status">
              <span>Rakip beraberlik teklif etti</span>
              <div className="offer-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => onRespondDraw(true)}
                >
                  Kabul
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onRespondDraw(false)}
                >
                  Reddet
                </button>
              </div>
            </div>
          )}

          {incomingRematchOffer && isFinished && (
            <div className="offer-banner" role="status">
              <span>Rakip rövanş teklif etti</span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={onAcceptRematch}
              >
                Rövanşı Kabul Et
              </button>
            </div>
          )}

          {/* Online oda sohbeti */}
          {gameMode === 'online' && chatOpen && (
            <div className="room-chat-box">
              <div className="room-chat-messages">
                {chatMessages.length === 0 ? (
                  <div className="chat-empty">Henüz mesaj yok.</div>
                ) : (
                  chatMessages.map((m) => (
                    <div key={m.id} className="chat-line">
                      <strong>{m.senderName}:</strong> <span>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="chat-quick-row">
                {QUICK_CHAT_PHRASES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    className="chip-btn"
                    onClick={() => onSendChat(phrase)}
                  >
                    {phrase}
                  </button>
                ))}
              </div>
              <form className="chat-form" onSubmit={handleChatSubmit}>
                <label htmlFor={chatInputId} className="sr-only">
                  Mesaj yaz
                </label>
                <input
                  id={chatInputId}
                  type="text"
                  className="text-input chat-input"
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  placeholder="Mesaj yaz..."
                  maxLength={240}
                />
                <button type="submit" className="btn btn-sm btn-primary">
                  Gönder
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Sabit yükseklikli açılış şeridi (İnceleme modunda yer kazanmak için yalnızca oyun modunda gösterilir) */}
      {!isReviewMode && (
        <div
          className={`opening-banner${openingBanner ? ' has-opening' : ''}`}
          title={openingBanner ?? 'Standart Başlangıç'}
        >
          <span className="opening-icon">
            <BookIcon size={13} />
          </span>
          <span className="opening-text">
            {openingBanner ?? 'Başlangıç Konumu'}
          </span>
        </div>
      )}

      {isAnalyzing && (
        <div className="review-banner" role="status" aria-live="polite">
          <div className="progress-meta">
            <span>
              {reviewProgress.status === 'loading_engine'
                ? 'Stockfish WASM yükleniyor...'
                : `Analiz ediliyor · D${reviewProgress.depth ?? reviewDepth} (${reviewProgress.current}/${reviewProgress.total})`}
            </span>
            <span className="mono">%{progressPercent}</span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <button type="button" className="btn btn-sm" onClick={onCancelReview}>
            Analizi İptal Et
          </button>
        </div>
      )}

      {reviewProgress.status === 'error' && reviewProgress.error && (
        <div className="review-banner" role="alert">
          <div className="status-line">
            Analiz hatası: {reviewProgress.error}
          </div>
        </div>
      )}

      {/* Orta Alan: Özet Rozet Tablosu veya Hamle Listesi (İncelemede daha kompakt!) */}
      {isReviewMode &&
      reviewResult &&
      (reviewTab === 'badges' || reviewTab === 'overview') ? (
        <ReviewBadgeBreakdown
          review={reviewResult}
          whiteName={whiteName}
          blackName={blackName}
        />
      ) : (
        <div
          className={`move-list-slot${
            isReviewMode ? ' move-list-slot--review' : ''
          }`}
        >
          <MoveList
            moves={moves}
            reviewedMoves={displayedReviewedMoves}
            activePly={activePly}
            onSelectPly={onSelectPly}
          />
        </div>
      )}

      {/* 2. Görsel: Hamle Listesinin Hemen Altında Kompakt Avantaj Grafiği */}
      {isReviewMode && reviewResult && reviewTab === 'moves' && (
        <div className="review-bottom-graph">
          <EvalAdvantageGraph
            review={reviewResult}
            activePly={activePly}
            onSelectPly={onSelectPly}
            compact
          />
        </div>
      )}

      {/* 1. Görsel: Özet Görünümünde Büyük "İncelemeyi Başlat" CTA */}
      {isReviewMode && reviewResult && reviewTab === 'overview' && (
        <div className="review-overview-cta-bar">
          <button
            type="button"
            className="btn btn-primary review-start-cta"
            onClick={() => {
              setReviewTab('moves');
              if (activePly === 0 && moves.length > 0) {
                onSelectPly(1);
              }
            }}
          >
            İncelemeyi Başlat
          </button>
        </div>
      )}

      {/* Masaüstü Hamle Gezinme Çubuğu (Chess.com 2. görsel alt gezinme düğmeleri) */}
      {(!isReviewMode || reviewTab !== 'overview') && (
        <div
          className="nav-bar desktop-nav-bar"
          aria-label="Hamle gezinme kontrolleri"
        >
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(0)}
            disabled={moves.length === 0 || activePly <= 0}
            title="Başlangıç (Home)"
            aria-label="İlk konuma git"
          >
            <FirstMoveIcon size={16} />
          </button>
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(Math.max(0, activePly - 1))}
            disabled={moves.length === 0 || activePly <= 0}
            title="Önceki hamle (←)"
            aria-label="Önceki hamle"
          >
            <PrevMoveIcon size={17} />
          </button>
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(Math.min(moves.length, activePly + 1))}
            disabled={moves.length === 0 || activePly >= moves.length}
            title="Sonraki hamle (→)"
            aria-label="Sonraki hamle"
          >
            <NextMoveIcon size={17} />
          </button>
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(moves.length)}
            disabled={moves.length === 0 || activePly >= moves.length}
            title="Son hamle (End)"
            aria-label="Son hamleye git"
          >
            <LastMoveIcon size={16} />
          </button>
        </div>
      )}

      <div className="controls-bar">
        {moves.length > 0 && !reviewResult && !isAnalyzing && (
          <div className="review-launch-row">
            <button
              type="button"
              className={`btn btn-with-icon review-launch-btn${isFinished ? ' btn-primary' : ''}`}
              onClick={onStartReview}
            >
              <ReviewIcon size={15} />
              <span>Game Review</span>
            </button>
            <div
              className="depth-selector"
              role="group"
              aria-label="Tek maç analiz derinliği"
            >
              {SINGLE_REVIEW_DEPTHS.map((opt) => (
                <button
                  key={opt.depth}
                  type="button"
                  className={`depth-opt-btn${reviewDepth === opt.depth ? ' active' : ''}`}
                  aria-pressed={reviewDepth === opt.depth}
                  onClick={() => onSelectReviewDepth(opt.depth)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Yardımcı oyun aksiyonları: Review modunda kompakt Yeni Oyun + PGN; oyun modunda Geri Al + İpucu + PGN */}
        {isReviewMode ? (
          <div className="controls-row">
            <button
              type="button"
              className="btn btn-sm btn-with-icon"
              onClick={onNewGame}
            >
              <NewGameIcon size={13} />
              <span>Yeni Oyun</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-with-icon"
              onClick={onOpenPgn}
              title="PGN indir veya yükle"
            >
              <PgnIcon size={13} />
              <span>PGN</span>
            </button>
          </div>
        ) : (
          <>
            {gameMode !== 'online' ? (
              <div className="controls-row-3">
                <button
                  type="button"
                  className="btn btn-sm btn-with-icon"
                  onClick={onTakeback}
                  disabled={
                    moves.length === 0 ||
                    isReviewMode ||
                    Boolean(blunderPrompt)
                  }
                  title="Son hamleyi geri al"
                >
                  <UndoIcon size={13} />
                  <span>Geri Al</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-with-icon"
                  onClick={onRequestHint}
                  disabled={
                    isFinished ||
                    isReviewMode ||
                    hintLoading ||
                    Boolean(blunderPrompt)
                  }
                  title="Stockfish ipucu oku"
                >
                  <HintIcon size={13} />
                  <span>{hintLoading ? 'Düşünüyor' : 'İpucu'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-with-icon"
                  onClick={onOpenPgn}
                  title="PGN indir veya yükle"
                >
                  <PgnIcon size={13} />
                  <span>PGN</span>
                </button>
              </div>
            ) : (
              <div className="controls-row">
                {!isFinished ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={onOfferDraw}
                    disabled={outgoingDrawOffer}
                  >
                    {outgoingDrawOffer
                      ? 'Teklif Gönderildi'
                      : 'Beraberlik Teklif Et'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={onOfferRematch}
                    disabled={outgoingRematchOffer}
                  >
                    {outgoingRematchOffer
                      ? 'Rövanş Bekleniyor'
                      : 'Rövanş Teklif Et'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-with-icon"
                  onClick={onOpenPgn}
                >
                  <PgnIcon size={13} />
                  <span>PGN</span>
                </button>
              </div>
            )}

            <div className="controls-row">
              {gameMode === 'online' ? (
                <button type="button" className="btn" onClick={onLeaveRoom}>
                  Odadan Çık
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-with-icon"
                  onClick={onNewGame}
                >
                  <NewGameIcon size={14} />
                  <span>Yeni Oyun</span>
                </button>
              )}
              <button
                type="button"
                className="btn btn-danger btn-with-icon"
                onClick={onResign}
                disabled={isFinished}
              >
                <FlagIcon size={13} />
                <span>
                  {gameMode === 'online' || gameMode === 'bot'
                    ? 'Pes Et'
                    : `Pes Et (${resignSide === 'w' ? 'B' : 'S'})`}
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
