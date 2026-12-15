import type { PieceColor, PieceType } from '../types/chess';
import type { CoachMood } from '../extensions/coach';
import type { EvilMittensMood } from '../engine/evilMittensTaunts';
import { formatClockMs } from '../core/eloRating';
import { PieceIcon } from './PieceIcon';
import { SideSwatchIcon } from './Icons';
import { GothamCoachAvatar } from './GothamCoachAvatar';
import { EvilMittensAvatar } from './EvilMittensAvatar';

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
  evilMittensMood?: EvilMittensMood | null;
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
  evilMittensMood,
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
              : evilMittensMood
                ? ' is-evil-mittens-tile'
                : ''
          }`}
          data-coach-mini-avatar={coachMood ? 'true' : undefined}
          data-evil-mittens-mini-avatar={evilMittensMood ? 'true' : undefined}
          aria-hidden="true"
        >
          {coachMood ? (
            <GothamCoachAvatar mood={coachMood} size={28} />
          ) : evilMittensMood ? (
            <EvilMittensAvatar mood={evilMittensMood} size={28} />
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
            aria-label={`${label} tarafından alınan taşlar`}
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
          aria-label={`${label} kalan süre`}
        >
          {formatClockMs(clockMs)}
        </div>
      )}
    </div>
  );
}
