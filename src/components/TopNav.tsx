import type {
  BoardThemeId,
  ColorSchemePreference,
  TimeCategory,
} from '../types/chess';
import type { UserProfile } from '../services/userStore';
import {
  ArchiveIcon,
  AutoThemeIcon,
  BrandLogoIcon,
  FlipIcon,
  MoonIcon,
  PgnIcon,
  PlayIcon,
  PuzzleIcon,
  ReviewIcon,
  SettingsIcon,
  SoundOffIcon,
  SoundOnIcon,
  SunIcon,
  UserIcon,
} from './Icons';

export type AppView = 'hub' | 'play' | 'puzzles';

interface TopNavProps {
  activeView: AppView;
  user: UserProfile | null;
  activeRatingCategory: TimeCategory;
  boardTheme: BoardThemeId;
  colorScheme: ColorSchemePreference;
  systemScheme: 'light' | 'dark';
  showCoordinates: boolean;
  soundEnabled: boolean;
  onSelectView: (view: AppView) => void;
  onOpenPgn: () => void;
  onOpenChessCom: () => void;
  onOpenSettings: () => void;
  onOpenAccount: () => void;
  onChangeBoardTheme: (theme: BoardThemeId) => void;
  onChangeColorScheme: (scheme: ColorSchemePreference) => void;
  onToggleCoordinates: () => void;
  onToggleSound: () => void;
  onFlipBoard: () => void;
}

import { SITE_NAME } from '../config/site';

const BOARD_THEMES: ReadonlyArray<{ id: BoardThemeId; label: string }> = [
  { id: 'midnight', label: 'Midnight' },
  { id: 'emerald', label: 'Emerald' },
  { id: 'amber', label: 'Amber' },
  { id: 'wood', label: 'Walnut' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'slate', label: 'Obsidian' },
];

export function TopNav({
  activeView,
  user,
  activeRatingCategory,
  boardTheme,
  colorScheme,
  systemScheme,
  showCoordinates,
  soundEnabled,
  onSelectView,
  onOpenPgn,
  onOpenChessCom,
  onOpenSettings,
  onOpenAccount,
  onChangeBoardTheme,
  onChangeColorScheme,
  onToggleCoordinates,
  onToggleSound,
  onFlipBoard,
}: TopNavProps) {
  const nextThemeIndex =
    (BOARD_THEMES.findIndex((t) => t.id === boardTheme) + 1) %
    BOARD_THEMES.length;
  const currentThemeLabel =
    BOARD_THEMES.find((t) => t.id === boardTheme)?.label ?? 'Midnight';

  const autoLabel =
    systemScheme === 'dark' ? 'Auto (Dark active)' : 'Auto (Light active)';

  return (
    <nav className="app-rail" aria-label="Main navigation">
      <div className="rail-top">
        <button
          type="button"
          className="brand-btn"
          onClick={() => onSelectView('hub')}
          aria-label={`${SITE_NAME} Home Hub`}
        >
          <span className="brand-mark">
            <BrandLogoIcon size={24} />
          </span>
          <span className="brand-name">{SITE_NAME}</span>
        </button>

        <div className="rail-nav-group" role="group" aria-label="Sections">
          <button
            type="button"
            className={`rail-nav-btn${activeView === 'hub' ? ' active' : ''}`}
            aria-pressed={activeView === 'hub'}
            onClick={() => onSelectView('hub')}
            title="Home Hub (Roast & Bots)"
          >
            <ReviewIcon size={17} />
            <span className="rail-nav-label">Hub</span>
          </button>

          <button
            type="button"
            className={`rail-nav-btn${activeView === 'play' ? ' active' : ''}`}
            aria-pressed={activeView === 'play'}
            onClick={() => onSelectView('play')}
            title="Chess Board"
          >
            <PlayIcon size={17} />
            <span className="rail-nav-label">Board</span>
          </button>

          <button
            type="button"
            className={`rail-nav-btn${activeView === 'puzzles' ? ' active' : ''}`}
            aria-pressed={activeView === 'puzzles'}
            onClick={() => onSelectView('puzzles')}
            title="Tactical Puzzles"
          >
            <PuzzleIcon size={17} />
            <span className="rail-nav-label">Puzzles</span>
          </button>

          <button
            type="button"
            className="rail-nav-btn"
            onClick={onOpenPgn}
            title="Import / Export PGN & FEN"
          >
            <PgnIcon size={17} />
            <span className="rail-nav-label">PGN</span>
          </button>

          <button
            type="button"
            className="rail-nav-btn"
            onClick={onOpenChessCom}
            title="Chess.com Profile & Match Autopsy"
          >
            <ArchiveIcon size={17} />
            <span className="rail-nav-label">Chess.com</span>
          </button>

          <button
            type="button"
            className="rail-nav-btn"
            onClick={onOpenSettings}
            title="Settings (Board, Piece Style, Gameplay, Sound)"
            aria-label="Settings"
          >
            <SettingsIcon size={17} />
            <span className="rail-nav-label">Settings</span>
          </button>
        </div>
      </div>

      <div className="rail-bottom">
        {/* Light / Auto / Dark Theme Switcher */}
        <div
          className="scheme-switcher"
          role="group"
          aria-label="Color theme"
        >
          <button
            type="button"
            className={`scheme-btn${colorScheme === 'light' ? ' active' : ''}`}
            aria-pressed={colorScheme === 'light'}
            onClick={() => onChangeColorScheme('light')}
            title="Light theme"
            aria-label="Light theme"
          >
            <SunIcon size={14} />
          </button>
          <button
            type="button"
            className={`scheme-btn${colorScheme === 'auto' ? ' active' : ''}`}
            aria-pressed={colorScheme === 'auto'}
            onClick={() => onChangeColorScheme('auto')}
            title={autoLabel}
            aria-label={autoLabel}
          >
            <AutoThemeIcon size={14} />
          </button>
          <button
            type="button"
            className={`scheme-btn${colorScheme === 'dark' ? ' active' : ''}`}
            aria-pressed={colorScheme === 'dark'}
            onClick={() => onChangeColorScheme('dark')}
            title="Dark theme"
            aria-label="Dark theme"
          >
            <MoonIcon size={14} />
          </button>
        </div>

        <div className="rail-tools-grid" role="group" aria-label="Board tools">
          <button
            type="button"
            className="icon-btn"
            onClick={() => onChangeBoardTheme(BOARD_THEMES[nextThemeIndex].id)}
            title={`Board theme: ${currentThemeLabel} (click to cycle)`}
            aria-label={`Board theme ${currentThemeLabel}`}
          >
            <span
              className={`theme-swatch theme-${boardTheme}`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            className={`icon-btn rail-coord-btn${showCoordinates ? ' active' : ''}`}
            aria-pressed={showCoordinates}
            onClick={onToggleCoordinates}
            title={
              showCoordinates ? 'Hide coordinates' : 'Show coordinates'
            }
            aria-label="Board coordinates"
          >
            <span className="coord-icon-text" aria-hidden="true">
              a1
            </span>
          </button>

          <button
            type="button"
            className="icon-btn rail-flip-btn"
            onClick={onFlipBoard}
            title="Flip board (F)"
            aria-label="Flip board"
          >
            <FlipIcon size={15} />
          </button>

          <button
            type="button"
            className={`icon-btn sound-toggle${soundEnabled ? ' active' : ''}`}
            aria-label="Sound effects"
            aria-pressed={soundEnabled}
            onClick={onToggleSound}
            title={soundEnabled ? 'Mute sound' : 'Unmute sound'}
          >
            {soundEnabled ? (
              <SoundOnIcon size={15} />
            ) : (
              <SoundOffIcon size={15} />
            )}
          </button>
        </div>

        <button
          type="button"
          className={`user-pill-btn${user ? ' signed-in' : ''}`}
          onClick={onOpenAccount}
          title={user ? `${user.displayName}'s profile` : 'Sign In or Sign Up'}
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
              <span className="user-pill-meta">
                <span className="user-pill-name">{user.displayName}</span>
                <span className="user-pill-elo">
                  {user.ratings[activeRatingCategory]}
                </span>
              </span>
            </>
          ) : (
            <>
              <UserIcon size={15} />
              <span className="user-pill-signin">Sign In</span>
            </>
          )}
        </button>
      </div>
    </nav>
  );
}
