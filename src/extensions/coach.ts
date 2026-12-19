import { Chess, type Square } from 'chess.js';
import type { PieceColor, PieceType, RecordedMove } from '../types/chess';
import type {
  EvalScore,
  GameReviewResult,
  MoveClassification,
  ReviewedMove,
} from '../types/review';
import { PIECE_VALUES } from '../core/chessRules';
import {
  getSacrificedPieceTypes,
  scoreToWinPercentWhite,
  winPercentForColor,
} from '../engine/classification';
import {
  detectCatastrophicRage,
  type RageTriggerReason,
} from '../engine/coachLive';

/**
 * Facial expression & visual aura mood for Evil Coach.
 */
export type CoachMood =
  | 'welcome'
  | 'book'
  | 'brilliant_rook'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'checkmate'
  | 'rage_lightning'
  | 'rage_laser';

/**
 * Optional kinetic celebration tag shown inside the Evil Coach card (zero copyrighted media).
 */
export type CoachHypeTag = 'rook-sacrifice' | 'brilliant-sacrifice' | null;

export interface CoachFeedback {
  headline: string;
  comment: string;
  tip?: string;
  mood: CoachMood;
  hypeTag: CoachHypeTag;
  isRookSacrifice: boolean;
}

export interface MoveAnalysisContext {
  ply: number;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  bestMoveUci: string;
  bestMoveSan?: string;
  classification: MoveClassification;
  winLoss: number;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  move?: RecordedMove;
  winBeforeMover?: number;
  winAfterMover?: number;
  openingName?: string | null;
  moverColor?: PieceColor;
}

export interface CoachCommentaryProvider {
  readonly id: string;
  getComment(ctx: MoveAnalysisContext): Promise<string | null> | string | null;
  getFeedback?(
    ctx: MoveAnalysisContext
  ): Promise<CoachFeedback | null> | CoachFeedback | null;
}

export const nullCoachProvider: CoachCommentaryProvider = {
  id: 'none',
  getComment: () => null,
  getFeedback: () => null,
};

const PIECE_NAME_EN: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

function capitalize(word: string): string {
  if (!word) return word;
  return word[0].toUpperCase() + word.slice(1);
}

function pickVariant<T>(items: readonly T[], seed: string): T {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = Math.abs(hash) % items.length;
  return items[idx];
}

function getMoverColor(ctx: MoveAnalysisContext): PieceColor {
  if (ctx.moverColor) return ctx.moverColor;
  if (ctx.move?.color) return ctx.move.color;
  const parts = ctx.fenBefore.split(' ');
  if (parts[1] === 'b') return 'b';
  if (parts[1] === 'w') return 'w';
  return ctx.ply % 2 === 1 ? 'w' : 'b';
}

function mateForMover(score: EvalScore, color: PieceColor): number | null {
  if (
    score.type !== 'mate' ||
    !Number.isFinite(score.value) ||
    score.value === 0
  ) {
    return null;
  }
  return color === 'w' ? score.value : -score.value;
}

function inferPieceFromSan(san: string): PieceType {
  const first = san[0];
  if (first === 'N') return 'n';
  if (first === 'B') return 'b';
  if (first === 'R') return 'r';
  if (first === 'Q') return 'q';
  if (first === 'K' || san.startsWith('O-O')) return 'k';
  return 'p';
}

function resolveRecordedMove(ctx: MoveAnalysisContext): RecordedMove | null {
  if (ctx.move) return ctx.move;
  if (!ctx.uci || ctx.uci.length < 4 || !ctx.fenBefore) return null;
  try {
    const chess = new Chess(ctx.fenBefore);
    const from = ctx.uci.slice(0, 2) as Square;
    const to = ctx.uci.slice(2, 4) as Square;
    const promotion =
      ctx.uci.length > 4
        ? (ctx.uci[4] as 'q' | 'r' | 'b' | 'n')
        : undefined;
    const applied = chess.move({ from, to, promotion });
    if (!applied) return null;
    return {
      ply: ctx.ply,
      moveNumber: Math.ceil(ctx.ply / 2),
      san: applied.san,
      uci: ctx.uci,
      from: applied.from,
      to: applied.to,
      color: applied.color,
      piece: applied.piece as PieceType,
      captured: applied.captured as PieceType | undefined,
      promotion: applied.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
      flags: applied.flags,
      fenBefore: ctx.fenBefore,
      fenAfter: chess.fen(),
    };
  } catch {
    return null;
  }
}

interface TacticalSignals {
  moverColor: PieceColor;
  movedPiece: PieceType;
  capturedPiece?: PieceType;
  promotionPiece?: 'q' | 'r' | 'b' | 'n';
  toSquare?: Square;
  isCheckmate: boolean;
  isCheck: boolean;
  isDoubleCheck: boolean;
  isCapture: boolean;
  isCastleKingside: boolean;
  isCastleQueenside: boolean;
  isEnPassant: boolean;
  isPromotion: boolean;
  isCenterMove: boolean;
  isEndgame: boolean;
  isOpeningPhase: boolean;
  isFork: boolean;
  sacrificedPieces: PieceType[];
  isRookSacrifice: boolean;
  hungPiece: PieceType | null;
  mateBefore: number | null;
  mateAfter: number | null;
  winBefore: number;
  winAfter: number;
  evalDeltaCp: number | null;
}

function analyzeTacticalSignals(ctx: MoveAnalysisContext): TacticalSignals {
  const moverColor = getMoverColor(ctx);
  const oppColor: PieceColor = moverColor === 'w' ? 'b' : 'w';
  const recorded = resolveRecordedMove(ctx);

  const movedPiece: PieceType = recorded?.piece ?? inferPieceFromSan(ctx.san);
  const toSquare =
    recorded?.to ??
    (ctx.uci && ctx.uci.length >= 4
      ? (ctx.uci.slice(2, 4) as Square)
      : undefined);

  const winBefore =
    ctx.winBeforeMover ??
    winPercentForColor(scoreToWinPercentWhite(ctx.evalBefore), moverColor);
  const winAfter =
    ctx.winAfterMover ??
    winPercentForColor(scoreToWinPercentWhite(ctx.evalAfter), moverColor);

  const mateBefore = mateForMover(ctx.evalBefore, moverColor);
  const mateAfter = mateForMover(ctx.evalAfter, moverColor);

  const evalDeltaCp =
    ctx.evalBefore.type === 'cp' && ctx.evalAfter.type === 'cp'
      ? (moverColor === 'w' ? 1 : -1) *
        (ctx.evalAfter.value - ctx.evalBefore.value)
      : null;

  let sacrificedPieces: PieceType[] = [];
  let isDoubleCheck = false;
  let isEndgame = false;
  let isFork = false;
  let hungPiece: PieceType | null = null;

  if (recorded) {
    try {
      sacrificedPieces = getSacrificedPieceTypes(recorded);
    } catch {
      sacrificedPieces = [];
    }
  }

  try {
    const chessAfter = new Chess(ctx.fenAfter);
    const board = chessAfter.board();
    let nonPawnMaterial = 0;
    let oppKingSquare: Square | null = null;

    for (const row of board) {
      for (const cell of row) {
        if (!cell) continue;
        const type = cell.type as PieceType;
        if (type !== 'p' && type !== 'k') {
          nonPawnMaterial += PIECE_VALUES[type];
        }
        if (type === 'k' && cell.color === oppColor) {
          oppKingSquare = cell.square;
        }
      }
    }

    isEndgame = nonPawnMaterial <= 14;

    if (oppKingSquare && chessAfter.inCheck()) {
      isDoubleCheck =
        chessAfter.attackers(oppKingSquare, moverColor).length >= 2;
    }

    if (toSquare && !chessAfter.isGameOver()) {
      let attackedValuables = 0;
      let attackedHeavyOrKing = false;
      for (const row of board) {
        for (const cell of row) {
          if (!cell || cell.color !== oppColor) continue;
          const targetVal = PIECE_VALUES[cell.type as PieceType];
          if (cell.type !== 'k' && targetVal < 3) continue;
          const attackers = chessAfter.attackers(cell.square, moverColor);
          if (attackers.includes(toSquare)) {
            attackedValuables++;
            if (
              cell.type === 'k' ||
              cell.type === 'q' ||
              cell.type === 'r'
            ) {
              attackedHeavyOrKing = true;
            }
          }
        }
      }
      isFork = attackedValuables >= 2 && attackedHeavyOrKing;
    }

    if (
      (ctx.classification === 'blunder' || ctx.classification === 'mistake') &&
      !chessAfter.isGameOver()
    ) {
      let maxVal = 0;
      for (const row of board) {
        for (const cell of row) {
          if (!cell || cell.color !== moverColor) continue;
          const pt = cell.type as PieceType;
          const val = PIECE_VALUES[pt];
          if (val < 3 || val <= maxVal) continue;

          const oppAttackers = chessAfter.attackers(cell.square, oppColor);
          if (oppAttackers.length === 0) continue;

          const defenders = chessAfter.attackers(cell.square, moverColor);
          const hasLowerAttacker = oppAttackers.some((sq) => {
            const att = chessAfter.get(sq);
            return att && PIECE_VALUES[att.type as PieceType] < val;
          });

          if (defenders.length === 0 || hasLowerAttacker) {
            maxVal = val;
            hungPiece = pt;
          }
        }
      }
    }
  } catch {
    // Ignore synthetic FENs in unit tests
  }

  const isBrilliantRookSac =
    ctx.classification === 'brilliant' &&
    (sacrificedPieces.includes('r') || movedPiece === 'r');

  const isSoundTacticalRookSac =
    (ctx.classification === 'great' || ctx.classification === 'best') &&
    sacrificedPieces.includes('r') &&
    winAfter >= 40 &&
    ctx.winLoss <= 3.0;

  const isRookSacrifice = isBrilliantRookSac || isSoundTacticalRookSac;

  const cleanSan = ctx.san.replace(/[+#!?]+$/g, '');
  const isCastleQueenside = cleanSan === 'O-O-O' || cleanSan === '0-0-0';
  const isCastleKingside =
    !isCastleQueenside && (cleanSan === 'O-O' || cleanSan === '0-0');

  return {
    moverColor,
    movedPiece,
    capturedPiece: recorded?.captured,
    promotionPiece: recorded?.promotion,
    toSquare,
    isCheckmate: ctx.san.endsWith('#'),
    isCheck: ctx.san.endsWith('+'),
    isDoubleCheck,
    isCapture: ctx.san.includes('x'),
    isCastleKingside,
    isCastleQueenside,
    isEnPassant: Boolean(recorded?.flags.includes('e')),
    isPromotion: ctx.san.includes('='),
    isCenterMove: Boolean(
      toSquare && ['d4', 'e4', 'd5', 'e5'].includes(toSquare)
    ),
    isEndgame,
    isOpeningPhase: ctx.ply <= 14,
    isFork,
    sacrificedPieces,
    isRookSacrifice,
    hungPiece,
    mateBefore,
    mateAfter,
    winBefore,
    winAfter,
    evalDeltaCp,
  };
}

function formatBestTip(
  san: string,
  best?: string,
  prefix = 'Stronger continuation'
): string | undefined {
  if (!best || best === san) return undefined;
  return `${prefix}: ${best}`;
}

export function buildCoachContextFromReviewedMove(
  reviewed: ReviewedMove,
  openingName?: string | null
): MoveAnalysisContext {
  return {
    ply: reviewed.ply,
    san: reviewed.move.san,
    uci: reviewed.move.uci,
    fenBefore: reviewed.move.fenBefore,
    fenAfter: reviewed.move.fenAfter,
    bestMoveUci: reviewed.bestMoveUci,
    bestMoveSan: reviewed.bestMoveSan,
    classification: reviewed.classification,
    winLoss: reviewed.winLoss,
    evalBefore: reviewed.evalBefore.score,
    evalAfter: reviewed.evalAfter.score,
    move: reviewed.move,
    winBeforeMover: reviewed.winBeforeMover,
    winAfterMover: reviewed.winAfterMover,
    openingName,
    moverColor: reviewed.move.color,
  };
}

/**
 * Opening overview summary for Match Autopsy (ply === 0) delivered by Evil Coach.
 */
export function getReviewWelcomeFeedback(
  review: GameReviewResult,
  openingName?: string | null
): CoachFeedback {
  const totalBrilliants =
    review.white.counts.brilliant + review.black.counts.brilliant;
  const totalBlunders =
    review.white.counts.blunder + review.black.counts.blunder;
  const totalGreats = review.white.counts.great + review.black.counts.great;

  let rookSacMove: ReviewedMove | null = null;
  for (const rm of review.moves) {
    const fb = evaluateCoachFeedback(
      buildCoachContextFromReviewedMove(rm, openingName)
    );
    if (fb.isRookSacrifice) {
      rookSacMove = rm;
      break;
    }
  }

  const avgAcc = (review.white.accuracy + review.black.accuracy) / 2;

  if (rookSacMove) {
    const moveLabel = `${rookSacMove.move.moveNumber}.${rookSacMove.move.color === 'b' ? '.. ' : ' '}${rookSacMove.move.san}`;
    return {
      headline: 'ROOK SACRIFICE DETECTED!!',
      comment: `Okay, I take back half the insults — ${moveLabel} was an actual tactical rook sacrifice. Step through the autopsy and relive that moment.`,
      tip: openingName
        ? `Opening: ${openingName}`
        : 'Use the arrow keys or move list to jump straight to the fireworks.',
      mood: 'welcome',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  if (totalBrilliants > 0) {
    return {
      headline: `${totalBrilliants} Brilliant ${totalBrilliants === 1 ? 'Move' : 'Moves'} Found!`,
      comment: `Hold on — someone actually cooked here. ${totalBrilliants} Brilliant (!!) ${totalBrilliants === 1 ? 'move' : 'moves'} with ${avgAcc.toFixed(1)}% average accuracy. Let us see if it was genius or luck.`,
      tip: openingName
        ? `Opening: ${openingName}`
        : 'Tap Next Move or click the eval chart to inspect the key moments.',
      mood: 'welcome',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  if (avgAcc >= 86) {
    return {
      headline: 'Suspiciously Clean Game.',
      comment: `White hit ${review.white.accuracy.toFixed(1)}% and Black hit ${review.black.accuracy.toFixed(1)}%. Rare sight around here — let us audit the critical turning points.`,
      tip:
        totalGreats > 0
          ? `${totalGreats} Great (!) moves spotted in this match.`
          : openingName
            ? `Opening: ${openingName}`
            : 'Press the right arrow to walk through move by move.',
      mood: 'welcome',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  if (totalBlunders >= 4) {
    return {
      headline: 'Certified Blunder Crime Scene.',
      comment: `${totalBlunders} blunders on one chessboard?! This is not chess, this is piece charity. Let us inspect every single throw.`,
      tip: openingName
        ? `Opening: ${openingName}`
        : 'Click the evaluation graph to jump straight to the disasters.',
      mood: 'welcome',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  return {
    headline: 'Evil Coach Autopsy Ready.',
    comment: `Stockfish scan finished (White ${review.white.accuracy.toFixed(1)}% · Black ${review.black.accuracy.toFixed(1)}%). Hit Next Move and let us roast every decision.`,
    tip: openingName
      ? `Opening: ${openingName}`
      : 'Use Left/Right arrow keys to step through moves fast.',
    mood: 'welcome',
    hypeTag: null,
    isRookSacrifice: false,
  };
}

/**
 * Deterministic rule-based Evil Coach commentary engine in punchy English.
 */
export function evaluateCoachFeedback(ctx: MoveAnalysisContext): CoachFeedback {
  const s = analyzeTacticalSignals(ctx);
  const best = ctx.bestMoveSan ?? ctx.bestMoveUci;
  const seed = `${ctx.ply}:${ctx.uci}:${ctx.classification}`;
  const pieceName = PIECE_NAME_EN[s.movedPiece];

  // 0. CHECKMATE (#)
  if (s.isCheckmate) {
    const headline = s.isRookSacrifice
      ? 'ROOK SAC CHECKMATE!!'
      : 'Checkmate — Lights Out!';
    const comment = pickVariant(
      [
        `${ctx.san} slams the coffin shut! Zero escape squares left — clean execution.`,
        `Done and dusted. ${ctx.san} delivers the final blow and closes the mating net.`,
        `Cold finish! ${ctx.san} ends the debate on the spot.`,
      ],
      seed
    );
    return {
      headline,
      comment,
      mood: 'checkmate',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  // 1. ROOK SACRIFICE
  if (s.isRookSacrifice) {
    const isDirectRookMove = s.movedPiece === 'r';
    const isExchangeSac =
      isDirectRookMove &&
      s.capturedPiece &&
      (s.capturedPiece === 'n' || s.capturedPiece === 'b');

    let comment: string;
    if (s.mateAfter !== null && s.mateAfter > 0) {
      comment = pickVariant(
        [
          `SACRIFICING THE ROOK!! ${ctx.san} torches the defense and forces mate in ${s.mateAfter}!`,
          `PURE FILTH!! ${ctx.san} throws the rook straight into the fire for a forced mate in ${s.mateAfter}!`,
        ],
        seed
      );
    } else if (isExchangeSac) {
      comment = pickVariant(
        [
          `COLD EXCHANGE SAC! ${ctx.san} trades the rook to erase the key ${PIECE_NAME_EN[s.capturedPiece!]} and own the board.`,
          `ROOK FOR DOMINATION!! ${ctx.san} gives up the exchange for long-term tactical misery.`,
        ],
        seed
      );
    } else if (!isDirectRookMove) {
      comment = pickVariant(
        [
          `COUNTER-ROOK SACRIFICE!! ${ctx.san} leaves the rook hanging on purpose — taking it walks straight into a winning attack!`,
          `ICE COLD!! ${ctx.san} ignores the threatened rook and goes straight for the king.`,
        ],
        seed
      );
    } else {
      comment = pickVariant(
        [
          `AND THE ROOK GOES BOOM!! ${ctx.san} launches the rook straight into enemy lines and shatters the king shelter!`,
          `ROOK SACRIFICE!! ${ctx.san} dares the opponent to take it — either way, their position collapses!`,
          `DISGUSTING TACTIC!! ${ctx.san} throws material out the window and aims straight for the king.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['ROOK SACRIFICE!!', 'PURE TACTICAL VIOLENCE!!', 'THE ROOK GOES BOOM!!'],
        seed
      ),
      comment,
      tip:
        ctx.classification === 'brilliant'
          ? 'Brilliant Rook Sacrifice (!!) — Engine #1 tactical strike.'
          : 'Sound Tactical Rook Sacrifice — Shatters the defensive structure.',
      mood: 'brilliant_rook',
      hypeTag: 'rook-sacrifice',
      isRookSacrifice: true,
    };
  }

  // 2. NON-ROOK BRILLIANT MOVE (!!)
  if (ctx.classification === 'brilliant') {
    const primarySac = s.sacrificedPieces[0] ?? s.movedPiece;
    const sacName = PIECE_NAME_EN[primarySac];

    let comment: string;
    if (primarySac === 'q') {
      comment = pickVariant(
        [
          `A QUEEN SACRIFICE?! ${ctx.san} drops the strongest piece on the board and leaves the opponent completely helpless!`,
          `UNREAL CALCULATION!! ${ctx.san} sacrifices the queen on the spot — absolute cinema.`,
        ],
        seed
      );
    } else if (s.mateAfter !== null && s.mateAfter > 0) {
      comment = pickVariant(
        [
          `FILTHY SACRIFICE!! ${ctx.san} gives up the ${sacName} to unlock a forced mate in ${s.mateAfter}!`,
          `GRANDMASTER VISION! ${ctx.san} sacrifices the ${sacName} with a forced mate in ${s.mateAfter}.`,
        ],
        seed
      );
    } else if (s.isCheck) {
      comment = pickVariant(
        [
          `BRILLIANT CHECK SACRIFICE! ${ctx.san} sacrifices the ${sacName} with tempo and drags the king into danger.`,
          `SURGICAL!! ${ctx.san} throws the ${sacName} in with check and flips the entire board.`,
        ],
        seed
      );
    } else {
      comment = pickVariant(
        [
          `BRILLIANT!! ${ctx.san} sacrifices the ${sacName} and blows open the defense — actual big-brain chess.`,
          `HOW DID YOU SPOT THAT?! ${ctx.san} offers the ${sacName} for a crushing tactical initiative.`,
          `ICE-COLD SACRIFICE! ${ctx.san} ignores material and forces a winning position.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['BRILLIANT MOVE!!', 'UNREAL SACRIFICE!!', 'GRANDMASTER VISION!!'],
        seed
      ),
      comment,
      tip: 'Brilliant Move (!!) — Engine #1 genuine tactical sacrifice.',
      mood: 'brilliant',
      hypeTag: 'brilliant-sacrifice',
      isRookSacrifice: false,
    };
  }

  // 3. BOOK THEORY
  if (ctx.classification === 'book') {
    const openingSuffix = ctx.openingName ? ` (${ctx.openingName})` : '';

    let comment: string;
    if (s.isCastleKingside) {
      comment = `Kingside castling (${ctx.san}) is textbook discipline: king tucked away, rook activated${openingSuffix}.`;
    } else if (s.isCastleQueenside) {
      comment = `Queenside castling (${ctx.san}) signals sharp play — king tucked, rook ready to fire down the file${openingSuffix}.`;
    } else if (s.isCapture) {
      comment = `${ctx.san} is a known theoretical trade${openingSuffix}. Cleanly resolves the central tension.`;
    } else if (s.isCenterMove && s.movedPiece === 'p') {
      comment = pickVariant(
        [
          `${ctx.san} plants a flag right in the center${openingSuffix}. Solid opening theory.`,
          `Back to basics: central control with ${ctx.san}${openingSuffix}. Now let us see what happens once theory ends.`,
        ],
        seed
      );
    } else {
      comment = pickVariant(
        [
          `${ctx.san} follows standard opening theory${openingSuffix}. Enjoy the 100% accuracy while it lasts.`,
          `Textbook development with ${ctx.san}${openingSuffix}. Wait until you actually have to think on your own.`,
          `Standard book move: ${ctx.san}${openingSuffix}. Clean prep so far.`,
        ],
        seed
      );
    }

    return {
      headline: 'Book Theory',
      comment,
      tip: ctx.openingName ? `Opening: ${ctx.openingName}` : undefined,
      mood: 'book',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  // 4. GREAT MOVE (!)
  if (ctx.classification === 'great') {
    let comment: string;
    if (s.mateAfter !== null && s.mateAfter > 0) {
      comment = `Razor sharp! ${ctx.san} found the ONLY forced mating sequence — mate in ${s.mateAfter}!`;
    } else if (s.isFork) {
      comment = `Nasty fork! ${ctx.san} hits multiple high-value targets at once — the only winning blow.`;
    } else if (s.isDoubleCheck) {
      comment = `Double check (${ctx.san})! Forces the king to run — the single decisive tactical strike.`;
    } else if (s.winBefore < 55 && s.winAfter >= 48) {
      comment = pickVariant(
        [
          `Clutch survival! Every other move was losing, and ${ctx.san} was the sole saving resource.`,
          `Cold-blooded defense! ${ctx.san} holds the position together by a thread.`,
        ],
        seed
      );
    } else if (s.isCapture) {
      comment = `Bullseye! ${ctx.san} was the only capture that punishes the opponent and seizes the advantage.`;
    } else {
      comment = pickVariant(
        [
          `Great find! ${ctx.san} was the single critical move in a knife-edge position.`,
          `Only one move worked here and you found it: ${ctx.san} takes full control.`,
          `Sharp calculation! ${ctx.san} shuts down all counterplay on the spot.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['Great Find!', 'Only Move!', 'Clutch Tactic!'],
        seed
      ),
      comment,
      tip: 'Every other alternative gave away significant advantage.',
      mood: 'great',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  // 5. BEST MOVE (★)
  if (ctx.classification === 'best') {
    let comment: string;
    if (s.mateAfter !== null && s.mateAfter > 0) {
      comment = `Relentless accuracy! ${ctx.san} locks in a forced mate in ${s.mateAfter}.`;
    } else if (s.isPromotion) {
      const promoText =
        s.promotionPiece && s.promotionPiece !== 'q'
          ? `${PIECE_NAME_EN[s.promotionPiece]} promotion`
          : 'queen promotion';
      comment = `${ctx.san} delivers a clean ${promoText} — Stockfish's #1 choice.`;
    } else if (s.isEnPassant) {
      comment = `En passant (${ctx.san})! The rule half the internet forgets was the top engine move here.`;
    } else if (s.isCastleKingside || s.isCastleQueenside) {
      comment = `Perfect timing with ${ctx.san} — king safe, rook active, top engine choice.`;
    } else if (s.isDoubleCheck) {
      comment = `Double check with ${ctx.san}! Cannot block, cannot capture — strongest move on the board.`;
    } else if (s.isFork) {
      comment = `Crisp tactic! ${ctx.san} hits multiple targets and matches Stockfish's #1 line.`;
    } else if (s.isCapture && s.isCheck) {
      comment = `${ctx.san} wins material with check and keeps the initiative — flawless choice.`;
    } else if (s.isEndgame) {
      comment = pickVariant(
        [
          `Clean endgame technique! ${ctx.san} is the most precise move with few pieces left.`,
          `${ctx.san} squeezes every drop of accuracy out of this endgame.`,
        ],
        seed
      );
    } else if (s.isCapture) {
      comment = pickVariant(
        [
          `${ctx.san} resolves the tension in the most profitable way — engine #1.`,
          `Spot-on timing! ${ctx.san} tilts the position in your favor.`,
        ],
        seed
      );
    } else if (s.isCheck) {
      comment = `${ctx.san} throws in a disruptive check and breaks the opponent's coordination.`;
    } else {
      comment = pickVariant(
        [
          `${ctx.san} is Stockfish's top choice here. Okay, maybe you actually know how the pieces move.`,
          `Spotless move! ${ctx.san} maximizes your ${pieceName}'s activity.`,
          `Right on target — ${ctx.san} keeps maximum pressure on the position.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(['Best Move', 'Engine #1', 'Dead Accurate'], seed),
      comment,
      mood: 'best',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  // 6. GOOD MOVE
  if (ctx.classification === 'good') {
    let comment: string;
    if (s.isCastleKingside || s.isCastleQueenside) {
      comment = `Tucking the king with ${ctx.san} is sensible and solid.`;
    } else if (s.isEndgame) {
      comment = `${ctx.san} keeps your endgame intact.${best && best !== ctx.san ? ` ${best} was slightly sharper.` : ''}`;
    } else if (s.isCapture) {
      comment = `${ctx.san} is a reasonable trade.${best && best !== ctx.san ? ` ${best} kept a bit more bite.` : ''}`;
    } else {
      comment = pickVariant(
        [
          `Playable move. ${best && best !== ctx.san ? `${best} packed more punch, but you are fine.` : 'Your plan stays coherent.'}`,
          `${ctx.san} is safe and steady — nothing flashy, nothing broken.`,
          `Not bad. ${ctx.san} keeps your pieces coordinated without giving much away.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(['Solid Move', 'Playable', 'Steady Choice'], seed),
      comment,
      tip: formatBestTip(ctx.san, best, 'Slightly sharper'),
      mood: 'good',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  // 7. INACCURACY (?!)
  if (ctx.classification === 'inaccuracy') {
    let comment: string;
    if (
      s.mateBefore !== null &&
      s.mateBefore > 0 &&
      s.mateAfter !== null &&
      s.mateAfter > s.mateBefore - 1
    ) {
      comment = `${ctx.san} still wins, but drags out the checkmate. ${best && best !== ctx.san ? `${best} finished the job faster.` : ''}`;
    } else if (s.isOpeningPhase) {
      comment = pickVariant(
        [
          `Sluggish opening move. ${ctx.san} hands over a free tempo; ${best && best !== ctx.san ? `${best} developed with real purpose.` : 'faster development was stronger.'}`,
          `${ctx.san} is a bit passive out of the gate. ${best && best !== ctx.san ? `${best} kept the initiative.` : 'There was a more energetic setup.'}`,
        ],
        seed
      );
    } else if (s.isEndgame) {
      comment = `Slight endgame slip. ${ctx.san} lets the opponent breathe; ${best && best !== ctx.san ? `${best} was cleaner.` : 'a more active square was available.'}`;
    } else {
      comment = pickVariant(
        [
          `Soft move. ${ctx.san} lets the opponent off the hook.${best && best !== ctx.san ? ` ${best} kept the pressure dialed up.` : ''}`,
          `Minor leak! ${ctx.san} trims down your advantage.${best && best !== ctx.san ? ` ${best} was sharper.` : ''}`,
          `You could be way more ruthless here. ${ctx.san} invites unnecessary counterplay.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['Inaccuracy', 'Soft Move', 'Slight Slip'],
        seed
      ),
      comment,
      tip: formatBestTip(ctx.san, best, 'Better option'),
      mood: 'inaccuracy',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  // 7.5 CATASTROPHIC RAGE CHECK (ruined mate, stalemate, allowed mate, winning collapse)
  const rageReason = detectCatastrophicRage({
    fenBefore: ctx.fenBefore,
    fenAfter: ctx.fenAfter,
    moverColor: s.moverColor,
    evalBefore: ctx.evalBefore,
    evalAfter: ctx.evalAfter,
    playedUci: ctx.uci,
    bestMoveUci: ctx.bestMoveUci,
    classification: ctx.classification,
    winBeforeMover: s.winBefore,
    winAfterMover: s.winAfter,
    winLoss: ctx.winLoss,
  });

  if (rageReason) {
    let rageHeadline: string;
    let rageComment: string;
    if (rageReason === 'stalemate') {
      rageHeadline = 'STALEMATE IN A WON GAME?!';
      rageComment = `ARE YOU KIDDING ME?! ${ctx.san} traps the enemy king with zero legal moves and throws a free win into the trash — STALEMATE!${best && best !== ctx.san ? ` ${best} ended it cleanly!` : ''}`;
    } else if (rageReason === 'ruined_mate') {
      rageHeadline = 'YOU BLEW FORCED MATE!!';
      rageComment = `MY EYES ARE BURNING!! You had forced mate in ${s.mateBefore ?? '1–3'} and played ${ctx.san} instead?!${best && best !== ctx.san ? ` ${best} ended the game on the spot!` : ''}`;
    } else if (rageReason === 'allowed_mate') {
      const mateIn = s.mateAfter ? Math.abs(s.mateAfter) : 1;
      rageHeadline =
        mateIn === 1
          ? 'WALKED INTO MATE IN 1!!'
          : `ALLOWED MATE IN ${mateIn}!!`;
      rageComment = `WHAT WAS THAT?! ${ctx.san} rolls out a red carpet straight into forced mate in ${mateIn}!${best && best !== ctx.san ? ` ${best} kept you alive!` : ''}`;
    } else {
      rageHeadline = 'CATASTROPHIC THROW!!';
      rageComment = `UNBELIEVABLE!! You had a completely winning position and self-destructed with ${ctx.san}!${best && best !== ctx.san ? ` ${best} cruised to an easy win!` : ''}`;
    }

    return {
      headline: rageHeadline,
      comment: rageComment,
      tip: formatBestTip(ctx.san, best, 'Should have played'),
      mood: 'rage_lightning',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  // 8. MISTAKE (?)
  if (ctx.classification === 'mistake') {
    let comment: string;
    if (s.mateBefore !== null && s.mateBefore > 0 && s.mateAfter === null) {
      comment = `You let a forced mate slip away! ${ctx.san} gives the opponent a lifeline.${best && best !== ctx.san ? ` ${best} led straight to mate.` : ''}`;
    } else if (s.mateAfter !== null && s.mateAfter < 0) {
      comment = `Danger! ${ctx.san} weakens your king safety and opens a mating net against you.`;
    } else if (s.hungPiece) {
      comment = `Yikes! After ${ctx.san}, your ${PIECE_NAME_EN[s.hungPiece]} becomes a tactical target and your opponent takes over.`;
    } else if (s.winBefore >= 68 && s.winAfter <= 52) {
      comment = `Costly turning point! You were cruising, and ${ctx.san} handed most of your edge right back.`;
    } else {
      comment = pickVariant(
        [
          `Costly mistake! ${ctx.san} hands your opponent serious counterplay and damages your position.`,
          `Slow down next time: ${ctx.san} makes your life way harder than it needed to be.${best && best !== ctx.san ? ` ${best} was much cleaner.` : ''}`,
          `${ctx.san} swings the momentum the wrong way — your opponent now has a clear target.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['Costly Mistake!', 'Edge Evaporated', 'Careful!'],
        seed
      ),
      comment,
      tip: formatBestTip(ctx.san, best, 'Move that held the edge'),
      mood: 'mistake',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }

  // 9. BLUNDER (??)
  let blunderComment: string;
  let blunderHeadline: string;

  if (s.mateAfter !== null && s.mateAfter < 0) {
    const mateIn = Math.abs(s.mateAfter);
    blunderHeadline =
      mateIn === 1 ? 'Hung Mate in 1!!' : 'Walked Into Forced Mate!!';
    blunderComment = pickVariant(
      [
        `NO WAY!! ${ctx.san} walks straight into forced mate in ${mateIn}! Check your king safety before touching pieces.`,
        `Stop everything! After ${ctx.san}, it is forced mate in ${mateIn}. ${best && best !== ctx.san ? `${best} kept you in the game!` : ''}`,
      ],
      seed
    );
  } else if (
    s.mateBefore !== null &&
    s.mateBefore > 0 &&
    s.mateAfter === null
  ) {
    blunderHeadline = 'Missed Forced Checkmate!';
    blunderComment = `Painful! You had mate in ${s.mateBefore} on the board and ${ctx.san} let them escape!${best && best !== ctx.san ? ` ${best} ended it immediately.` : ''}`;
  } else if (s.hungPiece === 'q') {
    blunderHeadline = 'HUNG THE QUEEN!!';
    blunderComment = `BOTEZ GAMBIT ALERT!! ${ctx.san} leaves your queen completely en prise. Always scan opponent captures before moving!`;
  } else if (s.hungPiece === 'r') {
    blunderHeadline = 'Hung a Whole Rook!';
    blunderComment = `That is not a rook sacrifice, that is a rook donation! ${ctx.san} leaves your rook undefended with zero compensation.`;
  } else if (s.hungPiece) {
    blunderHeadline = `Hung Your ${capitalize(PIECE_NAME_EN[s.hungPiece])}!`;
    blunderComment = `Ouch! ${ctx.san} leaves your ${PIECE_NAME_EN[s.hungPiece]} hanging for free and drops decisive material.${best && best !== ctx.san ? ` ${best} kept everything protected.` : ''}`;
  } else if (s.winBefore >= 75 && s.winAfter <= 45) {
    blunderHeadline = 'Threw a Winning Game!';
    blunderComment = `My heart hurts watching this. You had the win wrapped up and ${ctx.san} flipped the entire eval bar.${best && best !== ctx.san ? ` A calm ${best} sealed the point.` : ''}`;
  } else {
    blunderHeadline = pickVariant(
      ['Brutal Blunder!!', 'Certified Throw!!', 'Ego Damage!!'],
      seed
    );
    blunderComment = pickVariant(
      [
        `Yikes — ${ctx.san} is a massive throw! You just handed over decisive material or tactics.${best && best !== ctx.san ? ` ${best} kept you solid.` : ''}`,
        `What are we doing?! ${ctx.san} wrecks your position — moving that ${pieceName} missed the opponent's immediate counter-punch.`,
        `Brutal blunder! ${ctx.san} makes your opponent's job effortless. ${best && best !== ctx.san ? `${best} was far more resilient.` : 'Always check opponent threats first.'}`,
      ],
      seed
    );
  }

  return {
    headline: blunderHeadline,
    comment: blunderComment,
    tip: formatBestTip(ctx.san, best, 'Should have played'),
    mood: 'blunder',
    hypeTag: null,
    isRookSacrifice: false,
  };
}

/**
 * Welcome message when starting a live match against Evil Coach.
 */
export function getLiveCoachWelcomeFeedback(
  elo: number,
  playerColor: PieceColor
): CoachFeedback {
  const colorLabel = playerColor === 'w' ? 'White' : 'Black';
  return {
    headline: `Evil Coach (${elo} ELO) Ready.`,
    comment: `You are playing ${colorLabel}. I will grade every move live — and if you blow a forced mate or hang a catastrophic blunder, my eye lasers are armed.`,
    tip: 'Every move gets a live Stockfish badge right on the board.',
    mood: 'welcome',
    hypeTag: null,
    isRookSacrifice: false,
  };
}

/**
 * Instant yellow-lightning warning while hovering/touching a disastrous piece against Evil Coach.
 */
export function getRagePreviewFeedback(reason: RageTriggerReason): CoachFeedback {
  const headline =
    reason === 'ruined_mate'
      ? 'DO NOT TOUCH THAT PIECE!!'
      : reason === 'stalemate'
        ? 'DO NOT STALEMATE!!'
        : reason === 'allowed_mate'
          ? 'YOU ARE WALKING INTO MATE!!'
          : 'ARE YOU SERIOUSLY PLAYING THAT?!';
  const comment =
    reason === 'ruined_mate'
      ? 'You have forced checkmate on the board — move that piece and you ruin everything! Put it back!'
      : reason === 'stalemate'
        ? 'STOP!! That move stalemates the opponent and throws away a won game!'
        : reason === 'allowed_mate'
          ? 'Watch out! Playing that walks your king straight into forced checkmate!'
          : 'My eyes are charging up... That move is a catastrophic blunder! Think twice!';

  return {
    headline,
    comment,
    tip: 'Drop the piece back and I will calm down...',
    mood: 'rage_lightning',
    hypeTag: null,
    isRookSacrifice: false,
  };
}

/**
 * Blunder rollback prompt shown right after Evil Coach's red eye laser vaporizes a piece.
 */
export function getLaserBlunderPromptFeedback(
  reason: RageTriggerReason,
  moveSan: string,
  laserFiring: boolean
): CoachFeedback {
  const reasonLine =
    reason === 'ruined_mate'
      ? `${moveSan} completely blew forced checkmate!`
      : reason === 'stalemate'
        ? `${moveSan} stalemated a winning game!`
        : reason === 'allowed_mate'
          ? `${moveSan} walked straight into forced mate!`
          : `${moveSan} was an unforgivable blunder!`;

  return {
    headline: laserFiring ? 'VAPORIZING PIECE!!' : 'BLUNDER DETECTED!!',
    comment: laserFiring
      ? `${reasonLine} That piece does not deserve to stay on the board!!`
      : `${reasonLine} Want to take that move back?`,
    tip: laserFiring
      ? undefined
      : 'Refuse and you must survive 5 forced-mate punishment puzzles...',
    mood: laserFiring ? 'rage_laser' : 'rage_lightning',
    hypeTag: null,
    isRookSacrifice: false,
  };
}

export function getPostRollbackFeedback(fromPunishment = false): CoachFeedback {
  if (fromPunishment) {
    return {
      headline: '5/5 — You Survived!',
      comment:
        'Not bad... You cleared all five punishment puzzles. Welcome back to the position before your disaster — play the right move this time.',
      tip: 'Your turn. Stay sharp!',
      mood: 'great',
      hypeTag: null,
      isRookSacrifice: false,
    };
  }
  return {
    headline: 'Smart Choice.',
    comment:
      'Back to the previous position. Take a breath, check king safety and forcing lines, and try again.',
    tip: 'Find the real move this time.',
    mood: 'good',
    hypeTag: null,
    isRookSacrifice: false,
  };
}

/**
 * Default English Evil Coach commentary provider.
 */
export const evilCoachProvider: CoachCommentaryProvider = {
  id: 'en-evil-coach-v3',
  getFeedback(ctx: MoveAnalysisContext): CoachFeedback {
    return evaluateCoachFeedback(ctx);
  },
  getComment(ctx: MoveAnalysisContext): string {
    return evaluateCoachFeedback(ctx).comment;
  },
};
