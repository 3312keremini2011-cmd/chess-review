import type { PieceColor, PieceType } from '../types/chess';
import type { CoachMood } from '../extensions/coach';
import type { DemonBotMood } from '../engine/demonBotTaunts';
import { formatClockMs } from '../core/eloRating';
import { PieceIcon } from './PieceIcon';
import { SideSwatchIcon } from './Icons';
import { EvilCoachAvatar } from './EvilCoachAvatar';
import { DemonBotAvatar } from './DemonBotAvatar';

interface CapturedBarProps {
  label: string;
  color: PieceColor;
  isTurn: boolean;
  capturedPieces: PieceType[];
  advantage: number;
  rating?: number;
  title?: string;
  eloDelta?: number | null;
  clockMs?: number | null;
  coachMood?: CoachMood | null;
  demonBotMood?: DemonBotMood | null;
}

export function CapturedBar({
  label,
  color,
  isTurn,
  capturedPieces,
  advantage,
  rating,
  title,
  eloDelta,
  clockMs,
  coachMood,
  demonBotMood,
}: CapturedBarProps) {
  const capturedColor: PieceColor = color === 'w' ? 'b' : 'w';
  const showClock = typeof clockMs === 'number' && Number.isFinite(clockMs);
  const isLowTime = showClock && clockMs < 20_000;

  return (
    <div className={`player-strip${isTurn ? ' is-turn' : ''}`}>
      <div className="player-identity">
        <span
          className={`player-avatar-tile${
            coachMood
              ? ' is-coach-tile'
              : demonBotMood
                ? ' is-demon-bot-tile'
                : ''
          }`}
          data-coach-mini-avatar={coachMood ? 'true' : undefined}
          data-demon-bot-mini-avatar={demonBotMood ? 'true' : undefined}
          aria-hidden="true"
        >
          {coachMood ? (
            <EvilCoachAvatar mood={coachMood} size={28} />
          ) : demonBotMood ? (
            <DemonBotAvatar mood={demonBotMood} size={28} />
          ) : (
            <SideSwatchIcon color={color} size={15} />
          )}
          <span className={`turn-dot${isTurn ? ' active' : ''}`} />
        </span>
        <div className="player-name-block">
          <div className="player-name-line">
            {title && <span className="cc-title-badge compact">{title}</span>}
            <span className="player-name-text">{label}</span>
            {typeof rating === 'number' && rating > 0 && (
              <span className="player-elo-tag">({rating})</span>
            )}
            {typeof eloDelta === 'number' && (
              <span
                className={`elo-delta ${
                  eloDelta > 0 ? 'pos' : eloDelta < 0 ? 'neg' : 'flat'
                }`}
              >
                {eloDelta >= 0 ? `+${eloDelta}` : eloDelta}
              </span>
            )}
          </div>
          <div
            className="captured-list"
            aria-label={`Pieces captured by ${label}`}
          >
            {capturedPieces.map((piece, idx) => (
              <span key={`${piece}-${idx}`} className="captured-piece-icon">
                <PieceIcon type={piece} color={capturedColor} />
              </span>
            ))}
            {advantage > 0 && (
              <span className="material-diff">+{advantage}</span>
            )}
          </div>
        </div>
      </div>

      {showClock && (
        <div
          className={`chess-clock${isTurn ? ' active' : ''}${
            isLowTime ? ' low' : ''
          }`}
          aria-label={`${label} remaining time`}
        >
          {formatClockMs(clockMs)}
        </div>
      )}
    </div>
  );
}
