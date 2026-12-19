import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type {
  BotOpponentType,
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
import type { DemonBotMood } from '../engine/demonBotTaunts';
import type { DemonBotPlayStyle } from '../engine/demonBotBrain';
import { MoveList } from './MoveList';
import {
  EvalAdvantageGraph,
  ReviewBadgeBreakdown,
  ReviewSummary,
} from './ReviewSummary';
import { EvilCoachAvatar } from './EvilCoachAvatar';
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

export type { BotOpponentType };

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
  demonBotStyle?: DemonBotPlayStyle;
}

export interface DemonBotPanelInfo {
  mood: DemonBotMood;
  tauntText: string;
  playStyle: DemonBotPlayStyle;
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
  reviewTab: 'overview' | 'moves' | 'badges';
  onSelectReviewTab: (tab: 'overview' | 'moves' | 'badges') => void;
  reviewDepth: SingleReviewDepth;
  reviewProgress: ReviewProgress;
  reviewResult: GameReviewResult | null;
  // Live Evil Coach props
  liveReviewedMoves?: ReviewedMove[] | null;
  hasBlunderPrompt?: boolean;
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
  onChangeDemonBotStyle?: (style: DemonBotPlayStyle) => void;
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
  onShareReceipt?: () => void;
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
  local: 'Local',
  connecting: 'Connecting...',
  waiting: 'Waiting for opponent',
  connected: 'Opponent connected',
  error: 'Connection error',
  disconnected: 'Disconnected',
};

const BOT_SIDE_OPTIONS: ReadonlyArray<{ id: BotSideChoice; label: string }> = [
  { id: 'w', label: 'White' },
  { id: 'b', label: 'Black' },
  { id: 'random', label: 'Random' },
];

const QUICK_CHAT_PHRASES = [
  'Good luck!',
  'Nice move!',
  'GG!',
  'Rematch?',
];

export function SidePanel({
  gameMode,
  supabaseConfigured,
  envWarning,
  onlineRoom,
  botInfo,
  timeControlId,
  onlineRated,
  gameMetadata,
  detectedOpening,
  whiteName = 'White',
  blackName = 'Black',
  turn,
  resignSide,
  gameResult,
  moves,
  activePly,
  isReviewMode,
  reviewTab,
  onSelectReviewTab,
  reviewDepth,
  reviewProgress,
  reviewResult,
  liveReviewedMoves,
  hasBlunderPrompt = false,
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
  onChangeDemonBotStyle,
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
  onShareReceipt,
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

  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle'
  );
  const [copyMessage, setCopyMessage] = useState('');
  const copyTimerRef = useRef<number | null>(null);
  const lastCopyAnnouncementRef = useRef('');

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

  // Punishment Gauntlet Mode (5 mate-in-1/2 puzzles after declining takeback)
  if (punishmentPanel?.active) {
    const colorLabel = punishmentPanel.turnColor === 'w' ? 'White' : 'Black';
    return (
      <aside
        className="side-panel side-panel--punishment"
        aria-label="Evil Coach Punishment Puzzles"
      >
        <header className="panel-header punishment-header">
          <div className="panel-title-row">
            <h2 className="panel-title">PUNISHMENT TRIAL</h2>
            <span className="mode-pill punishment-pill">
              {punishmentPanel.currentIndex + 1} / {punishmentPanel.totalPuzzles}
            </span>
          </div>
          <div className="status-line">
            {colorLabel} to move · Find mate in 1–2
          </div>
        </header>

        <div className="punishment-panel-body">
          <div className="punishment-avatar-stage">
            <div className="punishment-avatar-ring">
              <EvilCoachAvatar mood="rage_lightning" size={118} />
            </div>
            <div className="punishment-speech">
              <strong>PAY FOR THAT BLUNDER!</strong>
              <p>
                5 mate puzzles stand between you and your board. Solve them all
                flawlessly to return. One wrong move... no mercy.
              </p>
            </div>
          </div>

          <div className="punishment-progress-dots" aria-label="Puzzle progress">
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
            <span className="punishment-meta-label">ACTIVE PUZZLE</span>
            <strong className="punishment-meta-title">
              {punishmentPanel.puzzleTitle}
            </strong>
            <span className="punishment-meta-theme">
              {punishmentPanel.puzzleTheme} · Checkmate as {colorLabel}
            </span>
          </div>
        </div>

        <div className="controls-bar">
          <button
            type="button"
            className="btn btn-danger"
            onClick={punishmentPanel.onGiveUp}
          >
            Give Up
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
  const isPlayingDemon =
    !isReviewMode &&
    gameMode === 'bot' &&
    botInfo?.opponentType === 'demon';

  const statusText = (() => {
    if (hasBlunderPrompt) return 'Blunder detected — make your choice!';
    if (isFinished) return gameResult.message;
    if (gameMode === 'bot' && botInfo) {
      if (botInfo.opponentType === 'demon') {
        if (botInfo.thinking || turn !== botInfo.playerColor) {
          return '200 Elo Demon is calculating...';
        }
        const colorLabel = botInfo.playerColor === 'w' ? 'White' : 'Black';
        return `Your turn (${colorLabel})`;
      }
      const oppName =
        botInfo.opponentType === 'coach' ? 'Evil Coach' : 'Bot';
      if (botInfo.thinking || turn !== botInfo.playerColor) {
        return `${oppName} is thinking (${botInfo.elo} ELO)...`;
      }
      const colorLabel = botInfo.playerColor === 'w' ? 'White' : 'Black';
      return `Your turn (${colorLabel})`;
    }
    if (gameMode === 'online' && onlineRoom) {
      const myTurn = turn === onlineRoom.playerColor;
      const colorLabel = turn === 'w' ? 'White' : 'Black';
      return myTurn
        ? `Your turn (${colorLabel})`
        : `Opponent's turn (${colorLabel})`;
    }
    return turn === 'w' ? 'White to move' : 'Black to move';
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
      ? 'Room code must be 5 letters or digits (e.g. K7P3M).'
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
        'Room code must be 5 letters or digits (e.g. K7P3M).'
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

    let message = ok ? 'Copied' : 'Copy failed';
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
    ? 'Match Autopsy'
    : gameMetadata?.source === 'chesscom'
      ? 'Chess.com'
      : gameMetadata?.source === 'lichess'
        ? 'Lichess'
        : gameMetadata?.source === 'pgn'
          ? 'PGN Import'
          : gameMode === 'online'
            ? onlineRoom?.rated
              ? 'Online · Rated'
              : 'Online'
            : gameMode === 'bot' && botInfo
              ? botInfo.opponentType === 'demon'
                ? '200 Elo Demon'
                : botInfo.opponentType === 'coach'
                  ? `Evil Coach · ${botInfo.elo}`
                  : `Bot · ${botInfo.elo}`
              : 'Local Board';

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
      }${isPlayingDemon ? ' is-demon-bot' : ''}`}
      aria-label="Game and analysis panel"
    >
      <header className="panel-header">
        <div className="panel-title-row">
          <h2 className="panel-title">
            {isReviewMode
              ? 'Match Autopsy'
              : isPlayingDemon
                ? '200 Elo Demon'
                : isPlayingCoach
                  ? 'Evil Coach Match'
                  : 'Match Controls'}
          </h2>
          <div className="panel-header-actions">
            <span
              className={`mode-pill${
                isReviewMode
                  ? ' review'
                  : gameMode === 'online'
                    ? ' online'
                    : isPlayingDemon
                      ? ' bot demon-bot'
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

      {/* Match Autopsy summary (Evil Coach renders standalone ABOVE SidePanel) */}
      {isReviewMode && reviewResult && (
        <ReviewSummary
          review={reviewResult}
          reviewDepth={reviewDepth}
          isReanalyzing={isAnalyzing}
          activePly={activePly}
          totalMoves={moves.length}
          whiteName={whiteName}
          blackName={blackName}
          activeTab={reviewTab}
          onSelectTab={onSelectReviewTab}
          onSelectDepth={onSelectReviewDepth}
          onSelectPly={onSelectPly}
          onShareReceipt={onShareReceipt}
        />
      )}

      {!isReviewMode && (
        <div className="mode-section">
          <div
            className={`mode-switcher${supabaseConfigured ? '' : ' mode-switcher--2col'}`}
            role="group"
            aria-label="Game mode"
          >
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
              Local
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
              Bots
            </button>
            {supabaseConfigured && (
              <>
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
                  Host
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
                  Join
                </button>
              </>
            )}
          </div>

          {gameMode === 'bot' && botInfo && !joinFormOpen && (
            <div className="bot-strip" aria-label="Bot and Coach settings">
              <div className="bot-row">
                <span className="bot-label">Opponent</span>
                <div
                  className="bot-opponent-grid"
                  role="group"
                  aria-label="Choose Standard Bot, Evil Coach, or 200 Elo Demon"
                >
                  <button
                    type="button"
                    className={`bot-chip${
                      botInfo.opponentType === 'bot' ? ' active' : ''
                    }`}
                    aria-pressed={botInfo.opponentType === 'bot'}
                    onClick={() => onChangeBotOpponentType('bot')}
                  >
                    Engine Bot
                  </button>
                  <button
                    type="button"
                    className={`bot-chip bot-chip--coach${
                      botInfo.opponentType === 'coach' ? ' active' : ''
                    }`}
                    aria-pressed={botInfo.opponentType === 'coach'}
                    onClick={() => onChangeBotOpponentType('coach')}
                  >
                    Evil Coach
                  </button>
                  <button
                    type="button"
                    className={`bot-chip bot-chip--demon${
                      botInfo.opponentType === 'demon' ? ' active' : ''
                    }`}
                    aria-pressed={botInfo.opponentType === 'demon'}
                    onClick={() => onChangeBotOpponentType('demon')}
                  >
                    200 Elo Demon
                  </button>
                </div>
              </div>
              {botInfo.opponentType !== 'demon' && (
                <div className="bot-row">
                  <span className="bot-label">ELO</span>
                  <div
                    className="bot-elo-grid"
                    role="group"
                    aria-label="Bot Elo level"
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
              {botInfo.opponentType === 'demon' &&
                moves.length === 0 &&
                onChangeDemonBotStyle && (
                  <div className="bot-row">
                    <span className="bot-label">Style</span>
                    <div
                      className="evil-style-grid"
                      role="group"
                      aria-label="200 Elo Demon playstyle (selectable before move 1)"
                    >
                      <button
                        type="button"
                        className={`bot-chip bot-chip--evil-style${
                          (botInfo.demonBotStyle ?? 'cat_and_mouse') ===
                          'cat_and_mouse'
                            ? ' active'
                            : ''
                        }`}
                        aria-pressed={
                          (botInfo.demonBotStyle ?? 'cat_and_mouse') ===
                          'cat_and_mouse'
                        }
                        onClick={() =>
                          onChangeDemonBotStyle('cat_and_mouse')
                        }
                      >
                        Cat &amp; Mouse
                      </button>
                      <button
                        type="button"
                        className={`bot-chip bot-chip--evil-style${
                          botInfo.demonBotStyle === 'ruthless'
                            ? ' active'
                            : ''
                        }`}
                        aria-pressed={botInfo.demonBotStyle === 'ruthless'}
                        onClick={() => onChangeDemonBotStyle('ruthless')}
                      >
                        Ruthless Mate
                      </button>
                    </div>
                  </div>
                )}
              <div className="bot-row">
                <span className="bot-label">Side</span>
                <div
                  className="bot-side-grid"
                  role="group"
                  aria-label="Player side"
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

          {/* Time Control & Rated Online toggle */}
          {gameMode !== 'online' && !joinFormOpen && !isPlayingCoach && (
            <div className="time-control-strip">
              <div className="tc-row">
                <span className="bot-label">Clock</span>
                <div className="tc-grid" role="group" aria-label="Time control">
                  {TIME_CONTROLS.map((tc) => (
                    <button
                      key={tc.id}
                      type="button"
                      className={`bot-chip${timeControlId === tc.id ? ' active' : ''}`}
                      aria-pressed={timeControlId === tc.id}
                      onClick={() => onChangeTimeControl(tc.id)}
                    >
                      {tc.id === 'unlimited' ? 'Unlimited' : tc.label}
                    </button>
                  ))}
                </div>
              </div>
              {supabaseConfigured && (
                <label className="rated-toggle-row">
                  <input
                    type="checkbox"
                    checked={onlineRated}
                    onChange={onToggleOnlineRated}
                  />
                  <span>Host online rooms as Rated (ELO)</span>
                </label>
              )}
            </div>
          )}

          {envWarning && supabaseConfigured && gameMode !== 'bot' && (
            <div className="env-warning" role="status" aria-live="polite">
              {envWarning}
            </div>
          )}

          {joinFormOpen && supabaseConfigured && (
            <form className="join-form" onSubmit={handleJoinSubmit} noValidate>
              <div className="join-field-header">
                <label htmlFor={roomInputId} className="join-label">
                  Room Code
                </label>
                <span id={roomHintId} className="field-hint">
                  5-char code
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
                  Join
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
            <div className="room-strip" aria-label="Active room details">
              <div className="room-strip-row">
                <div className="room-code-group">
                  <span className="room-label">Room:</span>
                  <code id={roomCodeDisplayId} className="room-code-value">
                    {onlineRoom.roomCode}
                  </code>
                  <span className="copy-wrap">
                    <button
                      type="button"
                      className="icon-btn copy-btn"
                      aria-label="Copy room code"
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
                    Chat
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
                  {onlineRoom.rated ? ' · Rated ELO' : ' · Casual'}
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
                  Retry Connection
                </button>
              )}
            </div>
          )}

          {/* Incoming draw or rematch offers */}
          {incomingDrawOffer && !isFinished && (
            <div className="offer-banner" role="status">
              <span>Opponent offered a draw</span>
              <div className="offer-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => onRespondDraw(true)}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onRespondDraw(false)}
                >
                  Decline
                </button>
              </div>
            </div>
          )}

          {incomingRematchOffer && isFinished && (
            <div className="offer-banner" role="status">
              <span>Opponent offered a rematch</span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={onAcceptRematch}
              >
                Accept Rematch
              </button>
            </div>
          )}

          {/* Online room chat */}
          {gameMode === 'online' && chatOpen && (
            <div className="room-chat-box">
              <div className="room-chat-messages">
                {chatMessages.length === 0 ? (
                  <div className="chat-empty">No messages yet.</div>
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
                  Write a message
                </label>
                <input
                  id={chatInputId}
                  type="text"
                  className="text-input chat-input"
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  placeholder="Write a message..."
                  maxLength={240}
                />
                <button type="submit" className="btn btn-sm btn-primary">
                  Send
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Fixed-height opening banner during play */}
      {!isReviewMode && (
        <div
          className={`opening-banner${openingBanner ? ' has-opening' : ''}`}
          title={openingBanner ?? 'Starting Position'}
        >
          <span className="opening-icon">
            <BookIcon size={13} />
          </span>
          <span className="opening-text">
            {openingBanner ?? 'Starting Position'}
          </span>
        </div>
      )}

      {isAnalyzing && (
        <div className="review-banner" role="status" aria-live="polite">
          <div className="progress-meta">
            <span>
              {reviewProgress.status === 'loading_engine'
                ? 'Booting Stockfish WASM...'
                : `Analyzing · D${reviewProgress.depth ?? reviewDepth} (${reviewProgress.current}/${reviewProgress.total})`}
            </span>
            <span className="mono">{progressPercent}%</span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <button type="button" className="btn btn-sm" onClick={onCancelReview}>
            Cancel Analysis
          </button>
        </div>
      )}

      {reviewProgress.status === 'error' && reviewProgress.error && (
        <div className="review-banner" role="alert">
          <div className="status-line">
            Analysis error: {reviewProgress.error}
          </div>
        </div>
      )}

      {/* Center area: Badge breakdown or Move list */}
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

      {/* Compact Advantage Graph under Move List in Inspect tab */}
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

      {/* Summary tab primary CTA */}
      {isReviewMode && reviewResult && reviewTab === 'overview' && (
        <div className="review-overview-cta-bar">
          <button
            type="button"
            className="btn btn-primary review-start-cta"
            onClick={() => {
              onSelectReviewTab('moves');
              if (activePly === 0 && moves.length > 0) {
                onSelectPly(1);
              }
            }}
          >
            Inspect Moves
          </button>
        </div>
      )}

      {/* Desktop Move Navigation Bar */}
      {(!isReviewMode || reviewTab !== 'overview') && (
        <div
          className="nav-bar desktop-nav-bar"
          aria-label="Move navigation controls"
        >
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(0)}
            disabled={moves.length === 0 || activePly <= 0}
            title="Start (Home)"
            aria-label="Go to starting position"
          >
            <FirstMoveIcon size={16} />
          </button>
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(Math.max(0, activePly - 1))}
            disabled={moves.length === 0 || activePly <= 0}
            title="Previous move (←)"
            aria-label="Previous move"
          >
            <PrevMoveIcon size={17} />
          </button>
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(Math.min(moves.length, activePly + 1))}
            disabled={moves.length === 0 || activePly >= moves.length}
            title="Next move (→)"
            aria-label="Next move"
          >
            <NextMoveIcon size={17} />
          </button>
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(moves.length)}
            disabled={moves.length === 0 || activePly >= moves.length}
            title="Last move (End)"
            aria-label="Go to last move"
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
              <span>Match Autopsy</span>
            </button>
            <div
              className="depth-selector"
              role="group"
              aria-label="Single game analysis depth"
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

        {isReviewMode ? (
          <div className="controls-row">
            <button
              type="button"
              className="btn btn-sm btn-with-icon"
              onClick={onNewGame}
            >
              <NewGameIcon size={13} />
              <span>New Game</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-with-icon"
              onClick={onOpenPgn}
              title="Import or export PGN"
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
                    hasBlunderPrompt
                  }
                  title="Undo last move"
                >
                  <UndoIcon size={13} />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-with-icon"
                  onClick={onRequestHint}
                  disabled={
                    isFinished ||
                    isReviewMode ||
                    hintLoading ||
                    hasBlunderPrompt
                  }
                  title="Stockfish hint arrow"
                >
                  <HintIcon size={13} />
                  <span>{hintLoading ? 'Thinking' : 'Hint'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-with-icon"
                  onClick={onOpenPgn}
                  title="Import or export PGN"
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
                      ? 'Offer Sent'
                      : 'Offer Draw'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={onOfferRematch}
                    disabled={outgoingRematchOffer}
                  >
                    {outgoingRematchOffer
                      ? 'Waiting...'
                      : 'Offer Rematch'}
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
                  Leave Room
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-with-icon"
                  onClick={onNewGame}
                >
                  <NewGameIcon size={14} />
                  <span>New Game</span>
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
                    ? 'Resign'
                    : `Resign (${resignSide === 'w' ? 'W' : 'B'})`}
                </span>
              </button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
