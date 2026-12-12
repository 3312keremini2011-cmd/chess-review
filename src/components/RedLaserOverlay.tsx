import { createPortal } from 'react-dom';

export interface LaserBeamCoords {
  leftEye: { x: number; y: number };
  rightEye: { x: number; y: number };
  target: { x: number; y: number };
}

interface RedLaserOverlayProps {
  coords: LaserBeamCoords | null;
}

/**
 * Koç Levy'nin gözlerinden blunder yapılan taşın tam üzerine ateşlenen
 * çift kırmızı lazer ışını ve anlık buharlaşma/patlama katmanı.
 */
export function RedLaserOverlay({ coords }: RedLaserOverlayProps) {
  if (!coords || typeof document === 'undefined') return null;

  const { leftEye, rightEye, target } = coords;
  const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const h = typeof window !== 'undefined' ? window.innerHeight : 720;

  return createPortal(
    <div className="red-laser-overlay" aria-hidden="true">
      <svg
        className="red-laser-svg"
        viewBox={`0 0 ${w} ${h}`}
        width={w}
        height={h}
        preserveAspectRatio="none"
      >
        <defs>
          <filter id="levy-laser-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <radialGradient id="levy-laser-impact" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="1" />
            <stop offset="32%" stopColor="#FF3B30" stopOpacity="0.95" />
            <stop offset="68%" stopColor="#C40000" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#900000" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Dış Kırmızı Lazer Işınları */}
        <g filter="url(#levy-laser-glow)" className="red-laser-beams">
          <line
            x1={leftEye.x}
            y1={leftEye.y}
            x2={target.x}
            y2={target.y}
            stroke="#FF1717"
            strokeWidth="12"
            strokeLinecap="round"
            opacity="0.88"
          />
          <line
            x1={rightEye.x}
            y1={rightEye.y}
            x2={target.x}
            y2={target.y}
            stroke="#FF1717"
            strokeWidth="12"
            strokeLinecap="round"
            opacity="0.88"
          />

          {/* Beyaz-Kızıl Sıcak Çekirdek Işınları */}
          <line
            x1={leftEye.x}
            y1={leftEye.y}
            x2={target.x}
            y2={target.y}
            stroke="#FFF4F4"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <line
            x1={rightEye.x}
            y1={rightEye.y}
            x2={target.x}
            y2={target.y}
            stroke="#FFF4F4"
            strokeWidth="4.2"
            strokeLinecap="round"
          />

          {/* Göz Çıkış Parlamaları */}
          <circle cx={leftEye.x} cy={leftEye.y} r="9" fill="#FF2B2B" />
          <circle cx={leftEye.x} cy={leftEye.y} r="4" fill="#FFFFFF" />
          <circle cx={rightEye.x} cy={rightEye.y} r="9" fill="#FF2B2B" />
          <circle cx={rightEye.x} cy={rightEye.y} r="4" fill="#FFFFFF" />
        </g>

        {/* Hedef Taş Üzerinde Buharlaşma Patlaması */}
        <g className="red-laser-impact">
          <circle
            cx={target.x}
            cy={target.y}
            r="46"
            fill="url(#levy-laser-impact)"
          />
          <circle
            cx={target.x}
            cy={target.y}
            r="26"
            fill="none"
            stroke="#FF4D4D"
            strokeWidth="3.5"
          />
          <line
            x1={target.x - 34}
            y1={target.y - 24}
            x2={target.x + 34}
            y2={target.y + 24}
            stroke="#FFD6D6"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <line
            x1={target.x + 30}
            y1={target.y - 28}
            x2={target.x - 30}
            y2={target.y + 28}
            stroke="#FF4D4D"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>
      </svg>
    </div>,
    document.body
  );
}
