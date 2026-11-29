import type { GameReviewResult, ReviewedMove } from '../types/review';
import { BADGE_META, BADGE_ORDER } from '../engine/badges';
import { formatEvalLabel } from '../engine/classification';

interface ReviewSummaryProps {
  review: GameReviewResult;
  activeReviewedMove: ReviewedMove | null;
  coachComment?: string | null;
}

export function ReviewSummary({
  review,
  activeReviewedMove,
  coachComment,
}: ReviewSummaryProps) {
  const activeBadge = activeReviewedMove
    ? BADGE_META[activeReviewedMove.classification]
    : null;

  const showBestMoveSuggestion =
    activeReviewedMove &&
    activeReviewedMove.bestMoveUci &&
    activeReviewedMove.bestMoveUci !== activeReviewedMove.move.uci &&
    activeReviewedMove.classification !== 'book';

  return (
    <div className="review-summary">
      <div className="accuracy-grid">
        <div className="accuracy-card">
          <span className="accuracy-label">Beyaz Doğruluk</span>
          <span className="accuracy-value">%{review.white.accuracy.toFixed(1)}</span>
        </div>
        <div className="accuracy-card">
          <span className="accuracy-label">Siyah Doğruluk</span>
          <span className="accuracy-value">%{review.black.accuracy.toFixed(1)}</span>
        </div>
      </div>

      <table className="badge-table" aria-label="Rozet dağılımı">
        <thead>
          <tr>
            <th>Sınıf</th>
            <th>Beyaz</th>
            <th>Siyah</th>
          </tr>
        </thead>
        <tbody>
          {BADGE_ORDER.map((cls) => {
            const meta = BADGE_META[cls];
            const wCount = review.white.counts[cls];
            const bCount = review.black.counts[cls];
            return (
              <tr key={cls}>
                <td>
                  <span className="badge-name-cell">
                    <span
                      className="badge-chip"
                      style={{ backgroundColor: meta.bgColor, color: meta.color }}
                    >
                      {meta.symbol}
                    </span>
                    <span>{meta.shortLabel}</span>
                  </span>
                </td>
                <td>{wCount}</td>
                <td>{bCount}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {activeReviewedMove && activeBadge && (
        <div className="active-move-detail">
          <div className="active-move-top">
            <span className="badge-name-cell">
              <span
                className="badge-chip"
                style={{
                  backgroundColor: activeBadge.bgColor,
                  color: activeBadge.color,
                }}
              >
                {activeBadge.symbol}
              </span>
              <strong>
                {activeReviewedMove.move.moveNumber}.
                {activeReviewedMove.move.color === 'b' ? '.. ' : ' '}
                {activeReviewedMove.move.san}
              </strong>
              <span>— {activeBadge.label}</span>
            </span>
            <span className="active-move-best">
              {formatEvalLabel(activeReviewedMove.evalAfter.score)}
            </span>
          </div>

          {showBestMoveSuggestion && (
            <div className="active-move-best">
              Önerilen en iyi hamle:{' '}
              <strong>
                {activeReviewedMove.bestMoveSan ?? activeReviewedMove.bestMoveUci}
              </strong>
            </div>
          )}

          {coachComment && <div className="status-line">{coachComment}</div>}
        </div>
      )}
    </div>
  );
}
