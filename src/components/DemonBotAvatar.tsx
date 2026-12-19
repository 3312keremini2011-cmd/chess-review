import { useId } from 'react';
import type { DemonBotMood } from '../engine/demonBotTaunts';

interface DemonBotAvatarProps {
  mood: DemonBotMood;
  size?: number;
  className?: string;
}

const MOOD_COLORS: Record<
  DemonBotMood,
  { border: string; glow: string; eye: string; core: string }
> = {
  innocent: {
    border: '#8b5cf6',
    glow: '#a78bfa',
    eye: '#38bdf8',
    core: '#f0f9ff',
  },
  smug: {
    border: '#f97316',
    glow: '#fb923c',
    eye: '#ff5a1f',
    core: '#fff7ed',
  },
  troll: {
    border: '#a855f7',
    glow: '#c084fc',
    eye: '#e879f9',
    core: '#fdf4ff',
  },
  predator: {
    border: '#ef4444',
    glow: '#ff1744',
    eye: '#ff1744',
    core: '#ffffff',
  },
  annoyed: {
    border: '#f59e0b',
    glow: '#fbbf24',
    eye: '#f97316',
    core: '#fffbeb',
  },
  checkmate: {
    border: '#ff003c',
    glow: '#ff003c',
    eye: '#ff003c',
    core: '#ffffff',
  },
  shocked: {
    border: '#38bdf8',
    glow: '#0ea5e9',
    eye: '#fde047',
    core: '#ffffff',
  },
};

/**
 * Original stylized parody SVG for the "200 Elo Demon" boss persona.
 * Obsidian horned chess-gremlin mask with glowing slit eyes and crown motif.
 */
export function DemonBotAvatar({
  mood,
  size = 76,
  className = '',
}: DemonBotAvatarProps) {
  const uid = useId().replace(/:/g, '');
  const c = MOOD_COLORS[mood] ?? MOOD_COLORS.innocent;
  const isFurious = mood === 'predator' || mood === 'checkmate' || mood === 'annoyed';
  const isGrinning = mood === 'smug' || mood === 'troll' || mood === 'checkmate';

  return (
    <svg
      viewBox="0 0 240 240"
      width={size}
      height={size}
      className={`demon-bot-svg mood-${mood} ${className}`.trim()}
      role="img"
      aria-label="200 Elo Demon"
    >
      <defs>
        <radialGradient id={`db-bg-${uid}`} cx="50%" cy="45%" r="60%">
          <stop offset="0%" stopColor="#260c15" />
          <stop offset="65%" stopColor="#120912" />
          <stop offset="100%" stopColor="#08070c" />
        </radialGradient>
        <linearGradient id={`db-horn-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c.glow} />
          <stop offset="55%" stopColor="#4c1122" />
          <stop offset="100%" stopColor="#1b0b12" />
        </linearGradient>
        <linearGradient id={`db-head-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1f1526" />
          <stop offset="100%" stopColor="#0b0811" />
        </linearGradient>
        <filter id={`db-glow-${uid}`} x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur stdDeviation="4.5" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Medallion Backdrop */}
      <rect
        x="6"
        y="6"
        width="228"
        height="228"
        rx="54"
        fill={`url(#db-bg-${uid})`}
        stroke={c.border}
        strokeWidth="4.5"
        strokeOpacity="0.85"
      />

      {/* Ambient Demon Aura */}
      <circle
        cx="120"
        cy="124"
        r="76"
        fill={c.glow}
        fillOpacity={isFurious ? '0.24' : '0.13'}
      />

      {/* Curved Obsidian Demon Horns */}
      <path
        d="M 68 92 C 36 66, 36 32, 60 22 C 56 44, 68 58, 90 72 Z"
        fill={`url(#db-horn-${uid})`}
        stroke={c.border}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path
        d="M 172 92 C 204 66, 204 32, 180 22 C 184 44, 172 58, 150 72 Z"
        fill={`url(#db-horn-${uid})`}
        stroke={c.border}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {/* Broken Chess Crown Floating Above */}
      <path
        d="M 94 58 L 98 34 L 111 46 L 120 28 L 129 46 L 142 34 L 146 58 Z"
        fill={c.eye}
        fillOpacity="0.88"
        stroke="#0b0811"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {/* Angular Demon Mask / Head */}
      <path
        d="M 60 112 C 60 76, 86 60, 120 60 C 154 60, 180 76, 180 112 C 180 156, 156 196, 120 202 C 84 196, 60 156, 60 112 Z"
        fill={`url(#db-head-${uid})`}
        stroke={c.border}
        strokeWidth="3.5"
      />

      {/* Forehead Rune */}
      <polygon
        points="120,76 127,92 120,104 113,92"
        fill={c.glow}
        fillOpacity="0.72"
      />

      {/* Glowing Slanted Demon Eyes */}
      <g filter={`url(#db-glow-${uid})`}>
        <polygon
          points={
            isFurious
              ? '76,108 110,122 104,138 78,128'
              : '76,112 108,120 104,136 80,130'
          }
          fill={c.eye}
        />
        <polygon
          points={
            isFurious
              ? '164,108 130,122 136,138 162,128'
              : '164,112 132,120 136,136 160,130'
          }
          fill={c.eye}
        />
        {/* Vertical Cat-Like / Dragon Slit Pupils */}
        <ellipse cx="94" cy="124" rx="3.2" ry="7.5" fill={c.core} />
        <ellipse cx="146" cy="124" rx="3.2" ry="7.5" fill={c.core} />
      </g>

      {/* Sinister Jagged Grin */}
      {isGrinning ? (
        <g>
          <path
            d="M 82 154 Q 120 184 158 154 Q 120 168 82 154 Z"
            fill="#07050a"
            stroke={c.eye}
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <polygon points="94,158 100,168 106,161" fill={c.core} />
          <polygon points="146,158 140,168 134,161" fill={c.core} />
          <polygon points="116,163 120,171 124,163" fill={c.core} />
        </g>
      ) : (
        <path
          d="M 88 164 L 104 154 L 120 164 L 136 154 L 152 164"
          fill="none"
          stroke={c.eye}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
