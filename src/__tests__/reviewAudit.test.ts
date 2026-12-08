import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Square } from 'chess.js';
import type { PieceColor, PromotionPiece, RecordedMove } from '../types/chess';
import type {
  EvalScore,
  MoveClassification,
  PositionEval,
  PvLine,
  ReviewedMove,
} from '../types/review';
import { applyMove, pgnToRecordedMoves, START_FEN } from '../core/chessRules';
import {
  classifyMove,
  computeSideStats,
  formatEvalLabel,
  isGenuinePieceSacrifice,
  moveAccuracyFromWinLoss,
  scoreToWinPercentWhite,
} from '../engine/classification';
import {
  evaluateTerminalPosition,
  normalizeFenCacheKey,
  runGameReview,
} from '../engine/gameReview';
import { isBookPosition } from '../engine/openingBook';
import {
  parseInfoLine,
  selectConsistentPvLines,
  StockfishClient,
} from '../engine/stockfishClient';

function makeEval(
  fen: string,
  score: EvalScore,
  bestMoveUci: string,
  secondScore?: EvalScore,
  secondMoveUci = 'a1a1',
  depth = 12
): PositionEval {
  const lines: PvLine[] = bestMoveUci
    ? [{ multipv: 1, depth, score, bestMoveUci, pv: [bestMoveUci] }]
    : [];
  if (secondScore && secondMoveUci) {
    lines.push({
      multipv: 2,
      depth,
      score: secondScore,
      bestMoveUci: secondMoveUci,
      pv: [secondMoveUci],
    });
  }
  return {
    fen,
    depth,
    lines,
    bestMoveUci,
    score,
    winPercentWhite: scoreToWinPercentWhite(score),
  };
}

/**
 * Tahtayı, hamleyi ve skorları Beyaz ↔ Siyah ekseninde birebir aynalar (Renk Simetrisi testi için).
 */
function mirrorSquare(sq: string): Square {
  const file = sq[0];
  const rank = String(9 - Number(sq[1]));
  return `${file}${rank}` as Square;
}

function mirrorUci(uci: string): string {
  if (!uci || uci.length < 4) return uci;
  const from = mirrorSquare(uci.slice(0, 2));
  const to = mirrorSquare(uci.slice(2, 4));
  return `${from}${to}${uci.slice(4)}`;
}

function swapCase(ch: string): string {
  if (ch >= 'A' && ch <= 'Z') return ch.toLowerCase();
  if (ch >= 'a' && ch <= 'z') return ch.toUpperCase();
  return ch;
}

function mirrorFen(fen: string): string {
  const [board, turn, castling, ep, half, full] = fen.split(' ');
  const mirroredBoard = board
    .split('/')
    .reverse()
    .map((row) =>
      row
        .split('')
        .map((ch) => swapCase(ch))
        .join('')
    )
    .join('/');
  const mirroredTurn = turn === 'w' ? 'b' : 'w';
  const mirroredCastling =
    castling === '-'
      ? '-'
      : castling
          .split('')
          .map((ch) => swapCase(ch))
          .sort((a, b) => {
            const order = 'KQkq';
            return order.indexOf(a) - order.indexOf(b);
          })
          .join('');
  const mirroredEp = ep === '-' ? '-' : mirrorSquare(ep);
  return `${mirroredBoard} ${mirroredTurn} ${mirroredCastling} ${mirroredEp} ${half} ${full}`;
}

function mirrorScore(score: EvalScore): EvalScore {
  const val = -score.value;
  return { type: score.type, value: val === 0 ? 0 : val };
}

function mirrorEval(ev: PositionEval): PositionEval {
  const mScore = mirrorScore(ev.score);
  return {
    fen: mirrorFen(ev.fen),
    depth: ev.depth,
    lines: ev.lines.map((l) => ({
      ...l,
      score: mirrorScore(l.score),
      bestMoveUci: mirrorUci(l.bestMoveUci),
      pv: l.pv.map(mirrorUci),
    })),
    bestMoveUci: mirrorUci(ev.bestMoveUci),
    score: mScore,
    winPercentWhite: scoreToWinPercentWhite(mScore),
  };
}

const BADGE_RANK: Record<Exclude<MoveClassification, 'book'>, number> = {
  blunder: 1,
  mistake: 2,
  inaccuracy: 3,
  good: 4,
  best: 5,
  great: 6,
  brilliant: 7,
};

class MockWorker {
  static instances: MockWorker[] = [];
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  sent: string[] = [];
  terminated = false;
  handler: (cmd: string, worker: MockWorker) => void;

  constructor(_url: string, handler?: (cmd: string, worker: MockWorker) => void) {
    this.handler = handler ?? (() => undefined);
    MockWorker.instances.push(this);
  }

  postMessage(cmd: string): void {
    this.sent.push(cmd);
    this.handler(cmd, this);
  }

  emit(line: string): void {
    this.onmessage?.({ data: line } as MessageEvent<unknown>);
  }

  emitError(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }

  terminate(): void {
    this.terminated = true;
  }
}

afterEach(() => {
  MockWorker.instances = [];
  vi.unstubAllGlobals();
});

describe('1. Stockfish UCI ayrıştırma, MultiPV tutarlılığı ve istemci güvenilirliği', () => {
  it('upperbound/lowerbound, terminal mate 0 ve terminal pat (depth 0 cp 0) satırlarını doğru işler', () => {
    expect(
      parseInfoLine('info depth 12 multipv 1 score cp 90 upperbound pv e2e4', 'w')
    ).toBeNull();
    expect(
      parseInfoLine('info depth 12 multipv 1 score mate 2 lowerbound pv d1h5', 'w')
    ).toBeNull();

    // Terminal checkmate (both turns)
    expect(parseInfoLine('info depth 0 score mate 0', 'w')).toEqual({
      depth: 0,
      multipv: 1,
      score: { type: 'mate', value: -1 },
      pv: [],
    });
    expect(parseInfoLine('info depth 0 score mate 0', 'b')).toEqual({
      depth: 0,
      multipv: 1,
      score: { type: 'mate', value: 1 },
      pv: [],
    });

    // Terminal stalemate (no pv, depth 0 cp 0)
    expect(parseInfoLine('info depth 0 score cp 0', 'b')).toEqual({
      depth: 0,
      multipv: 1,
      score: { type: 'cp', value: 0 },
      pv: [],
    });
  });

  it('selectConsistentPvLines derinlik kaymasını filtreler, yinelenen hamleleri eler ve bestmove skorunu hizalar', () => {
    const byDepth = new Map<number, Map<number, PvLine>>();

    // Depth 11 has PV1=e2e4 and PV2=d2d4
    byDepth.set(
      11,
      new Map([
        [1, { multipv: 1, depth: 11, score: { type: 'cp', value: 40 }, bestMoveUci: 'e2e4', pv: ['e2e4'] }],
        [2, { multipv: 2, depth: 11, score: { type: 'cp', value: -200 }, bestMoveUci: 'd2d4', pv: ['d2d4'] }],
      ])
    );
    // Depth 12 ONLY finished PV1=d2d4 (PV2 not emitted yet) -> must NOT mix depth 11 PV2!
    byDepth.set(
      12,
      new Map([
        [1, { multipv: 1, depth: 12, score: { type: 'cp', value: 55 }, bestMoveUci: 'd2d4', pv: ['d2d4'] }],
      ])
    );

    const singleDepth = selectConsistentPvLines(byDepth, 'd2d4');
    expect(singleDepth.lines).toHaveLength(1);
    expect(singleDepth.primaryLine?.depth).toBe(12);
    expect(singleDepth.primaryLine?.score).toEqual({ type: 'cp', value: 55 });

    // Depth 12 has both PV1 & PV2, and Stockfish bestmove points to PV2 -> promotes PV2 cleanly
    byDepth.get(12)!.set(2, {
      multipv: 2,
      depth: 12,
      score: { type: 'cp', value: 60 },
      bestMoveUci: 'g1f3',
      pv: ['g1f3'],
    });
    // Duplicate move entry in multipv 3 must be deduplicated
    byDepth.get(12)!.set(3, {
      multipv: 3,
      depth: 12,
      score: { type: 'cp', value: 10 },
      bestMoveUci: 'g1f3',
      pv: ['g1f3'],
    });

    const promoted = selectConsistentPvLines(byDepth, 'g1f3');
    expect(promoted.lines).toHaveLength(2);
    expect(promoted.primaryLine?.bestMoveUci).toBe('g1f3');
    expect(promoted.primaryLine?.score).toEqual({ type: 'cp', value: 60 });
    expect(promoted.lines[0].multipv).toBe(1);
    expect(promoted.lines[1].bestMoveUci).toBe('d2d4');
    expect(promoted.lines[1].multipv).toBe(2);
  });

  it('abort sonrası geciken bestmove bir sonraki evaluatePosition çağrısına sızmaz ve eşzamanlı çağrılar sıraya alınır', async () => {
    let goCount = 0;
    let activeWorker: MockWorker | null = null;
    let resolveFirstGo!: () => void;
    const firstGoDispatched = new Promise<void>((r) => {
      resolveFirstGo = r;
    });

    class TestWorker extends MockWorker {
      constructor(url: string) {
        super(url, (cmd, w) => {
          activeWorker = w;
          if (cmd === 'uci') queueMicrotask(() => w.emit('uciok'));
          else if (cmd === 'isready') queueMicrotask(() => w.emit('readyok'));
          else if (cmd.startsWith('go ')) {
            goCount++;
            if (goCount === 1) {
              w.emit('info depth 6 multipv 1 score cp 999 pv a2a3');
              resolveFirstGo();
            } else if (goCount === 2) {
              queueMicrotask(() => {
                w.emit('info depth 12 multipv 1 score cp 35 pv e2e4');
                w.emit('bestmove e2e4');
              });
            } else if (goCount === 3) {
              queueMicrotask(() => {
                w.emit('info depth 12 multipv 1 score cp -15 pv d7d5');
                w.emit('bestmove d7d5');
              });
            }
          } else if (cmd === 'stop') {
            // İptal sonrası geç gelen eski bestmove!
            queueMicrotask(() => w.emit('bestmove a2a3'));
          }
        });
      }
    }

    vi.stubGlobal('Worker', TestWorker);

    const client = new StockfishClient();
    await client.init(2);

    const ac = new AbortController();
    const firstPromise = client.evaluatePosition(START_FEN, 12, ac.signal);
    await firstGoDispatched;
    ac.abort();
    await expect(firstPromise).rejects.toThrow('Analiz iptal edildi');

    // İki eşzamanlı çağrı birbirine karışmadan ve geciken bestmove sızmadan sırayla çözülmeli
    const [secondResult, thirdResult] = await Promise.all([
      client.evaluatePosition(START_FEN, 12),
      client.evaluatePosition(
        'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
        12
      ),
    ]);
    expect(secondResult.bestMoveUci).toBe('e2e4');
    expect(secondResult.score).toEqual({ type: 'cp', value: 35 });
    expect(thirdResult.bestMoveUci).toBe('d7d5');
    // Siyah sırasındayken cp -15 -> Beyaz perspektifinde +15
    expect(thirdResult.score).toEqual({ type: 'cp', value: 15 });
    expect(activeWorker!.sent.filter((c) => c === 'isready').length).toBeGreaterThanOrEqual(2);

    client.terminate();
  });

  it('init sırasında abort veya worker.onerror durumunda worker sızdırmaz ve hata döner', async () => {
    class HangingWorker extends MockWorker {
      constructor(url: string) {
        super(url);
      }
    }
    vi.stubGlobal('Worker', HangingWorker);

    const client = new StockfishClient();
    const ac = new AbortController();
    const p = client.init(2, ac.signal);
    ac.abort();
    await expect(p).rejects.toThrow('Analiz iptal edildi');
    expect(MockWorker.instances[0].terminated).toBe(true);
  });

  it('FEN önbellek anahtarı rok/en-passant/sırayı korur ve 50 hamle eşiğine duyarlıdır', () => {
    const f1 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const f2 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 4 12';
    const fNoCastle = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b kq - 0 1';
    const fEnPassant = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
    const fNearFifty = '8/8/4k3/8/8/4K3/4R3/8 w - - 88 60';
    const fNearFifty2 = '8/8/4k3/8/8/4K3/4R3/8 w - - 94 63';

    expect(normalizeFenCacheKey(f1)).toBe(normalizeFenCacheKey(f2));
    expect(normalizeFenCacheKey(f1)).not.toBe(normalizeFenCacheKey(fNoCastle));
    expect(normalizeFenCacheKey(f1)).not.toBe(normalizeFenCacheKey(fEnPassant));
    expect(normalizeFenCacheKey(fNearFifty)).not.toBe(normalizeFenCacheKey(fNearFifty2));
  });

  it('evaluateTerminalPosition mat, pat, yetersiz materyal, 50 hamle ve 3 kez tekrarı doğru skorlar', () => {
    // Checkmate (Black mated)
    const mateBlack = evaluateTerminalPosition(
      'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4'
    );
    expect(mateBlack?.score).toEqual({ type: 'mate', value: 1 });
    expect(mateBlack?.depth).toBe(0);

    // Checkmate (White mated)
    const mateWhite = evaluateTerminalPosition(
      'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3'
    );
    expect(mateWhite?.score).toEqual({ type: 'mate', value: -1 });

    // Stalemate
    const stale = evaluateTerminalPosition('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    expect(stale?.score).toEqual({ type: 'cp', value: 0 });
    expect(stale?.winPercentWhite).toBe(50);

    // Insufficient material (K vs K)
    const insuf = evaluateTerminalPosition('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    expect(insuf?.score).toEqual({ type: 'cp', value: 0 });

    // 50-move rule (halfmove clock = 100)
    const fifty = evaluateTerminalPosition('4k3/8/8/8/8/8/3Q4/4K3 w - - 100 80');
    expect(fifty?.score).toEqual({ type: 'cp', value: 0 });

    // Threefold repetition (repetitionCount = 3 on winning K+Q vs K)
    const threefold = evaluateTerminalPosition('4k3/8/8/8/8/8/3Q4/4K3 w - - 4 20', 3);
    expect(threefold?.score).toEqual({ type: 'cp', value: 0 });
    expect(threefold?.winPercentWhite).toBe(50);

    // 2nd occurrence is NOT terminal
    expect(evaluateTerminalPosition('4k3/8/8/8/8/8/3Q4/4K3 w - - 4 20', 2)).toBeNull();
  });

  it('runGameReview kazanılmış konumdan 3 kez konum tekrarıyla beraberliğe düşmeyi Blunder sayar ve tekrarları önbellekten okur', async () => {
    let goCalls = 0;

    class FastMockWorker extends MockWorker {
      constructor(url: string) {
        super(url, (cmd, w) => {
          if (cmd === 'uci') queueMicrotask(() => w.emit('uciok'));
          else if (cmd === 'isready') queueMicrotask(() => w.emit('readyok'));
          else if (cmd.startsWith('go ')) {
            goCalls++;
            // Her pozisyon Beyaz için +700 cp (kazanılmış K+Q vs K)
            queueMicrotask(() => {
              const fenCmd = [...w.sent].reverse().find((s) => s.startsWith('position fen ')) ?? '';
              const turn = fenCmd.split(' ')[3] as PieceColor;
              const cpForTurn = turn === 'w' ? 700 : -700;
              w.emit(`info depth 10 multipv 1 score cp ${cpForTurn} pv d2d6`);
              w.emit('bestmove d2d6');
            });
          }
        });
      }
    }

    vi.stubGlobal('Worker', FastMockWorker);

    // Başlangıç konumunu tekrarlamadan 1. hamleden sonra aynı konuma 3. kez Beyaz'ın hamlesiyle ulaş:
    const startFen = '7k/8/8/8/8/8/3Q4/4K3 w - - 0 1';
    const seq = [
      { from: 'd2', to: 'd6' }, // pos A (#1)
      { from: 'h8', to: 'g8' },
      { from: 'd6', to: 'd7' },
      { from: 'g8', to: 'h8' },
      { from: 'd7', to: 'd6' }, // pos A (#2) -> cache hit!
      { from: 'h8', to: 'g8' },
      { from: 'd6', to: 'd7' },
      { from: 'g8', to: 'h8' },
      { from: 'd7', to: 'd6' }, // pos A (#3) -> terminal threefold draw!
    ] as const;

    const moves: RecordedMove[] = [];
    let fen = startFen;
    for (let i = 0; i < seq.length; i++) {
      const m = applyMove(fen, { from: seq[i].from as Square, to: seq[i].to as Square }, i + 1)!;
      moves.push(m);
      fen = m.fenAfter;
    }

    const review = await runGameReview({ moves, depth: 10 });
    const lastMove = review.moves[review.moves.length - 1];

    // 3. tekrar hamlesi (5. Qd6): +700 cp -> 0 cp beraberlik = Blunder!
    expect(lastMove.evalAfter.score).toEqual({ type: 'cp', value: 0 });
    expect(lastMove.classification).toBe('blunder');
    expect(lastMove.accuracy).toBeLessThan(10);

    // 10 konumdan tekrarlananlar önbellekten okunduğu için motor çağrısı 10'dan belirgin biçimde az olmalı
    expect(goCalls).toBe(5);
  });
});

describe('2. Zorunlu mat, umutsuz konum ve uç değerlendirme (sigmoid düzleşmesi) mantığı', () => {
  it('zaten -M1 zorunlu mat altındayken (semptom konumu dahil) oynanan ...Rd8 asla Best (★) almaz', () => {
    const symptomFen = 'r6k/1pB5/6Q1/p6p/6b1/P7/P1P2PPP/4K2R b - - 0 1';
    const rd8 = applyMove(symptomFen, { from: 'a8', to: 'd8' }, 40)!;

    // Senaryo A: Zaten kaçınılmaz -M1 altında ...Rd8 (motor bestmove olarak a8d8 bile döndürse!)
    const rd8UnderM1Top = classifyMove({
      move: rd8,
      evalBefore: makeEval(rd8.fenBefore, { type: 'mate', value: 1 }, 'a8d8'),
      evalAfter: makeEval(rd8.fenAfter, { type: 'mate', value: 1 }, 'c7e5'),
      isInOpeningBook: false,
    });
    expect(rd8UnderM1Top.classification).toBe('good');
    expect(rd8UnderM1Top.accuracy).toBeLessThanOrEqual(42);

    // Senaryo B: Zaten kaçınılmaz -M1 altında non-top ...Rd8
    const rd8UnderM1Other = classifyMove({
      move: rd8,
      evalBefore: makeEval(rd8.fenBefore, { type: 'mate', value: 1 }, 'a8e8'),
      evalAfter: makeEval(rd8.fenAfter, { type: 'mate', value: 1 }, 'c7e5'),
      isInOpeningBook: false,
    });
    expect(rd8UnderM1Other.classification).toBe('good');
    expect(rd8UnderM1Other.accuracy).toBeLessThanOrEqual(42);

    // Senaryo C: -M4 savunması varken ...Rd8 ile -M1'e hızlandırma -> Blunder
    const rd8Accelerate = classifyMove({
      move: rd8,
      evalBefore: makeEval(rd8.fenBefore, { type: 'mate', value: 4 }, 'a8e8'),
      evalAfter: makeEval(rd8.fenAfter, { type: 'mate', value: 1 }, 'c7e5'),
      isInOpeningBook: false,
    });
    expect(rd8Accelerate.classification).toBe('blunder');
    expect(rd8Accelerate.accuracy).toBeLessThanOrEqual(22);

    // Senaryo D: -M4 altında en iyi direnç hamlesi ...Re8+ (-M4 -> -M4) -> Best değil Good
    const re8 = applyMove(symptomFen, { from: 'a8', to: 'e8' }, 40)!;
    const re8Defense = classifyMove({
      move: re8,
      evalBefore: makeEval(re8.fenBefore, { type: 'mate', value: 4 }, 'a8e8'),
      evalAfter: makeEval(re8.fenAfter, { type: 'mate', value: 4 }, 'g6e8'),
      isInOpeningBook: false,
    });
    expect(re8Defense.classification).toBe('good');
    expect(re8Defense.accuracy).toBeLessThanOrEqual(55);
    expect(re8Defense.accuracy).toBeGreaterThanOrEqual(42);
  });

  it('M1 matı teslim etmek Best, M1 kaçırıp daha uzun mata gitmek Inaccuracy, pat yapmak Blunder olur', () => {
    const fen = '7k/8/6K1/5Q2/8/8/8/8 w - - 0 1';
    const qf8Mate = applyMove(fen, { from: 'f5', to: 'f8' }, 1)!;
    const qe5Delay = applyMove(fen, { from: 'f5', to: 'e5' }, 1)!;
    const qf7Stale = applyMove(fen, { from: 'f5', to: 'f7' }, 1)!;

    const evalBefore = makeEval(fen, { type: 'mate', value: 1 }, 'f5f8');

    const delivered = classifyMove({
      move: qf8Mate,
      evalBefore,
      evalAfter: makeEval(qf8Mate.fenAfter, { type: 'mate', value: 1 }, ''),
      isInOpeningBook: false,
    });
    expect(delivered.classification).toBe('best');
    expect(delivered.accuracy).toBe(100);

    // M1 varken Qe5+ (mat değil, rakip hamle sonrası M1 = M2) -> Best OLAMAZ!
    const missedM1ForM2 = classifyMove({
      move: qe5Delay,
      evalBefore,
      evalAfter: makeEval(qe5Delay.fenAfter, { type: 'mate', value: 1 }, 'h8g8'),
      isInOpeningBook: false,
    });
    expect(missedM1ForM2.classification).toBe('inaccuracy');
    expect(missedM1ForM2.accuracy).toBeLessThan(80);

    // M1 varken M4'e uzatma -> M2'den daha düşük doğruluk
    const missedM1ForM4 = classifyMove({
      move: qe5Delay,
      evalBefore,
      evalAfter: makeEval(qe5Delay.fenAfter, { type: 'mate', value: 3 }, 'h8g8'),
      isInOpeningBook: false,
    });
    expect(missedM1ForM4.accuracy).toBeLessThan(missedM1ForM2.accuracy);

    // M1 varken pat yapmak -> Blunder ve 0 doğruluk
    const stalemate = classifyMove({
      move: qf7Stale,
      evalBefore,
      evalAfter: makeEval(qf7Stale.fenAfter, { type: 'cp', value: 0 }, ''),
      isInOpeningBook: false,
    });
    expect(stalemate.classification).toBe('blunder');
    expect(stalemate.accuracy).toBe(0);
  });

  it('uç +15/+25 skorlarında kale/taş bırakmayı Best saymaz (kazanan tarafta sigmoid düzleşmesi koruması)', () => {
    const fen = '5rk1/p4ppp/1p6/8/2b5/2R5/PP2QPPP/1Q4K1 w - - 0 1';
    const rd3 = applyMove(fen, { from: 'c3', to: 'd3' }, 31)!;

    const hungRook = classifyMove({
      move: rd3,
      evalBefore: makeEval(fen, { type: 'cp', value: 2500 }, 'e2c4'),
      evalAfter: makeEval(rd3.fenAfter, { type: 'cp', value: 1200 }, 'c4d3'),
      isInOpeningBook: false,
    });
    expect(hungRook.classification).toBe('blunder');
    expect(hungRook.accuracy).toBeLessThan(25);

    // -1500 -> -1550 non-top move must NOT get Best
    const quiet = applyMove(START_FEN, { from: 'a2', to: 'a3' }, 1)!;
    const flatLoss = classifyMove({
      move: quiet,
      evalBefore: makeEval(START_FEN, { type: 'cp', value: -1500 }, 'e2e4'),
      evalAfter: makeEval(quiet.fenAfter, { type: 'cp', value: -1550 }, 'e7e5'),
      isInOpeningBook: false,
    });
    expect(flatLoss.classification).toBe('good');
  });
});

describe('3. Seçenek, zorunlu tek hamle, motorun #1 hamlesi ve açılış kitabı sınırları', () => {
  it('tek yasal hamle (forced move) büyük ufuk kaymasında bile asla hata/blunder almaz', () => {
    const forcedFen = '6k1/5ppp/8/8/8/8/5PPP/R3r1K1 w - - 0 1';
    const rxe1 = applyMove(forcedFen, { from: 'a1', to: 'e1' }, 31)!;

    // Aşırı ufuk kayması (-400 -> -M3) yaşansa dahi tek yasal hamle Blunder olamaz
    const res = classifyMove({
      move: rxe1,
      evalBefore: makeEval(forcedFen, { type: 'cp', value: -400 }, 'a1e1'),
      evalAfter: makeEval(rxe1.fenAfter, { type: 'mate', value: -3 }, 'g8f8'),
      isInOpeningBook: false,
    });
    expect(res.classification).toBe('best');
    expect(res.accuracy).toBe(100);

    // Zaten -M1 altındayken tek yasal hamle -> good (Best değil) ve tavan doğruluk
    const matedForced = classifyMove({
      move: rxe1,
      evalBefore: makeEval(forcedFen, { type: 'mate', value: -1 }, 'a1e1'),
      evalAfter: makeEval(rxe1.fenAfter, { type: 'mate', value: -1 }, 'g8f8'),
      isInOpeningBook: false,
    });
    expect(matedForced.classification).toBe('good');
    expect(matedForced.accuracy).toBeLessThanOrEqual(42);
  });

  it('motorun 1 numaralı hamlesi 1-ply ufuk kaymasında Mistake/Blunder almaz', () => {
    const move = applyMove(START_FEN, { from: 'e2', to: 'e4' }, 1)!;
    const horizonShift = classifyMove({
      move,
      evalBefore: makeEval(START_FEN, { type: 'cp', value: 120 }, 'e2e4'),
      evalAfter: makeEval(move.fenAfter, { type: 'cp', value: -180 }, 'e7e5'),
      isInOpeningBook: false,
    });
    expect(horizonShift.classification).toBe('best');
    expect(horizonShift.accuracy).toBe(100);
  });

  it('açılış kitabı transpozisyonları tanır (1.d4 Nf6 2.c4 e6 3.Nf3 d5)', () => {
    const transp = pgnToRecordedMoves('1. d4 Nf6 2. c4 e6 3. Nf3 d5')!;
    expect(isBookPosition(transp[transp.length - 1].fenAfter)).toBe(true);
  });
});

describe('4. Taktik, Brilliant feda filtreleri ve özel hamleler (terfi, alt-terfi, en passant, rok)', () => {
  it('çataldan (fork) bir taşı kurtarma, şahtan kaçma, terfi ve sıkışmış taş desperado yanlış pozitif Brilliant üretmez', () => {
    // 1) Piyon çatalından kurtulma: d5 piyonu c4 filini ve e4 atını çatallıyor; Bd3 ile fili kaçmak feda değil
    const forkFen = 'r1bqkbnr/ppp2ppp/2n5/3p4/2B1N3/8/PPPP1PPP/R1B1K1NR w KQkq - 0 5';
    const bd3 = applyMove(forkFen, { from: 'c4', to: 'd3' }, 9)!;
    expect(isGenuinePieceSacrifice(bd3)).toBe(false);

    // 2) Vezire terfi ederken (e8=Q, +8 kazanç) başka bir atı bırakmak feda değil
    const promoFen = '8/4P1pk/7p/8/3n4/5N2/6PP/6K1 w - - 0 1';
    const promoQ = applyMove(promoFen, { from: 'e7', to: 'e8', promotion: 'q' }, 41)!;
    expect(isGenuinePieceSacrifice(promoQ)).toBe(false);

    // 3) Şah altındayken şahtan kaçıp bir taşı bırakmak karşı-feda değil
    const inCheckFen = '4r1k1/5ppp/8/8/2n5/1N6/5PPP/4K3 w - - 0 1';
    const kf1 = applyMove(inCheckFen, { from: 'e1', to: 'f1' }, 31)!;
    expect(isGenuinePieceSacrifice(kf1)).toBe(false);

    // 4) Sıkışmış/düşen taşın desperado piyon alışı (h8 atı f7 piyonu ve g7 şahı tarafından sıkışmış)
    const trappedFen = 'r6N/5pk1/6p1/8/8/8/5PPP/6K1 w - - 0 1';
    const desperado = applyMove(trappedFen, { from: 'h8', to: 'g6' }, 31)!;
    expect(isGenuinePieceSacrifice(desperado)).toBe(false);
  });

  it('kayıp konumda (winAfterMover < 35) taş fedası Brilliant almaz', () => {
    const greekGiftFen =
      'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8';
    const bxh7 = applyMove(greekGiftFen, { from: 'd3', to: 'h7' }, 15)!;
    expect(isGenuinePieceSacrifice(bxh7)).toBe(true);

    const stillLost = classifyMove({
      move: bxh7,
      evalBefore: makeEval(greekGiftFen, { type: 'cp', value: -450 }, 'd3h7'),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: -450 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(stillLost.classification).not.toBe('brilliant');
    expect(stillLost.classification).toBe('best');
  });

  it('alt-terfi (fxe8=N+), en passant ve rok hamlelerini doğru sınıflandırır', () => {
    // Alt-terfi çatalı: fxe8=N+ tek kazanan hamle -> Great (!)
    const underPromoFen = '4r3/2q2Pkp/6p1/8/8/8/6PP/6K1 w - - 0 1';
    const fxe8N = applyMove(underPromoFen, { from: 'f7', to: 'e8', promotion: 'n' }, 41)!;
    const underPromoRes = classifyMove({
      move: fxe8N,
      evalBefore: makeEval(
        underPromoFen,
        { type: 'cp', value: 550 },
        'f7e8n',
        { type: 'cp', value: 0 },
        'f7e8q'
      ),
      evalAfter: makeEval(fxe8N.fenAfter, { type: 'cp', value: 550 }, 'g7f7'),
      isInOpeningBook: false,
    });
    expect(underPromoRes.classification).toBe('great');

    // En passant
    const epFen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
    const exf6 = applyMove(epFen, { from: 'e5', to: 'f6' }, 5)!;
    const epRes = classifyMove({
      move: exf6,
      evalBefore: makeEval(epFen, { type: 'cp', value: 100 }, 'd2d4'),
      evalAfter: makeEval(exf6.fenAfter, { type: 'cp', value: -20 }, 'g8f6'),
      isInOpeningBook: false,
    });
    expect(epRes.classification).toBe('mistake');

    // Uzun rok (O-O-O)
    const castleFen = 'r3k2r/ppp2ppp/2n2n2/3p4/3P4/2N2N2/PPP2PPP/R3K2R w KQkq - 0 8';
    const ooo = applyMove(castleFen, { from: 'e1', to: 'c1' }, 15)!;
    const oooRes = classifyMove({
      move: ooo,
      evalBefore: makeEval(castleFen, { type: 'cp', value: 25 }, 'e1c1'),
      evalAfter: makeEval(ooo.fenAfter, { type: 'cp', value: 25 }, 'e8g8'),
      isInOpeningBook: false,
    });
    expect(oooRes.classification).toBe('best');
  });
});

describe('5. Doğruluk (%) kalibrasyonu, sınır değerler ve istatistiksel tutarlılık', () => {
  it('boş oyun, tek hamlelik oyun, tamamen 0% doğruluk ve NaN/Infinity girişlerde aralık içi sonlu değer üretir', () => {
    expect(computeSideStats([], 'w').accuracy).toBe(0);
    expect(computeSideStats([], 'b').accuracy).toBe(0);

    const e4 = applyMove(START_FEN, { from: 'e2', to: 'e4' }, 1)!;
    const singleMoveBook: ReviewedMove = {
      ply: 1,
      move: e4,
      evalBefore: makeEval(START_FEN, { type: 'cp', value: 20 }, 'e2e4'),
      evalAfter: makeEval(e4.fenAfter, { type: 'cp', value: 20 }, 'e7e5'),
      bestMoveUci: 'e2e4',
      classification: 'book',
      winBeforeMover: 52,
      winAfterMover: 52,
      winLoss: 0,
      accuracy: 100,
    };
    expect(computeSideStats([singleMoveBook], 'w').accuracy).toBe(100);
    expect(computeSideStats([singleMoveBook], 'b').accuracy).toBe(0);

    // Tamamen 0% doğruluk -> 0% dönmeli (yapay 4.5% tabanı olmamalı)
    const zeroMove: ReviewedMove = {
      ...singleMoveBook,
      classification: 'blunder',
      accuracy: 0,
    };
    expect(computeSideStats([zeroMove], 'w').accuracy).toBe(0);

    // NaN / Infinity korumaları
    const nanMove: ReviewedMove = {
      ...singleMoveBook,
      classification: 'mistake',
      accuracy: Number.NaN,
    };
    expect(Number.isFinite(computeSideStats([nanMove], 'w').accuracy)).toBe(true);
    expect(scoreToWinPercentWhite({ type: 'cp', value: Number.NaN })).toBe(50);
    expect(moveAccuracyFromWinLoss(Number.NaN)).toBe(100);
    expect(formatEvalLabel({ type: 'cp', value: Number.NaN })).toBe('0.0');
  });

  it('Win% = 10% eşiğinde doğruluk tavanında ani sıçrama (discontinuity cliff) yoktur', () => {
    const move = applyMove(START_FEN, { from: 'e2', to: 'e4' }, 1)!;
    // -597 cp => Win% ≈ 9.98%, -595 cp => Win% ≈ 10.05%
    const justBelow = classifyMove({
      move,
      evalBefore: makeEval(START_FEN, { type: 'cp', value: -598 }, 'e2e4'),
      evalAfter: makeEval(move.fenAfter, { type: 'cp', value: -598 }, 'e7e5'),
      isInOpeningBook: false,
    });
    const justAbove = classifyMove({
      move,
      evalBefore: makeEval(START_FEN, { type: 'cp', value: -594 }, 'e2e4'),
      evalAfter: makeEval(move.fenAfter, { type: 'cp', value: -594 }, 'e7e5'),
      isInOpeningBook: false,
    });
    expect(Math.abs(justAbove.accuracy - justBelow.accuracy)).toBeLessThan(1.5);
  });
});

describe('6. Matematiksel Değişmezler (Renk Simetrisi & Sıralama Monotonluğu)', () => {
  it('Renk Simetrisi: tahta, hamle ve skorlar Beyaz ↔ Siyah aynalandığında birebir aynı sonucu üretir', () => {
    const cases: Array<{
      label: string;
      fen: string;
      from: Square;
      to: Square;
      promotion?: PromotionPiece;
      evalBefore: { score: EvalScore; best: string; second?: EvalScore; secondMove?: string };
      evalAfter: { score: EvalScore; best: string };
    }> = [
      {
        label: 'Greek Gift Brilliant',
        fen: 'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8',
        from: 'd3',
        to: 'h7',
        evalBefore: { score: { type: 'cp', value: 80 }, best: 'd3h7' },
        evalAfter: { score: { type: 'cp', value: 120 }, best: 'g8h7' },
      },
      {
        label: 'Greek Gift MultiPV Essential Brilliant',
        fen: 'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8',
        from: 'd3',
        to: 'h7',
        evalBefore: {
          score: { type: 'cp', value: 180 },
          best: 'd3h7',
          second: { type: 'cp', value: 30 },
          secondMove: 'f1e1',
        },
        evalAfter: { score: { type: 'cp', value: 180 }, best: 'g8h7' },
      },
      {
        label: 'Greek Gift MultiPV Unnecessary Sacrifice -> Best',
        fen: 'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8',
        from: 'd3',
        to: 'h7',
        evalBefore: {
          score: { type: 'cp', value: 120 },
          best: 'd3h7',
          second: { type: 'cp', value: 100 },
          secondMove: 'f1e1',
        },
        evalAfter: { score: { type: 'cp', value: 120 }, best: 'g8h7' },
      },
      {
        label: 'MultiPV Great Castling',
        fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
        from: 'e1',
        to: 'g1',
        evalBefore: {
          score: { type: 'cp', value: 50 },
          best: 'e1g1',
          second: { type: 'cp', value: -260 },
          secondMove: 'd2d3',
        },
        evalAfter: { score: { type: 'cp', value: 45 }, best: 'd7d6' },
      },
      {
        label: 'Blunder into -M2',
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
        from: 'f3',
        to: 'g1',
        evalBefore: { score: { type: 'cp', value: 30 }, best: 'f1b5' },
        evalAfter: { score: { type: 'mate', value: -2 }, best: 'd8h4' },
      },
      {
        label: 'Under forced -M1',
        fen: '7k/1pB5/6Q1/p6p/6b1/P7/P1P2PPP/4K2R b - - 0 1',
        from: 'b7',
        to: 'b5',
        evalBefore: { score: { type: 'mate', value: 1 }, best: 'a5a4' },
        evalAfter: { score: { type: 'mate', value: 1 }, best: 'c7e5' },
      },
      {
        label: 'Extreme +2500 -> +1100 hanging rook',
        fen: '5rk1/p4ppp/1p6/8/2b5/2R5/PP2QPPP/1Q4K1 w - - 0 1',
        from: 'c3',
        to: 'd3',
        evalBefore: { score: { type: 'cp', value: 2500 }, best: 'e2c4' },
        evalAfter: { score: { type: 'cp', value: 1100 }, best: 'c4d3' },
      },
      {
        label: 'Underpromotion fork',
        fen: '4r3/2q2Pkp/6p1/8/8/8/6PP/6K1 w - - 0 1',
        from: 'f7',
        to: 'e8',
        promotion: 'n',
        evalBefore: {
          score: { type: 'cp', value: 550 },
          best: 'f7e8n',
          second: { type: 'cp', value: -20 },
          secondMove: 'f7e8q',
        },
        evalAfter: { score: { type: 'cp', value: 540 }, best: 'g7f7' },
      },
      {
        label: 'En passant',
        fen: 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3',
        from: 'e5',
        to: 'f6',
        evalBefore: { score: { type: 'cp', value: 95 }, best: 'd2d4' },
        evalAfter: { score: { type: 'cp', value: -35 }, best: 'g8f6' },
      },
      {
        label: 'Fork escape non-sacrifice',
        fen: 'r1bqkbnr/ppp2ppp/2n5/3p4/2B1N3/8/PPPP1PPP/R1B1K1NR w KQkq - 0 5',
        from: 'c4',
        to: 'd3',
        evalBefore: { score: { type: 'cp', value: -180 }, best: 'c4d3' },
        evalAfter: { score: { type: 'cp', value: -195 }, best: 'd5e4' },
      },
    ];

    for (const c of cases) {
      const origMove = applyMove(
        c.fen,
        { from: c.from, to: c.to, promotion: c.promotion },
        10
      )!;
      const origBefore = makeEval(
        origMove.fenBefore,
        c.evalBefore.score,
        c.evalBefore.best,
        c.evalBefore.second,
        c.evalBefore.secondMove
      );
      const origAfter = makeEval(
        origMove.fenAfter,
        c.evalAfter.score,
        c.evalAfter.best
      );

      const mFen = mirrorFen(c.fen);
      const mirMove = applyMove(
        mFen,
        {
          from: mirrorSquare(c.from),
          to: mirrorSquare(c.to),
          promotion: c.promotion,
        },
        10
      )!;
      const mirBefore = mirrorEval(origBefore);
      const mirAfter = mirrorEval(origAfter);

      expect(isGenuinePieceSacrifice(mirMove), c.label).toBe(
        isGenuinePieceSacrifice(origMove)
      );

      const r1 = classifyMove({
        move: origMove,
        evalBefore: origBefore,
        evalAfter: origAfter,
        isInOpeningBook: false,
      });
      const r2 = classifyMove({
        move: mirMove,
        evalBefore: mirBefore,
        evalAfter: mirAfter,
        isInOpeningBook: false,
      });

      expect(r2.classification, c.label).toBe(r1.classification);
      expect(r2.accuracy, c.label).toBe(r1.accuracy);
      expect(r2.winBeforeMover, c.label).toBe(r1.winBeforeMover);
      expect(r2.winAfterMover, c.label).toBe(r1.winAfterMover);
      expect(r2.winLoss, c.label).toBe(r1.winLoss);
    }
  });

  it('Sıralama Monotonluğu: daha büyük değerlendirme kaybı asla daha iyi rozet veya daha yüksek doğruluk üretmez', () => {
    // Non-mating quiet move with multiple legal moves so mate/cp transitions sweep cleanly
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const move = applyMove(fen, { from: 'a2', to: 'a3' }, 5)!;

    const evalAfterSpectrum: EvalScore[] = [
      { type: 'mate', value: 1 },
      { type: 'mate', value: 2 },
      { type: 'mate', value: 4 },
      { type: 'mate', value: 8 },
      { type: 'cp', value: 2200 },
      { type: 'cp', value: 1600 },
      { type: 'cp', value: 1200 },
      { type: 'cp', value: 800 },
      { type: 'cp', value: 500 },
      { type: 'cp', value: 300 },
      { type: 'cp', value: 150 },
      { type: 'cp', value: 50 },
      { type: 'cp', value: 0 },
      { type: 'cp', value: -50 },
      { type: 'cp', value: -150 },
      { type: 'cp', value: -300 },
      { type: 'cp', value: -500 },
      { type: 'cp', value: -800 },
      { type: 'cp', value: -1200 },
      { type: 'cp', value: -1600 },
      { type: 'cp', value: -2200 },
      { type: 'mate', value: -8 },
      { type: 'mate', value: -5 },
      { type: 'mate', value: -3 },
      { type: 'mate', value: -2 },
      { type: 'mate', value: -1 },
    ];

    const anchors: EvalScore[] = [
      { type: 'mate', value: 1 },
      { type: 'mate', value: 3 },
      { type: 'cp', value: 1800 },
      { type: 'cp', value: 600 },
      { type: 'cp', value: 50 },
      { type: 'cp', value: -400 },
      { type: 'cp', value: -660 },
      { type: 'cp', value: -1200 },
      { type: 'mate', value: -4 },
    ];

    for (const beforeScore of anchors) {
      const evalBefore = makeEval(fen, beforeScore, 'f1b5');
      let prevRank = Infinity;
      let prevAcc = Infinity;

      for (const afterScore of evalAfterSpectrum) {
        const res = classifyMove({
          move,
          evalBefore,
          evalAfter: makeEval(move.fenAfter, afterScore, 'g8f6'),
          isInOpeningBook: false,
        });
        const rank = BADGE_RANK[res.classification as Exclude<MoveClassification, 'book'>];
        expect(
          rank,
          `anchor=${JSON.stringify(beforeScore)} after=${JSON.stringify(afterScore)}`
        ).toBeLessThanOrEqual(prevRank);
        expect(
          res.accuracy,
          `anchor=${JSON.stringify(beforeScore)} after=${JSON.stringify(afterScore)}`
        ).toBeLessThanOrEqual(prevAcc + 1e-12);
        prevRank = rank;
        prevAcc = res.accuracy;
      }
    }
  });
});
