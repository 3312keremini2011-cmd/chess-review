import { useEffect, useRef } from 'react';
import type { RecordedMove } from '../types/chess';
import type { ReviewedMove } from '../types/review';
import { BADGE_META } from '../engine/badges';

interface MoveListProps {
  moves: RecordedMove[];
  reviewedMoves?: ReviewedMove[] | null;
  activePly: number;
  onSelectPly: (ply: number) => void;
}

interface MovePair {
  moveNumber: number;
  white: RecordedMove;
  black?: RecordedMove;
}

export function MoveList({
  moves,
  reviewedMoves,
  activePly,
  onSelectPly,
}: MoveListProps) {
  const activeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeBtnRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: 'auto',
    });
  }, [activePly]);

  if (moves.length === 0) {
    return (
      <div className="move-list-container">
        <div className="move-list-empty">
          Henüz hamle yapılmadı. Beyaz taşlarla başlayın.
        </div>
      </div>
    );
  }

  const pairs: MovePair[] = [];
  for (let i = 0; i < moves.length; i += 2) {
    pairs.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: moves[i],
      black: moves[i + 1],
    });
  }

  const reviewByPly = new Map<number, ReviewedMove>();
  if (reviewedMoves) {
    for (const rm of reviewedMoves) {
      reviewByPly.set(rm.ply, rm);
    }
  }

  const renderMoveButton = (move: RecordedMove) => {
    const isActive = move.ply === activePly;
    const reviewed = reviewByPly.get(move.ply);
    const badge = reviewed ? BADGE_META[reviewed.classification] : null;

    return (
      <button
        key={move.ply}
        ref={isActive ? activeBtnRef : undefined}
        type="button"
        className={`move-btn${isActive ? ' active' : ''}`}
        onClick={() => onSelectPly(move.ply)}
      >
        <span>{move.san}</span>
        {badge && (
          <span
            className="move-badge-inline"
            style={{ backgroundColor: badge.bgColor, color: badge.color }}
            title={badge.label}
          >
            {badge.symbol}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="move-list-container" aria-label="Hamle geçmişi">
      {pairs.map((pair) => (
        <div key={pair.moveNumber} className="move-row">
          <span className="move-num">{pair.moveNumber}.</span>
          {renderMoveButton(pair.white)}
          {pair.black ? renderMoveButton(pair.black) : <span />}
        </div>
      ))}
    </div>
  );
}
