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
 * Hamlenin efektif Win% kaybından hamle doğruluk yüzdesini [0, 100] hesaplar.
 * Chess.com CAPS eğrisine yaklaştırılmış kuadratik-üstel azalma kullanır:
 * küçük sapmalar gerçekçi kalırken büyük hatalar ve blunder'lar doğruluk puanını sert düşürür.
 */
export function moveAccuracyFromWinLoss(winLoss: number): number {
  if (winLoss <= 0) return 100;
  const raw =
    103.1668 * Math.exp(-0.048 * winLoss - 0.0012 * winLoss * winLoss) - 3.1668;
  return Math.max(0, Math.min(100, raw));
}

/**
 * Hamleyi yapan tarafın perspektifinden zorunlu mat mesafesini döner:
 *  > 0 => hamleyi yapan taraf N hamlede mat edebilir
 *  < 0 => hamleyi yapan taraf N hamlede mat oluyor
 *  null => zorunlu mat yok
 */
function mateForMover(score: EvalScore, color: PieceColor): number | null {
  if (score.type !== 'mate' || score.value === 0) return null;
  return color === 'w' ? score.value : -score.value;
}

/**
 * Belirli bir karedeki dost 3+ puanlık taşın, hamle sonrasında rakip saldırısı altında
 * korumasız bırakılıp bırakılmadığını veya kendinden daha düşük değerli bir rakip taşın
 * tehdidi altında kalıp kalmadığını kontrol eder.
 */
function isPieceSacrificedOnSquare(
  fenAfter: string,
  targetSquare: Square,
  moverColor: PieceColor,
  capturedOnMoveValue: number
): boolean {
  const chessAfter = new Chess(fenAfter);
  const targetPiece = chessAfter.get(targetSquare);
  if (!targetPiece || targetPiece.color !== moverColor) return false;

  const targetVal = PIECE_VALUES[targetPiece.type as PieceType];
  if (targetVal < 3) return false; // Piyon ve şah taş fedası sayılmaz

  // Rakibin bu kareye yaptığı yasal alış hamlelerini bul
  const oppCaptures = chessAfter
    .moves({ verbose: true })
    .filter((m) => m.to === targetSquare);

  if (oppCaptures.length === 0) return false;

  for (const oppCap of oppCaptures) {
    const afterOppCap = new Chess(fenAfter);
    const applied = afterOppCap.move(oppCap);
    if (!applied) continue;

    const oppAttackerVal = PIECE_VALUES[applied.piece as PieceType];

    // Şahla alınırsa geri alınamaz; aksi halde dost tarafın o karede yasal geri alışı var mı bak
    const canMoverRecapture =
      applied.piece !== 'k' &&
      afterOppCap
        .moves({ verbose: true })
        .some((m) => m.to === targetSquare);

    // 1) Korumasız bırakılan taş fedası (örn. Bxh7+ Kxh7, Qg6 fxg6): en az 2 puanlık net kayıp riski
    if (!canMoverRecapture && capturedOnMoveValue - targetVal <= -2) {
      return true;
    }

    // 2) Kendinden daha düşük değerli rakip taş tehdidi altında bırakma (örn. 5... Nxg3 hxg3 Qxg3+):
    // 3 puanlık at 1 puanlık piyonu alıp 1 puanlık piyonun saldırısına giriyor -> 1 + 1 - 3 = -1 <= -1
    if (
      canMoverRecapture &&
      oppAttackerVal > 0 &&
      oppAttackerVal < targetVal &&
      capturedOnMoveValue + oppAttackerVal - targetVal <= -1
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Gerçek taktik taş fedası tespiti (Brilliant '!!' için):
 * - En az 3 puanlık bir taş (At, Fil, Kale, Vezir) hamle sonrasında rakibin yasal saldırısı
 *   altında korumasız veya kendinden daha düşük değerli bir rakip taşın tehdidi altında bırakılmış olmalı,
 * - Sıradan eşit değişimler (örn. 3 puanlık taşla 3 puanlık taş almak), normal gelişim hamleleri
 *   ve tek yasal zorunlu hamleler reddedilir.
 */
export function isGenuinePieceSacrifice(move: RecordedMove): boolean {
  const chessBefore = new Chess(move.fenBefore);
  const chessAfter = new Chess(move.fenAfter);

  // Mat veya pat hamlesinde rakibin yasal alış hamlesi yoktur
  if (chessAfter.isGameOver()) return false;

  // Tek yasal hamle zorunluluğu varsa feda değil zorunlu hamledir
  if (chessBefore.moves().length <= 1) return false;

  const capturedVal = move.captured ? PIECE_VALUES[move.captured] : 0;

  // 1) Oynanan taşın kendisi rakip saldırısına bırakıldıysa (örn. 5... Nxg3, Bxh7+, Rxf6, Qg6)
  const movedPieceVal = PIECE_VALUES[move.piece];
  if (movedPieceVal >= 3 && capturedVal < movedPieceVal) {
    if (
      isPieceSacrificedOnSquare(
        move.fenAfter,
        move.to,
        move.color,
        capturedVal
      )
    ) {
      return true;
    }
  }

  // 2) Karşı-feda: Büyük taş almadan (capturedVal <= 1) başka bir hareketli 3+ puanlık dost taş
  // rakip saldırısı altında bilinçli olarak bırakıldıysa
  if (capturedVal <= 1) {
    const boardAfter = chessAfter.board();
    for (const row of boardAfter) {
      for (const cell of row) {
        if (!cell || cell.color !== move.color || cell.square === move.to) {
          continue;
        }
        const val = PIECE_VALUES[cell.type as PieceType];
        if (val < 3) continue;

        const hadPieceBefore = chessBefore.get(cell.square);
        if (!hadPieceBefore || hadPieceBefore.color !== move.color) continue;

        // Sıkışmış/kaçış karesi olmayan hareketsiz taş her hamlede yanlış pozitif üretmesin
        if (chessBefore.moves({ square: cell.square }).length === 0) continue;

        if (
          isPieceSacrificedOnSquare(
            move.fenAfter,
            cell.square,
            move.color,
            capturedVal
          )
        ) {
          return true;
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

function applyLostPositionAccuracyCap(
  rawAccuracy: number,
  winBeforeMover: number,
  mateBefore: number | null,
  isTopEngineMove: boolean
): number {
  if (mateBefore !== null && mateBefore < 0) {
    // Rakibin zorunlu matı altındayken otomatik %100 verilmez
    const mateCap = isTopEngineMove ? 35 : 22;
    return Math.min(rawAccuracy, mateCap);
  }
  if (winBeforeMover < 10) {
    // Zaten tamamen kayıp pozisyonda (Win% < 10) otomatik %100 şişmesini önle
    const lostCap = 30 + winBeforeMover * 4.5;
    return Math.min(rawAccuracy, lostCap);
  }
  return rawAccuracy;
}

export function classifyMove({
  move,
  evalBefore,
  evalAfter,
  isInOpeningBook,
}: ClassifyMoveInput): ClassifyMoveOutput {
  const winBeforeMover = winPercentForColor(
    evalBefore.winPercentWhite,
    move.color
  );
  const winAfterMover = winPercentForColor(
    evalAfter.winPercentWhite,
    move.color
  );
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

  const mateBefore = mateForMover(evalBefore.score, move.color);
  const mateAfter = mateForMover(evalAfter.score, move.color);

  const walkedIntoMate =
    (mateBefore === null || mateBefore > 0) &&
    mateAfter !== null &&
    mateAfter < 0;
  const missedForcedMate =
    mateBefore !== null &&
    mateBefore > 0 &&
    (mateAfter === null || mateAfter < 0);
  const acceleratedOpponentMate =
    mateBefore !== null &&
    mateBefore < 0 &&
    mateAfter !== null &&
    mateAfter < 0 &&
    !isTopEngineMove &&
    Math.abs(mateAfter) < Math.abs(mateBefore);

  // Motorun 1 numaralı hamlesinde 1-ply ufuk kayması kaynaklı küçük gürültüyü oyuncuya ceza yazma
  let effectiveWinLoss =
    isTopEngineMove && !walkedIntoMate && winLoss <= 8.0 ? 0 : winLoss;

  // Kayıp pozisyonlarda lojistik eğrinin düzleşmesi nedeniyle büyük taş kayıplarının gözden kaçmasını önle
  if (
    !isTopEngineMove &&
    evalBefore.score.type === 'cp' &&
    evalAfter.score.type === 'cp' &&
    winBeforeMover < 25
  ) {
    const cpBefore =
      move.color === 'w' ? evalBefore.score.value : -evalBefore.score.value;
    const cpAfter =
      move.color === 'w' ? evalAfter.score.value : -evalAfter.score.value;
    const cpLoss = Math.max(0, cpBefore - cpAfter);
    if (cpLoss >= 200) {
      effectiveWinLoss = Math.max(effectiveWinLoss, Math.min(28, cpLoss / 22));
    }
  }

  // Zorunlu mat geçişlerini efektif kayba yansıt
  if (walkedIntoMate && mateAfter !== null) {
    const mateDist = Math.abs(mateAfter);
    if (mateDist <= 3 || winBeforeMover >= 10) {
      effectiveWinLoss = Math.max(
        effectiveWinLoss,
        winBeforeMover >= 10 ? 28 : 22
      );
    } else {
      effectiveWinLoss = Math.max(effectiveWinLoss, 15);
    }
  } else if (missedForcedMate && mateBefore !== null) {
    if (winAfterMover < 75) {
      effectiveWinLoss = Math.max(effectiveWinLoss, 25);
    } else if (mateBefore <= 2) {
      effectiveWinLoss = Math.max(effectiveWinLoss, mateBefore === 1 ? 16 : 12);
    } else {
      effectiveWinLoss = Math.max(effectiveWinLoss, 8);
    }
  } else if (acceleratedOpponentMate) {
    effectiveWinLoss = Math.max(effectiveWinLoss, 22);
  }

  const accuracy = applyLostPositionAccuracyCap(
    moveAccuracyFromWinLoss(effectiveWinLoss),
    winBeforeMover,
    mateBefore,
    isTopEngineMove
  );

  // Zorunlu mat hataları doğrudan ilgili hata rozetini alır
  if (walkedIntoMate && mateAfter !== null) {
    const classification: MoveClassification =
      Math.abs(mateAfter) <= 3 || winBeforeMover >= 10 ? 'blunder' : 'mistake';
    return {
      classification,
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy,
    };
  }

  if (missedForcedMate && mateBefore !== null) {
    let classification: MoveClassification;
    if (winAfterMover < 75) {
      classification = 'blunder';
    } else if (mateBefore <= 2) {
      classification = 'mistake';
    } else {
      classification = 'inaccuracy';
    }
    return {
      classification,
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy,
    };
  }

  if (acceleratedOpponentMate) {
    return {
      classification: 'blunder',
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy,
    };
  }

  // 2. Brilliant (!!): Motorun en iyi hamlesi (ΔWin% <= 1.5) + gerçek taş fedası + 10 <= Win%_önce <= 94
  const isNearOptimalForBrilliant =
    (isTopEngineMove && winLoss <= 5.0) || winLoss <= 1.5;
  const isInBrilliantWindow =
    winBeforeMover >= 10 && winBeforeMover <= 94 && winAfterMover >= 10;

  if (
    isNearOptimalForBrilliant &&
    isInBrilliantWindow &&
    isGenuinePieceSacrifice(move)
  ) {
    return {
      classification: 'brilliant',
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy: applyLostPositionAccuracyCap(
        moveAccuracyFromWinLoss(Math.min(effectiveWinLoss, 0.5)),
        winBeforeMover,
        mateBefore,
        isTopEngineMove
      ),
    };
  }

  // 3. Great (!): Pozisyonu kurtaran / kazandıran tek iyi hamle (MultiPV 1 ile 2 arasında >= 15% Win farkı)
  const pv1 = evalBefore.lines.find((l) => l.multipv === 1);
  const pv2 = evalBefore.lines.find((l) => l.multipv === 2);
  if (
    pv1 &&
    pv2 &&
    Math.abs(pv1.depth - pv2.depth) <= 1 &&
    (isTopEngineMove || (winLoss <= 1.0 && move.uci !== pv2.bestMoveUci))
  ) {
    const pv1Win = winPercentForColor(
      scoreToWinPercentWhite(pv1.score),
      move.color
    );
    const pv2Win = winPercentForColor(
      scoreToWinPercentWhite(pv2.score),
      move.color
    );
    const onlyMoveGap = pv1Win - pv2Win;
    const legalCount = new Chess(move.fenBefore).moves().length;

    if (legalCount > 1 && onlyMoveGap >= 15 && winAfterMover >= 35) {
      return {
        classification: 'great',
        winBeforeMover,
        winAfterMover,
        winLoss,
        accuracy,
      };
    }
  }

  // 4. Best (★): Motorun 1 numaralı hamlesi veya ihmal edilebilir kayıp
  if ((isTopEngineMove && effectiveWinLoss <= 0.5) || effectiveWinLoss <= 0.5) {
    return {
      classification: 'best',
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy,
    };
  }

  // 5-8. Efektif Win% kaybına göre derecelendirme
  let classification: MoveClassification;
  if (effectiveWinLoss <= 5.0) {
    classification = 'good';
  } else if (effectiveWinLoss <= 10.0) {
    classification = 'inaccuracy';
  } else if (effectiveWinLoss <= 20.0) {
    classification = 'mistake';
  } else {
    classification = 'blunder';
  }

  return {
    classification,
    winBeforeMover,
    winAfterMover,
    winLoss,
    accuracy,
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

  let nonBookCount = 0;
  for (const m of sideMoves) {
    counts[m.classification]++;
    if (m.classification !== 'book') {
      nonBookCount++;
    }
  }

  if (nonBookCount === 0) {
    return { accuracy: 100, counts };
  }

  // Chess.com CAPS / Lichess yaklaşımı:
  // Hata ve kritik hamlelere daha yüksek ağırlık veren ağırlıklı ortalama (%55)
  // ile büyük hatalara duyarlı harmonik ortalamayı (%45) harmanlar.
  let weightSum = 0;
  let weightedAccSum = 0;
  let harmonicDenom = 0;

  for (const m of sideMoves) {
    const clampedAcc = Math.max(0, Math.min(100, m.accuracy));
    const weight =
      m.classification === 'book' ? 0.5 : 1 + (100 - clampedAcc) / 100;
    weightSum += weight;
    weightedAccSum += clampedAcc * weight;
    harmonicDenom += weight / Math.max(10, clampedAcc);
  }

  const weightedMean = weightedAccSum / weightSum;
  const harmonicMean = weightSum / harmonicDenom;
  const blended = 0.55 * weightedMean + 0.45 * harmonicMean;
  const accuracy = Math.round(Math.max(0, Math.min(100, blended)) * 10) / 10;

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
