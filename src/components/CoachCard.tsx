import type { GameReviewResult, ReviewedMove } from '../types/review';
import { BADGE_META } from '../engine/badges';
import { formatEvalLabel } from '../engine/classification';
import {
  getReviewWelcomeFeedback,
  type CoachFeedback,
} from '../extensions/coach';
import { EvilCoachAvatar } from './EvilCoachAvatar';
import { BadgeIcon, DiamondSparkIcon } from './Icons';

export interface BlunderPromptActions {
  onAcceptRollback: () => void;
  onRejectRollback: () => void;
}

interface CoachCardProps {
  review?: GameReviewResult | null;
  activeReviewedMove: ReviewedMove | null;
  coachFeedback: CoachFeedback | null;
  openingName?: string | null;
  /** 'review' standalone header during autopsy, 'overview' compact summary, 'live' live coach match */
  variant?: 'review' | 'overview' | 'live';
  /** Post-laser takeback offer in Live Evil Coach mode */
  blunderPrompt?: BlunderPromptActions | null;
  /** Optional status pill override while Stockfish evaluates */
  statusPillText?: string | null;
}

export function CoachCard({
  review,
  activeReviewedMove,
  coachFeedback,
  openingName,
  variant = 'review',
  blunderPrompt,
  statusPillText,
}: CoachCardProps) {
  const effectiveFeedback: CoachFeedback =
    coachFeedback ??
    (review
      ? getReviewWelcomeFeedback(review, openingName)
      : {
          headline: 'Evil Coach Online',
          comment: 'Make your move. I am already judging your opening.',
          mood: 'welcome',
          hypeTag: null,
          isRookSacrifice: false,
        });

  const activeBadge = activeReviewedMove
    ? BADGE_META[activeReviewedMove.classification]
    : null;

  const isRageMood =
    effectiveFeedback.mood === 'rage_lightning' ||
    effectiveFeedback.mood === 'rage_laser';

  const isRookSac = effectiveFeedback.isRookSacrifice;
  const isBrilliant =
    !isRageMood &&
    (activeReviewedMove?.classification === 'brilliant' || isRookSac);

  const bestMoveLabel =
    activeReviewedMove &&
    !blunderPrompt &&
    activeReviewedMove.bestMoveUci &&
    activeReviewedMove.bestMoveUci !== activeReviewedMove.move.uci &&
    activeReviewedMove.classification !== 'book'
      ? (activeReviewedMove.bestMoveSan ?? activeReviewedMove.bestMoveUci)
      : null;

  const showSeparateBestRow = Boolean(
    bestMoveLabel &&
      (!effectiveFeedback.tip || !effectiveFeedback.tip.includes(bestMoveLabel))
  );

  const avatarSize =
    variant === 'review' ? 84 : variant === 'live' ? 76 : 72;

  return (
    <div
      key={
        isBrilliant && activeReviewedMove
          ? `coach-br-${activeReviewedMove.ply}`
          : 'coach-card'
      }
      className={`coach-card coach-card--${variant} mood-${effectiveFeedback.mood}${
        isBrilliant ? ' is-brilliant' : ''
      }${isRookSac ? ' is-rook-sac' : ''}${
        isRageMood ? ' is-rage' : ''
      }${blunderPrompt ? ' has-prompt' : ''}`}
    >
      {/* Left: Original Evil Coach SVG Avatar + Badge */}
      <div className="coach-avatar-col">
        <div className="coach-avatar-frame" data-coach-avatar="true">
          <EvilCoachAvatar mood={effectiveFeedback.mood} size={avatarSize} />
          {activeBadge && !isRageMood && (
            <span
              className={`coach-avatar-badge${
                isBrilliant ? ' coach-avatar-badge--brilliant' : ''
              }`}
              style={{
                backgroundColor: isRookSac ? '#06d6d0' : activeBadge.bgColor,
                color: '#ffffff',
              }}
              aria-hidden="true"
            >
              <BadgeIcon
                classification={isRookSac ? 'brilliant' : activeBadge.id}
                size={12}
              />
            </span>
          )}
        </div>
        <span className="coach-name-tag">Evil Coach</span>
      </div>

      {/* Right: Speech Bubble (Move meta + Roast/Tip + Blunder Prompt) */}
      <div className="coach-bubble" aria-live="polite" aria-atomic="false">
        <div className="coach-bubble-top">
          {activeReviewedMove && activeBadge && !blunderPrompt ? (
            <>
              <span className="coach-move-meta">
                <strong className="mono coach-move-san">
                  {activeReviewedMove.move.moveNumber}.
                  {activeReviewedMove.move.color === 'b' ? '.. ' : ' '}
                  {activeReviewedMove.move.san}
                </strong>
                {isRookSac ? (
                  <span className="brilliant-callout-pill rook-sac-pill">
                    <DiamondSparkIcon size={9} />
                    <span>Rook Sacrifice</span>
                  </span>
                ) : isBrilliant ? (
                  <span className="brilliant-callout-pill">
                    <DiamondSparkIcon size={9} />
                    <span>Brilliant</span>
                  </span>
                ) : (
                  <span
                    className="coach-class-pill"
                    style={{
                      borderColor: activeBadge.bgColor,
                      color: activeBadge.bgColor,
                    }}
                  >
                    {activeBadge.shortLabel}
                  </span>
                )}
              </span>
              <span className="active-move-eval">
                {formatEvalLabel(activeReviewedMove.evalAfter.score)}
              </span>
            </>
          ) : (
            <>
              <span className="coach-move-meta">
                <strong className="coach-welcome-title">
                  {effectiveFeedback.headline}
                </strong>
              </span>
              <span
                className={`coach-ready-pill${isRageMood ? ' is-rage-pill' : ''}`}
              >
                {statusPillText ??
                  (isRageMood
                    ? 'DANGER!'
                    : variant === 'live'
                      ? 'Live Coach'
                      : 'Match Autopsy')}
              </span>
            </>
          )}
        </div>

        <div className="coach-bubble-body">
          {activeReviewedMove && !blunderPrompt && (
            <div className="coach-headline">{effectiveFeedback.headline}</div>
          )}
          <p className="coach-comment">{effectiveFeedback.comment}</p>
          {effectiveFeedback.tip && (
            <div className="coach-tip">{effectiveFeedback.tip}</div>
          )}
          {showSeparateBestRow && bestMoveLabel && (
            <div className="active-move-best">
              Best move: <strong>{bestMoveLabel}</strong>
            </div>
          )}
        </div>

        {/* Post-laser blunder takeback offer */}
        {blunderPrompt && (
          <div
            className="blunder-prompt-actions"
            role="group"
            aria-label="Blunder takeback choice"
          >
            <button
              type="button"
              className="btn btn-primary btn-sm blunder-prompt-yes"
              onClick={blunderPrompt.onAcceptRollback}
            >
              Yes, Take Back
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm blunder-prompt-no"
              onClick={blunderPrompt.onRejectRollback}
            >
              No
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
