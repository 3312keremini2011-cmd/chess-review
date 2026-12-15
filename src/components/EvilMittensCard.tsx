import type { EvilMittensMood } from '../engine/evilMittensTaunts';
import type { EvilMittensPlayStyle } from '../engine/evilMittensBrain';
import { EvilMittensAvatar } from './EvilMittensAvatar';

export interface EvilMittensCardProps {
  mood: EvilMittensMood;
  tauntText: string;
  playStyle: EvilMittensPlayStyle;
  thinking: boolean;
  initializing?: boolean;
  telemetryBadge: string;
  searchDepth?: number | null;
}

const STYLE_LABELS: Record<EvilMittensPlayStyle, string> = {
  cat_and_mouse: 'Kedi-Fare',
  ruthless: 'Acımasız Hızlı Mat',
};

export function EvilMittensCard({
  mood,
  tauntText,
  playStyle,
  thinking,
  initializing = false,
  telemetryBadge,
  searchDepth,
}: EvilMittensCardProps) {
  const statusLabel = initializing
    ? 'Hazırlanıyor...'
    : thinking
      ? 'Düşünüyor...'
      : 'Hazır';

  return (
    <div
      className={`evil-mittens-card mood-${mood}${thinking ? ' is-thinking' : ''}`}
      data-mood={mood}
    >
      {/* Sol: Evil Mittens Placeholder SVG Avatar + İsim + 1 ELO rozeti */}
      <div className="evil-mittens-avatar-col">
        <div className="evil-mittens-avatar-frame">
          <EvilMittensAvatar mood={mood} size={74} />
          <span className="evil-mittens-elo-badge" aria-label="1 ELO">
            1 ELO
          </span>
        </div>
        <span className="evil-mittens-name-tag">Evil Mittens</span>
      </div>

      {/* Sağ: Konuşma balonu + düşünme durumu + salt okunur tarz ve motor telemetri satırı */}
      <div className="evil-mittens-bubble">
        <div className="evil-mittens-bubble-top">
          <strong className="evil-mittens-title">Evil Mittens</strong>
          <span
            className={`evil-mittens-status-pill${thinking ? ' is-active' : ''}`}
          >
            {statusLabel}
          </span>
        </div>

        <div
          className="evil-mittens-speech"
          aria-live="polite"
          aria-atomic="true"
        >
          <p className="evil-mittens-taunt-text">{tauntText}</p>
        </div>

        <div className="evil-mittens-meta-row">
          <span
            className="evil-mittens-style-badge"
            title="Aktif oyun tarzı (maç sırasında değiştirilemez)"
          >
            {STYLE_LABELS[playStyle]}
          </span>
          <span
            className="evil-mittens-telemetry-badge"
            title="Aktif Stockfish 19 WASM çalışma profili"
          >
            {telemetryBadge}
            {typeof searchDepth === 'number' && searchDepth > 0
              ? ` · D${searchDepth}`
              : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
