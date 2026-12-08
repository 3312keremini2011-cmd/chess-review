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
  SettingsIcon,
  SoundOffIcon,
  SoundOnIcon,
  SunIcon,
  UserIcon,
} from './Icons';

interface TopNavProps {
  activeView: 'play' | 'puzzles';
  user: UserProfile | null;
  activeRatingCategory: TimeCategory;
  boardTheme: BoardThemeId;
  colorScheme: ColorSchemePreference;
  systemScheme: 'light' | 'dark';
  showCoordinates: boolean;
  soundEnabled: boolean;
  onSelectView: (view: 'play' | 'puzzles') => void;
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

const BOARD_THEMES: ReadonlyArray<{ id: BoardThemeId; label: string }> = [
  { id: 'amber', label: 'Kehribar' },
  { id: 'classic', label: 'Yeşil' },
  { id: 'wood', label: 'Kahverengi' },
  { id: 'ocean', label: 'Mavi' },
  { id: 'tournament', label: 'Koyu Gri' },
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
    BOARD_THEMES.find((t) => t.id === boardTheme)?.label ?? 'Kehribar';

  const autoLabel =
    systemScheme === 'dark' ? 'Otomatik (Şu an Koyu)' : 'Otomatik (Şu an Açık)';

  return (
    <nav className="app-rail" aria-label="Ana gezinme">
      <div className="rail-top">
        <button
          type="button"
          className="brand-btn"
          onClick={() => onSelectView('play')}
          aria-label="Satranç Ana Sayfa"
        >
          <span className="brand-mark">
            <BrandLogoIcon size={24} />
          </span>
          <span className="brand-name">Satranç</span>
        </button>

        <div className="rail-nav-group" role="group" aria-label="Bölümler">
          <button
            type="button"
            className={`rail-nav-btn${activeView === 'play' ? ' active' : ''}`}
            aria-pressed={activeView === 'play'}
            onClick={() => onSelectView('play')}
            title="Oyna"
          >
            <PlayIcon size={17} />
            <span className="rail-nav-label">Oyna</span>
          </button>

          <button
            type="button"
            className={`rail-nav-btn${activeView === 'puzzles' ? ' active' : ''}`}
            aria-pressed={activeView === 'puzzles'}
            onClick={() => onSelectView('puzzles')}
            title="Taktik Bulmacalar"
          >
            <PuzzleIcon size={17} />
            <span className="rail-nav-label">Bulmacalar</span>
          </button>

          <button
            type="button"
            className="rail-nav-btn"
            onClick={onOpenPgn}
            title="PGN / FEN İçe ve Dışa Aktar"
          >
            <PgnIcon size={17} />
            <span className="rail-nav-label">PGN</span>
          </button>

          <button
            type="button"
            className="rail-nav-btn"
            onClick={onOpenChessCom}
            title="Chess.com Profil ve Maç Analizi"
          >
            <ArchiveIcon size={17} />
            <span className="rail-nav-label">Chess.com</span>
          </button>

          <button
            type="button"
            className="rail-nav-btn"
            onClick={onOpenSettings}
            title="Ayarlar (Tahta, Taş Stili, Oynanış, Ses)"
            aria-label="Ayarlar"
          >
            <SettingsIcon size={17} />
            <span className="rail-nav-label">Ayarlar</span>
          </button>
        </div>
      </div>

      <div className="rail-bottom">
        {/* Light / Auto / Dark Tema Seçici */}
        <div
          className="scheme-switcher"
          role="group"
          aria-label="Görünüm teması"
        >
          <button
            type="button"
            className={`scheme-btn${colorScheme === 'light' ? ' active' : ''}`}
            aria-pressed={colorScheme === 'light'}
            onClick={() => onChangeColorScheme('light')}
            title="Açık tema"
            aria-label="Açık tema"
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
            title="Koyu tema"
            aria-label="Koyu tema"
          >
            <MoonIcon size={14} />
          </button>
        </div>

        <div className="rail-tools-grid" role="group" aria-label="Tahta araçları">
          <button
            type="button"
            className="icon-btn"
            onClick={() => onChangeBoardTheme(BOARD_THEMES[nextThemeIndex].id)}
            title={`Tahta teması: ${currentThemeLabel} (değiştirmek için tıkla)`}
            aria-label={`Tahta teması ${currentThemeLabel}`}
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
              showCoordinates ? 'Koordinatları gizle' : 'Koordinatları göster'
            }
            aria-label="Tahta koordinatları"
          >
            <span className="coord-icon-text" aria-hidden="true">
              a1
            </span>
          </button>

          <button
            type="button"
            className="icon-btn rail-flip-btn"
            onClick={onFlipBoard}
            title="Tahtayı çevir (F)"
            aria-label="Tahtayı çevir"
          >
            <FlipIcon size={15} />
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
          title={user ? `${user.displayName} profili` : 'Giriş Yap veya Kayıt Ol'}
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
              <span className="user-pill-signin">Giriş Yap</span>
            </>
          )}
        </button>
      </div>
    </nav>
  );
}
