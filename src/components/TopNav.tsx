import type { BoardThemeId, TimeCategory } from '../types/chess';
import type { UserProfile } from '../services/userStore';

interface TopNavProps {
  activeView: 'play' | 'puzzles';
  user: UserProfile | null;
  activeRatingCategory: TimeCategory;
  boardTheme: BoardThemeId;
  showCoordinates: boolean;
  soundEnabled: boolean;
  onSelectView: (view: 'play' | 'puzzles') => void;
  onOpenPgn: () => void;
  onOpenChessCom: () => void;
  onOpenAccount: () => void;
  onChangeBoardTheme: (theme: BoardThemeId) => void;
  onToggleCoordinates: () => void;
  onToggleSound: () => void;
  onFlipBoard: () => void;
}

const BOARD_THEMES: ReadonlyArray<{ id: BoardThemeId; label: string }> = [
  { id: 'classic', label: 'Yeşil' },
  { id: 'wood', label: 'Ahşap' },
  { id: 'ocean', label: 'Okyanus' },
  { id: 'tournament', label: 'Turnuva' },
];

export function TopNav({
  activeView,
  user,
  activeRatingCategory,
  boardTheme,
  showCoordinates,
  soundEnabled,
  onSelectView,
  onOpenPgn,
  onOpenChessCom,
  onOpenAccount,
  onChangeBoardTheme,
  onToggleCoordinates,
  onToggleSound,
  onFlipBoard,
}: TopNavProps) {
  const nextThemeIndex =
    (BOARD_THEMES.findIndex((t) => t.id === boardTheme) + 1) %
    BOARD_THEMES.length;
  const currentThemeLabel =
    BOARD_THEMES.find((t) => t.id === boardTheme)?.label ?? 'Yeşil';

  return (
    <nav className="top-nav" aria-label="Ana gezinme">
      <div className="top-nav-left">
        <span className="brand-mark" aria-hidden="true">
          ♚
        </span>
        <span className="brand-name">Satranç</span>

        <div className="nav-pill-group" role="group" aria-label="Bölümler">
          <button
            type="button"
            className={`nav-btn${activeView === 'play' ? ' active' : ''}`}
            aria-pressed={activeView === 'play'}
            onClick={() => onSelectView('play')}
          >
            Oyna
          </button>
          <button
            type="button"
            className={`nav-btn${activeView === 'puzzles' ? ' active' : ''}`}
            aria-pressed={activeView === 'puzzles'}
            onClick={() => onSelectView('puzzles')}
          >
            Bulmacalar
          </button>
          <button
            type="button"
            className="nav-btn"
            onClick={onOpenPgn}
          >
            PGN Yükle
          </button>
          <button
            type="button"
            className="nav-btn"
            onClick={onOpenChessCom}
          >
            Chess.com
          </button>
        </div>
      </div>

      <div className="top-nav-right">
        <button
          type="button"
          className="icon-btn"
          onClick={() => onChangeBoardTheme(BOARD_THEMES[nextThemeIndex].id)}
          title={`Tahta teması: ${currentThemeLabel} (değiştirmek için tıkla)`}
          aria-label={`Tahta teması ${currentThemeLabel}`}
        >
          <span className={`theme-swatch theme-${boardTheme}`} aria-hidden="true" />
        </button>

        <button
          type="button"
          className={`icon-btn${showCoordinates ? ' active' : ''}`}
          aria-pressed={showCoordinates}
          onClick={onToggleCoordinates}
          title={showCoordinates ? 'Koordinatları gizle' : 'Koordinatları göster'}
          aria-label="Tahta koordinatları"
        >
          <span className="coord-icon-text" aria-hidden="true">
            a1
          </span>
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onFlipBoard}
          title="Tahtayı çevir (F)"
          aria-label="Tahtayı çevir"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="15"
            height="15"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="17 1 21 5 17 9" />
            <path d="M3 11V9a4 4 0 0 1 4-4h14" />
            <polyline points="7 23 3 19 7 15" />
            <path d="M21 13v2a4 4 0 0 1-4 4H3" />
          </svg>
        </button>

        <button
          type="button"
          className={`icon-btn sound-toggle${soundEnabled ? ' active' : ''}`}
          aria-label="Taş ses efektleri"
          aria-pressed={soundEnabled}
          onClick={onToggleSound}
          title={soundEnabled ? 'Sesi kapat' : 'Sesi aç'}
        >
          {soundEnabled ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <line x1="23" y1="9" x2="17" y2="15" />
              <line x1="17" y1="9" x2="23" y2="15" />
            </svg>
          )}
        </button>

        <button
          type="button"
          className={`user-pill-btn${user ? ' signed-in' : ''}`}
          onClick={onOpenAccount}
        >
          {user ? (
            <>
              <span
                className="user-avatar-xs"
                style={{ backgroundColor: user.avatarColor }}
                aria-hidden="true"
              >
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
              <span className="user-pill-name">{user.displayName}</span>
              <span className="user-pill-elo">
                {user.ratings[activeRatingCategory]}
              </span>
            </>
          ) : (
            <span>Giriş Yap</span>
          )}
        </button>
      </div>
    </nav>
  );
}
