import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EvalScore, PositionEval, PvLine, ReviewedMove } from '../types/review';
import { applyMove, START_FEN } from '../core/chessRules';
import {
  BOT_ELO_LEVELS,
  BOT_PROFILES,
  BotEngineController,
  chooseBotMove,
  pickOpeningBookMove,
  resolveBotPlayerColor,
  selectCandidateMove,
  type BotMoveClient,
} from '../engine/botPlayer';
import { getBookMovesForFen } from '../engine/openingBook';
import {
  classifyMove,
  computeSideStats,
  scoreToWinPercentWhite,
} from '../engine/classification';
import { runGameReview } from '../engine/gameReview';
import { StockfishClient, type StockfishStrengthOptions } from '../engine/stockfishClient';
import { computePieceTransitions } from '../components/ChessBoard';

class MockBotWorker {
  static instances: MockBotWorker[] = [];
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  sent: string[] = [];
  terminated = false;

  constructor(_url: string) {
    MockBotWorker.instances.push(this);
  }

  postMessage(cmd: string): void {
    this.sent.push(cmd);
    if (cmd === 'uci') {
      queueMicrotask(() => this.emit('uciok'));
    } else if (cmd === 'isready') {
      queueMicrotask(() => this.emit('readyok'));
    } else if (cmd.startsWith('go ')) {
      queueMicrotask(() => {
        this.emit('info depth 10 multipv 1 score cp 25 pv e2e4');
        this.emit('bestmove e2e4');
      });
    }
  }

  emit(line: string): void {
    this.onmessage?.({ data: line } as MessageEvent<unknown>);
  }

  terminate(): void {
    this.terminated = true;
  }
}

afterEach(() => {
  MockBotWorker.instances = [];
  vi.unstubAllGlobals();
});

function createFakeBotClient(
  lines: PvLine[],
  bestMoveUci: string
): {
  client: BotMoveClient;
  strengthCalls: StockfishStrengthOptions[];
  depths: number[];
} {
  const strengthCalls: StockfishStrengthOptions[] = [];
  const depths: number[] = [];

  const client: BotMoveClient = {
    setStrength: async (opts) => {
      strengthCalls.push(opts);
    },
    resetFullStrength: async () => {},
    evaluatePosition: async (fen, depth = 12) => {
      depths.push(depth);
      const score = lines[0]?.score ?? { type: 'cp', value: 0 };
      return {
        fen,
        depth,
        lines,
        bestMoveUci,
        score,
        winPercentWhite: scoreToWinPercentWhite(score),
      };
    },
    terminate: () => {},
  };

  return { client, strengthCalls, depths };
}

describe('6 Seviyeli Bot Modu (100 / 400 / 800 / 1200 / 1600 / 2200 ELO)', () => {
  it('tüm 6 ELO profili doğru derinlik, MultiPV, açılış kitabı ve UCI_LimitStrength ayarlarına sahiptir', () => {
    expect(BOT_ELO_LEVELS).toEqual([100, 400, 800, 1200, 1600, 2200]);

    expect(BOT_PROFILES[100].maxBookPly).toBe(0);
    expect(BOT_PROFILES[100].randomMoveProbability).toBeCloseTo(0.7, 2);
    expect(BOT_PROFILES[100].multipv).toBe(4);

    expect(BOT_PROFILES[400].depthMin).toBe(3);
    expect(BOT_PROFILES[400].depthMax).toBe(4);
    expect(BOT_PROFILES[400].multipv).toBe(4);

    expect(BOT_PROFILES[800].depthMin).toBe(5);
    expect(BOT_PROFILES[800].multipv).toBe(3);
    expect(BOT_PROFILES[800].maxBookPly).toBe(4);

    expect(BOT_PROFILES[1200].depthMin).toBe(6);
    expect(BOT_PROFILES[1200].depthMax).toBe(7);
    expect(BOT_PROFILES[1200].multipv).toBe(2);
    expect(BOT_PROFILES[1200].maxBookPly).toBe(8);

    expect(BOT_PROFILES[1600].limitStrength).toBe(true);
    expect(BOT_PROFILES[1600].uciElo).toBe(1600);
    expect(BOT_PROFILES[1600].depthMin).toBe(10);
    expect(BOT_PROFILES[1600].maxBookPly).toBe(12);

    expect(BOT_PROFILES[2200].limitStrength).toBe(true);
    expect(BOT_PROFILES[2200].uciElo).toBe(2200);
    expect(BOT_PROFILES[2200].depthMin).toBe(13);
    expect(BOT_PROFILES[2200].maxBookPly).toBe(16);
  });

  it('açılış kitabı hamleleri seviyenin maxBookPly sınırına göre kullanılır', () => {
    const startBook = getBookMovesForFen(START_FEN);
    expect(startBook).toContain('e2e4');
    expect(startBook).toContain('d2d4');

    const legal = [
      { from: 'e2' as const, to: 'e4' as const },
      { from: 'd2' as const, to: 'd4' as const },
      { from: 'a2' as const, to: 'a3' as const },
    ];

    // 100 ve 400 ELO açılış kitabı kullanmaz
    expect(pickOpeningBookMove(START_FEN, 1, BOT_PROFILES[100], legal)).toBeNull();
    expect(pickOpeningBookMove(START_FEN, 1, BOT_PROFILES[400], legal)).toBeNull();

    // 800 ELO ply <= 4 iken açılış kitabını kullanır, ply 5'te bırakır
    expect(pickOpeningBookMove(START_FEN, 1, BOT_PROFILES[800], legal)).not.toBeNull();
    expect(pickOpeningBookMove(START_FEN, 5, BOT_PROFILES[800], legal)).toBeNull();

    // 1200 / 1600 / 2200 sınırları
    expect(pickOpeningBookMove(START_FEN, 8, BOT_PROFILES[1200], legal)).not.toBeNull();
    expect(pickOpeningBookMove(START_FEN, 9, BOT_PROFILES[1200], legal)).toBeNull();
    expect(pickOpeningBookMove(START_FEN, 12, BOT_PROFILES[1600], legal)).not.toBeNull();
    expect(pickOpeningBookMove(START_FEN, 13, BOT_PROFILES[1600], legal)).toBeNull();
    expect(pickOpeningBookMove(START_FEN, 16, BOT_PROFILES[2200], legal)).not.toBeNull();
  });

  it('100 ELO ~%70 rastgele hamlede motoru çağırmaz, ~%30 durumda MultiPV 4 içinden zayıf aday seçer', async () => {
    const lines: PvLine[] = [
      { multipv: 1, depth: 2, score: { type: 'cp', value: 40 }, bestMoveUci: 'e2e4', pv: ['e2e4'] },
      { multipv: 2, depth: 2, score: { type: 'cp', value: 20 }, bestMoveUci: 'd2d4', pv: ['d2d4'] },
      { multipv: 3, depth: 2, score: { type: 'cp', value: -30 }, bestMoveUci: 'a2a3', pv: ['a2a3'] },
      { multipv: 4, depth: 2, score: { type: 'cp', value: -90 }, bestMoveUci: 'h2h3', pv: ['h2h3'] },
    ];

    // rng = 0.2 (< 0.70) -> rastgele yasal hamle, motor çağrısı 0
    const fakeRandom = createFakeBotClient(lines, 'e2e4');
    const randomMove = await chooseBotMove({
      fen: START_FEN,
      nextPly: 1,
      elo: 100,
      client: fakeRandom.client,
      rng: () => 0.2,
      skipDelay: true,
    });
    expect(randomMove).not.toBeNull();
    expect(fakeRandom.depths).toHaveLength(0);

    // rng = 0.85 (>= 0.70) -> sığ MultiPV 4 içinden 4. zayıf adayı (h2h3) seçer
    const fakeEngine = createFakeBotClient(lines, 'e2e4');
    const weakCandidate = await chooseBotMove({
      fen: START_FEN,
      nextPly: 1,
      elo: 100,
      client: fakeEngine.client,
      rng: () => 0.85,
      skipDelay: true,
    });
    expect(weakCandidate).toEqual({ from: 'h2', to: 'h3', promotion: undefined });
    expect(fakeEngine.strengthCalls[0]).toMatchObject({
      limitStrength: false,
      multipv: 4,
    });
    expect(fakeEngine.depths).toEqual([2]);
  });

  it('400/1200/1600/2200 ELO aday seçimlerini ve UCI_LimitStrength seçeneklerini doğru uygular', async () => {
    const midFen = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7';
    const lines: PvLine[] = [
      { multipv: 1, depth: 6, score: { type: 'cp', value: 30 }, bestMoveUci: 'c1g5', pv: ['c1g5'] },
      { multipv: 2, depth: 6, score: { type: 'cp', value: 15 }, bestMoveUci: 'h2h3', pv: ['h2h3'] },
      { multipv: 3, depth: 6, score: { type: 'cp', value: -20 }, bestMoveUci: 'a2a3', pv: ['a2a3'] },
      { multipv: 4, depth: 6, score: { type: 'cp', value: -45 }, bestMoveUci: 'c1e3', pv: ['c1e3'] },
    ];

    // 1200 ELO: ~%65 1. hamle, ~%35 2. hamle
    const c1200First = selectCandidateMove(
      lines,
      'c1g5',
      [
        { from: 'c1', to: 'g5' },
        { from: 'h2', to: 'h3' },
      ],
      BOT_PROFILES[1200],
      () => 0.5
    );
    const c1200Second = selectCandidateMove(
      lines,
      'c1g5',
      [
        { from: 'c1', to: 'g5' },
        { from: 'h2', to: 'h3' },
      ],
      BOT_PROFILES[1200],
      () => 0.8
    );
    expect(c1200First).toEqual({ from: 'c1', to: 'g5', promotion: undefined });
    expect(c1200Second).toEqual({ from: 'h2', to: 'h3', promotion: undefined });

    // 1600 ELO (kitap dışı ply 15): UCI_LimitStrength = true, UCI_Elo = 1600, depth 10
    const fake1600 = createFakeBotClient(lines.slice(0, 1), 'c1g5');
    await chooseBotMove({
      fen: midFen,
      nextPly: 15,
      elo: 1600,
      client: fake1600.client,
      skipDelay: true,
    });
    expect(fake1600.strengthCalls[0]).toMatchObject({
      limitStrength: true,
      elo: 1600,
      multipv: 1,
    });
    expect(fake1600.depths).toEqual([10]);

    // 2200 ELO (kitap dışı ply 20): UCI_LimitStrength = true, UCI_Elo = 2200, depth 13
    const fake2200 = createFakeBotClient(lines.slice(0, 1), 'c1g5');
    await chooseBotMove({
      fen: midFen,
      nextPly: 20,
      elo: 2200,
      client: fake2200.client,
      skipDelay: true,
    });
    expect(fake2200.strengthCalls[0]).toMatchObject({
      limitStrength: true,
      elo: 2200,
      multipv: 1,
    });
    expect(fake2200.depths).toEqual([13]);

    // Rastgele taraf seçimi
    expect(resolveBotPlayerColor('w')).toBe('w');
    expect(resolveBotPlayerColor('b')).toBe('b');
    expect(resolveBotPlayerColor('random', () => 0.2)).toBe('w');
    expect(resolveBotPlayerColor('random', () => 0.8)).toBe('b');
  });

  it('BotEngineController.resetAndTerminate ve runGameReview mutlaka UCI_LimitStrength=false ve Skill Level=20 gönderir', async () => {
    vi.stubGlobal('Worker', MockBotWorker);

    // 1) StockfishClient üzerinden önce 1600 ELO ayarla, sonra resetFullStrength çağır
    const client = new StockfishClient();
    await client.setStrength({ limitStrength: true, elo: 1600, multipv: 1 });
    await client.resetFullStrength(2);

    const w0 = MockBotWorker.instances[0];
    expect(w0.sent).toContain('setoption name UCI_LimitStrength value true');
    expect(w0.sent).toContain('setoption name UCI_Elo value 1600');
    const lastLimitFalse = w0.sent.lastIndexOf(
      'setoption name UCI_LimitStrength value false'
    );
    const lastSkill20 = w0.sent.lastIndexOf('setoption name Skill Level value 20');
    const lastLimitTrue = w0.sent.lastIndexOf(
      'setoption name UCI_LimitStrength value true'
    );
    expect(lastLimitFalse).toBeGreaterThan(lastLimitTrue);
    expect(lastSkill20).toBeGreaterThan(lastLimitTrue);
    client.terminate();

    // 2) BotEngineController.resetAndTerminate worker'ı tam güce sıfırlayıp kapatır
    const bot = new BotEngineController();
    const midFen = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7';
    const movePromise = bot.selectMove(midFen, 20, 1600);
    await movePromise;
    await bot.resetAndTerminate();

    const botWorker = MockBotWorker.instances[1];
    expect(botWorker.sent).toContain('setoption name UCI_LimitStrength value false');
    expect(botWorker.sent).toContain('setoption name Skill Level value 20');
    expect(botWorker.terminated).toBe(true);

    // 3) runGameReview da başlarken açıkça tam güce sıfırlar
    const e4 = applyMove(START_FEN, { from: 'e2', to: 'e4' }, 1)!;
    await runGameReview({ moves: [e4], depth: 10 });
    const reviewWorker = MockBotWorker.instances[2];
    expect(reviewWorker.sent).toContain(
      'setoption name UCI_LimitStrength value false'
    );
    expect(reviewWorker.sent).toContain('setoption name Skill Level value 20');
  });
});

describe('Yumuşatılmış Kaybeden Taraf Doğruluk Kalibrasyonu', () => {
  function makeEval(fen: string, score: EvalScore, bestMoveUci: string): PositionEval {
    return {
      fen,
      depth: 12,
      lines: [{ multipv: 1, depth: 12, score, bestMoveUci, pv: [bestMoveUci] }],
      bestMoveUci,
      score,
      winPercentWhite: scoreToWinPercentWhite(score),
    };
  }

  it('tek bir büyük hata sonrası kayıp konumda düzgün savunma oynayan tarafı ~%40 yerine gerçekçi ~%55-75 bandında tutar', () => {
    const m = applyMove(START_FEN, { from: 'e2', to: 'e4' }, 1)!;
    const makeReviewed = (
      scoreBefore: EvalScore,
      scoreAfter: EvalScore,
      best: string,
      ply: number
    ): ReviewedMove => {
      const evalBefore = makeEval(m.fenBefore, scoreBefore, best);
      const evalAfter = makeEval(m.fenAfter, scoreAfter, 'e7e5');
      const res = classifyMove({
        move: { ...m, ply },
        evalBefore,
        evalAfter,
        isInOpeningBook: false,
      });
      return {
        ply,
        move: { ...m, ply },
        evalBefore,
        evalAfter,
        bestMoveUci: best,
        ...res,
      };
    };

    // 4 temiz hamle + 1 büyük hata (-700'e düşüş) + kayıp konumda 4 düzgün savunma hamlesi
    const whiteMoves: ReviewedMove[] = [
      makeReviewed({ type: 'cp', value: 20 }, { type: 'cp', value: 20 }, 'e2e4', 1),
      makeReviewed({ type: 'cp', value: 15 }, { type: 'cp', value: 10 }, 'e2e4', 3),
      makeReviewed({ type: 'cp', value: 10 }, { type: 'cp', value: 5 }, 'e2e4', 5),
      makeReviewed({ type: 'cp', value: 5 }, { type: 'cp', value: 0 }, 'e2e4', 7),
      // Büyük hata
      makeReviewed({ type: 'cp', value: 0 }, { type: 'cp', value: -750 }, 'd2d4', 9),
      // Kayıp konumda düzgün savunma hamleleri (Win% ~6%)
      makeReviewed({ type: 'cp', value: -750 }, { type: 'cp', value: -750 }, 'e2e4', 11),
      makeReviewed({ type: 'cp', value: -760 }, { type: 'cp', value: -760 }, 'e2e4', 13),
      makeReviewed({ type: 'cp', value: -780 }, { type: 'cp', value: -780 }, 'e2e4', 15),
      makeReviewed({ type: 'cp', value: -800 }, { type: 'cp', value: -800 }, 'e2e4', 17),
    ];

    const stats = computeSideStats(whiteMoves, 'w');
    expect(stats.accuracy).toBeGreaterThanOrEqual(55);
    expect(stats.accuracy).toBeLessThanOrEqual(75);
  });
});

describe('Taş Kayma Animasyonu Geometri Hesabı (computePieceTransitions)', () => {
  it('normal hamle, alış, ileri/geri gezinme ve ters (siyah) perspektifte doğru kayma vektörü üretir', () => {
    const e4 = applyMove(START_FEN, { from: 'e2', to: 'e4' }, 1)!;

    // Beyaz perspektifi: e2 -> e4 (2 kare yukarı, başlangıç +2 satır aşağıda)
    expect(computePieceTransitions(e4.fenBefore, e4.fenAfter, 'w')).toEqual([
      { from: 'e2', to: 'e4', deltaCols: 0, deltaRows: 2 },
    ]);

    // Siyah perspektifi (flipped): e2 -> e4 (2 kare aşağı, başlangıç -2 satır yukarıda)
    expect(computePieceTransitions(e4.fenBefore, e4.fenAfter, 'b')).toEqual([
      { from: 'e2', to: 'e4', deltaCols: 0, deltaRows: -2 },
    ]);

    // Geçmişte geri adım (e4 -> e2)
    expect(computePieceTransitions(e4.fenAfter, e4.fenBefore, 'w')).toEqual([
      { from: 'e4', to: 'e2', deltaCols: 0, deltaRows: -2 },
    ]);
  });

  it('rok hamlesinde şah ve kaleyi birlikte kaydırır (ileri ve geri, iki perspektifte)', () => {
    const castleFen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
    const shortCastle = applyMove(castleFen, { from: 'e1', to: 'g1' }, 1)!;

    const whiteView = computePieceTransitions(
      shortCastle.fenBefore,
      shortCastle.fenAfter,
      'w'
    );
    expect(whiteView).toHaveLength(2);
    expect(whiteView).toContainEqual({ from: 'e1', to: 'g1', deltaCols: -2, deltaRows: 0 });
    expect(whiteView).toContainEqual({ from: 'h1', to: 'f1', deltaCols: 2, deltaRows: 0 });

    const blackView = computePieceTransitions(
      shortCastle.fenBefore,
      shortCastle.fenAfter,
      'b'
    );
    expect(blackView).toHaveLength(2);
    expect(blackView).toContainEqual({ from: 'e1', to: 'g1', deltaCols: 2, deltaRows: 0 });
    expect(blackView).toContainEqual({ from: 'h1', to: 'f1', deltaCols: -2, deltaRows: 0 });

    // Geri adım (rok geri alma)
    const undoCastle = computePieceTransitions(
      shortCastle.fenAfter,
      shortCastle.fenBefore,
      'w'
    );
    expect(undoCastle).toHaveLength(2);
    expect(undoCastle).toContainEqual({ from: 'g1', to: 'e1', deltaCols: 2, deltaRows: 0 });
    expect(undoCastle).toContainEqual({ from: 'f1', to: 'h1', deltaCols: -2, deltaRows: 0 });
  });

  it('terfi (ileri/geri) ve en passant hamlelerini kaydırır, çoklu atlamada boş dizi döner', () => {
    const promoFen = '7k/4P3/8/8/8/8/8/4K3 w - - 0 1';
    const promo = applyMove(promoFen, { from: 'e7', to: 'e8', promotion: 'q' }, 1)!;
    expect(computePieceTransitions(promo.fenBefore, promo.fenAfter, 'w')).toEqual([
      { from: 'e7', to: 'e8', deltaCols: 0, deltaRows: 1 },
    ]);
    expect(computePieceTransitions(promo.fenAfter, promo.fenBefore, 'w')).toEqual([
      { from: 'e8', to: 'e7', deltaCols: 0, deltaRows: -1 },
    ]);

    const epFen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
    const ep = applyMove(epFen, { from: 'e5', to: 'f6' }, 5)!;
    expect(computePieceTransitions(ep.fenBefore, ep.fenAfter, 'w')).toEqual([
      { from: 'e5', to: 'f6', deltaCols: -1, deltaRows: 1 },
    ]);

    // Başlangıçtan çok ilerideki bir konuma sıçrama -> animasyon yok
    const farFen = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7';
    expect(computePieceTransitions(START_FEN, farFen, 'w')).toEqual([]);
  });
});
