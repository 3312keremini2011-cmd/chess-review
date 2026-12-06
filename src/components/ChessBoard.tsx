import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { BadgeIcon, DiamondSparkIcon } from './Icons';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;
const REVERSED_FILES = [...FILES].reverse() as unknown as typeof FILES;
const REVERSED_RANKS = [...RANKS].reverse() as unknown as typeof RANKS;

const SLIDE_DURATION_MS = 170;
const SLIDE_EASING = 'cubic-bezier(0.2, 0.85, 0.25, 1)';

export interface BoardArrow {
  from: Square;
  to: Square;
  color?: string;
}

export interface SquareBadgeOverlay {
  square: Square;
  badge: BadgeMeta;
  ply?: number;
}

export interface PieceSlideTransition {
  from: Square;
  to: Square;
  /** Görsel ızgarada hedef kareden başlangıç karesine sütun farkı (orientation dahil) */
  deltaCols: number;
  /** Görsel ızgarada hedef kareden başlangıç karesine satır farkı (orientation dahil) */
  deltaRows: number;
}

interface DiffCell {
  square: Square;
  piece: BoardPiece;
  row: number;
  col: number;
}

function samePiece(a: BoardPiece | null, b: BoardPiece | null): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.color === b.color && a.type === b.type;
}

function toVisualGridDelta(
  fromRow: number,
  fromCol: number,
  toRow: number,
  toCol: number,
  orientation: PieceColor
): { deltaCols: number; deltaRows: number } {
  const fromVisCol = orientation === 'b' ? 7 - fromCol : fromCol;
  const toVisCol = orientation === 'b' ? 7 - toCol : toCol;
  const fromVisRow = orientation === 'b' ? 7 - fromRow : fromRow;
  const toVisRow = orientation === 'b' ? 7 - toRow : toRow;
  return {
    deltaCols: fromVisCol - toVisCol,
    deltaRows: fromVisRow - toVisRow,
  };
}

/**
 * İki ardışık FEN arasındaki tek hamlelik geçişi (ileri/geri, rok dahil şah+kale, terfi, geçerken alma)
 * analiz ederek hedef karelerde kayacak taşların görsel başlangıç vektörlerini üretir.
 * Çoklu atlama veya tahta sıfırlamasında boş dizi döner.
 */
export function computePieceTransitions(
  prevFen: string,
  nextFen: string,
  orientation: PieceColor
): PieceSlideTransition[] {
  if (!prevFen || !nextFen || prevFen === nextFen) return [];

  let prevMatrix: (BoardPiece | null)[][];
  let nextMatrix: (BoardPiece | null)[][];
  try {
    prevMatrix = getBoardMatrix(prevFen);
    nextMatrix = getBoardMatrix(nextFen);
  } catch {
    return [];
  }

  const removed: DiffCell[] = [];
  const added: DiffCell[] = [];

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const prev = prevMatrix[row][col];
      const next = nextMatrix[row][col];
      if (samePiece(prev, next)) continue;
      const square = `${FILES[col]}${RANKS[row]}` as Square;
      if (prev) removed.push({ square, piece: prev, row, col });
      if (next) added.push({ square, piece: next, row, col });
    }
  }

  // Tek hamlelik ileri/geri geçişte en fazla 2 kare boşalır ve 2 kare dolar (rok dahil)
  if (
    removed.length === 0 ||
    added.length === 0 ||
    removed.length > 2 ||
    added.length > 2
  ) {
    return [];
  }

  const usedRemoved = new Set<number>();
  const usedAdded = new Set<number>();
  const transitions: PieceSlideTransition[] = [];

  // 1) Aynı renk + aynı taş tipi eşleşmeleri (normal hamle, alış, en passant ve rok şah+kale)
  for (let ai = 0; ai < added.length; ai++) {
    const a = added[ai];
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let ri = 0; ri < removed.length; ri++) {
      if (usedRemoved.has(ri)) continue;
      const r = removed[ri];
      if (r.piece.color !== a.piece.color || r.piece.type !== a.piece.type) {
        continue;
      }
      const dist = Math.abs(r.row - a.row) + Math.abs(r.col - a.col);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = ri;
      }
    }

    if (bestIdx >= 0) {
      usedRemoved.add(bestIdx);
      usedAdded.add(ai);
      const r = removed[bestIdx];
      const { deltaCols, deltaRows } = toVisualGridDelta(
        r.row,
        r.col,
        a.row,
        a.col,
        orientation
      );
      if (deltaCols !== 0 || deltaRows !== 0) {
        transitions.push({
          from: r.square,
          to: a.square,
          deltaCols,
          deltaRows,
        });
      }
    }
  }

  // 2) Piyon terfisi (ileri: piyon -> taş; geri: taş -> piyon)
  for (let ai = 0; ai < added.length; ai++) {
    if (usedAdded.has(ai)) continue;
    const a = added[ai];

    for (let ri = 0; ri < removed.length; ri++) {
      if (usedRemoved.has(ri)) continue;
      const r = removed[ri];
      if (r.piece.color !== a.piece.color) continue;
      if (Math.abs(r.col - a.col) > 1 || Math.abs(r.row - a.row) !== 1) {
        continue;
      }

      const backRow = a.piece.color === 'w' ? 0 : 7;
      const forwardPromo =
        r.piece.type === 'p' && a.piece.type !== 'p' && a.row === backRow;
      const backwardPromo =
        a.piece.type === 'p' && r.piece.type !== 'p' && r.row === backRow;

      if (forwardPromo || backwardPromo) {
        usedRemoved.add(ri);
        usedAdded.add(ai);
        const { deltaCols, deltaRows } = toVisualGridDelta(
          r.row,
          r.col,
          a.row,
          a.col,
          orientation
        );
        transitions.push({
          from: r.square,
          to: a.square,
          deltaCols,
          deltaRows,
        });
        break;
      }
    }
  }

  return transitions;
}

interface ChessBoardProps {
  fen: string;
  interactive: boolean;
  controllableSides: PieceColor[];
  orientation?: PieceColor;
  showCoordinates?: boolean;
  lastMove?: { from: Square; to: Square } | null;
  bestMoveArrow?: BoardArrow | null;
  hintArrow?: BoardArrow | null;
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

interface RightClickDrawState {
  from: Square;
  color: string;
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

function buildArrowGeometry(arrow: BoardArrow, orientation: PieceColor) {
  const start = squareToCoords(arrow.from, orientation);
  const end = squareToCoords(arrow.to, orientation);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return null;

  const trim = 22;
  const ux = dx / len;
  const uy = dy / len;

  return {
    x1: start.x + ux * 16,
    y1: start.y + uy * 16,
    x2: end.x - ux * trim,
    y2: end.y - uy * trim,
    color: arrow.color ?? 'rgba(126, 178, 73, 0.88)',
  };
}

export function ChessBoard({
  fen,
  interactive,
  controllableSides,
  orientation = 'w',
  showCoordinates = true,
  lastMove,
  bestMoveArrow,
  hintArrow,
  moveBadge,
  onMoveAttempt,
}: ChessBoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  const pieceRefs = useRef<Map<Square, HTMLDivElement>>(new Map());
  const activeAnimsRef = useRef<Map<Square, Animation>>(new Map());
  const prevFenRef = useRef<string>(fen);
  const prevOrientationRef = useRef<PieceColor>(orientation);
  const suppressClickRef = useRef(false);
  const rightDrawRef = useRef<RightClickDrawState | null>(null);

  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [markedSquares, setMarkedSquares] = useState<Set<Square>>(
    () => new Set()
  );
  const [userArrows, setUserArrows] = useState<BoardArrow[]>([]);

  const matrix = useMemo(() => getBoardMatrix(fen), [fen]);
  const turn = useMemo(() => getTurn(fen), [fen]);
  const checkedKingSquare = useMemo(() => getCheckedKingSquare(fen), [fen]);

  const displayFiles = orientation === 'b' ? REVERSED_FILES : FILES;
  const displayRanks = orientation === 'b' ? REVERSED_RANKS : RANKS;

  const canControlTurn = interactive && controllableSides.includes(turn);

  useEffect(() => {
    setSelectedSquare(null);
    setDragState(null);
    setMarkedSquares(new Set());
    setUserArrows([]);
  }, [fen, orientation, controllableSides]);

  // Boyama öncesi FLIP kayma animasyonu: GPU transform ile sıfır çift taş ve sıfır titreme
  useLayoutEffect(() => {
    const prevFen = prevFenRef.current;
    const prevOrientation = prevOrientationRef.current;
    prevFenRef.current = fen;
    prevOrientationRef.current = orientation;

    for (const [sq, anim] of activeAnimsRef.current.entries()) {
      anim.cancel();
      pieceRefs.current.get(sq)?.classList.remove('sliding');
    }
    activeAnimsRef.current.clear();

    if (prevOrientation !== orientation || prevFen === fen) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    const transitions = computePieceTransitions(prevFen, fen, orientation);
    if (transitions.length === 0) return;

    const squareW = rect.width / 8;
    const squareH = rect.height / 8;

    for (const t of transitions) {
      const el = pieceRefs.current.get(t.to);
      if (!el || typeof el.animate !== 'function') continue;

      const startX = t.deltaCols * squareW;
      const startY = t.deltaRows * squareH;

      el.classList.add('sliding');
      const anim = el.animate(
        [
          { transform: `translate3d(${startX}px, ${startY}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        {
          duration: SLIDE_DURATION_MS,
          easing: SLIDE_EASING,
        }
      );

      const cleanup = () => {
        el.classList.remove('sliding');
        if (activeAnimsRef.current.get(t.to) === anim) {
          activeAnimsRef.current.delete(t.to);
        }
      };

      anim.onfinish = cleanup;
      anim.oncancel = cleanup;
      activeAnimsRef.current.set(t.to, anim);
    }
  }, [fen, orientation]);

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

  const clearAnnotations = () => {
    if (markedSquares.size > 0) setMarkedSquares(new Set());
    if (userArrows.length > 0) setUserArrows([]);
  };

  const handleBoardMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      const sq = getSquareFromPoint(e.clientX, e.clientY);
      if (!sq) return;
      const color = e.shiftKey
        ? 'rgba(126, 178, 73, 0.85)'
        : e.altKey
          ? 'rgba(92, 156, 230, 0.85)'
          : 'rgba(223, 132, 44, 0.86)';
      rightDrawRef.current = { from: sq, color };
    }
  };

  const handleBoardMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 2 || !rightDrawRef.current) return;
    const start = rightDrawRef.current;
    rightDrawRef.current = null;

    const target = getSquareFromPoint(e.clientX, e.clientY);
    if (!target) return;

    if (target === start.from) {
      setMarkedSquares((prev) => {
        const next = new Set(prev);
        if (next.has(target)) next.delete(target);
        else next.add(target);
        return next;
      });
    } else {
      setUserArrows((prev) => {
        const existsIdx = prev.findIndex(
          (a) => a.from === start.from && a.to === target
        );
        if (existsIdx >= 0) {
          return prev.filter((_, i) => i !== existsIdx);
        }
        return [...prev, { from: start.from, to: target, color: start.color }];
      });
    }
  };

  const handleSquareClick = (square: Square, piece: BoardPiece | null) => {
    clearAnnotations();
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

    clearAnnotations();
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

  const renderedArrows = useMemo(() => {
    const list: Array<{
      id: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
    }> = [];

    if (bestMoveArrow) {
      const geom = buildArrowGeometry(bestMoveArrow, orientation);
      if (geom) list.push({ id: 'best', ...geom });
    }
    if (hintArrow) {
      const geom = buildArrowGeometry(hintArrow, orientation);
      if (geom) list.push({ id: 'hint', ...geom });
    }
    userArrows.forEach((ua, idx) => {
      const geom = buildArrowGeometry(ua, orientation);
      if (geom) list.push({ id: `usr-${idx}`, ...geom });
    });

    return list;
  }, [bestMoveArrow, hintArrow, userArrows, orientation]);

  return (
    <div
      className="board-frame"
      ref={boardRef}
      onContextMenu={(e) => e.preventDefault()}
      onMouseDown={handleBoardMouseDown}
      onMouseUp={handleBoardMouseUp}
    >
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
            const isMarked = markedSquares.has(square);
            const legal = legalTargets.get(square);
            const isDraggingSource = Boolean(
              dragState?.moved && dragState.from === square
            );
            const showBadge = moveBadge?.square === square;
            const isBrilliantSquare =
              showBadge && moveBadge?.badge.id === 'brilliant';
            const canMovePiece = canInteractWithPiece(piece);

            const classes = [
              'square',
              isDark ? 'dark' : '',
              isLastMove ? 'last-move' : '',
              isSelected ? 'selected' : '',
              isInCheck ? 'in-check' : '',
              isMarked ? 'right-marked' : '',
              isBrilliantSquare ? 'brilliant-square' : '',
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
                {showCoordinates && visualCol === 0 && (
                  <span className="square-coord-rank" aria-hidden="true">
                    {rank}
                  </span>
                )}
                {showCoordinates && visualRow === 7 && (
                  <span className="square-coord-file" aria-hidden="true">
                    {file}
                  </span>
                )}

                {isBrilliantSquare && (
                  <span
                    key={`br-fx-${square}-${moveBadge.ply ?? fen}`}
                    className="brilliant-fx-layer"
                    aria-hidden="true"
                  >
                    <span className="brilliant-ripple" />
                    <span className="brilliant-spark brilliant-spark-1">
                      <DiamondSparkIcon size={10} />
                    </span>
                    <span className="brilliant-spark brilliant-spark-2">
                      <DiamondSparkIcon size={8} />
                    </span>
                    <span className="brilliant-spark brilliant-spark-3">
                      <DiamondSparkIcon size={9} />
                    </span>
                    <span className="brilliant-spark brilliant-spark-4">
                      <DiamondSparkIcon size={7} />
                    </span>
                  </span>
                )}

                {piece && (
                  <div
                    ref={(node) => {
                      if (node) {
                        pieceRefs.current.set(square, node);
                      } else {
                        pieceRefs.current.delete(square);
                      }
                    }}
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
                    key={`badge-${square}-${moveBadge.ply ?? moveBadge.badge.id}`}
                    className={`square-badge${
                      isBrilliantSquare ? ' is-brilliant' : ''
                    }`}
                    style={{
                      backgroundColor: moveBadge.badge.bgColor,
                      color: moveBadge.badge.color,
                    }}
                    title={moveBadge.badge.label}
                    aria-label={moveBadge.badge.label}
                  >
                    <BadgeIcon
                      classification={moveBadge.badge.id}
                      size={isBrilliantSquare ? 14 : 12}
                    />
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>

      {renderedArrows.length > 0 && (
        <svg
          className="board-arrow-overlay"
          viewBox="0 0 800 800"
          aria-hidden="true"
        >
          <defs>
            {renderedArrows.map((a) => (
              <marker
                key={a.id}
                id={`arrowhead-${a.id}`}
                markerWidth="4.2"
                markerHeight="4.2"
                refX="1.8"
                refY="2.1"
                orient="auto"
              >
                <polygon points="0 0, 4.2 2.1, 0 4.2" fill={a.color} />
              </marker>
            ))}
          </defs>
          {renderedArrows.map((a) => (
            <line
              key={a.id}
              x1={a.x1}
              y1={a.y1}
              x2={a.x2}
              y2={a.y2}
              stroke={a.color}
              strokeWidth="15"
              strokeLinecap="round"
              markerEnd={`url(#arrowhead-${a.id})`}
            />
          ))}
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

