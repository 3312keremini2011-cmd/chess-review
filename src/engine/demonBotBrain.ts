import { Chess } from 'chess.js';
import type { MoveAttempt, PieceColor, PromotionPiece } from '../types/chess';
import type { EvalScore, PvLine } from '../types/review';
import { parseUci } from '../core/chessRules';
import type { SearchSpec } from './stockfishClient';
import type { DemonBotEvent } from './demonBotTaunts';

export type DemonBotPlayStyle = 'cat_and_mouse' | 'ruthless';
export type DemonBotPhase =
  | 'troll_opening'
  | 'crushing'
  | 'cat_and_mouse'
  | 'forced';

export const CAT_AND_MOUSE_ENTRY_CP = 500;
export const CAT_AND_MOUSE_MIN_CANDIDATE_CP = 450;
export const CAT_AND_MOUSE_MAX_HALFMOVE = 65;
export const CAT_AND_MOUSE_MIN_TIME_MS = 25_000;
export const CAT_AND_MOUSE_MAX_STREAK = 7;
export const DEMON_BOT_BLUNDER_DELTA_CP = 220;

export const DEMON_BOT_WHITE_TROLL_OPENINGS: readonly string[] = [
  'a2a3',
  'h2h3',
  'e2e3',
  'b2b3',
  'b1c3',
];

export const DEMON_BOT_BLACK_TROLL_OPENINGS: readonly string[] = [
  'a7a6',
  'h7h6',
  'b7b6',
  'e7e6',
];

export function normalizePositionKey(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return parts.slice(0, 4).join(' ');
}

export function getHalfmoveClockFromFen(fen: string): number {
  const parts = fen.trim().split(/\s+/);
  const raw = Number(parts[4]);
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

export function buildPositionKeyCounts(
  historyFens: readonly string[]
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const fen of historyFens) {
    const key = normalizePositionKey(fen);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function evalScoreToBotCp(
  score: EvalScore,
  botColor: PieceColor
): number {
  const sign = botColor === 'w' ? 1 : -1;
  if (score.type === 'cp') {
    return score.value * sign;
  }
  const signedMate = score.value * sign;
  if (signedMate > 0) {
    return 100_000 - Math.min(999, signedMate) * 100;
  }
  if (signedMate < 0) {
    return -100_000 + Math.min(999, Math.abs(signedMate)) * 100;
  }
  return 0;
}

export function getBotMateInMoves(
  score: EvalScore,
  botColor: PieceColor
): number | null {
  if (score.type !== 'mate') return null;
  const signed = botColor === 'w' ? score.value : -score.value;
  return signed > 0 ? signed : null;
}

export function detectCheapTrick(
  fen: string,
  uciMoves: readonly string[],
  botColor: PieceColor
): boolean {
  if (uciMoves.length === 0 || uciMoves.length > 10) return false;

  const playerMoves = uciMoves.filter((_, idx) =>
    botColor === 'b' ? idx % 2 === 0 : idx % 2 === 1
  );

  if (botColor === 'b') {
    const hasEarlyQueenSortie = playerMoves.some(
      (m) =>
        m === 'd1h5' ||
        m === 'd1f3' ||
        (m.endsWith('h5') && m.startsWith('d1'))
    );
    if (hasEarlyQueenSortie) return true;

    const hasBc4 = playerMoves.includes('f1c4');
    const hasNg5 = playerMoves.some((m) => m === 'f3g5' || m === 'e4g5');
    if (hasBc4 && hasNg5) return true;
  } else {
    const hasEarlyQueenSortie = playerMoves.some(
      (m) => m === 'd8h4' || m === 'd8f6'
    );
    if (hasEarlyQueenSortie) return true;

    const hasBc5 = playerMoves.includes('f8c5');
    const hasNg4 = playerMoves.some((m) => m === 'f6g4' || m === 'e5g4');
    if (hasBc5 && hasNg4) return true;
  }

  try {
    const chess = new Chess(fen);
    const playerColor: PieceColor = botColor === 'w' ? 'b' : 'w';
    const queenTargets =
      playerColor === 'w' ? (['h5', 'f3'] as const) : (['h4', 'f6'] as const);
    for (const sq of queenTargets) {
      const piece = chess.get(sq);
      if (piece && piece.color === playerColor && piece.type === 'q') {
        return true;
      }
    }
  } catch {
    // Ignore invalid FEN
  }

  return false;
}

export interface TrollOpeningSelection {
  move: MoveAttempt | null;
  cheapTrickDetected: boolean;
}

export function pickDemonBotOpeningMove(params: {
  fen: string;
  nextPly: number;
  uciMoves: readonly string[];
  botColor: PieceColor;
  playStyle: DemonBotPlayStyle;
  rng?: () => number;
}): TrollOpeningSelection {
  const {
    fen,
    nextPly,
    uciMoves,
    botColor,
    playStyle,
    rng = Math.random,
  } = params;

  const cheapTrickDetected = detectCheapTrick(fen, uciMoves, botColor);

  if (playStyle !== 'cat_and_mouse') {
    return { move: null, cheapTrickDetected };
  }

  if (cheapTrickDetected) {
    return { move: null, cheapTrickDetected: true };
  }

  if (nextPly < 1 || nextPly > 4) {
    return { move: null, cheapTrickDetected: false };
  }

  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return { move: null, cheapTrickDetected: false };
  }

  if (chess.isCheck()) {
    return { move: null, cheapTrickDetected: false };
  }

  const legalMoves = chess.moves({ verbose: true });
  const legalByUci = new Map<string, MoveAttempt>();
  for (const m of legalMoves) {
    const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
    legalByUci.set(uci, {
      from: m.from,
      to: m.to,
      promotion: m.promotion as PromotionPiece | undefined,
    });
  }

  const pool =
    botColor === 'w'
      ? DEMON_BOT_WHITE_TROLL_OPENINGS
      : DEMON_BOT_BLACK_TROLL_OPENINGS;

  if (nextPly >= 3) {
    const oppColor: PieceColor = botColor === 'w' ? 'b' : 'w';
    const hasCaptureAvailable = legalMoves.some((m) => Boolean(m.captured));
    if (hasCaptureAvailable) {
      return { move: null, cheapTrickDetected: false };
    }
    const board = chess.board();
    for (const row of board) {
      for (const cell of row) {
        if (cell && cell.color === botColor && cell.type !== 'k') {
          if (chess.isAttacked(cell.square, oppColor)) {
            return { move: null, cheapTrickDetected: false };
          }
        }
      }
    }
    if (rng() >= 0.5) {
      return { move: null, cheapTrickDetected: false };
    }
  }

  const candidates: MoveAttempt[] = [];
  for (const uci of pool) {
    const attempt = legalByUci.get(uci);
    if (!attempt) continue;
    try {
      const sim = new Chess(fen);
      sim.move(attempt);
      const oppColor: PieceColor = botColor === 'w' ? 'b' : 'w';
      if (
        sim.isAttacked(attempt.to, oppColor) &&
        !sim.isAttacked(attempt.to, botColor)
      ) {
        continue;
      }
      candidates.push(attempt);
    } catch {
      continue;
    }
  }

  if (candidates.length === 0) {
    return { move: null, cheapTrickDetected: false };
  }

  const idx = Math.min(
    candidates.length - 1,
    Math.max(0, Math.floor(rng() * candidates.length))
  );
  return {
    move: candidates[idx],
    cheapTrickDetected: false,
  };
}

export function planDemonBotSearchSpec(params: {
  clocks: { w: number; b: number } | null;
  incrementMs: number;
  botColor: PieceColor;
  playStyle: DemonBotPlayStyle;
  pieceCount: number;
}): SearchSpec {
  const { clocks, incrementMs, botColor, playStyle, pieceCount } = params;

  if (clocks) {
    const botTimeMs = Math.max(50, Math.round(clocks[botColor]));
    const maxMovetimeMs =
      botTimeMs < 20_000
        ? Math.max(
            150,
            Math.min(900, Math.round(botTimeMs * 0.08 + incrementMs * 0.5))
          )
        : botTimeMs < 90_000
          ? 2800
          : 5500;

    return {
      mode: 'clock',
      wtimeMs: Math.max(50, Math.round(clocks.w)),
      btimeMs: Math.max(50, Math.round(clocks.b)),
      wincMs: Math.max(0, Math.round(incrementMs)),
      bincMs: Math.max(0, Math.round(incrementMs)),
      maxMovetimeMs,
    };
  }

  const baseMs = pieceCount <= 12 ? 1850 : pieceCount <= 22 ? 2300 : 2650;
  const movetimeMs =
    playStyle === 'ruthless' ? Math.min(2800, baseMs + 150) : baseMs;

  return {
    mode: 'movetime',
    movetimeMs,
  };
}

export interface CatAndMouseGateParams {
  playStyle: DemonBotPlayStyle;
  botEvalCp: number;
  halfmoveClock: number;
  remainingBotTimeMs: number | null;
  catAndMouseStreak: number;
}

export function shouldActivateCatAndMouse(
  params: CatAndMouseGateParams
): boolean {
  const {
    playStyle,
    botEvalCp,
    halfmoveClock,
    remainingBotTimeMs,
    catAndMouseStreak,
  } = params;

  if (playStyle !== 'cat_and_mouse') return false;
  if (botEvalCp < CAT_AND_MOUSE_ENTRY_CP) return false;
  if (halfmoveClock >= CAT_AND_MOUSE_MAX_HALFMOVE) return false;
  if (
    remainingBotTimeMs !== null &&
    remainingBotTimeMs < CAT_AND_MOUSE_MIN_TIME_MS
  ) {
    return false;
  }
  if (catAndMouseStreak >= CAT_AND_MOUSE_MAX_STREAK) return false;

  return true;
}

export function findUnderpromotionMate(fen: string): MoveAttempt | null {
  try {
    const chess = new Chess(fen);
    const legal = chess.moves({ verbose: true });
    for (const m of legal) {
      if (m.promotion !== 'n' && m.promotion !== 'b') continue;
      const sim = new Chess(fen);
      sim.move({ from: m.from, to: m.to, promotion: m.promotion });
      if (sim.isCheckmate()) {
        return {
          from: m.from,
          to: m.to,
          promotion: m.promotion as PromotionPiece,
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export interface CatAndMouseSelectionResult {
  move: MoveAttempt;
  usedCatAndMouse: boolean;
  nextCatAndMouseStreak: number;
  eventTag: DemonBotEvent | null;
  selectedLineScore: EvalScore;
}

function countNonKingOpponentPieces(
  chess: Chess,
  oppColor: PieceColor
): number {
  let count = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === oppColor && cell.type !== 'k') {
        count++;
      }
    }
  }
  return count;
}

function countBotQueens(chess: Chess, botColor: PieceColor): number {
  let count = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell && cell.color === botColor && cell.type === 'q') {
        count++;
      }
    }
  }
  return count;
}

export function selectCatAndMouseMove(params: {
  fen: string;
  historyFens: readonly string[];
  lines: readonly PvLine[];
  bestMoveUci: string;
  botColor: PieceColor;
  playStyle: DemonBotPlayStyle;
  halfmoveClock?: number;
  remainingBotTimeMs: number | null;
  catAndMouseStreak: number;
}): CatAndMouseSelectionResult | null {
  const {
    fen,
    historyFens,
    lines,
    bestMoveUci,
    botColor,
    playStyle,
    remainingBotTimeMs,
    catAndMouseStreak,
  } = params;

  const halfmoveClock = params.halfmoveClock ?? getHalfmoveClockFromFen(fen);
  const primaryLine = lines[0];
  const fallbackUci = bestMoveUci || primaryLine?.bestMoveUci || '';
  const fallbackAttempt = parseUci(fallbackUci);

  const primaryScore: EvalScore = primaryLine?.score ?? { type: 'cp', value: 0 };
  const primaryBotCp = evalScoreToBotCp(primaryScore, botColor);

  if (playStyle === 'ruthless') {
    if (!fallbackAttempt) return null;
    return {
      move: fallbackAttempt,
      usedCatAndMouse: false,
      nextCatAndMouseStreak: 0,
      eventTag: null,
      selectedLineScore: primaryScore,
    };
  }

  const primaryMateIn = getBotMateInMoves(primaryScore, botColor);
  const canTryFinalShow =
    catAndMouseStreak >= CAT_AND_MOUSE_MAX_STREAK || primaryMateIn === 1;
  if (canTryFinalShow) {
    const underpromoMate = findUnderpromotionMate(fen);
    if (underpromoMate) {
      return {
        move: underpromoMate,
        usedCatAndMouse: false,
        nextCatAndMouseStreak: 0,
        eventTag: 'underpromotion_mate',
        selectedLineScore: {
          type: 'mate',
          value: botColor === 'w' ? 1 : -1,
        },
      };
    }
  }

  if (
    !shouldActivateCatAndMouse({
      playStyle,
      botEvalCp: primaryBotCp,
      halfmoveClock,
      remainingBotTimeMs,
      catAndMouseStreak,
    })
  ) {
    if (!fallbackAttempt) return null;
    return {
      move: fallbackAttempt,
      usedCatAndMouse: false,
      nextCatAndMouseStreak: 0,
      eventTag: null,
      selectedLineScore: primaryScore,
    };
  }

  const historyCounts = buildPositionKeyCounts(historyFens);
  const oppColor: PieceColor = botColor === 'w' ? 'b' : 'w';
  let baseChess: Chess;
  try {
    baseChess = new Chess(fen);
  } catch {
    if (!fallbackAttempt) return null;
    return {
      move: fallbackAttempt,
      usedCatAndMouse: false,
      nextCatAndMouseStreak: 0,
      eventTag: null,
      selectedLineScore: primaryScore,
    };
  }

  const oppPiecesBefore = countNonKingOpponentPieces(baseChess, oppColor);
  const botQueensBefore = countBotQueens(baseChess, botColor);
  const hasQuickMateAvailable = primaryMateIn !== null && primaryMateIn <= 2;

  interface ScoredCandidate {
    attempt: MoveAttempt;
    line: PvLine;
    candBotCp: number;
    tauntScore: number;
    isImmediateMate: boolean;
    isExtraQueen: boolean;
    isUnderpromoMate: boolean;
  }

  const safeCandidates: ScoredCandidate[] = [];

  for (const line of lines) {
    const attempt = parseUci(line.bestMoveUci);
    if (!attempt) continue;

    const candBotCp = evalScoreToBotCp(line.score, botColor);
    if (candBotCp < CAT_AND_MOUSE_MIN_CANDIDATE_CP) continue;

    let sim: Chess;
    let executed;
    try {
      sim = new Chess(fen);
      executed = sim.move({
        from: attempt.from,
        to: attempt.to,
        promotion: attempt.promotion,
      });
    } catch {
      continue;
    }

    const isCheckmate = sim.isCheckmate();

    if (
      !isCheckmate &&
      (sim.isStalemate() || sim.isDraw() || sim.isInsufficientMaterial())
    ) {
      continue;
    }

    const nextKey = normalizePositionKey(sim.fen());
    if ((historyCounts.get(nextKey) ?? 0) >= 1) {
      continue;
    }

    const isUnderpromoMate =
      isCheckmate && (attempt.promotion === 'n' || attempt.promotion === 'b');
    const isQueenPromo = attempt.promotion === 'q';
    const isExtraQueen = isQueenPromo && botQueensBefore >= 1;
    const isSeventhRankPawnPush =
      executed.piece === 'p' &&
      !attempt.promotion &&
      ((botColor === 'w' && attempt.to[1] === '7') ||
        (botColor === 'b' && attempt.to[1] === '2'));
    const oppLegalCount = isCheckmate ? 0 : sim.moves().length;
    const candMateIn = getBotMateInMoves(line.score, botColor);

    let tauntScore = 0;

    if (isUnderpromoMate) {
      tauntScore += 200;
    } else {
      if (executed.captured) {
        tauntScore += 35;
        if (executed.captured !== 'p') {
          tauntScore += 4;
        }
      }

      if (isQueenPromo || isSeventhRankPawnPush) {
        tauntScore += 30;
        if (isExtraQueen) {
          tauntScore += 5;
        }
      }

      if (!isCheckmate && oppLegalCount >= 1 && oppLegalCount <= 4) {
        tauntScore += 25;
      }

      const prolongsSafely =
        !isCheckmate &&
        (candMateIn === null ? candBotCp >= 900 : candMateIn >= 4);
      if (
        prolongsSafely &&
        (hasQuickMateAvailable ||
          oppPiecesBefore > 0 ||
          isQueenPromo ||
          isSeventhRankPawnPush)
      ) {
        tauntScore += 20;
      }
    }

    safeCandidates.push({
      attempt,
      line,
      candBotCp,
      tauntScore,
      isImmediateMate: isCheckmate,
      isExtraQueen: isQueenPromo,
      isUnderpromoMate,
    });
  }

  if (safeCandidates.length === 0) {
    if (!fallbackAttempt) return null;
    return {
      move: fallbackAttempt,
      usedCatAndMouse: false,
      nextCatAndMouseStreak: 0,
      eventTag: null,
      selectedLineScore: primaryScore,
    };
  }

  safeCandidates.sort((a, b) => {
    if (b.tauntScore !== a.tauntScore) return b.tauntScore - a.tauntScore;
    if (b.candBotCp !== a.candBotCp) return b.candBotCp - a.candBotCp;
    return a.line.multipv - b.line.multipv;
  });

  const chosen = safeCandidates[0];
  const eventTag: DemonBotEvent = chosen.isUnderpromoMate
    ? 'underpromotion_mate'
    : chosen.isExtraQueen
      ? 'extra_queen'
      : 'cat_and_mouse';

  return {
    move: chosen.attempt,
    usedCatAndMouse: !chosen.isImmediateMate,
    nextCatAndMouseStreak: chosen.isImmediateMate ? 0 : catAndMouseStreak + 1,
    eventTag,
    selectedLineScore: chosen.line.score,
  };
}

export function computePsychologicalDelayMs(params: {
  remainingBotTimeMs: number | null;
  playerBlundered: boolean;
  legalMoveCount: number;
  playStyle: DemonBotPlayStyle;
  elapsedMs: number;
  rng?: () => number;
  skipDelay?: boolean;
}): number {
  const {
    remainingBotTimeMs,
    playerBlundered,
    legalMoveCount,
    playStyle,
    elapsedMs,
    rng = Math.random,
    skipDelay = false,
  } = params;

  if (skipDelay) return 0;

  if (remainingBotTimeMs !== null && remainingBotTimeMs < 30_000) {
    return 0;
  }

  let targetTotalMs = 350;

  if (playerBlundered) {
    targetTotalMs = 120 + Math.floor(rng() * 141);
  } else if (
    playStyle === 'cat_and_mouse' &&
    legalMoveCount <= 2 &&
    rng() < 0.25
  ) {
    targetTotalMs = 1100 + Math.floor(rng() * 801);
  }

  return Math.max(0, targetTotalMs - Math.max(0, elapsedMs));
}
