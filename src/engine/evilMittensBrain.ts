import { Chess } from 'chess.js';
import type { MoveAttempt, PieceColor, PromotionPiece } from '../types/chess';
import type { EvalScore, PvLine } from '../types/review';
import { parseUci } from '../core/chessRules';
import type { SearchSpec } from './stockfishClient';
import type { EvilMittensEvent } from './evilMittensTaunts';

export type EvilMittensPlayStyle = 'cat_and_mouse' | 'ruthless';
export type EvilMittensPhase =
  | 'troll_opening'
  | 'crushing'
  | 'cat_and_mouse'
  | 'forced';

export const CAT_AND_MOUSE_ENTRY_CP = 500;
export const CAT_AND_MOUSE_MIN_CANDIDATE_CP = 450;
export const CAT_AND_MOUSE_MAX_HALFMOVE = 65;
export const CAT_AND_MOUSE_MIN_TIME_MS = 25_000;
export const CAT_AND_MOUSE_MAX_STREAK = 7;
export const EVIL_MITTENS_BLUNDER_DELTA_CP = 220;

export const EVIL_MITTENS_WHITE_TROLL_OPENINGS: readonly string[] = [
  'a2a3',
  'h2h3',
  'e2e3',
  'b2b3',
  'b1c3',
];

export const EVIL_MITTENS_BLACK_TROLL_OPENINGS: readonly string[] = [
  'a7a6',
  'h7h6',
  'b7b6',
  'e7e6',
];

/**
 * Tekrar kontrolü için FEN'i taş yerleşimi + sıra + rok + en passant bileşenlerine indirger.
 */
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

/**
 * Beyaz perspektifindeki Stockfish EvalScore değerini bot perspektifinde centipawn'a çevirir.
 * Zorunlu mat pozitifse +90.000..+99.900 bandında (daha kısa mat daha yüksek puan) döner.
 */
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

/**
 * Bot lehine zorunlu mat varsa kaç hamlede mat olduğunu döner; yoksa null.
 */
export function getBotMateInMoves(
  score: EvalScore,
  botColor: PieceColor
): number | null {
  if (score.type !== 'mate') return null;
  const signed = botColor === 'w' ? score.value : -score.value;
  return signed > 0 ? signed : null;
}

/**
 * İlk 5 hamlede (<= 10 ply) oyuncunun Çoban Matı / erken vezir tuzağı (Qh5, Qf3, Bc4+Ng5 vb.)
 * kurup kurmadığını tespit eder.
 */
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
    // Oyuncu Beyaz: erken Qh5, Qf3, veya Bc4 + Ng5/Qh5/Qf3 kombinasyonları
    const hasEarlyQueenSortie = playerMoves.some(
      (m) => m === 'd1h5' || m === 'd1f3' || m.endsWith('h5') && m.startsWith('d1')
    );
    if (hasEarlyQueenSortie) return true;

    const hasBc4 = playerMoves.includes('f1c4');
    const hasNg5 = playerMoves.some((m) => m === 'f3g5' || m === 'e4g5');
    if (hasBc4 && hasNg5) return true;
  } else {
    // Oyuncu Siyah: erken Qh4, Qf6, veya Bc5 + Ng4 kombinasyonları
    const hasEarlyQueenSortie = playerMoves.some(
      (m) => m === 'd8h4' || m === 'd8f6'
    );
    if (hasEarlyQueenSortie) return true;

    const hasBc5 = playerMoves.includes('f8c5');
    const hasNg4 = playerMoves.some((m) => m === 'f6g4' || m === 'e5g4');
    if (hasBc5 && hasNg4) return true;
  }

  // Ek tahta taraması: erken vezir rakip kampa yaklaşmış mı?
  try {
    const chess = new Chess(fen);
    const playerColor: PieceColor = botColor === 'w' ? 'b' : 'w';
    const queenTargets = playerColor === 'w' ? (['h5', 'f3'] as const) : (['h4', 'f6'] as const);
    for (const sq of queenTargets) {
      const piece = chess.get(sq);
      if (piece && piece.color === playerColor && piece.type === 'q') {
        return true;
      }
    }
  } catch {
    // FEN geçersizse yoksay
  }

  return false;
}

export interface TrollOpeningSelection {
  move: MoveAttempt | null;
  cheapTrickDetected: boolean;
}

/**
 * Faz 1 — Troll Açılış Seçici.
 * Yalnızca `cat_and_mouse` tarzında, ilk 1–2 hamlede (`nextPly <= 4`) ve erken tuzak yoksa çalışır.
 */
export function pickEvilMittensOpeningMove(params: {
  fen: string;
  nextPly: number;
  uciMoves: readonly string[];
  botColor: PieceColor;
  playStyle: EvilMittensPlayStyle;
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

  // Acımasız modda asla troll açılış yapma
  if (playStyle !== 'cat_and_mouse') {
    return { move: null, cheapTrickDetected };
  }

  // Çoban matı / erken vezir tuzağı algılandıysa troll açılışı hemen iptal et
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

  // Şah altındaysa troll açılış yapma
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
      ? EVIL_MITTENS_WHITE_TROLL_OPENINGS
      : EVIL_MITTENS_BLACK_TROLL_OPENINGS;

  // 2. hamlede (ply 3-4) yalnızca konum tamamen sakinse (rakip taş tehdidi/yakalama fırsatı yoksa) troll devam et
  if (nextPly >= 3) {
    const oppColor: PieceColor = botColor === 'w' ? 'b' : 'w';
    const hasCaptureAvailable = legalMoves.some((m) => Boolean(m.captured));
    if (hasCaptureAvailable) {
      return { move: null, cheapTrickDetected: false };
    }
    // Botun taşlarından biri saldırı altındaysa tam güç Stockfish'e devret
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
    // 2. hamlede %50 olasılıkla troll devam, %50 doğrudan Stockfish
    if (rng() >= 0.5) {
      return { move: null, cheapTrickDetected: false };
    }
  }

  const candidates: MoveAttempt[] = [];
  for (const uci of pool) {
    const attempt = legalByUci.get(uci);
    if (!attempt) continue;
    // Aday oynandığında botun o karesi rakip tarafından hemen yenebiliyorsa ele
    try {
      const sim = new Chess(fen);
      sim.move(attempt);
      const oppColor: PieceColor = botColor === 'w' ? 'b' : 'w';
      if (sim.isAttacked(attempt.to, oppColor) && !sim.isAttacked(attempt.to, botColor)) {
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

/**
 * Faz 2 — Süresiz ve süreli oyunlar için optimal Stockfish arama kısıtını planlar.
 */
export function planEvilMittensSearchSpec(params: {
  clocks: { w: number; b: number } | null;
  incrementMs: number;
  botColor: PieceColor;
  playStyle: EvilMittensPlayStyle;
  pieceCount: number;
}): SearchSpec {
  const { clocks, incrementMs, botColor, playStyle, pieceCount } = params;

  if (clocks) {
    const botTimeMs = Math.max(50, Math.round(clocks[botColor]));
    const maxMovetimeMs =
      botTimeMs < 20_000
        ? Math.max(150, Math.min(900, Math.round(botTimeMs * 0.08 + incrementMs * 0.5)))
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

  // Süresiz mod: sadeleşen oyun sonlarında 1800ms zaten 24-35+ derinliğe ulaşır; karmaşık orta oyunda 2500-2800ms
  const baseMs =
    pieceCount <= 12
      ? 1850
      : pieceCount <= 22
        ? 2300
        : 2650;
  const movetimeMs =
    playStyle === 'ruthless' ? Math.min(2800, baseMs + 150) : baseMs;

  return {
    mode: 'movetime',
    movetimeMs,
  };
}

export interface CatAndMouseGateParams {
  playStyle: EvilMittensPlayStyle;
  botEvalCp: number;
  halfmoveClock: number;
  remainingBotTimeMs: number | null;
  catAndMouseStreak: number;
}

/**
 * Kedi-Fare fazının aktive olup olamayacağını tüm yenilmezlik kilitleriyle denetler.
 */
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

/**
 * Mevcut konumda at veya fil terfisiyle 1 hamlede mat varsa döndürür (Final Şov).
 */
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
  eventTag: EvilMittensEvent | null;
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

/**
 * Faz 3 — Kedi-Fare / İşkence Seçici.
 * Sert yenilmezlik kilitleri (0 pat, 0 tekrar, 0 yetersiz materyal, >= +450cp) altındaki
 * güvenli adaylar arasından en zorbalayan hamleyi seçer; güvenli aday yoksa #1 Stockfish hamlesine döner.
 */
export function selectCatAndMouseMove(params: {
  fen: string;
  historyFens: readonly string[];
  lines: readonly PvLine[];
  bestMoveUci: string;
  botColor: PieceColor;
  playStyle: EvilMittensPlayStyle;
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

  // Acımasız modda Kedi-Fare veya şov hamlesi asla devreye girmez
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

  // Final Şov kontrolü: Tur limiti dolduğunda veya zaten 1 hamlede mat oynanacaksa at/fil terfisiyle mat varsa seç!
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

  // Kedi-Fare kapısı kapalıysa anında #1 en iyi Stockfish hamlesi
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
  const hasQuickMateAvailable =
    primaryMateIn !== null && primaryMateIn <= 2;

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

    // KİLİT 3: Aday değerlendirmesi bot lehine >= +450 cp olmalı (ve rakibe mat vermemeli)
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

    // KİLİT 1: Pat, beraberlik veya yetersiz materyal KESİNLİKLE elenir
    if (
      !isCheckmate &&
      (sim.isStalemate() || sim.isDraw() || sim.isInsufficientMaterial())
    ) {
      continue;
    }

    // KİLİT 2: Aday sonrası normalize pozisyon anahtarı geçmişte >= 1 kez görüldüyse elenir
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
      // +35: Rakibin kalan taşlarından birini süpürmek (çıplak şaha indirme)
      if (executed.captured) {
        tauntScore += 35;
        if (executed.captured !== 'p') {
          tauntScore += 4;
        }
      }

      // +30: Ekstra vezir terfisi veya 7. yataya geçen terfi adayı piyon
      if (isQueenPromo || isSeventhRankPawnPush) {
        tauntScore += 30;
        if (isExtraQueen) {
          tauntScore += 5;
        }
      }

      // +25: Rakibin yasal hamle sayısını 1-4 arasına sıkıştıran boğucu hamle (pat olmadan)
      if (!isCheckmate && oppLegalCount >= 1 && oppLegalCount <= 4) {
        tauntScore += 25;
      }

      // +20: Mate in 1-2 yerine hâlâ ezici kazanç (+900cp veya Mate in 4+) ile oyunu kontrollü uzatmak
      const prolongsSafely =
        !isCheckmate &&
        (candMateIn === null ? candBotCp >= 900 : candMateIn >= 4);
      if (
        prolongsSafely &&
        (hasQuickMateAvailable || oppPiecesBefore > 0 || isQueenPromo || isSeventhRankPawnPush)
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

  // Güvenli aday kalmadıysa anında #1 en iyi Stockfish hamlesine düş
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

  // En yüksek zorbalama puanlı güvenli adayı seç; eşitlikte daha yüksek bot eval'i ve daha iyi MultiPV
  safeCandidates.sort((a, b) => {
    if (b.tauntScore !== a.tauntScore) return b.tauntScore - a.tauntScore;
    if (b.candBotCp !== a.candBotCp) return b.candBotCp - a.candBotCp;
    return a.line.multipv - b.line.multipv;
  });

  const chosen = safeCandidates[0];
  const eventTag: EvilMittensEvent = chosen.isUnderpromoMate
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

/**
 * Faz 4 — Psikolojik Tempo Planlayıcı.
 * - Kalan süre < 30 sn ise yapay gecikme = 0 ms
 * - Oyuncu blunder yaptıysa 120–260 ms anlık ceza
 * - Kolay/tek yasal hamlede ara sıra (%25) 1100–1900 ms sahte tereddüt (cat_and_mouse)
 * - Normal pozisyonlarda minimum 350 ms doğal taban
 */
export function computePsychologicalDelayMs(params: {
  remainingBotTimeMs: number | null;
  playerBlundered: boolean;
  legalMoveCount: number;
  playStyle: EvilMittensPlayStyle;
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

  // Süreli maçta kalan süre < 30 saniye iken sıfır yapay gecikme
  if (remainingBotTimeMs !== null && remainingBotTimeMs < 30_000) {
    return 0;
  }

  let targetTotalMs = 350;

  if (playerBlundered) {
    // Anlık blunder cezası: 120–260 ms
    targetTotalMs = 120 + Math.floor(rng() * 141);
  } else if (
    playStyle === 'cat_and_mouse' &&
    legalMoveCount <= 2 &&
    rng() < 0.25
  ) {
    // Sahte tereddüt: 1100–1900 ms
    targetTotalMs = 1100 + Math.floor(rng() * 801);
  }

  return Math.max(0, targetTotalMs - Math.max(0, elapsedMs));
}
