import { useEffect, useId, useRef, useState } from 'react';
import type { PieceColor } from '../types/chess';
import type {
  BatchGameInput,
  BatchGameSummary,
  BatchReviewDepth,
  BatchReviewProgress,
  MoveClassification,
} from '../types/review';
import { parsePgnGame, type ParsedPgnGame } from '../core/chessRules';
import { BADGE_META } from '../engine/badges';
import {
  BATCH_QUICK_COUNTS,
  BATCH_REVIEW_DEPTHS,
  clampBatchGameCount,
  DEFAULT_BATCH_REVIEW_DEPTH,
  formatEtaMs,
  MAX_BATCH_GAMES,
  MIN_BATCH_GAMES,
  runBatchGameReview,
} from '../engine/batchReview';
import {
  BadgeIcon,
  BatchAnalyzeIcon,
  SideSwatchIcon,
  StopIcon,
} from './Icons';

interface BatchReviewPanelProps {
  /** Görüntülenen oyuncu adı */
  playerName: string;
  /** Kullanılabilir maç sayısı biliniyorsa üst bilgi olarak gösterilir (yerel geçmişte) */
  availableGamesCount?: number;
  /** Seçilen N maç için `BatchGameInput[]` sağlayan fonksiyon */
  loadGames: (
    count: number,
    signal: AbortSignal,
    onFetchProgress: (collected: number, target: number) => void
  ) => Promise<BatchGameInput[]>;
  /** Listedeki bir maça tıklandığında o maçı detaylı tekil Game Review ile açar */
  onOpenSingleReview: (parsed: ParsedPgnGame, perspective: PieceColor) => void;
}

const HIGHLIGHT_BADGES: ReadonlyArray<MoveClassification> = [
  'brilliant',
  'great',
  'mistake',
  'blunder',
];

const SECONDARY_BADGES: ReadonlyArray<MoveClassification> = [
  'best',
  'good',
  'inaccuracy',
  'book',
];

function formatDateMs(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function BatchReviewPanel({
  playerName,
  availableGamesCount,
  loadGames,
  onOpenSingleReview,
}: BatchReviewPanelProps) {
  const countInputId = useId();
  const abortRef = useRef<AbortController | null>(null);

  const initialCount =
    availableGamesCount !== undefined
      ? clampBatchGameCount(Math.min(10, Math.max(MIN_BATCH_GAMES, availableGamesCount)))
      : 10;

  const [requestedCount, setRequestedCount] = useState<number>(initialCount);
  const [countInputText, setCountInputText] = useState<string>(
    String(initialCount)
  );
  const [batchDepth, setBatchDepth] = useState<BatchReviewDepth>(
    DEFAULT_BATCH_REVIEW_DEPTH
  );
  const [fetchStatus, setFetchStatus] = useState<{
    collected: number;
    target: number;
  } | null>(null);
  const [progress, setProgress] = useState<BatchReviewProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [listTab, setListTab] = useState<'best' | 'worst' | 'all'>('best');

  // Oyuncu değiştiğinde eski oturumu temizle
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setProgress(null);
    setFetchStatus(null);
    setError(null);
  }, [playerName]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const isRunning =
    progress?.status === 'fetching' ||
    progress?.status === 'loading_engine' ||
    progress?.status === 'analyzing';

  const handleSelectQuickCount = (n: number) => {
    const clamped = clampBatchGameCount(n);
    setRequestedCount(clamped);
    setCountInputText(String(clamped));
  };

  const handleCustomCountChange = (raw: string) => {
    setCountInputText(raw);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= MIN_BATCH_GAMES) {
      setRequestedCount(clampBatchGameCount(parsed));
    }
  };

  const handleCustomCountBlur = () => {
    const clamped = clampBatchGameCount(Number(countInputText));
    setRequestedCount(clamped);
    setCountInputText(String(clamped));
  };

  const handleStart = async () => {
    const targetCount = clampBatchGameCount(Number(countInputText));
    setRequestedCount(targetCount);
    setCountInputText(String(targetCount));
    setError(null);
    setListTab('best');

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setFetchStatus({ collected: 0, target: targetCount });
    setProgress({
      status: 'fetching',
      completedGames: 0,
      totalGames: targetCount,
      skippedGames: 0,
      currentGameMove: 0,
      currentGameTotalMoves: 0,
      cacheHits: 0,
      cacheSize: 0,
      elapsedMs: 0,
      estimatedRemainingMs: null,
      aggregate: {
        analyzedGames: 0,
        averageAccuracy: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        totalCounts: {
          book: 0,
          brilliant: 0,
          great: 0,
          best: 0,
          good: 0,
          inaccuracy: 0,
          mistake: 0,
          blunder: 0,
        },
        bestGames: [],
        worstGames: [],
      },
      summaries: [],
    });

    try {
      const games = await loadGames(
        targetCount,
        controller.signal,
        (collected, target) => {
          setFetchStatus({ collected, target });
        }
      );

      if (controller.signal.aborted) {
        setProgress(null);
        setFetchStatus(null);
        return;
      }

      setFetchStatus(null);

      if (games.length === 0) {
        setProgress(null);
        setError('Toplu analiz için uygun standart satranç maçı bulunamadı.');
        return;
      }

      await runBatchGameReview({
        games,
        depth: batchDepth,
        signal: controller.signal,
        onProgress: (next) => {
          setProgress(next);
        },
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setFetchStatus(null);
        return;
      }
      setFetchStatus(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Toplu analiz sırasında beklenmeyen bir hata oluştu.'
      );
      setProgress((prev) =>
        prev
          ? {
              ...prev,
              status: 'error',
              error: err instanceof Error ? err.message : String(err),
            }
          : null
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleClickSummaryGame = (summary: BatchGameSummary) => {
    const parsed = parsePgnGame(summary.pgn, summary.source);
    if (!parsed || parsed.moves.length === 0) {
      setError('Seçilen maçın PGN verisi açılamadı.');
      return;
    }
    parsed.metadata = {
      ...parsed.metadata,
      whiteName:
        summary.playerColor === 'w'
          ? summary.playerName
          : summary.opponentName,
      blackName:
        summary.playerColor === 'b'
          ? summary.playerName
          : summary.opponentName,
      whiteElo:
        summary.playerColor === 'w'
          ? summary.playerElo
          : summary.opponentElo,
      blackElo:
        summary.playerColor === 'b'
          ? summary.playerElo
          : summary.opponentElo,
      source: summary.source,
    };
    onOpenSingleReview(parsed, summary.playerColor);
  };

  const progressPct =
    progress && progress.totalGames > 0
      ? Math.min(
          100,
          Math.round((progress.completedGames / progress.totalGames) * 100)
        )
      : 0;

  const hasResults = Boolean(progress && progress.aggregate.analyzedGames > 0);

  const visibleGames: BatchGameSummary[] = (() => {
    if (!progress) return [];
    if (listTab === 'best') return progress.aggregate.bestGames;
    if (listTab === 'worst') return progress.aggregate.worstGames;
    return progress.summaries;
  })();

  const disableStart =
    isRunning ||
    (availableGamesCount !== undefined && availableGamesCount < MIN_BATCH_GAMES);

  return (
    <div className="batch-panel">
      {/* Üst Kontrol Kartı */}
      <div className="batch-config-card">
        <div className="batch-config-row">
          <div className="batch-field">
            <span className="batch-field-label">
              Maç Sayısı ({MIN_BATCH_GAMES}–{MAX_BATCH_GAMES})
            </span>
            <div className="batch-count-controls">
              <div className="batch-quick-chips" role="group" aria-label="Hızlı maç sayısı">
                {BATCH_QUICK_COUNTS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={
                      isRunning ||
                      (availableGamesCount !== undefined &&
                        availableGamesCount < n)
                    }
                    className={`chip-btn${requestedCount === n ? ' active' : ''}`}
                    aria-pressed={requestedCount === n}
                    onClick={() => handleSelectQuickCount(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <label htmlFor={countInputId} className="sr-only">
                Özel maç sayısı
              </label>
              <input
                id={countInputId}
                type="number"
                className="text-input batch-count-input"
                min={MIN_BATCH_GAMES}
                max={
                  availableGamesCount !== undefined
                    ? Math.max(MIN_BATCH_GAMES, Math.min(MAX_BATCH_GAMES, availableGamesCount))
                    : MAX_BATCH_GAMES
                }
                value={countInputText}
                disabled={isRunning}
                onChange={(e) => handleCustomCountChange(e.target.value)}
                onBlur={handleCustomCountBlur}
                aria-label="Özel maç sayısı"
              />
            </div>
          </div>

          <div className="batch-field">
            <span className="batch-field-label">
              Toplu Derinlik (MultiPV 1)
            </span>
            <div
              className="depth-selector"
              role="group"
              aria-label="Toplu analiz derinliği"
            >
              {BATCH_REVIEW_DEPTHS.map((opt) => (
                <button
                  key={opt.depth}
                  type="button"
                  disabled={isRunning}
                  className={`depth-opt-btn${batchDepth === opt.depth ? ' active' : ''}`}
                  aria-pressed={batchDepth === opt.depth}
                  onClick={() => setBatchDepth(opt.depth)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="batch-action-row">
          <div className="batch-hint-text">
            {availableGamesCount !== undefined &&
            availableGamesCount < MIN_BATCH_GAMES ? (
              <span>
                Toplu analiz için en az {MIN_BATCH_GAMES} kayıtlı maç gereklidir
                (mevcut: {availableGamesCount}).
              </span>
            ) : (
              <span>
                <strong>{playerName}</strong> oyuncusunun son{' '}
                <strong>{requestedCount}</strong> maçı ortak FEN önbelleğiyle
                taranır.
              </span>
            )}
          </div>

          {isRunning ? (
            <button
              type="button"
              className="btn btn-sm btn-danger btn-with-icon"
              onClick={handleStop}
            >
              <StopIcon size={12} />
              <span>Durdur</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-primary btn-with-icon"
              disabled={disableStart}
              onClick={() => void handleStart()}
            >
              <BatchAnalyzeIcon size={14} />
              <span>Toplu Analizi Başlat</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="field-error" role="alert">
          {error}
        </div>
      )}

      {/* Canlı İlerleme Çubuğu */}
      {progress && (
        <div className="batch-progress-card" role="status" aria-live="polite">
          <div className="batch-progress-header">
            <span className="batch-progress-title">
              {progress.status === 'fetching' && fetchStatus
                ? `Arşivden maçlar toplanıyor (${fetchStatus.collected} / ${fetchStatus.target})...`
                : progress.status === 'loading_engine'
                  ? 'Stockfish 19 Lite motoru hazırlanıyor...'
                  : progress.status === 'analyzing'
                    ? `${progress.completedGames} / ${progress.totalGames} maç tamamlandı`
                    : progress.status === 'stopped'
                      ? `Durduruldu — ${progress.aggregate.analyzedGames} / ${progress.totalGames} maç analiz edildi`
                      : progress.status === 'done'
                        ? `Tamamlandı — ${progress.aggregate.analyzedGames} / ${progress.totalGames} maç analiz edildi`
                        : 'Hata oluştu'}
            </span>
            <span className="mono batch-progress-pct">%{progressPct}</span>
          </div>

          <div className="progress-track">
            <div
              className={`progress-fill${progress.status === 'stopped' ? ' is-stopped' : ''}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="batch-progress-meta">
            {isRunning ? (
              <span>
                Tahmini kalan süre:{' '}
                <strong className="mono">
                  {formatEtaMs(progress.estimatedRemainingMs)}
                </strong>
              </span>
            ) : (
              <span>
                Süre:{' '}
                <strong className="mono">
                  {formatEtaMs(progress.elapsedMs).replace(/^~/, '')}
                </strong>
              </span>
            )}
            <span className="muted">
              Önbellek isabeti:{' '}
              <strong className="mono">{progress.cacheHits}</strong>
              {progress.skippedGames > 0 && (
                <> · Atlanan: {progress.skippedGames}</>
              )}
            </span>
          </div>
        </div>
      )}

      {/* Toplu Performans Karnesi (durdurulsa bile o ana kadarki sonuçları gösterir) */}
      {hasResults && progress && (
        <div className="batch-report">
          <div className="batch-kpi-grid">
            <div className="batch-kpi-card is-accent">
              <span className="batch-kpi-label">Ortalama Doğruluk</span>
              <span className="batch-kpi-value mono">
                %{progress.aggregate.averageAccuracy.toFixed(1)}
              </span>
              <span className="batch-kpi-sub">
                {progress.aggregate.analyzedGames} maç · Derinlik {batchDepth}
              </span>
            </div>

            <div className="batch-kpi-card">
              <span className="batch-kpi-label">Sonuç Dağılımı</span>
              <div className="batch-wdl-row mono">
                <span className="wdl-w">{progress.aggregate.wins}G</span>
                <span className="wdl-d">{progress.aggregate.draws}B</span>
                <span className="wdl-l">{progress.aggregate.losses}M</span>
              </div>
              <span className="batch-kpi-sub">
                Kazanma %
                {Math.round(
                  (progress.aggregate.wins /
                    Math.max(1, progress.aggregate.analyzedGames)) *
                    100
                )}
              </span>
            </div>
          </div>

          {/* Öne Çıkan Rozetler: Brilliant / Great / Mistake / Blunder */}
          <div className="batch-badges-grid">
            {HIGHLIGHT_BADGES.map((cls) => {
              const meta = BADGE_META[cls];
              const count = progress.aggregate.totalCounts[cls];
              return (
                <div key={cls} className={`batch-badge-card badge-${cls}`}>
                  <span
                    className="badge-chip"
                    style={{
                      backgroundColor: meta.bgColor,
                      color: meta.color,
                    }}
                  >
                    <BadgeIcon classification={cls} size={11} />
                  </span>
                  <div className="batch-badge-info">
                    <span className="batch-badge-count mono">{count}</span>
                    <span className="batch-badge-name">{meta.shortLabel}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="batch-secondary-badges">
            {SECONDARY_BADGES.map((cls) => {
              const meta = BADGE_META[cls];
              return (
                <span key={cls} className="batch-sec-pill">
                  <span
                    className="batch-sec-dot"
                    style={{ backgroundColor: meta.bgColor }}
                    aria-hidden="true"
                  />
                  <span>{meta.shortLabel}:</span>
                  <strong className="mono">
                    {progress.aggregate.totalCounts[cls]}
                  </strong>
                </span>
              );
            })}
          </div>

          {/* En İyi / En Kötü / Tüm Maçlar Listesi */}
          <div className="batch-games-section">
            <div
              className="batch-list-tabs"
              role="tablist"
              aria-label="Maç performans listesi"
            >
              <button
                type="button"
                role="tab"
                aria-selected={listTab === 'best'}
                className={`chip-btn${listTab === 'best' ? ' active' : ''}`}
                onClick={() => setListTab('best')}
              >
                En İyi Maçlar ({progress.aggregate.bestGames.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={listTab === 'worst'}
                className={`chip-btn${listTab === 'worst' ? ' active' : ''}`}
                onClick={() => setListTab('worst')}
              >
                En Kötü Maçlar ({progress.aggregate.worstGames.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={listTab === 'all'}
                className={`chip-btn${listTab === 'all' ? ' active' : ''}`}
                onClick={() => setListTab('all')}
              >
                Tümü ({progress.summaries.length})
              </button>
            </div>

            <div className="batch-games-list">
              {visibleGames.slice(0, 100).map((g) => (
                <button
                  key={`${listTab}-${g.id}-${g.gameIndex}`}
                  type="button"
                  className="batch-game-item"
                  onClick={() => handleClickSummaryGame(g)}
                  title="Detaylı tekil Game Review ekranında aç"
                >
                  <span className={`outcome-bar ${g.outcome}`} />
                  <div className="batch-game-main">
                    <div className="batch-game-line">
                      <span className="cc-player-inline is-me">
                        <SideSwatchIcon color={g.playerColor} size={11} />
                        <span>{g.playerName}</span>
                      </span>
                      <span className="muted">vs</span>
                      <span className="batch-opp-name">
                        {g.opponentName}
                        {g.opponentElo ? (
                          <span className="muted"> ({g.opponentElo})</span>
                        ) : null}
                      </span>
                    </div>
                    <div className="cc-game-meta">
                      <span className="tag-pill">{g.timeControlLabel}</span>
                      <span>{g.movesCount} hamle</span>
                      <span>{formatDateMs(g.playedAt)}</span>
                      {g.counts.brilliant > 0 && (
                        <span className="batch-mini-tag brilliant">
                          !! {g.counts.brilliant}
                        </span>
                      )}
                      {g.counts.blunder > 0 && (
                        <span className="batch-mini-tag blunder">
                          ?? {g.counts.blunder}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="batch-game-right">
                    <span
                      className={`batch-acc-pill mono${
                        g.playerAccuracy >= 85
                          ? ' high'
                          : g.playerAccuracy < 65
                            ? ' low'
                            : ''
                      }`}
                    >
                      %{g.playerAccuracy.toFixed(1)}
                    </span>
                    <span className="batch-open-hint">Detaylı Analiz →</span>
                  </div>
                </button>
              ))}
              {listTab === 'all' && visibleGames.length > 100 && (
                <div className="batch-more-note muted">
                  İlk 100 maç listeleniyor; toplam {visibleGames.length} maç
                  istatistiklere dahildir.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
