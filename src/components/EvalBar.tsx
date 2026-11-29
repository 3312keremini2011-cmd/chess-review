import type { PieceColor } from '../types/chess';
import type { PositionEval } from '../types/review';
import { formatEvalLabel } from '../engine/classification';

interface EvalBarProps {
  evaluation: PositionEval | null;
  orientation?: PieceColor;
}

export function EvalBar({ evaluation, orientation = 'w' }: EvalBarProps) {
  const winWhite = evaluation ? evaluation.winPercentWhite : 50;
  // Görsel netlik için %4–%96 aralığına sıkıştır (tam matta %0 veya %100)
  const isMate = evaluation?.score.type === 'mate';
  const whiteHeight = isMate
    ? winWhite
    : Math.max(4, Math.min(96, winWhite));

  const label = evaluation ? formatEvalLabel(evaluation.score) : '0.0';
  const whiteAhead = winWhite >= 50;
  const isFlipped = orientation === 'b';
  const labelPos = isFlipped
    ? whiteAhead
      ? 'top'
      : 'bottom'
    : whiteAhead
      ? 'bottom'
      : 'top';

  return (
    <div className="eval-column">
      <div
        className={`eval-bar${isFlipped ? ' flipped' : ''}`}
        role="meter"
        aria-label="Konum değerlendirmesi"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(winWhite)}
        aria-valuetext={label}
      >
        <div
          className="eval-bar-white"
          style={{ ['--eval-white-pct' as string]: `${whiteHeight}%` }}
        />
        <span
          className={`eval-bar-label ${labelPos}${whiteAhead ? ' on-white' : ' on-black'}`}
        >
          {label}
        </span>
      </div>
    </div>
  );
}
