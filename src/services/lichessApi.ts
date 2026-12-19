import type { PieceColor } from '../types/chess';
import type { BatchGameInput } from '../types/review';
import { parsePgnGame, type ParsedPgnGame } from '../core/chessRules';

const LICHESS_API_BASE = 'https://lichess.org/api';

export interface LichessProfile {
  username: string;
  title?: string;
  url: string;
  perfs: {
    bullet?: number;
    blitz?: number;
    rapid?: number;
    classical?: number;
  };
}

export interface LichessGame {
  id: string;
  url: string;
  pgn: string;
  speed: string;
  rated: boolean;
  createdAt: number;
  opening?: string;
  eco?: string;
  white: {
    username: string;
    rating?: number;
  };
  black: {
    username: string;
    rating?: number;
  };
  winner?: 'white' | 'black';
  status: string;
}

export class LichessApiError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'LichessApiError';
    this.status = status;
  }
}

export function normalizeLichessUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '');
}

export async function fetchLichessProfile(
  rawUsername: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch
): Promise<LichessProfile> {
  const username = normalizeLichessUsername(rawUsername);
  if (!username) {
    throw new LichessApiError('Please enter a Lichess username.');
  }

  let response: Response;
  try {
    response = await fetchImpl(
      `${LICHESS_API_BASE}/user/${encodeURIComponent(username)}`,
      {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      }
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new LichessApiError(
      'Could not reach Lichess servers. Check your internet connection.'
    );
  }

  if (response.status === 404) {
    throw new LichessApiError(
      'Lichess player not found. Double-check the username.',
      404
    );
  }
  if (response.status === 429) {
    throw new LichessApiError(
      'Lichess API rate limit reached. Try again in a few seconds.',
      429
    );
  }
  if (!response.ok) {
    throw new LichessApiError(
      `Lichess API error (HTTP ${response.status}).`,
      response.status
    );
  }

  const data = (await response.json()) as Record<string, unknown>;
  const perfsRaw = (data.perfs ?? {}) as Record<
    string,
    { rating?: number } | undefined
  >;

  return {
    username: typeof data.username === 'string' ? data.username : username,
    title: typeof data.title === 'string' ? data.title : undefined,
    url:
      typeof data.url === 'string'
        ? data.url
        : `https://lichess.org/@/${encodeURIComponent(username)}`,
    perfs: {
      bullet: perfsRaw.bullet?.rating,
      blitz: perfsRaw.blitz?.rating,
      rapid: perfsRaw.rapid?.rating,
      classical: perfsRaw.classical?.rating,
    },
  };
}

export async function fetchRecentLichessGames(
  rawUsername: string,
  maxGames = 20,
  options: {
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
    onProgress?: (collected: number, target: number) => void;
  } = {}
): Promise<LichessGame[]> {
  const username = normalizeLichessUsername(rawUsername);
  if (!username) {
    throw new LichessApiError('Please enter a Lichess username.');
  }

  const safeMax = Math.max(1, Math.min(1000, Math.round(maxGames)));
  const fetchImpl = options.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchImpl(
      `${LICHESS_API_BASE}/games/user/${encodeURIComponent(username)}?max=${safeMax}&pgnInJson=true&opening=true&perfType=bullet,blitz,rapid,classical`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/x-ndjson',
        },
        signal: options.signal,
      }
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new LichessApiError(
      'Could not reach Lichess servers. Check your internet connection.'
    );
  }

  if (response.status === 404) {
    throw new LichessApiError(
      'Lichess player not found. Double-check the username.',
      404
    );
  }
  if (response.status === 429) {
    throw new LichessApiError(
      'Lichess API rate limit reached. Try again in a few seconds.',
      429
    );
  }
  if (!response.ok) {
    throw new LichessApiError(
      `Lichess API error (HTTP ${response.status}).`,
      response.status
    );
  }

  const text = await response.text();
  const lines = text.split('\n');
  const games: LichessGame[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      if (obj.variant && obj.variant !== 'standard') continue;
      const pgn = typeof obj.pgn === 'string' ? obj.pgn : '';
      if (!pgn) continue;

      const players = obj.players as
        | {
            white?: { user?: { name?: string }; rating?: number };
            black?: { user?: { name?: string }; rating?: number };
          }
        | undefined;
      const opening = obj.opening as { name?: string; eco?: string } | undefined;
      const id =
        typeof obj.id === 'string' ? obj.id : `lichess_${games.length}`;

      games.push({
        id,
        url: `https://lichess.org/${id}`,
        pgn,
        speed: typeof obj.speed === 'string' ? obj.speed : 'rapid',
        rated: Boolean(obj.rated),
        createdAt:
          typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
        opening: opening?.name,
        eco: opening?.eco,
        white: {
          username: players?.white?.user?.name ?? 'White',
          rating: players?.white?.rating,
        },
        black: {
          username: players?.black?.user?.name ?? 'Black',
          rating: players?.black?.rating,
        },
        winner:
          obj.winner === 'white' || obj.winner === 'black'
            ? obj.winner
            : undefined,
        status: typeof obj.status === 'string' ? obj.status : 'finished',
      });

      options.onProgress?.(games.length, safeMax);
    } catch {
      // Skip malformed NDJSON line
    }
  }

  return games;
}

export function getLichessGameOutcome(
  game: LichessGame,
  username: string
): {
  userColor: PieceColor;
  outcome: 'win' | 'loss' | 'draw';
} {
  const norm = username.trim().toLowerCase();
  const isWhite = game.white.username.trim().toLowerCase() === norm;
  const userColor: PieceColor = isWhite ? 'w' : 'b';

  if (!game.winner) {
    return { userColor, outcome: 'draw' };
  }
  const won =
    (isWhite && game.winner === 'white') ||
    (!isWhite && game.winner === 'black');
  return { userColor, outcome: won ? 'win' : 'loss' };
}

export function lichessGameToBatchInput(
  game: LichessGame,
  username: string
): BatchGameInput {
  const { userColor, outcome } = getLichessGameOutcome(game, username);
  const isWhite = userColor === 'w';
  const self = isWhite ? game.white : game.black;
  const opp = isWhite ? game.black : game.white;

  return {
    id: game.id,
    pgn: game.pgn,
    playerColor: userColor,
    playerName: self.username,
    opponentName: opp.username,
    playerElo: self.rating,
    opponentElo: opp.rating,
    outcome,
    timeControlLabel:
      game.speed.charAt(0).toUpperCase() + game.speed.slice(1),
    playedAt: game.createdAt,
    opening: game.opening,
    source: 'lichess',
  };
}

export function lichessGameToParsedPgn(
  game: LichessGame,
  username: string
): { parsed: ParsedPgnGame; perspective: PieceColor } | null {
  const parsed = parsePgnGame(game.pgn, 'lichess');
  if (!parsed || parsed.moves.length === 0) return null;

  const { userColor } = getLichessGameOutcome(game, username);
  parsed.metadata = {
    ...parsed.metadata,
    whiteName: game.white.username,
    blackName: game.black.username,
    whiteElo: game.white.rating ?? parsed.metadata.whiteElo,
    blackElo: game.black.rating ?? parsed.metadata.blackElo,
    opening: game.opening ?? parsed.metadata.opening,
    eco: game.eco ?? parsed.metadata.eco,
    source: 'lichess',
  };
  return { parsed, perspective: userColor };
}
