import { Chess } from 'chess.js';
import type { PieceColor } from '../types/chess';
import type { EvalScore, PositionEval, PvLine } from '../types/review';
import { getTurn, START_FEN } from '../core/chessRules';
import { scoreToWinPercentWhite } from './classification';

export const ENGINE_WORKER_URL = '/engine/stockfish-19-lite-single.js';
export const DEFAULT_ANALYSIS_DEPTH = 12;
export const DEFAULT_MULTIPV = 2;

export interface StockfishInitOptions {
  workerUrl?: string;
  multiThreaded?: boolean;
  multipv?: number;
  threads?: number;
  hashMb?: number;
  ponder?: boolean;
  moveOverheadMs?: number;
}

export type SearchSpec =
  | { mode: 'depth'; depth: number }
  | { mode: 'movetime'; movetimeMs: number }
  | {
      mode: 'clock';
      wtimeMs: number;
      btimeMs: number;
      wincMs: number;
      bincMs: number;
      maxMovetimeMs?: number;
    };

export interface ParsedInfoLine {
  depth: number;
  multipv: number;
  score: EvalScore;
  pv: string[];
  nps?: number;
}

export interface SearchInfoUpdate {
  depth: number;
  multipv: number;
  score: EvalScore;
  pv: string[];
  nps?: number;
}

export interface ExtendedPositionEval extends PositionEval {
  ponderMoveUci?: string;
  nps?: number;
}

export interface EvaluateWithHistoryOptions {
  startFen: string;
  uciMoves: readonly string[];
  currentFen?: string;
  search: SearchSpec;
  signal?: AbortSignal;
  onInfo?: (info: SearchInfoUpdate) => void;
}

export interface PonderStartOptions {
  startFen: string;
  uciMoves: readonly string[];
  ponderMoveUci: string;
  currentFenAfterPonder?: string;
  search?: SearchSpec;
  onInfo?: (info: SearchInfoUpdate) => void;
}

export interface StockfishStrengthOptions {
  limitStrength: boolean;
  elo?: number;
  skillLevel?: number;
  multipv?: number;
}

function normalizeSignedValue(rawValue: number, sign: 1 | -1): number {
  const scaled = rawValue * sign;
  return scaled === 0 ? 0 : scaled;
}

export function buildPositionCommand(
  startFen: string,
  uciMoves: readonly string[] = []
): string {
  const cleanMoves = uciMoves.filter(Boolean);
  const trimmedFen = startFen.trim();
  const base =
    !trimmedFen || trimmedFen === START_FEN
      ? 'position startpos'
      : `position fen ${trimmedFen}`;
  return cleanMoves.length > 0 ? `${base} moves ${cleanMoves.join(' ')}` : base;
}

export function buildGoCommand(search: SearchSpec, ponder = false): string {
  const prefix = ponder ? 'go ponder ' : 'go ';
  switch (search.mode) {
    case 'depth':
      return `${prefix}depth ${Math.max(1, Math.round(search.depth))}`;
    case 'movetime':
      return `${prefix}movetime ${Math.max(50, Math.round(search.movetimeMs))}`;
    case 'clock':
      return `${prefix}wtime ${Math.max(10, Math.round(search.wtimeMs))} btime ${Math.max(10, Math.round(search.btimeMs))} winc ${Math.max(0, Math.round(search.wincMs))} binc ${Math.max(0, Math.round(search.bincMs))}`;
  }
}

export function parseBestMoveLine(
  line: string
): { bestMoveUci: string; ponderMoveUci?: string } | null {
  if (!line.startsWith('bestmove ')) return null;
  const tokens = line.trim().split(/\s+/);
  const bestRaw = tokens[1] ?? '';
  const bestMoveUci = bestRaw === '(none)' ? '' : bestRaw;
  let ponderMoveUci: string | undefined;
  const ponderIdx = tokens.indexOf('ponder');
  if (ponderIdx !== -1 && tokens[ponderIdx + 1]) {
    const ponderRaw = tokens[ponderIdx + 1];
    if (ponderRaw !== '(none)') {
      ponderMoveUci = ponderRaw;
    }
  }
  return {
    bestMoveUci,
    ...(ponderMoveUci ? { ponderMoveUci } : {}),
  };
}

export function parseInfoLine(
  line: string,
  turn: PieceColor
): ParsedInfoLine | null {
  if (!line.startsWith('info ') || !line.includes(' score ')) {
    return null;
  }
  if (/\b(?:upperbound|lowerbound)\b/.test(line)) {
    return null;
  }

  const depthMatch = line.match(/\bdepth\s+(\d+)/);
  const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const npsMatch = line.match(/\bnps\s+(\d+)/);
  const pvMatch = line.match(/\bpv\s+(.+)$/);

  if (!depthMatch || !scoreMatch) return null;

  const depth = Number(depthMatch[1]);
  const multipv = multipvMatch ? Number(multipvMatch[1]) : 1;
  const rawType = scoreMatch[1] as 'cp' | 'mate';
  const rawValue = Number(scoreMatch[2]);
  const nps = npsMatch ? Number(npsMatch[1]) : undefined;

  if (
    !Number.isFinite(depth) ||
    !Number.isFinite(multipv) ||
    !Number.isFinite(rawValue)
  ) {
    return null;
  }

  const npsField =
    nps !== undefined && Number.isFinite(nps) ? { nps } : {};

  // Stockfish skoru hamle sırasındaki tarafın bakış açısından verir -> Beyaz perspektifine çevir
  const sign: 1 | -1 = turn === 'w' ? 1 : -1;

  // Terminal konum (pv yok): mat (score mate 0) veya pat/berabere (depth 0 score cp 0)
  if (!pvMatch) {
    if (rawType === 'mate' && rawValue === 0) {
      return {
        depth,
        multipv,
        score: { type: 'mate', value: turn === 'w' ? -1 : 1 },
        pv: [],
        ...npsField,
      };
    }
    if (rawType === 'cp' && rawValue === 0 && depth === 0) {
      return {
        depth: 0,
        multipv,
        score: { type: 'cp', value: 0 },
        pv: [],
        ...npsField,
      };
    }
    return null;
  }

  const score: EvalScore =
    rawType === 'mate' && rawValue === 0
      ? { type: 'mate', value: turn === 'w' ? -1 : 1 }
      : {
          type: rawType,
          value: normalizeSignedValue(rawValue, sign),
        };

  const pv = pvMatch[1].trim().split(/\s+/).filter(Boolean);
  if (pv.length === 0) return null;

  return { depth, multipv, score, pv, ...npsField };
}

/**
 * Aynı derinlikteki tutarlı MultiPV satırlarını seçer, yinelenen hamleleri eler ve
 * Stockfish'in bildirdiği `bestmove` ile birincil skorun eşleşmesini sağlar.
 */
export function selectConsistentPvLines(
  linesByDepth: Map<number, Map<number, PvLine>>,
  bestMoveUci: string
): { lines: PvLine[]; primaryLine?: PvLine } {
  let targetDepth = -1;
  let fallbackDepth = -1;

  for (const [d, byMultiPv] of linesByDepth.entries()) {
    if (byMultiPv.size === 0) continue;
    if (d > fallbackDepth) fallbackDepth = d;
    if (byMultiPv.has(1) && d > targetDepth) {
      targetDepth = d;
    }
  }

  const chosenDepth = targetDepth >= 0 ? targetDepth : fallbackDepth;
  if (chosenDepth < 0) {
    return { lines: [], primaryLine: undefined };
  }

  const rawLines = Array.from(linesByDepth.get(chosenDepth)?.values() ?? []).sort(
    (a, b) => a.multipv - b.multipv
  );

  // Aynı başlangıç hamlesine sahip yinelenen MultiPV girdilerini ele
  const seenMoves = new Set<string>();
  const deduped: PvLine[] = [];
  for (const line of rawLines) {
    if (!line.bestMoveUci || seenMoves.has(line.bestMoveUci)) continue;
    seenMoves.add(line.bestMoveUci);
    deduped.push(line);
  }

  if (deduped.length === 0) {
    return { lines: [], primaryLine: undefined };
  }

  // bestmove aynı derinlikteki başka bir MultiPV satırıyla eşleşiyorsa onu 1. sıraya taşı
  let ordered = deduped;
  if (bestMoveUci) {
    const matchIdx = deduped.findIndex((l) => l.bestMoveUci === bestMoveUci);
    if (matchIdx > 0) {
      const matched = deduped[matchIdx];
      ordered = [
        matched,
        ...deduped.slice(0, matchIdx),
        ...deduped.slice(matchIdx + 1),
      ].map((l, idx) => ({ ...l, multipv: idx + 1 }));
    }
  }

  return { lines: ordered, primaryLine: ordered[0] };
}

function deriveFenAndTurn(
  startFen: string,
  uciMoves: readonly string[],
  currentFen?: string
): { fen: string; turn: PieceColor } {
  if (currentFen) {
    return { fen: currentFen, turn: getTurn(currentFen) };
  }
  const cleanMoves = uciMoves.filter(Boolean);
  const baseFen = startFen.trim() || START_FEN;
  if (cleanMoves.length === 0) {
    return { fen: baseFen, turn: getTurn(baseFen) };
  }
  try {
    const chess = new Chess(baseFen);
    for (const uci of cleanMoves) {
      const from = uci.slice(0, 2);
      const to = uci.slice(2, 4);
      const promotion = uci.length >= 5 ? uci[4] : undefined;
      chess.move({ from, to, promotion });
    }
    const fen = chess.fen();
    return { fen, turn: chess.turn() };
  } catch {
    const startTurn = getTurn(baseFen);
    const turn: PieceColor =
      cleanMoves.length % 2 === 0
        ? startTurn
        : startTurn === 'w'
          ? 'b'
          : 'w';
    return { fen: baseFen, turn };
  }
}

interface ActivePonderState {
  startFen: string;
  uciMoves: string[];
  ponderMoveUci: string;
  fen: string;
  turn: PieceColor;
  sentWithSearch: boolean;
  linesByDepth: Map<number, Map<number, PvLine>>;
  terminalScore: EvalScore | null;
  lastNps?: number;
  maxDepthSeen: number;
  onInfo?: (info: SearchInfoUpdate) => void;
  listener: (line: string) => void;
  completedEval: ExtendedPositionEval | null;
}

/**
 * Stockfish 19 WASM Web Worker istemcisi.
 * Hem tek çekirdekli (`stockfish-19-lite-single.js`) hem de COOP/COEP + SharedArrayBuffer
 * altında çoklu çekirdekli (`stockfish-19-lite.js`, `Threads`, `Hash`, `Ponder`, saat yönetimi,
 * tam hamle geçmişi) çalışmayı destekler.
 */
export class StockfishClient {
  private worker: Worker | null = null;
  private isReady = false;
  private workerUrl = ENGINE_WORKER_URL;
  private multiThreaded = false;
  private currentMultiPv = DEFAULT_MULTIPV;
  private currentThreads = 1;
  private currentHashMb: number | null = null;
  private currentPonder = false;
  private currentMoveOverheadMs: number | null = null;
  private needsSync = false;
  private pendingOp: Promise<void> = Promise.resolve();
  private listeners = new Set<(line: string) => void>();
  private errorListeners = new Set<(err: Error) => void>();
  private activePonder: ActivePonderState | null = null;
  private visibilityBound = false;

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.stopPonder();
    }
  };

  private bindVisibilityListener(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityBound = true;
  }

  private unbindVisibilityListener(): void {
    if (!this.visibilityBound || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityBound = false;
  }

  async init(
    optionsOrMultipv: number | StockfishInitOptions = DEFAULT_MULTIPV,
    signal?: AbortSignal
  ): Promise<void> {
    if (signal?.aborted) {
      throw new DOMException('Analysis cancelled', 'AbortError');
    }

    const opts: StockfishInitOptions =
      typeof optionsOrMultipv === 'number'
        ? { multipv: optionsOrMultipv }
        : optionsOrMultipv;

    const targetWorkerUrl = opts.workerUrl ?? ENGINE_WORKER_URL;
    const targetMultiThreaded = Boolean(opts.multiThreaded);
    const targetMultiPv = opts.multipv ?? DEFAULT_MULTIPV;
    const targetThreads =
      targetMultiThreaded && opts.threads !== undefined
        ? Math.max(1, Math.min(8, Math.round(opts.threads)))
        : undefined;
    const targetHashMb =
      opts.hashMb !== undefined
        ? Math.max(16, Math.min(256, Math.round(opts.hashMb)))
        : undefined;
    const targetPonder = opts.ponder;
    const targetMoveOverheadMs =
      opts.moveOverheadMs !== undefined
        ? Math.max(0, Math.min(2000, Math.round(opts.moveOverheadMs)))
        : undefined;

    // Farklı worker URL veya threading profili istendiyse mevcut worker'ı kapatıp yeniden başlat
    if (
      this.worker &&
      (this.workerUrl !== targetWorkerUrl ||
        this.multiThreaded !== targetMultiThreaded)
    ) {
      this.terminate();
    }

    if (this.worker && this.isReady) {
      this.stopPonder();
      if (this.needsSync) {
        await this.waitForToken('isready', 'readyok', 10_000, signal);
        this.needsSync = false;
      }

      let changed = false;
      if (targetThreads !== undefined && targetThreads !== this.currentThreads) {
        this.send(`setoption name Threads value ${targetThreads}`);
        this.currentThreads = targetThreads;
        changed = true;
      }
      if (targetHashMb !== undefined && targetHashMb !== this.currentHashMb) {
        this.send(`setoption name Hash value ${targetHashMb}`);
        this.currentHashMb = targetHashMb;
        changed = true;
      }
      if (targetPonder !== undefined && targetPonder !== this.currentPonder) {
        this.send(`setoption name Ponder value ${targetPonder ? 'true' : 'false'}`);
        this.currentPonder = targetPonder;
        changed = true;
      }
      if (
        targetMoveOverheadMs !== undefined &&
        targetMoveOverheadMs !== this.currentMoveOverheadMs
      ) {
        this.send(`setoption name Move Overhead value ${targetMoveOverheadMs}`);
        this.currentMoveOverheadMs = targetMoveOverheadMs;
        changed = true;
      }
      if (this.currentMultiPv !== targetMultiPv) {
        this.send(`setoption name MultiPV value ${targetMultiPv}`);
        this.currentMultiPv = targetMultiPv;
        changed = true;
      }
      if (changed) {
        await this.waitForToken('isready', 'readyok', 10_000, signal);
      }
      return;
    }

    try {
      this.workerUrl = targetWorkerUrl;
      this.multiThreaded = targetMultiThreaded;
      this.worker = new Worker(targetWorkerUrl);
      this.worker.onmessage = (event: MessageEvent<unknown>) => {
        const text =
          typeof event.data === 'string'
            ? event.data
            : String(event.data ?? '');
        for (const line of text.split(/\r?\n/)) {
          if (!line) continue;
          for (const fn of this.listeners) {
            fn(line);
          }
        }
      };
      this.worker.onerror = (event: ErrorEvent) => {
        const err = new Error(
          event.message
            ? `Stockfish Worker error: ${event.message}`
            : 'Failed to initialize Stockfish Worker.'
        );
        this.isReady = false;
        for (const fn of this.errorListeners) {
          fn(err);
        }
      };

      await this.waitForToken('uci', 'uciok', 15_000, signal);

      if (targetThreads !== undefined) {
        this.send(`setoption name Threads value ${targetThreads}`);
        this.currentThreads = targetThreads;
      } else {
        this.currentThreads = 1;
      }
      if (targetHashMb !== undefined) {
        this.send(`setoption name Hash value ${targetHashMb}`);
        this.currentHashMb = targetHashMb;
      } else {
        this.currentHashMb = null;
      }
      if (targetPonder !== undefined) {
        this.send(`setoption name Ponder value ${targetPonder ? 'true' : 'false'}`);
        this.currentPonder = targetPonder;
      } else {
        this.currentPonder = false;
      }
      if (targetMoveOverheadMs !== undefined) {
        this.send(`setoption name Move Overhead value ${targetMoveOverheadMs}`);
        this.currentMoveOverheadMs = targetMoveOverheadMs;
      } else {
        this.currentMoveOverheadMs = null;
      }

      this.send('setoption name UCI_LimitStrength value false');
      this.send('setoption name Skill Level value 20');
      this.send(`setoption name MultiPV value ${targetMultiPv}`);
      this.send('ucinewgame');
      await this.waitForToken('isready', 'readyok', 10_000, signal);
      this.currentMultiPv = targetMultiPv;
      this.needsSync = false;
      this.isReady = true;
      if (this.currentPonder) {
        this.bindVisibilityListener();
      }
    } catch (err) {
      this.terminate();
      throw err;
    }
  }

  /**
   * Yeni oyun başlangıcı için motor önbelleğini sıfırlar (`ucinewgame` + `isready`).
   */
  newGame(signal?: AbortSignal): Promise<void> {
    const run = this.pendingOp.then(() => this.newGameSerial(signal));
    this.pendingOp = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async newGameSerial(signal?: AbortSignal): Promise<void> {
    this.stopPonder();
    if (!this.worker || !this.isReady) return;
    if (signal?.aborted) {
      throw new DOMException('Analysis cancelled', 'AbortError');
    }
    if (this.needsSync) {
      await this.waitForToken('isready', 'readyok', 10_000, signal);
      this.needsSync = false;
    }
    this.send('ucinewgame');
    await this.waitForToken('isready', 'readyok', 10_000, signal);
  }

  /**
   * Bot veya tam güç analizi için motor güç seçeneklerini (UCI_LimitStrength, UCI_Elo, Skill Level, MultiPV)
   * sıraya alarak güvenli biçimde uygular.
   */
  setStrength(
    options: StockfishStrengthOptions,
    signal?: AbortSignal
  ): Promise<void> {
    const run = this.pendingOp.then(() =>
      this.setStrengthSerial(options, signal)
    );
    this.pendingOp = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async setStrengthSerial(
    options: StockfishStrengthOptions,
    signal?: AbortSignal
  ): Promise<void> {
    this.stopPonder();
    const targetMultiPv = options.multipv ?? this.currentMultiPv;
    if (!this.worker || !this.isReady) {
      await this.init(targetMultiPv, signal);
    }
    if (signal?.aborted) {
      throw new DOMException('Analysis cancelled', 'AbortError');
    }

    if (this.needsSync) {
      await this.waitForToken('isready', 'readyok', 10_000, signal);
      this.needsSync = false;
    }

    this.send(
      `setoption name UCI_LimitStrength value ${options.limitStrength ? 'true' : 'false'}`
    );
    if (options.limitStrength && options.elo !== undefined) {
      const clampedElo = Math.max(1320, Math.min(3190, Math.round(options.elo)));
      this.send(`setoption name UCI_Elo value ${clampedElo}`);
    }
    if (options.skillLevel !== undefined) {
      const clampedSkill = Math.max(0, Math.min(20, Math.round(options.skillLevel)));
      this.send(`setoption name Skill Level value ${clampedSkill}`);
    }
    if (options.multipv !== undefined && options.multipv !== this.currentMultiPv) {
      this.send(`setoption name MultiPV value ${options.multipv}`);
      this.currentMultiPv = options.multipv;
    }
    await this.waitForToken('isready', 'readyok', 10_000, signal);
  }

  /**
   * Resets engine to full strength (`UCI_LimitStrength = false`, `Skill Level = 20`).
   * Called before Match Autopsy starts or when leaving bot mode.
   */
  resetFullStrength(
    multipv = DEFAULT_MULTIPV,
    signal?: AbortSignal
  ): Promise<void> {
    return this.setStrength(
      {
        limitStrength: false,
        skillLevel: 20,
        multipv,
      },
      signal
    );
  }

  private send(command: string): void {
    if (!this.worker) {
      throw new Error('Stockfish Worker is not initialized.');
    }
    this.worker.postMessage(command);
  }

  private waitForToken(
    command: string,
    expectedToken: string,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<void> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('Analiz iptal edildi', 'AbortError'));
    }

    return new Promise((resolve, reject) => {
      let settled = false;

      const cleanup = () => {
        clearTimeout(timer);
        this.listeners.delete(onLine);
        this.errorListeners.delete(onError);
        signal?.removeEventListener('abort', onAbort);
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`Stockfish response timeout (${expectedToken})`));
      }, timeoutMs);

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Analiz iptal edildi', 'AbortError'));
      };

      const onError = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const onLine = (line: string) => {
        if (settled) return;
        if (line.trim() === expectedToken || line.startsWith(`${expectedToken} `)) {
          settled = true;
          cleanup();
          resolve();
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      this.listeners.add(onLine);
      this.errorListeners.add(onError);
      this.send(command);
    });
  }

  evaluatePosition(
    fen: string,
    depth = DEFAULT_ANALYSIS_DEPTH,
    signal?: AbortSignal
  ): Promise<PositionEval> {
    // Eşzamanlı çağrıların dinleyici çakışmasını önlemek için istekleri sıraya al
    const run = this.pendingOp.then(() =>
      this.runSearchSerial({
        positionCommand: `position fen ${fen}`,
        fen,
        turn: getTurn(fen),
        search: { mode: 'depth', depth },
        signal,
      })
    );
    this.pendingOp = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  /**
   * Tam hamle geçmişi (`position startpos moves ...` veya `position fen ... moves ...`)
   * ve esnek arama kısıtıyla (`depth`, `movetime`, `clock`) değerlendirme yapar.
   * Üçlü konum tekrarının motor tarafından eksiksiz görülmesini sağlar.
   */
  evaluateWithHistory(
    options: EvaluateWithHistoryOptions
  ): Promise<ExtendedPositionEval> {
    const run = this.pendingOp.then(() => {
      const { fen, turn } = deriveFenAndTurn(
        options.startFen,
        options.uciMoves,
        options.currentFen
      );
      const positionCommand = buildPositionCommand(
        options.startFen,
        options.uciMoves
      );
      return this.runSearchSerial({
        positionCommand,
        fen,
        turn,
        search: options.search,
        signal: options.signal,
        onInfo: options.onInfo,
      });
    });
    this.pendingOp = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async runSearchSerial(params: {
    positionCommand: string;
    fen: string;
    turn: PieceColor;
    search: SearchSpec;
    signal?: AbortSignal;
    onInfo?: (info: SearchInfoUpdate) => void;
  }): Promise<ExtendedPositionEval> {
    this.stopPonder();

    if (!this.worker || !this.isReady) {
      await this.init(this.currentMultiPv, params.signal);
    }
    if (params.signal?.aborted) {
      throw new DOMException('Analiz iptal edildi', 'AbortError');
    }

    // Önceki iptal edilen aramadan veya durdurulan ponder'dan kalan gecikmiş satırları temizle
    if (this.needsSync) {
      await this.waitForToken('isready', 'readyok', 10_000, params.signal);
      this.needsSync = false;
    }

    const { positionCommand, fen, turn, search, signal, onInfo } = params;
    const goCommand = buildGoCommand(search, false);

    return new Promise<ExtendedPositionEval>((resolve, reject) => {
      const linesByDepth = new Map<number, Map<number, PvLine>>();
      let terminalScore: EvalScore | null = null;
      let lastNps: number | undefined;
      let settled = false;
      let maxTimeTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (maxTimeTimer !== null) {
          clearTimeout(maxTimeTimer);
          maxTimeTimer = null;
        }
        this.listeners.delete(onLine);
        this.errorListeners.delete(onWorkerError);
        signal?.removeEventListener('abort', onAbort);
      };

      const onWorkerError = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        this.needsSync = true;
        try {
          this.send('stop');
        } catch {
          // Worker kapanmış olabilir
        }
        reject(new DOMException('Analiz iptal edildi', 'AbortError'));
      };

      const onLine = (line: string) => {
        if (settled) return;

        const info = parseInfoLine(line, turn);
        if (info) {
          if (info.nps !== undefined) {
            lastNps = info.nps;
          }
          if (info.pv.length === 0) {
            terminalScore = info.score;
            return;
          }
          let byMultiPv = linesByDepth.get(info.depth);
          if (!byMultiPv) {
            byMultiPv = new Map<number, PvLine>();
            linesByDepth.set(info.depth, byMultiPv);
          }
          byMultiPv.set(info.multipv, {
            multipv: info.multipv,
            depth: info.depth,
            score: info.score,
            bestMoveUci: info.pv[0],
            pv: info.pv,
          });
          onInfo?.({
            depth: info.depth,
            multipv: info.multipv,
            score: info.score,
            pv: info.pv,
            ...(info.nps !== undefined ? { nps: info.nps } : {}),
          });
          return;
        }

        const bestParsed = parseBestMoveLine(line);
        if (bestParsed) {
          settled = true;
          cleanup();
          const { bestMoveUci, ponderMoveUci } = bestParsed;

          const { lines: consistentLines, primaryLine } = selectConsistentPvLines(
            linesByDepth,
            bestMoveUci
          );

          const score: EvalScore =
            primaryLine?.score ?? terminalScore ?? { type: 'cp', value: 0 };
          const fallbackDepth = search.mode === 'depth' ? search.depth : 0;
          const resolvedDepth =
            primaryLine?.depth ??
            (terminalScore || !bestMoveUci ? 0 : fallbackDepth);

          resolve({
            fen,
            depth: resolvedDepth,
            lines: consistentLines,
            bestMoveUci: bestMoveUci || primaryLine?.bestMoveUci || '',
            score,
            winPercentWhite: scoreToWinPercentWhite(score),
            ...(ponderMoveUci ? { ponderMoveUci } : {}),
            ...(lastNps !== undefined ? { nps: lastNps } : {}),
          });
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      this.listeners.add(onLine);
      this.errorListeners.add(onWorkerError);

      if (search.mode === 'clock' && search.maxMovetimeMs && search.maxMovetimeMs > 0) {
        maxTimeTimer = setTimeout(() => {
          if (settled) return;
          try {
            this.send('stop');
          } catch {
            // yoksay
          }
        }, Math.max(120, Math.round(search.maxMovetimeMs)));
      }

      this.send(positionCommand);
      this.send(goCommand);
    });
  }

  /**
   * Aktif ponder hedefini döndürür (oyuncunun oynadığı hamlenin tahminle eşleşip eşleşmediğini kontrol etmek için).
   */
  getPonderTarget(): {
    startFen: string;
    uciMoves: readonly string[];
    ponderMoveUci: string;
  } | null {
    if (!this.activePonder) return null;
    return {
      startFen: this.activePonder.startFen,
      uciMoves: this.activePonder.uciMoves,
      ponderMoveUci: this.activePonder.ponderMoveUci,
    };
  }

  /**
   * Rakip düşünürken beklenen hamle üzerinden arka plan ponder araması başlatır.
   * Sekme gizliyse (`document.hidden === true`) pil/CPU koruması için başlamaz.
   */
  startPonder(options: PonderStartOptions): Promise<boolean> {
    const run = this.pendingOp.then(() => this.startPonderSerial(options));
    this.pendingOp = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async startPonderSerial(
    options: PonderStartOptions
  ): Promise<boolean> {
    this.stopPonder();

    if (
      !this.worker ||
      !this.isReady ||
      !this.currentPonder ||
      !options.ponderMoveUci
    ) {
      return false;
    }

    if (typeof document !== 'undefined' && document.hidden) {
      return false;
    }

    if (this.needsSync) {
      try {
        await this.waitForToken('isready', 'readyok', 5_000);
        this.needsSync = false;
      } catch {
        return false;
      }
    }

    if (
      !this.worker ||
      !this.isReady ||
      (typeof document !== 'undefined' && document.hidden)
    ) {
      return false;
    }

    const ponderMoves = [...options.uciMoves.filter(Boolean), options.ponderMoveUci];
    const { fen, turn } = deriveFenAndTurn(
      options.startFen,
      ponderMoves,
      options.currentFenAfterPonder
    );

    const linesByDepth = new Map<number, Map<number, PvLine>>();

    const state: ActivePonderState = {
      startFen: options.startFen,
      uciMoves: ponderMoves,
      ponderMoveUci: options.ponderMoveUci,
      fen,
      turn,
      sentWithSearch: Boolean(options.search),
      linesByDepth,
      terminalScore: null,
      lastNps: undefined,
      maxDepthSeen: 0,
      onInfo: options.onInfo,
      completedEval: null,
      listener: () => {},
    };

    state.listener = (line: string) => {
      if (this.activePonder !== state) return;

      const info = parseInfoLine(line, turn);
      if (info) {
        if (info.nps !== undefined) {
          state.lastNps = info.nps;
        }
        if (info.pv.length === 0) {
          state.terminalScore = info.score;
          return;
        }
        if (info.depth > state.maxDepthSeen) {
          state.maxDepthSeen = info.depth;
        }
        let byMultiPv = state.linesByDepth.get(info.depth);
        if (!byMultiPv) {
          byMultiPv = new Map<number, PvLine>();
          state.linesByDepth.set(info.depth, byMultiPv);
        }
        byMultiPv.set(info.multipv, {
          multipv: info.multipv,
          depth: info.depth,
          score: info.score,
          bestMoveUci: info.pv[0],
          pv: info.pv,
        });
        state.onInfo?.({
          depth: info.depth,
          multipv: info.multipv,
          score: info.score,
          pv: info.pv,
          ...(info.nps !== undefined ? { nps: info.nps } : {}),
        });
        return;
      }

      const bestParsed = parseBestMoveLine(line);
      if (bestParsed) {
        this.listeners.delete(state.listener);
        const { lines: consistentLines, primaryLine } = selectConsistentPvLines(
          state.linesByDepth,
          bestParsed.bestMoveUci
        );
        const score: EvalScore =
          primaryLine?.score ?? state.terminalScore ?? { type: 'cp', value: 0 };
        state.completedEval = {
          fen: state.fen,
          depth: primaryLine?.depth ?? 0,
          lines: consistentLines,
          bestMoveUci: bestParsed.bestMoveUci || primaryLine?.bestMoveUci || '',
          score,
          winPercentWhite: scoreToWinPercentWhite(score),
          ...(bestParsed.ponderMoveUci
            ? { ponderMoveUci: bestParsed.ponderMoveUci }
            : {}),
          ...(state.lastNps !== undefined ? { nps: state.lastNps } : {}),
        };
      }
    };

    this.activePonder = state;
    this.listeners.add(state.listener);
    this.bindVisibilityListener();

    this.send(buildPositionCommand(options.startFen, ponderMoves));
    this.send(
      options.search ? buildGoCommand(options.search, true) : 'go ponder'
    );
    return true;
  }

  /**
   * Oyuncu tahmin edilen ponder hamlesini oynadıysa arka plan aramasını canlı aramaya çevirir (`ponderhit`).
   * Aktif ponder yoksa `null` döner ve çağıran taraf normal `evaluateWithHistory` çalıştırır.
   */
  ponderHit(
    search: SearchSpec,
    signal?: AbortSignal,
    onInfo?: (info: SearchInfoUpdate) => void
  ): Promise<ExtendedPositionEval | null> {
    const run = this.pendingOp.then(() =>
      this.ponderHitSerial(search, signal, onInfo)
    );
    this.pendingOp = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async ponderHitSerial(
    search: SearchSpec,
    signal?: AbortSignal,
    onInfo?: (info: SearchInfoUpdate) => void
  ): Promise<ExtendedPositionEval | null> {
    const ponder = this.activePonder;
    if (!ponder || !this.worker || !this.isReady) {
      return null;
    }

    if (signal?.aborted) {
      this.stopPonder();
      throw new DOMException('Analiz iptal edildi', 'AbortError');
    }

    // Ponder sırasında arama zaten sonuçlandıysa hemen dön
    if (ponder.completedEval) {
      this.listeners.delete(ponder.listener);
      this.activePonder = null;
      return ponder.completedEval;
    }

    this.listeners.delete(ponder.listener);
    this.activePonder = null;

    return new Promise<ExtendedPositionEval>((resolve, reject) => {
      const { linesByDepth, turn, fen } = ponder;
      let terminalScore = ponder.terminalScore;
      let lastNps = ponder.lastNps;
      let settled = false;
      let stopSent = false;
      let stopTimer: ReturnType<typeof setTimeout> | null = null;

      const sendStopOnce = () => {
        if (stopSent || settled) return;
        stopSent = true;
        try {
          this.send('stop');
        } catch {
          // yoksay
        }
      };

      const cleanup = () => {
        if (stopTimer !== null) {
          clearTimeout(stopTimer);
          stopTimer = null;
        }
        this.listeners.delete(onLine);
        this.errorListeners.delete(onWorkerError);
        signal?.removeEventListener('abort', onAbort);
      };

      const onWorkerError = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        this.needsSync = true;
        sendStopOnce();
        reject(new DOMException('Analiz iptal edildi', 'AbortError'));
      };

      const onLine = (line: string) => {
        if (settled) return;

        const info = parseInfoLine(line, turn);
        if (info) {
          if (info.nps !== undefined) {
            lastNps = info.nps;
          }
          if (info.pv.length === 0) {
            terminalScore = info.score;
            return;
          }
          let byMultiPv = linesByDepth.get(info.depth);
          if (!byMultiPv) {
            byMultiPv = new Map<number, PvLine>();
            linesByDepth.set(info.depth, byMultiPv);
          }
          byMultiPv.set(info.multipv, {
            multipv: info.multipv,
            depth: info.depth,
            score: info.score,
            bestMoveUci: info.pv[0],
            pv: info.pv,
          });
          onInfo?.({
            depth: info.depth,
            multipv: info.multipv,
            score: info.score,
            pv: info.pv,
            ...(info.nps !== undefined ? { nps: info.nps } : {}),
          });
          if (search.mode === 'depth' && info.depth >= search.depth) {
            sendStopOnce();
          }
          return;
        }

        const bestParsed = parseBestMoveLine(line);
        if (bestParsed) {
          settled = true;
          cleanup();
          const { lines: consistentLines, primaryLine } = selectConsistentPvLines(
            linesByDepth,
            bestParsed.bestMoveUci
          );
          const score: EvalScore =
            primaryLine?.score ?? terminalScore ?? { type: 'cp', value: 0 };
          resolve({
            fen,
            depth: primaryLine?.depth ?? ponder.maxDepthSeen,
            lines: consistentLines,
            bestMoveUci: bestParsed.bestMoveUci || primaryLine?.bestMoveUci || '',
            score,
            winPercentWhite: scoreToWinPercentWhite(score),
            ...(bestParsed.ponderMoveUci
              ? { ponderMoveUci: bestParsed.ponderMoveUci }
              : {}),
            ...(lastNps !== undefined ? { nps: lastNps } : {}),
          });
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      this.listeners.add(onLine);
      this.errorListeners.add(onWorkerError);

      this.send('ponderhit');

      if (search.mode === 'depth') {
        if (ponder.maxDepthSeen >= search.depth) {
          sendStopOnce();
        }
      } else if (search.mode === 'movetime') {
        stopTimer = setTimeout(
          sendStopOnce,
          Math.max(120, Math.round(search.movetimeMs))
        );
      } else if (search.mode === 'clock') {
        if (ponder.sentWithSearch) {
          if (search.maxMovetimeMs && search.maxMovetimeMs > 0) {
            stopTimer = setTimeout(
              sendStopOnce,
              Math.max(150, Math.round(search.maxMovetimeMs))
            );
          }
        } else {
          const myTime = turn === 'w' ? search.wtimeMs : search.btimeMs;
          const myInc = turn === 'w' ? search.wincMs : search.bincMs;
          const budget = Math.max(
            120,
            Math.min(
              search.maxMovetimeMs ?? 2400,
              Math.round(myTime / 28 + myInc * 0.7)
            )
          );
          stopTimer = setTimeout(sendStopOnce, budget);
        }
      }
    });
  }

  /**
   * Arka plan ponder aramasını güvenli biçimde durdurur.
   */
  stopPonder(): void {
    const ponder = this.activePonder;
    if (!ponder) return;
    this.activePonder = null;
    this.listeners.delete(ponder.listener);
    if (!ponder.completedEval && this.worker) {
      this.needsSync = true;
      try {
        this.send('stop');
      } catch {
        // Worker kapanmış olabilir
      }
    }
  }

  terminate(): void {
    this.stopPonder();
    this.unbindVisibilityListener();
    this.listeners.clear();
    this.errorListeners.clear();
    this.needsSync = false;
    this.currentHashMb = null;
    this.currentThreads = 1;
    this.currentPonder = false;
    this.currentMoveOverheadMs = null;
    if (this.worker) {
      try {
        this.worker.postMessage('quit');
      } catch {
        // yoksay
      }
      this.worker.terminate();
      this.worker = null;
    }
    this.isReady = false;
  }
}
