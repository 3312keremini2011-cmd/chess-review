import { useEffect, useRef, useState } from 'react';
import type { GameReviewResult, ReviewedMove } from '../types/review';
import { BADGE_META } from '../engine/badges';
import { formatEvalLabel } from '../engine/classification';
import {
  COACH_VIDEO_ASSETS,
  getReviewWelcomeFeedback,
  type CoachFeedback,
} from '../extensions/coach';
import { GothamCoachAvatar } from './GothamCoachAvatar';
import {
  BadgeIcon,
  DiamondSparkIcon,
  SoundOffIcon,
  SoundOnIcon,
} from './Icons';

export interface BlunderPromptActions {
  onAcceptRollback: () => void;
  onRejectRollback: () => void;
}

interface CoachCardProps {
  review?: GameReviewResult | null;
  activeReviewedMove: ReviewedMove | null;
  coachFeedback: CoachFeedback | null;
  openingName?: string | null;
  /** 'review' daha büyük koç alanı (2. görsel), 'overview' özet, 'live' canlı koç maçı */
  variant?: 'review' | 'overview' | 'live';
  /** Canlı maçta kırmızı lazer sonrası "önceki hamlene dönmek ister misin?" evet/hayır aksiyonu */
  blunderPrompt?: BlunderPromptActions | null;
  /** Canlı maçta değerlendirme yapılırken gösterilecek ufak etiket */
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
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoCollapsed, setVideoCollapsed] = useState(false);
  const [videoMuted, setVideoMuted] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const effectiveFeedback: CoachFeedback =
    coachFeedback ??
    (review
      ? getReviewWelcomeFeedback(review, openingName)
      : {
          headline: 'Koç Levy Hazır',
          comment: 'Hamleni yap, tahtadaki her fikri birlikte analiz edelim.',
          mood: 'welcome',
          videoClip: null,
          isRookSacrifice: false,
        });

  const activeBadge = activeReviewedMove
    ? BADGE_META[activeReviewedMove.classification]
    : null;

  const isRageMood =
    effectiveFeedback.mood === 'rage_lightning' ||
    effectiveFeedback.mood === 'rage_laser';

  const videoClip =
    activeReviewedMove && !isRageMood && !blunderPrompt
      ? effectiveFeedback.videoClip
      : null;
  const videoAsset = videoClip ? COACH_VIDEO_ASSETS[videoClip] : null;
  const moveKey = activeReviewedMove
    ? `${activeReviewedMove.ply}-${activeReviewedMove.move.uci}-${videoClip ?? 'none'}`
    : 'welcome';

  // Yeni bir kale fedası veya parlak hamleye gelindiğinde videoyu açık tut ve sesli oynat
  useEffect(() => {
    setVideoCollapsed(false);
    setAutoplayBlocked(false);
    setVideoMuted(false);
  }, [moveKey]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !videoAsset || videoCollapsed) {
      if (video && !video.paused) {
        video.pause();
      }
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    video.currentTime = 0;
    video.muted = false;
    video.volume = 0.85;
    setVideoMuted(false);

    if (prefersReducedMotion) {
      setAutoplayBlocked(true);
      return;
    }

    let cancelled = false;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          if (!cancelled) {
            setAutoplayBlocked(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setAutoplayBlocked(true);
          }
        });
    }

    return () => {
      cancelled = true;
      if (!video.paused) {
        video.pause();
      }
    };
  }, [moveKey, videoAsset, videoCollapsed]);

  const handlePlayWithSound = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    video.volume = 0.85;
    setVideoMuted(false);
    setAutoplayBlocked(false);
    void video.play().catch(() => {
      setAutoplayBlocked(true);
    });
  };

  const handleToggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setVideoMuted(nextMuted);
  };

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

  // Tip satırı zaten en iyi hamleyi içeriyorsa tekrar etmeyelim
  const showSeparateBestRow = Boolean(
    bestMoveLabel &&
      (!effectiveFeedback.tip || !effectiveFeedback.tip.includes(bestMoveLabel))
  );

  const avatarSize =
    variant === 'review' ? 88 : variant === 'live' ? 78 : 74;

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
      }${videoAsset && !videoCollapsed ? ' has-video' : ''}${
        blunderPrompt ? ' has-prompt' : ''
      }`}
    >
      {/* Sol: GothamChess Animasyonlu SVG Avatar + Rozet */}
      <div className="coach-avatar-col">
        <div className="coach-avatar-frame" data-coach-avatar="true">
          <GothamCoachAvatar mood={effectiveFeedback.mood} size={avatarSize} />
          {activeBadge && !isRageMood && (
            <span
              className={`coach-avatar-badge${
                isBrilliant ? ' coach-avatar-badge--brilliant' : ''
              }`}
              style={{
                backgroundColor: isRookSac ? '#1bada6' : activeBadge.bgColor,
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
        <span className="coach-name-tag">Koç Levy</span>
      </div>

      {/* Sağ: Konuşma Balonu (Metin + Blunder Sorusu + Özel Video Oynatıcı) */}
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
                    <span>Kale Fedası</span>
                  </span>
                ) : isBrilliant ? (
                  <span className="brilliant-callout-pill">
                    <DiamondSparkIcon size={9} />
                    <span>Parlak Hamle</span>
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
                    ? 'TEHLİKE!'
                    : variant === 'live'
                      ? 'Canlı Koç'
                      : 'Analiz Özeti')}
              </span>
            </>
          )}
        </div>

        {/* Konuşma Balonu İçeriği */}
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
              En iyi hamle: <strong>{bestMoveLabel}</strong>
            </div>
          )}
        </div>

        {/* Kırmızı Lazer Sonrası Evet / Hayır Geri Dönme Sorusu */}
        {blunderPrompt && (
          <div className="blunder-prompt-actions" role="group" aria-label="Blunder geri alma seçimi">
            <button
              type="button"
              className="btn btn-primary btn-sm blunder-prompt-yes"
              onClick={blunderPrompt.onAcceptRollback}
            >
              Evet, Geri Dön
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm blunder-prompt-no"
              onClick={blunderPrompt.onRejectRollback}
            >
              Hayır
            </button>
          </div>
        )}

        {/* Özel Video Oynatıcı (Yalnızca Kale Fedası & Kale Fedası Dışı Parlak Hamle) */}
        {videoAsset && (
          <div className="coach-video-section">
            <div className="coach-video-bar">
              <span className="coach-video-tag">
                <DiamondSparkIcon size={9} />
                <span>{videoAsset.badgeText}</span>
              </span>
              <div className="coach-video-actions">
                {!videoCollapsed && (
                  <button
                    type="button"
                    className="coach-video-btn"
                    onClick={handleToggleMute}
                    aria-label={videoMuted ? 'Video sesini aç' : 'Video sesini kapat'}
                    title={videoMuted ? 'Sesi aç' : 'Sesi kapat'}
                  >
                    {videoMuted ? (
                      <SoundOffIcon size={12} />
                    ) : (
                      <SoundOnIcon size={12} />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className="coach-video-btn"
                  onClick={() => setVideoCollapsed((c) => !c)}
                >
                  {videoCollapsed ? 'Videoyu İzle' : 'Gizle'}
                </button>
              </div>
            </div>

            {!videoCollapsed && (
              <div className="coach-video-frame">
                <video
                  ref={videoRef}
                  key={moveKey}
                  className="coach-video-el"
                  src={videoAsset.src}
                  poster={videoAsset.poster}
                  width={videoAsset.width}
                  height={videoAsset.height}
                  controls
                  playsInline
                  preload="auto"
                  aria-label={videoAsset.title}
                  onVolumeChange={(e) => {
                    setVideoMuted(
                      e.currentTarget.muted || e.currentTarget.volume === 0
                    );
                  }}
                  onPlay={() => setAutoplayBlocked(false)}
                />
                {autoplayBlocked && (
                  <button
                    type="button"
                    className="coach-video-play-overlay"
                    onClick={handlePlayWithSound}
                  >
                    <SoundOnIcon size={16} />
                    <span>Sesi Aç ve Oynat</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
