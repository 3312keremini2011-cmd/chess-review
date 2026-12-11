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
import { MoveList } from './MoveList';
import { ReviewBadgeBreakdown, ReviewSummary } from './ReviewSummary';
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
  elo: BotElo;
  sideChoice: BotSideChoice;
  playerColor: PieceColor;
  thinking: boolean;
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
  timeControlId,
  onlineRated,
  gameMetadata,
  detectedOpening,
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
  const [reviewTab, setReviewTab] = useState<'moves' | 'badges'>('moves');

  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>(
    'idle'
  );
  const [copyMessage, setCopyMessage] = useState('');
  const copyTimerRef = useRef<number | null>(null);
  const lastCopyAnnouncementRef = useRef('');

  useEffect(() => {
    if (!isReviewMode) {
      setReviewTab('moves');
    }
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

  const isFinished = gameResult.status === 'finished';
  const isAnalyzing =
    reviewProgress.status === 'loading_engine' ||
    reviewProgress.status === 'analyzing';

  const statusText = (() => {
    if (isFinished) return gameResult.message;
    if (gameMode === 'bot' && botInfo) {
      if (botInfo.thinking || turn !== botInfo.playerColor) {
        return `Bot düşünüyor (${botInfo.elo} ELO)...`;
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
            ? `Bot · ${botInfo.elo}`
            : 'Yerel Oyun';

  const openingBanner = detectedOpening
    ? `${detectedOpening.eco} · ${detectedOpening.name}`
    : gameMetadata?.opening
      ? `${gameMetadata.eco ? `${gameMetadata.eco} · ` : ''}${gameMetadata.opening}`
      : null;

  return (
    <aside
      className={`side-panel${isReviewMode ? ' is-review-mode' : ''}`}
      aria-label="Oyun ve analiz paneli"
    >
      <header className="panel-header">
        <div className="panel-title-row">
          <h2 className="panel-title">
            {isReviewMode ? 'Game Review' : 'Oyun Paneli'}
          </h2>
          <div className="panel-header-actions">
            <span
              className={`mode-pill${
                isReviewMode
                  ? ' review'
                  : gameMode === 'online'
                    ? ' online'
                    : gameMode === 'bot'
                      ? ' bot'
                      : ''
              }`}
            >
              {modePillLabel}
            </span>
          </div>
        </div>
        <div className={`status-line${isFinished ? ' finished' : ''}`}>
          {statusText}
        </div>
      </header>

      {/* İnceleme modunda Koç Kartı + Doğruluk + Grafik en üstte (mobilde de okların hemen altında!) */}
      {isReviewMode && reviewResult && (
        <ReviewSummary
          review={reviewResult}
          reviewDepth={reviewDepth}
          isReanalyzing={isAnalyzing}
          activeReviewedMove={activeReviewedMove}
          activePly={activePly}
          coachFeedback={coachFeedback}
          openingName={openingBanner}
          activeTab={reviewTab}
          onSelectTab={setReviewTab}
          onSelectDepth={onSelectReviewDepth}
          onSelectPly={onSelectPly}
        />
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
              Bot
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

          {/* Süre Kontrolü & Puanlı ELO ayarı */}
          {gameMode !== 'online' && !joinFormOpen && (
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

          {gameMode === 'bot' && botInfo && !joinFormOpen && (
            <div className="bot-strip" aria-label="Bot ayarları">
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

      {/* Sabit yükseklikli açılış şeridi (ilk hamlede sayfa kaymaz) */}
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

      {/* Orta Alan: Hamle Listesi veya Rozet Dağılımı */}
      {isReviewMode && reviewResult && reviewTab === 'badges' ? (
        <ReviewBadgeBreakdown review={reviewResult} />
      ) : (
        <MoveList
          moves={moves}
          reviewedMoves={reviewResult?.moves ?? null}
          activePly={activePly}
          onSelectPly={onSelectPly}
        />
      )}

      {/* Masaüstü Hamle Gezinme Çubuğu (mobilde tahtanın hemen altındaki ergonomik dock görünür) */}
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

        {/* Yardımcı oyun aksiyonları: Geri Al + İpucu + PGN veya Beraberlik + Rövanş */}
        {gameMode !== 'online' ? (
          <div className="controls-row-3">
            <button
              type="button"
              className="btn btn-sm btn-with-icon"
              onClick={onTakeback}
              disabled={moves.length === 0 || isReviewMode}
              title="Son hamleyi geri al"
            >
              <UndoIcon size={13} />
              <span>Geri Al</span>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-with-icon"
              onClick={onRequestHint}
              disabled={isFinished || isReviewMode || hintLoading}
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
                {outgoingDrawOffer ? 'Teklif Gönderildi' : 'Beraberlik Teklif Et'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={onOfferRematch}
                disabled={outgoingRematchOffer}
              >
                {outgoingRematchOffer ? 'Rövanş Bekleniyor' : 'Rövanş Teklif Et'}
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

        {isReviewMode && (
          <div className="kbd-hint">
            Klavye: ← / → hamle gezinme · F tahtayı çevir · Sağ tık ok çiz
          </div>
        )}
      </div>
    </aside>
  );
}
