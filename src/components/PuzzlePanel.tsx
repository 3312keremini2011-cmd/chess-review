import type { ChessPuzzle } from '../data/puzzles';
import { HintIcon, NextMoveIcon, PrevMoveIcon, UndoIcon } from './Icons';

export type PuzzleStatus = 'solving' | 'wrong' | 'solved';

interface PuzzlePanelProps {
  puzzle: ChessPuzzle;
  puzzleIndex: number;
  totalPuzzles: number;
  puzzleElo: number;
  puzzleStreak: number;
  lastEloDelta: number | null;
  status: PuzzleStatus;
  showHintText: boolean;
  turnColor: 'w' | 'b';
  onRequestHint: () => void;
  onShowSolution: () => void;
  onRetry: () => void;
  onNextPuzzle: () => void;
  onPrevPuzzle: () => void;
  onBackToPlay: () => void;
}

export function PuzzlePanel({
  puzzle,
  puzzleIndex,
  totalPuzzles,
  puzzleElo,
  puzzleStreak,
  lastEloDelta,
  status,
  showHintText,
  turnColor,
  onRequestHint,
  onShowSolution,
  onRetry,
  onNextPuzzle,
  onPrevPuzzle,
  onBackToPlay,
}: PuzzlePanelProps) {
  return (
    <aside className="side-panel" aria-label="Taktik bulmaca paneli">
      <header className="panel-header">
        <div className="panel-title-row">
          <h1 className="panel-title">Taktik Bulmacalar</h1>
          <span className="mode-pill review">
            {puzzleIndex + 1} / {totalPuzzles}
          </span>
        </div>
        <div className="status-line">
          {turnColor === 'w'
            ? 'Beyaz oynar ve kazanır'
            : 'Siyah oynar ve kazanır'}
        </div>
      </header>

      <div className="puzzle-body">
        <div className="accuracy-grid">
          <div className="accuracy-card">
            <span className="accuracy-label">Bulmaca ELO</span>
            <span className="accuracy-value">
              {puzzleElo}
              {lastEloDelta !== null && (
                <span
                  className={`elo-delta ${
                    lastEloDelta >= 0 ? 'pos' : 'neg'
                  }`}
                >
                  {lastEloDelta >= 0 ? `+${lastEloDelta}` : lastEloDelta}
                </span>
              )}
            </span>
          </div>
          <div className="accuracy-card">
            <span className="accuracy-label">Seri</span>
            <span className="accuracy-value">{puzzleStreak}</span>
          </div>
        </div>

        <div className="puzzle-info-card">
          <div className="puzzle-title-line">
            <strong>{puzzle.title}</strong>
            <span className="tag-pill">{puzzle.rating} ELO</span>
          </div>
          <div className="puzzle-theme-line">Tema: {puzzle.theme}</div>
        </div>

        {/* Sabit alan rezervasyonu: geri bildirim gelince alt butonlar kaymaz */}
        <div className="puzzle-feedback-slot">
          {status === 'solved' && (
            <div className="puzzle-feedback solved" role="status">
              Tebrikler! Bulmacayı doğru çözdünüz.
            </div>
          )}
          {status === 'wrong' && (
            <div className="puzzle-feedback wrong" role="alert">
              Yanlış hamle — tekrar deneyin veya ipucu alın.
            </div>
          )}
          {showHintText && status !== 'solved' && (
            <div className="puzzle-feedback hint" role="status">
              İpucu: {puzzle.hintText}
            </div>
          )}
        </div>
      </div>

      <div className="controls-bar">
        {status === 'solved' ? (
          <button
            type="button"
            className="btn btn-primary btn-with-icon"
            onClick={onNextPuzzle}
          >
            <span>Sonraki Bulmaca</span>
            <NextMoveIcon size={15} />
          </button>
        ) : (
          <div className="controls-row">
            <button
              type="button"
              className="btn btn-with-icon"
              onClick={onRequestHint}
            >
              <HintIcon size={14} />
              <span>İpucu</span>
            </button>
            <button type="button" className="btn" onClick={onShowSolution}>
              Çözümü Göster
            </button>
          </div>
        )}

        <div className="controls-row">
          <button
            type="button"
            className="btn btn-with-icon"
            onClick={onPrevPuzzle}
          >
            <PrevMoveIcon size={15} />
            <span>Önceki</span>
          </button>
          <button
            type="button"
            className="btn btn-with-icon"
            onClick={onRetry}
          >
            <UndoIcon size={14} />
            <span>Sıfırla</span>
          </button>
        </div>

        <button type="button" className="btn" onClick={onBackToPlay}>
          Oyuna Dön
        </button>
      </div>
    </aside>
  );
}
