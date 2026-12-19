import type { DemonBotMood } from '../engine/demonBotTaunts';
import type { DemonBotPlayStyle } from '../engine/demonBotBrain';
import { DemonBotAvatar } from './DemonBotAvatar';

export interface DemonBotCardProps {
  mood: DemonBotMood;
  tauntText: string;
  playStyle: DemonBotPlayStyle;
  thinking: boolean;
  initializing?: boolean;
  telemetryBadge: string;
  searchDepth?: number | null;
}

const STYLE_LABELS: Record<DemonBotPlayStyle, string> = {
  cat_and_mouse: 'Cat & Mouse',
  ruthless: 'Ruthless Mate',
};

export function DemonBotCard({
  mood,
  tauntText,
  playStyle,
  thinking,
  initializing = false,
  telemetryBadge,
  searchDepth,
}: DemonBotCardProps) {
  const statusLabel = initializing
    ? 'Waking up...'
    : thinking
      ? 'Calculating...'
      : 'Ready';

  return (
    <div
      className={`demon-bot-card mood-${mood}${thinking ? ' is-thinking' : ''}`}
      data-mood={mood}
    >
      {/* Left: 200 Elo Demon SVG Avatar + 200 ELO badge */}
      <div className="demon-bot-avatar-col">
        <div className="demon-bot-avatar-frame">
          <DemonBotAvatar mood={mood} size={74} />
          <span className="demon-bot-elo-badge" aria-label="200 ELO">
            200 ELO
          </span>
        </div>
        <span className="demon-bot-name-tag">200 Elo Demon</span>
      </div>

      {/* Right: Speech bubble + thinking status + playstyle & engine telemetry */}
      <div className="demon-bot-bubble">
        <div className="demon-bot-bubble-top">
          <strong className="demon-bot-title">200 Elo Demon</strong>
          <span
            className={`demon-bot-status-pill${thinking ? ' is-active' : ''}`}
          >
            {statusLabel}
          </span>
        </div>

        <div
          className="demon-bot-speech"
          aria-live="polite"
          aria-atomic="true"
        >
          <p className="demon-bot-taunt-text">{tauntText}</p>
        </div>

        <div className="demon-bot-meta-row">
          <span
            className="demon-bot-style-badge"
            title="Active playstyle (locked during an ongoing match)"
          >
            {STYLE_LABELS[playStyle]}
          </span>
          <span
            className="demon-bot-telemetry-badge"
            title="Active Stockfish 19 WASM runtime profile"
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
