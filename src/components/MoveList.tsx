import { useEffect, useRef } from 'react';
import type { RecordedMove } from '../types/chess';
import type { ReviewedMove } from '../types/review';
import { BADGE_META } from '../engine/badges';
import { BadgeIcon } from './Icons';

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
  const containerRef = useRef<HTMLDivElement>(null);
  const activeBtnRef = useRef<HTMLButtonElement>(null);

  // Yalnızca hamle listesi kabını kaydır; ana sayfanın kaymasını tamamen önle
  useEffect(() => {
    const container = containerRef.current;
    const btn = activeBtnRef.current;
    if (!container || !btn) return;

    const cRect = container.getBoundingClientRect();
    const bRect = btn.getBoundingClientRect();
    const pad = 6;

    if (bRect.top < cRect.top + pad) {
      container.scrollTop -= cRect.top + pad - bRect.top;
    } else if (bRect.bottom > cRect.bottom - pad) {
      container.scrollTop += bRect.bottom - (cRect.bottom - pad);
    }
  }, [activePly, moves.length]);

  if (moves.length === 0) {
    return (
      <div ref={containerRef} className="move-list-container">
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
    const isBrilliant = badge?.id === 'brilliant';

    return (
      <button
        key={move.ply}
        ref={isActive ? activeBtnRef : undefined}
        type="button"
        className={`move-btn${isActive ? ' active' : ''}${
          isBrilliant ? ' move-btn--brilliant' : ''
        }`}
        onClick={() => onSelectPly(move.ply)}
      >
        <span className="move-san">{move.san}</span>
        {badge && (
          <span
            className="move-badge-inline"
            style={{ backgroundColor: badge.bgColor, color: badge.color }}
            title={badge.label}
            aria-label={badge.label}
          >
            <BadgeIcon classification={badge.id} size={10} />
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      ref={containerRef}
      className="move-list-container"
      aria-label="Hamle geçmişi"
    >
      {pairs.map((pair, idx) => (
        <div
          key={pair.moveNumber}
          className={`move-row${idx % 2 === 1 ? ' alt' : ''}`}
        >
          <span className="move-num">{pair.moveNumber}.</span>
          {renderMoveButton(pair.white)}
          {pair.black ? renderMoveButton(pair.black) : <span />}
        </div>
      ))}
    </div>
  );
}
