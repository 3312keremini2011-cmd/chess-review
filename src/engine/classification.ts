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
 * Simetrik |cp| hesaplaması sayesinde Beyaz ↔ Siyah aynalamasında bit düzeyinde tutarlıdır.
 */
export function scoreToWinPercentWhite(score: EvalScore): number {
  if (!Number.isFinite(score.value)) return 50;
  if (score.type === 'mate') {
    if (score.value > 0) return 100;
    if (score.value < 0) return 0;
    return 50;
  }
  const clampedCp = Math.max(-1500, Math.min(1500, score.value));
  const delta = 50 * (2 / (1 + Math.exp(-0.00368208 * Math.abs(clampedCp))) - 1);
  const win = clampedCp >= 0 ? 50 + delta : 50 - delta;
  return Math.max(0, Math.min(100, win));
}

export function winPercentForColor(
  winPercentWhite: number,
  color: PieceColor
): number {
  if (!Number.isFinite(winPercentWhite)) return 50;
  const clamped = Math.max(0, Math.min(100, winPercentWhite));
  return color === 'w' ? clamped : 100 - clamped;
}

/**
 * Skoru hamleyi yapan tarafın perspektifine çevirir (Beyaz: +1, Siyah: -1).
 */
function scoreForColor(score: EvalScore, color: PieceColor): EvalScore {
  if (color === 'w') return score;
  const negated = -score.value;
  return {
    type: score.type,
    value: negated === 0 ? 0 : negated,
  };
}

/**
 * Hamleyi yapan tarafın perspektifinden bit-birebir simetrik Win% hesaplar.
 */
function scoreToWinPercentForColor(score: EvalScore, color: PieceColor): number {
  return scoreToWinPercentWhite(scoreForColor(score, color));
}

/**
 * Hamlenin efektif Win% kaybından hamle doğruluk yüzdesini [0, 100] hesaplar.
 * Chess.com CAPS eğrisine yaklaştırılmış kuadratik-üstel azalma kullanır:
 * küçük sapmalar gerçekçi kalırken büyük hatalar ve blunder'lar doğruluk puanını sert düşürür.
 */
export function moveAccuracyFromWinLoss(winLoss: number): number {
  if (!Number.isFinite(winLoss) || winLoss <= 0) return 100;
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
  if (score.type !== 'mate' || !Number.isFinite(score.value) || score.value === 0) {
    return null;
  }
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
  immediateMaterialGain: number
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
    if (!canMoverRecapture && immediateMaterialGain - targetVal <= -2) {
      return true;
    }

    // 2) Kendinden daha düşük değerli rakip taş tehdidi altında bırakma (örn. 5... Nxg3 hxg3 Qxg3+):
    // 3 puanlık at 1 puanlık piyonu alıp 1 puanlık piyonun saldırısına giriyor -> 1 + 1 - 3 = -1 <= -1
    if (
      canMoverRecapture &&
      oppAttackerVal > 0 &&
      oppAttackerVal < targetVal &&
      immediateMaterialGain + oppAttackerVal - targetVal <= -1
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Hamleden önce belirli bir karedeki dost 3+ puanlık taşın zaten materyal kaybına yol açan
 * bir rakip tehdidi altında olup olmadığını kontrol eder (çatal / sıkışmış taş ayrımı için).
 */
function isSquareUnderLosingThreat(
  chess: Chess,
  square: Square,
  pieceColor: PieceColor
): boolean {
  const piece = chess.get(square);
  if (!piece || piece.color !== pieceColor) return false;

  const pieceVal = PIECE_VALUES[piece.type as PieceType];
  if (pieceVal < 3) return false;

  const oppColor: PieceColor = pieceColor === 'w' ? 'b' : 'w';
  const oppAttackers = chess.attackers(square, oppColor);
  if (oppAttackers.length === 0) return false;

  for (const attackerSq of oppAttackers) {
    const attacker = chess.get(attackerSq);
    if (!attacker) continue;
    const attackerVal = PIECE_VALUES[attacker.type as PieceType];
    if (attackerVal > 0 && attackerVal < pieceVal) {
      return true;
    }
  }

  const defenders = chess.attackers(square, pieceColor);
  return defenders.length === 0;
}

/**
 * Bir dost taşın hamleden önce en az bir güvenli kaçış / kayıpsız alış karesi olup olmadığını kontrol eder.
 * Tamamen sıkışmış (tüm yasal hamleleri taş kaybeden) taşlar gerçek feda sayılmaz.
 */
function hasSafeEscapeMove(
  chessBefore: Chess,
  square: Square,
  color: PieceColor
): boolean {
  const escapes = chessBefore.moves({ square, verbose: true });
  if (escapes.length === 0) return false;

  const baseFen = chessBefore.fen();
  for (const esc of escapes) {
    const clone = new Chess(baseFen);
    const applied = clone.move(esc);
    if (!applied) continue;

    const escCapturedVal = applied.captured ? PIECE_VALUES[applied.captured as PieceType] : 0;
    const escPromoGain = applied.promotion
      ? PIECE_VALUES[applied.promotion as PieceType] - 1
      : 0;
    const escGain = escCapturedVal + escPromoGain;

    if (!isPieceSacrificedOnSquare(clone.fen(), applied.to, color, escGain)) {
      return true;
    }
  }

  return false;
}

/**
 * Bir hamlede gerçek taktik feda edilen 3+ puanlık taş tiplerini (tekrarsız) döner.
 * - En az 3 puanlık bir taş (At, Fil, Kale, Vezir) hamle sonrasında rakibin yasal saldırısı
 *   altında korumasız veya kendinden daha düşük değerli bir rakip taşın tehdidi altında bırakılmış olmalı,
 * - Sıradan eşit değişimler, büyük materyal kazandıran terfiler (e8=Q), şahtan kaçışlar,
 *   çataldan tek taşı kurtarma hamleleri, zaten sıkışmış/düşen taşların desperado alışları
 *   ve tek yasal zorunlu hamleler reddedilir.
 */
export function getSacrificedPieceTypes(move: RecordedMove): PieceType[] {
  const chessBefore = new Chess(move.fenBefore);
  const chessAfter = new Chess(move.fenAfter);

  // Mat veya pat hamlesinde rakibin yasal alış hamlesi yoktur
  if (chessAfter.isGameOver()) return [];

  // Tek yasal hamle zorunluluğu varsa feda değil zorunlu hamledir
  if (chessBefore.moves().length <= 1) return [];

  const sacrificed = new Set<PieceType>();
  const capturedVal = move.captured ? PIECE_VALUES[move.captured] : 0;
  const promotionGain = move.promotion ? PIECE_VALUES[move.promotion] - 1 : 0;
  const immediateMaterialGain = capturedVal + promotionGain;

  const movedPieceWasThreatened = isSquareUnderLosingThreat(
    chessBefore,
    move.from,
    move.color
  );

  // 1) Oynanan taşın kendisi rakip saldırısına bırakıldıysa (örn. 5... Nxg3, Bxh7+, Rxf6, Qg6)
  const movedPieceVal = PIECE_VALUES[move.piece];
  if (movedPieceVal >= 3 && immediateMaterialGain < movedPieceVal) {
    const isTrappedDesperado =
      movedPieceWasThreatened && !hasSafeEscapeMove(chessBefore, move.from, move.color);

    if (
      !isTrappedDesperado &&
      isPieceSacrificedOnSquare(
        move.fenAfter,
        move.to,
        move.color,
        immediateMaterialGain
      )
    ) {
      sacrificed.add(move.piece);
    }
  }

  // 2) Karşı-feda: Büyük materyal kazancı olmadan (terfi kazancı dahil <= 1), şah çekişten kaçmadan
  // ve çatal altındaki başka bir taşı kurtarmadan, güvenli kaçışı olan başka bir 3+ puanlık dost taş
  // rakip saldırısı altında bilinçli olarak bırakıldıysa
  if (
    immediateMaterialGain <= 1 &&
    !chessBefore.inCheck() &&
    !movedPieceWasThreatened
  ) {
    const boardAfter = chessAfter.board();
    for (const row of boardAfter) {
      for (const cell of row) {
        if (!cell || cell.color !== move.color || cell.square === move.to) {
          continue;
        }
        const pieceType = cell.type as PieceType;
        const val = PIECE_VALUES[pieceType];
        if (val < 3) continue;

        const hadPieceBefore = chessBefore.get(cell.square);
        if (!hadPieceBefore || hadPieceBefore.color !== move.color) continue;

        // Sıkışmış/güvenli kaçış karesi olmayan taşlar yanlış pozitif üretmesin
        if (!hasSafeEscapeMove(chessBefore, cell.square, move.color)) continue;

        if (
          isPieceSacrificedOnSquare(
            move.fenAfter,
            cell.square,
            move.color,
            immediateMaterialGain
          )
        ) {
          sacrificed.add(pieceType);
        }
      }
    }
  }

  return Array.from(sacrificed);
}

/**
 * Gerçek taktik taş fedası tespiti (Brilliant '!!' için).
 */
export function isGenuinePieceSacrifice(move: RecordedMove): boolean {
  return getSacrificedPieceTypes(move).length > 0;
}

/**
 * Hamlenin gerçek bir Kale fedası (doğrudan kale fedası, kalite fedası veya karşı-kale fedası)
 * olup olmadığını kontrol eder. Sıradan kale değişimlerini reddeder.
 */
export function isGenuineRookSacrifice(move: RecordedMove): boolean {
  return getSacrificedPieceTypes(move).includes('r');
}

/**
 * Brilliant (!!) için standart motor derinliği eşiği.
 * Bu eşiğin altındaki sığ analizlerde (örn. depth 8) sahte fedaları önlemek için
 * ek sıkı kriterler uygulanır.
 */
export const MIN_BRILLIANT_STANDARD_DEPTH = 10;

/**
 * Konum rekabetçiliği üst sınırı (Win%):
 * Fedasız en iyi alternatif zaten ~+3.52 piyon (~%78.5 Win%) ve üzeri açık ara kazanılmış
 * konum veriyorsa feda maçın kaderini belirlemediği için Brilliant yerine Best verilir.
 */
export const BRILLIANT_MAX_NON_SACRIFICE_WIN = 78.5;

/**
 * MultiPV 2 alternatifinin kendisi de bir feda veya tehdit altındaki taşları bırakan
 * ara şah (zwischenzug) ise (örn. 5... Nxg3 karşısında 5... Bb4+) izin verilen üst Win% sınırı.
 */
export const BRILLIANT_MAX_INTERMEZZO_ALT_WIN = 82.5;

/**
 * Konum rekabetçiliği alt sınırı (hamle sonrası Win%):
 * Feda sonrasında oyuncu hâlâ açıkça kayıp/kötü konumdaysa (< ~-1.1 piyon / %40 Win%) Brilliant verilmez.
 */
export const BRILLIANT_MIN_AFTER_WIN = 40;

/**
 * Feda zorunluluğu (MultiPV 1 - MultiPV 2 minimum Win% farkı):
 * Fedasız alternatif hamle zaten neredeyse aynı değerlendirmeyi veriyorsa Brilliant yerine Best verilir.
 */
export const BRILLIANT_MIN_MULTIPV_WIN_GAP = 6.0;

/**
 * Sığ derinlikte (< MIN_BRILLIANT_STANDARD_DEPTH) doğrudan sınıflandırma yapıldığında
 * uygulanan daha sıkı Brilliant eşikleri.
 */
export const BRILLIANT_SHALLOW_MIN_MULTIPV_WIN_GAP = 12.0;
export const BRILLIANT_SHALLOW_MAX_NON_SACRIFICE_WIN = 75;
export const BRILLIANT_SHALLOW_MIN_AFTER_WIN = 45;

/**
 * MultiPV 2 alternatif hamlesinin "taşı feda etmeden oynanabilecek sakin bir alternatif"
 * olup olmadığını ayırt eder:
 * - Alternatif hamle kendi başına gerçek bir taş fedasıysa (çift feda konumu), veya
 * - Alternatif hamle şah çeken bir ara hamle (zwischenzug) olup hamleden önce tehdit altında
 *   olan ve güvenli kaçışı bulunan 3+ puanlık bir dost taşı tehdit altında bırakıyorsa
 *   (örn. 5... Nxg3 karşısında 5... Bb4+), bu hamle fedasız sakin alternatif sayılmaz.
 */
function isAlternativeMoveSacrificialOrIntermezzo(
  fenBefore: string,
  altMoveUci: string,
  moverColor: PieceColor
): boolean {
  if (!altMoveUci || altMoveUci.length < 4) return false;
  const from = altMoveUci.slice(0, 2) as Square;
  const to = altMoveUci.slice(2, 4) as Square;
  const promotion =
    altMoveUci.length > 4
      ? (altMoveUci[4] as 'q' | 'r' | 'b' | 'n')
      : undefined;

  const chessBefore = new Chess(fenBefore);
  const chessAfter = new Chess(fenBefore);
  let applied;
  try {
    applied = chessAfter.move({ from, to, promotion });
  } catch {
    return false;
  }
  if (!applied) return false;

  const altRecordedMove: RecordedMove = {
    ply: 1,
    moveNumber: 1,
    san: applied.san,
    uci: altMoveUci,
    from: applied.from,
    to: applied.to,
    color: applied.color,
    piece: applied.piece as PieceType,
    captured: applied.captured as PieceType | undefined,
    promotion: applied.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
    flags: applied.flags,
    fenBefore,
    fenAfter: chessAfter.fen(),
  };

  // 1) Alternatif hamlenin kendisi de gerçek bir taş fedasıysa
  if (isGenuinePieceSacrifice(altRecordedMove)) {
    return true;
  }

  // 2) Şah çeken ara hamle (zwischenzug) tehdit altındaki başka bir 3+ puanlık dost taşı bırakıyorsa
  if (chessAfter.inCheck()) {
    const boardBefore = chessBefore.board();
    for (const row of boardBefore) {
      for (const cell of row) {
        if (!cell || cell.color !== moverColor || cell.square === from) {
          continue;
        }
        const val = PIECE_VALUES[cell.type as PieceType];
        if (val < 3) continue;

        if (
          isSquareUnderLosingThreat(chessBefore, cell.square, moverColor) &&
          hasSafeEscapeMove(chessBefore, cell.square, moverColor) &&
          isSquareUnderLosingThreat(chessAfter, cell.square, moverColor)
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Sığ derinlikte (örn. toplu analiz Hızlı 8) daha derin (depth 12) doğrulamaya
 * gönderilmesi gereken potansiyel Brilliant (!!) feda adayını hızlıca belirler.
 * Açıkça kayıp, ezici kazanılmış veya büyük kayıplı blunder fedalarını hemen eler
 * ki derin doğrulama yalnızca gerçekçi nadir adaylar için çalışsın.
 */
export function isShallowBrilliantCandidate(
  move: RecordedMove,
  evalBefore: PositionEval,
  evalAfter: PositionEval
): boolean {
  const winBeforeMover = scoreToWinPercentForColor(evalBefore.score, move.color);
  const winAfterMover = scoreToWinPercentForColor(evalAfter.score, move.color);
  const winLoss = Math.max(0, winBeforeMover - winAfterMover);
  const isTopEngineMove =
    Boolean(evalBefore.bestMoveUci) && move.uci === evalBefore.bestMoveUci;

  // Sığ derinlikte belirgin kayıp veren (blunder/mistake) hamleler aday değildir
  if (!isTopEngineMove && winLoss > 3.5) {
    return false;
  }

  // Hamle sonrasında açıkça kayıp konumda kalıyorsa aday değildir
  if (winAfterMover < BRILLIANT_MIN_AFTER_WIN - 6) {
    return false;
  }

  // Zaten ezici üstünlükteki konumlarda (+5 piyon / >%86 Win%) aday değildir
  const pv1 = evalBefore.lines.find((l) => l.multipv === 1);
  const pv2 = evalBefore.lines.find((l) => l.multipv === 2);
  if (
    pv1 &&
    pv2 &&
    pv1.depth === pv2.depth &&
    pv1.bestMoveUci !== pv2.bestMoveUci
  ) {
    const pv2Win = scoreToWinPercentForColor(pv2.score, move.color);
    if (pv2Win > 86) {
      return false;
    }
  } else if (winBeforeMover > 86) {
    return false;
  }

  return isGenuinePieceSacrifice(move);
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

/**
 * Zaten tamamen kayıp (Win% < 10) veya zorunlu mat altındaki pozisyonlarda
 * doğruluğun otomatik %100'e şişmesini sürekli (uçurumsuz) bir tavanla sınırlar;
 * kaybeden tarafın sonraki düzgün savunma hamlelerini aşırı ezmez.
 */
function applyLostPositionAccuracyCap(
  rawAccuracy: number,
  winBeforeMover: number,
  mateBefore: number | null
): number {
  if (mateBefore !== null && mateBefore < 0) {
    // Kaçınılmaz -M1'de tavan %42, daha uzun zorunlu mat savunmalarında %55
    // (Matı hızlandıran hamleler düşük rawAccuracy nedeniyle yine düşük kalır)
    const mateCap = Math.abs(mateBefore) === 1 ? 42 : 55;
    return Math.min(rawAccuracy, mateCap);
  }
  if (winBeforeMover < 10) {
    // Win% = 0 -> %50, Win% = 10 -> %100 (sürekli geçiş, eşik sıçraması yok)
    const lostCap = 50 + winBeforeMover * 5.0;
    return Math.min(rawAccuracy, lostCap);
  }
  return rawAccuracy;
}

function classificationFromEffectiveLoss(
  effectiveWinLoss: number
): Extract<MoveClassification, 'good' | 'inaccuracy' | 'mistake' | 'blunder'> {
  if (effectiveWinLoss > 20.0) return 'blunder';
  if (effectiveWinLoss > 10.0) return 'mistake';
  if (effectiveWinLoss > 5.0) return 'inaccuracy';
  return 'good';
}

export function classifyMove({
  move,
  evalBefore,
  evalAfter,
  isInOpeningBook,
}: ClassifyMoveInput): ClassifyMoveOutput {
  // Bit düzeyinde renk simetrisi için doğrudan hamleyi yapan tarafın işaretli skorundan Win% hesapla
  const winBeforeMover = scoreToWinPercentForColor(evalBefore.score, move.color);
  const winAfterMover = scoreToWinPercentForColor(evalAfter.score, move.color);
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

  const chessBefore = new Chess(move.fenBefore);
  const chessAfter = new Chess(move.fenAfter);
  const legalCount = chessBefore.moves().length;
  const deliveredCheckmate = chessAfter.isCheckmate();

  const mateBefore = mateForMover(evalBefore.score, move.color);
  const mateAfter = deliveredCheckmate
    ? 0
    : mateForMover(evalAfter.score, move.color);

  const isTopEngineMove =
    Boolean(evalBefore.bestMoveUci) && move.uci === evalBefore.bestMoveUci;

  // 2. Tek yasal zorunlu hamle: oyuncunun seçme iradesi yoktur; ufuk kayması ceza yazamaz
  if (legalCount <= 1) {
    const accuracy = applyLostPositionAccuracyCap(100, winBeforeMover, mateBefore);
    const isHopelessOrMated =
      (mateBefore !== null && mateBefore < 0) || winBeforeMover < 5;
    return {
      classification: isHopelessOrMated ? 'good' : 'best',
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy,
    };
  }

  // 3. Tek ve monoton efektif kayıp (effectiveWinLoss) hesabı
  // Motorun 1 numaralı hamlesinde 1-ply ufuk kayması kaynaklı gürültü oyuncuya ceza yazılmaz.
  let effectiveWinLoss = isTopEngineMove ? 0 : winLoss;

  let cpLoss = 0;
  const bothCp =
    evalBefore.score.type === 'cp' && evalAfter.score.type === 'cp';
  if (bothCp) {
    const cpBefore = scoreForColor(evalBefore.score, move.color).value;
    const cpAfter = scoreForColor(evalAfter.score, move.color).value;
    cpLoss = Math.max(0, cpBefore - cpAfter);

    // Uç skorlarda (±6..±25) sigmoid düzleşmesi kaynaklı büyük taş kayıplarının gözden kaçmasını önle
    if (!isTopEngineMove) {
      if (winBeforeMover < 25) {
        const losingTailFloor = Math.min(24, Math.max(0, (cpLoss - 30) / 23));
        effectiveWinLoss = Math.max(effectiveWinLoss, losingTailFloor);
      } else if (winBeforeMover > 75) {
        const winningTailFloor = Math.min(24, Math.max(0, (cpLoss - 40) / 40));
        effectiveWinLoss = Math.max(effectiveWinLoss, winningTailFloor);
      }
    }
  }

  // Zorunlu mat geçişlerini monoton efektif kayba yansıt (motorun #1 hamlesi hariç)
  if (!isTopEngineMove) {
    const walkedIntoMate =
      (mateBefore === null || mateBefore > 0) &&
      mateAfter !== null &&
      mateAfter < 0;
    const missedForcedMate =
      mateBefore !== null && mateBefore > 0 && mateAfter === null;
    const delayedForcedMate =
      mateBefore !== null &&
      mateBefore > 0 &&
      !deliveredCheckmate &&
      mateAfter !== null &&
      mateAfter > 0;
    const acceleratedOpponentMate =
      mateBefore !== null &&
      mateBefore < 0 &&
      mateAfter !== null &&
      mateAfter < 0 &&
      Math.abs(mateAfter) < Math.abs(mateBefore);

    if (walkedIntoMate && mateAfter !== null) {
      const mateDist = Math.abs(mateAfter);
      // Zorunlu mata yürümek daima sonlu cp kaybı tavanından (>= 24.5) ağır ve mat mesafesinde monotondur
      const distPenalty = 24.5 + Math.max(0, 6 - mateDist) * 0.8;
      const mateFloor = winBeforeMover >= 10 ? Math.max(28, distPenalty) : distPenalty;
      effectiveWinLoss = Math.max(effectiveWinLoss, mateFloor);
    } else if (missedForcedMate && mateBefore !== null) {
      const mateFloor = mateBefore === 1 ? 16 : mateBefore === 2 ? 12 : 8;
      effectiveWinLoss = Math.max(effectiveWinLoss, mateFloor);
    } else if (delayedForcedMate && mateBefore !== null && mateAfter !== null) {
      const mateDelay = mateAfter - (mateBefore - 1);
      if (mateDelay >= 1) {
        const delayFloor =
          mateBefore === 1
            ? Math.min(11.5, 4.5 + mateDelay * 1.5)
            : Math.min(mateBefore === 2 ? 10 : 7.5, mateDelay * 1.5);
        effectiveWinLoss = Math.max(effectiveWinLoss, delayFloor);
      }
    } else if (
      acceleratedOpponentMate &&
      mateBefore !== null &&
      mateAfter !== null
    ) {
      const shortenedBy = Math.abs(mateBefore) - Math.abs(mateAfter);
      const accelFloor =
        Math.abs(mateAfter) === 1 ? 22 : shortenedBy >= 2 ? 21 : 12;
      effectiveWinLoss = Math.max(effectiveWinLoss, accelFloor);
    }
  }

  const accuracy = applyLostPositionAccuracyCap(
    moveAccuracyFromWinLoss(effectiveWinLoss),
    winBeforeMover,
    mateBefore
  );

  // 4. Zaten zorunlu mat altındayken mat altında kalmaya devam etme:
  // Asla Best / Great / Brilliant verilmez; matı kısaltmadıysa en fazla Good alır.
  if (
    mateBefore !== null &&
    mateBefore < 0 &&
    mateAfter !== null &&
    mateAfter < 0
  ) {
    return {
      classification: classificationFromEffectiveLoss(effectiveWinLoss),
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy,
    };
  }

  // 5. Hata eşikleri (tüm mat ve cp kayıpları tek monoton kaynaktan gelir)
  if (effectiveWinLoss > 5.0) {
    return {
      classification: classificationFromEffectiveLoss(effectiveWinLoss),
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy,
    };
  }

  const pv1 = evalBefore.lines.find((l) => l.multipv === 1);
  const pv2 = evalBefore.lines.find((l) => l.multipv === 2);
  const hasConsistentPv2 = Boolean(
    pv1 &&
      pv2 &&
      pv1.depth === pv2.depth &&
      pv1.bestMoveUci !== pv2.bestMoveUci
  );
  const pv1Win =
    hasConsistentPv2 && pv1
      ? scoreToWinPercentForColor(pv1.score, move.color)
      : winBeforeMover;
  const pv2Win =
    hasConsistentPv2 && pv2
      ? scoreToWinPercentForColor(pv2.score, move.color)
      : null;
  const onlyMoveGap = pv2Win !== null ? pv1Win - pv2Win : null;

  // 6. Brilliant (!!):
  //    - Motorun 1 numaralı hamlesi + gerçek taktik taş fedası
  //    - Konum rekabetçiliği: zaten açık ara kazanılmış (+3.5/+4.0+ piyon) veya hâlâ kayıp konumlar hariç
  //    - Feda zorunluluğu (MultiPV 2): fedasız sakin alternatif neredeyse aynı skoru veriyorsa Brilliant değil Best
  //    - Sığ derinlik koruması (< 10): MultiPV 2 zorunluluğu + daha yüksek fark ve dar konum penceresi
  const minEvalDepth = Math.min(evalBefore.depth, evalAfter.depth);
  const isShallowDepth = minEvalDepth < MIN_BRILLIANT_STANDARD_DEPTH;
  const maxBrilliantWinLoss = isShallowDepth ? 1.5 : 5.0;
  const afterWinFloor = isShallowDepth
    ? BRILLIANT_SHALLOW_MIN_AFTER_WIN
    : BRILLIANT_MIN_AFTER_WIN;

  if (
    isTopEngineMove &&
    effectiveWinLoss <= 1.0 &&
    winLoss <= maxBrilliantWinLoss &&
    winBeforeMover >= 15 &&
    winAfterMover >= afterWinFloor &&
    isGenuinePieceSacrifice(move)
  ) {
    let passesCompetitivenessAndNecessity = false;

    if (hasConsistentPv2 && pv2 && pv2Win !== null && onlyMoveGap !== null) {
      if (isShallowDepth) {
        // Sığ derinlikte yalnızca açık ara tek kazanan/kurtarıcı fedalar geçebilir
        passesCompetitivenessAndNecessity =
          pv2Win <= BRILLIANT_SHALLOW_MAX_NON_SACRIFICE_WIN &&
          onlyMoveGap >= BRILLIANT_SHALLOW_MIN_MULTIPV_WIN_GAP &&
          winAfterMover - pv2Win >= BRILLIANT_SHALLOW_MIN_MULTIPV_WIN_GAP * 0.5;
      } else {
        const pv2IsSacOrIntermezzo = isAlternativeMoveSacrificialOrIntermezzo(
          move.fenBefore,
          pv2.bestMoveUci,
          move.color
        );
        if (pv2IsSacOrIntermezzo) {
          // Alternatif de feda veya tehdit altındaki taşları bırakan ara şahsa (örn. 5... Nxg3 vs 5... Bb4+)
          passesCompetitivenessAndNecessity =
            pv2Win <= BRILLIANT_MAX_INTERMEZZO_ALT_WIN && onlyMoveGap >= 0;
        } else {
          // Fedasız sakin alternatif varsa: konum zaten açık ara kazanılmış olmamalı VE feda belirgin üstünlük sağlamalı
          passesCompetitivenessAndNecessity =
            pv2Win <= BRILLIANT_MAX_NON_SACRIFICE_WIN &&
            onlyMoveGap >= BRILLIANT_MIN_MULTIPV_WIN_GAP &&
            winAfterMover - pv2Win >= BRILLIANT_MIN_MULTIPV_WIN_GAP * 0.5;
        }
      }
    } else if (!isShallowDepth) {
      // MultiPV 2 yoksa yalnızca standart derinlikte ve dengeli/kritik konumlarda izin ver
      passesCompetitivenessAndNecessity =
        winBeforeMover <= BRILLIANT_MAX_NON_SACRIFICE_WIN;
    }

    if (passesCompetitivenessAndNecessity) {
      return {
        classification: 'brilliant',
        winBeforeMover,
        winAfterMover,
        winLoss,
        accuracy: applyLostPositionAccuracyCap(
          moveAccuracyFromWinLoss(Math.min(effectiveWinLoss, 0.5)),
          winBeforeMover,
          mateBefore
        ),
      };
    }
  }

  // 7. Great (!): Aynı derinlikteki MultiPV 1 ile 2 arasında >= 15% Win farkı olan tek iyi hamle
  if (
    hasConsistentPv2 &&
    pv2 &&
    onlyMoveGap !== null &&
    (isTopEngineMove || (effectiveWinLoss <= 1.0 && move.uci !== pv2.bestMoveUci))
  ) {
    if (onlyMoveGap >= 15 && winAfterMover >= 35) {
      return {
        classification: 'great',
        winBeforeMover,
        winAfterMover,
        winLoss,
        accuracy,
      };
    }
  }

  // 8. Best (★): Motorun 1 numaralı hamlesi, mat teslimi veya özdeş kalitede alternatif
  const isNearIdenticalAlternative = bothCp
    ? cpLoss <= 20 && winBeforeMover >= 5
    : mateBefore !== null && mateBefore > 0
      ? mateAfter !== null && mateAfter > 0 && mateAfter <= mateBefore - 1
      : mateAfter !== null && mateAfter > 0;

  if (
    effectiveWinLoss <= 0.5 &&
    (isTopEngineMove || deliveredCheckmate || isNearIdenticalAlternative)
  ) {
    return {
      classification: 'best',
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy,
    };
  }

  // 9. Good (✅)
  return {
    classification: 'good',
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
  // Ağırlıklı ortalama (%72) ile büyük hatalara duyarlı harmonik ortalamayı (%28, taban 20)
  // harmanlar; tek bir büyük hata cezalandırılır ancak kalan düzgün hamleleri tamamen ezmez.
  let weightSum = 0;
  let weightedAccSum = 0;
  let harmonicDenom = 0;

  for (const m of sideMoves) {
    const safeAcc = Number.isFinite(m.accuracy)
      ? Math.max(0, Math.min(100, m.accuracy))
      : 0;
    const weight =
      m.classification === 'book' ? 0.5 : 1 + (100 - safeAcc) / 100;
    weightSum += weight;
    weightedAccSum += safeAcc * weight;
    harmonicDenom += weight / Math.max(20, safeAcc);
  }

  if (weightSum <= 0 || weightedAccSum <= 0) {
    return { accuracy: 0, counts };
  }

  const weightedMean = weightedAccSum / weightSum;
  const harmonicMean = weightSum / harmonicDenom;
  const blended = 0.72 * weightedMean + 0.28 * harmonicMean;
  const accuracy = Math.round(Math.max(0, Math.min(100, blended)) * 10) / 10;

  return { accuracy, counts };
}

export function formatEvalLabel(score: EvalScore): string {
  if (!Number.isFinite(score.value)) return '0.0';
  if (score.type === 'mate') {
    const abs = Math.abs(score.value);
    return score.value >= 0 ? `M${abs}` : `-M${abs}`;
  }
  const pawns = score.value / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}
