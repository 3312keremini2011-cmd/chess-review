import type {
  TimeCategory,
  TimeControlConfig,
  TimeControlId,
} from '../types/chess';

export const DEFAULT_ELO = 400;
export const MIN_ELO = 100;

export const TIME_CONTROLS: ReadonlyArray<TimeControlConfig> = [
  {
    id: 'unlimited',
    label: 'Unlimited',
    baseSeconds: 0,
    incrementSeconds: 0,
    category: 'classical',
  },
  {
    id: '1+0',
    label: '1+0',
    baseSeconds: 60,
    incrementSeconds: 0,
    category: 'bullet',
  },
  {
    id: '2+1',
    label: '2+1',
    baseSeconds: 120,
    incrementSeconds: 1,
    category: 'bullet',
  },
  {
    id: '3+0',
    label: '3+0',
    baseSeconds: 180,
    incrementSeconds: 0,
    category: 'blitz',
  },
  {
    id: '3+2',
    label: '3+2',
    baseSeconds: 180,
    incrementSeconds: 2,
    category: 'blitz',
  },
  {
    id: '5+0',
    label: '5+0',
    baseSeconds: 300,
    incrementSeconds: 0,
    category: 'blitz',
  },
  {
    id: '10+0',
    label: '10+0',
    baseSeconds: 600,
    incrementSeconds: 0,
    category: 'rapid',
  },
  {
    id: '15+10',
    label: '15+10',
    baseSeconds: 900,
    incrementSeconds: 10,
    category: 'rapid',
  },
];

export const TIME_CATEGORY_LABELS: Record<TimeCategory | 'puzzle', string> = {
  bullet: 'Bullet',
  blitz: 'Blitz',
  rapid: 'Rapid',
  classical: 'Classical',
  puzzle: 'Puzzles',
};

export function getTimeControlConfig(id: TimeControlId): TimeControlConfig {
  return TIME_CONTROLS.find((tc) => tc.id === id) ?? TIME_CONTROLS[0];
}

/**
 * Chess.com / FIDE standardına göre süre kategorisi:
 * tahmini süre = taban + 40 * artış
 */
export function classifyTimeCategory(
  baseSeconds: number,
  incrementSeconds: number
): TimeCategory {
  if (baseSeconds <= 0) return 'classical';
  const estimated = baseSeconds + 40 * Math.max(0, incrementSeconds);
  if (estimated < 180) return 'bullet';
  if (estimated < 600) return 'blitz';
  if (estimated < 1800) return 'rapid';
  return 'classical';
}

export function formatClockMs(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSeconds = Math.floor(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (clamped < 20_000) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `${minutes}:${String(seconds).padStart(2, '0')}.${tenths}`;
  }

  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function expectedScore(ratingA: number, ratingB: number): number {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

export function getKFactor(elo: number, gamesPlayed: number): number {
  if (gamesPlayed < 10) return 40;
  if (elo < 2000) return 32;
  if (elo < 2400) return 24;
  return 16;
}

export interface EloChangeResult {
  oldElo: number;
  newElo: number;
  delta: number;
}

/**
 * Standart FIDE / Chess.com ELO değişim hesabı.
 * score: 1 = galibiyet, 0.5 = beraberlik, 0 = mağlubiyet.
 */
export function calculateEloChange(
  playerElo: number,
  opponentElo: number,
  score: 1 | 0.5 | 0,
  gamesPlayed = 10
): EloChangeResult {
  const safePlayer = Math.max(MIN_ELO, Math.round(playerElo));
  const safeOpponent = Math.max(MIN_ELO, Math.round(opponentElo));
  const k = getKFactor(safePlayer, gamesPlayed);
  const expected = expectedScore(safePlayer, safeOpponent);
  const rawDelta = Math.round(k * (score - expected));
  const newElo = Math.max(MIN_ELO, safePlayer + rawDelta);
  return {
    oldElo: safePlayer,
    newElo,
    delta: newElo - safePlayer,
  };
}

export function calculateMatchEloUpdate(params: {
  whiteElo: number;
  blackElo: number;
  winner: 'w' | 'b' | 'draw';
  whiteGames?: number;
  blackGames?: number;
}): {
  white: EloChangeResult;
  black: EloChangeResult;
} {
  const whiteScore: 1 | 0.5 | 0 =
    params.winner === 'w' ? 1 : params.winner === 'draw' ? 0.5 : 0;
  const blackScore: 1 | 0.5 | 0 =
    params.winner === 'b' ? 1 : params.winner === 'draw' ? 0.5 : 0;

  return {
    white: calculateEloChange(
      params.whiteElo,
      params.blackElo,
      whiteScore,
      params.whiteGames ?? 10
    ),
    black: calculateEloChange(
      params.blackElo,
      params.whiteElo,
      blackScore,
      params.blackGames ?? 10
    ),
  };
}
