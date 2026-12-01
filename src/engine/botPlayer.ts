import { Chess } from 'chess.js';
import type { MoveAttempt, PieceColor, PromotionPiece } from '../types/chess';
import type { PvLine } from '../types/review';
import { parseUci } from '../core/chessRules';
import { getBookMovesForFen } from './openingBook';
import { DEFAULT_MULTIPV, StockfishClient } from './stockfishClient';

export type BotElo = 100 | 400 | 800 | 1200 | 1600 | 2200;
export type BotSideChoice = 'w' | 'b' | 'random';

export const BOT_ELO_LEVELS: readonly BotElo[] = [
  100, 400, 800, 1200, 1600, 2200,
] as const;

export interface BotProfile {
  elo: BotElo;
  label: string;
  depthMin: number;
  depthMax: number;
  multipv: number;
  /** Açılış kitabının kullanılabileceği azami yarım-hamle (ply) sayısı */
  maxBookPly: number;
  /** Tamamen rastgele yasal hamle oynama olasılığı [0, 1] */
  randomMoveProbability: number;
  /** MultiPV aday hamleleri için olasılık ağırlıkları (1. adaydan başlayarak) */
  candidateWeights: readonly number[];
  /** Stockfish UCI_LimitStrength kullanılsın mı? */
  limitStrength: boolean;
  uciElo?: number;
}

export const BOT_PROFILES: Record<BotElo, BotProfile> = {
  100: {
    elo: 100,
    label: '100',
    depthMin: 2,
    depthMax: 2,
    multipv: 4,
    maxBookPly: 0,
    randomMoveProbability: 0.7,
    candidateWeights: [0.05, 0.15, 0.35, 0.45],
    limitStrength: false,
  },
  400: {
    elo: 400,
    label: '400',
    depthMin: 3,
    depthMax: 4,
    multipv: 4,
    maxBookPly: 0,
    randomMoveProbability: 0,
    candidateWeights: [0.15, 0.35, 0.3, 0.2],
    limitStrength: false,
  },
  800: {
    elo: 800,
    label: '800',
    depthMin: 5,
    depthMax: 5,
    multipv: 3,
    maxBookPly: 4, // İlk 1-2 tam hamle
    randomMoveProbability: 0,
    candidateWeights: [0.45, 0.35, 0.2],
    limitStrength: false,
  },
  1200: {
    elo: 1200,
    label: '1200',
    depthMin: 6,
    depthMax: 7,
    multipv: 2,
    maxBookPly: 8, // 4. hamleye kadar
    randomMoveProbability: 0,
    candidateWeights: [0.65, 0.35],
    limitStrength: false,
  },
  1600: {
    elo: 1600,
    label: '1600',
    depthMin: 10,
    depthMax: 10,
    multipv: 1,
    maxBookPly: 12, // 6. hamleye kadar
    randomMoveProbability: 0,
    candidateWeights: [1],
    limitStrength: true,
    uciElo: 1600,
  },
  2200: {
    elo: 2200,
    label: '2200',
    depthMin: 13,
    depthMax: 13,
    multipv: 1,
    maxBookPly: 16, // 8. hamleye kadar
    randomMoveProbability: 0,
    candidateWeights: [1],
    limitStrength: true,
    uciElo: 2200,
  },
};

export const BOT_MIN_DELAY_MS = 350;
export const BOT_MAX_DELAY_MS = 750;

export function resolveBotPlayerColor(
  choice: BotSideChoice,
  rng: () => number = Math.random
): PieceColor {
  if (choice === 'w' || choice === 'b') return choice;
  return rng() < 0.5 ? 'w' : 'b';
}

function getLegalMoveAttempts(fen: string): MoveAttempt[] {
  const chess = new Chess(fen);
  return chess.moves({ verbose: true }).map((m) => ({
    from: m.from,
    to: m.to,
    promotion: m.promotion as PromotionPiece | undefined,
  }));
}

function isLegalAttempt(
  legalMoves: MoveAttempt[],
  candidate: MoveAttempt
): boolean {
  return legalMoves.some(
    (m) =>
      m.from === candidate.from &&
      m.to === candidate.to &&
      (m.promotion ?? undefined) === (candidate.promotion ?? undefined)
  );
}

/**
 * Verilen ağırlık dizisine göre aday indeksini seçer.
 */
export function pickWeightedIndex(
  weights: readonly number[],
  count: number,
  rng: () => number = Math.random
): number {
  if (count <= 1) return 0;
  const effective = weights.slice(0, count);
  const sum = effective.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (sum <= 0) return 0;

  let threshold = rng() * sum;
  for (let i = 0; i < effective.length; i++) {
    threshold -= Math.max(0, effective[i]);
    if (threshold <= 0) return i;
  }
  return effective.length - 1;
}

/**
 * MultiPV satırlarından ve ELO profilinden oynanacak yasal hamleyi seçer.
 */
export function selectCandidateMove(
  lines: PvLine[],
  bestMoveUci: string,
  legalMoves: MoveAttempt[],
  profile: BotProfile,
  rng: () => number = Math.random
): MoveAttempt | null {
  if (legalMoves.length === 0) return null;

  const validCandidates: MoveAttempt[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const parsed = parseUci(line.bestMoveUci);
    if (!parsed || !isLegalAttempt(legalMoves, parsed)) continue;
    const key = `${parsed.from}${parsed.to}${parsed.promotion ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    validCandidates.push(parsed);
  }

  if (validCandidates.length === 0 && bestMoveUci) {
    const fallback = parseUci(bestMoveUci);
    if (fallback && isLegalAttempt(legalMoves, fallback)) {
      validCandidates.push(fallback);
    }
  }

  if (validCandidates.length === 0) {
    const idx = Math.floor(rng() * legalMoves.length);
    return legalMoves[Math.min(idx, legalMoves.length - 1)] ?? null;
  }

  const chosenIdx = pickWeightedIndex(
    profile.candidateWeights,
    validCandidates.length,
    rng
  );
  return validCandidates[chosenIdx] ?? validCandidates[0];
}

/**
 * Profilin açılış kitabı sınırları içindeyse geçerli bir açılış hamlesi döner.
 */
export function pickOpeningBookMove(
  fen: string,
  nextPly: number,
  profile: BotProfile,
  legalMoves: MoveAttempt[],
  rng: () => number = Math.random
): MoveAttempt | null {
  if (profile.maxBookPly <= 0 || nextPly > profile.maxBookPly) {
    return null;
  }

  const bookUcis = getBookMovesForFen(fen);
  const validBookMoves: MoveAttempt[] = [];
  for (const uci of bookUcis) {
    const parsed = parseUci(uci);
    if (parsed && isLegalAttempt(legalMoves, parsed)) {
      validBookMoves.push(parsed);
    }
  }

  if (validBookMoves.length === 0) return null;
  const idx = Math.floor(rng() * validBookMoves.length);
  return validBookMoves[Math.min(idx, validBookMoves.length - 1)] ?? null;
}

function pickDepth(profile: BotProfile, rng: () => number): number {
  if (profile.depthMax <= profile.depthMin) return profile.depthMin;
  const span = profile.depthMax - profile.depthMin + 1;
  return profile.depthMin + Math.floor(rng() * span);
}

function waitAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Bot hamlesi iptal edildi', 'AbortError'));
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Bot hamlesi iptal edildi', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface BotMoveClient {
  setStrength: StockfishClient['setStrength'];
  resetFullStrength: StockfishClient['resetFullStrength'];
  evaluatePosition: StockfishClient['evaluatePosition'];
  terminate: StockfishClient['terminate'];
}

export interface ChooseBotMoveOptions {
  fen: string;
  nextPly: number;
  elo: BotElo;
  client: BotMoveClient;
  signal?: AbortSignal;
  rng?: () => number;
  skipDelay?: boolean;
}

/**
 * Verilen konum ve ELO seviyesi için bot hamlesi üretir:
 * - Açılış kitabı sınırı içindeyse kitaptan oynar.
 * - 100 ELO'da ~%70 rastgele yasal hamle, ~%30 sığ MultiPV 4 zayıf aday seçimi yapar.
 * - 400–1200 ELO'da sığ derinlik + MultiPV ağırlıklı seçim, 1600–2200 ELO'da UCI_LimitStrength kullanır.
 * - Doğal hissettirmesi için 350–750 ms arası düşünme gecikmesi uygular.
 */
export async function chooseBotMove({
  fen,
  nextPly,
  elo,
  client,
  signal,
  rng = Math.random,
  skipDelay = false,
}: ChooseBotMoveOptions): Promise<MoveAttempt | null> {
  if (signal?.aborted) {
    throw new DOMException('Bot hamlesi iptal edildi', 'AbortError');
  }

  const legalMoves = getLegalMoveAttempts(fen);
  if (legalMoves.length === 0) return null;

  const profile = BOT_PROFILES[elo];
  const startedAt = Date.now();
  const targetDelayMs = skipDelay
    ? 0
    : BOT_MIN_DELAY_MS +
      Math.floor(rng() * (BOT_MAX_DELAY_MS - BOT_MIN_DELAY_MS + 1));

  let chosen: MoveAttempt | null = null;

  if (legalMoves.length === 1) {
    chosen = legalMoves[0];
  } else {
    // 1. Açılış kitabı kontrolü
    chosen = pickOpeningBookMove(fen, nextPly, profile, legalMoves, rng);

    // 2. 100 ELO rastgele yasal hamle ihtimali (~%70)
    if (
      !chosen &&
      profile.randomMoveProbability > 0 &&
      rng() < profile.randomMoveProbability
    ) {
      const idx = Math.floor(rng() * legalMoves.length);
      chosen = legalMoves[Math.min(idx, legalMoves.length - 1)] ?? legalMoves[0];
    }

    // 3. Stockfish değerlendirmesi + ELO profiline göre seçim
    if (!chosen) {
      await client.setStrength(
        {
          limitStrength: profile.limitStrength,
          elo: profile.uciElo,
          skillLevel: profile.limitStrength ? undefined : 20,
          multipv: profile.multipv,
        },
        signal
      );

      const depth = pickDepth(profile, rng);
      const evaluation = await client.evaluatePosition(fen, depth, signal);
      chosen = selectCandidateMove(
        evaluation.lines,
        evaluation.bestMoveUci,
        legalMoves,
        profile,
        rng
      );
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Bot hamlesi iptal edildi', 'AbortError');
  }

  if (!skipDelay) {
    const elapsed = Date.now() - startedAt;
    const remaining = targetDelayMs - elapsed;
    if (remaining > 0) {
      await waitAbortable(remaining, signal);
    }
  }

  return chosen;
}

/**
 * Bot oturumu boyunca tek bir StockfishClient yaşam döngüsünü yönetir;
 * Game Review öncesi veya bot dışı moda geçildiğinde motoru tam güce sıfırlayıp kapatır.
 */
export class BotEngineController {
  private client: StockfishClient | null = null;

  private ensureClient(): StockfishClient {
    if (!this.client) {
      this.client = new StockfishClient();
    }
    return this.client;
  }

  async selectMove(
    fen: string,
    nextPly: number,
    elo: BotElo,
    signal?: AbortSignal
  ): Promise<MoveAttempt | null> {
    const client = this.ensureClient();
    return chooseBotMove({
      fen,
      nextPly,
      elo,
      client,
      signal,
    });
  }

  /**
   * Game Review başlamadan önce veya bot modundan çıkarken Stockfish'i mutlaka
   * `UCI_LimitStrength = false` ve `Skill Level = 20` ile sıfırlar ve worker'ı sonlandırır.
   */
  async resetAndTerminate(): Promise<void> {
    const client = this.client;
    this.client = null;
    if (!client) return;

    try {
      await client.resetFullStrength(DEFAULT_MULTIPV);
    } catch {
      // Worker henüz başlatılmamış veya iptal edilmiş olabilir
    } finally {
      client.terminate();
    }
  }
}
