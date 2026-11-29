import { useEffect, useMemo, useRef, useState } from 'react';
import type { Square } from 'chess.js';
import type { BoardPiece, PieceColor } from '../types/chess';
import type { BadgeMeta } from '../types/review';
import {
  getBoardMatrix,
  getCheckedKingSquare,
  getLegalTargets,
  getTurn,
} from '../core/chessRules';
import { PieceIcon } from './PieceIcon';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;
const REVERSED_FILES = [...FILES].reverse() as unknown as typeof FILES;
const REVERSED_RANKS = [...RANKS].reverse() as unknown as typeof RANKS;

export interface BoardArrow {
  from: Square;
  to: Square;
  color?: string;
}

export interface SquareBadgeOverlay {
  square: Square;
  badge: BadgeMeta;
}

interface ChessBoardProps {
  fen: string;
  interactive: boolean;
  controllableSides: PieceColor[];
  orientation?: PieceColor;
  lastMove?: { from: Square; to: Square } | null;
  bestMoveArrow?: BoardArrow | null;
  moveBadge?: SquareBadgeOverlay | null;
  onMoveAttempt: (from: Square, to: Square) => void;
}

interface DragState {
  from: Square;
  piece: BoardPiece;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  squareSize: number;
  moved: boolean;
}

function squareToCoords(
  square: Square,
  orientation: PieceColor
): { x: number; y: number } {
  const files = orientation === 'b' ? REVERSED_FILES : FILES;
  const ranks = orientation === 'b' ? REVERSED_RANKS : RANKS;
  const fileIdx = files.indexOf(square[0] as (typeof FILES)[number]);
  const rankIdx = ranks.indexOf(square[1] as (typeof RANKS)[number]);
  return {
    x: fileIdx * 100 + 50,
    y: rankIdx * 100 + 50,
  };
}

export function ChessBoard({
  fen,
  interactive,
  controllableSides,
  orientation = 'w',
  lastMove,
  bestMoveArrow,
  moveBadge,
  onMoveAttempt,
}: ChessBoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  const suppressClickRef = useRef(false);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);

  const matrix = useMemo(() => getBoardMatrix(fen), [fen]);
  const turn = useMemo(() => getTurn(fen), [fen]);
  const checkedKingSquare = useMemo(() => getCheckedKingSquare(fen), [fen]);

  const displayFiles = orientation === 'b' ? REVERSED_FILES : FILES;
  const displayRanks = orientation === 'b' ? REVERSED_RANKS : RANKS;

  const canControlTurn = interactive && controllableSides.includes(turn);

  useEffect(() => {
    setSelectedSquare(null);
    setDragState(null);
  }, [fen, orientation, controllableSides]);

  const legalTargets = useMemo(() => {
    const source = (dragState?.moved ? dragState.from : null) ?? selectedSquare;
    if (!canControlTurn || !source)
      return new Map<Square, { isCapture: boolean }>();
    const targets = getLegalTargets(fen, source);
    const map = new Map<Square, { isCapture: boolean }>();
    for (const t of targets) {
      map.set(t.square, { isCapture: t.isCapture });
    }
    return map;
  }, [canControlTurn, dragState?.from, dragState?.moved, selectedSquare, fen]);

  const getSquareFromPoint = (
    clientX: number,
    clientY: number
  ): Square | null => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;
    if (relX < 0 || relY < 0 || relX >= rect.width || relY >= rect.height) {
      return null;
    }
    const col = Math.floor((relX / rect.width) * 8);
    const row = Math.floor((relY / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return `${displayFiles[col]}${displayRanks[row]}` as Square;
  };

  const canInteractWithPiece = (piece: BoardPiece | null): boolean =>
    Boolean(
      piece &&
        canControlTurn &&
        piece.color === turn &&
        controllableSides.includes(piece.color)
    );

  const handleSquareClick = (square: Square, piece: BoardPiece | null) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (!canControlTurn) return;

    if (selectedSquare) {
      if (selectedSquare === square) {
        setSelectedSquare(null);
        return;
      }
      if (legalTargets.has(square)) {
        const from = selectedSquare;
        setSelectedSquare(null);
        onMoveAttempt(from, square);
        return;
      }
    }

    if (canInteractWithPiece(piece)) {
      setSelectedSquare(square);
    } else {
      setSelectedSquare(null);
    }
  };

  const handlePiecePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    square: Square,
    piece: BoardPiece
  ) => {
    if (!canInteractWithPiece(piece) || e.button !== 0) return;

    const rect = boardRef.current?.getBoundingClientRect();
    const squareSize = rect ? rect.width / 8 : 64;

    e.currentTarget.setPointerCapture(e.pointerId);
    setDragState({
      from: square,
      piece,
      startX: e.clientX,
      startY: e.clientY,
      clientX: e.clientX,
      clientY: e.clientY,
      squareSize,
      moved: false,
    });
  };

  const handlePiecePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    const moved =
      dragState.moved ||
      Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) >
        5;
    if (moved && !dragState.moved) {
      setSelectedSquare(dragState.from);
    }
    setDragState((prev) =>
      prev ? { ...prev, clientX: e.clientX, clientY: e.clientY, moved } : null
    );
  };

  const handlePiecePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    const { from, moved } = dragState;
    setDragState(null);

    if (!moved) return;

    suppressClickRef.current = true;
    const target = getSquareFromPoint(e.clientX, e.clientY);
    if (target && target !== from && legalTargets.has(target)) {
      setSelectedSquare(null);
      onMoveAttempt(from, target);
    }
  };

  const arrowGeometry = useMemo(() => {
    if (!bestMoveArrow) return null;
    const start = squareToCoords(bestMoveArrow.from, orientation);
    const end = squareToCoords(bestMoveArrow.to, orientation);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return null;

    // Ok ucunu karenin merkezinde temiz sonlandırmak için gövdeyi kısalt
    const trim = 22;
    const ux = dx / len;
    const uy = dy / len;

    return {
      x1: start.x + ux * 16,
      y1: start.y + uy * 16,
      x2: end.x - ux * trim,
      y2: end.y - uy * trim,
      color: bestMoveArrow.color ?? 'rgba(126, 178, 73, 0.88)',
    };
  }, [bestMoveArrow, orientation]);

  return (
    <div className="board-frame" ref={boardRef}>
      <div className="board-grid" role="grid" aria-label="Satranç tahtası">
        {displayRanks.map((rank, visualRow) =>
          displayFiles.map((file, visualCol) => {
            const square = `${file}${rank}` as Square;
            const boardRow = RANKS.indexOf(rank);
            const boardCol = FILES.indexOf(file);
            const isDark = (boardRow + boardCol) % 2 === 1;
            const piece = matrix[boardRow][boardCol];
            const isSelected = selectedSquare === square;
            const isLastMove =
              lastMove?.from === square || lastMove?.to === square;
            const isInCheck = checkedKingSquare === square;
            const legal = legalTargets.get(square);
            const isDraggingSource = Boolean(
              dragState?.moved && dragState.from === square
            );
            const showBadge = moveBadge?.square === square;
            const canMovePiece = canInteractWithPiece(piece);

            const classes = [
              'square',
              isDark ? 'dark' : '',
              isLastMove ? 'last-move' : '',
              isSelected ? 'selected' : '',
              isInCheck ? 'in-check' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <div
                key={square}
                role="gridcell"
                className={classes}
                data-square={square}
                onClick={() => handleSquareClick(square, piece)}
              >
                {visualCol === 0 && (
                  <span className="square-coord-rank" aria-hidden="true">
                    {rank}
                  </span>
                )}
                {visualRow === 7 && (
                  <span className="square-coord-file" aria-hidden="true">
                    {file}
                  </span>
                )}

                {piece && (
                  <div
                    className={`piece-wrapper${
                      !canMovePiece ? ' readonly' : ''
                    }${isDraggingSource ? ' dragging' : ''}`}
                    onPointerDown={(e) =>
                      handlePiecePointerDown(e, square, piece)
                    }
                    onPointerMove={handlePiecePointerMove}
                    onPointerUp={handlePiecePointerUp}
                    onPointerCancel={() => setDragState(null)}
                  >
                    <PieceIcon type={piece.type} color={piece.color} />
                  </div>
                )}

                {legal &&
                  (legal.isCapture ? (
                    <span className="legal-capture-ring" aria-hidden="true" />
                  ) : (
                    <span className="legal-dot" aria-hidden="true" />
                  ))}

                {showBadge && moveBadge && (
                  <span
                    className="square-badge"
                    style={{
                      backgroundColor: moveBadge.badge.bgColor,
                      color: moveBadge.badge.color,
                    }}
                    title={moveBadge.badge.label}
                  >
                    {moveBadge.badge.symbol}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>

      {arrowGeometry && (
        <svg
          className="board-arrow-overlay"
          viewBox="0 0 800 800"
          aria-hidden="true"
        >
          <defs>
            <marker
              id="best-move-arrowhead"
              markerWidth="4.2"
              markerHeight="4.2"
              refX="1.8"
              refY="2.1"
              orient="auto"
            >
              <polygon
                points="0 0, 4.2 2.1, 0 4.2"
                fill={arrowGeometry.color}
              />
            </marker>
          </defs>
          <line
            x1={arrowGeometry.x1}
            y1={arrowGeometry.y1}
            x2={arrowGeometry.x2}
            y2={arrowGeometry.y2}
            stroke={arrowGeometry.color}
            strokeWidth="15"
            strokeLinecap="round"
            markerEnd="url(#best-move-arrowhead)"
          />
        </svg>
      )}

      {dragState?.moved && (
        <div
          className="drag-ghost"
          style={{
            left: dragState.clientX,
            top: dragState.clientY,
            width: dragState.squareSize * 0.92,
            height: dragState.squareSize * 0.92,
          }}
        >
          <PieceIcon
            type={dragState.piece.type}
            color={dragState.piece.color}
          />
        </div>
      )}
    </div>
  );
}
