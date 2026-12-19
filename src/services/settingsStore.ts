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
  boardTheme: 'midnight',
  pieceStyle: 'neo',
  showCoordinates: true,
  showLegalMoves: true,
  highlightLastMove: true,
  animationSpeed: 'normal',
  autoQueenPromotion: false,
  soundEnabled: true,
};

const VALID_BOARD_THEMES = new Set<BoardThemeId>([
  'midnight',
  'emerald',
  'amber',
  'wood',
  'ocean',
  'slate',
]);

function normalizeBoardTheme(raw: unknown, fallback: BoardThemeId): BoardThemeId {
  if (typeof raw !== 'string') return fallback;
  if (raw === 'classic') return 'emerald';
  if (raw === 'tournament') return 'slate';
  return VALID_BOARD_THEMES.has(raw as BoardThemeId)
    ? (raw as BoardThemeId)
    : fallback;
}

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
    boardTheme: normalizeBoardTheme(raw.boardTheme, fallback.boardTheme),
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
 * Loads persistent app settings and merges legacy keys (board theme, coordinates, sound)
 * in a backward-compatible way.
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
 * Saves settings to localStorage and syncs legacy individual keys + audio engine.
 */
export function saveAppSettings(settings: AppSettings): void {
  const sanitized = sanitizeAppSettings(settings);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Storage quota may be exceeded
    }
  }
  saveBoardTheme(sanitized.boardTheme);
  saveShowCoordinates(sanitized.showCoordinates);
  setSoundEnabled(sanitized.soundEnabled);
}
