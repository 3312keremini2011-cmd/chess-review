import { Chess, type Square } from 'chess.js';
import type { PieceColor, PieceType, RecordedMove } from '../types/chess';
import type {
  EvalScore,
  MoveClassification,
  PositionEval,
  ReviewedMove,
} from '../types/review';
import { PIECE_VALUES } from '../core/chessRules';
import {
  classifyMove,
  moveAccuracyFromWinLoss,
  scoreToWinPercentWhite,
  winPercentForColor,
} from './classification';
import { isBookPosition } from './openingBook';
import { StockfishClient } from './stockfishClient';
import { CHESS_PUZZLES, type ChessPuzzle } from '../data/puzzles';

/**
 * Koç Levy'nin sarı yıldırımlı öfke (gemini-svg(1).svg) ve canlı maçta
 * kırmızı lazer ceza akışını tetikleyen ağır hata türleri.
 */
export type RageTriggerReason =
  | 'ruined_mate'
  | 'stalemate'
  | 'allowed_mate'
  | 'catastrophic_blunder';

export interface RageDetectionInput {
  fenBefore: string;
  fenAfter: string;
  moverColor: PieceColor;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
  playedUci?: string;
  bestMoveUci?: string;
  classification?: MoveClassification;
  winBeforeMover?: number;
  winAfterMover?: number;
  winLoss?: number;
}

const SAFE_CLASSIFICATIONS: ReadonlySet<MoveClassification> = new Set([
  'book',
  'brilliant',
  'great',
  'best',
  'good',
]);

function mateForMover(score: EvalScore, color: PieceColor): number | null {
  if (score.type !== 'mate' || !Number.isFinite(score.value) || score.value === 0) {
    return null;
  }
  return color === 'w' ? score.value : -score.value;
}

function getMaterialAdvantageFor(fen: string, color: PieceColor): number {
  try {
    const chess = new Chess(fen);
    let score = 0;
    for (const row of chess.board()) {
      for (const cell of row) {
        if (!cell || cell.type === 'k') continue;
        const val = PIECE_VALUES[cell.type as PieceType];
        score += cell.color === color ? val : -val;
      }
    }
    return score;
  } catch {
    return 0;
  }
}

/**
 * Bir hamlenin Koç Levy'nin sarı yıldırımlı öfke modunu tetikleyecek düzeyde
 * yıkıcı olup olmadığını (Game Review ve canlı Koç maçı için tek doğruluk kaynağı) belirler:
 *  - Motorun en iyi hamlesine (`bestMoveUci === playedUci`) veya `book/brilliant/great/best/good`
 *    sınıflandırmalarına ASLA öfke/lazer tetiklenmez.
 *  1) 1–3 hamlede zorunlu mat varken matı tamamen bozmak
 *  2) Kazanılmış / üstün konumda pat (stalemate) yapmak
 *  3) Oynanabilir konumda (`winBefore >= 12`) rakibe 1–3 hamlede zorunlu mat vermek
 *  4) Açıkça kazanılmış bir konumu tek hamlede tamamen kaybetmek
 */
export function detectCatastrophicRage(
  input: RageDetectionInput
): RageTriggerReason | null {
  const {
    fenBefore,
    fenAfter,
    moverColor,
    evalBefore,
    evalAfter,
    playedUci,
    bestMoveUci,
    classification,
  } = input;

  // En iyi hamle veya iyi/harika/parlak/teori hamlelerine ASLA lazer/öfke tetikleme!
  if (bestMoveUci && playedUci && bestMoveUci === playedUci) {
    return null;
  }
  if (classification && SAFE_CLASSIFICATIONS.has(classification)) {
    return null;
  }

  const mateBefore = mateForMover(evalBefore, moverColor);
  const mateAfter = mateForMover(evalAfter, moverColor);

  const winBefore =
    input.winBeforeMover ??
    winPercentForColor(scoreToWinPercentWhite(evalBefore), moverColor);
  const winAfter =
    input.winAfterMover ??
    winPercentForColor(scoreToWinPercentWhite(evalAfter), moverColor);
  const winLoss = input.winLoss ?? Math.max(0, winBefore - winAfter);

  // 1) Kazanılmış / üstün konumda pat (stalemate)
  try {
    const chessAfter = new Chess(fenAfter);
    if (chessAfter.isStalemate()) {
      const matAdv = getMaterialAdvantageFor(fenBefore, moverColor);
      if (
        (mateBefore !== null && mateBefore > 0) ||
        winBefore >= 65 ||
        matAdv >= 3
      ) {
        return 'stalemate';
      }
    }
  } catch {
    // Sentetik test FEN'lerinde sessizce geç
  }

  // 2) 1–3 hamlede zorunlu mat varken matı tamamen bozmak
  if (
    mateBefore !== null &&
    mateBefore > 0 &&
    mateBefore <= 3 &&
    (mateAfter === null || mateAfter <= 0)
  ) {
    return 'ruined_mate';
  }

  // 3) Rakibe 1–3 hamlede zorunlu mat vermek
  //    (Zaten tamamen kayıp/ezilmiş konumda — ör. -21.8, winBefore < 12% — ufuk etkisiyle
  //     ortaya çıkan kaçınılmaz matlarda oyuncuyu lazer döngüsüne kilitleme!)
  if (
    mateAfter !== null &&
    mateAfter < 0 &&
    Math.abs(mateAfter) <= 3 &&
    winBefore >= 12
  ) {
    const mateIn = Math.abs(mateAfter);
    const wasAlreadyDoomed =
      mateBefore !== null && mateBefore < 0 && Math.abs(mateBefore) <= mateIn + 1;
    if (!wasAlreadyDoomed) {
      return 'allowed_mate';
    }
  }

  // 4) Açıkça kazanılmış konumda felaket çöküş (ör. +%82 kazanırken %30'un altına düşmek)
  if (winBefore >= 82 && winAfter <= 30 && winLoss >= 52) {
    return 'catastrophic_blunder';
  }

  return null;
}

/**
 * Verilen FEN konumunda sırası gelen tarafın 1 hamlede matı var mı hızlıca kontrol eder.
 */
export function hasImmediateCheckmate(fen: string): boolean {
  try {
    const chess = new Chess(fen);
    const moves = chess.moves({ verbose: true });
    for (const m of moves) {
      if (m.san.endsWith('#')) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Verilen FEN konumunda sırası gelen tarafın tüm 1 hamlede mat UCI hamlelerini döner.
 */
export function findMateInOneUcis(fen: string): string[] {
  try {
    const chess = new Chess(fen);
    const moves = chess.moves({ verbose: true });
    const result: string[] = [];
    for (const m of moves) {
      if (m.san.endsWith('#')) {
        result.push(`${m.from}${m.to}${m.promotion ?? ''}`);
      }
    }
    return result;
  } catch {
    return [];
  }
}

/**
 * Tek bir aday hamlenin rakibe 1 hamlede mat verip vermediğini kontrol eder.
 */
function moveAllowsOpponentMateInOne(
  fen: string,
  from: Square,
  to: Square,
  promotion?: 'q' | 'r' | 'b' | 'n'
): boolean {
  try {
    const chess = new Chess(fen);
    const applied = chess.move({ from, to, promotion: promotion ?? 'q' });
    if (!applied) return false;
    if (chess.isGameOver()) return false;
    return hasImmediateCheckmate(chess.fen());
  } catch {
    return false;
  }
}

/**
 * Tek bir aday hamlenin pat (stalemate) yapıp yapmadığını kontrol eder.
 */
function moveCausesStalemate(
  fen: string,
  from: Square,
  to: Square,
  promotion?: 'q' | 'r' | 'b' | 'n'
): boolean {
  try {
    const chess = new Chess(fen);
    const applied = chess.move({ from, to, promotion: promotion ?? 'q' });
    if (!applied) return false;
    return chess.isStalemate();
  } catch {
    return false;
  }
}

/**
 * Taşın hedef karede rakibin daha düşük değerli taşı veya korumasız olarak
 * bedava vezir kaybına yol açıp açmadığını hızlıca kontrol eder.
 */
function moveHangsQueenCatastrophically(
  fen: string,
  from: Square,
  to: Square,
  moverColor: PieceColor
): boolean {
  try {
    const chess = new Chess(fen);
    const movingPiece = chess.get(from);
    if (!movingPiece || movingPiece.type !== 'q') return false;
    const applied = chess.move({ from, to });
    if (!applied || chess.isGameOver()) return false;
    if (applied.captured === 'q') return false; // Vezir takası blunder değildir

    const oppCaptures = chess
      .moves({ verbose: true })
      .filter((m) => m.to === to);
    if (oppCaptures.length === 0) return false;

    for (const cap of oppCaptures) {
      const afterCap = new Chess(chess.fen());
      const capApplied = afterCap.move(cap);
      if (!capApplied) continue;
      const recaptures = afterCap
        .moves({ verbose: true })
        .filter((m) => m.to === to);
      const attackerVal = PIECE_VALUES[capApplied.piece as PieceType];
      // Korumasız vezir veya piyon/hafif taşla bedava alınıyor
      if (recaptures.length === 0 || attackerVal <= 5) {
        // Materyal olarak zaten çok önde olup mat tehdidi varsa hariç
        if (!afterCap.inCheck() && getMaterialAdvantageFor(fen, moverColor) < 12) {
          return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Koç Levy'ye karşı oynarken oyuncu bir taşa dokunduğunda veya sürüklediğinde
 * (< 2 ms senkron kontrol + mevcut Stockfish ön değerlendirmesi) o taşın/hamlenin
 * 1–3 hamlede matı bozup bozmadığını, pat yapıp yapmadığını veya mata yol açıp açmadığını tespit eder.
 */
export function inspectTouchedPieceDanger(
  fen: string,
  fromSquare: Square,
  hoverTarget: Square | null,
  positionEval: PositionEval | null
): RageTriggerReason | null {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return null;
  }

  const moverColor = chess.turn() as PieceColor;
  const piece = chess.get(fromSquare);
  if (!piece || piece.color !== moverColor) return null;

  const pieceMoves = chess.moves({ square: fromSquare, verbose: true });
  if (pieceMoves.length === 0) return null;

  const hoveredMove =
    hoverTarget && hoverTarget !== fromSquare
      ? pieceMoves.find((m) => m.to === hoverTarget) ?? null
      : null;

  const hoveredUci = hoveredMove
    ? `${hoveredMove.from}${hoveredMove.to}${hoveredMove.promotion ?? ''}`
    : null;

  // Motorun en iyi hamlesi seçiliyken/üzerindeyken ASLA öfke/uyarı verme!
  if (positionEval?.bestMoveUci) {
    if (hoveredUci && hoveredUci === positionEval.bestMoveUci) {
      return null;
    }
    if (!hoveredMove && positionEval.bestMoveUci.slice(0, 2) === fromSquare) {
      return null;
    }
  }

  // 1) 1–3 hamlede mat kontrolü (hem senkron M1 hem Stockfish M1–M3)
  const syncMateInOneUcis = findMateInOneUcis(fen);
  const mateBeforeFromEval = positionEval
    ? mateForMover(positionEval.score, moverColor)
    : null;
  const hasForcedMate1To3 =
    syncMateInOneUcis.length > 0 ||
    (mateBeforeFromEval !== null &&
      mateBeforeFromEval > 0 &&
      mateBeforeFromEval <= 3);

  if (hasForcedMate1To3) {
    const winningMateUcis = new Set<string>(syncMateInOneUcis);
    if (positionEval) {
      for (const line of positionEval.lines) {
        const lineMate = mateForMover(line.score, moverColor);
        if (lineMate !== null && lineMate > 0 && lineMate <= 3 && line.bestMoveUci) {
          winningMateUcis.add(line.bestMoveUci);
        }
      }
      if (
        mateBeforeFromEval !== null &&
        mateBeforeFromEval > 0 &&
        mateBeforeFromEval <= 3 &&
        positionEval.bestMoveUci
      ) {
        winningMateUcis.add(positionEval.bestMoveUci);
      }
    }

    if (winningMateUcis.size > 0) {
      if (hoveredMove && hoveredUci) {
        if (!winningMateUcis.has(hoveredUci) && !hoveredMove.san.endsWith('#')) {
          return 'ruined_mate';
        }
      } else {
        const pieceCanMate = pieceMoves.some((m) => {
          const uci = `${m.from}${m.to}${m.promotion ?? ''}`;
          return winningMateUcis.has(uci) || m.san.endsWith('#');
        });
        if (!pieceCanMate) {
          return 'ruined_mate';
        }
      }
    }
  }

  // 2) Pat (Stalemate) tehlikesi kontrolü (kazanılmış/üstün konumda)
  const winBefore = positionEval
    ? winPercentForColor(positionEval.winPercentWhite, moverColor)
    : 50;
  const matAdv = getMaterialAdvantageFor(fen, moverColor);
  const isWinning = hasForcedMate1To3 || winBefore >= 65 || matAdv >= 3;

  if (isWinning) {
    if (hoveredMove) {
      if (
        moveCausesStalemate(
          fen,
          hoveredMove.from,
          hoveredMove.to,
          hoveredMove.promotion as 'q' | 'r' | 'b' | 'n' | undefined
        )
      ) {
        return 'stalemate';
      }
    } else {
      let stalemateMoves = 0;
      for (const m of pieceMoves) {
        if (
          moveCausesStalemate(
            fen,
            m.from,
            m.to,
            m.promotion as 'q' | 'r' | 'b' | 'n' | undefined
          )
        ) {
          stalemateMoves++;
        }
      }
      // Taşın hamlelerinin en az yarısı pat yapıyorsa dokunur dokunmaz uyar
      if (stalemateMoves > 0 && stalemateMoves >= Math.ceil(pieceMoves.length * 0.5)) {
        return 'stalemate';
      }
    }
  }

  // Zaten tamamen kayıp konumda (ör. -20, winBefore < 12%) her taşta sahte öfke tetikleme
  if (positionEval && winBefore < 12) {
    return null;
  }

  // 3) Rakibe 1 hamlede mat verme tehlikesi
  if (hoveredMove) {
    if (
      moveAllowsOpponentMateInOne(
        fen,
        hoveredMove.from,
        hoveredMove.to,
        hoveredMove.promotion as 'q' | 'r' | 'b' | 'n' | undefined
      )
    ) {
      return 'allowed_mate';
    }
    if (moveHangsQueenCatastrophically(fen, hoveredMove.from, hoveredMove.to, moverColor)) {
      return 'catastrophic_blunder';
    }
  } else {
    // Taşa dokunulduğunda: bu taşı oynamanın çoğu/tümü rakibe 1 hamlede mat veriyorsa
    // (ve tahtada mat vermeyen en az bir güvenli hamle varsa) hemen sarı yıldırımı yak!
    let mateAllowingCount = 0;
    for (const m of pieceMoves) {
      if (
        moveAllowsOpponentMateInOne(
          fen,
          m.from,
          m.to,
          m.promotion as 'q' | 'r' | 'b' | 'n' | undefined
        )
      ) {
        mateAllowingCount++;
      }
    }

    if (
      mateAllowingCount > 0 &&
      mateAllowingCount >= Math.ceil(pieceMoves.length * 0.6)
    ) {
      // Gerçekten güvenli bir alternatif var mı kontrol et (zaten kaçınılmaz matta false-positive olmasın)
      const allMoves = chess.moves({ verbose: true });
      const hasSafeAlternative = allMoves.some(
        (m) =>
          m.from !== fromSquare &&
          !moveAllowsOpponentMateInOne(
            fen,
            m.from,
            m.to,
            m.promotion as 'q' | 'r' | 'b' | 'n' | undefined
          )
      );
      if (hasSafeAlternative) {
        return 'allowed_mate';
      }
    }

    // Stockfish MultiPV tek kurtarıcı hamle (only-move survival) tespit ettiyse:
    // PV1 hayatta kalıyor veya kazanıyor, PV2 ise rakibe mat/ağır kayıp veriyorsa, başka taşa dokunmak blunder!
    if (positionEval && positionEval.lines.length >= 2) {
      const pv1 = positionEval.lines[0];
      const pv2 = positionEval.lines[1];
      const pv1Mate = mateForMover(pv1.score, moverColor);
      const pv2Mate = mateForMover(pv2.score, moverColor);
      const pv1Win = winPercentForColor(
        scoreToWinPercentWhite(pv1.score),
        moverColor
      );
      const pv2Win = winPercentForColor(
        scoreToWinPercentWhite(pv2.score),
        moverColor
      );
      const bestFrom = pv1.bestMoveUci?.slice(0, 2) as Square | undefined;

      if (bestFrom && bestFrom !== fromSquare && pv1Win >= 15) {
        if (
          pv2Mate !== null &&
          pv2Mate < 0 &&
          Math.abs(pv2Mate) <= 3 &&
          (pv1Mate === null || pv1Mate > 0)
        ) {
          return 'allowed_mate';
        }
        if (pv1Win >= 75 && pv2Win <= 22) {
          return 'catastrophic_blunder';
        }
      }
    }
  }

  return null;
}

/**
 * Ceza modu için 1–2 hamlede mat olan 5 farklı bulmaca seçer.
 */
export function selectPunishmentPuzzles(
  count = 5,
  rng: () => number = Math.random
): ChessPuzzle[] {
  const matePool = CHESS_PUZZLES.filter(
    (p) => p.expectsCheckmate === true && p.solutionUci.length <= 3
  );
  const copy = [...matePool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length));
}

function normalizeFenKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

function uciToSanSafe(fen: string, uci: string): string | undefined {
  if (!uci || uci.length < 4) return undefined;
  try {
    const chess = new Chess(fen);
    const m = chess.move({
      from: uci.slice(0, 2) as Square,
      to: uci.slice(2, 4) as Square,
      promotion:
        uci.length > 4 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined,
    });
    return m?.san;
  } catch {
    return undefined;
  }
}

export interface LiveMoveEvaluationResult {
  reviewedMove: ReviewedMove;
  rageReason: RageTriggerReason | null;
}

/**
 * Koç Levy'ye karşı canlı maçta her oyuncu hamlesini anında (MultiPV 2, tam güç)
 * değerlendirip rozet ve olası öfke/lazer tetiğini üreten özel Stockfish yöneticisi.
 */
export class LiveCoachController {
  private client: StockfishClient | null = null;
  private initialized = false;
  private cache = new Map<string, PositionEval>();

  private async ensureReady(signal?: AbortSignal): Promise<StockfishClient> {
    if (!this.client) {
      this.client = new StockfishClient();
      this.initialized = false;
    }
    if (!this.initialized) {
      await this.client.init(2, signal);
      await this.client.resetFullStrength(2, signal);
      this.initialized = true;
    }
    return this.client;
  }

  async evaluatePosition(
    fen: string,
    depth = 10,
    signal?: AbortSignal
  ): Promise<PositionEval> {
    const key = normalizeFenKey(fen);
    const cached = this.cache.get(key);
    if (cached && cached.depth >= depth) {
      return cached;
    }

    // Terminal konumlarda (mat/pat/beraberlik) motoru beklemeye gerek yok
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      const turn = chess.turn();
      const score: EvalScore = { type: 'mate', value: turn === 'w' ? -1 : 1 };
      // Mat olmuş konumda kesin skor (Beyaz mat olduysa -0/0% win, Siyah mat olduysa +0/100% win)
      const evalObj: PositionEval = {
        fen,
        depth,
        lines: [],
        bestMoveUci: '',
        score: { type: 'mate', value: turn === 'w' ? -0.1 : 0.1 },
        winPercentWhite: turn === 'w' ? 0 : 100,
      };
      // score.value integer tutalım
      evalObj.score = score;
      return evalObj;
    }
    if (chess.isDraw()) {
      const drawEval: PositionEval = {
        fen,
        depth,
        lines: [],
        bestMoveUci: '',
        score: { type: 'cp', value: 0 },
        winPercentWhite: 50,
      };
      this.cache.set(key, drawEval);
      return drawEval;
    }

    const client = await this.ensureReady(signal);
    const evalRes = await client.evaluatePosition(fen, depth, signal);
    if (this.cache.size > 400) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(key, evalRes);
    return evalRes;
  }

  async evaluatePlayerMove(
    move: RecordedMove,
    preEval: PositionEval | null,
    depth = 10,
    signal?: AbortSignal
  ): Promise<LiveMoveEvaluationResult> {
    const evalBefore =
      preEval && normalizeFenKey(preEval.fen) === normalizeFenKey(move.fenBefore)
        ? preEval
        : await this.evaluatePosition(move.fenBefore, depth, signal);

    const evalAfter = await this.evaluatePosition(move.fenAfter, depth, signal);

    const isInOpeningBook = move.ply <= 16 && isBookPosition(move.fenAfter);
    const {
      classification,
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy,
    } = classifyMove({
      move,
      evalBefore,
      evalAfter,
      isInOpeningBook,
    });

    const bestMoveUci = evalBefore.bestMoveUci;
    const bestMoveSan = uciToSanSafe(move.fenBefore, bestMoveUci);

    const reviewedMove: ReviewedMove = {
      ply: move.ply,
      move,
      evalBefore,
      evalAfter,
      bestMoveUci,
      bestMoveSan,
      classification,
      winBeforeMover,
      winAfterMover,
      winLoss,
      accuracy: Number.isFinite(accuracy)
        ? accuracy
        : moveAccuracyFromWinLoss(winLoss),
    };

    const rageReason = detectCatastrophicRage({
      fenBefore: move.fenBefore,
      fenAfter: move.fenAfter,
      moverColor: move.color,
      evalBefore: evalBefore.score,
      evalAfter: evalAfter.score,
      playedUci: move.uci,
      bestMoveUci,
      classification,
      winBeforeMover,
      winAfterMover,
      winLoss,
    });

    return { reviewedMove, rageReason };
  }

  terminate(): void {
    this.client?.terminate();
    this.client = null;
    this.initialized = false;
    this.cache.clear();
  }
}
