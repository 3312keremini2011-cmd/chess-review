import { Chess, type Square } from 'chess.js';
import type {
  BoardPiece,
  GameEndReason,
  GameMetadata,
  GameResult,
  MaterialSummary,
  MoveAttempt,
  PieceColor,
  PieceType,
  PromotionPiece,
  RecordedMove,
} from '../types/chess';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const INITIAL_PIECE_COUNTS: Record<Exclude<PieceType, 'k'>, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const CAPTURE_SORT_ORDER: Exclude<PieceType, 'k'>[] = ['q', 'r', 'b', 'n', 'p'];

export function toUci(from: Square, to: Square, promotion?: PromotionPiece): string {
  return `${from}${to}${promotion ?? ''}`;
}

export function parseUci(uci: string): MoveAttempt | null {
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2) as Square;
  const to = uci.slice(2, 4) as Square;
  const promo = uci.length >= 5 ? (uci[4] as PromotionPiece) : undefined;
  return { from, to, promotion: promo };
}

export function uciToSan(fen: string, uci: string): string | undefined {
  const parsed = parseUci(uci);
  if (!parsed) return undefined;
  try {
    const chess = new Chess(fen);
    const move = chess.move({
      from: parsed.from,
      to: parsed.to,
      promotion: parsed.promotion,
    });
    return move?.san;
  } catch {
    return undefined;
  }
}

export function getLegalTargets(fen: string, square: Square): {
  square: Square;
  isCapture: boolean;
  isPromotion: boolean;
}[] {
  const chess = new Chess(fen);
  const moves = chess.moves({ square, verbose: true });
  const byTarget = new Map<
    Square,
    { square: Square; isCapture: boolean; isPromotion: boolean }
  >();

  for (const m of moves) {
    const existing = byTarget.get(m.to);
    const isCapture = Boolean(m.captured) || m.flags.includes('e');
    const isPromotion = Boolean(m.promotion);
    if (!existing) {
      byTarget.set(m.to, { square: m.to, isCapture, isPromotion });
    } else if (isPromotion) {
      existing.isPromotion = true;
    }
  }

  return Array.from(byTarget.values());
}

export function isPromotionMove(fen: string, from: Square, to: Square): boolean {
  const chess = new Chess(fen);
  const moves = chess.moves({ square: from, verbose: true });
  return moves.some((m) => m.to === to && Boolean(m.promotion));
}

export function applyMove(
  fen: string,
  attempt: MoveAttempt,
  ply: number
): RecordedMove | null {
  const chess = new Chess(fen);
  try {
    const result = chess.move({
      from: attempt.from,
      to: attempt.to,
      promotion: attempt.promotion,
    });
    if (!result) return null;

    return {
      ply,
      moveNumber: Math.ceil(ply / 2),
      color: result.color as PieceColor,
      from: result.from,
      to: result.to,
      piece: result.piece as PieceType,
      captured: result.captured as PieceType | undefined,
      promotion: result.promotion as PromotionPiece | undefined,
      san: result.san,
      uci: toUci(
        result.from,
        result.to,
        result.promotion as PromotionPiece | undefined
      ),
      fenBefore: fen,
      fenAfter: chess.fen(),
      flags: result.flags,
    };
  } catch {
    return null;
  }
}

export interface GameEndOverride {
  winner: PieceColor | 'draw';
  reason: 'timeout' | 'draw_agreement' | 'resignation';
  message?: string;
}

export function evaluateGameResult(
  fen: string,
  resignedBy?: PieceColor | null,
  historyFens?: string[],
  overrideEnd?: GameEndOverride | null
): GameResult {
  if (overrideEnd) {
    const defaultMessage =
      overrideEnd.reason === 'draw_agreement'
        ? 'Draw — By agreement'
        : overrideEnd.reason === 'timeout'
          ? overrideEnd.winner === 'w'
            ? 'Time Out — White wins'
            : overrideEnd.winner === 'b'
              ? 'Time Out — Black wins'
              : 'Draw — Time expired'
          : overrideEnd.winner === 'w'
            ? 'Black resigned — White wins'
            : 'White resigned — Black wins';

    return {
      status: 'finished',
      winner: overrideEnd.winner,
      reason: overrideEnd.reason,
      message: overrideEnd.message ?? defaultMessage,
    };
  }

  if (resignedBy) {
    const winner: PieceColor = resignedBy === 'w' ? 'b' : 'w';
    return {
      status: 'finished',
      winner,
      reason: 'resignation',
      message:
        resignedBy === 'w'
          ? 'White resigned — Black wins'
          : 'Black resigned — White wins',
    };
  }

  const chess = new Chess(fen);

  if (chess.isCheckmate()) {
    const loser = chess.turn() as PieceColor;
    const winner: PieceColor = loser === 'w' ? 'b' : 'w';
    return {
      status: 'finished',
      winner,
      reason: 'checkmate',
      message:
        winner === 'w' ? 'Checkmate — White wins' : 'Checkmate — Black wins',
    };
  }

  if (chess.isStalemate()) {
    return {
      status: 'finished',
      winner: 'draw',
      reason: 'stalemate',
      message: 'Draw — Stalemate',
    };
  }

  if (chess.isInsufficientMaterial()) {
    return {
      status: 'finished',
      winner: 'draw',
      reason: 'insufficient_material',
      message: 'Draw — Insufficient material',
    };
  }

  // Threefold repetition (first 4 FEN fields: placement, turn, castling, en passant)
  if (historyFens && historyFens.length > 0) {
    const normalizeKey = (f: string) => f.split(' ').slice(0, 4).join(' ');
    const currentKey = normalizeKey(fen);
    let occurrences = 0;
    for (const f of historyFens) {
      if (normalizeKey(f) === currentKey) occurrences++;
    }
    if (occurrences >= 3) {
      return {
        status: 'finished',
        winner: 'draw',
        reason: 'threefold_repetition',
        message: 'Draw — Threefold repetition',
      };
    }
  }

  // Fifty-move rule (halfmove clock >= 100)
  const halfMoveClock = Number(fen.split(' ')[4] ?? 0);
  if (halfMoveClock >= 100) {
    return {
      status: 'finished',
      winner: 'draw',
      reason: 'fifty_move_rule',
      message: 'Draw — 50-move rule',
    };
  }

  if (chess.isDraw()) {
    return {
      status: 'finished',
      winner: 'draw',
      reason: 'draw',
      message: 'Draw',
    };
  }

  return { status: 'playing' };
}

export function getBoardMatrix(fen: string): (BoardPiece | null)[][] {
  const chess = new Chess(fen);
  return chess.board().map((row) =>
    row.map((cell) =>
      cell
        ? { type: cell.type as PieceType, color: cell.color as PieceColor }
        : null
    )
  );
}

export function getCheckedKingSquare(fen: string): Square | null {
  const chess = new Chess(fen);
  if (!chess.inCheck()) return null;
  const turn = chess.turn();
  const board = chess.board();
  for (const row of board) {
    for (const cell of row) {
      if (cell && cell.type === 'k' && cell.color === turn) {
        return cell.square;
      }
    }
  }
  return null;
}

export function getMaterialSummary(fen: string): MaterialSummary {
  const chess = new Chess(fen);
  const onBoard: Record<PieceColor, Record<Exclude<PieceType, 'k'>, number>> = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };

  let whiteMaterial = 0;
  let blackMaterial = 0;

  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.type === 'k') continue;
      const piece = cell.type as Exclude<PieceType, 'k'>;
      const color = cell.color as PieceColor;
      onBoard[color][piece]++;
      if (color === 'w') {
        whiteMaterial += PIECE_VALUES[piece];
      } else {
        blackMaterial += PIECE_VALUES[piece];
      }
    }
  }

  const capturedByWhite: PieceType[] = [];
  const capturedByBlack: PieceType[] = [];

  for (const piece of CAPTURE_SORT_ORDER) {
    const missingBlack = Math.max(0, INITIAL_PIECE_COUNTS[piece] - onBoard.b[piece]);
    for (let i = 0; i < missingBlack; i++) capturedByWhite.push(piece);

    const missingWhite = Math.max(0, INITIAL_PIECE_COUNTS[piece] - onBoard.w[piece]);
    for (let i = 0; i < missingWhite; i++) capturedByBlack.push(piece);
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: whiteMaterial - blackMaterial,
  };
}

export function getMaterialScore(fen: string, color: PieceColor): number {
  const chess = new Chess(fen);
  let total = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === color) {
        total += PIECE_VALUES[cell.type as PieceType];
      }
    }
  }
  return total;
}

export function getTurn(fen: string): PieceColor {
  return (fen.split(' ')[1] as PieceColor) || 'w';
}

export function movesToPgn(moves: RecordedMove[]): string {
  if (moves.length === 0) return '';
  const chess = new Chess();
  for (const m of moves) {
    chess.move({
      from: m.from,
      to: m.to,
      promotion: m.promotion,
    });
  }
  return chess.pgn();
}

export function pgnToRecordedMoves(pgn: string): RecordedMove[] | null {
  const trimmed = pgn.trim();
  if (!trimmed) return [];

  try {
    const parser = new Chess();
    parser.loadPgn(trimmed);
    const verboseHistory = parser.history({ verbose: true });

    const recorded: RecordedMove[] = [];
    let fen = START_FEN;

    for (let i = 0; i < verboseHistory.length; i++) {
      const h = verboseHistory[i];
      const next = applyMove(
        fen,
        {
          from: h.from,
          to: h.to,
          promotion: h.promotion as PromotionPiece | undefined,
        },
        i + 1
      );
      if (!next) return null;
      recorded.push(next);
      fen = next.fenAfter;
    }

    return recorded;
  } catch {
    return null;
  }
}

export function isValidFen(fen: string): boolean {
  const trimmed = fen.trim();
  if (!trimmed) return false;
  try {
    new Chess(trimmed);
    return true;
  } catch {
    return false;
  }
}

export interface ParsedPgnGame {
  startFen: string;
  moves: RecordedMove[];
  headers: Record<string, string>;
  metadata: GameMetadata;
  headerOverrideEnd: GameEndOverride | null;
}

function extractPgnHeaders(rawPgn: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const headerRegex = /^\s*\[\s*([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\])*)"\s*\]\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = headerRegex.exec(rawPgn)) !== null) {
    const key = match[1];
    const value = match[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    headers[key] = value;
  }
  return headers;
}

function parseOptionalElo(raw?: string): number | undefined {
  if (!raw) return undefined;
  const n = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(n) || n <= 0 || n > 4000) return undefined;
  return n;
}

function extractOpeningFromEcoUrl(ecoUrl?: string): string | undefined {
  if (!ecoUrl) return undefined;
  const match = ecoUrl.match(/\/openings\/([^/?#]+)/i);
  if (!match) return undefined;
  return decodeURIComponent(match[1])
    .replace(/-/g, ' ')
    .replace(/\b\d+\.\.\.?\s*.*$/, '')
    .trim();
}

function inferOverrideFromHeaders(
  headers: Record<string, string>,
  finalFen: string,
  historyFens: string[]
): GameEndOverride | null {
  // Eğer konum zaten tahta kurallarıyla (mat/pat/beraberlik) bitmişse override gerekmez
  const natural = evaluateGameResult(finalFen, null, historyFens);
  if (natural.status === 'finished') return null;

  const result = headers.Result?.trim();
  const termination = headers.Termination?.toLowerCase() ?? '';

  if (result === '1-0' || result === '0-1') {
    const winner: PieceColor = result === '1-0' ? 'w' : 'b';
    const isTimeout =
      termination.includes('time') || termination.includes('süre');
    const reason: 'timeout' | 'resignation' = isTimeout
      ? 'timeout'
      : 'resignation';
    const winnerLabel = winner === 'w' ? 'White' : 'Black';
    const message = isTimeout
      ? `Time Out — ${winnerLabel} wins`
      : `${winner === 'w' ? 'Black' : 'White'} resigned — ${winnerLabel} wins`;
    return { winner, reason, message };
  }

  if (result === '1/2-1/2') {
    return {
      winner: 'draw',
      reason: 'draw_agreement',
      message: 'Draw — By agreement',
    };
  }

  return null;
}

/**
 * Standart ve Chess.com biçimli PGN metnini (başlıklar, saat yorumları, özel FEN dahil)
 * doğrulayarak RecordedMove dizisine ve oyun üst verisine dönüştürür.
 */
export function parsePgnGame(
  rawPgn: string,
  source: GameMetadata['source'] = 'pgn'
): ParsedPgnGame | null {
  const cleaned = rawPgn.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return null;

  const headers = extractPgnHeaders(cleaned);
  const customFen =
    headers.FEN && isValidFen(headers.FEN) ? headers.FEN.trim() : START_FEN;

  try {
    const parser = new Chess();
    parser.loadPgn(cleaned);
    const verboseHistory = parser.history({ verbose: true });

    const recorded: RecordedMove[] = [];
    let fen = customFen;

    for (let i = 0; i < verboseHistory.length; i++) {
      const h = verboseHistory[i];
      const next = applyMove(
        fen,
        {
          from: h.from,
          to: h.to,
          promotion: h.promotion as PromotionPiece | undefined,
        },
        i + 1
      );
      if (!next) return null;
      recorded.push(next);
      fen = next.fenAfter;
    }

    const historyFens = [customFen, ...recorded.map((m) => m.fenAfter)];
    const openingName =
      headers.Opening?.trim() || extractOpeningFromEcoUrl(headers.ECOUrl);

    const metadata: GameMetadata = {
      whiteName:
        headers.White && headers.White !== '?' ? headers.White.trim() : undefined,
      blackName:
        headers.Black && headers.Black !== '?' ? headers.Black.trim() : undefined,
      whiteElo: parseOptionalElo(headers.WhiteElo),
      blackElo: parseOptionalElo(headers.BlackElo),
      whiteTitle: headers.WhiteTitle?.trim() || undefined,
      blackTitle: headers.BlackTitle?.trim() || undefined,
      event:
        headers.Event && headers.Event !== '?' ? headers.Event.trim() : undefined,
      date:
        headers.Date && headers.Date !== '????.??.??'
          ? headers.Date.trim()
          : undefined,
      eco: headers.ECO?.trim() || undefined,
      opening: openingName || undefined,
      timeControl: headers.TimeControl?.trim() || undefined,
      resultHeader: headers.Result?.trim() || undefined,
      source,
    };

    const headerOverrideEnd =
      recorded.length > 0
        ? inferOverrideFromHeaders(headers, fen, historyFens)
        : null;

    return {
      startFen: customFen,
      moves: recorded,
      headers,
      metadata,
      headerOverrideEnd,
    };
  } catch {
    return null;
  }
}

export function exportGameToPgn(
  moves: RecordedMove[],
  metadata?: GameMetadata,
  gameResult?: GameResult,
  startFen: string = START_FEN
): string {
  const chess = new Chess(startFen);
  for (const m of moves) {
    chess.move({
      from: m.from,
      to: m.to,
      promotion: m.promotion,
    });
  }

  const now = new Date();
  const today = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;

  const resultTag =
    gameResult?.status === 'finished'
      ? gameResult.winner === 'w'
        ? '1-0'
        : gameResult.winner === 'b'
          ? '0-1'
          : '1/2-1/2'
      : metadata?.resultHeader || '*';

  const headerLines: string[] = [
    `[Event "${metadata?.event || 'BriChess Match'}"]`,
    `[Site "BriChess"]`,
    `[Date "${metadata?.date || today}"]`,
    `[White "${metadata?.whiteName || 'White'}"]`,
    `[Black "${metadata?.blackName || 'Black'}"]`,
    `[Result "${resultTag}"]`,
  ];

  if (metadata?.whiteElo) {
    headerLines.push(`[WhiteElo "${metadata.whiteElo}"]`);
  }
  if (metadata?.blackElo) {
    headerLines.push(`[BlackElo "${metadata.blackElo}"]`);
  }
  if (metadata?.eco) {
    headerLines.push(`[ECO "${metadata.eco}"]`);
  }
  if (metadata?.opening) {
    headerLines.push(`[Opening "${metadata.opening}"]`);
  }
  if (metadata?.timeControl) {
    headerLines.push(`[TimeControl "${metadata.timeControl}"]`);
  }
  if (startFen !== START_FEN) {
    headerLines.push(`[SetUp "1"]`);
    headerLines.push(`[FEN "${startFen}"]`);
  }

  // chess.pgn() hamle metnini çıkar (varsa otomatik başlıkları ve sondaki sonuç belirtecini temizle)
  const rawBody = chess
    .pgn()
    .replace(/^(\[[^\]]*\]\s*\n?)+/g, '')
    .replace(/\s*(1-0|0-1|1\/2-1\/2|\*)\s*$/, '')
    .trim();

  const moveText = rawBody ? `${rawBody} ${resultTag}` : resultTag;

  return `${headerLines.join('\n')}\n\n${moveText}`;
}

export type { GameEndReason };


