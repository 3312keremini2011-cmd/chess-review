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
 * Koçun anlık yüz ifadesini ve görsel tepkisini belirleyen ruh hali.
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
 * Konuşma balonunda sesli olarak oynatılacak özel video klipleri.
 */
export type CoachVideoClip = 'rook-sacrifice' | 'brilliant-edit' | null;

export interface CoachVideoAsset {
  src: string;
  poster: string;
  badgeText: string;
  title: string;
  width: number;
  height: number;
}

export const COACH_VIDEO_ASSETS: Record<
  Exclude<CoachVideoClip, null>,
  CoachVideoAsset
> = {
  'rook-sacrifice': {
    src: '/media/the-rook-edit.mp4',
    poster: '/media/the-rook-edit-poster.jpg',
    badgeText: 'THE ROOOOK!!',
    title: 'Kale Fedası — The Rook Edit',
    width: 720,
    height: 720,
  },
  'brilliant-edit': {
    src: '/media/gotham-chess-edit.mp4',
    poster: '/media/gotham-chess-edit-poster.jpg',
    badgeText: 'PARLAK HAMLE!!',
    title: 'Parlak Hamle — GothamChess Edit',
    width: 960,
    height: 720,
  },
};

export interface CoachFeedback {
  headline: string;
  comment: string;
  tip?: string;
  mood: CoachMood;
  videoClip: CoachVideoClip;
  isRookSacrifice: boolean;
}

/**
 * Türkçe satranç koçu yorum motoru (kural tabanlı veya LLM)
 * için standart bağlam ve sağlayıcı arayüzü.
 */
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

/** İlk prototipte metin yorumu üretmeyen boş adaptör */
export const nullCoachProvider: CoachCommentaryProvider = {
  id: 'none',
  getComment: () => null,
  getFeedback: () => null,
};

const PIECE_NAME_TR: Record<PieceType, string> = {
  p: 'piyon',
  n: 'at',
  b: 'fil',
  r: 'kale',
  q: 'vezir',
  k: 'şah',
};

const PIECE_ACCUSATIVE_TR: Record<PieceType, string> = {
  p: 'piyonu',
  n: 'atı',
  b: 'fili',
  r: 'kaleyi',
  q: 'veziri',
  k: 'şahı',
};

const PIECE_GENITIVE_TR: Record<PieceType, string> = {
  p: 'piyonun',
  n: 'atın',
  b: 'filin',
  r: 'kalenin',
  q: 'vezirin',
  k: 'şahın',
};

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
  if (score.type !== 'mate' || !Number.isFinite(score.value) || score.value === 0) {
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
    (ctx.uci && ctx.uci.length >= 4 ? (ctx.uci.slice(2, 4) as Square) : undefined);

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
      isDoubleCheck = chessAfter.attackers(oppKingSquare, moverColor).length >= 2;
    }

    // Çatal tespiti: oynanan taş rakibin en az iki değerli taşını/şahını tehdit ediyor mu?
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

    // Hata / Büyük Hata durumunda boşta kalan en değerli dost taşı bul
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
    // Sentetik/test FEN'lerde sessizce devam et
  }

  // Gerçek Kale Fedası tespiti:
  // 1) Parlak (!!) hamlede feda edilen taşlardan biri kale ise veya kale ile parlak hamle yapıldıysa
  // 2) Harika (!) / En İyi (★) sınıflandırmasında geçerli/sağlam bir kale fedası yapıldıysa (örn. mat veya kazanan atak)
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
  prefix = 'Daha güçlü devam yolu'
): string | undefined {
  if (!best || best === san) return undefined;
  return `${prefix}: ${best}`;
}

/**
 * Bir ReviewedMove nesnesinden doğrudan zengin Koç bağlamı oluşturur.
 */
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
 * Game Review başlangıç ekranı (ply === 0) için kişiselleştirilmiş Koç Levy özeti.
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
    const fb = evaluateTurkishCoachFeedback(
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
      headline: 'Bu Maçta KALE FEDASI Var!',
      comment: `Hazır ol! ${moveLabel} hamlesinde efsane bir kale fedası yakaladım. Hamleleri adım adım gez ve o ana mutlaka bak.`,
      tip: openingName
        ? `Açılış: ${openingName}`
        : 'İleri oku veya hamle listesiyle kritik anlara geç.',
      mood: 'welcome',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  if (totalBrilliants > 0) {
    return {
      headline: `${totalBrilliants} Parlak Hamle Yakalandı!`,
      comment: `Şapka çıkarıyorum! Bu maçta ${totalBrilliants} adet Parlak (!!) hamle var. Ortalama doğruluk %${avgAcc.toFixed(1)} — haydi hamle hamle inceleyelim.`,
      tip: openingName
        ? `Açılış: ${openingName}`
        : 'Parlak hamleyi görmek için listeden seç veya sağ oka bas.',
      mood: 'welcome',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  if (avgAcc >= 86) {
    return {
      headline: 'Büyükusta Seviyesinde Maç!',
      comment: `Beyaz %${review.white.accuracy.toFixed(1)}, Siyah %${review.black.accuracy.toFixed(1)} doğrulukla çok temiz bir mücadele çıkarmış. Kritik kırılma anlarına yakından bakalım.`,
      tip:
        totalGreats > 0
          ? `Maçta ${totalGreats} Harika (!) hamle bulunuyor.`
          : openingName
            ? `Açılış: ${openingName}`
            : 'Hamleleri incelemek için ileri okunu kullan.',
      mood: 'welcome',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  if (totalBlunders >= 4) {
    return {
      headline: 'Tam Bir Aksiyon Maçı!',
      comment: `Tahtada tam ${totalBlunders} büyük hata ve bolca heyecan vardı! İbrenin nereden nereye döndüğünü tek tek görelim.`,
      tip: openingName
        ? `Açılış: ${openingName}`
        : 'Avantaj grafiğine tıklayarak kırılma anlarına zıplayabilirsin.',
      mood: 'welcome',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  return {
    headline: 'Koç Levy Analize Hazır!',
    comment: `Maç taraması tamamlandı (Beyaz %${review.white.accuracy.toFixed(1)} · Siyah %${review.black.accuracy.toFixed(1)}). Her hamlenin arkasındaki fikri görmek için ileri okuna bas.`,
    tip: openingName
      ? `Açılış: ${openingName}`
      : 'Klavyeden sağ/sol ok tuşlarıyla hızla gezebilirsin.',
    mood: 'welcome',
    videoClip: null,
    isRookSacrifice: false,
  };
}

/**
 * Zengin, GothamChess tarzı kural tabanlı Türkçe Koç geri bildirim üreticisi.
 */
export function evaluateTurkishCoachFeedback(
  ctx: MoveAnalysisContext
): CoachFeedback {
  const s = analyzeTacticalSignals(ctx);
  const best = ctx.bestMoveSan ?? ctx.bestMoveUci;
  const seed = `${ctx.ply}:${ctx.uci}:${ctx.classification}`;
  const pieceAcc = PIECE_ACCUSATIVE_TR[s.movedPiece];

  // 0. ŞAH MAT (#) — en kesin ve dramatik bitiriş
  if (s.isCheckmate) {
    const headline = s.isRookSacrifice
      ? 'KALE İLE ŞAH MAT!!'
      : 'Şah Mat — Oyun Bitti!';
    const comment = pickVariant(
      [
        `${ctx.san} ile nokta koyuldu! Rakip şahın kaçacak tek bir karesi bile kalmadı — tertemiz bir bitiriş.`,
        `Bitti! ${ctx.san} tahtadaki son sözü söylüyor. Savunmanın tüm kapıları kapandı ve şah mat geldi.`,
        `Harika bir final! ${ctx.san} ile mat ağı kusursuzca kapandı.`,
      ],
      seed
    );
    return {
      headline,
      comment,
      mood: 'checkmate',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  // 1. ÖZEL DURUM: KALE FEDASI ("THE ROOOOK!!")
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
          `VE KALE GİDİYOR!! ${ctx.san} ile kaleyi tahtaya fırlatıp ${s.mateAfter} hamlede zorunlu mat ağı kuruyorsun! Bundan iyisi yok!`,
          `KALEYİ FEDA ETTİ!! ${ctx.san} rakip savunmayı yerle bir ediyor — artık ${s.mateAfter} hamlede kaçınılmaz mat var!`,
        ],
        seed
      );
    } else if (isExchangeSac) {
      comment = pickVariant(
        [
          `KALİTE FEDASI! ${ctx.san} ile kaleyi verip rakibin kilit ${PIECE_ACCUSATIVE_TR[s.capturedPiece!]} yok ediyorsun! Uzun vadeli pozisyonel ve taktik yıkım!`,
          `VE KALEYİ VERİYOR!! ${ctx.san} klasik bir kalite fedası — materyal geride görünse de tahtanın tüm kontrolü artık sende!`,
        ],
        seed
      );
    } else if (!isDirectRookMove) {
      comment = pickVariant(
        [
          `İNANILMAZ KARŞI-KALE FEDASI!! ${ctx.san} oynayıp kaleyi bile bile masaya bırakıyorsun! Rakip kaleyi alırsa hücum durdurulamaz!`,
          `KALEYİ BIRAKTI!! ${ctx.san} ile kaleni umursamadan saldırıya geçiyorsun — tam bir GothamChess anı!`,
        ],
        seed
      );
    } else {
      comment = pickVariant(
        [
          `VE KALEYİ FEDA EDİYOR!! ${ctx.san} hamlesiyle kaleyi rakibin kucağına bırakıp savunmayı paramparça ediyorsun!`,
          `THE ROOOOK!! ${ctx.san} korkusuz bir kale fedası! Rakip bu kaleyi alsa da almasa da başı büyük dertte!`,
          `KALE FEDASI!! ${ctx.san} hamlesi tam bir sanat eseri — materyali değil şahı hedef alan gerçek bir taktik darbe!`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['VE KALE FEDASI!!', 'KALEYİ FEDA ETTİ!!', 'THE ROOOOK!!'],
        seed
      ),
      comment,
      tip:
        ctx.classification === 'brilliant'
          ? 'Parlak Kale Fedası (!!) — Konuşma balonundaki özel editi izle!'
          : 'Taktik Kale Fedası — Rakibin savunmasını parçalayan kilit hamle!',
      mood: 'brilliant_rook',
      videoClip: 'rook-sacrifice',
      isRookSacrifice: true,
    };
  }

  // 2. KALE FEDASI DIŞI PARLAK HAMLE (BRILLIANT !!)
  if (ctx.classification === 'brilliant') {
    const primarySac = s.sacrificedPieces[0] ?? s.movedPiece;
    const sacName = PIECE_NAME_TR[primarySac];
    const sacAcc = PIECE_ACCUSATIVE_TR[primarySac];

    let comment: string;
    if (primarySac === 'q') {
      comment = pickVariant(
        [
          `VEZİR FEDASI MI?! ${ctx.san} ile en güçlü taşını feda edip rakibi tamamen çaresiz bırakıyorsun! Büyükusta dokunuşu!`,
          `İNANILMAZ! ${ctx.san} veziri tahtanın ortasına bırakıyor — bu cesaret ve hesap gücü alkışı hak ediyor!`,
        ],
        seed
      );
    } else if (s.mateAfter !== null && s.mateAfter > 0) {
      comment = pickVariant(
        [
          `ŞAHANE FEDA! ${ctx.san} ile ${sacAcc} feda edip ${s.mateAfter} hamlede zorunlu mat yolunu açtın!`,
          `Parlak hesap! ${ctx.san} hamlesindeki ${sacName} fedası rakibe nefes aldırmadan ${s.mateAfter} hamlede mata gidiyor!`,
        ],
        seed
      );
    } else if (s.isCheck) {
      comment = pickVariant(
        [
          `PARLAK ŞAH FEDASI! ${ctx.san} tempo ile ${sacAcc} feda edip rakip şahı savunmasız yakalıyor!`,
          `Muazzam taktik! ${ctx.san} şah çekerek ${sacAcc} feda ediyor ve oyunun tüm gidişatını lehine çeviriyor!`,
        ],
        seed
      );
    } else {
      comment = pickVariant(
        [
          `PARLAK HAMLE!! ${ctx.san} ile ${sacAcc} feda edip rakibin savunmasını temelinden sarsıyorsun — bunu görmek ustalık ister!`,
          `Bunu nasıl gördün?! ${ctx.san} soğukkanlı bir ${sacName} fedasıyla tahtada belirleyici taktik üstünlük kuruyor!`,
          `Mükemmel feda! ${ctx.san} materyali bir kenara bırakıp doğrudan kazanan pozisyonu zorluyor!`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['PARLAK HAMLE!!', 'İNANILMAZ FEDA!!', 'BÜYÜKUSTA DOKUNUŞU!!'],
        seed
      ),
      comment,
      tip: 'Parlak Hamle (!!) — Motorun birinci tercihi olan gerçek taktik feda.',
      mood: 'brilliant',
      videoClip: 'brilliant-edit',
      isRookSacrifice: false,
    };
  }

  // 3. AÇILIŞ TEORİSİ (BOOK)
  if (ctx.classification === 'book') {
    const openingSuffix = ctx.openingName
      ? ` (${ctx.openingName})`
      : '';

    let comment: string;
    if (s.isCastleKingside) {
      comment = `Kısa rok (${ctx.san}) teorinin altın kuralı: şahı güvenliğe alıp kaleyi merkeze bağladın${openingSuffix}.`;
    } else if (s.isCastleQueenside) {
      comment = `Uzun rok (${ctx.san}) ile keskin bir oyun planı! Şahı korurken kaleyi doğrudan açık/yarı-açık hatta hazırladın${openingSuffix}.`;
    } else if (s.isCapture) {
      comment = `${ctx.san} bilinen teorik değişimlerden biri${openingSuffix}. Merkezdeki gerilimi kurallara uygun şekilde çözüyorsun.`;
    } else if (s.isCenterMove && s.movedPiece === 'p') {
      comment = pickVariant(
        [
          `${ctx.san} ile merkeze güçlü bir bayrak dikiyorsun${openingSuffix}. Klasik ve sağlam açılış teorisi.`,
          `Temel prensip: merkez kontrolü! ${ctx.san} taşların önünü açan teorik bir başlangıç hamlesi${openingSuffix}.`,
        ],
        seed
      );
    } else {
      comment = pickVariant(
        [
          `${ctx.san} standart açılış teorisine tam uyumlu, sağlam bir gelişim hamlesi${openingSuffix}.`,
          `Kitap gibi oynuyorsun! ${ctx.san} taşlarını uyumlu biçimde geliştirip konumunu sağlamlaştırıyor${openingSuffix}.`,
          `Teorik devam yolu: ${ctx.san}. Açılış hazırlığın yerinde görünüyor${openingSuffix}.`,
        ],
        seed
      );
    }

    return {
      headline: 'Açılış Teorisi',
      comment,
      tip: ctx.openingName ? `Açılış: ${ctx.openingName}` : undefined,
      mood: 'book',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  // 4. HARİKA HAMLE (GREAT !)
  if (ctx.classification === 'great') {
    let comment: string;
    if (s.mateAfter !== null && s.mateAfter > 0) {
      comment = `Keskin göz! ${ctx.san} bu konumdaki tek zorunlu mat yolunu buldu — ${s.mateAfter} hamlede mat geliyor!`;
    } else if (s.isFork) {
      comment = `Harika bir çatal! ${ctx.san} tek hamlede birden fazla kritik hedefe saldırarak oyunu koparan tek hamleyi yakaladı!`;
    } else if (s.isDoubleCheck) {
      comment = `Çifte şah (${ctx.san})! Rakip şahı kıpırdamaya mecbur bırakan tek kazanan taktik vuruş!`;
    } else if (s.winBefore < 55 && s.winAfter >= 48) {
      comment = pickVariant(
        [
          `İşte soğukkanlı savunma! ${ctx.san} bu tehlikeli konumda oyunu ayakta tutan tek kurtarıcı hamleydi.`,
          `Harika buldun! Her diğer hamle başını derde sokarken ${ctx.san} dengeyi tek başına kurtarıyor.`,
        ],
        seed
      );
    } else if (s.isCapture) {
      comment = `Tam isabet! ${ctx.san} rakibin planını bozan ve üstünlüğü ele geçiren tek doğru alış hamlesiydi.`;
    } else {
      comment = pickVariant(
        [
          `Harika hamle! ${ctx.san} bu karmaşık pozisyonda açık ara öne çıkan tek kritik tercihti.`,
          `Sadece tek bir iyi hamle vardı ve sen onu buldun! ${ctx.san} konumu tamamen kontrol altına alıyor.`,
          `Keskin hesap! ${ctx.san} rakibin tüm karşı şanslarını kesen tek güçlü devam yoluydu.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['Harika Hamle!', 'Tek Doğru Yol!', 'Keskin Buluş!'],
        seed
      ),
      comment,
      tip: 'Alternatif hamleler belirgin avantaj kaybettiriyordu.',
      mood: 'great',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  // 5. EN İYİ HAMLE (BEST ★)
  if (ctx.classification === 'best') {
    let comment: string;
    if (s.mateAfter !== null && s.mateAfter > 0) {
      comment = `Acımasız hassasiyet! ${ctx.san} rakibi ${s.mateAfter} hamlede zorunlu mata doğru kilitliyor.`;
    } else if (s.isPromotion) {
      const promoText =
        s.promotionPiece && s.promotionPiece !== 'q'
          ? `${PIECE_NAME_TR[s.promotionPiece]} terfisi`
          : 'vezir terfisi';
      comment = `${ctx.san} ile ${promoText}! Piyonun yolculuğu en güçlü şekilde tamamlandı — motorun bir numaralı tercihi.`;
    } else if (s.isEnPassant) {
      comment = `Geçerken alma (${ctx.san})! Çoğu oyuncunun gözden kaçırdığı bu kural burada konumun en iyi hamlesiydi.`;
    } else if (s.isCastleKingside || s.isCastleQueenside) {
      comment = `${ctx.san} ile şahı güvenliğe alıp kaleyi oyuna bağlamak tam zamanında atılmış en iyi adımdı.`;
    } else if (s.isDoubleCheck) {
      comment = `${ctx.san} ile çifte şah! Rakip taş kapatamaz, yalnızca şahını kaçmak zorunda — en güçlü hamle.`;
    } else if (s.isFork) {
      comment = `Güzel taktik! ${ctx.san} birden fazla hedefi aynı anda baskı altına alarak motorun birinci tercihini oynadı.`;
    } else if (s.isCapture && s.isCheck) {
      comment = `${ctx.san} hem materyal topluyor hem de şah temposuyla inisiyatifi elinde tutuyor — en iyi seçim.`;
    } else if (s.isEndgame) {
      comment = pickVariant(
        [
          `Oyunsonu tekniği budur! ${ctx.san} taşların azaldığı bu aşamada en hassas hamleydi.`,
          `${ctx.san} oyunsonunda her temponun kıymetli olduğu bu konumda tam isabet oldu.`,
        ],
        seed
      );
    } else if (s.isCapture) {
      comment = pickVariant(
        [
          `${ctx.san} tahtadaki gerilimi en kârlı şekilde çözen motorun birinci tercihiydi.`,
          `Doğru zamanlama! ${ctx.san} ile bu alış konumu senin lehine çeviriyor.`,
        ],
        seed
      );
    } else if (s.isCheck) {
      comment = `${ctx.san} tempo ile şah çekip rakibin koordinasyonunu bozan en etkili hamleydi.`;
    } else {
      comment = pickVariant(
        [
          `${ctx.san} bu pozisyondaki en güçlü devam yoluydu — Stockfish bile aynısını seçiyor!`,
          `Kusursuz tercih! ${ctx.san} ${pieceGenitiveOrLabel(s.movedPiece)} etkinliğini en üst düzeye çıkarıyor.`,
          `Tam nokta atışı! ${ctx.san} hem sağlam hem de rakibe en fazla baskıyı kuran en iyi hamle.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['En İyi Hamle', 'Motorun Tercihi', 'Tam İsabet'],
        seed
      ),
      comment,
      mood: 'best',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  // 6. İYİ HAMLE (GOOD)
  if (ctx.classification === 'good') {
    let comment: string;
    if (s.isCastleKingside || s.isCastleQueenside) {
      comment = `${ctx.san} ile şah güvenliğini sağlamak gayet mantıklı ve sağlam bir hamle.`;
    } else if (s.isEndgame) {
      comment = `${ctx.san} oyunsonunda konumu koruyan güvenilir bir hamle.${best && best !== ctx.san ? ` ${best} biraz daha keskin olabilirdi.` : ''}`;
    } else if (s.isCapture) {
      comment = `${ctx.san} dengeli ve makul bir taş değişimi.${best && best !== ctx.san ? ` Alternatif olarak ${best} biraz daha fazla baskı kurabilirdi.` : ''}`;
    } else {
      comment = pickVariant(
        [
          `Sağlam bir devam hamlesi. ${best && best !== ctx.san ? `${best} bir tık daha keskin olsa da konumun hâlâ güçlü.` : 'Planın tutarlı ilerliyor.'}`,
          `${ctx.san} makul ve güvenli bir seçim — büyük bir risk almadan pozisyonunu koruyorsun.`,
          `Fena değil! ${ctx.san} taşların uyumunu bozmadan oyunu sürdürüyor.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(['İyi Hamle', 'Sağlam Seçim', 'Dengeli Devam'], seed),
      comment,
      tip: formatBestTip(ctx.san, best, 'Biraz daha keskin'),
      mood: 'good',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  // 7. KÜÇÜK HATA (INACCURACY ?!)
  if (ctx.classification === 'inaccuracy') {
    let comment: string;
    if (s.mateBefore !== null && s.mateBefore > 0 && s.mateAfter !== null && s.mateAfter > s.mateBefore - 1) {
      comment = `${ctx.san} kazanmaya devam etse de matı biraz geciktirdi. ${best && best !== ctx.san ? `${best} işi daha çabuk bitiriyordu.` : ''}`;
    } else if (s.isOpeningPhase) {
      comment = pickVariant(
        [
          `Açılışta küçük bir tempo kaybı. ${ctx.san} biraz pasif kaldı; ${best && best !== ctx.san ? `${best} taşlarını daha aktif oyuna sokardı.` : 'merkez ve gelişime odaklanmak daha iyiydi.'}`,
          `${ctx.san} hafif bir eşitsizlik doğurdu. Açılışta ${best && best !== ctx.san ? `${best} ile inisiyatifi elinde tutabilirdin.` : 'daha enerjik bir gelişim fırsatı vardı.'}`,
        ],
        seed
      );
    } else if (s.isEndgame) {
      comment = `Oyunsonunda ufak bir hassasiyet kaybı. ${ctx.san} rakibe nefes alma şansı verdi; ${best && best !== ctx.san ? `${best} daha net bir plan sunuyordu.` : 'daha aktif bir kare seçilebilirdi.'}`;
    } else {
      comment = pickVariant(
        [
          `Hmm, ${ctx.san} biraz yumuşak kaldı ve rakibe rahatlama fırsatı tanıdı. ${best && best !== ctx.san ? `${best} çok daha baskılı bir konum verirdi.` : ''}`,
          `Küçük bir sapma! ${ctx.san} avantajın bir kısmını eritti.${best && best !== ctx.san ? ` Bunun yerine ${best} daha aktif ve netti.` : ''}`,
          `Burada biraz daha keskin olabilirdin. ${ctx.san} sonrası rakip oyuna ortak olma şansı buluyor.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['Küçük Hata', 'Hafif Sapma', 'Daha İyisi Vardı'],
        seed
      ),
      comment,
      tip: formatBestTip(ctx.san, best, 'Önerilen hamle'),
      mood: 'inaccuracy',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  // 7.5 YIKICI FELAKET / ÖFKE KONTROLÜ (1-3 hamlede matı bozma, pat, mata yürüme, ağır çöküş)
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
      rageHeadline = 'KAZANILMIŞ MAÇTA PAT MI?!';
      rageComment = `İNANAMIYORUM!! ${ctx.san} ile rakip şahı kilitleyip galibiyeti çöpe attın — PAT!${best && best !== ctx.san ? ` ${best} işi tertemiz bitiriyordu!` : ''}`;
    } else if (rageReason === 'ruined_mate') {
      rageHeadline = 'ZORUNLU MATI BOZDUN!!';
      rageComment = `GÖZLERİME İNANAMIYORUM!! Tahtada ${s.mateBefore ?? '1-3'} hamlede zorunlu mat varken ${ctx.san} ile matı tamamen mahvettin!${best && best !== ctx.san ? ` ${best} oyunu anında bitiriyordu!` : ''}`;
    } else if (rageReason === 'allowed_mate') {
      const mateIn = s.mateAfter ? Math.abs(s.mateAfter) : 1;
      rageHeadline =
        mateIn === 1 ? 'TEK HAMLEDE MATA YÜRÜDÜN!!' : `${mateIn} HAMLEDE MAT VERDİN!!`;
      rageComment = `NE YAPTIN?! ${ctx.san} doğrudan rakibin ${mateIn} hamlede zorunlu matına kapıyı açtı!${best && best !== ctx.san ? ` ${best} seni hayatta tutuyordu!` : ''}`;
    } else {
      rageHeadline = 'AKIL ALMAZ BLUNDER!!';
      rageComment = `YOK ARTIK!! Kazanılmış konumda ${ctx.san} ile kendini tam bir felaketin içine attın!${best && best !== ctx.san ? ` ${best} ile rahatça kazanıyordun!` : ''}`;
    }

    return {
      headline: rageHeadline,
      comment: rageComment,
      tip: formatBestTip(ctx.san, best, 'Oynaman gereken'),
      mood: 'rage_lightning',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  // 8. HATA (MISTAKE ?)
  if (ctx.classification === 'mistake') {
    let comment: string;
    if (s.mateBefore !== null && s.mateBefore > 0 && s.mateAfter === null) {
      comment = `Ah, zorunlu mat kaçtı! Bu konumda mat yolu vardı ancak ${ctx.san} rakibe savunma nefesi verdi.${best && best !== ctx.san ? ` ${best} doğrudan mata gidiyordu.` : ''}`;
    } else if (s.mateAfter !== null && s.mateAfter < 0) {
      comment = `Dikkat! ${ctx.san} şahının savunmasını tehlikeli biçimde zayıflattı ve rakibe zorunlu mat ağı doğdu.`;
    } else if (s.hungPiece) {
      comment = `Eyvah! ${ctx.san} sonrasında ${PIECE_NAME_TR[s.hungPiece]} taktik hedef haline geldi ve rakip buradan belirgin üstünlük kazanabiliyor.`;
    } else if (s.winBefore >= 68 && s.winAfter <= 52) {
      comment = `Önemli bir kırılma anı! Güzel avantajın vardı ama ${ctx.san} bu üstünlüğün büyük kısmını geri verdi.`;
    } else {
      comment = pickVariant(
        [
          `Kritik bir hata! ${ctx.san} rakibe güçlü bir karşı oyun şansı verdi ve pozisyon belirgin biçimde zayıfladı.`,
          `Burada durup bir kez daha bakmalıydın: ${ctx.san} konumu gereksiz yere zorlaştırıyor.${best && best !== ctx.san ? ` ${best} çok daha sağlamdı.` : ''}`,
          `${ctx.san} oyunun dengesini aleyhine çevirdi — rakibin şimdi net bir taktik veya pozisyonel hedefi var.`,
        ],
        seed
      );
    }

    return {
      headline: pickVariant(
        ['Kritik Hata!', 'Avantaj Kaybı', 'Dikkat!'],
        seed
      ),
      comment,
      tip: formatBestTip(ctx.san, best, 'Savunmayı / üstünlüğü koruyan hamle'),
      mood: 'mistake',
      videoClip: null,
      isRookSacrifice: false,
    };
  }

  // 9. BÜYÜK HATA (BLUNDER ??)
  let blunderComment: string;
  let blunderHeadline: string;

  if (s.mateAfter !== null && s.mateAfter < 0) {
    const mateIn = Math.abs(s.mateAfter);
    blunderHeadline = mateIn === 1 ? 'Tek Hamlede Mat Verdin!' : 'Zorunlu Mata Yürüdün!';
    blunderComment = pickVariant(
      [
        `OLAMAZ!! ${ctx.san} doğrudan rakibin ${mateIn} hamlede matına izin veriyor! Şah güvenliğini kontrol etmeden hamle yaptın.`,
        `Dur bir saniye! ${ctx.san} sonrası tahtada ${mateIn} hamlede kaçınılmaz mat var. ${best && best !== ctx.san ? `${best} ile oyunda kalabilirdin!` : ''}`,
      ],
      seed
    );
  } else if (s.mateBefore !== null && s.mateBefore > 0 && s.mateAfter === null) {
    blunderHeadline = 'Zorunlu Mat Fırsatı Kaçtı!';
    blunderComment = `İnanamıyorum! Tahtada ${s.mateBefore} hamlede zorunlu mat varken ${ctx.san} rakibi ipten aldı!${best && best !== ctx.san ? ` ${best} oyunu anında bitiriyordu.` : ''}`;
  } else if (s.hungPiece === 'q') {
    blunderHeadline = 'Vezir Boşta Kaldı!!';
    blunderComment = `EYVAH!! ${ctx.san} hamlesiyle vezirini bedavaya bırakıyorsun! Hamle yapmadan önce "rakibim neyi alabilir?" sorusunu mutlaka sor.`;
  } else if (s.hungPiece === 'r') {
    blunderHeadline = 'Kale Boşta Kaldı!';
    blunderComment = `Bu kale fedası değil, kale ikramı! ${ctx.san} kaleni korumasız bırakıyor — gerçek bir fedada arkasında mat veya taktik kazanç olmalı.`;
  } else if (s.hungPiece) {
    blunderHeadline = `${capitalizeTr(PIECE_NAME_TR[s.hungPiece])} Boşta Kaldı!`;
    blunderComment = `Ah be! ${ctx.san} sonrası ${PIECE_ACCUSATIVE_TR[s.hungPiece]} savunmasız bıraktın ve rakip materyal öne geçiyor.${best && best !== ctx.san ? ` ${best} taşlarını güvende tutuyordu.` : ''}`;
  } else if (s.winBefore >= 75 && s.winAfter <= 45) {
    blunderHeadline = 'Kazanılmış Maç Elden Gitti!';
    blunderComment = `Kalbim sıkıştı! Neredeyse kazanılmış konumda ${ctx.san} ibreyi tamamen tersine çevirdi.${best && best !== ctx.san ? ` Sakin bir ${best} galibiyeti garantiliyordu.` : ''}`;
  } else {
    blunderHeadline = pickVariant(
      ['Büyük Hata!!', 'Eyvah, Blunder!', 'Bunu Geri Alabilsek...'],
      seed
    );
    blunderComment = pickVariant(
      [
        `Ayy, ${ctx.san} çok ağır bir kayıp! Rakibe belirleyici materyal veya taktik darbe fırsatı verdin.${best && best !== ctx.san ? ` ${best} hamlesi oyunu tutuyordu.` : ''}`,
        `Ne yaptın?! ${ctx.san} oyunun dengesini bir anda yerle bir etti — ${pieceAcc} oynarken rakibin karşı tehdidini gözden kaçırdın.`,
        `Büyük hata! ${ctx.san} rakibin işini çok kolaylaştırdı. ${best && best !== ctx.san ? `Bunun yerine ${best} çok daha dirençliydi.` : 'Rakip tehditleri kontrol etmek şart.'}`,
      ],
      seed
    );
  }

  return {
    headline: blunderHeadline,
    comment: blunderComment,
    tip: formatBestTip(ctx.san, best, 'Oynanması gereken'),
    mood: 'blunder',
    videoClip: null,
    isRookSacrifice: false,
  };
}

/**
 * Koç Levy'ye karşı canlı maç başlangıç karşılaması.
 */
export function getLiveCoachWelcomeFeedback(
  elo: number,
  playerColor: PieceColor
): CoachFeedback {
  const colorLabel = playerColor === 'w' ? 'Beyaz' : 'Siyah';
  return {
    headline: `Koç Levy (${elo} ELO) Hazır!`,
    comment: `Karşımda ${colorLabel} taşlarla oynuyorsun. Her hamleni anında değerlendirip rozetini vereceğim — ama sakın matı bozma ya da göz göre göre blunder yapma!`,
    tip: 'Hamlelerin tahtada ve listede anlık rozet alır.',
    mood: 'welcome',
    videoClip: null,
    isRookSacrifice: false,
  };
}

/**
 * Koç Levy'ye karşı oynarken tehlikeli bir taşa dokunulduğunda gösterilen anlık sarı yıldırım uyarısı.
 */
export function getRagePreviewFeedback(reason: RageTriggerReason): CoachFeedback {
  const headline =
    reason === 'ruined_mate'
      ? 'O TAŞA DOKUNMA!!'
      : reason === 'stalemate'
        ? 'SAKIN PAT YAPMA!!'
        : reason === 'allowed_mate'
          ? 'MATA GİDİYORSUN!!'
          : 'BUNU GERÇEKTEN OYNAYACAK MISIN?!';
  const comment =
    reason === 'ruined_mate'
      ? 'Tahtada zorunlu mat varken o taşı oynarsan her şeyi mahvedersin! Hemen bırak ve matı bul!'
      : reason === 'stalemate'
        ? 'Dur!! O hamle rakibi PAT yapıp kazanılmış oyunu hediye eder!'
        : reason === 'allowed_mate'
          ? 'Dikkat et! O taşı oynarsan şahını doğrudan matın önüne atıyorsun!'
          : 'Gözlerim yanıyor... O hamle devasa bir blunder! Bir kez daha düşün!';

  return {
    headline,
    comment,
    tip: 'Taşı bırakırsan sakinleşirim...',
    mood: 'rage_lightning',
    videoClip: null,
    isRookSacrifice: false,
  };
}

/**
 * Kırmızı lazerle taş yok edildikten sonra gösterilen Blunder Geri Alma sorusu.
 */
export function getLaserBlunderPromptFeedback(
  reason: RageTriggerReason,
  moveSan: string,
  laserFiring: boolean
): CoachFeedback {
  const reasonLine =
    reason === 'ruined_mate'
      ? `${moveSan} ile zorunlu matı tamamen bozdun!`
      : reason === 'stalemate'
        ? `${moveSan} ile kazanılmış maçta PAT yaptın!`
        : reason === 'allowed_mate'
          ? `${moveSan} ile rakibe zorunlu mat verdin!`
          : `${moveSan} affedilmez bir blunder oldu!`;

  return {
    headline: laserFiring ? 'TAŞ YOK EDİLİYOR!!' : 'BLUNDER YAPTIN!!',
    comment: laserFiring
      ? `${reasonLine} O taş tahtada kalmayı hak etmiyor!!`
      : `${reasonLine} Önceki hamlene dönmek ister misin?`,
    tip: laserFiring
      ? undefined
      : 'Hayır dersen 5 mat bulmacasıyla kendini kanıtlaman gerekecek...',
    mood: laserFiring ? 'rage_laser' : 'rage_lightning',
    videoClip: null,
    isRookSacrifice: false,
  };
}

export function getPostRollbackFeedback(fromPunishment = false): CoachFeedback {
  if (fromPunishment) {
    return {
      headline: '5/5 — Hayatta Kaldın!',
      comment:
        'Fena değil... Beş mat bulmacasını da geçtin. Blunder yapmadan önceki pozisyona geri döndün — bu sefer doğru hamleyi oyna!',
      tip: 'Sıra sende. Dikkatli ol!',
      mood: 'great',
      videoClip: null,
      isRookSacrifice: false,
    };
  }
  return {
    headline: 'Akıllıca Karar.',
    comment:
      'Önceki pozisyona geri döndük. Derin bir nefes al, şah güvenliğini ve mat yollarını kontrol edip tekrar dene.',
    tip: 'Doğru hamleyi bulabilirsin!',
    mood: 'good',
    videoClip: null,
    isRookSacrifice: false,
  };
}

function capitalizeTr(word: string): string {
  if (!word) return word;
  return word[0].toLocaleUpperCase('tr-TR') + word.slice(1);
}

function pieceGenitiveOrLabel(piece: PieceType): string {
  return PIECE_GENITIVE_TR[piece];
}

/**
 * Chess.com + GothamChess tarzı kural tabanlı Türkçe Satranç Koçu yorum motoru.
 * Tüm 8 sınıflandırma, kale fedası, mat tehditleri, alış/rok/terfi/çatal/boşta taş
 * örüntüleri ve en iyi hamle önerisini birleştirir.
 */
export const turkishCoachProvider: CoachCommentaryProvider = {
  id: 'tr-coach-v2-gotham',
  getFeedback(ctx: MoveAnalysisContext): CoachFeedback {
    return evaluateTurkishCoachFeedback(ctx);
  },
  getComment(ctx: MoveAnalysisContext): string {
    return evaluateTurkishCoachFeedback(ctx).comment;
  },
};
