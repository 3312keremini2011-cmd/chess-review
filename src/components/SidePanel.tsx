import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { GameResult, PieceColor, RecordedMove } from '../types/chess';
import type {
  GameReviewResult,
  ReviewedMove,
  ReviewProgress,
} from '../types/review';
import {
  BOT_ELO_LEVELS,
  type BotElo,
  type BotSideChoice,
} from '../engine/botPlayer';
import {
  isValidRoomCode,
  normalizeRoomCode,
  type TransportConnectionStatus,
} from '../extensions/transport';
import { MoveList } from './MoveList';
import { ReviewSummary } from './ReviewSummary';

export interface OnlineRoomInfo {
  roomCode: string;
  playerColor: PieceColor;
  status: TransportConnectionStatus;
  errorMessage?: string | null;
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
  soundEnabled: boolean;
  turn: PieceColor;
  resignSide: PieceColor;
  gameResult: GameResult;
  moves: RecordedMove[];
  activePly: number;
  isReviewMode: boolean;
  reviewProgress: ReviewProgress;
  reviewResult: GameReviewResult | null;
  activeReviewedMove: ReviewedMove | null;
  coachComment?: string | null;
  onToggleSound: () => void;
  onSelectLocalMode: () => void;
  onSelectBotMode: () => void;
  onChangeBotElo: (elo: BotElo) => void;
  onChangeBotSide: (side: BotSideChoice) => void;
  onCreateRoom: () => void;
  onJoinRoom: (roomCode: string) => void;
  onRetryConnection: () => void;
  onLeaveRoom: () => void;
  onSelectPly: (ply: number) => void;
  onStartReview: () => void;
  onCancelReview: () => void;
  onResign: () => void;
  onNewGame: () => void;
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

export function SidePanel({
  gameMode,
  supabaseConfigured,
  envWarning,
  onlineRoom,
  botInfo,
  soundEnabled,
  turn,
  resignSide,
  gameResult,
  moves,
  activePly,
  isReviewMode,
  reviewProgress,
  reviewResult,
  activeReviewedMove,
  coachComment,
  onToggleSound,
  onSelectLocalMode,
  onSelectBotMode,
  onChangeBotElo,
  onChangeBotSide,
  onCreateRoom,
  onJoinRoom,
  onRetryConnection,
  onLeaveRoom,
  onSelectPly,
  onStartReview,
  onCancelReview,
  onResign,
  onNewGame,
}: SidePanelProps) {
  const roomInputId = useId();
  const roomHintId = useId();
  const roomErrorId = useId();
  const roomCodeDisplayId = useId();

  const [joinFormOpen, setJoinFormOpen] = useState(false);
  const [roomInput, setRoomInput] = useState('');
  const [roomInputTouched, setRoomInputTouched] = useState(false);
  const [roomSubmitError, setRoomSubmitError] = useState<string | null>(null);

  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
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
    : gameMode === 'online'
      ? 'Online'
      : gameMode === 'bot' && botInfo
        ? `Bot · ${botInfo.elo}`
        : 'Yerel Oyun';

  return (
    <aside className="side-panel" aria-label="Oyun ve analiz paneli">
      <header className="panel-header">
        <div className="panel-title-row">
          <h1 className="panel-title">Satranç</h1>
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
            <button
              type="button"
              className={`icon-btn sound-toggle${soundEnabled ? ' active' : ''}`}
              aria-label="Taş ses efektleri"
              aria-pressed={soundEnabled}
              onClick={onToggleSound}
              title={soundEnabled ? 'Sesi kapat' : 'Sesi aç'}
            >
              {soundEnabled ? (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              ) : (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              )}
            </button>
          </div>
        </div>
        <div className={`status-line${isFinished ? ' finished' : ''}`}>
          {statusText}
        </div>
      </header>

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
            Yerel Oyun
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
            Odaya Katıl
          </button>
        </div>

        {envWarning && gameMode !== 'bot' && (
          <div className="env-warning" role="status" aria-live="polite">
            {envWarning}
          </div>
        )}

        {gameMode === 'bot' && botInfo && !joinFormOpen && (
          <div className="bot-strip" aria-label="Bot ayarları">
            <div className="bot-row">
              <span className="bot-label">ELO</span>
              <div className="bot-elo-grid" role="group" aria-label="Bot ELO seviyesi">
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
              <div className="bot-side-grid" role="group" aria-label="Oyuncu tarafı">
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
                  const cleaned = normalizeRoomCode(e.target.value).slice(0, 5);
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
              <button type="submit" className="btn btn-primary join-submit-btn">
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
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        width="14"
                        height="14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect x="9" y="9" width="13" height="13" rx="2" />
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                      </svg>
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
              <span className="room-color-tag">
                {onlineRoom.playerColor === 'w' ? 'Beyaz (Sen)' : 'Siyah (Sen)'}
              </span>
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
      </div>

      {isAnalyzing && (
        <div className="review-banner" role="status" aria-live="polite">
          <div className="progress-meta">
            <span>
              {reviewProgress.status === 'loading_engine'
                ? 'Stockfish WASM yükleniyor...'
                : `Analiz ediliyor (${reviewProgress.current}/${reviewProgress.total})`}
            </span>
            <span>%{progressPercent}</span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <button type="button" className="btn" onClick={onCancelReview}>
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

      {isReviewMode && reviewResult && (
        <ReviewSummary
          review={reviewResult}
          activeReviewedMove={activeReviewedMove}
          coachComment={coachComment}
        />
      )}

      <MoveList
        moves={moves}
        reviewedMoves={reviewResult?.moves ?? null}
        activePly={activePly}
        onSelectPly={onSelectPly}
      />

      {moves.length > 0 && (
        <div className="nav-bar" aria-label="Hamle gezinme kontrolleri">
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(0)}
            disabled={activePly <= 0}
            title="Başlangıç (Home)"
          >
            |&lt;
          </button>
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(Math.max(0, activePly - 1))}
            disabled={activePly <= 0}
            title="Önceki hamle (←)"
          >
            &lt;
          </button>
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(Math.min(moves.length, activePly + 1))}
            disabled={activePly >= moves.length}
            title="Sonraki hamle (→)"
          >
            &gt;
          </button>
          <button
            type="button"
            className="btn btn-nav"
            onClick={() => onSelectPly(moves.length)}
            disabled={activePly >= moves.length}
            title="Son hamle (End)"
          >
            &gt;|
          </button>
        </div>
      )}

      <div className="controls-bar">
        {isFinished && !reviewResult && !isAnalyzing && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onStartReview}
            disabled={moves.length === 0}
          >
            Game Review
          </button>
        )}

        <div className="controls-row">
          {gameMode === 'online' ? (
            <button type="button" className="btn" onClick={onLeaveRoom}>
              Odadan Çık
            </button>
          ) : (
            <button type="button" className="btn" onClick={onNewGame}>
              Yeni Oyun
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger"
            onClick={onResign}
            disabled={isFinished}
          >
            {gameMode === 'online' || gameMode === 'bot'
              ? 'Pes Et'
              : `Pes Et (${resignSide === 'w' ? 'Beyaz' : 'Siyah'})`}
          </button>
        </div>

        {isReviewMode && (
          <div className="kbd-hint">
            Klavye: ← / → ile hamleler arasında gezinin
          </div>
        )}
      </div>
    </aside>
  );
}
