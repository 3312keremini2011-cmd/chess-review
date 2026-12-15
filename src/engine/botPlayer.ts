import { Chess } from 'chess.js';
import type { MoveAttempt, PieceColor, PromotionPiece } from '../types/chess';
import type { EvalScore, PvLine } from '../types/review';
import { parseUci } from '../core/chessRules';
import { getBookMovesForFen } from './openingBook';
import {
  DEFAULT_MULTIPV,
  StockfishClient,
  type ExtendedPositionEval,
  type SearchInfoUpdate,
} from './stockfishClient';
import {
  ENGINE_WORKER_URLS,
  resolveEvilMittensRuntimeConfig,
  type EvilMittensRuntimeConfig,
} from './engineCapabilities';
import {
  CAT_AND_MOUSE_MAX_STREAK,
  computePsychologicalDelayMs,
  evalScoreToBotCp,
  findUnderpromotionMate,
  getBotMateInMoves,
  getHalfmoveClockFromFen,
  pickEvilMittensOpeningMove,
  planEvilMittensSearchSpec,
  selectCatAndMouseMove,
  shouldActivateCatAndMouse,
  type EvilMittensPhase,
  type EvilMittensPlayStyle,
} from './evilMittensBrain';
import {
  evaluatePlayerMoveDelta,
  type EvilMittensEvent,
} from './evilMittensTaunts';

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

function countBoardPieces(fen: string): number {
  const placement = fen.split(' ')[0] ?? '';
  let count = 0;
  for (const ch of placement) {
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      count++;
    }
  }
  return count;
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

function attemptToUci(attempt: MoveAttempt): string {
  return `${attempt.from}${attempt.to}${attempt.promotion ?? ''}`;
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
    const key = attemptToUci(parsed);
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

export interface EvilMittensTelemetryUpdate {
  depth: number;
  nps?: number;
  runtimeConfig: EvilMittensRuntimeConfig;
}

export interface EvilMittensMoveResult {
  attempt: MoveAttempt;
  evalBeforeBot: EvalScore | null;
  evalAfterBot: EvalScore | null;
  botEvalCp: number | null;
  phase: EvilMittensPhase;
  eventTag: EvilMittensEvent | null;
  depth: number;
  nps?: number;
  catAndMouseStreak: number;
  ponderMoveUci?: string;
  runtimeConfig: EvilMittensRuntimeConfig;
}

export interface SelectEvilMittensMoveOptions {
  startFen: string;
  fen: string;
  uciMoves: readonly string[];
  historyFens: readonly string[];
  nextPly: number;
  botColor: PieceColor;
  playStyle: EvilMittensPlayStyle;
  clocks: { w: number; b: number } | null;
  incrementMs: number;
  prevBotEvalCp: number | null;
  catAndMouseStreak: number;
  signal?: AbortSignal;
  rng?: () => number;
  skipDelay?: boolean;
  onTelemetry?: (update: EvilMittensTelemetryUpdate) => void;
}

function sameMoveSequence(
  a: readonly string[],
  b: readonly string[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Bot oturumu boyunca StockfishClient yaşam döngüsünü yönetir:
 * - Standart/Koç botları mevcut hafif `lite-single` istemciyle çalışır.
 * - Evil Mittens modu cihaz yeteneklerine göre çoklu çekirdekli (`lite-multi`) veya
 *   otomatik fallback (`lite-single`) istemciyle, tam hamle geçmişi ve Ponder ile çalışır.
 * - Game Review öncesi veya bot dışı moda geçildiğinde motorları kapatıp belleği iade eder.
 */
export class BotEngineController {
  private client: StockfishClient | null = null;
  private evilClient: StockfishClient | null = null;
  private evilRuntimeConfig: EvilMittensRuntimeConfig | null = null;
  private evilLastPly = -1;

  private ensureClient(): StockfishClient {
    if (!this.client) {
      this.client = new StockfishClient();
    }
    return this.client;
  }

  getEvilMittensRuntimeConfig(): EvilMittensRuntimeConfig {
    return this.evilRuntimeConfig ?? resolveEvilMittensRuntimeConfig();
  }

  private async ensureEvilClient(
    signal?: AbortSignal
  ): Promise<{ client: StockfishClient; config: EvilMittensRuntimeConfig }> {
    if (this.evilClient && this.evilRuntimeConfig) {
      return { client: this.evilClient, config: this.evilRuntimeConfig };
    }

    const preferred = resolveEvilMittensRuntimeConfig();
    const client = new StockfishClient();

    try {
      await client.init(
        {
          workerUrl: preferred.workerUrl,
          multiThreaded: preferred.multiThreaded,
          multipv: 1,
          threads: preferred.threads,
          hashMb: preferred.hashMb,
          ponder: preferred.ponder,
          moveOverheadMs: preferred.moveOverheadMs,
        },
        signal
      );
      this.evilClient = client;
      this.evilRuntimeConfig = preferred;
      return { client, config: preferred };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        client.terminate();
        throw err;
      }

      // Çoklu çekirdek WASM yüklenemediyse otomatik tek çekirdek güvenli düşüş (Tier 2)
      client.terminate();
      if (!preferred.multiThreaded) {
        throw err;
      }

      const fallbackConfig: EvilMittensRuntimeConfig = {
        variant: 'lite-single',
        workerUrl: ENGINE_WORKER_URLS['lite-single'],
        multiThreaded: false,
        threads: 1,
        hashMb: Math.min(128, preferred.hashMb),
        ponder: false,
        moveOverheadMs: preferred.moveOverheadMs,
      };
      const fallbackClient = new StockfishClient();
      await fallbackClient.init(
        {
          workerUrl: fallbackConfig.workerUrl,
          multiThreaded: false,
          multipv: 1,
          hashMb: fallbackConfig.hashMb,
          ponder: false,
          moveOverheadMs: fallbackConfig.moveOverheadMs,
        },
        signal
      );
      this.evilClient = fallbackClient;
      this.evilRuntimeConfig = fallbackConfig;
      return { client: fallbackClient, config: fallbackConfig };
    }
  }

  async selectMove(
    fen: string,
    nextPly: number,
    elo: BotElo,
    signal?: AbortSignal
  ): Promise<MoveAttempt | null> {
    // Standart/Koç botuna geçildiyse yüksek RAM'li Evil Mittens worker'ını serbest bırak
    this.terminateEvilClient();
    const client = this.ensureClient();
    return chooseBotMove({
      fen,
      nextPly,
      elo,
      client,
      signal,
    });
  }

  async selectEvilMittensMove(
    options: SelectEvilMittensMoveOptions
  ): Promise<EvilMittensMoveResult | null> {
    const {
      startFen,
      fen,
      uciMoves,
      historyFens,
      nextPly,
      botColor,
      playStyle,
      clocks,
      incrementMs,
      prevBotEvalCp,
      catAndMouseStreak,
      signal,
      rng = Math.random,
      skipDelay = false,
      onTelemetry,
    } = options;

    if (signal?.aborted) {
      throw new DOMException('Bot hamlesi iptal edildi', 'AbortError');
    }

    // Standart bot worker açıksa kapat
    if (this.client) {
      this.client.terminate();
      this.client = null;
    }

    const legalMoves = getLegalMoveAttempts(fen);
    if (legalMoves.length === 0) return null;

    const startedAt = Date.now();
    const remainingBotTimeMs = clocks ? clocks[botColor] : null;
    const runtimeConfigPreview = this.getEvilMittensRuntimeConfig();

    // Tek yasal hamle varsa motor aramasını atla (ancak psikolojik tempo kuralını uygula)
    if (legalMoves.length === 1) {
      this.evilClient?.stopPonder();
      const delayMs = computePsychologicalDelayMs({
        remainingBotTimeMs,
        playerBlundered: false,
        legalMoveCount: 1,
        playStyle,
        elapsedMs: Date.now() - startedAt,
        rng,
        skipDelay,
      });
      if (delayMs > 0) {
        await waitAbortable(delayMs, signal);
      }
      return {
        attempt: legalMoves[0],
        evalBeforeBot: null,
        evalAfterBot: null,
        botEvalCp: prevBotEvalCp,
        phase: 'forced',
        eventTag: null,
        depth: 0,
        catAndMouseStreak,
        runtimeConfig: runtimeConfigPreview,
      };
    }

    // Faz 1: Troll Açılış + Çoban Matı / Erken Vezir Dedektörü
    const openingPick = pickEvilMittensOpeningMove({
      fen,
      nextPly,
      uciMoves,
      botColor,
      playStyle,
      rng,
    });

    if (openingPick.move && isLegalAttempt(legalMoves, openingPick.move)) {
      this.evilClient?.stopPonder();
      const delayMs = computePsychologicalDelayMs({
        remainingBotTimeMs,
        playerBlundered: false,
        legalMoveCount: legalMoves.length,
        playStyle,
        elapsedMs: Date.now() - startedAt,
        rng,
        skipDelay,
      });
      if (delayMs > 0) {
        await waitAbortable(delayMs, signal);
      }
      return {
        attempt: openingPick.move,
        evalBeforeBot: null,
        evalAfterBot: null,
        botEvalCp: 0,
        phase: 'troll_opening',
        eventTag: 'troll_opening',
        depth: 0,
        catAndMouseStreak: 0,
        runtimeConfig: runtimeConfigPreview,
      };
    }

    // Faz 2: Tam güç Stockfish 19 (Multi-Thread / Hash / Tam Hamle Geçmişi / Saat Yönetimi)
    const { client, config } = await this.ensureEvilClient(signal);

    // Yeni maç veya geri alma durumunda Hash tablosunu temizle
    if (nextPly <= 2 || nextPly <= this.evilLastPly) {
      await client.newGame(signal);
    }
    this.evilLastPly = nextPly;

    const searchSpec = planEvilMittensSearchSpec({
      clocks,
      incrementMs,
      botColor,
      playStyle,
      pieceCount: countBoardPieces(fen),
    });

    const handleInfo = (info: SearchInfoUpdate) => {
      if (info.multipv === 1) {
        onTelemetry?.({
          depth: info.depth,
          nps: info.nps,
          runtimeConfig: config,
        });
      }
    };

    let primaryEval: ExtendedPositionEval | null = null;
    const ponderTarget = client.getPonderTarget();
    const isPonderHit =
      ponderTarget !== null &&
      ponderTarget.startFen === startFen &&
      sameMoveSequence(ponderTarget.uciMoves, uciMoves);

    if (isPonderHit) {
      primaryEval = await client.ponderHit(searchSpec, signal, handleInfo);
    }

    if (!primaryEval) {
      client.stopPonder();
      await client.resetFullStrength(1, signal);
      primaryEval = await client.evaluateWithHistory({
        startFen,
        uciMoves,
        currentFen: fen,
        search: searchSpec,
        signal,
        onInfo: handleInfo,
      });
    }

    const evalBeforeBot = primaryEval.score;
    const botEvalCp = evalScoreToBotCp(primaryEval.score, botColor);
    const deltaReaction = evaluatePlayerMoveDelta({
      prevBotEvalCp,
      currBotEvalCp: botEvalCp,
      currentGoodStreak: 0,
    });

    let chosenAttempt =
      parseUci(primaryEval.bestMoveUci) ??
      parseUci(primaryEval.lines[0]?.bestMoveUci ?? '') ??
      legalMoves[0];
    if (!isLegalAttempt(legalMoves, chosenAttempt)) {
      chosenAttempt = legalMoves[0];
    }

    let phase: EvilMittensPhase = 'crushing';
    let nextStreak = 0;
    let catEventTag: EvilMittensEvent | null = null;
    let evalAfterBot: EvalScore = primaryEval.score;
    let ponderMoveUci = primaryEval.ponderMoveUci;
    let usedMultiPvScan = false;

    // Faz 3: Kedi-Fare / Final Şov (Yalnızca `cat_and_mouse` seçiliyse)
    const halfmoveClock = getHalfmoveClockFromFen(fen);
    const primaryMateIn = getBotMateInMoves(primaryEval.score, botColor);

    if (
      playStyle === 'cat_and_mouse' &&
      (catAndMouseStreak >= CAT_AND_MOUSE_MAX_STREAK || primaryMateIn === 1)
    ) {
      const underpromoMate = findUnderpromotionMate(fen);
      if (underpromoMate && isLegalAttempt(legalMoves, underpromoMate)) {
        chosenAttempt = underpromoMate;
        phase = 'crushing';
        nextStreak = 0;
        catEventTag = 'underpromotion_mate';
        ponderMoveUci = undefined;
      }
    }

    if (
      catEventTag === null &&
      shouldActivateCatAndMouse({
        playStyle,
        botEvalCp,
        halfmoveClock,
        remainingBotTimeMs,
        catAndMouseStreak,
      })
    ) {
      usedMultiPvScan = true;
      await client.setStrength(
        { limitStrength: false, skillLevel: 20, multipv: 4 },
        signal
      );
      const multiEval = await client.evaluateWithHistory({
        startFen,
        uciMoves,
        currentFen: fen,
        search: { mode: 'movetime', movetimeMs: 850 },
        signal,
      });

      const catResult = selectCatAndMouseMove({
        fen,
        historyFens,
        lines: multiEval.lines,
        bestMoveUci: multiEval.bestMoveUci || primaryEval.bestMoveUci,
        botColor,
        playStyle,
        halfmoveClock,
        remainingBotTimeMs,
        catAndMouseStreak,
      });

      if (catResult && isLegalAttempt(legalMoves, catResult.move)) {
        chosenAttempt = catResult.move;
        phase = catResult.usedCatAndMouse ? 'cat_and_mouse' : 'crushing';
        nextStreak = catResult.nextCatAndMouseStreak;
        catEventTag = catResult.eventTag;
        evalAfterBot = catResult.selectedLineScore;

        const chosenUci = attemptToUci(chosenAttempt);
        const matchingPv = multiEval.lines.find((l) => l.bestMoveUci === chosenUci);
        ponderMoveUci = matchingPv?.pv[1];
      }
    }

    // Olay etiketi önceliği: Final Şov / Ekstra Vezir > Çoban Matı > Blunder > Kedi-Fare
    let eventTag: EvilMittensEvent | null = null;
    if (catEventTag === 'underpromotion_mate' || catEventTag === 'extra_queen') {
      eventTag = catEventTag;
    } else if (openingPick.cheapTrickDetected) {
      eventTag = 'player_cheap_trick';
    } else if (deltaReaction.blundered) {
      eventTag = 'player_blunder';
    } else if (catEventTag) {
      eventTag = catEventTag;
    }

    // Faz 4: Psikolojik tempo gecikmesi
    const delayMs = computePsychologicalDelayMs({
      remainingBotTimeMs,
      playerBlundered: deltaReaction.blundered,
      legalMoveCount: legalMoves.length,
      playStyle,
      elapsedMs: Date.now() - startedAt,
      rng,
      skipDelay,
    });
    if (delayMs > 0) {
      await waitAbortable(delayMs, signal);
    }

    if (signal?.aborted) {
      throw new DOMException('Bot hamlesi iptal edildi', 'AbortError');
    }

    // Arka plan Ponder (rakip düşünürken): oyun bitmiyorsa ve çoklu çekirdek/ponder aktifse başlat
    if (config.ponder && ponderMoveUci) {
      const chosenUci = attemptToUci(chosenAttempt);
      let gameContinues = false;
      try {
        const afterBot = new Chess(fen);
        afterBot.move(chosenAttempt);
        gameContinues = !afterBot.isGameOver();
      } catch {
        gameContinues = false;
      }

      if (gameContinues) {
        const nextUciMoves = [...uciMoves, chosenUci];
        void (async () => {
          try {
            if (usedMultiPvScan) {
              await client.setStrength({
                limitStrength: false,
                skillLevel: 20,
                multipv: 1,
              });
            }
            await client.startPonder({
              startFen,
              uciMoves: nextUciMoves,
              ponderMoveUci,
            });
          } catch {
            // Ponder isteğe bağlıdır; hata veya iptal sessizce geçilir
          }
        })();
      }
    } else if (usedMultiPvScan) {
      void client
        .setStrength({ limitStrength: false, skillLevel: 20, multipv: 1 })
        .catch(() => {});
    }

    return {
      attempt: chosenAttempt,
      evalBeforeBot,
      evalAfterBot,
      botEvalCp,
      phase,
      eventTag,
      depth: primaryEval.depth,
      nps: primaryEval.nps,
      catAndMouseStreak: nextStreak,
      ponderMoveUci,
      runtimeConfig: config,
    };
  }

  private terminateEvilClient(): void {
    const evil = this.evilClient;
    this.evilClient = null;
    this.evilRuntimeConfig = null;
    this.evilLastPly = -1;
    if (evil) {
      evil.terminate();
    }
  }

  /**
   * Game Review başlamadan önce veya bot modundan çıkarken Stockfish'i mutlaka
   * `UCI_LimitStrength = false` ve `Skill Level = 20` ile sıfırlar ve tüm worker'ları sonlandırır
   * (yüksek Hash ayırmış Evil Mittens worker belleği anında iade edilir).
   */
  async resetAndTerminate(): Promise<void> {
    this.terminateEvilClient();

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
