import { Chess } from 'chess.js';
import type { PieceColor, PieceType } from '../types/chess';
import type {
  BatchAggregateReport,
  BatchGameSummary,
  BlunderSnapshot,
  EvalScore,
  GameReviewResult,
  ReviewedMove,
} from '../types/review';
import { formatEvalLabel } from '../engine/classification';
import { START_FEN } from '../core/chessRules';

export interface BiggestThrowInfo {
  moveNumber: number;
  moveLabel: string;
  san: string;
  evalSwing: string;
  fenAfter: string;
  from: string;
  to: string;
  perspective: PieceColor;
  winLoss: number;
  hungPieceName?: string;
}

export interface EgoReceiptData {
  mode: 'single' | 'bulk';
  playerName: string;
  opponentLabel: string;
  perspective: PieceColor;
  actualElo?: number;
  estimatedElo: number;
  gamesAnalyzed: number;
  depthLabel: string;
  larpTitle: string;
  roastLines: [string, string?];
  accuracyPct: number;
  openingAccuracyPct?: number;
  middlegameAccuracyPct?: number;
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  brilliants: number;
  missedMates: number;
  larpIndexPct: number;
  biggestThrow: BiggestThrowInfo | null;
  fallbackFen: string;
}

export interface SingleGameRoastInput {
  review: GameReviewResult;
  side: PieceColor;
  playerName: string;
  opponentName: string;
  actualElo?: number;
  openingName?: string | null;
}

export interface BulkGameRoastInput {
  playerName: string;
  aggregate: BatchAggregateReport;
  summaries: ReadonlyArray<BatchGameSummary>;
  depth: number;
}

const PIECE_WORDS: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function isMateForSide(score: EvalScore, side: PieceColor): boolean {
  if (score.type !== 'mate' || score.value === 0) return false;
  return side === 'w' ? score.value > 0 : score.value < 0;
}

/**
 * Deterministic Stockfish-metric Estimated Elo (no LLM).
 */
export function estimateEloFromMetrics(
  accuracyPct: number,
  blundersPerGame: number,
  actualElo?: number
): number {
  // Base curve: 50% -> ~450, 70% -> ~1150, 82% -> ~1680, 92% -> ~2250, 98% -> ~2650
  const normalized = clamp((accuracyPct - 35) / 65, 0, 1);
  let raw = 250 + Math.pow(normalized, 1.38) * 2450;
  raw -= Math.min(480, blundersPerGame * 115);

  if (typeof actualElo === 'number' && actualElo >= 100 && actualElo <= 3400) {
    // Anchor gently (25%) to actual Elo so rating-band context stays believable
    raw = raw * 0.75 + actualElo * 0.25;
  }

  return Math.round(clamp(raw, 200, 2850) / 10) * 10;
}

function detectHungPieceWord(rm: ReviewedMove): string | undefined {
  if (rm.classification !== 'blunder' && rm.winLoss < 18) return undefined;
  const piece = rm.move.piece;
  if (piece === 'k' || piece === 'p') return undefined;

  try {
    const chess = new Chess(rm.move.fenAfter);
    const opponent: PieceColor = rm.move.color === 'w' ? 'b' : 'w';
    if (chess.isAttacked(rm.move.to, opponent)) {
      return PIECE_WORDS[piece];
    }
  } catch {
    // ignore malformed FEN
  }
  return undefined;
}

function formatMoveTag(moveNumber: number, color: PieceColor, san: string): string {
  return `${moveNumber}.${color === 'b' ? '..' : ''} ${san}`;
}

export function generateSingleGameRoast({
  review,
  side,
  playerName,
  opponentName,
  actualElo,
}: SingleGameRoastInput): EgoReceiptData {
  const sideStats = side === 'w' ? review.white : review.black;
  const sideMoves = review.moves.filter((m) => m.move.color === side);
  const accuracyPct = Number(sideStats.accuracy.toFixed(1));

  const openingMoves = sideMoves.filter((m) => m.move.moveNumber <= 8);
  const laterMoves = sideMoves.filter((m) => m.move.moveNumber > 8);

  const avgAcc = (arr: ReviewedMove[]): number => {
    if (arr.length === 0) return accuracyPct;
    return arr.reduce((s, m) => s + m.accuracy, 0) / arr.length;
  };

  const openingAcc = avgAcc(openingMoves);
  const laterAcc = laterMoves.length > 0 ? avgAcc(laterMoves) : accuracyPct;
  const openingDrop = Math.max(0, openingAcc - laterAcc);

  let missedMates = 0;
  let worstMove: ReviewedMove | null = null;
  let worstScore = -1;

  for (const rm of sideMoves) {
    const hadMate = isMateForSide(rm.evalBefore.score, side);
    const keptMate =
      isMateForSide(rm.evalAfter.score, side) ||
      (rm.evalAfter.score.type === 'mate' && rm.evalAfter.score.value === 0);
    const missedMateHere = hadMate && !keptMate;
    if (missedMateHere) {
      missedMates += 1;
    }

    const severity =
      rm.winLoss +
      (rm.classification === 'blunder' ? 14 : 0) +
      (missedMateHere ? 30 : 0);
    if (severity > worstScore) {
      worstScore = severity;
      worstMove = rm;
    }
  }

  const blunders = sideStats.counts.blunder;
  const mistakes = sideStats.counts.mistake;
  const inaccuracies = sideStats.counts.inaccuracy;
  const brilliants = sideStats.counts.brilliant;

  const estimatedElo = estimateEloFromMetrics(accuracyPct, blunders, actualElo);
  const openingEstElo = estimateEloFromMetrics(openingAcc, 0);
  const laterEstElo = estimateEloFromMetrics(laterAcc, blunders);

  // Compute LARP Index % (how hard the player pretended vs reality)
  let larpRaw = 18;
  larpRaw += clamp(openingDrop * 1.65, 0, 44);
  larpRaw += blunders * 13 + mistakes * 4 + missedMates * 16;
  if (typeof actualElo === 'number' && actualElo > estimatedElo) {
    larpRaw += clamp((actualElo - estimatedElo) / 18, 0, 26);
  }
  larpRaw -= brilliants * 10;
  if (accuracyPct >= 90 && blunders === 0) {
    larpRaw = Math.min(larpRaw, 12);
  }
  const larpIndexPct = Math.round(clamp(larpRaw, 4, 99));

  const biggestThrow: BiggestThrowInfo | null =
    worstMove && (worstMove.winLoss >= 6 || blunders > 0 || missedMates > 0)
      ? {
          moveNumber: worstMove.move.moveNumber,
          moveLabel: formatMoveTag(
            worstMove.move.moveNumber,
            worstMove.move.color,
            worstMove.move.san
          ),
          san: worstMove.move.san,
          evalSwing: `${formatEvalLabel(worstMove.evalBefore.score)} → ${formatEvalLabel(worstMove.evalAfter.score)}`,
          fenAfter: worstMove.move.fenAfter,
          from: worstMove.move.from,
          to: worstMove.move.to,
          perspective: side,
          winLoss: Math.round(worstMove.winLoss),
          hungPieceName: detectHungPieceWord(worstMove),
        }
      : null;

  // Deterministic LARP Archetype & sharp 1-2 line English roast tied to real numbers
  let larpTitle: string;
  let line1: string;
  let line2: string | undefined;

  if (missedMates > 0 && biggestThrow) {
    larpTitle = 'Mate-Blind Speedrunner';
    line1 = `Had forced checkmate on the board and still chose ${biggestThrow.moveLabel} (${biggestThrow.evalSwing}).`;
    line2 = `Finished at ${accuracyPct}% accuracy with ${missedMates} missed mate${missedMates > 1 ? 's' : ''}.`;
  } else if (
    openingMoves.length >= 4 &&
    laterMoves.length >= 3 &&
    openingDrop >= 18 &&
    biggestThrow
  ) {
    larpTitle = `Opening GM, Middlegame ${Math.min(600, laterEstElo)} Elo`;
    const hungText = biggestThrow.hungPieceName
      ? `hung a full ${biggestThrow.hungPieceName}`
      : `detonated the position with ${biggestThrow.san}`;
    line1 = `Played like ${openingEstElo} Elo for ${openingMoves.length} moves, then ${hungText} on move ${biggestThrow.moveNumber}.`;
    line2 = `Eval collapsed ${biggestThrow.evalSwing} in a single click.`;
  } else if (brilliants > 0 && blunders >= 2) {
    larpTitle = 'Accidental Genius';
    line1 = `Dropped ${brilliants} brilliant move${brilliants > 1 ? 's' : ''} and ${blunders} full blunders in the same game.`;
    line2 = biggestThrow
      ? `Peak chaos hit on ${biggestThrow.moveLabel} (${biggestThrow.evalSwing}).`
      : `Stockfish genuinely cannot tell if you are 2200 or 400 Elo.`;
  } else if (blunders >= 3) {
    larpTitle = 'Certified Blunder Enthusiast';
    line1 = `Committed ${blunders} blunders and ${mistakes} mistakes at ${accuracyPct}% accuracy.`;
    line2 = biggestThrow
      ? `Crown jewel throw: ${biggestThrow.moveLabel} (${biggestThrow.evalSwing}).`
      : `Your pieces are filing a formal complaint.`;
  } else if (blunders >= 1 && accuracyPct < 74) {
    larpTitle = 'Tactical Terrorist';
    line1 = biggestThrow?.hungPieceName
      ? `Played ${accuracyPct}% accuracy and donated a ${biggestThrow.hungPieceName} on move ${biggestThrow.moveNumber} (${biggestThrow.evalSwing}).`
      : biggestThrow
        ? `Played ${accuracyPct}% accuracy and threw the evaluation ${biggestThrow.evalSwing} on ${biggestThrow.moveLabel}.`
        : `Finished at ${accuracyPct}% accuracy with ${blunders} blunder${blunders > 1 ? 's' : ''}.`;
    line2 = `Estimated performance: ${estimatedElo} Elo.`;
  } else if (accuracyPct >= 91 && blunders === 0) {
    larpTitle = brilliants > 0 ? 'Stockfish In Disguise' : 'Cold-Blooded Technician';
    line1 = `Posted ${accuracyPct}% accuracy with zero blunders across ${sideMoves.length} moves.`;
    line2 =
      brilliants > 0
        ? `Included ${brilliants} brilliant move${brilliants > 1 ? 's' : ''} — estimated ${estimatedElo} Elo.`
        : `Zero mercy, zero charity — estimated ${estimatedElo} Elo.`;
  } else if (accuracyPct >= 80 && blunders === 0) {
    larpTitle = 'Solid Club Grinder';
    line1 = `Clean ${accuracyPct}% accuracy with 0 blunders and ${mistakes} mistake${mistakes === 1 ? '' : 's'}.`;
    line2 = `Estimated ${estimatedElo} Elo — Evil Coach almost had nothing to roast.`;
  } else {
    larpTitle = 'Endgame Meltdown Specialist';
    line1 = biggestThrow
      ? `${accuracyPct}% accuracy overall, derailed by ${biggestThrow.moveLabel} (${biggestThrow.evalSwing}).`
      : `${accuracyPct}% accuracy with ${blunders} blunder${blunders === 1 ? '' : 's'} and ${mistakes} mistake${mistakes === 1 ? '' : 's'}.`;
    line2 = `Stockfish grades this performance at ${estimatedElo} Elo.`;
  }

  const lastFen =
    review.moves.length > 0
      ? review.moves[review.moves.length - 1].move.fenAfter
      : START_FEN;

  return {
    mode: 'single',
    playerName,
    opponentLabel: `vs ${opponentName}`,
    perspective: side,
    actualElo,
    estimatedElo,
    gamesAnalyzed: 1,
    depthLabel: `Stockfish 19 · D${review.depth}`,
    larpTitle,
    roastLines: [line1, line2],
    accuracyPct,
    openingAccuracyPct: Math.round(openingAcc),
    middlegameAccuracyPct: Math.round(laterAcc),
    blunders,
    mistakes,
    inaccuracies,
    brilliants,
    missedMates,
    larpIndexPct,
    biggestThrow,
    fallbackFen: lastFen,
  };
}

export function generateBulkGameRoast({
  playerName,
  aggregate,
  summaries,
  depth,
}: BulkGameRoastInput): EgoReceiptData {
  const gamesAnalyzed = Math.max(1, aggregate.analyzedGames);
  const accuracyPct = Number(aggregate.averageAccuracy.toFixed(1));
  const blunders = aggregate.totalCounts.blunder;
  const mistakes = aggregate.totalCounts.mistake;
  const inaccuracies = aggregate.totalCounts.inaccuracy;
  const brilliants = aggregate.totalCounts.brilliant;
  const blundersPerGame = blunders / gamesAnalyzed;

  const eloSamples = summaries
    .map((s) => s.playerElo)
    .filter((e): e is number => typeof e === 'number' && e > 0);
  const actualElo =
    eloSamples.length > 0
      ? Math.round(
          eloSamples.reduce((sum, e) => sum + e, 0) / eloSamples.length
        )
      : undefined;

  const estimatedElo = estimateEloFromMetrics(
    accuracyPct,
    blundersPerGame,
    actualElo
  );

  let missedMates = 0;
  let worstSnap: { snap: BlunderSnapshot; opp: string } | null = null;
  let worstScore = -1;

  for (const s of summaries) {
    if (!s.worstBlunder) continue;
    if (s.worstBlunder.missedMate) missedMates += 1;
    const sc = s.worstBlunder.winLoss + (s.worstBlunder.missedMate ? 25 : 0);
    if (sc > worstScore) {
      worstScore = sc;
      worstSnap = { snap: s.worstBlunder, opp: s.opponentName };
    }
  }

  const biggestThrow: BiggestThrowInfo | null = worstSnap
    ? {
        moveNumber: worstSnap.snap.moveNumber,
        moveLabel: formatMoveTag(
          worstSnap.snap.moveNumber,
          worstSnap.snap.color,
          worstSnap.snap.san
        ),
        san: worstSnap.snap.san,
        evalSwing: `${worstSnap.snap.evalBeforeLabel} → ${worstSnap.snap.evalAfterLabel}`,
        fenAfter: worstSnap.snap.fenAfter,
        from: worstSnap.snap.from,
        to: worstSnap.snap.to,
        perspective: worstSnap.snap.color,
        winLoss: Math.round(worstSnap.snap.winLoss),
      }
    : null;

  let larpRaw = 20 + blundersPerGame * 18 + (100 - accuracyPct) * 0.9;
  if (typeof actualElo === 'number' && actualElo > estimatedElo) {
    larpRaw += clamp((actualElo - estimatedElo) / 14, 0, 28);
  }
  larpRaw -= (brilliants / gamesAnalyzed) * 18;
  if (accuracyPct >= 88 && blundersPerGame < 0.4) {
    larpRaw = Math.min(larpRaw, 18);
  }
  const larpIndexPct = Math.round(clamp(larpRaw, 5, 99));

  const winRate = Math.round((aggregate.wins / gamesAnalyzed) * 100);
  let larpTitle: string;
  let line1: string;
  let line2: string | undefined;

  if (blundersPerGame >= 2.2) {
    larpTitle = 'Certified Blunder Enthusiast';
    line1 = `Scanned ${gamesAnalyzed} games: ${blunders} total blunders (${blundersPerGame.toFixed(1)}/game) at ${accuracyPct}% accuracy.`;
    line2 = biggestThrow
      ? `Worst crime scene: ${biggestThrow.moveLabel} (${biggestThrow.evalSwing}).`
      : `Win rate: ${winRate}% — pure adrenaline, zero piece safety.`;
  } else if (brilliants >= 2 && blunders >= brilliants * 3) {
    larpTitle = 'Accidental Genius';
    line1 = `Found ${brilliants} brilliant moves across ${gamesAnalyzed} games while casually gifting ${blunders} blunders.`;
    line2 = `Average accuracy ${accuracyPct}% · Estimated ${estimatedElo} Elo.`;
  } else if (typeof actualElo === 'number' && actualElo - estimatedElo >= 250) {
    larpTitle = `${actualElo} Rated, ${estimatedElo} Reality`;
    line1 = `Profile says ${actualElo} Elo, but ${gamesAnalyzed} games at ${accuracyPct}% accuracy scream ${estimatedElo} Elo.`;
    line2 = `${blunders} blunders and ${mistakes} mistakes exposed by Stockfish 19.`;
  } else if (accuracyPct >= 87 && blundersPerGame <= 0.6) {
    larpTitle = 'Stockfish In Disguise';
    line1 = `Averaged ${accuracyPct}% accuracy across ${gamesAnalyzed} games (${aggregate.wins}W-${aggregate.draws}D-${aggregate.losses}L).`;
    line2 = `Only ${blunders} blunders total — estimated ${estimatedElo} Elo.`;
  } else if (accuracyPct < 70) {
    larpTitle = 'Tactical Terrorist';
    line1 = `Averaged ${accuracyPct}% accuracy over ${gamesAnalyzed} games with ${blunders} blunders and ${mistakes} mistakes.`;
    line2 = biggestThrow
      ? `Headline throw: ${biggestThrow.moveLabel} (${biggestThrow.evalSwing}).`
      : `Stockfish recommends guarding your pieces before move 15.`;
  } else {
    larpTitle = 'Chaos Theory Regular';
    line1 = `${gamesAnalyzed} games audited: ${accuracyPct}% accuracy, ${winRate}% win rate, ${blunders} blunders.`;
    line2 = biggestThrow
      ? `Biggest eval cliff: ${biggestThrow.moveLabel} (${biggestThrow.evalSwing}).`
      : `Estimated performance: ${estimatedElo} Elo.`;
  }

  return {
    mode: 'bulk',
    playerName,
    opponentLabel: `${gamesAnalyzed}-Game Bulk Audit (${aggregate.wins}W-${aggregate.draws}D-${aggregate.losses}L)`,
    perspective: biggestThrow?.perspective ?? 'w',
    actualElo,
    estimatedElo,
    gamesAnalyzed,
    depthLabel: `Stockfish 19 · D${depth}`,
    larpTitle,
    roastLines: [line1, line2],
    accuracyPct,
    blunders,
    mistakes,
    inaccuracies,
    brilliants,
    missedMates,
    larpIndexPct,
    biggestThrow,
    fallbackFen: biggestThrow?.fenAfter ?? START_FEN,
  };
}
