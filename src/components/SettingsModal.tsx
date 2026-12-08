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
  { id: 'amber', label: 'Kehribar', light: '#f2e4c7', dark: '#c1863a' },
  { id: 'classic', label: 'Yeşil', light: '#eeeed2', dark: '#769656' },
  { id: 'wood', label: 'Kahverengi', light: '#ecd9b9', dark: '#a6744c' },
  { id: 'ocean', label: 'Mavi', light: '#dee4ea', dark: '#5b7991' },
  { id: 'tournament', label: 'Koyu Gri', light: '#e3e6ea', dark: '#66707d' },
];

const PIECE_STYLE_OPTIONS: ReadonlyArray<{
  id: PieceStyleId;
  label: string;
  desc: string;
}> = [
  { id: 'neo', label: 'Neo', desc: 'Modern sade' },
  { id: 'classic', label: 'Klasik', desc: 'Turnuva hatları' },
  { id: 'wood', label: 'Ahşap', desc: 'Sıcak oyma' },
  { id: 'high-contrast', label: 'Yüksek Kontrast', desc: 'Keskin siyah/beyaz' },
];

const ANIMATION_SPEED_OPTIONS: ReadonlyArray<{
  id: AnimationSpeed;
  label: string;
}> = [
  { id: 'off', label: 'Kapalı' },
  { id: 'fast', label: 'Hızlı' },
  { id: 'normal', label: 'Normal' },
];

const COLOR_SCHEME_OPTIONS: ReadonlyArray<{
  id: ColorSchemePreference;
  label: string;
}> = [
  { id: 'dark', label: 'Koyu' },
  { id: 'auto', label: 'Otomatik' },
  { id: 'light', label: 'Açık' },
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
    <ModalDialog open={open} title="Ayarlar" size="md" onClose={onClose}>
      <div className="modal-stack settings-modal-body">
        {/* Canlı Mini Tahta Önizlemesi */}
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
            <div className="settings-preview-title">Canlı Tahta Önizleme</div>
            <p className="settings-preview-sub">
              Değişiklikler anında uygulanır ve tarayıcınızda kalıcı olarak
              saklanır.
            </p>
          </div>
        </div>

        {/* Bölüm 1: Tahta ve Görünüm */}
        <section className="settings-section" aria-label="Tahta ve Görünüm">
          <h3 className="settings-section-title">Tahta ve Görünüm</h3>

          <div className="settings-group">
            <span className="settings-field-label">Tahta Renk Teması</span>
            <div
              className="settings-theme-grid"
              role="radiogroup"
              aria-label="Tahta renk teması"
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
            <span className="settings-field-label">Taş Stili</span>
            <div
              className="settings-piece-grid"
              role="radiogroup"
              aria-label="Taş stili"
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
            <span className="settings-field-label">Arayüz Teması</span>
            <div
              className="settings-segmented"
              role="radiogroup"
              aria-label="Arayüz teması"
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
              label="Tahta Koordinatlarını Göster (a–h / 1–8)"
              description="Kenar karelerde yatay ve dikey notasyon etiketleri"
              checked={settings.showCoordinates}
              onChange={(showCoordinates) =>
                onUpdateSettings({ showCoordinates })
              }
            />
            <SettingsSwitchRow
              id="setting-show-legal"
              label="Olası Hamle Noktalarını Göster"
              description="Seçilen veya sürüklenen taşın gidebileceği kareleri işaretle"
              checked={settings.showLegalMoves}
              onChange={(showLegalMoves) =>
                onUpdateSettings({ showLegalMoves })
              }
            />
            <SettingsSwitchRow
              id="setting-highlight-last"
              label="Son Hamle Vurgusunu Göster"
              description="Son oynanan hamlenin kalkış ve varış karelerini renklendir"
              checked={settings.highlightLastMove}
              onChange={(highlightLastMove) =>
                onUpdateSettings({ highlightLastMove })
              }
            />
          </div>
        </section>

        {/* Bölüm 2: Oynanış ve Ses */}
        <section className="settings-section" aria-label="Oynanış ve Ses">
          <h3 className="settings-section-title">Oynanış ve Ses</h3>

          <div className="settings-group">
            <span className="settings-field-label">Hamle Animasyon Hızı</span>
            <div
              className="settings-segmented"
              role="radiogroup"
              aria-label="Hamle animasyon hızı"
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
              label="Piyon Terfisinde Otomatik Vezir Seç"
              description="Terfi penceresi açmadan piyonu anında vezire terfi ettir"
              checked={settings.autoQueenPromotion}
              onChange={(autoQueenPromotion) =>
                onUpdateSettings({ autoQueenPromotion })
              }
            />
            <SettingsSwitchRow
              id="setting-sound-enabled"
              label="Ses Efektleri"
              description="Taş hareketi, alış, rok, şah ve maç sonu sesleri"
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
            Varsayılanlara Sıfırla
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
            Tamam
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
