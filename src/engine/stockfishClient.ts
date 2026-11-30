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
  if (line.includes('upperbound') || line.includes('lowerbound')) {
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

  // Stockfish skoru hamle sırasındaki tarafın bakış açısından verir -> Beyaz perspektifine çevir
  const sign: 1 | -1 = turn === 'w' ? 1 : -1;

  // Terminal mat konumu (info depth 0 score mate 0, pv yok): hamle sırasındaki taraf mat olmuştur
  if (!pvMatch) {
    if (rawType === 'mate' && rawValue === 0) {
      return {
        depth,
        multipv,
        score: { type: 'mate', value: turn === 'w' ? -1 : 1 },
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
 * Single-threaded Stockfish 19 Lite WASM Web Worker istemcisi.
 * SharedArrayBuffer veya COOP/COEP başlığı gerektirmez.
 */
export class StockfishClient {
  private worker: Worker | null = null;
  private isReady = false;
  private listeners = new Set<(line: string) => void>();
  private errorListeners = new Set<(err: Error) => void>();

  async init(multipv = DEFAULT_MULTIPV): Promise<void> {
    if (this.worker && this.isReady) return;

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

    await this.waitForToken('uci', 'uciok', 15_000);
    this.send(`setoption name MultiPV value ${multipv}`);
    this.send('ucinewgame');
    await this.waitForToken('isready', 'readyok', 10_000);
    this.isReady = true;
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
    timeoutMs: number
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.listeners.delete(onLine);
        this.errorListeners.delete(onError);
      };

      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Stockfish yanıt zaman aşımı (${expectedToken})`));
      }, timeoutMs);

      const onError = (err: Error) => {
        cleanup();
        reject(err);
      };

      const onLine = (line: string) => {
        if (line.trim() === expectedToken || line.startsWith(`${expectedToken} `)) {
          cleanup();
          resolve();
        }
      };

      this.listeners.add(onLine);
      this.errorListeners.add(onError);
      this.send(command);
    });
  }

  async evaluatePosition(
    fen: string,
    depth = DEFAULT_ANALYSIS_DEPTH,
    signal?: AbortSignal
  ): Promise<PositionEval> {
    if (!this.worker || !this.isReady) {
      await this.init();
    }
    if (signal?.aborted) {
      throw new DOMException('Analiz iptal edildi', 'AbortError');
    }

    const turn = getTurn(fen);

    return new Promise<PositionEval>((resolve, reject) => {
      const linesByMultiPv = new Map<number, PvLine>();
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
          const prev = linesByMultiPv.get(info.multipv);
          if (!prev || info.depth >= prev.depth) {
            linesByMultiPv.set(info.multipv, {
              multipv: info.multipv,
              depth: info.depth,
              score: info.score,
              bestMoveUci: info.pv[0],
              pv: info.pv,
            });
          }
          return;
        }

        if (line.startsWith('bestmove ')) {
          settled = true;
          cleanup();
          const bestToken = line.split(/\s+/)[1] ?? '';
          const bestMoveUci = bestToken === '(none)' ? '' : bestToken;

          const allLines = Array.from(linesByMultiPv.values()).sort(
            (a, b) => a.multipv - b.multipv
          );
          const primary = allLines[0];
          const primaryDepth = primary?.depth ?? depth;

          // Eski derinlikte kalmış ikincil MultiPV satırlarını filtrele
          const consistentLines = primary
            ? allLines.filter(
                (l) => l.multipv === 1 || Math.abs(l.depth - primaryDepth) <= 1
              )
            : allLines;

          // bestmove ile eşleşen satır varsa onu önceliklendir, yoksa multipv 1 kullan
          const matchedLine = bestMoveUci
            ? consistentLines.find((l) => l.bestMoveUci === bestMoveUci)
            : undefined;
          const primaryLine =
            matchedLine && matchedLine.multipv === 1 ? matchedLine : primary;

          const score: EvalScore =
            primaryLine?.score ?? terminalScore ?? { type: 'cp', value: 0 };

          resolve({
            fen,
            depth: primaryLine?.depth ?? (terminalScore ? 0 : depth),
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
