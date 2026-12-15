import type { EvilMittensMood } from '../engine/evilMittensTaunts';

export interface EvilMittensAvatarProps {
  mood: EvilMittensMood;
  size?: number;
  className?: string;
}

const MOOD_PALETTE: Record<
  EvilMittensMood,
  {
    bg: string;
    ring: string;
    eyeGlow: string;
    pupilColor: string;
    furMain: string;
    furShade: string;
    earInner: string;
  }
> = {
  innocent: {
    bg: '#1c1a24',
    ring: '#d99b38',
    eyeGlow: '#ffd166',
    pupilColor: '#121018',
    furMain: '#2b2836',
    furShade: '#1d1b26',
    earInner: '#d47c8e',
  },
  smug: {
    bg: '#1e1726',
    ring: '#c678dd',
    eyeGlow: '#f6bd60',
    pupilColor: '#140f1c',
    furMain: '#2a2436',
    furShade: '#1b1624',
    earInner: '#b56576',
  },
  predator: {
    bg: '#231015',
    ring: '#e63946',
    eyeGlow: '#ff4d4f',
    pupilColor: '#120608',
    furMain: '#261c24',
    furShade: '#171016',
    earInner: '#9e3b4b',
  },
  troll: {
    bg: '#1e1624',
    ring: '#e08e45',
    eyeGlow: '#ff9f1c',
    pupilColor: '#140d18',
    furMain: '#292233',
    furShade: '#1a1522',
    earInner: '#c86d7d',
  },
  annoyed: {
    bg: '#211819',
    ring: '#d96b38',
    eyeGlow: '#f4a261',
    pupilColor: '#140d0e',
    furMain: '#292228',
    furShade: '#1a1419',
    earInner: '#a85a68',
  },
  checkmate: {
    bg: '#260c12',
    ring: '#ff2a3c',
    eyeGlow: '#ff2e43',
    pupilColor: '#1a0407',
    furMain: '#221720',
    furShade: '#140c13',
    earInner: '#8f2938',
  },
  shocked: {
    bg: '#181e29',
    ring: '#64b5f6',
    eyeGlow: '#e2f1ff',
    pupilColor: '#0e131c',
    furMain: '#2b2838',
    furShade: '#1c1a26',
    earInner: '#cc7a8c',
  },
};

/**
 * Evil Mittens yer tutucu (placeholder) SVG avatar bileşeni.
 *
 * NOT: İleride özel tasarım SVG ile değiştirmek istediğinizde yalnızca bu
 * bileşenin `<svg>` gövdesini güncellemeniz yeterlidir; `mood`, `size` ve
 * `data-mood` arayüzü sabit kalır.
 */
export function EvilMittensAvatar({
  mood,
  size = 76,
  className = '',
}: EvilMittensAvatarProps) {
  const p = MOOD_PALETTE[mood];

  return (
    <span
      className={`evil-mittens-avatar-wrap mood-${mood}${className ? ` ${className}` : ''}`}
      data-mood={mood}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        className="evil-mittens-avatar-svg"
        viewBox="0 0 120 120"
        width={size}
        height={size}
        role="presentation"
      >
        {/* Arka plan dairesi */}
        <rect x="0" y="0" width="120" height="120" rx="18" fill={p.bg} />
        <circle
          cx="60"
          cy="64"
          r="46"
          fill="none"
          stroke={p.ring}
          strokeOpacity="0.28"
          strokeWidth="2"
        />

        {/* Kedi Kulakları */}
        <polygon points="24,52 30,16 54,36" fill={p.furMain} />
        <polygon points="96,52 90,16 66,36" fill={p.furMain} />
        <polygon points="30,45 33,24 48,37" fill={p.earInner} />
        <polygon points="90,45 87,24 72,37" fill={p.earInner} />

        {/* Kafa Silüeti */}
        <ellipse cx="60" cy="68" rx="40" ry="34" fill={p.furMain} />
        <path
          d="M22 72 C24 94, 42 102, 60 102 C78 102, 96 94, 98 72 C92 84, 78 92, 60 92 C42 92, 28 84, 22 72 Z"
          fill={p.furShade}
        />

        {/* Alın Çizgileri */}
        <path
          d="M52 38 L54 46 M60 36 L60 47 M68 38 L66 46"
          stroke={p.furShade}
          strokeWidth="3"
          strokeLinecap="round"
        />

        {/* Gözler (Ruh haline göre değişen geometrik ifadeler) */}
        <g className="evil-mittens-eyes">
          {mood === 'innocent' && (
            <>
              <circle cx="44" cy="64" r="9.5" fill={p.eyeGlow} />
              <circle cx="76" cy="64" r="9.5" fill={p.eyeGlow} />
              <circle cx="44" cy="64" r="5.5" fill={p.pupilColor} />
              <circle cx="76" cy="64" r="5.5" fill={p.pupilColor} />
              <circle cx="41.5" cy="61" r="2.3" fill="#ffffff" />
              <circle cx="73.5" cy="61" r="2.3" fill="#ffffff" />
            </>
          )}

          {mood === 'smug' && (
            <>
              <ellipse cx="44" cy="65" rx="9" ry="7.5" fill={p.eyeGlow} />
              <ellipse cx="76" cy="65" rx="9" ry="7.5" fill={p.eyeGlow} />
              <ellipse cx="45" cy="65.5" rx="3" ry="6.5" fill={p.pupilColor} />
              <ellipse cx="77" cy="65.5" rx="3" ry="6.5" fill={p.pupilColor} />
              {/* Yarı kısık üst göz kapakları */}
              <path d="M33 59 L55 62 L55 55 L33 55 Z" fill={p.furMain} />
              <path d="M65 62 L87 59 L87 55 L65 55 Z" fill={p.furMain} />
            </>
          )}

          {(mood === 'predator' || mood === 'checkmate') && (
            <>
              <ellipse cx="44" cy="64" rx="10" ry="7.5" fill={p.eyeGlow} />
              <ellipse cx="76" cy="64" rx="10" ry="7.5" fill={p.eyeGlow} />
              <ellipse cx="44" cy="64" rx="2.1" ry="6.8" fill={p.pupilColor} />
              <ellipse cx="76" cy="64" rx="2.1" ry="6.8" fill={p.pupilColor} />
              {/* Keskin avcı kaşları */}
              <path d="M32 54 L56 61 L56 54 Z" fill={p.furMain} />
              <path d="M88 54 L64 61 L64 54 Z" fill={p.furMain} />
              {mood === 'checkmate' && (
                <>
                  <circle cx="44" cy="64" r="11.5" fill="none" stroke={p.eyeGlow} strokeOpacity="0.45" strokeWidth="2" />
                  <circle cx="76" cy="64" r="11.5" fill="none" stroke={p.eyeGlow} strokeOpacity="0.45" strokeWidth="2" />
                </>
              )}
            </>
          )}

          {mood === 'troll' && (
            <>
              <ellipse cx="44" cy="64" rx="9.5" ry="8" fill={p.eyeGlow} />
              <ellipse cx="45" cy="64" rx="2.8" ry="6.5" fill={p.pupilColor} />
              <circle cx="42.5" cy="61.5" r="1.8" fill="#ffffff" />
              {/* Sağ göz alaycı göz kırpma */}
              <path
                d="M67 64 Q76 58 85 64"
                fill="none"
                stroke={p.eyeGlow}
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </>
          )}

          {mood === 'annoyed' && (
            <>
              <ellipse cx="44" cy="65" rx="9" ry="6" fill={p.eyeGlow} />
              <ellipse cx="76" cy="65" rx="9" ry="6" fill={p.eyeGlow} />
              <circle cx="44" cy="65" r="3" fill={p.pupilColor} />
              <circle cx="76" cy="65" r="3" fill={p.pupilColor} />
              <line x1="34" y1="57" x2="54" y2="61" stroke={p.furShade} strokeWidth="3.5" strokeLinecap="round" />
              <line x1="86" y1="57" x2="66" y2="61" stroke={p.furShade} strokeWidth="3.5" strokeLinecap="round" />
            </>
          )}

          {mood === 'shocked' && (
            <>
              <circle cx="44" cy="63" r="11" fill={p.eyeGlow} />
              <circle cx="76" cy="63" r="11" fill={p.eyeGlow} />
              <circle cx="44" cy="63" r="2.2" fill={p.pupilColor} />
              <circle cx="76" cy="63" r="2.2" fill={p.pupilColor} />
            </>
          )}
        </g>

        {/* Burun */}
        <polygon points="56,75 64,75 60,79.5" fill={p.earInner} />

        {/* Ağız İfadesi */}
        {mood === 'innocent' && (
          <path
            d="M52 82 Q56 86 60 81 Q64 86 68 82"
            fill="none"
            stroke="#e8e2ef"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}
        {(mood === 'smug' || mood === 'troll') && (
          <path
            d="M50 83 Q61 88 72 80"
            fill="none"
            stroke="#e8e2ef"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}
        {(mood === 'predator' || mood === 'checkmate') && (
          <g>
            <path
              d="M47 82 Q60 91 73 82"
              fill="none"
              stroke="#f2e9ee"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            {/* Küçük keskin dişler */}
            <polygon points="52,84 55,89 57,85" fill="#ffffff" />
            <polygon points="68,84 65,89 63,85" fill="#ffffff" />
          </g>
        )}
        {mood === 'annoyed' && (
          <line
            x1="51"
            y1="84"
            x2="69"
            y2="84"
            stroke="#e8e2ef"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        )}
        {mood === 'shocked' && (
          <ellipse cx="60" cy="86" rx="5.5" ry="6.5" fill="#110f17" stroke="#e8e2ef" strokeWidth="2" />
        )}

        {/* Bıyıklar */}
        <g stroke="#9b93aa" strokeOpacity="0.6" strokeWidth="1.6" strokeLinecap="round">
          <line x1="16" y1="73" x2="34" y2="75" />
          <line x1="15" y1="80" x2="34" y2="80" />
          <line x1="86" y1="75" x2="104" y2="73" />
          <line x1="86" y1="80" x2="105" y2="80" />
        </g>
      </svg>
    </span>
  );
}
