import { afterEach, describe, expect, it, vi } from 'vitest';
import { START_FEN } from '../core/chessRules';
import {
  buildGoCommand,
  buildPositionCommand,
  parseBestMoveLine,
  parseInfoLine,
  StockfishClient,
} from '../engine/stockfishClient';
import {
  computeSafeHashMb,
  computeSafeThreadCount,
  detectDeviceEngineCapabilities,
  formatDemonTelemetryBadge,
  resolveDemonRuntimeConfig,
} from '../engine/engineCapabilities';
import { BotEngineController } from '../engine/botPlayer';

class MockMultiThreadWorker {
  static instances: MockMultiThreadWorker[] = [];
  static failOnUrls = new Set<string>();
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  sent: string[] = [];
  terminated = false;
  url: string;
  ponderActive = false;

  constructor(url: string) {
    this.url = url;
    MockMultiThreadWorker.instances.push(this);
  }

  postMessage(cmd: string): void {
    this.sent.push(cmd);

    if (cmd === 'uci') {
      queueMicrotask(() => {
        if (MockMultiThreadWorker.failOnUrls.has(this.url)) {
          this.onerror?.({ message: 'Mock worker init error' } as ErrorEvent);
          return;
        }
        this.emit('uciok');
      });
      return;
    }

    if (cmd === 'isready') {
      queueMicrotask(() => this.emit('readyok'));
      return;
    }

    if (cmd.startsWith('go ponder')) {
      this.ponderActive = true;
      queueMicrotask(() => {
        this.emit('info depth 18 multipv 1 score cp 45 nps 850000 pv g1f3 b8c6');
      });
      return;
    }

    if (cmd === 'ponderhit') {
      this.ponderActive = false;
      queueMicrotask(() => {
        this.emit('info depth 20 multipv 1 score cp 55 nps 920000 pv g1f3 b8c6');
        this.emit('bestmove g1f3 ponder b8c6');
      });
      return;
    }

    if (cmd === 'stop') {
      if (this.ponderActive) {
        this.ponderActive = false;
        queueMicrotask(() => this.emit('bestmove g1f3 ponder b8c6'));
      }
      return;
    }

    if (cmd.startsWith('go ')) {
      queueMicrotask(() => {
        this.emit('info depth 21 multipv 1 score cp 38 nps 1240000 pv e7e5 g1f3');
        this.emit('bestmove e7e5 ponder g1f3');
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
  MockMultiThreadWorker.instances = [];
  MockMultiThreadWorker.failOnUrls.clear();
  vi.unstubAllGlobals();
});

describe('Stockfish 19 İstemci Komut Üretimi & Ayrıştırma (stockfishClient.ts)', () => {
  it('position startpos moves ve position fen moves komutlarını doğru üretir', () => {
    expect(buildPositionCommand(START_FEN, [])).toBe('position startpos');
    expect(buildPositionCommand(START_FEN, ['e2e4', 'e7e5', 'g1f3'])).toBe(
      'position startpos moves e2e4 e7e5 g1f3'
    );

    const customFen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(buildPositionCommand(customFen, [])).toBe(`position fen ${customFen}`);
    expect(buildPositionCommand(customFen, ['e1g1', 'e8c8'])).toBe(
      `position fen ${customFen} moves e1g1 e8c8`
    );
  });

  it('go depth, go movetime ve go wtime/btime/winc/binc komutlarını doğru üretir', () => {
    expect(buildGoCommand({ mode: 'depth', depth: 18 })).toBe('go depth 18');
    expect(buildGoCommand({ mode: 'movetime', movetimeMs: 2200 })).toBe(
      'go movetime 2200'
    );
    expect(
      buildGoCommand({
        mode: 'clock',
        wtimeMs: 59000,
        btimeMs: 58400,
        wincMs: 1000,
        bincMs: 1000,
      })
    ).toBe('go wtime 59000 btime 58400 winc 1000 binc 1000');

    expect(buildGoCommand({ mode: 'movetime', movetimeMs: 1500 }, true)).toBe(
      'go ponder movetime 1500'
    );
  });

  it('bestmove ... ponder ... ve info ... nps ... satırlarını doğru ayrıştırır', () => {
    expect(parseBestMoveLine('bestmove e2e4 ponder e7e5')).toEqual({
      bestMoveUci: 'e2e4',
      ponderMoveUci: 'e7e5',
    });
    expect(parseBestMoveLine('bestmove g1f3')).toEqual({
      bestMoveUci: 'g1f3',
    });
    expect(parseBestMoveLine('bestmove (none)')).toEqual({
      bestMoveUci: '',
    });

    const parsedInfo = parseInfoLine(
      'info depth 22 seldepth 31 multipv 1 score cp -145 nodes 2100000 nps 1350000 pv d7d5 e4d5',
      'b'
    );
    expect(parsedInfo).toEqual({
      depth: 22,
      multipv: 1,
      score: { type: 'cp', value: 145 }, // Siyah perspektifinden Beyaz perspektifine çevrildi
      pv: ['d7d5', 'e4d5'],
      nps: 1350000,
    });
  });

  it('StockfishClient çoklu çekirdek seçenekleri, tam geçmiş, ponderHit ve newGame komutlarını doğru yürütür', async () => {
    vi.stubGlobal('Worker', MockMultiThreadWorker);

    const client = new StockfishClient();
    await client.init({
      workerUrl: '/engine/stockfish-19-lite.js',
      multiThreaded: true,
      multipv: 1,
      threads: 6,
      hashMb: 256,
      ponder: true,
      moveOverheadMs: 40,
    });

    const w = MockMultiThreadWorker.instances[0];
    expect(w.url).toBe('/engine/stockfish-19-lite.js');
    expect(w.sent).toContain('setoption name Threads value 6');
    expect(w.sent).toContain('setoption name Hash value 256');
    expect(w.sent).toContain('setoption name Ponder value true');
    expect(w.sent).toContain('setoption name Move Overhead value 40');

    const infos: number[] = [];
    const res = await client.evaluateWithHistory({
      startFen: START_FEN,
      uciMoves: ['e2e4'],
      search: {
        mode: 'clock',
        wtimeMs: 180_000,
        btimeMs: 180_000,
        wincMs: 2000,
        bincMs: 2000,
      },
      onInfo: (info) => infos.push(info.depth),
    });

    expect(w.sent).toContain('position startpos moves e2e4');
    expect(w.sent).toContain('go wtime 180000 btime 180000 winc 2000 binc 2000');
    expect(res.bestMoveUci).toBe('e7e5');
    expect(res.ponderMoveUci).toBe('g1f3');
    expect(res.nps).toBe(1240000);
    expect(infos).toContain(21);

    // Arka plan ponder başlat ve ponderHit ile devam et
    const started = await client.startPonder({
      startFen: START_FEN,
      uciMoves: ['e2e4', 'e7e5'],
      ponderMoveUci: 'g1f3',
    });
    expect(started).toBe(true);
    expect(w.sent).toContain('position startpos moves e2e4 e7e5 g1f3');
    expect(w.sent).toContain('go ponder');

    const hitRes = await client.ponderHit({ mode: 'movetime', movetimeMs: 1500 });
    expect(w.sent).toContain('ponderhit');
    expect(hitRes).not.toBeNull();
    expect(hitRes!.bestMoveUci).toBe('g1f3');
    expect(hitRes!.ponderMoveUci).toBe('b8c6');

    await client.newGame();
    expect(w.sent.filter((c) => c === 'ucinewgame').length).toBeGreaterThanOrEqual(2);

    client.terminate();
    expect(w.terminated).toBe(true);
  });
});

describe('Device Capabilities & 200 Elo Demon Runtime Resolution (engineCapabilities.ts)', () => {
  it('selects lite-single when crossOriginIsolated is false and lite-multi when true', () => {
    const isolatedCap = detectDeviceEngineCapabilities({
      crossOriginIsolated: true,
      sharedArrayBuffer: true,
      isRestrictedWebView: false,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
      isMobile: false,
    });
    const multiCfg = resolveDemonRuntimeConfig(isolatedCap);
    expect(multiCfg.variant).toBe('lite-multi');
    expect(multiCfg.workerUrl).toBe('/engine/stockfish-19-lite.js');
    expect(multiCfg.multiThreaded).toBe(true);
    expect(multiCfg.threads).toBe(6);
    expect(multiCfg.hashMb).toBe(256);
    expect(multiCfg.ponder).toBe(true);
    expect(formatDemonTelemetryBadge(multiCfg)).toBe(
      'SF19 · 6 cores · 256 MB'
    );

    const fallbackCap = detectDeviceEngineCapabilities({
      crossOriginIsolated: false,
      sharedArrayBuffer: false,
      isRestrictedWebView: false,
      hardwareConcurrency: 8,
      deviceMemoryGb: 16,
      isMobile: false,
    });
    const singleCfg = resolveDemonRuntimeConfig(fallbackCap);
    expect(singleCfg.variant).toBe('lite-single');
    expect(singleCfg.workerUrl).toBe('/engine/stockfish-19-lite-single.js');
    expect(singleCfg.multiThreaded).toBe(false);
    expect(singleCfg.threads).toBe(1);
    expect(singleCfg.hashMb).toBeLessThanOrEqual(128);
    expect(singleCfg.ponder).toBe(false);
    expect(formatDemonTelemetryBadge(singleCfg)).toBe(
      'SF19 · Single-thread'
    );

    // Restricted mobile WebView (Instagram/TikTok) always falls back to lite-single
    const webViewCap = detectDeviceEngineCapabilities({
      crossOriginIsolated: true,
      sharedArrayBuffer: true,
      isRestrictedWebView: true,
      hardwareConcurrency: 8,
      deviceMemoryGb: 8,
      isMobile: true,
    });
    expect(resolveDemonRuntimeConfig(webViewCap).variant).toBe('lite-single');
  });

  it('düşük RAM ve mobil cihazlarda Hash değerini sınırlar ve ana UI için en az 1 çekirdek boş bırakır', () => {
    expect(computeSafeHashMb(16, false)).toBe(256);
    expect(computeSafeHashMb(8, false)).toBe(256);
    expect(computeSafeHashMb(4, false)).toBe(128);
    expect(computeSafeHashMb(2, false)).toBe(64);
    expect(computeSafeHashMb(null, false)).toBe(64);
    expect(computeSafeHashMb(12, true)).toBe(64); // Mobilde OOM koruması

    expect(computeSafeThreadCount(1, false)).toBe(1);
    expect(computeSafeThreadCount(2, false)).toBe(1);
    expect(computeSafeThreadCount(4, false)).toBe(3);
    expect(computeSafeThreadCount(8, false)).toBe(6);
    expect(computeSafeThreadCount(16, false)).toBe(8);
    expect(computeSafeThreadCount(8, true)).toBe(4);
  });

  it('BotEngineController lite-multi yükleme hatasında otomatik lite-single yedeğine düşer ve çıkarken workerı kapatır', async () => {
    vi.stubGlobal('Worker', MockMultiThreadWorker);
    vi.stubGlobal('self', { crossOriginIsolated: true });
    vi.stubGlobal('SharedArrayBuffer', ArrayBuffer);
    MockMultiThreadWorker.failOnUrls.add('/engine/stockfish-19-lite.js');

    const ctrl = new BotEngineController();
    const res = await ctrl.selectDemonBotMove({
      startFen: START_FEN,
      fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      uciMoves: ['e2e4'],
      historyFens: [
        START_FEN,
        'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
      ],
      nextPly: 2,
      botColor: 'b',
      playStyle: 'ruthless',
      clocks: null,
      incrementMs: 0,
      prevBotEvalCp: null,
      catAndMouseStreak: 0,
      skipDelay: true,
    });

    expect(res).not.toBeNull();
    expect(res!.runtimeConfig.variant).toBe('lite-single');
    expect(res!.attempt).toEqual({ from: 'e7', to: 'e5', promotion: undefined });

    await ctrl.resetAndTerminate();
    const lastWorker =
      MockMultiThreadWorker.instances[MockMultiThreadWorker.instances.length - 1];
    expect(lastWorker.terminated).toBe(true);
  });
});
