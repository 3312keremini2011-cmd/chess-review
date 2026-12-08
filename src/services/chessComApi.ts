const CHESS_COM_API_BASE = 'https://api.chess.com/pub';
const RECENT_SEARCHES_KEY = 'chess_review_recent_chesscom_v1';

export interface ChessComProfile {
  username: string;
  name?: string;
  title?: string;
  avatar?: string;
  countryCode?: string;
  location?: string;
  followers: number;
  joined: number;
  lastOnline: number;
  status?: string;
  league?: string;
  isStreamer?: boolean;
  url: string;
}

export interface ChessComRatingBlock {
  current?: number;
  best?: number;
  wins: number;
  losses: number;
  draws: number;
}

export interface ChessComStats {
  rapid?: ChessComRatingBlock;
  blitz?: ChessComRatingBlock;
  bullet?: ChessComRatingBlock;
  daily?: ChessComRatingBlock;
  puzzleHighest?: number;
  puzzleRushBest?: number;
}

export interface ChessComGamePlayer {
  username: string;
  rating: number;
  result: string;
}

export interface ChessComGame {
  id: string;
  url: string;
  pgn?: string;
  timeControl: string;
  timeClass: 'bullet' | 'blitz' | 'rapid' | 'daily' | string;
  endTime: number;
  rated: boolean;
  rules: string;
  eco?: string;
  white: ChessComGamePlayer;
  black: ChessComGamePlayer;
  accuracies?: {
    white?: number;
    black?: number;
  };
}

export interface ChessComArchiveEntry {
  url: string;
  year: number;
  month: number;
  label: string;
}

export class ChessComApiError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'ChessComApiError';
    this.status = status;
  }
}

const MONTH_NAMES_TR = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

const profileCache = new Map<string, ChessComProfile>();
const statsCache = new Map<string, ChessComStats>();
const archivesCache = new Map<string, ChessComArchiveEntry[]>();
const monthGamesCache = new Map<string, ChessComGame[]>();

export function clearChessComApiCache(): void {
  profileCache.clear();
  statsCache.clear();
  archivesCache.clear();
  monthGamesCache.clear();
}

export function normalizeChessComUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

export function extractCountryCode(countryUrl?: string): string | undefined {
  if (!countryUrl) return undefined;
  const match = countryUrl.match(/\/country\/([A-Za-z]{2})$/i);
  return match ? match[1].toUpperCase() : undefined;
}

export function parseArchiveEntry(url: string): ChessComArchiveEntry {
  const match = url.match(/\/games\/(\d{4})\/(\d{2})$/);
  const year = match ? Number(match[1]) : 0;
  const month = match ? Number(match[2]) : 1;
  const monthName = MONTH_NAMES_TR[month - 1] ?? String(month);
  return {
    url,
    year,
    month,
    label: year > 0 ? `${monthName} ${year}` : url,
  };
}

export function getChessComGameOutcome(
  game: ChessComGame,
  username: string
): {
  userColor: 'w' | 'b';
  outcome: 'win' | 'loss' | 'draw';
  label: string;
} {
  const norm = normalizeChessComUsername(username);
  const isWhite = normalizeChessComUsername(game.white.username) === norm;
  const userSide = isWhite ? game.white : game.black;
  const res = (userSide.result ?? '').toLowerCase();

  if (res === 'win') {
    return {
      userColor: isWhite ? 'w' : 'b',
      outcome: 'win',
      label: 'Kazandı',
    };
  }

  const drawResults = new Set([
    'agreed',
    'repetition',
    'stalemate',
    'insufficient',
    '50move',
    'timevsinsufficient',
  ]);
  if (drawResults.has(res)) {
    return {
      userColor: isWhite ? 'w' : 'b',
      outcome: 'draw',
      label: 'Berabere',
    };
  }

  return {
    userColor: isWhite ? 'w' : 'b',
    outcome: 'loss',
    label: 'Kaybetti',
  };
}

export function formatUnixDate(unixSeconds: number): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return '—';
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(unixSeconds * 1000));
  } catch {
    return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
  }
}

async function fetchJson<T>(
  url: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<T> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ChessComApiError(
      'Chess.com sunucusuna ulaşılamadı. İnternet bağlantınızı kontrol edin.'
    );
  }

  if (response.status === 404) {
    throw new ChessComApiError(
      'Chess.com kullanıcısı bulunamadı. Kullanıcı adını kontrol edin.',
      404
    );
  }

  if (response.status === 429) {
    throw new ChessComApiError(
      'Chess.com API istek sınırına ulaşıldı. Birkaç saniye sonra tekrar deneyin.',
      429
    );
  }

  if (!response.ok) {
    throw new ChessComApiError(
      `Chess.com API hatası (HTTP ${response.status}).`,
      response.status
    );
  }

  return (await response.json()) as T;
}

function parseRatingBlock(raw: unknown): ChessComRatingBlock | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const last = obj.last as Record<string, unknown> | undefined;
  const best = obj.best as Record<string, unknown> | undefined;
  const record = obj.record as Record<string, unknown> | undefined;

  const current = typeof last?.rating === 'number' ? last.rating : undefined;
  const bestRating = typeof best?.rating === 'number' ? best.rating : undefined;
  const wins = typeof record?.win === 'number' ? record.win : 0;
  const losses = typeof record?.loss === 'number' ? record.loss : 0;
  const draws = typeof record?.draw === 'number' ? record.draw : 0;

  if (current === undefined && wins + losses + draws === 0) return undefined;
  return { current, best: bestRating, wins, losses, draws };
}

export async function fetchChessComProfile(
  rawUsername: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<ChessComProfile> {
  const username = normalizeChessComUsername(rawUsername);
  if (!username) {
    throw new ChessComApiError('Lütfen bir Chess.com kullanıcı adı girin.');
  }

  const cached = profileCache.get(username);
  if (cached) return cached;

  const data = await fetchJson<Record<string, unknown>>(
    `${CHESS_COM_API_BASE}/player/${encodeURIComponent(username)}`,
    signal,
    fetchImpl
  );

  const profile: ChessComProfile = {
    username: typeof data.username === 'string' ? data.username : username,
    name: typeof data.name === 'string' ? data.name : undefined,
    title: typeof data.title === 'string' ? data.title : undefined,
    avatar: typeof data.avatar === 'string' ? data.avatar : undefined,
    countryCode: extractCountryCode(
      typeof data.country === 'string' ? data.country : undefined
    ),
    location: typeof data.location === 'string' ? data.location : undefined,
    followers: typeof data.followers === 'number' ? data.followers : 0,
    joined: typeof data.joined === 'number' ? data.joined : 0,
    lastOnline: typeof data.last_online === 'number' ? data.last_online : 0,
    status: typeof data.status === 'string' ? data.status : undefined,
    league: typeof data.league === 'string' ? data.league : undefined,
    isStreamer: Boolean(data.is_streamer),
    url:
      typeof data.url === 'string'
        ? data.url
        : `https://www.chess.com/member/${encodeURIComponent(username)}`,
  };

  profileCache.set(username, profile);
  return profile;
}

export async function fetchChessComStats(
  rawUsername: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<ChessComStats> {
  const username = normalizeChessComUsername(rawUsername);
  const cached = statsCache.get(username);
  if (cached) return cached;

  const data = await fetchJson<Record<string, unknown>>(
    `${CHESS_COM_API_BASE}/player/${encodeURIComponent(username)}/stats`,
    signal,
    fetchImpl
  );

  const tactics = data.tactics as Record<string, unknown> | undefined;
  const tacticsHighest = tactics?.highest as Record<string, unknown> | undefined;
  const puzzleRush = data.puzzle_rush as Record<string, unknown> | undefined;
  const puzzleRushBest = puzzleRush?.best as Record<string, unknown> | undefined;

  const stats: ChessComStats = {
    rapid: parseRatingBlock(data.chess_rapid),
    blitz: parseRatingBlock(data.chess_blitz),
    bullet: parseRatingBlock(data.chess_bullet),
    daily: parseRatingBlock(data.chess_daily),
    puzzleHighest:
      typeof tacticsHighest?.rating === 'number'
        ? tacticsHighest.rating
        : undefined,
    puzzleRushBest:
      typeof puzzleRushBest?.score === 'number'
        ? puzzleRushBest.score
        : undefined,
  };

  statsCache.set(username, stats);
  return stats;
}

export async function fetchChessComArchives(
  rawUsername: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<ChessComArchiveEntry[]> {
  const username = normalizeChessComUsername(rawUsername);
  const cached = archivesCache.get(username);
  if (cached) return cached;

  const data = await fetchJson<{ archives?: unknown }>(
    `${CHESS_COM_API_BASE}/player/${encodeURIComponent(username)}/games/archives`,
    signal,
    fetchImpl
  );

  const rawList = Array.isArray(data.archives) ? data.archives : [];
  const entries = rawList
    .filter((u): u is string => typeof u === 'string')
    .map(parseArchiveEntry)
    .reverse(); // En yeni ay ilk sırada

  archivesCache.set(username, entries);
  return entries;
}

export async function fetchChessComMonthGames(
  archiveUrl: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<ChessComGame[]> {
  const cached = monthGamesCache.get(archiveUrl);
  if (cached) return cached;

  const data = await fetchJson<{ games?: unknown }>(
    archiveUrl,
    signal,
    fetchImpl
  );
  const rawGames = Array.isArray(data.games) ? data.games : [];

  const games: ChessComGame[] = [];
  for (let i = 0; i < rawGames.length; i++) {
    const g = rawGames[i] as Record<string, unknown>;
    const whiteRaw = g.white as Record<string, unknown> | undefined;
    const blackRaw = g.black as Record<string, unknown> | undefined;
    if (!whiteRaw || !blackRaw) continue;

    const accRaw = g.accuracies as Record<string, unknown> | undefined;
    const url = typeof g.url === 'string' ? g.url : `${archiveUrl}#${i}`;
    games.push({
      id: url,
      url,
      pgn: typeof g.pgn === 'string' ? g.pgn : undefined,
      timeControl:
        typeof g.time_control === 'string' ? g.time_control : '—',
      timeClass: typeof g.time_class === 'string' ? g.time_class : 'rapid',
      endTime: typeof g.end_time === 'number' ? g.end_time : 0,
      rated: Boolean(g.rated),
      rules: typeof g.rules === 'string' ? g.rules : 'chess',
      eco: typeof g.eco === 'string' ? g.eco : undefined,
      white: {
        username:
          typeof whiteRaw.username === 'string' ? whiteRaw.username : 'Beyaz',
        rating: typeof whiteRaw.rating === 'number' ? whiteRaw.rating : 0,
        result: typeof whiteRaw.result === 'string' ? whiteRaw.result : '',
      },
      black: {
        username:
          typeof blackRaw.username === 'string' ? blackRaw.username : 'Siyah',
        rating: typeof blackRaw.rating === 'number' ? blackRaw.rating : 0,
        result: typeof blackRaw.result === 'string' ? blackRaw.result : '',
      },
      accuracies: accRaw
        ? {
            white:
              typeof accRaw.white === 'number' ? accRaw.white : undefined,
            black:
              typeof accRaw.black === 'number' ? accRaw.black : undefined,
          }
        : undefined,
    });
  }

  games.sort((a, b) => b.endTime - a.endTime);
  monthGamesCache.set(archiveUrl, games);
  return games;
}

export interface FetchRecentGamesOptions {
  /** Zaten yüklenmiş arşiv listesi (verilmezse API'den çekilir) */
  archives?: ReadonlyArray<ChessComArchiveEntry>;
  timeClassFilter?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  onProgress?: (collected: number, target: number) => void;
}

/**
 * Seçilen Chess.com oyuncusunun en yeni aylardan geriye doğru son `targetCount` (2–1000)
 * standart satranç (`rules === 'chess'`, PGN'li) maçını toplar.
 */
export async function fetchRecentChessComGames(
  rawUsername: string,
  targetCount: number,
  options: FetchRecentGamesOptions = {}
): Promise<ChessComGame[]> {
  const safeTarget = Math.max(2, Math.min(1000, Math.round(targetCount)));
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeFilter = options.timeClassFilter ?? 'all';

  const archiveList =
    options.archives ??
    (await fetchChessComArchives(rawUsername, options.signal, fetchImpl));

  const collected: ChessComGame[] = [];
  const seenIds = new Set<string>();

  for (const archive of archiveList) {
    if (options.signal?.aborted) {
      throw new DOMException('İstek iptal edildi', 'AbortError');
    }
    if (collected.length >= safeTarget) break;

    const monthGames = await fetchChessComMonthGames(
      archive.url,
      options.signal,
      fetchImpl
    );

    for (const game of monthGames) {
      if (game.rules !== 'chess' || !game.pgn) continue;
      if (timeFilter !== 'all' && game.timeClass !== timeFilter) continue;
      if (seenIds.has(game.id)) continue;
      seenIds.add(game.id);
      collected.push(game);
      if (collected.length >= safeTarget) break;
    }

    options.onProgress?.(collected.length, safeTarget);
  }

  return collected;
}

export function loadRecentChessComSearches(): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function saveRecentChessComSearch(username: string): string[] {
  const norm = normalizeChessComUsername(username);
  if (!norm) return loadRecentChessComSearches();
  const prev = loadRecentChessComSearches().filter((u) => u !== norm);
  const next = [norm, ...prev].slice(0, 6);
  try {
    window.localStorage?.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // storage kapalı olabilir
  }
  return next;
}
