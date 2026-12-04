import type { GameReviewResult, ReviewedMove } from '../types/review';
import { BADGE_META, BADGE_ORDER } from '../engine/badges';
import { formatEvalLabel } from '../engine/classification';

interface ReviewSummaryProps {
  review: GameReviewResult;
  activeReviewedMove: ReviewedMove | null;
  activePly?: number;
  coachComment?: string | null;
  onSelectPly?: (ply: number) => void;
}

function EvalAdvantageGraph({
  review,
  activePly = 0,
  onSelectPly,
}: {
  review: GameReviewResult;
  activePly?: number;
  onSelectPly?: (ply: number) => void;
}) {
  const points = [
    review.startEval.winPercentWhite,
    ...review.moves.map((m) => m.evalAfter.winPercentWhite),
  ];
  if (points.length < 2) return null;

  const w = 310;
  const h = 58;
  const denom = Math.max(1, points.length - 1);

  const coords = points.map((winPct, idx) => {
    const x = (idx / denom) * w;
    const clamped = Math.max(0, Math.min(100, winPct));
    const y = h - (clamped / 100) * h;
    return { x, y, ply: idx };
  });

  const lineD = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const whiteAreaD = `${lineD} L ${w} ${h} L 0 ${h} Z`;
  const activeCoord = coords[Math.min(activePly, coords.length - 1)];

  return (
    <div className="eval-graph-wrap">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="eval-graph-svg"
        role="img"
        aria-label="Avantaj grafiği — hamleye gitmek için tıklayın"
        onClick={(e) => {
          if (!onSelectPly) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(
            0,
            Math.min(1, (e.clientX - rect.left) / rect.width)
          );
          const ply = Math.round(ratio * (points.length - 1));
          onSelectPly(ply);
        }}
      >
        <rect x="0" y="0" width={w} height={h} fill="#26292f" />
        <path d={whiteAreaD} fill="#d7dae0" fillOpacity="0.86" />
        <line
          x1="0"
          y1={h / 2}
          x2={w}
          y2={h / 2}
          stroke="rgba(152, 160, 173, 0.45)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <path
          d={lineD}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.5"
        />
        {activeCoord && (
          <>
            <line
              x1={activeCoord.x}
              y1="0"
              x2={activeCoord.x}
              y2={h}
              stroke="var(--accent)"
              strokeWidth="1.2"
              strokeOpacity="0.8"
            />
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r="3.2"
              fill="var(--accent)"
              stroke="#141619"
              strokeWidth="1"
            />
          </>
        )}
      </svg>
    </div>
  );
}

export function ReviewSummary({
  review,
  activeReviewedMove,
  activePly = 0,
  coachComment,
  onSelectPly,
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
          <span className="accuracy-value">
            %{review.white.accuracy.toFixed(1)}
          </span>
        </div>
        <div className="accuracy-card">
          <span className="accuracy-label">Siyah Doğruluk</span>
          <span className="accuracy-value">
            %{review.black.accuracy.toFixed(1)}
          </span>
        </div>
      </div>

      <EvalAdvantageGraph
        review={review}
        activePly={activePly}
        onSelectPly={onSelectPly}
      />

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
                      style={{
                        backgroundColor: meta.bgColor,
                        color: meta.color,
                      }}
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
                {activeReviewedMove.bestMoveSan ??
                  activeReviewedMove.bestMoveUci}
              </strong>
            </div>
          )}

          {coachComment && <div className="coach-comment">{coachComment}</div>}
        </div>
      )}
    </div>
  );
}
