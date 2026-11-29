import type { PieceColor } from '../types/chess';
import type { EvalScore, PositionEval, PvLine } from '../types/review';
import { getTurn } from '../core/chessRules';
import { scoreToWinPercentWhite } from './classification';

export const ENGINE_WORKER_URL = '/engine/stockfish-19-lite-single.js';
export const DEFAULT_ANALYSIS_DEPTH = 12;
export const DEFAULT_MULTIPV = 2;

interface ParsedInfoLine {
  depth: number;
  multipv: number;
  score: EvalScore;
  pv: string[];
}

function parseInfoLine(line: string, turn: PieceColor): ParsedInfoLine | null {
  if (!line.startsWith('info ') || !line.includes(' score ') || !line.includes(' pv ')) {
    return null;
  }
  if (line.includes('upperbound') || line.includes('lowerbound')) {
    return null;
  }

  const depthMatch = line.match(/\bdepth\s+(\d+)/);
  const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const pvMatch = line.match(/\bpv\s+(.+)$/);

  if (!depthMatch || !scoreMatch || !pvMatch) return null;

  const depth = Number(depthMatch[1]);
  const multipv = multipvMatch ? Number(multipvMatch[1]) : 1;
  const rawType = scoreMatch[1] as 'cp' | 'mate';
  const rawValue = Number(scoreMatch[2]);

  // Stockfish skoru hamle sırasındaki tarafın bakış açısından verir -> Beyaz perspektifine çevir
  const sign = turn === 'w' ? 1 : -1;
  const score: EvalScore = {
    type: rawType,
    value: rawValue * sign,
  };

  const pv = pvMatch[1].trim().split(/\s+/);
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

    await this.waitForToken('uci', 'uciok', 15_000);
    this.send(`setoption name MultiPV value ${multipv}`);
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
      const timer = setTimeout(() => {
        this.listeners.delete(onLine);
        reject(new Error(`Stockfish yanıt zaman aşımı (${expectedToken})`));
      }, timeoutMs);

      const onLine = (line: string) => {
        if (line.trim() === expectedToken || line.startsWith(`${expectedToken} `)) {
          clearTimeout(timer);
          this.listeners.delete(onLine);
          resolve();
        }
      };

      this.listeners.add(onLine);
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
      let settled = false;

      const cleanup = () => {
        this.listeners.delete(onLine);
        signal?.removeEventListener('abort', onAbort);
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

          const sortedLines = Array.from(linesByMultiPv.values()).sort(
            (a, b) => a.multipv - b.multipv
          );
          const primary = sortedLines[0];
          const score: EvalScore = primary?.score ?? { type: 'cp', value: 0 };

          resolve({
            fen,
            depth: primary?.depth ?? depth,
            lines: sortedLines,
            bestMoveUci: bestMoveUci || primary?.bestMoveUci || '',
            score,
            winPercentWhite: scoreToWinPercentWhite(score),
          });
        }
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      this.listeners.add(onLine);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth}`);
    });
  }

  terminate(): void {
    this.listeners.clear();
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
