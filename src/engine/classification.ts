import { Chess, type Square } from 'chess.js';
import type { PieceColor, PieceType, RecordedMove } from '../types/chess';
import type {
  EvalScore,
  MoveClassification,
  PositionEval,
  ReviewedMove,
  SideReviewStats,
} from '../types/review';
import { PIECE_VALUES } from '../core/chessRules';
import { createEmptyBadgeCounts } from './badges';

/**
 * Lichess standart lojistik eğrisi ile Beyaz perspektifindeki santipiyon/mat skorunu
 * Beyazın kazanma yüzdesine [0, 100] dönüştürür.
 */
export function scoreToWinPercentWhite(score: EvalScore): number {
  if (score.type === 'mate') {
    if (score.value > 0) return 100;
    if (score.value < 0) return 0;
    return 50;
  }
  const clampedCp = Math.max(-1500, Math.min(1500, score.value));
  const win = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clampedCp)) - 1);
  return Math.max(0, Math.min(100, win));
}

export function winPercentForColor(
  winPercentWhite: number,
  color: PieceColor
): number {
  return color === 'w' ? winPercentWhite : 100 - winPercentWhite;
}

/**
 * Hamlenin Win% kaybından hamle doğruluk yüzdesini [0, 100] hesaplar.
 */
export function moveAccuracyFromWinLoss(winLoss: number): number {
  if (winLoss <= 0) return 100;
  const raw = 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

/**
 * Belirli bir karedeki dost taşın rakip tarafından yasal olarak alınması durumunda
 * ortaya çıkan anlık en kötü materyal değişimini (mover bakış açısından) hesaplar.
 * Pozitif veya 0 ise feda yoktur; <= -2 ise gerçek materyal bırakma (feda) söz konusudur.
 */
function immediateExchangeNetAfterOpponentCapture(
  fenAfter: string,
  targetSquare: Square,
  moverColor: PieceColor,
  capturedOnMoveValue: number
): number {
  const chessAfter = new Chess(fenAfter);
  const targetPiece = chessAfter.get(targetSquare);
  if (!targetPiece || targetPiece.color !== moverColor) return 0;

  const targetVal = PIECE_VALUES[targetPiece.type as PieceType];
  if (targetVal < 3) return 0; // Piyon ve şah taş fedası sayılmaz

  // Rakibin bu kareye yaptığı yasal alış hamlelerini bul (en ucuz taşla alma öncelikli)
  const oppCaptures = chessAfter
    .moves({ verbose: true })
    .filter((m) => m.to === targetSquare);

  if (oppCaptures.length === 0) return 0;

  let worstNetForMover = 0;

  for (const oppCap of oppCaptures) {
    const afterOppCap = new Chess(fenAfter);
    const applied = afterOppCap.move(oppCap);
    if (!applied) continue;

    // Rakip taşımızı aldı: anlık değişim = (hamlede aldığımız) - (kaybettiğimiz)
    let net = capturedOnMoveValue - targetVal;

    // Eğer bizim taraf hemen o karede geri alabiliyorsa, en değerli yasal geri alışı ekle
    // (Şahla alınmışsa geri alınamaz)
    if (applied.piece !== 'k') {
      const moverRecaptures = afterOppCap
        .moves({ verbose: true })
        .filter((m) => m.to === targetSquare);
      if (moverRecaptures.length > 0) {
        const oppAttackerVal = PIECE_VALUES[applied.piece as PieceType];
        // En düşük değerli geri alan taşımız rakip tarafından tekrar alınabiliyorsa basitçe 1 ply dengelemesi
        net += oppAttackerVal;
      }
    }

    if (net < worstNetForMover) {
      worstNetForMover = net;
    }
  }

  return worstNetForMover;
}

/**
 * Gerçek taş fedası tespiti (Brilliant '!!' için sıkı filtre):
 * - En az 3 puanlık bir taş (At, Fil, Kale, Vezir) rakibin yasal saldırısı altında bırakılmış olmalı,
 * - Rakip o taşı hemen alırsa anlık materyal dengesi hamleyi yapan aleyhine en az 2 puan düşmeli
 *   (sıradan eşit değişimler, güvenli geliştirme hamleleri ve piyon hamleleri reddedilir),
 * - Sadece oynanan taşın bırakılması VEYA başka bir 3+ puanlık dost taşın saldırı altında
 *   bilinçli olarak terk edilmesi (ve hamle öncesi zaten o karede takılı kalmamış olması) kabul edilir.
 */
export function isGenuinePieceSacrifice(move: RecordedMove): boolean {
  const chessBefore = new Chess(move.fenBefore);
  const chessAfter = new Chess(move.fenAfter);

  // Mat veya pat hamlesinde rakibin yasal alış hamlesi yoktur
  if (chessAfter.isGameOver()) return false;

  // Tek yasal hamle zorunluluğu varsa feda değil zorunlu hamledir
  if (chessBefore.moves().length <= 1) return false;

  const capturedVal = move.captured ? PIECE_VALUES[move.captured] : 0;

  // 1) Oynanan taşın kendisi rakip saldırısına bırakıldıysa (örn. Bxh7+, Rxf6, Qg6)
  const movedPieceVal = PIECE_VALUES[move.piece];
  if (movedPieceVal >= 3 && capturedVal < movedPieceVal) {
    const netOnDest = immediateExchangeNetAfterOpponentCapture(
      move.fenAfter,
      move.to,
      move.color,
      capturedVal
    );
    if (netOnDest <= -2) {
      return true;
    }
  }

  // 2) Karşı-feda: Eşit/büyük taş almadan başka bir 3+ puanlık dost taş saldırı altında bırakıldıysa
  // (ve bu taş rakip tarafından hemen alınınca >=2 puan kaybettiriyorsa)
  if (capturedVal <= 1) {
    const boardAfter = chessAfter.board();
    for (const row of boardAfter) {
      for (const cell of row) {
        if (!cell || cell.color !== move.color || cell.square === move.to) {
          continue;
        }
        const val = PIECE_VALUES[cell.type as PieceType];
        if (val < 3) continue;

        const netAfter = immediateExchangeNetAfterOpponentCapture(
          move.fenAfter,
          cell.square,
          move.color,
          capturedVal
        );
        if (netAfter <= -2) {
          // Aynı karede taş zaten korumasız mıydı kontrol et: hamle öncesi mevcut taşın
          // karesinden hareketle rakip saldırısı yokken şimdi ortaya çıktıysa veya savunucu ayrıldıysa
          const hadPieceBefore = chessBefore.get(cell.square);
          if (hadPieceBefore && hadPieceBefore.color === move.color) {
            return true;
          }
        }
      }
    }
  }

  return false;
}

export interface ClassifyMoveInput {
  move: RecordedMove;
  evalBefore: PositionEval;
  evalAfter: PositionEval;
  isInOpeningBook: boolean;
}

export interface ClassifyMoveOutput {
  classification: MoveClassification;
  winBeforeMover: number;
  winAfterMover: number;
  winLoss: number;
  accuracy: number;
}

export function classifyMove({
  move,
  evalBefore,
  evalAfter,
  isInOpeningBook,
}: ClassifyMoveInput): ClassifyMoveOutput {
  const winBeforeMover = winPercentForColor(evalBefore.winPercentWhite, move.color);
  const winAfterMover = winPercentForColor(evalAfter.winPercentWhite, move.color);
  const winLoss = Math.max(0, winBeforeMover - winAfterMover);

  // 1. Açılış teorisi (Book)
  if (isInOpeningBook) {
    return {
      classification: 'book',
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy: 100,
    };
  }

  const isTopEngineMove =
    Boolean(evalBefore.bestMoveUci) && move.uci === evalBefore.bestMoveUci;

  // 2. Brilliant (!!): Gerçek taş fedası + motor değerlendirmesi düşmüyor + zaten ezici/kayıp değil
  const isNearOptimal = isTopEngineMove || winLoss <= 1.5;
  const isBalancedOrCompetitive =
    winBeforeMover >= 18 && winBeforeMover <= 88 && winAfterMover >= 45;

  if (isNearOptimal && isBalancedOrCompetitive && isGenuinePieceSacrifice(move)) {
    return {
      classification: 'brilliant',
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy: moveAccuracyFromWinLoss(Math.min(winLoss, 0.5)),
    };
  }

  // 3. Great (!): Pozisyonu kurtaran / kazandıran tek iyi hamle (MultiPV 1 ile 2 arasında >= 15% Win farkı)
  const pv1 = evalBefore.lines.find((l) => l.multipv === 1);
  const pv2 = evalBefore.lines.find((l) => l.multipv === 2);
  if (pv1 && pv2 && (isTopEngineMove || winLoss <= 1.0)) {
    const pv1Win = winPercentForColor(scoreToWinPercentWhite(pv1.score), move.color);
    const pv2Win = winPercentForColor(scoreToWinPercentWhite(pv2.score), move.color);
    const onlyMoveGap = pv1Win - pv2Win;
    const legalCount = new Chess(move.fenBefore).moves().length;

    if (legalCount > 1 && onlyMoveGap >= 15 && winAfterMover >= 35) {
      return {
        classification: 'great',
        winBeforeMover,
        winAfterMover,
        winLoss,
        accuracy: moveAccuracyFromWinLoss(winLoss),
      };
    }
  }

  // 4. Best (★): Motorun 1 numaralı hamlesi veya ihmal edilebilir kayıp
  if (isTopEngineMove || winLoss <= 0.5) {
    return {
      classification: 'best',
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy: moveAccuracyFromWinLoss(winLoss),
    };
  }

  // 5-8. Win% kaybına göre derecelendirme
  let classification: MoveClassification;
  if (winLoss <= 5.0) {
    classification = 'good';
  } else if (winLoss <= 10.0) {
    classification = 'inaccuracy';
  } else if (winLoss <= 20.0) {
    classification = 'mistake';
  } else {
    classification = 'blunder';
  }

  return {
    classification,
    winBeforeMover,
    winAfterMover,
    winLoss,
    accuracy: moveAccuracyFromWinLoss(winLoss),
  };
}

export function computeSideStats(
  moves: ReviewedMove[],
  color: PieceColor
): SideReviewStats {
  const counts = createEmptyBadgeCounts();
  const sideMoves = moves.filter((m) => m.move.color === color);

  if (sideMoves.length === 0) {
    return { accuracy: 0, counts };
  }

  let accSum = 0;
  for (const m of sideMoves) {
    counts[m.classification]++;
    accSum += m.accuracy;
  }

  const accuracy = Math.round((accSum / sideMoves.length) * 10) / 10;
  return { accuracy, counts };
}

export function formatEvalLabel(score: EvalScore): string {
  if (score.type === 'mate') {
    const abs = Math.abs(score.value);
    return score.value >= 0 ? `M${abs}` : `-M${abs}`;
  }
  const pawns = score.value / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}
