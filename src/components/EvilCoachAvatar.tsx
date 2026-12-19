import { useId } from 'react';
import type { CoachMood } from '../extensions/coach';

interface EvilCoachAvatarProps {
  mood: CoachMood;
  size?: number;
  className?: string;
}

const MOOD_GLOW: Record<
  CoachMood,
  { ring: string; eye: string; core: string; accent: string }
> = {
  welcome: {
    ring: '#8b5cf6',
    eye: '#22d3ee',
    core: '#ecfeff',
    accent: '#a78bfa',
  },
  book: {
    ring: '#8b5cf6',
    eye: '#c4b5fd',
    core: '#f5f3ff',
    accent: '#a78bfa',
  },
  brilliant: {
    ring: '#06d6d0',
    eye: '#22f2ea',
    core: '#ffffff',
    accent: '#67e8f9',
  },
  brilliant_rook: {
    ring: '#06d6d0',
    eye: '#22f2ea',
    core: '#ffffff',
    accent: '#facc15',
  },
  great: {
    ring: '#3b82f6',
    eye: '#60a5fa',
    core: '#eff6ff',
    accent: '#93c5fd',
  },
  best: {
    ring: '#22c55e',
    eye: '#4ade80',
    core: '#f0fdf4',
    accent: '#86efac',
  },
  good: {
    ring: '#34d399',
    eye: '#6ee7b7',
    core: '#ecfdf5',
    accent: '#a7f3d0',
  },
  inaccuracy: {
    ring: '#f59e0b',
    eye: '#fbbf24',
    core: '#fffbeb',
    accent: '#fde68a',
  },
  mistake: {
    ring: '#f97316',
    eye: '#fb923c',
    core: '#fff7ed',
    accent: '#fdba74',
  },
  blunder: {
    ring: '#ef4444',
    eye: '#ff3b4a',
    core: '#fff1f2',
    accent: '#fca5a5',
  },
  rage_lightning: {
    ring: '#facc15',
    eye: '#ffe640',
    core: '#ffffff',
    accent: '#fef08a',
  },
  rage_laser: {
    ring: '#ff1e38',
    eye: '#ff172e',
    core: '#ffffff',
    accent: '#ff6b7a',
  },
  checkmate: {
    ring: '#8b5cf6',
    eye: '#22d3ee',
    core: '#ffffff',
    accent: '#c084fc',
  },
};

/**
 * Original stylized dark cyber-hooded chess coach mascot ("Evil Coach").
 * Eye centers sit at (165, 157) and (235, 157) on a 400x400 viewBox to align
 * with the live red-laser overlay anchor ratios.
 */
export function EvilCoachAvatar({
  mood,
  size = 80,
  className = '',
}: EvilCoachAvatarProps) {
  const uid = useId().replace(/:/g, '');
  const palette = MOOD_GLOW[mood] ?? MOOD_GLOW.welcome;

  const isHyped = mood === 'brilliant' || mood === 'brilliant_rook' || mood === 'checkmate';
  const isPositive = mood === 'great' || mood === 'best' || mood === 'good';
  const isDisappointed = mood === 'inaccuracy' || mood === 'mistake';
  const isBlunder = mood === 'blunder';
  const isRageLightning = mood === 'rage_lightning';
  const isRageLaser = mood === 'rage_laser';

  const leftBrowPath =
    isRageLightning || isRageLaser || isBlunder
      ? 'M 134 128 L 184 146'
      : isDisappointed
        ? 'M 136 140 L 182 135'
        : isHyped
          ? 'M 134 134 Q 160 118 184 132'
          : 'M 136 135 Q 162 128 184 136';

  const rightBrowPath =
    isRageLightning || isRageLaser || isBlunder
      ? 'M 266 128 L 216 146'
      : isDisappointed
        ? 'M 264 132 L 218 140'
        : isHyped
          ? 'M 266 134 Q 240 118 216 132'
          : 'M 264 135 Q 238 128 216 136';

  const eyeHeight =
    isRageLaser || isRageLightning
      ? 22
      : isHyped
        ? 20
        : isBlunder
          ? 24
          : isDisappointed
            ? 11
            : 16;

  return (
    <svg
      viewBox="0 0 400 400"
      width={size}
      height={size}
      className={`evil-coach-svg mood-${mood} ${className}`.trim()}
      role="img"
      aria-label="Evil Coach"
    >
      <defs>
        <radialGradient id={`ec-bg-${uid}`} cx="50%" cy="38%" r="64%">
          <stop offset="0%" stopColor="#1b1f36" />
          <stop offset="58%" stopColor="#0f1322" />
          <stop offset="100%" stopColor="#080a12" />
        </radialGradient>
        <linearGradient id={`ec-cloak-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1e2238" />
          <stop offset="55%" stopColor="#111424" />
          <stop offset="100%" stopColor="#090b14" />
        </linearGradient>
        <linearGradient id={`ec-hood-edge-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={palette.ring} stopOpacity="0.95" />
          <stop offset="100%" stopColor={palette.accent} stopOpacity="0.35" />
        </linearGradient>
        <radialGradient id={`ec-eye-glow-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={palette.core} stopOpacity="1" />
          <stop offset="45%" stopColor={palette.eye} stopOpacity="0.95" />
          <stop offset="100%" stopColor={palette.eye} stopOpacity="0" />
        </radialGradient>
        <filter id={`ec-blur-${uid}`} x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="7" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Outer Dark Medallion */}
      <rect
        x="10"
        y="10"
        width="380"
        height="380"
        rx="88"
        fill={`url(#ec-bg-${uid})`}
        stroke={palette.ring}
        strokeWidth="6"
        strokeOpacity="0.72"
      />

      {/* Subtle Ambient Aura */}
      <circle
        cx="200"
        cy="178"
        r="122"
        fill={palette.ring}
        fillOpacity={isRageLaser || isRageLightning || isHyped ? '0.22' : '0.1'}
      />

      {/* Rage Golden Lightning Bolts */}
      {isRageLightning && (
        <g
          className="evil-coach-lightning"
          stroke="#facc15"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          filter={`url(#ec-blur-${uid})`}
        >
          <polyline points="56,64 98,118 76,126 116,178" />
          <polyline points="344,64 302,118 324,126 284,178" />
          <polyline points="82,258 106,222 92,216 118,184" strokeWidth="4" />
          <polyline points="318,258 294,222 308,216 282,184" strokeWidth="4" />
        </g>
      )}

      {/* Brilliant / Rook Sac Sparkles */}
      {isHyped && (
        <g className="evil-coach-sparkles" fill={palette.eye}>
          <path d="M 68 88 L 74 104 L 90 110 L 74 116 L 68 132 L 62 116 L 46 110 L 62 104 Z" />
          <path d="M 332 82 L 337 95 L 350 100 L 337 105 L 332 118 L 327 105 L 314 100 L 327 95 Z" />
          <circle cx="322" cy="148" r="5" opacity="0.85" />
          <circle cx="80" cy="160" r="4" opacity="0.75" />
        </g>
      )}

      {/* Cloaked Shoulders */}
      <g className="evil-coach-head">
        <path
          d="M 52 384 C 60 288, 114 252, 200 252 C 286 252, 340 288, 348 384 Z"
          fill={`url(#ec-cloak-${uid})`}
          stroke={palette.ring}
          strokeOpacity="0.45"
          strokeWidth="4"
        />

        {/* Collar Lapels + Chess Tie Accent */}
        <path
          d="M 142 260 L 200 326 L 258 260 L 234 252 L 200 294 L 166 252 Z"
          fill="#0b0e18"
          stroke={palette.ring}
          strokeOpacity="0.55"
          strokeWidth="3"
        />
        <polygon
          points="200,296 212,334 200,368 188,334"
          fill={palette.ring}
          fillOpacity="0.82"
        />

        {/* Iconic Sharp Tactician Hood */}
        <path
          d="M 92 268 C 80 182, 102 86, 200 58 C 298 86, 320 182, 308 268 C 284 248, 250 238, 200 238 C 150 238, 116 248, 92 268 Z"
          fill={`url(#ec-cloak-${uid})`}
          stroke={`url(#ec-hood-edge-${uid})`}
          strokeWidth="6"
          strokeLinejoin="round"
        />

        {/* Metallic Rook Crest on Hood Crown */}
        <g transform="translate(200, 76)">
          <path
            d="M -22 14 L -18 -8 L -11 -8 L -11 -1 L -4 -1 L -4 -10 L 4 -10 L 4 -1 L 11 -1 L 11 -8 L 18 -8 L 22 14 Z"
            fill={palette.ring}
            fillOpacity="0.9"
            stroke="#090b12"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
        </g>

        {/* Deep Shadowed Face Cavity (Zero Human Likeness) */}
        <path
          d="M 122 178 C 122 126, 152 104, 200 104 C 248 104, 278 126, 278 178 C 278 228, 242 262, 200 264 C 158 262, 122 228, 122 178 Z"
          fill="#05070e"
          stroke="#232945"
          strokeWidth="3.5"
        />

        {/* Subtle Geometric Mask Contour */}
        <path
          d="M 134 176 L 146 218 L 200 246 L 254 218 L 266 176"
          fill="none"
          stroke={palette.ring}
          strokeOpacity="0.28"
          strokeWidth="2.5"
        />

        {/* Expressive Brow Visor Lines */}
        <path
          d={leftBrowPath}
          stroke={palette.accent}
          strokeWidth="7"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d={rightBrowPath}
          stroke={palette.accent}
          strokeWidth="7"
          strokeLinecap="round"
          fill="none"
        />

        {/* Left & Right Glowing Eyes anchored at (165, 157) and (235, 157) */}
        <g filter={`url(#ec-blur-${uid})`}>
          <ellipse
            cx="165"
            cy="157"
            rx={isRageLaser ? 28 : 24}
            ry={eyeHeight + 6}
            fill={`url(#ec-eye-glow-${uid})`}
            opacity="0.72"
          />
          <ellipse
            cx="235"
            cy="157"
            rx={isRageLaser ? 28 : 24}
            ry={eyeHeight + 6}
            fill={`url(#ec-eye-glow-${uid})`}
            opacity="0.72"
          />
        </g>

        {/* Crisp Inner Eye Lenses */}
        <polygon
          points={`144,${157 - eyeHeight * 0.45} 186,${157 - eyeHeight * 0.15} 182,${157 + eyeHeight * 0.45} 148,${157 + eyeHeight * 0.4}`}
          fill={palette.eye}
        />
        <polygon
          points={`256,${157 - eyeHeight * 0.45} 214,${157 - eyeHeight * 0.15} 218,${157 + eyeHeight * 0.45} 252,${157 + eyeHeight * 0.4}`}
          fill={palette.eye}
        />
        <circle cx="165" cy="157" r={isRageLaser ? 7 : 5.5} fill={palette.core} />
        <circle cx="235" cy="157" r={isRageLaser ? 7 : 5.5} fill={palette.core} />

        {/* Stylized Vox-Grin / Emotion Mouth Bar */}
        {isRageLaser || isRageLightning || isBlunder ? (
          <path
            d="M 164 218 L 178 206 L 192 218 L 208 206 L 222 218 L 236 206"
            fill="none"
            stroke={palette.eye}
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : isHyped || isPositive ? (
          <path
            d="M 164 206 Q 200 234 236 206"
            fill="none"
            stroke={palette.eye}
            strokeWidth="6"
            strokeLinecap="round"
          />
        ) : isDisappointed ? (
          <path
            d="M 168 218 Q 200 202 232 218"
            fill="none"
            stroke={palette.eye}
            strokeWidth="5.5"
            strokeLinecap="round"
          />
        ) : (
          <path
            d="M 168 210 Q 200 226 232 208"
            fill="none"
            stroke={palette.eye}
            strokeWidth="5.5"
            strokeLinecap="round"
          />
        )}
      </g>
    </svg>
  );
}
