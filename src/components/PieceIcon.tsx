import type { PieceColor, PieceType } from '../types/chess';

interface PieceIconProps {
  type: PieceType;
  color: PieceColor;
  className?: string;
}

/**
 * Chess.com Neo / Classic estetiğinde sade, yüksek okunurluklu ve göz yormayan
 * yerel vektör satranç taşları (harici görsel bağımlılığı yoktur).
 */
export function PieceIcon({ type, color, className }: PieceIconProps) {
  const isWhite = color === 'w';
  const fill = isWhite ? '#f4f4f6' : '#23272e';
  const stroke = isWhite ? '#1f2328' : '#a1a1aa';
  const accent = isWhite ? '#1f2328' : '#a1a1aa';
  const outerWidth = isWhite ? 1.6 : 1.45;
  const accentWidth = isWhite ? 1.4 : 1.25;

  return (
    <svg
      viewBox="0 0 45 45"
      className={className}
      width="100%"
      height="100%"
      aria-hidden="true"
      focusable="false"
    >
      {type === 'p' && (
        <g
          fill={fill}
          stroke={stroke}
          strokeWidth={outerWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M22.5 9.5a5.1 5.1 0 1 0 3.2 9.08c1.55 1.15 2.4 2.75 2.4 4.52 0 1.45-.58 2.75-1.55 3.72 3.35 1.65 6.45 5.45 6.95 10.68a1.5 1.5 0 0 1-1.5 1.5h-19a1.5 1.5 0 0 1-1.5-1.5c.5-5.23 3.6-9.03 6.95-10.68-.97-.97-1.55-2.27-1.55-3.72 0-1.77.85-3.37 2.4-4.52a5.1 5.1 0 0 0 3.2-9.08z" />
          <path
            d="M17.2 26.8h10.6"
            fill="none"
            stroke={accent}
            strokeWidth={accentWidth}
          />
        </g>
      )}

      {type === 'r' && (
        <g
          fill={fill}
          stroke={stroke}
          strokeWidth={outerWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M11.5 9.5h4.2v3h4.5v-3h4.6v3h4.5v-3h4.2v6.2l-2.8 2.6v12.2l2.8 2.5v2.2h1.5v3.3H10v-3.3h1.5V33l2.8-2.5V18.3l-2.8-2.6V9.5z" />
          <path
            d="M14.3 18.3h16.4M12.2 35.2h20.6"
            fill="none"
            stroke={accent}
            strokeWidth={accentWidth}
          />
        </g>
      )}

      {type === 'n' && (
        <g
          fill={fill}
          stroke={stroke}
          strokeWidth={outerWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M21 9.2c6.8.7 13.6 6.2 14.3 18.6.2 3.3-.2 6-.7 7.4H35.5v3.3H10.5v-3.3h1.8c.4-3.7 2.9-6.9 6.6-8.7l1.8-.9-2.8 1.9c-2 1.4-4.2 1.9-5.8 1.2-1.2-.5-1.8-1.7-1.4-3.1.5-1.9 2.3-4.6 4.7-7.7l1.3-1.7-.7-2.6c-.2-.7.2-1.3.9-1.2 1.2.2 2.3 1.1 3 2.1l1.1-5.3z" />
          <circle cx="17.6" cy="17.2" r="1.25" fill={accent} stroke="none" />
          <path
            d="M12.3 35.2h21.4"
            fill="none"
            stroke={accent}
            strokeWidth={accentWidth}
          />
        </g>
      )}

      {type === 'b' && (
        <g
          fill={fill}
          stroke={stroke}
          strokeWidth={outerWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="22.5" cy="8.6" r="2.2" />
          <path d="M22.5 11.2c-6.8 2.9-9.1 9.6-6.2 15.1.8 1.5 1.8 2.5 2.4 3.2-.9.9-1.6 2-1.9 3.3h-4.3l-2 2.4V38.5h24v-3.3l-2-2.4h-4.3c-.3-1.3-1-2.4-1.9-3.3.6-.7 1.6-1.7 2.4-3.2 2.9-5.5.6-12.2-6.2-15.1z" />
          <path
            d="M25.6 15.2l-5.6 5.6M16.8 29.5h11.4"
            fill="none"
            stroke={accent}
            strokeWidth={accentWidth}
          />
        </g>
      )}

      {type === 'q' && (
        <g
          fill={fill}
          stroke={stroke}
          strokeWidth={outerWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="7.8" cy="13.2" r="2" />
          <circle cx="14.6" cy="10.2" r="2" />
          <circle cx="22.5" cy="8.8" r="2.1" />
          <circle cx="30.4" cy="10.2" r="2" />
          <circle cx="37.2" cy="13.2" r="2" />
          <path d="M11.6 31.2 8.4 15.4l7.2 8.7-.9-11.7 5.7 11 2.1-12.4 2.1 12.4 5.7-11-.9 11.7 7.2-8.7-3.2 15.8c.6 1.2 1.1 2.5 1.1 4v3.3h-24v-3.3c0-1.5.5-2.8 1.1-4z" />
          <path
            d="M12.6 31.5c6-1.3 13.8-1.3 19.8 0M12 35.3h21"
            fill="none"
            stroke={accent}
            strokeWidth={accentWidth}
          />
        </g>
      )}

      {type === 'k' && (
        <g
          fill={fill}
          stroke={stroke}
          strokeWidth={outerWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path
            d="M22.5 6.2v6.6M19.4 9.1h6.2"
            fill="none"
            stroke={stroke}
            strokeWidth={outerWidth + 0.3}
          />
          <path d="M22.5 15.6c-1.8-2.4-5.2-3.4-8.3-2.1-3.8 1.6-5.2 6.3-3.1 10.6 1 2 2.4 3.6 3.4 4.8-.6 1.2-1 2.5-1 3.9v5.7h18v-5.7c0-1.4-.4-2.7-1-3.9 1-1.2 2.4-2.8 3.4-4.8 2.1-4.3.7-9-3.1-10.6-3.1-1.3-6.5-.3-8.3 2.1z" />
          <path
            d="M22.5 16.4v12.8M14 33c5.3-1.4 11.7-1.4 17 0"
            fill="none"
            stroke={accent}
            strokeWidth={accentWidth}
          />
        </g>
      )}
    </svg>
  );
}
