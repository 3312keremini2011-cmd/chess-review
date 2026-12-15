import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { PieceColor } from '../types/chess';
import type { BatchGameInput } from '../types/review';
import { parsePgnGame, type ParsedPgnGame } from '../core/chessRules';
import {
  fetchChessComArchives,
  fetchChessComMonthGames,
  fetchChessComProfile,
  fetchChessComStats,
  fetchRecentChessComGames,
  formatUnixDate,
  getChessComGameOutcome,
  loadRecentChessComSearches,
  normalizeChessComUsername,
  saveRecentChessComSearch,
  type ChessComArchiveEntry,
  type ChessComGame,
  type ChessComProfile,
  type ChessComStats,
} from '../services/chessComApi';
import { ModalDialog } from './ModalDialog';
import { BatchReviewPanel } from './BatchReviewPanel';
import { ExternalLinkIcon, SideSwatchIcon } from './Icons';

interface ChessComModalProps {
  open: boolean;
  defaultUsername?: string;
  onClose: () => void;
  onLoadGame: (
    parsed: ParsedPgnGame,
    perspectiveColor: PieceColor,
    autoReview: boolean
  ) => void;
}

const QUICK_SUGGESTIONS = ['hikaru', 'magnuscarlsen', 'gothamchess', 'fabianocaruana'];

const TIME_CLASS_LABELS: Record<string, string> = {
  all: 'Tümü',
  rapid: 'Rapid',
  blitz: 'Blitz',
  bullet: 'Bullet',
  daily: 'Günlük',
};

export function ChessComModal({
  open,
  defaultUsername,
  onClose,
  onLoadGame,
}: ChessComModalProps) {
  const inputId = useId();
  const archiveSelectId = useId();
  const abortRef = useRef<AbortController | null>(null);

  const [query, setQuery] = useState(defaultUsername ?? '');
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadRecentChessComSearches()
  );

  const [loading, setLoading] = useState(false);
  const [gamesLoading, setGamesLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const [profile, setProfile] = useState<ChessComProfile | null>(null);
  const [avatarError, setAvatarError] = useState(false);
  const [stats, setStats] = useState<ChessComStats | null>(null);
  const [archives, setArchives] = useState<ChessComArchiveEntry[]>([]);
  const [selectedArchiveUrl, setSelectedArchiveUrl] = useState('');
  const [games, setGames] = useState<ChessComGame[]>([]);
  const [timeFilter, setTimeFilter] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'games' | 'batch'>('games');

  const loadBatchGames = useCallback(
    async (
      count: number,
      signal: AbortSignal,
      onFetchProgress: (collected: number, target: number) => void
    ): Promise<BatchGameInput[]> => {
      if (!profile) return [];
      const fetched = await fetchRecentChessComGames(profile.username, count, {
        archives,
        timeClassFilter: timeFilter,
        signal,
        onProgress: onFetchProgress,
      });

      return fetched
        .filter((g) => Boolean(g.pgn))
        .map((g) => {
          const outcomeInfo = getChessComGameOutcome(g, profile.username);
          const isWhite = outcomeInfo.userColor === 'w';
          const opponent = isWhite ? g.black : g.white;
          const self = isWhite ? g.white : g.black;
          return {
            id: g.id,
            pgn: g.pgn!,
            playerColor: outcomeInfo.userColor,
            playerName: self.username,
            opponentName: opponent.username,
            playerElo: self.rating || undefined,
            opponentElo: opponent.rating || undefined,
            outcome: outcomeInfo.outcome,
            timeControlLabel: TIME_CLASS_LABELS[g.timeClass] ?? g.timeClass,
            playedAt: g.endTime * 1000,
            source: 'chesscom' as const,
          };
        });
    },
    [profile, archives, timeFilter]
  );

  useEffect(() => {
    if (!open || !defaultUsername) return;
    const norm = normalizeChessComUsername(defaultUsername);
    if (!norm) return;
    if (profile && normalizeChessComUsername(profile.username) === norm) return;
    setQuery(norm);
    void searchPlayer(norm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultUsername]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const searchPlayer = async (rawName: string) => {
    const username = normalizeChessComUsername(rawName);
    if (!username) {
      setError('Lütfen bir Chess.com kullanıcı adı girin.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setQuery(username);
    setLoading(true);
    setError(null);
    setParseError(null);
    setTimeFilter('all');
    setActiveTab('games');

    try {
      const [prof, st, arch] = await Promise.all([
        fetchChessComProfile(username, controller.signal),
        fetchChessComStats(username, controller.signal),
        fetchChessComArchives(username, controller.signal),
      ]);

      if (controller.signal.aborted) return;

      setProfile(prof);
      setAvatarError(false);
      setStats(st);
      setArchives(arch);
      setRecentSearches(saveRecentChessComSearch(prof.username));

      if (arch.length > 0) {
        const latestUrl = arch[0].url;
        setSelectedArchiveUrl(latestUrl);
        setGamesLoading(true);
        try {
          const monthGames = await fetchChessComMonthGames(
            latestUrl,
            controller.signal
          );
          if (!controller.signal.aborted) {
            setGames(monthGames);
          }
        } finally {
          if (!controller.signal.aborted) {
            setGamesLoading(false);
          }
        }
      } else {
        setSelectedArchiveUrl('');
        setGames([]);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setProfile(null);
      setStats(null);
      setArchives([]);
      setGames([]);
      setError(
        err instanceof Error
          ? err.message
          : 'Chess.com verileri alınırken hata oluştu.'
      );
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  };

  const handleSelectArchive = async (archiveUrl: string) => {
    setSelectedArchiveUrl(archiveUrl);
    if (!archiveUrl) return;
    setGamesLoading(true);
    setParseError(null);
    try {
      const monthGames = await fetchChessComMonthGames(archiveUrl);
      setGames(monthGames);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Arşiv maçları yüklenemedi.'
      );
    } finally {
      setGamesLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void searchPlayer(query);
  };

  const handleOpenGame = (game: ChessComGame, autoReview: boolean) => {
    setParseError(null);
    if (game.rules !== 'chess') {
      setParseError(
        `Bu maç "${game.rules}" varyantı olduğu için standart satranç motoruyla analiz edilemez.`
      );
      return;
    }
    if (!game.pgn) {
      setParseError('Bu maç için PGN verisi bulunamadı.');
      return;
    }

    const parsed = parsePgnGame(game.pgn, 'chesscom');
    if (!parsed || parsed.moves.length === 0) {
      setParseError('Maçın PGN verisi çözümlenemedi.');
      return;
    }

    parsed.metadata = {
      ...parsed.metadata,
      whiteName: game.white.username,
      blackName: game.black.username,
      whiteElo: game.white.rating || parsed.metadata.whiteElo,
      blackElo: game.black.rating || parsed.metadata.blackElo,
      source: 'chesscom',
    };

    const perspective: PieceColor = profile
      ? getChessComGameOutcome(game, profile.username).userColor
      : 'w';

    onLoadGame(parsed, perspective, autoReview);
    onClose();
  };

  const filteredGames = games.filter((g) => {
    if (timeFilter === 'all') return true;
    return g.timeClass === timeFilter;
  });

  const ratingCards = stats
    ? ([
        { key: 'rapid', label: 'Rapid', block: stats.rapid },
        { key: 'blitz', label: 'Blitz', block: stats.blitz },
        { key: 'bullet', label: 'Bullet', block: stats.bullet },
        { key: 'daily', label: 'Günlük', block: stats.daily },
      ] as const).filter((item) => Boolean(item.block))
    : [];

  return (
    <ModalDialog
      open={open}
      title="Chess.com Profil & Maç Analizi"
      size="lg"
      onClose={onClose}
    >
      <div className="modal-stack">
        <form className="chesscom-search-form" onSubmit={handleSubmit}>
          <label htmlFor={inputId} className="sr-only">
            Chess.com kullanıcı adı
          </label>
          <input
            id={inputId}
            type="search"
            className="text-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Chess.com kullanıcı adı (ör. hikaru, magnuscarlsen)"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="none"
            enterKeyHint="search"
            autoFocus
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || !query.trim()}
          >
            {loading ? 'Aranıyor...' : 'Ara'}
          </button>
        </form>

        <div className="quick-chips-row">
          {(recentSearches.length > 0 ? recentSearches : QUICK_SUGGESTIONS).map(
            (name) => (
              <button
                key={name}
                type="button"
                className="chip-btn"
                onClick={() => void searchPlayer(name)}
              >
                {name}
              </button>
            )
          )}
        </div>

        {error && (
          <div className="field-error" role="alert">
            {error}
          </div>
        )}

        {profile && (
          <>
            <div className="cc-profile-card">
              <div className="cc-avatar-wrap">
                {profile.avatar && !avatarError ? (
                  <img
                    src={profile.avatar}
                    alt={profile.username}
                    className="cc-avatar-img"
                    crossOrigin="anonymous"
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  <div className="cc-avatar-fallback" aria-hidden="true">
                    {profile.username.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>
              <div className="cc-profile-main">
                <div className="cc-name-row">
                  {profile.title && (
                    <span className="cc-title-badge">{profile.title}</span>
                  )}
                  <strong className="cc-username">{profile.username}</strong>
                  {profile.countryCode && (
                    <span className="cc-country-tag">{profile.countryCode}</span>
                  )}
                  {profile.league && (
                    <span className="cc-league-tag">{profile.league}</span>
                  )}
                </div>
                {profile.name && (
                  <div className="cc-realname">{profile.name}</div>
                )}
                <div className="cc-meta-line">
                  <span>Üyelik: {formatUnixDate(profile.joined)}</span>
                  <span>·</span>
                  <span>Takipçi: {profile.followers.toLocaleString('tr-TR')}</span>
                  <span>·</span>
                  <a
                    href={profile.url}
                    target="_blank"
                    rel="noreferrer"
                    className="cc-ext-link"
                  >
                    <span>Chess.com Profili</span>
                    <ExternalLinkIcon size={12} />
                  </a>
                </div>
              </div>
            </div>

            {ratingCards.length > 0 && (
              <div className="cc-stats-grid">
                {ratingCards.map(({ key, label, block }) => (
                  <div key={key} className="cc-stat-card">
                    <div className="cc-stat-label">{label}</div>
                    <div className="cc-stat-value">
                      {block?.current ?? '—'}
                    </div>
                    <div className="cc-stat-sub">
                      {block?.best ? `En iyi: ${block.best}` : '—'}
                    </div>
                    <div className="cc-stat-wdl">
                      <span className="wdl-w">{block?.wins ?? 0}G</span>
                      <span className="wdl-d">{block?.draws ?? 0}B</span>
                      <span className="wdl-l">{block?.losses ?? 0}M</span>
                    </div>
                  </div>
                ))}
                {stats?.puzzleHighest && (
                  <div className="cc-stat-card">
                    <div className="cc-stat-label">Bulmaca</div>
                    <div className="cc-stat-value">{stats.puzzleHighest}</div>
                    <div className="cc-stat-sub">
                      {stats.puzzleRushBest
                        ? `Rush: ${stats.puzzleRushBest}`
                        : 'En yüksek'}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="modal-tabs" role="tablist" aria-label="Chess.com analiz sekmeleri">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'games'}
                className="modal-tab-btn"
                onClick={() => setActiveTab('games')}
              >
                Maç Geçmişi
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'batch'}
                className="modal-tab-btn"
                onClick={() => setActiveTab('batch')}
              >
                Toplu Analiz (2–1000 Maç)
              </button>
            </div>

            {activeTab === 'games' ? (
              <>
                <div className="cc-games-toolbar">
                  <div className="cc-filter-group" role="group" aria-label="Süre filtresi">
                    {(['all', 'rapid', 'blitz', 'bullet', 'daily'] as const).map(
                      (tc) => (
                        <button
                          key={tc}
                          type="button"
                          className={`chip-btn${timeFilter === tc ? ' active' : ''}`}
                          aria-pressed={timeFilter === tc}
                          onClick={() => setTimeFilter(tc)}
                        >
                          {TIME_CLASS_LABELS[tc]}
                        </button>
                      )
                    )}
                  </div>

                  {archives.length > 0 && (
                    <div className="cc-archive-picker">
                      <label htmlFor={archiveSelectId} className="sr-only">
                        Arşiv ayı
                      </label>
                      <select
                        id={archiveSelectId}
                        className="select-input"
                        value={selectedArchiveUrl}
                        onChange={(e) => void handleSelectArchive(e.target.value)}
                      >
                        {archives.slice(0, 24).map((a) => (
                          <option key={a.url} value={a.url}>
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {parseError && (
                  <div className="field-error" role="alert">
                    {parseError}
                  </div>
                )}

                <div className="cc-games-list">
                  {gamesLoading ? (
                    <div className="empty-state">Maçlar yükleniyor...</div>
                  ) : filteredGames.length === 0 ? (
                    <div className="empty-state">
                      Bu ay ve filtrede kayıtlı maç bulunamadı.
                    </div>
                  ) : (
                    filteredGames.slice(0, 40).map((game) => {
                      const outcome = getChessComGameOutcome(
                        game,
                        profile.username
                      );
                      const isStandard = game.rules === 'chess';
                      return (
                        <div key={game.id} className="cc-game-row">
                          <span
                            className={`outcome-bar ${outcome.outcome}`}
                            title={outcome.label}
                            aria-label={outcome.label}
                          />
                          <div className="cc-game-info">
                            <div className="cc-game-players">
                              <span
                                className={`cc-player-inline${
                                  outcome.userColor === 'w' ? ' is-me' : ''
                                }`}
                              >
                                <SideSwatchIcon color="w" size={12} />
                                <span>{game.white.username}</span>
                                <span className="muted">({game.white.rating})</span>
                              </span>
                              <span className="muted">vs</span>
                              <span
                                className={`cc-player-inline${
                                  outcome.userColor === 'b' ? ' is-me' : ''
                                }`}
                              >
                                <SideSwatchIcon color="b" size={12} />
                                <span>{game.black.username}</span>
                                <span className="muted">({game.black.rating})</span>
                              </span>
                            </div>
                            <div className="cc-game-meta">
                              <span className="tag-pill">
                                {TIME_CLASS_LABELS[game.timeClass] ?? game.timeClass}
                              </span>
                              <span>{formatUnixDate(game.endTime)}</span>
                              {game.accuracies?.white !== undefined &&
                                game.accuracies?.black !== undefined && (
                                  <span className="muted">
                                    Doğruluk: %{game.accuracies.white.toFixed(0)} / %
                                    {game.accuracies.black.toFixed(0)}
                                  </span>
                                )}
                              {!isStandard && (
                                <span className="tag-pill warn">{game.rules}</span>
                              )}
                            </div>
                          </div>
                          <div className="cc-game-actions">
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={!isStandard || !game.pgn}
                              onClick={() => handleOpenGame(game, false)}
                            >
                              Aç
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={!isStandard || !game.pgn}
                              onClick={() => handleOpenGame(game, true)}
                            >
                              Analiz Et
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div className="modal-stack">
                <div className="cc-filter-group" role="group" aria-label="Toplu analiz süre filtresi">
                  {(['all', 'rapid', 'blitz', 'bullet', 'daily'] as const).map(
                    (tc) => (
                      <button
                        key={tc}
                        type="button"
                        className={`chip-btn${timeFilter === tc ? ' active' : ''}`}
                        aria-pressed={timeFilter === tc}
                        onClick={() => setTimeFilter(tc)}
                      >
                        {TIME_CLASS_LABELS[tc]}
                      </button>
                    )
                  )}
                </div>

                <BatchReviewPanel
                  playerName={profile.username}
                  loadGames={loadBatchGames}
                  onOpenSingleReview={(parsed, perspective) => {
                    onLoadGame(parsed, perspective, true);
                    onClose();
                  }}
                />
              </div>
            )}
          </>
        )}
      </div>
    </ModalDialog>
  );
}
