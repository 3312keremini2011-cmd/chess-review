import type { PieceColor } from '../types/chess';
import type { EvalScore, PositionEval, PvLine } from '../types/review';
import { getTurn } from '../core/chessRules';
import { scoreToWinPercentWhite } from './classification';

export const ENGINE_WORKER_URL = '/engine/stockfish-19-lite-single.js';
export const DEFAULT_ANALYSIS_DEPTH = 12;
export const DEFAULT_MULTIPV = 2;

export interface ParsedInfoLine {
  depth: number;
  multipv: number;
  score: EvalScore;
  pv: string[];
}

function normalizeSignedValue(rawValue: number, sign: 1 | -1): number {
  const scaled = rawValue * sign;
  return scaled === 0 ? 0 : scaled;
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
  const pvMatch = line.match(/\bpv\s+(.+)$/);

  if (!depthMatch || !scoreMatch) return null;

  const depth = Number(depthMatch[1]);
  const multipv = multipvMatch ? Number(multipvMatch[1]) : 1;
  const rawType = scoreMatch[1] as 'cp' | 'mate';
  const rawValue = Number(scoreMatch[2]);

  if (!Number.isFinite(depth) || !Number.isFinite(multipv) || !Number.isFinite(rawValue)) {
    return null;
  }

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
      };
    }
    if (rawType === 'cp' && rawValue === 0 && depth === 0) {
      return {
        depth: 0,
        multipv,
        score: { type: 'cp', value: 0 },
        pv: [],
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

  return { depth, multipv, score, pv };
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

export interface StockfishStrengthOptions {
  limitStrength: boolean;
  elo?: number;
  skillLevel?: number;
  multipv?: number;
}

/**
 * Single-threaded Stockfish 19 Lite WASM Web Worker istemcisi.
 * SharedArrayBuffer veya COOP/COEP başlığı gerektirmez.
 */
export class StockfishClient {
  private worker: Worker | null = null;
  private isReady = false;
  private currentMultiPv = DEFAULT_MULTIPV;
  private needsSync = false;
  private pendingOp: Promise<void> = Promise.resolve();
  private listeners = new Set<(line: string) => void>();
  private errorListeners = new Set<(err: Error) => void>();

  async init(multipv = DEFAULT_MULTIPV, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw new DOMException('Analiz iptal edildi', 'AbortError');
    }

    if (this.worker && this.isReady) {
      if (this.currentMultiPv !== multipv) {
        this.send(`setoption name MultiPV value ${multipv}`);
        await this.waitForToken('isready', 'readyok', 10_000, signal);
        this.currentMultiPv = multipv;
      }
      return;
    }

    try {
      this.worker = new Worker(ENGINE_WORKER_URL);
      this.worker.onmessage = (event: MessageEvent<unknown>) => {
        const text = typeof event.data === 'string' ? event.data : String(event.data ?? '');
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
            ? `Stockfish Worker hatası: ${event.message}`
            : 'Stockfish Worker başlatılamadı.'
        );
        this.isReady = false;
        for (const fn of this.errorListeners) {
          fn(err);
        }
      };

      await this.waitForToken('uci', 'uciok', 15_000, signal);
      this.send('setoption name UCI_LimitStrength value false');
      this.send('setoption name Skill Level value 20');
      this.send(`setoption name MultiPV value ${multipv}`);
      this.send('ucinewgame');
      await this.waitForToken('isready', 'readyok', 10_000, signal);
      this.currentMultiPv = multipv;
      this.needsSync = false;
      this.isReady = true;
    } catch (err) {
      this.terminate();
      throw err;
    }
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
    const targetMultiPv = options.multipv ?? this.currentMultiPv;
    if (!this.worker || !this.isReady) {
      await this.init(targetMultiPv, signal);
    }
    if (signal?.aborted) {
      throw new DOMException('Analiz iptal edildi', 'AbortError');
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
   * Motoru tam güce sıfırlar (`UCI_LimitStrength = false`, `Skill Level = 20`).
   * Game Review başlamadan önce veya bot modundan çıkılırken çağrılır.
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
      throw new Error('Stockfish Worker başlatılmadı.');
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
        reject(new Error(`Stockfish yanıt zaman aşımı (${expectedToken})`));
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
      this.evaluatePositionSerial(fen, depth, signal)
    );
    this.pendingOp = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async evaluatePositionSerial(
    fen: string,
    depth: number,
    signal?: AbortSignal
  ): Promise<PositionEval> {
    if (!this.worker || !this.isReady) {
      await this.init(this.currentMultiPv, signal);
    }
    if (signal?.aborted) {
      throw new DOMException('Analiz iptal edildi', 'AbortError');
    }

    // Önceki iptal edilen aramadan kalan gecikmiş info/bestmove satırlarını temizle
    if (this.needsSync) {
      await this.waitForToken('isready', 'readyok', 10_000, signal);
      this.needsSync = false;
    }

    const turn = getTurn(fen);

    return new Promise<PositionEval>((resolve, reject) => {
      const linesByDepth = new Map<number, Map<number, PvLine>>();
      let terminalScore: EvalScore | null = null;
      let settled = false;

      const cleanup = () => {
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
          return;
        }

        if (line.startsWith('bestmove ')) {
          settled = true;
          cleanup();
          const bestToken = line.split(/\s+/)[1] ?? '';
          const bestMoveUci = bestToken === '(none)' ? '' : bestToken;

          const { lines: consistentLines, primaryLine } = selectConsistentPvLines(
            linesByDepth,
            bestMoveUci
          );

          const score: EvalScore =
            primaryLine?.score ?? terminalScore ?? { type: 'cp', value: 0 };
          const resolvedDepth =
            primaryLine?.depth ?? (terminalScore || !bestMoveUci ? 0 : depth);

          resolve({
            fen,
            depth: resolvedDepth,
            lines: consistentLines,
            bestMoveUci: bestMoveUci || primaryLine?.bestMoveUci || '',
            score,
            winPercentWhite: scoreToWinPercentWhite(score),
          });
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      this.listeners.add(onLine);
      this.errorListeners.add(onWorkerError);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth}`);
    });
  }

  terminate(): void {
    this.listeners.clear();
    this.errorListeners.clear();
    this.needsSync = false;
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
