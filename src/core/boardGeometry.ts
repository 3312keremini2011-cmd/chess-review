import type { Square } from 'chess.js';
import type { AnimationSpeed, PieceColor } from '../types/chess';

export const BOARD_FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
export const BOARD_RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;
export const REVERSED_BOARD_FILES = [
  ...BOARD_FILES,
].reverse() as unknown as typeof BOARD_FILES;
export const REVERSED_BOARD_RANKS = [
  ...BOARD_RANKS,
].reverse() as unknown as typeof BOARD_RANKS;

export interface BoardRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Viewport koordinatını (`clientX`, `clientY`) tahta dikdörtgenine ve yönelimine (`w` / `b`)
 * göre satranç karesine eşler.
 * `getBoundingClientRect()` ve `PointerEvent.clientX/Y` aynı viewport uzayında çalıştığından
 * sayfa kaydırma (scroll), ekran ölçeği (zoom / CSS scale) ve ters tahta durumlarında kayma yapmaz.
 */
export function getSquareFromClientPoint(
  clientX: number,
  clientY: number,
  boardRect: BoardRectLike,
  orientation: PieceColor
): Square | null {
  if (
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY) ||
    boardRect.width <= 0 ||
    boardRect.height <= 0
  ) {
    return null;
  }

  const relX = clientX - boardRect.left;
  const relY = clientY - boardRect.top;

  if (relX < 0 || relY < 0 || relX >= boardRect.width || relY >= boardRect.height) {
    return null;
  }

  const col = Math.min(7, Math.max(0, Math.floor((relX / boardRect.width) * 8)));
  const row = Math.min(7, Math.max(0, Math.floor((relY / boardRect.height) * 8)));

  const files = orientation === 'b' ? REVERSED_BOARD_FILES : BOARD_FILES;
  const ranks = orientation === 'b' ? REVERSED_BOARD_RANKS : BOARD_RANKS;
  return `${files[col]}${ranks[row]}` as Square;
}

/**
 * Verilen satranç karesinin viewport koordinat uzayındaki tam merkezini döner.
 * Geçersiz bırakmada taşın eski karesine yumuşakça dönmesi (snap-back) için kullanılır.
 */
export function getSquareCenterClientPoint(
  square: Square,
  boardRect: BoardRectLike,
  orientation: PieceColor
): { x: number; y: number } {
  const files = orientation === 'b' ? REVERSED_BOARD_FILES : BOARD_FILES;
  const ranks = orientation === 'b' ? REVERSED_BOARD_RANKS : BOARD_RANKS;
  const col = files.indexOf(square[0] as (typeof BOARD_FILES)[number]);
  const row = ranks.indexOf(square[1] as (typeof BOARD_RANKS)[number]);

  const safeCol = col >= 0 ? col : 0;
  const safeRow = row >= 0 ? row : 0;
  const squareW = boardRect.width / 8;
  const squareH = boardRect.height / 8;

  return {
    x: boardRect.left + (safeCol + 0.5) * squareW,
    y: boardRect.top + (safeRow + 0.5) * squareH,
  };
}

/**
 * Sürüklenen taşın imleç veya parmağın tam merkezinde konumlanması için
 * viewport koordinatlarını ve ölçekli kare boyutunu hesaplar.
 */
export function getDraggedGhostGeometry(
  clientX: number,
  clientY: number,
  boardRect: BoardRectLike,
  scaleFactor = 0.94
): { centerX: number; centerY: number; width: number; height: number } {
  const squareW = boardRect.width > 0 ? boardRect.width / 8 : 64;
  const squareH = boardRect.height > 0 ? boardRect.height / 8 : 64;
  return {
    centerX: clientX,
    centerY: clientY,
    width: squareW * scaleFactor,
    height: squareH * scaleFactor,
  };
}

/**
 * Kullanıcının seçtiği animasyon hızı tercihini milisaniyeye çevirir.
 */
export function getAnimationDurationMs(
  speed: AnimationSpeed,
  prefersReducedMotion = false
): number {
  if (prefersReducedMotion || speed === 'off') return 0;
  if (speed === 'fast') return 95;
  return 170;
}
