import type {
  GameReviewResult,
  ReviewedMove,
  SingleReviewDepth,
} from '../types/review';
import type { CoachFeedback } from '../extensions/coach';
import { BADGE_META, BADGE_ORDER } from '../engine/badges';
import { SINGLE_REVIEW_DEPTHS } from '../engine/gameReview';
import { BadgeIcon } from './Icons';
import { CoachCard } from './CoachCard';

interface ReviewSummaryProps {
  review: GameReviewResult;
  reviewDepth: SingleReviewDepth;
  isReanalyzing?: boolean;
  activeReviewedMove: ReviewedMove | null;
  activePly?: number;
  coachFeedback?: CoachFeedback | null;
  openingName?: string | null;
  activeTab: 'moves' | 'badges';
  onSelectTab: (tab: 'moves' | 'badges') => void;
  onSelectDepth: (depth: SingleReviewDepth) => void;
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

  const w = 320;
  const h = 50;
  const denom = Math.max(1, points.length - 1);

  const coords = points.map((winPct, idx) => {
    const x = (idx / denom) * w;
    const clamped = Math.max(0, Math.min(100, winPct));
    const y = h - (clamped / 100) * h;
    return { x, y, ply: idx };
  });

  const lineD = coords
    .map(
      (c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`
    )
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
        <rect x="0" y="0" width={w} height={h} fill="var(--eval-black)" />
        <path d={whiteAreaD} fill="var(--eval-white)" fillOpacity="0.9" />
        <line
          x1="0"
          y1={h / 2}
          x2={w}
          y2={h / 2}
          stroke="var(--border-strong)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <path
          d={lineD}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="1.6"
        />
        {activeCoord && (
          <>
            <line
              x1={activeCoord.x}
              y1="0"
              x2={activeCoord.x}
              y2={h}
              stroke="var(--accent)"
              strokeWidth="1.3"
              strokeOpacity="0.85"
            />
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r="3.2"
              fill="var(--accent)"
              stroke="var(--bg-panel)"
              strokeWidth="1.2"
            />
          </>
        )}
      </svg>
    </div>
  );
}

export function ReviewBadgeBreakdown({
  review,
}: {
  review: GameReviewResult;
}) {
  return (
    <div className="badge-table-scroll">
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
              <tr
                key={cls}
                className={cls === 'brilliant' && (wCount > 0 || bCount > 0) ? 'row-brilliant' : undefined}
              >
                <td>
                  <span className="badge-name-cell">
                    <span
                      className="badge-chip"
                      style={{
                        backgroundColor: meta.bgColor,
                        color: meta.color,
                      }}
                    >
                      <BadgeIcon classification={cls} size={11} />
                    </span>
                    <span>{meta.shortLabel}</span>
                  </span>
                </td>
                <td className="mono">{wCount}</td>
                <td className="mono">{bCount}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ReviewSummary({
  review,
  reviewDepth,
  isReanalyzing = false,
  activeReviewedMove,
  activePly = 0,
  coachFeedback,
  openingName,
  activeTab,
  onSelectTab,
  onSelectDepth,
  onSelectPly,
}: ReviewSummaryProps) {
  const totalBrilliants =
    review.white.counts.brilliant + review.black.counts.brilliant;

  return (
    <div className="review-summary">
      {/* Derinlik Seçici (Hızlı 12 / Derin 15) — diğer derinliğe geçince anında yeniden analiz */}
      <div className="review-depth-bar">
        <span className="review-depth-label">
          Derinlik
          <span className="review-depth-active-tag mono">D{review.depth}</span>
        </span>
        <div
          className="depth-selector depth-selector--compact"
          role="group"
          aria-label="Analiz derinliği"
        >
          {SINGLE_REVIEW_DEPTHS.map((opt) => {
            const active = reviewDepth === opt.depth;
            return (
              <button
                key={opt.depth}
                type="button"
                className={`depth-opt-btn${active ? ' active' : ''}`}
                aria-pressed={active}
                disabled={isReanalyzing && active}
                onClick={() => onSelectDepth(opt.depth)}
                title={
                  review.depth !== opt.depth
                    ? `Maçı ${opt.label} derinliğiyle yeniden analiz et`
                    : `${opt.label} ile analiz edildi`
                }
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* GothamChess (Koç Levy) Avatarı + Konuşma Balonu + Özel Video Oynatıcı */}
      <CoachCard
        review={review}
        activeReviewedMove={activeReviewedMove}
        coachFeedback={coachFeedback ?? null}
        openingName={openingName}
      />

      {/* Doğruluk Kartları */}
      <div className="accuracy-grid">
        <div className="accuracy-card accuracy-white">
          <span className="accuracy-label">Beyaz Doğruluk</span>
          <span className="accuracy-value">
            %{review.white.accuracy.toFixed(1)}
          </span>
        </div>
        <div className="accuracy-card accuracy-black">
          <span className="accuracy-label">Siyah Doğruluk</span>
          <span className="accuracy-value">
            %{review.black.accuracy.toFixed(1)}
          </span>
        </div>
      </div>

      {/* Tıklanabilir Avantaj Grafiği */}
      <EvalAdvantageGraph
        review={review}
        activePly={activePly}
        onSelectPly={onSelectPly}
      />

      {/* İnceleme Alt Sekmeleri (Hamleler / Rozet Dağılımı) */}
      <div
        className="review-subtabs"
        role="tablist"
        aria-label="Analiz görünümü"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'moves'}
          className={`review-subtab-btn${activeTab === 'moves' ? ' active' : ''}`}
          onClick={() => onSelectTab('moves')}
        >
          Hamleler
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'badges'}
          className={`review-subtab-btn${activeTab === 'badges' ? ' active' : ''}`}
          onClick={() => onSelectTab('badges')}
        >
          <span>Rozetler</span>
          {totalBrilliants > 0 && (
            <span className="subtab-brilliant-dot" title="Parlak hamle bulundu">
              !!
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
