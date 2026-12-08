import type {
  AnimationSpeed,
  AppSettings,
  BoardThemeId,
  PieceStyleId,
} from '../types/chess';
import { isSoundEnabled, setSoundEnabled } from '../audio/chessSounds';
import {
  loadBoardTheme,
  loadShowCoordinates,
  saveBoardTheme,
  saveShowCoordinates,
} from './userStore';

export const APP_SETTINGS_STORAGE_KEY = 'chess_review_settings_v1';

export const DEFAULT_APP_SETTINGS: Readonly<AppSettings> = {
  boardTheme: 'amber',
  pieceStyle: 'neo',
  showCoordinates: true,
  showLegalMoves: true,
  highlightLastMove: true,
  animationSpeed: 'normal',
  autoQueenPromotion: false,
  soundEnabled: true,
};

const VALID_BOARD_THEMES = new Set<BoardThemeId>([
  'amber',
  'classic',
  'wood',
  'ocean',
  'tournament',
]);

const VALID_PIECE_STYLES = new Set<PieceStyleId>([
  'neo',
  'classic',
  'wood',
  'high-contrast',
]);

const VALID_ANIMATION_SPEEDS = new Set<AnimationSpeed>([
  'off',
  'fast',
  'normal',
]);

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeAppSettings(
  raw: Partial<AppSettings> | null | undefined,
  fallback: AppSettings = { ...DEFAULT_APP_SETTINGS }
): AppSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }

  return {
    boardTheme:
      raw.boardTheme && VALID_BOARD_THEMES.has(raw.boardTheme)
        ? raw.boardTheme
        : fallback.boardTheme,
    pieceStyle:
      raw.pieceStyle && VALID_PIECE_STYLES.has(raw.pieceStyle)
        ? raw.pieceStyle
        : fallback.pieceStyle,
    showCoordinates:
      typeof raw.showCoordinates === 'boolean'
        ? raw.showCoordinates
        : fallback.showCoordinates,
    showLegalMoves:
      typeof raw.showLegalMoves === 'boolean'
        ? raw.showLegalMoves
        : fallback.showLegalMoves,
    highlightLastMove:
      typeof raw.highlightLastMove === 'boolean'
        ? raw.highlightLastMove
        : fallback.highlightLastMove,
    animationSpeed:
      raw.animationSpeed && VALID_ANIMATION_SPEEDS.has(raw.animationSpeed)
        ? raw.animationSpeed
        : fallback.animationSpeed,
    autoQueenPromotion:
      typeof raw.autoQueenPromotion === 'boolean'
        ? raw.autoQueenPromotion
        : fallback.autoQueenPromotion,
    soundEnabled:
      typeof raw.soundEnabled === 'boolean'
        ? raw.soundEnabled
        : fallback.soundEnabled,
  };
}

/**
 * Kalıcı uygulama ayarlarını yükler; eski anahtarlarla (tahta teması, koordinat, ses)
 * geriye dönük uyumlu biçimde birleştirir.
 */
export function loadAppSettings(
  profileSettings?: Partial<AppSettings>
): AppSettings {
  const legacyBase: AppSettings = {
    ...DEFAULT_APP_SETTINGS,
    boardTheme: loadBoardTheme(),
    showCoordinates: loadShowCoordinates(),
    soundEnabled: isSoundEnabled(),
  };

  const storage = getStorage();
  let storedParsed: Partial<AppSettings> | null = null;
  if (storage) {
    try {
      const raw = storage.getItem(APP_SETTINGS_STORAGE_KEY);
      if (raw) {
        storedParsed = JSON.parse(raw) as Partial<AppSettings>;
      }
    } catch {
      storedParsed = null;
    }
  }

  const withStored = sanitizeAppSettings(storedParsed, legacyBase);
  if (profileSettings) {
    return sanitizeAppSettings(profileSettings, withStored);
  }
  return withStored;
}

/**
 * Ayarları `localStorage` içine kaydeder ve eski tekil anahtarlar ile ses motorunu eşzamanlar.
 */
export function saveAppSettings(settings: AppSettings): void {
  const sanitized = sanitizeAppSettings(settings);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // depolama kotası dolu olabilir
    }
  }
  saveBoardTheme(sanitized.boardTheme);
  saveShowCoordinates(sanitized.showCoordinates);
  setSoundEnabled(sanitized.soundEnabled);
}
