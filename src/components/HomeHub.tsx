import {
  useCallback,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import type {
  BotOpponentType,
  PieceColor,
  TimeControlId,
} from '../types/chess';
import type { BatchGameInput, SingleReviewDepth } from '../types/review';
import { parsePgnGame, type ParsedPgnGame } from '../core/chessRules';
import {
  BOT_ELO_LEVELS,
  BOT_PROFILES,
  type BotElo,
  type BotSideChoice,
} from '../engine/botPlayer';
import { SINGLE_REVIEW_DEPTHS } from '../engine/gameReview';
import type { DemonBotPlayStyle } from '../engine/demonBotBrain';
import {
  formatDemonTelemetryBadge,
  resolveDemonRuntimeConfig,
} from '../engine/engineCapabilities';
import {
  fetchChessComArchives,
  fetchChessComMonthGames,
  fetchChessComProfile,
  fetchRecentChessComGames,
  formatUnixDate,
  getChessComGameOutcome,
  normalizeChessComUsername,
  type ChessComArchiveEntry,
  type ChessComGame,
} from '../services/chessComApi';
import {
  fetchLichessProfile,
  fetchRecentLichessGames,
  getLichessGameOutcome,
  lichessGameToBatchInput,
  lichessGameToParsedPgn,
  normalizeLichessUsername,
  type LichessGame,
} from '../services/lichessApi';
import { SITE_NAME, SITE_TAGLINE } from '../config/site';
import { EvilCoachAvatar } from './EvilCoachAvatar';
import { DemonBotAvatar } from './DemonBotAvatar';
import { BatchReviewPanel } from './BatchReviewPanel';
import {
  BatchAnalyzeIcon,
  PgnIcon,
  PlayIcon,
  ReviewIcon,
  SideSwatchIcon,
} from './Icons';

export interface HubBotMatchRequest {
  opponentType: BotOpponentType;
  elo: BotElo;
  sideChoice: BotSideChoice;
  timeControlId: TimeControlId;
  demonBotStyle: DemonBotPlayStyle;
}

interface HomeHubProps {
  defaultChessComUsername?: string;
  reviewDepth: SingleReviewDepth;
  initialBotOpponent: BotOpponentType;
  initialBotElo: BotElo;
  initialBotSide: BotSideChoice;
  initialTimeControl: TimeControlId;
  initialDemonStyle: DemonBotPlayStyle;
  onSelectReviewDepth: (depth: SingleReviewDepth) => void;
  onLoadExternalGame: (
    parsed: ParsedPgnGame,
    perspective: PieceColor,
    autoReview: boolean,
    depthOverride?: SingleReviewDepth
  ) => void;
  onStartBotMatch: (req: HubBotMatchRequest) => void;
}

type HubTab = 'roast' | 'bots';
type RoastPlatform = 'chesscom' | 'lichess';
type PersonaId = 'coach' | 'demon' | 'rookie' | 'club' | 'master';

const SAMPLE_ROAST_PGN = `[Event "BriChess Sample Blitz"]
[White "OpeningGM"]
[Black "EndgameGoblin"]
[Result "0-1"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 9. exd5 Nxd5 10. Qb3 Nce7 11. O-O O-O 12. Rfe1 c6 13. Ne4 Bf5 14. Ng3 Bg6 15. Ne5 Qd6 16. Rad1 b5 17. Bf1 Rae8 18. Nxg6 hxg6 19. Ne4 Qf4 20. g3 Qf5 21. Nd6 Qd7 22. Nxe8 Rxe8 23. Bg2 Rd8 24. Bxd5 Nxd5 25. Re5 Nf6 26. Qe3 Ng4 27. Re8+ Rxe8 28. Qxe8+ Qxe8 0-1`;

const HUB_TIME_CONTROLS: ReadonlyArray<{
  id: TimeControlId;
  title: string;
  tag: string;
}> = [
  { id: '1+0', title: 'Bullet', tag: '1+0' },
  { id: '3+2', title: 'Blitz', tag: '3+2' },
  { id: '10+0', title: 'Rapid', tag: '10+0' },
  { id: 'unlimited', title: 'Unlimited', tag: 'No Clock' },
];

const HUB_SIDE_OPTIONS: ReadonlyArray<{ id: BotSideChoice; label: string }> = [
  { id: 'w', label: 'White' },
  { id: 'random', label: 'Random' },
  { id: 'b', label: 'Black' },
];

function TierBotAvatar({
  tier,
  size = 56,
}: {
  tier: 'rookie' | 'club' | 'master';
  size?: number;
}) {
  const palette =
    tier === 'rookie'
      ? { ring: '#22c55e', glow: '#4ade80', bg: '#0c1a16' }
      : tier === 'club'
        ? { ring: '#38bdf8', glow: '#22d3ee', bg: '#0c1624' }
        : { ring: '#a855f7', glow: '#c084fc', bg: '#181028' };

  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className="hub-tier-avatar-svg"
      aria-hidden="true"
    >
      <rect
        x="4"
        y="4"
        width="112"
        height="112"
        rx="28"
        fill={palette.bg}
        stroke={palette.ring}
        strokeWidth="3.5"
      />
      <circle cx="60" cy="60" r="36" fill={palette.glow} fillOpacity="0.12" />
      {tier === 'rookie' && (
        <path
          d="M60 28a12 12 0 1 1 0 24 12 12 0 0 1 0-24Zm-14 34h28l-5 16h11v12H40V78h11l-5-16Z"
          fill={palette.glow}
        />
      )}
      {tier === 'club' && (
        <path
          d="M42 88h36v-9H42v9Zm4-14h28c1-11-1-21-7-28-4-5-10-8-17-9l2-8-8 5-5-4-2 8c-6 4-10 10-12 18-1 4 1 7 5 7 4 0 8-2 12-6-1 7-3 12-1 17Z"
          fill={palette.glow}
        />
      )}
      {tier === 'master' && (
        <path
          d="M32 86h56v-9H32v9Zm4-14 7-31 17 13 17-13 7 31H36Zm24-44a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z"
          fill={palette.glow}
        />
      )}
    </svg>
  );
}

interface UnifiedFetchedGame {
  id: string;
  platform: RoastPlatform;
  whiteName: string;
  whiteElo?: number;
  blackName: string;
  blackElo?: number;
  timeLabel: string;
  dateLabel: string;
  outcome: 'win' | 'loss' | 'draw';
  userColor: PieceColor;
  rawChessCom?: ChessComGame;
  rawLichess?: LichessGame;
}

export function HomeHub({
  defaultChessComUsername,
  reviewDepth,
  initialBotOpponent,
  initialBotElo,
  initialBotSide,
  initialTimeControl,
  initialDemonStyle,
  onSelectReviewDepth,
  onLoadExternalGame,
  onStartBotMatch,
}: HomeHubProps) {
  const usernameInputId = useId();
  const pgnTextareaId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const [activeTab, setActiveTab] = useState<HubTab>('roast');

  // ── Tab 1: Roast & Analyze state ──
  const [platform, setPlatform] = useState<RoastPlatform>('chesscom');
  const [username, setUsername] = useState(defaultChessComUsername ?? '');
  const [lookupMode, setLookupMode] = useState<'games' | 'bulk'>('games');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [autopsyLatestLoading, setAutopsyLatestLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loadedPlayer, setLoadedPlayer] = useState<{
    username: string;
    platform: RoastPlatform;
    archives?: ChessComArchiveEntry[];
  } | null>(null);
  const [recentGames, setRecentGames] = useState<UnifiedFetchedGame[]>([]);

  // Quick PGN paste state
  const [pgnText, setPgnText] = useState('');
  const [pgnError, setPgnError] = useState<string | null>(null);

  // ── Tab 2: Play vs. Bots state ──
  const [selectedPersona, setSelectedPersona] = useState<PersonaId>(() => {
    if (initialBotOpponent === 'demon') return 'demon';
    if (initialBotOpponent === 'coach') return 'coach';
    if (initialBotElo <= 400) return 'rookie';
    if (initialBotElo >= 1600) return 'master';
    return 'club';
  });
  const [selectedElo, setSelectedElo] = useState<BotElo>(initialBotElo);
  const [selectedSide, setSelectedSide] = useState<BotSideChoice>(initialBotSide);
  const [selectedTc, setSelectedTc] = useState<TimeControlId>(() =>
    HUB_TIME_CONTROLS.some((tc) => tc.id === initialTimeControl)
      ? initialTimeControl
      : '3+2'
  );
  const [selectedDemonStyle, setSelectedDemonStyle] =
    useState<DemonBotPlayStyle>(initialDemonStyle);

  const demonTelemetryBadge = formatDemonTelemetryBadge(
    resolveDemonRuntimeConfig()
  );

  const fetchPlayerGames = useCallback(
    async (
      rawName: string,
      targetPlatform: RoastPlatform,
      autoOpenLatest: boolean,
      targetSubMode: 'games' | 'bulk' = 'games'
    ) => {
      const cleaned =
        targetPlatform === 'chesscom'
          ? normalizeChessComUsername(rawName)
          : normalizeLichessUsername(rawName);
      if (!cleaned) {
        setLookupError(
          `Enter a ${targetPlatform === 'chesscom' ? 'Chess.com' : 'Lichess'} username first.`
        );
        return;
      }

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      setLookupError(null);
      if (autoOpenLatest) {
        setAutopsyLatestLoading(true);
      } else {
        setLookupLoading(true);
      }

      try {
        if (targetPlatform === 'chesscom') {
          const [prof, archives] = await Promise.all([
            fetchChessComProfile(cleaned, controller.signal),
            fetchChessComArchives(cleaned, controller.signal),
          ]);
          if (controller.signal.aborted) return;

          const collected: ChessComGame[] = [];
          for (const arch of archives.slice(0, 3)) {
            const monthGames = await fetchChessComMonthGames(
              arch.url,
              controller.signal
            );
            for (const g of monthGames) {
              if (g.rules === 'chess' && g.pgn) {
                collected.push(g);
                if (collected.length >= 12) break;
              }
            }
            if (collected.length >= 12) break;
          }
          if (controller.signal.aborted) return;

          if (autoOpenLatest) {
            const latest = collected[0];
            if (!latest || !latest.pgn) {
              setLookupError(
                `No recent standard games with PGN found for "${prof.username}".`
              );
              return;
            }
            const parsed = parsePgnGame(latest.pgn, 'chesscom');
            if (!parsed || parsed.moves.length === 0) {
              setLookupError('Could not parse the latest game PGN.');
              return;
            }
            parsed.metadata = {
              ...parsed.metadata,
              whiteName: latest.white.username,
              blackName: latest.black.username,
              whiteElo: latest.white.rating || parsed.metadata.whiteElo,
              blackElo: latest.black.rating || parsed.metadata.blackElo,
              source: 'chesscom',
            };
            const { userColor } = getChessComGameOutcome(latest, prof.username);
            onLoadExternalGame(parsed, userColor, true, reviewDepth);
            return;
          }

          setLoadedPlayer({
            username: prof.username,
            platform: 'chesscom',
            archives,
          });
          setRecentGames(
            collected.map((g) => {
              const out = getChessComGameOutcome(g, prof.username);
              return {
                id: g.id,
                platform: 'chesscom',
                whiteName: g.white.username,
                whiteElo: g.white.rating || undefined,
                blackName: g.black.username,
                blackElo: g.black.rating || undefined,
                timeLabel:
                  g.timeClass.charAt(0).toUpperCase() + g.timeClass.slice(1),
                dateLabel: formatUnixDate(g.endTime),
                outcome: out.outcome,
                userColor: out.userColor,
                rawChessCom: g,
              };
            })
          );
          setLookupMode(targetSubMode);
        } else {
          const prof = await fetchLichessProfile(cleaned, controller.signal);
          const games = await fetchRecentLichessGames(
            prof.username,
            autoOpenLatest ? 3 : 12,
            { signal: controller.signal }
          );
          if (controller.signal.aborted) return;

          if (autoOpenLatest) {
            const first = games[0];
            if (!first) {
              setLookupError(
                `No recent standard games found for Lichess user "${prof.username}".`
              );
              return;
            }
            const converted = lichessGameToParsedPgn(first, prof.username);
            if (!converted) {
              setLookupError('Could not parse the latest Lichess game PGN.');
              return;
            }
            onLoadExternalGame(
              converted.parsed,
              converted.perspective,
              true,
              reviewDepth
            );
            return;
          }

          setLoadedPlayer({
            username: prof.username,
            platform: 'lichess',
          });
          setRecentGames(
            games.map((g) => {
              const out = getLichessGameOutcome(g, prof.username);
              return {
                id: g.id,
                platform: 'lichess',
                whiteName: g.white.username,
                whiteElo: g.white.rating,
                blackName: g.black.username,
                blackElo: g.black.rating,
                timeLabel: g.speed.charAt(0).toUpperCase() + g.speed.slice(1),
                dateLabel: formatUnixDate(Math.floor(g.createdAt / 1000)),
                outcome: out.outcome,
                userColor: out.userColor,
                rawLichess: g,
              };
            })
          );
          setLookupMode(targetSubMode);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setLookupError(
          err instanceof Error ? err.message : 'Failed to fetch player games.'
        );
      } finally {
        if (fetchAbortRef.current === controller) {
          setLookupLoading(false);
          setAutopsyLatestLoading(false);
        }
      }
    },
    [onLoadExternalGame, reviewDepth]
  );

  const loadBatchGames = useCallback(
    async (
      count: number,
      signal: AbortSignal,
      onFetchProgress: (collected: number, target: number) => void
    ): Promise<BatchGameInput[]> => {
      if (!loadedPlayer) return [];
      if (loadedPlayer.platform === 'chesscom') {
        const fetched = await fetchRecentChessComGames(
          loadedPlayer.username,
          count,
          {
            archives: loadedPlayer.archives,
            signal,
            onProgress: onFetchProgress,
          }
        );
        return fetched
          .filter((g) => Boolean(g.pgn))
          .map((g) => {
            const out = getChessComGameOutcome(g, loadedPlayer.username);
            const isWhite = out.userColor === 'w';
            const self = isWhite ? g.white : g.black;
            const opp = isWhite ? g.black : g.white;
            return {
              id: g.id,
              pgn: g.pgn!,
              playerColor: out.userColor,
              playerName: self.username,
              opponentName: opp.username,
              playerElo: self.rating || undefined,
              opponentElo: opp.rating || undefined,
              outcome: out.outcome,
              timeControlLabel:
                g.timeClass.charAt(0).toUpperCase() + g.timeClass.slice(1),
              playedAt: g.endTime * 1000,
              source: 'chesscom' as const,
            };
          });
      }

      const fetched = await fetchRecentLichessGames(
        loadedPlayer.username,
        count,
        {
          signal,
          onProgress: onFetchProgress,
        }
      );
      return fetched.map((g) =>
        lichessGameToBatchInput(g, loadedPlayer.username)
      );
    },
    [loadedPlayer]
  );

  const handleOpenFetchedGame = (item: UnifiedFetchedGame) => {
    if (item.rawChessCom?.pgn && loadedPlayer) {
      const parsed = parsePgnGame(item.rawChessCom.pgn, 'chesscom');
      if (!parsed || parsed.moves.length === 0) {
        setLookupError('Could not parse the selected game PGN.');
        return;
      }
      parsed.metadata = {
        ...parsed.metadata,
        whiteName: item.whiteName,
        blackName: item.blackName,
        whiteElo: item.whiteElo ?? parsed.metadata.whiteElo,
        blackElo: item.blackElo ?? parsed.metadata.blackElo,
        source: 'chesscom',
      };
      onLoadExternalGame(parsed, item.userColor, true, reviewDepth);
      return;
    }

    if (item.rawLichess && loadedPlayer) {
      const converted = lichessGameToParsedPgn(
        item.rawLichess,
        loadedPlayer.username
      );
      if (!converted) {
        setLookupError('Could not parse the selected Lichess game PGN.');
        return;
      }
      onLoadExternalGame(
        converted.parsed,
        converted.perspective,
        true,
        reviewDepth
      );
    }
  };

  const handleLookupSubmit = (e: FormEvent) => {
    e.preventDefault();
    void fetchPlayerGames(username, platform, true, 'games');
  };

  const handlePgnFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPgnError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPgnText(reader.result);
      }
    };
    reader.onerror = () => setPgnError('Could not read the .pgn file.');
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRunPgnAutopsy = () => {
    setPgnError(null);
    const trimmed = pgnText.trim();
    if (!trimmed) {
      setPgnError('Paste a PGN or tap Sample Game to run Match Autopsy.');
      return;
    }
    const parsed = parsePgnGame(trimmed, 'pgn');
    if (!parsed || parsed.moves.length === 0) {
      setPgnError('Invalid PGN format. Paste standard algebraic moves.');
      return;
    }
    onLoadExternalGame(parsed, 'w', true, reviewDepth);
  };

  const handleSelectPersona = (persona: PersonaId) => {
    setSelectedPersona(persona);
    if (persona === 'rookie') setSelectedElo(400);
    else if (persona === 'club') setSelectedElo(1200);
    else if (persona === 'master') setSelectedElo(2200);
  };

  const resolvedOpponentType: BotOpponentType =
    selectedPersona === 'demon'
      ? 'demon'
      : selectedPersona === 'coach'
        ? 'coach'
        : 'bot';

  const handleLaunchBotMatch = () => {
    onStartBotMatch({
      opponentType: resolvedOpponentType,
      elo: selectedElo,
      sideChoice: selectedSide,
      timeControlId: selectedTc,
      demonBotStyle: selectedDemonStyle,
    });
  };

  const activeProfile = BOT_PROFILES[selectedElo];

  return (
    <section className="home-hub" aria-label={`${SITE_NAME} Home Hub`}>
      {/* Compact Hero Header */}
      <header className="hub-hero">
        <div className="hub-hero-badge">
          <span className="hub-pulse-dot" aria-hidden="true" />
          <span>STOCKFISH 19 LITE · ZERO LOGIN · 100% LOCAL</span>
        </div>
        <h1 className="hub-hero-title">
          Expose Your Blunders. <span className="hub-accent-grad">Own Your Ego.</span>
        </h1>
        <p className="hub-hero-sub">{SITE_TAGLINE}</p>

        {/* Top Segmented Capsule Switcher */}
        <div
          className="hub-segmented-capsule"
          role="tablist"
          aria-label="Primary mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'roast'}
            className={`hub-seg-tab${activeTab === 'roast' ? ' active' : ''}`}
            onClick={() => setActiveTab('roast')}
          >
            <ReviewIcon size={16} />
            <span>Roast &amp; Analyze</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bots'}
            className={`hub-seg-tab${activeTab === 'bots' ? ' active' : ''}`}
            onClick={() => setActiveTab('bots')}
          >
            <PlayIcon size={16} />
            <span>Play vs. Bots</span>
          </button>
        </div>
      </header>

      {activeTab === 'roast' ? (
        <div className="hub-roast-grid">
          {/* Card 1: Chess.com / Lichess Instant Roast & Bulk Analyzer */}
          <div className="hub-glass-card hub-glass-card--hero">
            <div className="hub-card-head">
              <div className="hub-card-head-left">
                <div className="hub-mini-coach" aria-hidden="true">
                  <EvilCoachAvatar mood="welcome" size={44} />
                </div>
                <div>
                  <h2 className="hub-card-title">Instant Profile Roast</h2>
                  <p className="hub-card-desc">
                    Import from Chess.com or Lichess for a 1-click Match Autopsy
                    or Bulk Roast up to 1,000 games.
                  </p>
                </div>
              </div>

              <div
                className="hub-platform-pills"
                role="group"
                aria-label="Chess platform"
              >
                <button
                  type="button"
                  className={`hub-pill-btn${platform === 'chesscom' ? ' active' : ''}`}
                  aria-pressed={platform === 'chesscom'}
                  onClick={() => {
                    setPlatform('chesscom');
                    setLookupError(null);
                  }}
                >
                  Chess.com
                </button>
                <button
                  type="button"
                  className={`hub-pill-btn${platform === 'lichess' ? ' active' : ''}`}
                  aria-pressed={platform === 'lichess'}
                  onClick={() => {
                    setPlatform('lichess');
                    setLookupError(null);
                  }}
                >
                  Lichess
                </button>
              </div>
            </div>

            <form className="hub-username-form" onSubmit={handleLookupSubmit}>
              <label htmlFor={usernameInputId} className="sr-only">
                {platform === 'chesscom'
                  ? 'Chess.com username'
                  : 'Lichess username'}
              </label>
              <input
                id={usernameInputId}
                type="search"
                className="hub-text-input"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (lookupError) setLookupError(null);
                }}
                placeholder={
                  platform === 'chesscom'
                    ? 'Enter Chess.com username (e.g. hikaru)...'
                    : 'Enter Lichess username (e.g. DrNykterstein)...'
                }
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                enterKeyHint="go"
              />

              <div className="hub-roast-cta-row">
                <button
                  type="submit"
                  className="hub-cta-primary"
                  disabled={
                    autopsyLatestLoading || lookupLoading || !username.trim()
                  }
                >
                  <ReviewIcon size={16} />
                  <span>
                    {autopsyLatestLoading
                      ? 'Fetching Latest...'
                      : 'Autopsy Latest Game'}
                  </span>
                </button>

                <button
                  type="button"
                  className="hub-cta-secondary"
                  disabled={
                    autopsyLatestLoading || lookupLoading || !username.trim()
                  }
                  onClick={() =>
                    void fetchPlayerGames(username, platform, false, 'bulk')
                  }
                >
                  <BatchAnalyzeIcon size={16} />
                  <span>
                    {lookupLoading ? 'Loading...' : 'Bulk Roast (2–1000)'}
                  </span>
                </button>
              </div>
            </form>

            {/* Quick sample handles */}
            <div className="hub-quick-row">
              <span className="hub-quick-label">Try:</span>
              {(platform === 'chesscom'
                ? ['hikaru', 'magnuscarlsen', 'danielnaroditsky']
                : ['DrNykterstein', 'penguingim1', 'EricRosen']
              ).map((handle) => (
                <button
                  key={handle}
                  type="button"
                  className="hub-chip-btn"
                  onClick={() => {
                    setUsername(handle);
                    void fetchPlayerGames(handle, platform, false, 'games');
                  }}
                >
                  {handle}
                </button>
              ))}
            </div>

            {lookupError && (
              <div className="field-error" role="alert">
                {lookupError}
              </div>
            )}

            {/* Loaded Player Inline Results (Recent Games + Bulk Roast) */}
            {loadedPlayer && (
              <div className="hub-loaded-drawer">
                <div className="hub-drawer-head">
                  <div className="hub-drawer-user">
                    <span className="hub-platform-tag">
                      {loadedPlayer.platform === 'chesscom'
                        ? 'Chess.com'
                        : 'Lichess'}
                    </span>
                    <strong>{loadedPlayer.username}</strong>
                  </div>
                  <div
                    className="hub-mini-tabs"
                    role="tablist"
                    aria-label="Player games view"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={lookupMode === 'games'}
                      className={`hub-pill-btn${lookupMode === 'games' ? ' active' : ''}`}
                      onClick={() => setLookupMode('games')}
                    >
                      Recent ({recentGames.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={lookupMode === 'bulk'}
                      className={`hub-pill-btn${lookupMode === 'bulk' ? ' active' : ''}`}
                      onClick={() => setLookupMode('bulk')}
                    >
                      Bulk Roast (2–1000)
                    </button>
                  </div>
                </div>

                {lookupMode === 'games' ? (
                  <div className="hub-recent-list">
                    {recentGames.length === 0 ? (
                      <div className="empty-state">
                        No recent standard games found.
                      </div>
                    ) : (
                      recentGames.slice(0, 8).map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          className="hub-game-row"
                          onClick={() => handleOpenFetchedGame(g)}
                        >
                          <span className={`outcome-bar ${g.outcome}`} />
                          <div className="hub-game-row-info">
                            <div className="hub-game-players">
                              <span
                                className={
                                  g.userColor === 'w' ? 'is-me' : undefined
                                }
                              >
                                <SideSwatchIcon color="w" size={11} />{' '}
                                {g.whiteName}
                                {g.whiteElo ? ` (${g.whiteElo})` : ''}
                              </span>
                              <span className="muted">vs</span>
                              <span
                                className={
                                  g.userColor === 'b' ? 'is-me' : undefined
                                }
                              >
                                <SideSwatchIcon color="b" size={11} />{' '}
                                {g.blackName}
                                {g.blackElo ? ` (${g.blackElo})` : ''}
                              </span>
                            </div>
                            <div className="hub-game-meta">
                              <span className="tag-pill">{g.timeLabel}</span>
                              <span>{g.dateLabel}</span>
                            </div>
                          </div>
                          <span className="hub-game-cta">Autopsy →</span>
                        </button>
                      ))
                    )}
                  </div>
                ) : (
                  <BatchReviewPanel
                    playerName={loadedPlayer.username}
                    loadGames={loadBatchGames}
                    onOpenSingleReview={(parsed, perspective) =>
                      onLoadExternalGame(parsed, perspective, true, reviewDepth)
                    }
                  />
                )}
              </div>
            )}
          </div>

          {/* Card 2: Quick PGN Paste + Depth Mode */}
          <div className="hub-glass-card">
            <div className="hub-card-head">
              <div>
                <h2 className="hub-card-title">Quick PGN Paste</h2>
                <p className="hub-card-desc">
                  Drop any PGN straight from your clipboard for instant Stockfish
                  19 analysis.
                </p>
              </div>
              <div
                className="hub-depth-pills"
                role="group"
                aria-label="Analysis depth"
              >
                {SINGLE_REVIEW_DEPTHS.map((opt) => (
                  <button
                    key={opt.depth}
                    type="button"
                    className={`hub-pill-btn${reviewDepth === opt.depth ? ' active' : ''}`}
                    aria-pressed={reviewDepth === opt.depth}
                    onClick={() => onSelectReviewDepth(opt.depth)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label htmlFor={pgnTextareaId} className="sr-only">
              Paste PGN
            </label>
            <textarea
              id={pgnTextareaId}
              className="hub-pgn-textarea mono"
              rows={5}
              value={pgnText}
              onChange={(e) => {
                setPgnText(e.target.value);
                if (pgnError) setPgnError(null);
              }}
              placeholder='1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 ...'
              spellCheck={false}
            />

            {pgnError && (
              <div className="field-error" role="alert">
                {pgnError}
              </div>
            )}

            <div className="hub-pgn-footer">
              <div className="hub-pgn-helpers">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pgn,.txt,application/x-chess-pgn,text/plain"
                  className="sr-only"
                  onChange={handlePgnFile}
                />
                <button
                  type="button"
                  className="hub-chip-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <PgnIcon size={13} />
                  <span>Upload .pgn</span>
                </button>
                <button
                  type="button"
                  className="hub-chip-btn"
                  onClick={() => {
                    setPgnText(SAMPLE_ROAST_PGN);
                    setPgnError(null);
                  }}
                >
                  Load Sample Game
                </button>
              </div>

              <button
                type="button"
                className="hub-cta-primary"
                onClick={handleRunPgnAutopsy}
              >
                <ReviewIcon size={16} />
                <span>Run Match Autopsy</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* TAB 2: Play vs. Bots Match Creator */
        <div className="hub-bots-shell">
          <div className="hub-glass-card">
            <div className="hub-section-label">1. Choose Your Opponent</div>
            <div
              className="hub-persona-grid"
              role="radiogroup"
              aria-label="Bot personas"
            >
              <button
                type="button"
                role="radio"
                aria-checked={selectedPersona === 'coach'}
                className={`hub-persona-card is-coach${selectedPersona === 'coach' ? ' active' : ''}`}
                onClick={() => handleSelectPersona('coach')}
              >
                <div className="hub-persona-avatar">
                  <EvilCoachAvatar mood="welcome" size={56} />
                </div>
                <div className="hub-persona-body">
                  <div className="hub-persona-top">
                    <strong className="hub-persona-name">Evil Coach</strong>
                    <span className="hub-elo-badge">{selectedElo} ELO</span>
                  </div>
                  <span className="hub-persona-tag">
                    Live roasts, eye lasers &amp; blunder punishment
                  </span>
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={selectedPersona === 'demon'}
                className={`hub-persona-card is-demon${selectedPersona === 'demon' ? ' active' : ''}`}
                onClick={() => handleSelectPersona('demon')}
              >
                <div className="hub-persona-avatar">
                  <DemonBotAvatar mood="predator" size={56} />
                </div>
                <div className="hub-persona-body">
                  <div className="hub-persona-top">
                    <strong className="hub-persona-name">200 Elo Demon</strong>
                    <span className="hub-elo-badge is-demon">200 ELO</span>
                  </div>
                  <span className="hub-persona-tag">
                    Fake beginner · Hidden full-strength Stockfish 19
                  </span>
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={selectedPersona === 'rookie'}
                className={`hub-persona-card${selectedPersona === 'rookie' ? ' active' : ''}`}
                onClick={() => handleSelectPersona('rookie')}
              >
                <div className="hub-persona-avatar">
                  <TierBotAvatar tier="rookie" size={56} />
                </div>
                <div className="hub-persona-body">
                  <div className="hub-persona-top">
                    <strong className="hub-persona-name">Rookie Bot</strong>
                    <span className="hub-elo-badge">400 ELO</span>
                  </div>
                  <span className="hub-persona-tag">
                    Casual warm-up · Drops pieces freely
                  </span>
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={selectedPersona === 'club'}
                className={`hub-persona-card${selectedPersona === 'club' ? ' active' : ''}`}
                onClick={() => handleSelectPersona('club')}
              >
                <div className="hub-persona-avatar">
                  <TierBotAvatar tier="club" size={56} />
                </div>
                <div className="hub-persona-body">
                  <div className="hub-persona-top">
                    <strong className="hub-persona-name">Club Grinder</strong>
                    <span className="hub-elo-badge">1200 ELO</span>
                  </div>
                  <span className="hub-persona-tag">
                    Balanced club tactics &amp; clean development
                  </span>
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={selectedPersona === 'master'}
                className={`hub-persona-card${selectedPersona === 'master' ? ' active' : ''}`}
                onClick={() => handleSelectPersona('master')}
              >
                <div className="hub-persona-avatar">
                  <TierBotAvatar tier="master" size={56} />
                </div>
                <div className="hub-persona-body">
                  <div className="hub-persona-top">
                    <strong className="hub-persona-name">Master Engine</strong>
                    <span className="hub-elo-badge">2200 ELO</span>
                  </div>
                  <span className="hub-persona-tag">
                    Deep tactical calculation · Zero mercy
                  </span>
                </div>
              </button>
            </div>
          </div>

          <div className="hub-glass-card hub-match-config-card">
            <div className="hub-config-grid">
              {/* Play As */}
              <div className="hub-config-group">
                <span className="hub-section-label">2. Play As</span>
                <div
                  className="hub-capsule-row"
                  role="radiogroup"
                  aria-label="Play as color"
                >
                  {HUB_SIDE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={selectedSide === opt.id}
                      className={`hub-pill-btn hub-pill-btn--lg${selectedSide === opt.id ? ' active' : ''}`}
                      onClick={() => setSelectedSide(opt.id)}
                    >
                      {opt.id !== 'random' && (
                        <SideSwatchIcon color={opt.id} size={12} />
                      )}
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Time Control */}
              <div className="hub-config-group">
                <span className="hub-section-label">3. Time Control</span>
                <div
                  className="hub-tc-grid"
                  role="radiogroup"
                  aria-label="Time control"
                >
                  {HUB_TIME_CONTROLS.map((tc) => (
                    <button
                      key={tc.id}
                      type="button"
                      role="radio"
                      aria-checked={selectedTc === tc.id}
                      className={`hub-tc-pill${selectedTc === tc.id ? ' active' : ''}`}
                      onClick={() => setSelectedTc(tc.id)}
                    >
                      <strong>{tc.title}</strong>
                      <span className="mono">{tc.tag}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Engine Depth / Difficulty */}
            <div className="hub-config-group">
              <div className="hub-depth-header">
                <span className="hub-section-label">
                  {selectedPersona === 'demon'
                    ? '4. Demon Playstyle & Engine'
                    : '4. Engine Difficulty & Search Depth'}
                </span>
                <span className="hub-engine-spec mono">
                  {selectedPersona === 'demon'
                    ? demonTelemetryBadge
                    : `Stockfish Depth ${
                        activeProfile.depthMin === activeProfile.depthMax
                          ? activeProfile.depthMax
                          : `${activeProfile.depthMin}–${activeProfile.depthMax}`
                      } · MultiPV ${activeProfile.multipv}`}
                </span>
              </div>

              {selectedPersona === 'demon' ? (
                <div
                  className="hub-capsule-row"
                  role="radiogroup"
                  aria-label="200 Elo Demon playstyle"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedDemonStyle === 'cat_and_mouse'}
                    className={`hub-pill-btn hub-pill-btn--lg${selectedDemonStyle === 'cat_and_mouse' ? ' active' : ''}`}
                    onClick={() => setSelectedDemonStyle('cat_and_mouse')}
                  >
                    Cat &amp; Mouse (Trolls You)
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selectedDemonStyle === 'ruthless'}
                    className={`hub-pill-btn hub-pill-btn--lg${selectedDemonStyle === 'ruthless' ? ' active' : ''}`}
                    onClick={() => setSelectedDemonStyle('ruthless')}
                  >
                    Ruthless Mate (Fastest Kill)
                  </button>
                </div>
              ) : (
                <div
                  className="hub-elo-pills"
                  role="radiogroup"
                  aria-label="Engine difficulty Elo"
                >
                  {BOT_ELO_LEVELS.map((elo) => {
                    const prof = BOT_PROFILES[elo];
                    return (
                      <button
                        key={elo}
                        type="button"
                        role="radio"
                        aria-checked={selectedElo === elo}
                        className={`hub-elo-pill${selectedElo === elo ? ' active' : ''}`}
                        onClick={() => {
                          setSelectedElo(elo);
                          if (selectedPersona !== 'coach') {
                            if (elo <= 400) setSelectedPersona('rookie');
                            else if (elo >= 1600) setSelectedPersona('master');
                            else setSelectedPersona('club');
                          }
                        }}
                      >
                        <strong className="mono">{elo}</strong>
                        <span>D{prof.depthMax}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="hub-start-bar">
              <button
                type="button"
                className="hub-start-match-cta"
                onClick={handleLaunchBotMatch}
              >
                <PlayIcon size={18} />
                <span>Start Match</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
