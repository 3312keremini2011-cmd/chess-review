import { Chess } from 'chess.js';
import type { PieceColor, PieceType } from '../types/chess';
import { SITE_NAME, SITE_WATERMARK } from '../config/site';
import type { EgoReceiptData } from './roastEngine';

export const RECEIPT_WIDTH = 1080;
export const RECEIPT_HEIGHT = 1920;

export interface RenderedReceipt {
  dataUrl: string;
  blob: Blob;
  file: File;
}

const FONT_SANS =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif';
const FONT_MONO =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Courier New", monospace';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/**
 * Draws a crisp original Evil Coach mini-emblem directly on Canvas 2D.
 */
function drawEvilCoachEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  isAngry: boolean
) {
  ctx.save();
  ctx.translate(cx, cy);

  // Medallion
  const grad = ctx.createRadialGradient(0, -radius * 0.2, 4, 0, 0, radius);
  grad.addColorStop(0, '#1f2340');
  grad.addColorStop(1, '#090b14');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = isAngry ? '#ef4444' : '#8b5cf6';
  ctx.stroke();

  // Hood silhouette
  ctx.fillStyle = '#15192d';
  ctx.beginPath();
  ctx.moveTo(-radius * 0.62, radius * 0.56);
  ctx.quadraticCurveTo(-radius * 0.68, -radius * 0.45, 0, -radius * 0.72);
  ctx.quadraticCurveTo(radius * 0.68, -radius * 0.45, radius * 0.62, radius * 0.56);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = isAngry ? '#f87171' : '#a78bfa';
  ctx.stroke();

  // Dark inner face void
  ctx.fillStyle = '#05070e';
  ctx.beginPath();
  ctx.ellipse(0, radius * 0.04, radius * 0.4, radius * 0.44, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glowing slanted eyes
  const eyeColor = isAngry ? '#ff2a40' : '#22d3ee';
  ctx.shadowColor = eyeColor;
  ctx.shadowBlur = 14;
  ctx.fillStyle = eyeColor;

  ctx.beginPath();
  ctx.moveTo(-radius * 0.28, -radius * 0.08);
  ctx.lineTo(-radius * 0.06, -radius * 0.01);
  ctx.lineTo(-radius * 0.1, radius * 0.09);
  ctx.lineTo(-radius * 0.26, radius * 0.05);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(radius * 0.28, -radius * 0.08);
  ctx.lineTo(radius * 0.06, -radius * 0.01);
  ctx.lineTo(radius * 0.1, radius * 0.09);
  ctx.lineTo(radius * 0.26, radius * 0.05);
  ctx.closePath();
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.restore();
}

/**
 * Draws crisp vector chess pieces purely via Canvas 2D paths so iOS/Android
 * WebViews render identical sharp pieces with zero emoji/font drift.
 */
function drawVectorPiece(
  ctx: CanvasRenderingContext2D,
  type: PieceType,
  color: PieceColor,
  cx: number,
  cy: number,
  sqSize: number
) {
  const s = sqSize * 0.42;
  ctx.save();
  ctx.translate(cx, cy);

  const isWhite = color === 'w';
  ctx.fillStyle = isWhite ? '#f8fafc' : '#111827';
  ctx.strokeStyle = isWhite ? '#0f172a' : '#e2e8f0';
  ctx.lineWidth = Math.max(1.8, sqSize * 0.042);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Common base pedestal for every piece
  const drawBase = () => {
    drawRoundedRect(ctx, -s * 0.72, s * 0.56, s * 1.44, s * 0.28, s * 0.1);
    ctx.fill();
    ctx.stroke();
  };

  if (type === 'p') {
    ctx.beginPath();
    ctx.arc(0, -s * 0.36, s * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-s * 0.26, -s * 0.08);
    ctx.quadraticCurveTo(-s * 0.36, s * 0.34, -s * 0.54, s * 0.56);
    ctx.lineTo(s * 0.54, s * 0.56);
    ctx.quadraticCurveTo(s * 0.36, s * 0.34, s * 0.26, -s * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawBase();
  } else if (type === 'r') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.54, -s * 0.68);
    ctx.lineTo(-s * 0.54, -s * 0.36);
    ctx.lineTo(-s * 0.4, -s * 0.24);
    ctx.lineTo(-s * 0.46, s * 0.56);
    ctx.lineTo(s * 0.46, s * 0.56);
    ctx.lineTo(s * 0.4, -s * 0.24);
    ctx.lineTo(s * 0.54, -s * 0.36);
    ctx.lineTo(s * 0.54, -s * 0.68);
    ctx.lineTo(s * 0.32, -s * 0.68);
    ctx.lineTo(s * 0.32, -s * 0.5);
    ctx.lineTo(s * 0.12, -s * 0.5);
    ctx.lineTo(s * 0.12, -s * 0.68);
    ctx.lineTo(-s * 0.12, -s * 0.68);
    ctx.lineTo(-s * 0.12, -s * 0.5);
    ctx.lineTo(-s * 0.32, -s * 0.5);
    ctx.lineTo(-s * 0.32, -s * 0.68);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawBase();
  } else if (type === 'n') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.48, s * 0.56);
    ctx.quadraticCurveTo(-s * 0.56, 0, -s * 0.2, -s * 0.18);
    ctx.lineTo(-s * 0.52, -s * 0.08);
    ctx.quadraticCurveTo(-s * 0.64, -s * 0.26, -s * 0.42, -s * 0.48);
    ctx.lineTo(-s * 0.14, -s * 0.72);
    ctx.lineTo(0, -s * 0.82);
    ctx.lineTo(s * 0.16, -s * 0.62);
    ctx.quadraticCurveTo(s * 0.62, -s * 0.42, s * 0.52, s * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Eye dot
    ctx.fillStyle = isWhite ? '#0f172a' : '#e2e8f0';
    ctx.beginPath();
    ctx.arc(-s * 0.18, -s * 0.42, s * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isWhite ? '#f8fafc' : '#111827';
    drawBase();
  } else if (type === 'b') {
    ctx.beginPath();
    ctx.arc(0, -s * 0.72, s * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -s * 0.58);
    ctx.quadraticCurveTo(s * 0.52, -s * 0.28, s * 0.42, s * 0.22);
    ctx.lineTo(s * 0.52, s * 0.56);
    ctx.lineTo(-s * 0.52, s * 0.56);
    ctx.lineTo(-s * 0.42, s * 0.22);
    ctx.quadraticCurveTo(-s * 0.52, -s * 0.28, 0, -s * 0.58);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Mitre slash
    ctx.beginPath();
    ctx.moveTo(-s * 0.14, -s * 0.26);
    ctx.lineTo(s * 0.16, -s * 0.02);
    ctx.stroke();
    drawBase();
  } else if (type === 'q') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.52, s * 0.56);
    ctx.lineTo(-s * 0.7, -s * 0.36);
    ctx.lineTo(-s * 0.32, s * 0.04);
    ctx.lineTo(-s * 0.28, -s * 0.54);
    ctx.lineTo(0, -s * 0.02);
    ctx.lineTo(s * 0.28, -s * 0.54);
    ctx.lineTo(s * 0.32, s * 0.04);
    ctx.lineTo(s * 0.7, -s * 0.36);
    ctx.lineTo(s * 0.52, s * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    for (const [bx, by] of [
      [-s * 0.7, -s * 0.46],
      [-s * 0.28, -s * 0.64],
      [s * 0.28, -s * 0.64],
      [s * 0.7, -s * 0.46],
    ]) {
      ctx.beginPath();
      ctx.arc(bx, by, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    drawBase();
  } else if (type === 'k') {
    // Cross
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.88);
    ctx.lineTo(0, -s * 0.46);
    ctx.moveTo(-s * 0.2, -s * 0.68);
    ctx.lineTo(s * 0.2, -s * 0.68);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-s * 0.52, s * 0.56);
    ctx.bezierCurveTo(-s * 0.72, -s * 0.2, -s * 0.36, -s * 0.5, 0, -s * 0.32);
    ctx.bezierCurveTo(s * 0.36, -s * 0.5, s * 0.72, -s * 0.2, s * 0.52, s * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawBase();
  }

  ctx.restore();
}

function squareToBoardCoords(
  square: string,
  orientation: PieceColor,
  boardX: number,
  boardY: number,
  sqSize: number
): { x: number; y: number; cx: number; cy: number } | null {
  if (!/^[a-h][1-8]$/.test(square)) return null;
  const fileIdx = square.charCodeAt(0) - 97; // 0..7
  const rankIdx = Number(square[1]) - 1; // 0..7
  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? 7 - rankIdx : rankIdx;
  const x = boardX + col * sqSize;
  const y = boardY + row * sqSize;
  return { x, y, cx: x + sqSize / 2, cy: y + sqSize / 2 };
}

function drawMiniBoardSnapshot(
  ctx: CanvasRenderingContext2D,
  fen: string,
  orientation: PieceColor,
  x: number,
  y: number,
  size: number,
  blunderMove?: { from: string; to: string } | null
) {
  const sqSize = size / 8;

  ctx.save();
  // Outer board border & glow
  ctx.shadowColor = blunderMove
    ? 'rgba(239, 68, 68, 0.36)'
    : 'rgba(139, 92, 246, 0.28)';
  ctx.shadowBlur = 28;
  drawRoundedRect(ctx, x - 6, y - 6, size + 12, size + 12, 22);
  ctx.fillStyle = '#0f1322';
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.lineWidth = 3;
  ctx.strokeStyle = blunderMove
    ? 'rgba(239, 68, 68, 0.65)'
    : 'rgba(139, 92, 246, 0.5)';
  ctx.stroke();

  // Clip rounded inner board
  drawRoundedRect(ctx, x, y, size, size, 16);
  ctx.clip();

  // 8x8 BriChess Midnight Slate squares
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const isLight = (row + col) % 2 === 0;
      ctx.fillStyle = isLight ? '#cbd5e1' : '#39466a';
      ctx.fillRect(x + col * sqSize, y + row * sqSize, sqSize + 0.5, sqSize + 0.5);
    }
  }

  // Highlight blunder squares
  const fromPt = blunderMove
    ? squareToBoardCoords(blunderMove.from, orientation, x, y, sqSize)
    : null;
  const toPt = blunderMove
    ? squareToBoardCoords(blunderMove.to, orientation, x, y, sqSize)
    : null;

  if (fromPt) {
    ctx.fillStyle = 'rgba(239, 68, 68, 0.38)';
    ctx.fillRect(fromPt.x, fromPt.y, sqSize, sqSize);
  }
  if (toPt) {
    ctx.fillStyle = 'rgba(239, 68, 68, 0.62)';
    ctx.fillRect(toPt.x, toPt.y, sqSize, sqSize);
    ctx.strokeStyle = '#ff3b4a';
    ctx.lineWidth = 3;
    ctx.strokeRect(toPt.x + 1.5, toPt.y + 1.5, sqSize - 3, sqSize - 3);
  }

  // Render pieces from FEN
  let chess: Chess | null = null;
  try {
    chess = new Chess(fen);
  } catch {
    chess = new Chess();
  }
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (!sq) continue;
      const col = orientation === 'w' ? c : 7 - c;
      const row = orientation === 'w' ? r : 7 - r;
      const cx = x + (col + 0.5) * sqSize;
      const cy = y + (row + 0.5) * sqSize;
      drawVectorPiece(ctx, sq.type, sq.color, cx, cy, sqSize);
    }
  }

  // Draw bold red blunder arrow from -> to
  if (fromPt && toPt) {
    const dx = toPt.cx - fromPt.cx;
    const dy = toPt.cy - fromPt.cy;
    const dist = Math.hypot(dx, dy);
    if (dist > 4) {
      const ux = dx / dist;
      const uy = dy / dist;
      const headLen = sqSize * 0.42;
      const endX = toPt.cx - ux * (sqSize * 0.18);
      const endY = toPt.cy - uy * (sqSize * 0.18);
      const shaftEndX = endX - ux * headLen * 0.72;
      const shaftEndY = endY - uy * headLen * 0.72;

      ctx.strokeStyle = 'rgba(255, 36, 56, 0.94)';
      ctx.lineWidth = sqSize * 0.18;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(fromPt.cx, fromPt.cy);
      ctx.lineTo(shaftEndX, shaftEndY);
      ctx.stroke();

      // Arrowhead
      const px = -uy;
      const py = ux;
      ctx.fillStyle = '#ff2438';
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(
        endX - ux * headLen + px * headLen * 0.58,
        endY - uy * headLen + py * headLen * 0.58
      );
      ctx.lineTo(
        endX - ux * headLen - px * headLen * 0.58,
        endY - uy * headLen - py * headLen * 0.58
      );
      ctx.closePath();
      ctx.fill();
    }

    // Blunder "??" badge pill on destination square
    const badgeR = sqSize * 0.25;
    const bx = toPt.x + sqSize - badgeR * 0.8;
    const by = toPt.y + badgeR * 0.8;
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.round(sqSize * 0.26)}px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('??', bx, by + 1);
  }

  ctx.restore();
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Canvas PNG export returned null blob.'));
        }
      },
      'image/png',
      1
    );
  });
}

/**
 * Renders the viral 9:16 (1080×1920) "Chess Ego & Blunder Receipt" strictly via
 * native HTML5 Canvas 2D API — zero html2canvas/dom-to-image dependencies.
 */
export async function renderEgoReceiptCanvas(
  data: EgoReceiptData
): Promise<RenderedReceipt> {
  const canvas = document.createElement('canvas');
  canvas.width = RECEIPT_WIDTH;
  canvas.height = RECEIPT_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D Canvas context unavailable.');
  }

  const W = RECEIPT_WIDTH;
  const H = RECEIPT_HEIGHT;

  // 1. Deep Obsidian Background + Neon Ambient Blooms
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#070910');
  bgGrad.addColorStop(0.5, '#0b0e1a');
  bgGrad.addColorStop(1, '#070910');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  const violetGlow = ctx.createRadialGradient(W * 0.2, 220, 40, W * 0.2, 220, 520);
  violetGlow.addColorStop(0, 'rgba(139, 92, 246, 0.26)');
  violetGlow.addColorStop(1, 'rgba(139, 92, 246, 0)');
  ctx.fillStyle = violetGlow;
  ctx.fillRect(0, 0, W, H);

  const cyanGlow = ctx.createRadialGradient(W * 0.84, 1520, 30, W * 0.84, 1520, 500);
  cyanGlow.addColorStop(0, 'rgba(34, 211, 238, 0.2)');
  cyanGlow.addColorStop(1, 'rgba(34, 211, 238, 0)');
  ctx.fillStyle = cyanGlow;
  ctx.fillRect(0, 0, W, H);

  // Subtle dot-grid texture
  ctx.fillStyle = 'rgba(148, 163, 184, 0.06)';
  for (let gx = 48; gx < W; gx += 48) {
    for (let gy = 48; gy < H; gy += 48) {
      ctx.fillRect(gx, gy, 2, 2);
    }
  }

  // 2. Main Receipt Card Frame
  const cardX = 56;
  const cardY = 64;
  const cardW = W - 112;
  const cardH = H - 128;

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 38);
  ctx.fillStyle = 'rgba(15, 19, 34, 0.94)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.44)';
  ctx.stroke();

  // Ticket side notches
  for (const notchY of [315, 1665]) {
    ctx.fillStyle = '#090b11';
    ctx.beginPath();
    ctx.arc(cardX, notchY, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cardX + cardW, notchY, 22, 0, Math.PI * 2);
    ctx.fill();

    // Dashed receipt perforation line
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(cardX + 32, notchY);
    ctx.lineTo(cardX + cardW - 32, notchY);
    ctx.stroke();
    ctx.restore();
  }

  // 3. Top Header: Evil Coach Mini-Header + Player Identity
  drawEvilCoachEmblem(ctx, cardX + 102, cardY + 124, 58, data.blunders >= 2 || data.larpIndexPct >= 65);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#22d3ee';
  ctx.font = `700 24px ${FONT_MONO}`;
  ctx.fillText('EVIL COACH VERDICT · CHESS EGO RECEIPT', cardX + 184, cardY + 96);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 44px ${FONT_SANS}`;
  const displayHandle =
    data.playerName.length > 20
      ? `${data.playerName.slice(0, 19)}…`
      : data.playerName;
  ctx.fillText(displayHandle, cardX + 184, cardY + 148);

  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 25px ${FONT_MONO}`;
  const subMeta = `${data.opponentLabel}${data.actualElo ? ` · ${data.actualElo} ELO` : ''}`;
  ctx.fillText(subMeta.slice(0, 44), cardX + 184, cardY + 188);

  // Top-right depth pill
  const pillW = 240;
  const pillH = 44;
  drawRoundedRect(ctx, cardX + cardW - pillW - 36, cardY + 28, pillW, pillH, 999);
  ctx.fillStyle = 'rgba(139, 92, 246, 0.18)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.45)';
  ctx.stroke();
  ctx.fillStyle = '#c4b5fd';
  ctx.font = `700 20px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(data.depthLabel, cardX + cardW - pillW / 2 - 36, cardY + 51);

  // 4. Big LARP Archetype Title
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#a78bfa';
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.fillText('OFFICIAL DIAGNOSIS', W / 2, 376);

  ctx.font = `900 58px ${FONT_SANS}`;
  const titleLines = wrapText(ctx, data.larpTitle.toUpperCase(), cardW - 110, 2);
  let cursorY = 448;
  for (const line of titleLines) {
    const titleGrad = ctx.createLinearGradient(cardX + 100, cursorY - 40, cardX + cardW - 100, cursorY);
    titleGrad.addColorStop(0, '#ffffff');
    titleGrad.addColorStop(0.55, '#e2e8f0');
    titleGrad.addColorStop(1, '#67e8f9');
    ctx.fillStyle = titleGrad;
    ctx.fillText(line, W / 2, cursorY);
    cursorY += 66;
  }

  // 5. Sharp 1-2 Line Roast Callout Box
  const roastBoxY = cursorY + 6;
  const roastBoxH = 148;
  drawRoundedRect(ctx, cardX + 44, roastBoxY, cardW - 88, roastBoxH, 22);
  ctx.fillStyle = 'rgba(23, 28, 45, 0.92)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(34, 211, 238, 0.34)';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f1f5f9';
  ctx.font = `600 27px ${FONT_SANS}`;
  const roastAll = [data.roastLines[0], data.roastLines[1]]
    .filter(Boolean)
    .join(' ');
  const roastWrapped = wrapText(ctx, `“${roastAll}”`, cardW - 140, 3);
  const roastStartY =
    roastBoxY + (roastBoxH - (roastWrapped.length - 1) * 38) / 2 + 8;
  roastWrapped.forEach((line, idx) => {
    ctx.fillText(line, W / 2, roastStartY + idx * 38);
  });

  // 6. Key Stats 2x2 Grid
  const gridY = roastBoxY + roastBoxH + 26;
  const gridGap = 20;
  const statW = (cardW - 88 - gridGap) / 2;
  const statH = 132;

  const statItems = [
    {
      label: 'ACCURACY',
      value: `${data.accuracyPct.toFixed(1)}%`,
      sub:
        data.mode === 'bulk'
          ? `Across ${data.gamesAnalyzed} games`
          : data.openingAccuracyPct !== undefined
            ? `Opening ${data.openingAccuracyPct}%`
            : 'Match precision',
      accent: data.accuracyPct >= 82 ? '#22c55e' : data.accuracyPct < 65 ? '#ef4444' : '#f59e0b',
    },
    {
      label: 'BLUNDERS / MISTAKES',
      value: `${data.blunders} ??`,
      sub: `${data.mistakes} Mistakes · ${data.brilliants} Brilliant`,
      accent: data.blunders >= 2 ? '#ef4444' : data.blunders === 0 ? '#22c55e' : '#f97316',
    },
    {
      label: 'ESTIMATED ELO',
      value: `${data.estimatedElo}`,
      sub: data.actualElo
        ? `Actual: ${data.actualElo} (${data.estimatedElo - data.actualElo >= 0 ? '+' : ''}${data.estimatedElo - data.actualElo})`
        : 'Stockfish 19 Estimate',
      accent: '#22d3ee',
    },
    {
      label: 'BIGGEST THROW',
      value: data.biggestThrow ? data.biggestThrow.moveLabel : 'NONE',
      sub: data.biggestThrow
        ? `Eval ${data.biggestThrow.evalSwing}`
        : 'Zero major collapses',
      accent: data.biggestThrow ? '#ff3b4a' : '#22c55e',
    },
  ];

  statItems.forEach((st, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sx = cardX + 44 + col * (statW + gridGap);
    const sy = gridY + row * (statH + gridGap);

    drawRoundedRect(ctx, sx, sy, statW, statH, 20);
    ctx.fillStyle = 'rgba(20, 25, 42, 0.95)';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 20px ${FONT_MONO}`;
    ctx.fillText(st.label, sx + 26, sy + 38);

    ctx.fillStyle = st.accent;
    ctx.font = `900 44px ${FONT_MONO}`;
    ctx.fillText(st.value, sx + 26, sy + 88);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `600 20px ${FONT_SANS}`;
    ctx.fillText(st.sub, sx + 26, sy + 118);
  });

  // 7. LARP Index % Neon Meter Bar
  const larpY = gridY + statH * 2 + gridGap + 24;
  drawRoundedRect(ctx, cardX + 44, larpY, cardW - 88, 96, 20);
  ctx.fillStyle = 'rgba(20, 25, 42, 0.95)';
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = 'rgba(139, 92, 246, 0.35)';
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#cbd5e1';
  ctx.font = `800 23px ${FONT_MONO}`;
  ctx.fillText('LARP INDEX', cardX + 72, larpY + 40);

  ctx.textAlign = 'right';
  ctx.fillStyle = data.larpIndexPct >= 65 ? '#ff3b4a' : '#22d3ee';
  ctx.font = `900 32px ${FONT_MONO}`;
  ctx.fillText(`${data.larpIndexPct}%`, cardX + cardW - 72, larpY + 42);

  // Track + Fill
  const barX = cardX + 72;
  const barY = larpY + 60;
  const barW = cardW - 144;
  const barH = 18;
  drawRoundedRect(ctx, barX, barY, barW, barH, 999);
  ctx.fillStyle = '#090b11';
  ctx.fill();

  const fillW = Math.max(24, (barW * data.larpIndexPct) / 100);
  drawRoundedRect(ctx, barX, barY, fillW, barH, 999);
  const larpGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
  larpGrad.addColorStop(0, '#22d3ee');
  larpGrad.addColorStop(0.55, '#8b5cf6');
  larpGrad.addColorStop(1, '#ef4444');
  ctx.fillStyle = larpGrad;
  ctx.fill();

  // 8. Canvas Mini-Board Snapshot of Worst Blunder Position
  const boardSize = 440;
  const boardX = (W - boardSize) / 2;
  const boardY = larpY + 124;

  const snapFen = data.biggestThrow?.fenAfter ?? data.fallbackFen;
  drawMiniBoardSnapshot(
    ctx,
    snapFen,
    data.perspective,
    boardX,
    boardY,
    boardSize,
    data.biggestThrow
      ? { from: data.biggestThrow.from, to: data.biggestThrow.to }
      : null
  );

  // Caption directly below mini-board
  ctx.textAlign = 'center';
  ctx.fillStyle = data.biggestThrow ? '#fca5a5' : '#86efac';
  ctx.font = `700 22px ${FONT_MONO}`;
  const boardCaption = data.biggestThrow
    ? `CRIME SCENE · ${data.biggestThrow.moveLabel} (${data.biggestThrow.evalSwing})`
    : 'FINAL POSITION · ZERO MAJOR BLUNDERS';
  ctx.fillText(boardCaption, W / 2, boardY + boardSize + 40);

  // 9. Footer Watermark Strip
  const footerY = 1720;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 22px ${FONT_MONO}`;
  ctx.fillText('GET YOUR OWN CHESS EGO RECEIPT AT', W / 2, footerY + 14);

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 44px ${FONT_SANS}`;
  ctx.fillText(SITE_WATERMARK, W / 2, footerY + 68);

  ctx.fillStyle = '#64748b';
  ctx.font = `600 18px ${FONT_MONO}`;
  const dateStamp = new Date().toISOString().slice(0, 10);
  ctx.fillText(`${SITE_NAME.toUpperCase()} · ${dateStamp}`, W / 2, footerY + 102);

  const blob = await canvasToBlob(canvas);
  const dataUrl = canvas.toDataURL('image/png');
  const safeSlug = data.playerName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'player';
  const file = new File([blob], `brichess-ego-receipt-${safeSlug}.png`, {
    type: 'image/png',
  });

  return { dataUrl, blob, file };
}
