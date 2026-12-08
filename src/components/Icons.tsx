import type { MoveClassification } from '../types/review';
import type { PieceColor } from '../types/chess';

interface IconProps {
  size?: number;
  className?: string;
}

/** Özel çizim geometrik at + taç amblemi */
export function BrandLogoIcon({ size = 22, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 28 28"
      width={size}
      height={size}
      className={className}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="1.5"
        y="1.5"
        width="25"
        height="25"
        rx="6"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M9.2 21.5h10.2v-2.2H9.2v2.2Zm1.1-3.4h8.1c.2-2.7-.2-5.4-1.5-7.4-.9-1.4-2.3-2.5-4.3-2.9l.5-2.1-2 1.2-1.4-1-.4 2.1c-1.5 1.1-2.5 2.7-3 4.5-.3 1.1.3 2 1.3 2.1 1 .1 2-.5 3.1-1.4-.2 1.8-.9 3.5-.4 4.9Z"
        fill="currentColor"
      />
      <circle cx="12.1" cy="11.1" r="0.95" fill="var(--bg-rail, #191715)" />
    </svg>
  );
}

/** Oyna ikonu (2x2 satranç tahtası) */
export function PlayIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <rect x="3" y="3" width="9" height="9" fill="currentColor" stroke="none" opacity="0.28" />
      <rect x="12" y="12" width="9" height="9" fill="currentColor" stroke="none" opacity="0.28" />
      <line x1="12" y1="3" x2="12" y2="21" />
      <line x1="3" y1="12" x2="21" y2="12" />
    </svg>
  );
}

/** Taktik bulmaca ikonu (yapboz parçası) */
export function PuzzleIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9.5 4a2.2 2.2 0 1 1 4.4 0h3.1a2 2 0 0 1 2 2v3.1a2.2 2.2 0 1 1 0 4.4V17a2 2 0 0 1-2 2h-3.6a2.2 2.2 0 1 0-4.4 0H6a2 2 0 0 1-2-2v-3.5a2.2 2.2 0 1 1 0-4.4V6a2 2 0 0 1 2-2h3.5Z" />
    </svg>
  );
}

/** PGN / Notasyon ikonu */
export function PgnIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3h8l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <polyline points="14 3 14 8 19 8" />
      <line x1="8.5" y1="12.5" x2="15.5" y2="12.5" />
      <line x1="8.5" y1="16.5" x2="13.5" y2="16.5" />
    </svg>
  );
}

/** Chess.com arşiv / profil arama ikonu */
export function ArchiveIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <line x1="20" y1="20" x2="16.2" y2="16.2" />
      <path d="M8.5 11.5h5M11 9v5" />
    </svg>
  );
}

/** Tahtayı çevir ikonu */
export function FlipIcon({ size = 15, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="17 2 21 6 17 10" />
      <path d="M3 11V9a3 3 0 0 1 3-3h15" />
      <polyline points="7 22 3 18 7 14" />
      <path d="M21 13v2a3 3 0 0 1-3 3H3" />
    </svg>
  );
}

/** Ses açık */
export function SoundOnIcon({ size = 15, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.8 5.2a9.5 9.5 0 0 1 0 13.6" />
    </svg>
  );
}

/** Ses kapalı */
export function SoundOffIcon({ size = 15, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </svg>
  );
}

/** Açık tema (Güneş) */
export function SunIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4.2" />
      <line x1="12" y1="2.5" x2="12" y2="4.8" />
      <line x1="12" y1="19.2" x2="12" y2="21.5" />
      <line x1="4.9" y1="4.9" x2="6.5" y2="6.5" />
      <line x1="17.5" y1="17.5" x2="19.1" y2="19.1" />
      <line x1="2.5" y1="12" x2="4.8" y2="12" />
      <line x1="19.2" y1="12" x2="21.5" y2="12" />
      <line x1="4.9" y1="19.1" x2="6.5" y2="17.5" />
      <line x1="17.5" y1="6.5" x2="19.1" y2="4.9" />
    </svg>
  );
}

/** Koyu tema (Hilal) */
export function MoonIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.2 14.5A8.2 8.2 0 1 1 9.5 3.8a6.6 6.6 0 0 0 10.7 10.7Z" />
    </svg>
  );
}

/** Otomatik (Sistem) tema (yarım kontrast çemberi) */
export function AutoThemeIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5v17a8.5 8.5 0 0 0 0-17Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Kullanıcı profili */
export function UserIcon({ size = 15, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </svg>
  );
}

/** Açık kitap ikonu (ECO açılış şeridi & Teori rozeti) */
export function BookIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2.5 5.5A2.5 2.5 0 0 1 5 3h5.5a2.5 2.5 0 0 1 1.5.5 2.5 2.5 0 0 1 1.5-.5H19a2.5 2.5 0 0 1 2.5 2.5v13a1 1 0 0 1-1 1h-6.5a2 2 0 0 0-2 2 2 2 0 0 0-2-2H3.5a1 1 0 0 1-1-1v-13Z" />
      <line x1="12" y1="3.5" x2="12" y2="21.5" />
    </svg>
  );
}

/** Hamle gezinme okları */
export function FirstMoveIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="6" y1="5" x2="6" y2="19" />
      <polyline points="18 5 10 12 18 19" />
    </svg>
  );
}

export function PrevMoveIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="15 5 8 12 15 19" />
    </svg>
  );
}

export function NextMoveIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="9 5 16 12 9 19" />
    </svg>
  );
}

export function LastMoveIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="6 5 14 12 6 19" />
      <line x1="18" y1="5" x2="18" y2="19" />
    </svg>
  );
}

/** Geri Al (Undo) */
export function UndoIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="9 14 4 9 9 4" />
      <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
    </svg>
  );
}

/** İpucu (Ampul) */
export function HintIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 18h6" />
      <path d="M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.8 10.6c.7.6 1.2 1.4 1.3 2.4h5c.1-1 .6-1.8 1.3-2.4A6 6 0 0 0 12 3Z" />
    </svg>
  );
}

/** Pes Et (Bayrak) */
export function FlagIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 21V4" />
      <path d="M5 4h11l-2.5 4.5L16 13H5" />
    </svg>
  );
}

/** Yeni Oyun */
export function NewGameIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

/** Analiz / Game Review ikonu */
export function ReviewIcon({ size = 15, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 3v18h18" />
      <polyline points="7 15 11 10 14.5 13 20 6.5" />
      <circle cx="20" cy="6.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Kopyala & Onay ikonları */
export function CopyIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function CheckIcon({ size = 14, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

/** Kapat (X) */
export function CloseIcon({ size = 15, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

/** Sohbet balonu */
export function ChatIcon({ size = 13, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 14a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9Z" />
    </svg>
  );
}

/** Dış bağlantı oku */
export function ExternalLinkIcon({ size = 12, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 4h6v6" />
      <line x1="10" y1="14" x2="20" y2="4" />
      <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

/** Beyaz / Siyah taraf göstergesi (⬜ / ⬛ emojilerinin yerine özel çizim) */
export function SideSwatchIcon({
  color,
  size = 12,
  className,
}: {
  color: PieceColor;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 14 14"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect
        x="1.25"
        y="1.25"
        width="11.5"
        height="11.5"
        rx="2.6"
        fill={color === 'w' ? '#f5f1e8' : '#272420'}
        stroke={color === 'w' ? '#8c8376' : '#8c8376'}
        strokeWidth="1.2"
      />
    </svg>
  );
}

/**
 * 8 analiz rozetinin tamamı için özel çizilmiş vektör semboller
 * (emoji yerine tek tip, keskin Chess.com estetiğinde SVG ikonlar)
 */
export function BadgeIcon({
  classification,
  size = 13,
  className,
}: {
  classification: MoveClassification;
  size?: number;
  className?: string;
}) {
  switch (classification) {
    case 'brilliant':
      return (
        <svg
          viewBox="0 0 20 20"
          width={size}
          height={size}
          className={className}
          fill="currentColor"
          aria-hidden="true"
        >
          <rect x="4.5" y="3" width="3.1" height="9.2" rx="1.5" />
          <circle cx="6.05" cy="15.3" r="1.75" />
          <rect x="10.8" y="3" width="3.1" height="9.2" rx="1.5" />
          <circle cx="12.35" cy="15.3" r="1.75" />
          <path d="M16.8 2.2 17.5 4l1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z" />
        </svg>
      );

    case 'great':
      return (
        <svg
          viewBox="0 0 20 20"
          width={size}
          height={size}
          className={className}
          fill="currentColor"
          aria-hidden="true"
        >
          <rect x="8.3" y="2.8" width="3.4" height="9.6" rx="1.7" />
          <circle cx="10" cy="15.7" r="1.9" />
        </svg>
      );

    case 'best':
      return (
        <svg
          viewBox="0 0 20 20"
          width={size}
          height={size}
          className={className}
          fill="currentColor"
          aria-hidden="true"
        >
          <path d="M10 2.2 12.35 7l5.25.76-3.8 3.7.9 5.24L10 14.2 5.3 16.7l.9-5.24-3.8-3.7L7.65 7 10 2.2Z" />
        </svg>
      );

    case 'good':
      return (
        <svg
          viewBox="0 0 20 20"
          width={size}
          height={size}
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="4.2 10.5 8.2 14.5 16 6.2" />
        </svg>
      );

    case 'book':
      return (
        <svg
          viewBox="0 0 20 20"
          width={size}
          height={size}
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2.5 5.2A2 2 0 0 1 4.5 3.4H9a2 2 0 0 1 1 .3 2 2 0 0 1 1-.3h4.5a2 2 0 0 1 2 1.8v9.8a.9.9 0 0 1-.9.9h-4.8a1.8 1.8 0 0 0-1.8 1.5 1.8 1.8 0 0 0-1.8-1.5H3.4a.9.9 0 0 1-.9-.9V5.2Z" />
          <line x1="10" y1="3.8" x2="10" y2="17" />
        </svg>
      );

    case 'inaccuracy':
      return (
        <svg
          viewBox="0 0 22 20"
          width={size}
          height={size}
          className={className}
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4.5 6.8a3.1 3.1 0 0 1 5.9 1.2c0 1.6-1.8 2.1-2.4 3.1-.3.5-.3 1-.3 1.3"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="7.7" cy="15.8" r="1.45" fill="currentColor" />
          <rect x="14.2" y="3.3" width="2.9" height="9" rx="1.45" fill="currentColor" />
          <circle cx="15.65" cy="15.8" r="1.5" fill="currentColor" />
        </svg>
      );

    case 'mistake':
      return (
        <svg
          viewBox="0 0 20 20"
          width={size}
          height={size}
          className={className}
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6.4 6.8a3.6 3.6 0 0 1 6.9 1.3c0 1.9-2.2 2.4-2.9 3.6-.3.5-.4 1-.4 1.3"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx="10" cy="16.1" r="1.6" fill="currentColor" />
        </svg>
      );

    case 'blunder':
      return (
        <svg
          viewBox="0 0 24 20"
          width={size}
          height={size}
          className={className}
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3.6 6.8a3 3 0 0 1 5.7 1.1c0 1.5-1.8 2-2.4 3-.2.4-.3.9-.3 1.2"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="6.6" cy="15.6" r="1.45" fill="currentColor" />
          <path
            d="M13.6 6.8a3 3 0 0 1 5.7 1.1c0 1.5-1.8 2-2.4 3-.2.4-.3.9-.3 1.2"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="16.6" cy="15.6" r="1.45" fill="currentColor" />
        </svg>
      );
  }
}

/** 4 köşeli keskin geometrik yıldız (Brilliant parçacık efekti) */
export function DiamondSparkIcon({ size = 10, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M8 0.5 9.8 6.2 15.5 8 9.8 9.8 8 15.5 6.2 9.8 0.5 8 6.2 6.2 8 0.5Z" />
    </svg>
  );
}

/** Ayarlar (Dişli) ikonu */
export function SettingsIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  );
}

/** Toplu Analiz (Çoklu Katman + Grafik) ikonu */
export function BatchAnalyzeIcon({ size = 15, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="14" height="14" rx="2" />
      <path d="M7 13l2.5-3 2.3 2 2.7-3.5" />
      <path d="M9 20h10a2 2 0 0 0 2-2V8" />
    </svg>
  );
}

/** Durdur (Kare) ikonu */
export function StopIcon({ size = 13, className }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="10" height="10" rx="2" />
    </svg>
  );
}
