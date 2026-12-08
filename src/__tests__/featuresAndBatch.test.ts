import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BatchGameInput, PositionEval } from '../types/review';
import {
  getAnimationDurationMs,
  getDraggedGhostGeometry,
  getSquareCenterClientPoint,
  getSquareFromClientPoint,
} from '../core/boardGeometry';
import { parsePgnGame } from '../core/chessRules';
import {
  DEFAULT_SINGLE_REVIEW_DEPTH,
  normalizeFenCacheKey,
  runGameReview,
  SINGLE_REVIEW_DEPTHS,
} from '../engine/gameReview';
import {
  BATCH_MULTIPV,
  BATCH_QUICK_COUNTS,
  BATCH_REVIEW_DEPTHS,
  BRILLIANT_VERIFY_DEPTH,
  clampBatchGameCount,
  computeBatchAggregate,
  DEFAULT_BATCH_REVIEW_DEPTH,
  formatEtaMs,
  runBatchGameReview,
  SharedBatchFenCache,
  type BatchPositionEvaluator,
} from '../engine/batchReview';
import { scoreToWinPercentWhite } from '../engine/classification';
import {
  clearChessComApiCache,
  fetchRecentChessComGames,
} from '../services/chessComApi';
import {
  APP_SETTINGS_STORAGE_KEY,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  sanitizeAppSettings,
  saveAppSettings,
} from '../services/settingsStore';
import {
  getCurrentUser,
  registerUser,
  updateUserSettings,
} from '../services/userStore';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

class MockStockfishWorker {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  static commands: string[] = [];

  postMessage(cmd: string): void {
    MockStockfishWorker.commands.push(cmd);
    if (cmd === 'uci') {
      queueMicrotask(() =>
        this.onmessage?.({ data: 'uciok' } as MessageEvent)
      );
    } else if (cmd === 'isready') {
      queueMicrotask(() =>
        this.onmessage?.({ data: 'readyok' } as MessageEvent)
      );
    } else if (cmd.startsWith('go depth ')) {
      const depth = Number(cmd.split(/\s+/)[2] ?? 12);
      queueMicrotask(() => {
        this.onmessage?.({
          data: `info depth ${depth} multipv 1 score cp 24 pv e2e4 e7e5\ninfo depth ${depth} multipv 2 score cp 12 pv d2d4 d7d5\nbestmove e2e4`,
        } as MessageEvent);
      });
    }
  }

  terminate(): void {
    // no-op
  }
}

describe('1. Tek Maç Analiz Derinliği Seçici (Hızlı 12 / Derin 15)', () => {
  const originalWorker = globalThis.Worker;

  afterEach(() => {
    globalThis.Worker = originalWorker;
    MockStockfishWorker.commands = [];
  });

  it('varsayılan derinlik 12 (Hızlı) olur ve 15 (Derin) ile yeniden analiz edilebilir', async () => {
    expect(DEFAULT_SINGLE_REVIEW_DEPTH).toBe(12);
    expect(SINGLE_REVIEW_DEPTHS.map((d) => d.depth)).toEqual([12, 15]);

    globalThis.Worker = MockStockfishWorker as unknown as typeof Worker;
    const parsed = parsePgnGame('1. e4 e5 2. Nf3 Nc6');
    expect(parsed).not.toBeNull();

    // Hızlı (12) analiz
    const fast = await runGameReview({
      moves: parsed!.moves,
      depth: 12,
    });
    expect(fast.depth).toBe(12);
    expect(MockStockfishWorker.commands).toContain('go depth 12');

    // Derin (15) yeniden analiz
    MockStockfishWorker.commands = [];
    const deep = await runGameReview({
      moves: parsed!.moves,
      depth: 15,
    });
    expect(deep.depth).toBe(15);
    expect(MockStockfishWorker.commands).toContain('go depth 15');
    expect(MockStockfishWorker.commands).toContain(
      'setoption name MultiPV value 2'
    );
  });
});

describe('3. Sürükle-Bırak Geometri & Kayma Koruması', () => {
  it('normal ve ters çevrilmiş (flipped) tahtada, kaydırma ve ölçek altında sıfır kayma ile kare eşler', () => {
    // Kaydırılmış (top negatif) ve CSS ölçekli / kesirli boyutlu tahta dikdörtgeni
    const scaledScrolledRect = {
      left: 243.5,
      top: -64.25,
      width: 512.8,
      height: 512.8,
    };

    const sampleSquares = ['a8', 'h8', 'a1', 'h1', 'e4', 'd5', 'g2', 'b7'] as const;

    for (const orientation of ['w', 'b'] as const) {
      for (const sq of sampleSquares) {
        const center = getSquareCenterClientPoint(
          sq,
          scaledScrolledRect,
          orientation
        );
        const resolved = getSquareFromClientPoint(
          center.x,
          center.y,
          scaledScrolledRect,
          orientation
        );
        expect(resolved).toBe(sq);
      }
    }

    // Ters çevrilmiş tahtada sol-üst köşe h1, sağ-alt köşe a8 olmalıdır
    expect(
      getSquareFromClientPoint(
        scaledScrolledRect.left + 1,
        scaledScrolledRect.top + 1,
        scaledScrolledRect,
        'b'
      )
    ).toBe('h1');
    expect(
      getSquareFromClientPoint(
        scaledScrolledRect.left + scaledScrolledRect.width - 1,
        scaledScrolledRect.top + scaledScrolledRect.height - 1,
        scaledScrolledRect,
        'b'
      )
    ).toBe('a8');

    // Tahta dışı koordinatlar null dönmelidir
    expect(
      getSquareFromClientPoint(
        scaledScrolledRect.left - 1,
        scaledScrolledRect.top + 10,
        scaledScrolledRect,
        'w'
      )
    ).toBeNull();
  });

  it('sürüklenen taş imlecin tam merkezinde konumlanır ve animasyon hızlarını doğru çözer', () => {
    const rect = { left: 180, top: 90, width: 480, height: 480 };
    const ghost = getDraggedGhostGeometry(312, 244, rect);
    expect(ghost.centerX).toBe(312);
    expect(ghost.centerY).toBe(244);
    expect(ghost.width).toBeCloseTo(60 * 0.94, 4);
    expect(ghost.height).toBeCloseTo(60 * 0.94, 4);

    expect(getAnimationDurationMs('off')).toBe(0);
    expect(getAnimationDurationMs('fast')).toBe(95);
    expect(getAnimationDurationMs('normal')).toBe(170);
    expect(getAnimationDurationMs('normal', true)).toBe(0);
  });
});

describe('4. Chess.com Tarzı Ayarlar Kalıcılığı', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
    });
  });

  it('tüm tahta, taş stili, oynanış ve ses ayarlarını kalıcı saklar ve bozuk veriyi güvenli temizler', async () => {
    expect(loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS);

    const custom = {
      boardTheme: 'ocean' as const,
      pieceStyle: 'wood' as const,
      showCoordinates: false,
      showLegalMoves: false,
      highlightLastMove: false,
      animationSpeed: 'fast' as const,
      autoQueenPromotion: true,
      soundEnabled: false,
    };

    saveAppSettings(custom);
    expect(loadAppSettings()).toEqual(custom);

    // Kullanıcı profili ile senkronizasyon
    const reg = await registerUser({
      username: 'ayar_test',
      email: 'ayar@example.com',
      password: 'password123',
    });
    expect(reg.ok).toBe(true);
    if (reg.ok) {
      updateUserSettings(reg.user.id, custom);
      expect(getCurrentUser()?.settings?.pieceStyle).toBe('wood');
      expect(getCurrentUser()?.settings?.autoQueenPromotion).toBe(true);
    }

    // Bozuk JSON ve geçersiz alanlara karşı koruma
    window.localStorage.setItem(APP_SETTINGS_STORAGE_KEY, '{broken');
    expect(loadAppSettings().pieceStyle).toBe('neo');

    const sanitized = sanitizeAppSettings({
      boardTheme: 'invalid' as never,
      pieceStyle: 'invalid' as never,
      animationSpeed: 'turbo' as never,
      autoQueenPromotion: true,
    });
    expect(sanitized.boardTheme).toBe(DEFAULT_APP_SETTINGS.boardTheme);
    expect(sanitized.pieceStyle).toBe(DEFAULT_APP_SETTINGS.pieceStyle);
    expect(sanitized.animationSpeed).toBe(DEFAULT_APP_SETTINGS.animationSpeed);
    expect(sanitized.autoQueenPromotion).toBe(true);
  });
});

describe('5. Toplu Maç Analizi (2–1000 Maç, MultiPV 2, FEN Önbelleği, Durdurma)', () => {
  function makeStubEvaluator(options?: {
    cpForFen?: (fen: string) => number;
    onEval?: (fen: string, depth: number) => void;
    abortAfterEvals?: { count: number; controller: AbortController };
  }): {
    evaluator: BatchPositionEvaluator;
    initMultiPv: number[];
    evalCount: () => number;
    terminated: () => boolean;
  } {
    const initMultiPv: number[] = [];
    let calls = 0;
    let isTerminated = false;

    const evaluator: BatchPositionEvaluator = {
      async init(multipv) {
        initMultiPv.push(multipv);
      },
      async evaluatePosition(fen, depth, signal) {
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        calls++;
        options?.onEval?.(fen, depth);
        if (
          options?.abortAfterEvals &&
          calls >= options.abortAfterEvals.count
        ) {
          options.abortAfterEvals.controller.abort();
        }
        const cp = options?.cpForFen ? options.cpForFen(fen) : 15;
        const score = { type: 'cp' as const, value: cp };
        return {
          fen,
          depth,
          lines: [
            {
              multipv: 1,
              depth,
              score,
              bestMoveUci: 'e2e4',
              pv: ['e2e4'],
            },
            {
              multipv: 2,
              depth,
              score: { type: 'cp' as const, value: cp - 10 },
              bestMoveUci: 'd2d4',
              pv: ['d2d4'],
            },
          ],
          bestMoveUci: 'e2e4',
          score,
          winPercentWhite: scoreToWinPercentWhite(score),
        };
      },
      terminate() {
        isTerminated = true;
      },
    };

    return {
      evaluator,
      initMultiPv,
      evalCount: () => calls,
      terminated: () => isTerminated,
    };
  }

  const SAMPLE_GAMES: BatchGameInput[] = [
    {
      id: 'g1',
      pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6',
      playerColor: 'w',
      playerName: 'kerem',
      opponentName: 'rakipA',
      outcome: 'win',
      timeControlLabel: 'Rapid',
      playedAt: 1710000000000,
      source: 'chesscom',
    },
    {
      id: 'g2',
      pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Bc5',
      playerColor: 'w',
      playerName: 'kerem',
      opponentName: 'rakipB',
      outcome: 'draw',
      timeControlLabel: 'Rapid',
      playedAt: 1710001000000,
      source: 'chesscom',
    },
    {
      id: 'g3',
      pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6',
      playerColor: 'b',
      playerName: 'kerem',
      opponentName: 'rakipC',
      outcome: 'loss',
      timeControlLabel: 'Blitz',
      playedAt: 1710002000000,
      source: 'chesscom',
    },
  ];

  it('maç sayısı sınırlarını (2–1000), toplu derinlikleri (8 / 12) ve ETA biçimlendirmesini doğru uygular', () => {
    expect(BATCH_QUICK_COUNTS).toEqual([10, 25, 50, 100]);
    expect(DEFAULT_BATCH_REVIEW_DEPTH).toBe(8);
    expect(BATCH_REVIEW_DEPTHS.map((d) => d.depth)).toEqual([8, 12]);
    expect(BATCH_MULTIPV).toBe(2);
    expect(BRILLIANT_VERIFY_DEPTH).toBe(12);

    expect(clampBatchGameCount(0)).toBe(2);
    expect(clampBatchGameCount(1)).toBe(2);
    expect(clampBatchGameCount(42)).toBe(42);
    expect(clampBatchGameCount(5000)).toBe(1000);

    expect(formatEtaMs(null)).toBe('Hesaplanıyor...');
    expect(formatEtaMs(12_000)).toBe('~12 sn');
    expect(formatEtaMs(125_000)).toBe('~2 dk 5 sn');
  });

  it('MultiPV 2 kullanır, ortak FEN önbelleğini paylaşır, maçlar arasında yield eder ve yalnızca özet tutar', async () => {
    const stub = makeStubEvaluator();
    let yields = 0;

    const result = await runBatchGameReview({
      games: SAMPLE_GAMES,
      depth: 8,
      evaluator: stub.evaluator,
      yieldFn: async () => {
        yields++;
      },
    });

    expect(result.status).toBe('done');
    expect(result.depth).toBe(8);
    expect(stub.initMultiPv).toEqual([2]); // Toplu analizde Great/Brilliant için MultiPV 2
    expect(stub.terminated()).toBe(true);
    expect(result.analyzedGames).toBe(3);
    expect(yields).toBeGreaterThanOrEqual(3); // Her maç arasında nefes aldırıldı

    // 3 maç ortak 1. e4 e5 2. Nf3 Nc6 açılışını paylaştığı için yüksek FEN önbellek isabeti olmalı
    expect(result.cacheHits).toBeGreaterThanOrEqual(8);
    expect(stub.evalCount()).toBeLessThan(27);

    // RAM koruması: özet nesnelerinde ağır hamle/eval dizileri bulunmamalı
    for (const summary of result.summaries) {
      expect('moves' in summary).toBe(false);
      expect('evalBefore' in summary).toBe(false);
      expect(summary.pgn.length).toBeGreaterThan(0);
    }

    expect(result.aggregate.analyzedGames).toBe(3);
    expect(result.aggregate.wins).toBe(1);
    expect(result.aggregate.draws).toBe(1);
    expect(result.aggregate.losses).toBe(1);
    expect(result.aggregate.averageAccuracy).toBeGreaterThan(0);
    expect(result.aggregate.bestGames.length).toBe(3);
    expect(result.aggregate.worstGames.length).toBe(3);
  });

  it('toplu analizde MultiPV 2 ile Harika (Great !) tespitini ortak FEN önbelleği isabetlerinde dahi eksiksiz çalıştırır', async () => {
    // 4... Qh4+ (d8h4) tek yıkıcı hamle olan 2 maç (ikinci maç aynı pozisyonu önbellekten okur)
    const pgnA = '1. e4 e5 2. c4 Nf6 3. d4 Nxe4 4. f3 Qh4+ 5. g3 Qe7';
    const pgnB = '1. e4 e5 2. c4 Nf6 3. d4 Nxe4 4. f3 Qh4+ 5. Ke2 Qf2+';
    const parsedA = parsePgnGame(pgnA)!;
    const greatMoveBeforeKey = normalizeFenCacheKey(parsedA.moves[7].fenBefore); // 4... Qh4+ öncesi
    const greatMoveAfterKey = normalizeFenCacheKey(parsedA.moves[7].fenAfter);

    const initMultiPv: number[] = [];
    const evaluator: BatchPositionEvaluator = {
      async init(multipv) {
        initMultiPv.push(multipv);
      },
      async evaluatePosition(fen, depth) {
        const key = normalizeFenCacheKey(fen);
        if (key === greatMoveBeforeKey) {
          const score = { type: 'cp' as const, value: -474 };
          return {
            fen,
            depth,
            lines: [
              { multipv: 1, depth, score, bestMoveUci: 'd8h4', pv: ['d8h4', 'g2g3'] },
              {
                multipv: 2,
                depth,
                score: { type: 'cp', value: -177 },
                bestMoveUci: 'f8b4',
                pv: ['f8b4', 'b1d2'],
              },
            ],
            bestMoveUci: 'd8h4',
            score,
            winPercentWhite: scoreToWinPercentWhite(score),
          };
        }
        if (key === greatMoveAfterKey) {
          const score = { type: 'cp' as const, value: -450 };
          return {
            fen,
            depth,
            lines: [
              { multipv: 1, depth, score, bestMoveUci: 'g2g3', pv: ['g2g3'] },
              { multipv: 2, depth, score: { type: 'cp', value: -700 }, bestMoveUci: 'e1e2', pv: ['e1e2'] },
            ],
            bestMoveUci: 'g2g3',
            score,
            winPercentWhite: scoreToWinPercentWhite(score),
          };
        }
        const neutral = { type: 'cp' as const, value: 0 };
        return {
          fen,
          depth,
          lines: [
            { multipv: 1, depth, score: neutral, bestMoveUci: 'e2e4', pv: ['e2e4'] },
            { multipv: 2, depth, score: neutral, bestMoveUci: 'd2d4', pv: ['d2d4'] },
          ],
          bestMoveUci: 'e2e4',
          score: neutral,
          winPercentWhite: 50,
        };
      },
      terminate() {},
    };

    const result = await runBatchGameReview({
      games: [
        {
          id: 'great-1',
          pgn: pgnA,
          playerColor: 'b',
          playerName: 'kerem',
          opponentName: 'r1',
          outcome: 'win',
          timeControlLabel: 'Rapid',
          playedAt: 1710000000000,
          source: 'chesscom',
        },
        {
          id: 'great-2',
          pgn: pgnB,
          playerColor: 'b',
          playerName: 'kerem',
          opponentName: 'r2',
          outcome: 'win',
          timeControlLabel: 'Rapid',
          playedAt: 1710001000000,
          source: 'chesscom',
        },
      ],
      depth: 8,
      evaluator,
      yieldFn: async () => {},
    });

    expect(initMultiPv).toEqual([2]);
    // 2. maç 4... Qh4+ öncesi FEN'i önbellekten okuduğu halde her iki maçta da Great (!) tespit edilmeli
    expect(result.cacheHits).toBeGreaterThanOrEqual(8);
    expect(result.summaries[0].counts.great).toBe(1);
    expect(result.summaries[1].counts.great).toBe(1);
    expect(result.aggregate.totalCounts.great).toBe(2);
  });

  it('Hızlı (8) toplu analizde sığ feda adaylarını depth 12 ile doğrular: sahte fedayı eler, gerçek 5... Nxg3 fedasını korur', async () => {
    // Maç 1: Yunan Hediyesi benzeri sahte feda (depth 8 +150 sanıyor, depth 12 -350 çürütmesini buluyor)
    const fakeSacPgn =
      '[SetUp "1"]\n[FEN "r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8"]\n\n8. Bxh7+ Kxh7';
    // Maç 2: Gerçek 5... Nxg3 (Brilliant) + 4... Qh4+ (Great) regresyon oyunu
    const realSacPgn =
      '1. e4 e5 2. c4 Nf6 3. d4 Nxe4 4. f3 Qh4+ 5. g3 Nxg3 6. Nh3 Nxh1+ 7. Nf2 Bb4+ 8. Nc3 Qxf2#';

    const fakeParsed = parsePgnGame(fakeSacPgn)!;
    const fakeBeforeKey = normalizeFenCacheKey(fakeParsed.moves[0].fenBefore);
    const fakeAfterKey = normalizeFenCacheKey(fakeParsed.moves[0].fenAfter);

    const realParsed = parsePgnGame(realSacPgn)!;
    const qh4BeforeKey = normalizeFenCacheKey(realParsed.moves[7].fenBefore);
    const qh4AfterKey = normalizeFenCacheKey(realParsed.moves[7].fenAfter);
    const nxg3BeforeKey = normalizeFenCacheKey(realParsed.moves[9].fenBefore);
    const nxg3AfterKey = normalizeFenCacheKey(realParsed.moves[9].fenAfter);

    const verifiedCalls: Array<{ key: string; depth: number }> = [];

    const makeTwoLineEval = (
      fen: string,
      depth: number,
      s1: number,
      m1: string,
      s2: number,
      m2: string
    ): PositionEval => ({
      fen,
      depth,
      lines: [
        { multipv: 1, depth, score: { type: 'cp', value: s1 }, bestMoveUci: m1, pv: [m1] },
        { multipv: 2, depth, score: { type: 'cp', value: s2 }, bestMoveUci: m2, pv: [m2] },
      ],
      bestMoveUci: m1,
      score: { type: 'cp', value: s1 },
      winPercentWhite: scoreToWinPercentWhite({ type: 'cp', value: s1 }),
    });

    const evaluator: BatchPositionEvaluator = {
      async init() {},
      async evaluatePosition(fen, depth) {
        const key = normalizeFenCacheKey(fen);
        if (depth === BRILLIANT_VERIFY_DEPTH) {
          verifiedCalls.push({ key, depth });
        }

        // Sahte feda: depth 8'de harika (+150 vs +10) görünür, depth 12'de çürütülür (-350)!
        if (key === fakeBeforeKey) {
          return depth >= BRILLIANT_VERIFY_DEPTH
            ? makeTwoLineEval(fen, depth, 50, 'f1e1', 30, 'b1d2')
            : makeTwoLineEval(fen, depth, 150, 'd3h7', 10, 'f1e1');
        }
        if (key === fakeAfterKey) {
          return depth >= BRILLIANT_VERIFY_DEPTH
            ? makeTwoLineEval(fen, depth, -350, 'g8h7', -320, 'g8h8')
            : makeTwoLineEval(fen, depth, 150, 'g8h7', 120, 'g8h8');
        }

        // Gerçek 4... Qh4+ (Great) ve 5... Nxg3 (Brilliant)
        if (key === qh4BeforeKey) {
          return makeTwoLineEval(fen, depth, -474, 'd8h4', -177, 'f8b4');
        }
        if (key === qh4AfterKey) {
          return makeTwoLineEval(fen, depth, -400, 'g2g3', -694, 'e1e2');
        }
        if (key === nxg3BeforeKey) {
          return makeTwoLineEval(fen, depth, -406, 'e4g3', -366, 'f8b4');
        }
        if (key === nxg3AfterKey) {
          return makeTwoLineEval(fen, depth, -396, 'h2g3', -567, 'c1g5');
        }

        return makeTwoLineEval(fen, depth, 0, 'e2e4', 0, 'd2d4');
      },
      terminate() {},
    };

    const result = await runBatchGameReview({
      games: [
        {
          id: 'fake-sac',
          pgn: fakeSacPgn,
          playerColor: 'w',
          playerName: 'kerem',
          opponentName: 'r1',
          outcome: 'loss',
          timeControlLabel: 'Blitz',
          playedAt: 1710000000000,
          source: 'pgn',
        },
        {
          id: 'real-sac',
          pgn: realSacPgn,
          playerColor: 'b',
          playerName: 'kerem',
          opponentName: 'r2',
          outcome: 'win',
          timeControlLabel: 'Blitz',
          playedAt: 1710001000000,
          source: 'pgn',
        },
      ],
      depth: 8,
      evaluator,
      yieldFn: async () => {},
    });

    // Her iki feda adayı da depth 12 ile doğrulanmış olmalı
    expect(verifiedCalls.some((c) => c.key === fakeBeforeKey && c.depth === 12)).toBe(true);
    expect(verifiedCalls.some((c) => c.key === nxg3BeforeKey && c.depth === 12)).toBe(true);

    // Maç 1: Sahte feda depth 12 doğrulamasında yakalanıp Blunder oldu (0 Brilliant)
    expect(result.summaries[0].counts.brilliant).toBe(0);
    expect(result.summaries[0].counts.blunder).toBe(1);

    // Maç 2: Gerçek 5... Nxg3 depth 12 ile onaylandı (1 Brilliant) + 4... Qh4+ (1 Great)
    expect(result.summaries[1].counts.brilliant).toBe(1);
    expect(result.summaries[1].counts.great).toBe(1);
  });

  it('işlem yarıda durdurulduğunda (AbortSignal) o ana kadar tamamlanan maçların toplu karnesini döner', async () => {
    const controller = new AbortController();
    // 1. maç 9 konum -> 1. maç bitip 2. maç başlarken iptal tetikle
    const stub = makeStubEvaluator({
      abortAfterEvals: { count: 10, controller },
    });

    const result = await runBatchGameReview({
      games: SAMPLE_GAMES,
      depth: 8,
      signal: controller.signal,
      evaluator: stub.evaluator,
      yieldFn: async () => {},
    });

    expect(result.status).toBe('stopped');
    expect(result.analyzedGames).toBe(1);
    expect(result.summaries).toHaveLength(1);
    expect(result.summaries[0].id).toBe('g1');
    expect(result.aggregate.analyzedGames).toBe(1);
    expect(result.aggregate.wins).toBe(1);
    expect(stub.terminated()).toBe(true);
  });

  it('ortak FEN önbelleği üst boyut sınırına uyar, MultiPV 1+2 satırlarını kompakt saklar ve computeBatchAggregate sıralamasını doğru üretir', () => {
    const cache = new SharedBatchFenCache(100);
    for (let i = 0; i < 130; i++) {
      const fakeEval: PositionEval = {
        fen: `fen_${i} w - - 0 1`,
        depth: 8,
        lines: [
          {
            multipv: 1,
            depth: 8,
            score: { type: 'cp', value: i },
            bestMoveUci: 'e2e4',
            pv: ['e2e4', 'e7e5', 'g1f3'],
          },
          {
            multipv: 2,
            depth: 8,
            score: { type: 'cp', value: i - 40 },
            bestMoveUci: 'd2d4',
            pv: ['d2d4', 'd7d5', 'c2c4'],
          },
        ],
        bestMoveUci: 'e2e4',
        score: { type: 'cp', value: i },
        winPercentWhite: 50,
      };
      cache.set(`fen_${i} w - - 0 1`, fakeEval);
    }
    expect(cache.size).toBe(100);
    const cachedSample = cache.get('fen_129 w - - 0 1');
    expect(cachedSample?.lines).toHaveLength(2);
    expect(cachedSample?.lines[0].pv).toEqual(['e2e4']);
    expect(cachedSample?.lines[1].pv).toEqual(['d2d4']);
    expect(cachedSample?.lines[1].score).toEqual({ type: 'cp', value: 89 });

    const emptyCounts = {
      book: 0,
      brilliant: 0,
      great: 0,
      best: 0,
      good: 0,
      inaccuracy: 0,
      mistake: 0,
      blunder: 0,
    };

    const agg = computeBatchAggregate([
      {
        id: 'low',
        gameIndex: 0,
        playerColor: 'w',
        playerName: 'p',
        opponentName: 'a',
        outcome: 'loss',
        timeControlLabel: 'Blitz',
        playedAt: 1,
        movesCount: 20,
        playerAccuracy: 52.0,
        opponentAccuracy: 88.0,
        counts: { ...emptyCounts, blunder: 3, mistake: 2 },
        pgn: '1. e4 e5',
        source: 'chesscom',
      },
      {
        id: 'high',
        gameIndex: 1,
        playerColor: 'b',
        playerName: 'p',
        opponentName: 'b',
        outcome: 'win',
        timeControlLabel: 'Blitz',
        playedAt: 2,
        movesCount: 24,
        playerAccuracy: 94.0,
        opponentAccuracy: 70.0,
        counts: { ...emptyCounts, brilliant: 1, great: 2 },
        pgn: '1. d4 d5',
        source: 'chesscom',
      },
    ]);

    expect(agg.averageAccuracy).toBe(73.0);
    expect(agg.totalCounts.brilliant).toBe(1);
    expect(agg.totalCounts.great).toBe(2);
    expect(agg.totalCounts.mistake).toBe(2);
    expect(agg.totalCounts.blunder).toBe(3);
    expect(agg.bestGames[0].id).toBe('high');
    expect(agg.worstGames[0].id).toBe('low');
  });

  it('fetchRecentChessComGames birden fazla aylık arşivden standart satranç maçlarını sırayla toplar', async () => {
    clearChessComApiCache();
    const mockFetch = vi.fn(async (url: string) => {
      if (url.endsWith('/2025/02')) {
        return new Response(
          JSON.stringify({
            games: [
              {
                url: 'https://chess.com/game/1',
                pgn: '1. e4 e5',
                time_control: '600',
                time_class: 'rapid',
                end_time: 200,
                rated: true,
                rules: 'chess',
                white: { username: 'tester', rating: 1500, result: 'win' },
                black: { username: 'opp1', rating: 1490, result: 'resigned' },
              },
              {
                url: 'https://chess.com/game/variant',
                pgn: '1. e4 e5',
                time_control: '600',
                time_class: 'rapid',
                end_time: 190,
                rated: true,
                rules: 'chess960',
                white: { username: 'tester', rating: 1500, result: 'win' },
                black: { username: 'opp2', rating: 1490, result: 'resigned' },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          games: [
            {
              url: 'https://chess.com/game/2',
              pgn: '1. d4 d5',
              time_control: '600',
              time_class: 'rapid',
              end_time: 150,
              rated: true,
              rules: 'chess',
              white: { username: 'opp3', rating: 1480, result: 'checkmated' },
              black: { username: 'tester', rating: 1510, result: 'win' },
            },
            {
              url: 'https://chess.com/game/3',
              pgn: '1. c4 e5',
              time_control: '180',
              time_class: 'blitz',
              end_time: 140,
              rated: true,
              rules: 'chess',
              white: { username: 'tester', rating: 1400, result: 'win' },
              black: { username: 'opp4', rating: 1400, result: 'resigned' },
            },
          ],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const games = await fetchRecentChessComGames('tester', 2, {
      archives: [
        { url: 'https://api.chess.com/pub/player/tester/games/2025/02', year: 2025, month: 2, label: 'Şubat 2025' },
        { url: 'https://api.chess.com/pub/player/tester/games/2025/01', year: 2025, month: 1, label: 'Ocak 2025' },
      ],
      timeClassFilter: 'rapid',
      fetchImpl: mockFetch,
    });

    expect(games).toHaveLength(2);
    expect(games.map((g) => g.id)).toEqual([
      'https://chess.com/game/1',
      'https://chess.com/game/2',
    ]);
  });
});
