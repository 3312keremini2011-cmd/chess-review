import type { PieceColor, PieceType } from '../types/chess';
import { PieceIcon } from './PieceIcon';

interface CapturedBarProps {
  label: string;
  color: PieceColor;
  isTurn: boolean;
  capturedPieces: PieceType[];
  advantage: number;
}

export function CapturedBar({
  label,
  color,
  isTurn,
  capturedPieces,
  advantage,
}: CapturedBarProps) {
  const capturedColor: PieceColor = color === 'w' ? 'b' : 'w';

  return (
    <div className="player-strip">
      <div className="player-identity">
        <span className={`turn-dot${isTurn ? ' active' : ''}`} aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="captured-list" aria-label={`${label} tarafından alınan taşlar`}>
        {capturedPieces.map((piece, idx) => (
          <span key={`${piece}-${idx}`} className="captured-piece-icon">
            <PieceIcon type={piece} color={capturedColor} />
          </span>
        ))}
        {advantage > 0 && <span className="material-diff">+{advantage}</span>}
      </div>
    </div>
  );
}
