import type {
  AnimationSpeed,
  AppSettings,
  BoardThemeId,
  ColorSchemePreference,
  PieceStyleId,
} from '../types/chess';
import { DEFAULT_APP_SETTINGS } from '../services/settingsStore';
import { ModalDialog } from './ModalDialog';
import { PieceIcon } from './PieceIcon';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  colorScheme: ColorSchemePreference;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  onChangeColorScheme: (scheme: ColorSchemePreference) => void;
}

const BOARD_THEME_OPTIONS: ReadonlyArray<{
  id: BoardThemeId;
  label: string;
  light: string;
  dark: string;
}> = [
  { id: 'midnight', label: 'Midnight', light: '#cbd5e1', dark: '#39466a' },
  { id: 'emerald', label: 'Emerald', light: '#d8ece6', dark: '#2d6a64' },
  { id: 'amber', label: 'Amber', light: '#f2e4c7', dark: '#c1863a' },
  { id: 'wood', label: 'Walnut', light: '#ecd9b9', dark: '#9c6844' },
  { id: 'ocean', label: 'Ocean', light: '#dbe6f0', dark: '#3f6282' },
  { id: 'slate', label: 'Obsidian', light: '#d8dde6', dark: '#4d576b' },
];

const PIECE_STYLE_OPTIONS: ReadonlyArray<{
  id: PieceStyleId;
  label: string;
  desc: string;
}> = [
  { id: 'neo', label: 'Neo', desc: 'Clean modern' },
  { id: 'classic', label: 'Classic', desc: 'Tournament lines' },
  { id: 'wood', label: 'Carved', desc: 'Warm timber' },
  { id: 'high-contrast', label: 'High Contrast', desc: 'Crisp monochrome' },
];

const ANIMATION_SPEED_OPTIONS: ReadonlyArray<{
  id: AnimationSpeed;
  label: string;
}> = [
  { id: 'off', label: 'Off' },
  { id: 'fast', label: 'Fast' },
  { id: 'normal', label: 'Normal' },
];

const COLOR_SCHEME_OPTIONS: ReadonlyArray<{
  id: ColorSchemePreference;
  label: string;
}> = [
  { id: 'dark', label: 'Dark' },
  { id: 'auto', label: 'System' },
  { id: 'light', label: 'Light' },
];

function SettingsSwitchRow({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label htmlFor={id} className="settings-toggle-row">
      <span className="settings-toggle-text">
        <span className="settings-toggle-label">{label}</span>
        {description && (
          <span className="settings-toggle-desc">{description}</span>
        )}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="settings-switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        {...({ switch: '' } as Record<string, string>)}
      />
    </label>
  );
}

export function SettingsModal({
  open,
  settings,
  colorScheme,
  onClose,
  onUpdateSettings,
  onResetSettings,
  onChangeColorScheme,
}: SettingsModalProps) {
  const isDefault =
    settings.boardTheme === DEFAULT_APP_SETTINGS.boardTheme &&
    settings.pieceStyle === DEFAULT_APP_SETTINGS.pieceStyle &&
    settings.showCoordinates === DEFAULT_APP_SETTINGS.showCoordinates &&
    settings.showLegalMoves === DEFAULT_APP_SETTINGS.showLegalMoves &&
    settings.highlightLastMove === DEFAULT_APP_SETTINGS.highlightLastMove &&
    settings.animationSpeed === DEFAULT_APP_SETTINGS.animationSpeed &&
    settings.autoQueenPromotion === DEFAULT_APP_SETTINGS.autoQueenPromotion &&
    settings.soundEnabled === DEFAULT_APP_SETTINGS.soundEnabled;

  return (
    <ModalDialog open={open} title="Settings" size="md" onClose={onClose}>
      <div className="modal-stack settings-modal-body">
        {/* Live Mini Board Preview */}
        <div
          className="settings-preview-card"
          data-board-theme={settings.boardTheme}
        >
          <div className="settings-mini-board" aria-hidden="true">
            <div
              className={`settings-mini-sq${settings.highlightLastMove ? ' is-last' : ''}`}
            >
              {settings.showCoordinates && (
                <span className="settings-mini-coord-rank">4</span>
              )}
              <div className="settings-mini-piece">
                <PieceIcon
                  type="n"
                  color="b"
                  pieceStyle={settings.pieceStyle}
                />
              </div>
            </div>
            <div className="settings-mini-sq dark">
              {settings.showLegalMoves && <span className="legal-dot" />}
            </div>
            <div className="settings-mini-sq dark">
              {settings.showCoordinates && (
                <span className="settings-mini-coord-rank">3</span>
              )}
              {settings.showLegalMoves && (
                <span className="legal-capture-ring" />
              )}
              <div className="settings-mini-piece">
                <PieceIcon
                  type="p"
                  color="b"
                  pieceStyle={settings.pieceStyle}
                />
              </div>
              {settings.showCoordinates && (
                <span className="settings-mini-coord-file">d</span>
              )}
            </div>
            <div
              className={`settings-mini-sq${settings.highlightLastMove ? ' is-last' : ''}`}
            >
              <div className="settings-mini-piece">
                <PieceIcon
                  type="q"
                  color="w"
                  pieceStyle={settings.pieceStyle}
                />
              </div>
              {settings.showCoordinates && (
                <span className="settings-mini-coord-file">e</span>
              )}
            </div>
          </div>

          <div className="settings-preview-meta">
            <div className="settings-preview-title">Live Board Preview</div>
            <p className="settings-preview-sub">
              Changes apply immediately and are saved locally in your browser.
            </p>
          </div>
        </div>

        {/* Section 1: Board & Appearance */}
        <section className="settings-section" aria-label="Board and Appearance">
          <h3 className="settings-section-title">Board &amp; Appearance</h3>

          <div className="settings-group">
            <span className="settings-field-label">Board Theme</span>
            <div
              className="settings-theme-grid"
              role="radiogroup"
              aria-label="Board theme"
            >
              {BOARD_THEME_OPTIONS.map((t) => {
                const active = settings.boardTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`settings-theme-card${active ? ' active' : ''}`}
                    onClick={() => onUpdateSettings({ boardTheme: t.id })}
                  >
                    <span
                      className="settings-theme-preview"
                      aria-hidden="true"
                    >
                      <span style={{ background: t.light }} />
                      <span style={{ background: t.dark }} />
                      <span style={{ background: t.dark }} />
                      <span style={{ background: t.light }} />
                    </span>
                    <span className="settings-theme-name">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="settings-group">
            <span className="settings-field-label">Piece Style</span>
            <div
              className="settings-piece-grid"
              role="radiogroup"
              aria-label="Piece style"
            >
              {PIECE_STYLE_OPTIONS.map((p) => {
                const active = settings.pieceStyle === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`settings-piece-card${active ? ' active' : ''}`}
                    onClick={() => onUpdateSettings({ pieceStyle: p.id })}
                  >
                    <span className="settings-piece-icons" aria-hidden="true">
                      <span className="settings-piece-sample">
                        <PieceIcon type="n" color="w" pieceStyle={p.id} />
                      </span>
                      <span className="settings-piece-sample">
                        <PieceIcon type="k" color="b" pieceStyle={p.id} />
                      </span>
                    </span>
                    <span className="settings-piece-name">{p.label}</span>
                    <span className="settings-piece-desc">{p.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="settings-group">
            <span className="settings-field-label">Interface Theme</span>
            <div
              className="settings-segmented"
              role="radiogroup"
              aria-label="Interface theme"
            >
              {COLOR_SCHEME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={colorScheme === opt.id}
                  className={`settings-seg-btn${colorScheme === opt.id ? ' active' : ''}`}
                  onClick={() => onChangeColorScheme(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-switches">
            <SettingsSwitchRow
              id="setting-show-coords"
              label="Show Board Coordinates (a–h / 1–8)"
              description="Display file and rank notation along the board edges"
              checked={settings.showCoordinates}
              onChange={(showCoordinates) =>
                onUpdateSettings({ showCoordinates })
              }
            />
            <SettingsSwitchRow
              id="setting-show-legal"
              label="Show Legal Move Markers"
              description="Highlight legal target squares for selected or dragged pieces"
              checked={settings.showLegalMoves}
              onChange={(showLegalMoves) =>
                onUpdateSettings({ showLegalMoves })
              }
            />
            <SettingsSwitchRow
              id="setting-highlight-last"
              label="Highlight Last Move"
              description="Tint the origin and destination squares of the previous move"
              checked={settings.highlightLastMove}
              onChange={(highlightLastMove) =>
                onUpdateSettings({ highlightLastMove })
              }
            />
          </div>
        </section>

        {/* Section 2: Gameplay & Audio */}
        <section className="settings-section" aria-label="Gameplay and Audio">
          <h3 className="settings-section-title">Gameplay &amp; Audio</h3>

          <div className="settings-group">
            <span className="settings-field-label">Move Animation Speed</span>
            <div
              className="settings-segmented"
              role="radiogroup"
              aria-label="Move animation speed"
            >
              {ANIMATION_SPEED_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={settings.animationSpeed === opt.id}
                  className={`settings-seg-btn${settings.animationSpeed === opt.id ? ' active' : ''}`}
                  onClick={() => onUpdateSettings({ animationSpeed: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-switches">
            <SettingsSwitchRow
              id="setting-auto-queen"
              label="Auto-Promote Pawns to Queen"
              description="Skip the promotion dialog and promote immediately to a Queen"
              checked={settings.autoQueenPromotion}
              onChange={(autoQueenPromotion) =>
                onUpdateSettings({ autoQueenPromotion })
              }
            />
            <SettingsSwitchRow
              id="setting-sound-enabled"
              label="Sound Effects"
              description="Move, capture, castle, check, and game-over audio cues"
              checked={settings.soundEnabled}
              onChange={(soundEnabled) => onUpdateSettings({ soundEnabled })}
            />
          </div>
        </section>

        <div className="settings-footer">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={isDefault}
            onClick={onResetSettings}
          >
            Reset to Defaults
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
