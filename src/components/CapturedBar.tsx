import type { PieceColor, PieceType } from '../types/chess';
import { formatClockMs } from '../core/eloRating';
import { PieceIcon } from './PieceIcon';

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
}: CapturedBarProps) {
  const capturedColor: PieceColor = color === 'w' ? 'b' : 'w';
  const showClock = typeof clockMs === 'number' && Number.isFinite(clockMs);
  const isLowTime = showClock && clockMs < 20_000;

  return (
    <div className="player-strip">
      <div className="player-identity">
        <span
          className={`turn-dot${isTurn ? ' active' : ''}`}
          aria-hidden="true"
        />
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

      <div className="player-strip-right">
        <div
          className="captured-list"
          aria-label={`${label} tarafından alınan taşlar`}
        >
          {capturedPieces.map((piece, idx) => (
            <span key={`${piece}-${idx}`} className="captured-piece-icon">
              <PieceIcon type={piece} color={capturedColor} />
            </span>
          ))}
          {advantage > 0 && <span className="material-diff">+{advantage}</span>}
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
    </div>
  );
}
