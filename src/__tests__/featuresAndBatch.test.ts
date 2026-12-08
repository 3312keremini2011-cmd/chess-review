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
  runGameReview,
  SINGLE_REVIEW_DEPTHS,
} from '../engine/gameReview';
import {
  BATCH_MULTIPV,
  BATCH_QUICK_COUNTS,
  BATCH_REVIEW_DEPTHS,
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

describe('5. Toplu Maç Analizi (2–1000 Maç, MultiPV 1, FEN Önbelleği, Durdurma)', () => {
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
    expect(BATCH_MULTIPV).toBe(1);

    expect(clampBatchGameCount(0)).toBe(2);
    expect(clampBatchGameCount(1)).toBe(2);
    expect(clampBatchGameCount(42)).toBe(42);
    expect(clampBatchGameCount(5000)).toBe(1000);

    expect(formatEtaMs(null)).toBe('Hesaplanıyor...');
    expect(formatEtaMs(12_000)).toBe('~12 sn');
    expect(formatEtaMs(125_000)).toBe('~2 dk 5 sn');
  });

  it('MultiPV 1 kullanır, ortak FEN önbelleğini paylaşır, maçlar arasında yield eder ve yalnızca özet tutar', async () => {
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
    expect(stub.initMultiPv).toEqual([1]); // Toplu analizde kesinlikle MultiPV 1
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

  it('ortak FEN önbelleği üst boyut sınırına uyar ve computeBatchAggregate en iyi/en kötü sıralamasını doğru üretir', () => {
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
        ],
        bestMoveUci: 'e2e4',
        score: { type: 'cp', value: i },
        winPercentWhite: 50,
      };
      cache.set(`fen_${i} w - - 0 1`, fakeEval);
    }
    expect(cache.size).toBe(100);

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
