import type {
  AppSettings,
  BoardThemeId,
  PieceColor,
  TimeCategory,
} from '../types/chess';
import { calculateEloChange, DEFAULT_ELO } from '../core/eloRating';

const USERS_STORAGE_KEY = 'chess_review_users_v1';
const ACTIVE_USER_KEY = 'chess_review_active_user_v1';
const BOARD_THEME_KEY = 'chess_review_board_theme_v1';
const SHOW_COORDS_KEY = 'chess_review_show_coords_v1';
/** Mevcut tüm kullanıcıların ELO'sunu yalnızca bu güncellemeye özel bir kez 400'e sıfırlayan migration bayrağı */
export const ELO_RESET_400_MIGRATION_KEY = 'chess_review_elo_reset_400_v1';

const AVATAR_PALETTE = [
  '#5c9ce6',
  '#22bfa0',
  '#7eb249',
  '#d9b036',
  '#df842c',
  '#a57ee6',
  '#e06c75',
];

export interface RatingHistoryPoint {
  timestamp: number;
  category: TimeCategory | 'puzzle';
  rating: number;
  delta: number;
}

export interface SavedGameRecord {
  id: string;
  playedAt: number;
  mode: 'online' | 'bot' | 'local';
  rated: boolean;
  category: TimeCategory;
  timeControlLabel: string;
  playerColor: PieceColor;
  opponentName: string;
  opponentElo?: number;
  outcome: 'win' | 'loss' | 'draw';
  reason: string;
  eloBefore?: number;
  eloAfter?: number;
  eloDelta?: number;
  opening?: string;
  movesCount: number;
  pgn: string;
}

export interface UserStats {
  wins: number;
  losses: number;
  draws: number;
  puzzlesSolved: number;
  puzzlesAttempted: number;
  puzzleStreak: number;
  bestPuzzleStreak: number;
}

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  email: string;
  chessComUsername?: string;
  avatarColor: string;
  createdAt: number;
  ratings: Record<TimeCategory | 'puzzle', number>;
  gamesByCategory: Record<TimeCategory, number>;
  ratingHistory: RatingHistoryPoint[];
  stats: UserStats;
  games: SavedGameRecord[];
  settings?: Partial<AppSettings>;
}

interface StoredUserRecord extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
}

export interface LeaderboardEntry {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const input = `${salt}::${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  // Test veya non-secure ortamlar için deterministik FNV-1a yedek özeti
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function stripSecrets(rec: StoredUserRecord): UserProfile {
  const { passwordHash: _h, passwordSalt: _s, ...profile } = rec;
  return profile;
}

function readRawStoredUsers(storage: Storage): StoredUserRecord[] {
  try {
    const raw = storage.getItem(USERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (u): u is StoredUserRecord =>
        Boolean(u) &&
        typeof u === 'object' &&
        typeof u.id === 'string' &&
        typeof u.username === 'string'
    );
  } catch {
    return [];
  }
}

function saveAllStoredUsers(users: StoredUserRecord[]): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // kota dolu olabilir
  }
}

/**
 * Tek seferlik ELO 400 sıfırlama migration'ı:
 * - Daha önce çalışmadıysa (`chess_review_elo_reset_400_v1 !== '1'`), kayıtlı tüm kullanıcıların
 *   tüm oyun türlerindeki (`bullet`, `blitz`, `rapid`, `classical`, `puzzle`) ELO değerlerini
 *   bir kez `400` yapar ve bayrağı kalıcı olarak işaretler.
 * - Sonraki sayfa yenilemelerinde tekrar sıfırlamaz; yeni maçlarda ELO normal şekilde değişir.
 */
export function ensureInitialEloResetMigration(): boolean {
  const storage = getStorage();
  if (!storage) return false;

  try {
    if (storage.getItem(ELO_RESET_400_MIGRATION_KEY) === '1') {
      return false;
    }

    const users = readRawStoredUsers(storage);
    if (users.length > 0) {
      const now = Date.now();
      const migrated: StoredUserRecord[] = users.map((u) => ({
        ...u,
        ratings: {
          bullet: DEFAULT_ELO,
          blitz: DEFAULT_ELO,
          rapid: DEFAULT_ELO,
          classical: DEFAULT_ELO,
          puzzle: DEFAULT_ELO,
        },
        ratingHistory: [
          {
            timestamp: now,
            category: 'rapid',
            rating: DEFAULT_ELO,
            delta: 0,
          },
        ],
      }));
      storage.setItem(USERS_STORAGE_KEY, JSON.stringify(migrated));
    }

    storage.setItem(ELO_RESET_400_MIGRATION_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

function loadAllStoredUsers(): StoredUserRecord[] {
  const storage = getStorage();
  if (!storage) return [];
  ensureInitialEloResetMigration();
  return readRawStoredUsers(storage);
}

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '');
}

export function getCurrentUser(): UserProfile | null {
  const storage = getStorage();
  if (!storage) return null;
  const activeId = storage.getItem(ACTIVE_USER_KEY);
  if (!activeId) return null;
  const users = loadAllStoredUsers();
  const found = users.find((u) => u.id === activeId);
  return found ? stripSecrets(found) : null;
}

export function logoutUser(): void {
  const storage = getStorage();
  storage?.removeItem(ACTIVE_USER_KEY);
}

export async function registerUser(input: {
  username: string;
  displayName?: string;
  email: string;
  password: string;
  chessComUsername?: string;
}): Promise<{ ok: true; user: UserProfile } | { ok: false; error: string }> {
  const username = normalizeUsername(input.username);
  const email = input.email.trim().toLowerCase();
  const displayName = (input.displayName?.trim() || input.username.trim()).slice(
    0,
    32
  );

  if (username.length < 3 || username.length > 24) {
    return {
      ok: false,
      error: 'Kullanıcı adı 3–24 karakter arası (harf, rakam, _, .) olmalıdır.',
    };
  }
  if (!email || !email.includes('@')) {
    return { ok: false, error: 'Geçerli bir e-posta adresi girin.' };
  }
  if (input.password.length < 6) {
    return { ok: false, error: 'Parola en az 6 karakter olmalıdır.' };
  }

  const users = loadAllStoredUsers();
  if (users.some((u) => u.username === username)) {
    return { ok: false, error: 'Bu kullanıcı adı zaten alınmış.' };
  }
  if (users.some((u) => u.email === email)) {
    return { ok: false, error: 'Bu e-posta adresiyle kayıtlı bir hesap var.' };
  }

  const salt = createId('salt');
  const passwordHash = await hashPassword(input.password, salt);
  const now = Date.now();
  const avatarColor =
    AVATAR_PALETTE[users.length % AVATAR_PALETTE.length] ?? '#5c9ce6';

  const newRecord: StoredUserRecord = {
    id: createId('usr'),
    username,
    displayName: displayName || username,
    email,
    chessComUsername: input.chessComUsername?.trim() || undefined,
    avatarColor,
    createdAt: now,
    passwordSalt: salt,
    passwordHash,
    ratings: {
      bullet: DEFAULT_ELO,
      blitz: DEFAULT_ELO,
      rapid: DEFAULT_ELO,
      classical: DEFAULT_ELO,
      puzzle: DEFAULT_ELO,
    },
    gamesByCategory: {
      bullet: 0,
      blitz: 0,
      rapid: 0,
      classical: 0,
    },
    ratingHistory: [
      { timestamp: now, category: 'rapid', rating: DEFAULT_ELO, delta: 0 },
    ],
    stats: {
      wins: 0,
      losses: 0,
      draws: 0,
      puzzlesSolved: 0,
      puzzlesAttempted: 0,
      puzzleStreak: 0,
      bestPuzzleStreak: 0,
    },
    games: [],
  };

  users.push(newRecord);
  saveAllStoredUsers(users);
  getStorage()?.setItem(ACTIVE_USER_KEY, newRecord.id);

  return { ok: true, user: stripSecrets(newRecord) };
}

export async function loginUser(input: {
  identifier: string;
  password: string;
}): Promise<{ ok: true; user: UserProfile } | { ok: false; error: string }> {
  const idRaw = input.identifier.trim().toLowerCase();
  if (!idRaw || !input.password) {
    return {
      ok: false,
      error: 'Kullanıcı adı / e-posta ve parola gereklidir.',
    };
  }

  const users = loadAllStoredUsers();
  const found = users.find(
    (u) => u.username === normalizeUsername(idRaw) || u.email === idRaw
  );
  if (!found) {
    return { ok: false, error: 'Hesap bulunamadı.' };
  }

  const candidateHash = await hashPassword(input.password, found.passwordSalt);
  if (candidateHash !== found.passwordHash) {
    return { ok: false, error: 'Parola hatalı.' };
  }

  getStorage()?.setItem(ACTIVE_USER_KEY, found.id);
  return { ok: true, user: stripSecrets(found) };
}

export function updateUserProfile(
  userId: string,
  patch: { displayName?: string; chessComUsername?: string }
): UserProfile | null {
  const users = loadAllStoredUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx < 0) return null;

  const target = users[idx];
  const updated: StoredUserRecord = {
    ...target,
    displayName:
      patch.displayName !== undefined && patch.displayName.trim().length > 0
        ? patch.displayName.trim().slice(0, 32)
        : target.displayName,
    chessComUsername:
      patch.chessComUsername !== undefined
        ? patch.chessComUsername.trim() || undefined
        : target.chessComUsername,
  };

  users[idx] = updated;
  saveAllStoredUsers(users);
  return stripSecrets(updated);
}

export function updateUserSettings(
  userId: string,
  settings: Partial<AppSettings>
): UserProfile | null {
  const users = loadAllStoredUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx < 0) return null;

  const target = users[idx];
  const updated: StoredUserRecord = {
    ...target,
    settings: {
      ...(target.settings ?? {}),
      ...settings,
    },
  };

  users[idx] = updated;
  saveAllStoredUsers(users);
  return stripSecrets(updated);
}

export interface RecordMatchInput {
  userId: string;
  mode: 'online' | 'bot' | 'local';
  rated: boolean;
  category: TimeCategory;
  timeControlLabel: string;
  playerColor: PieceColor;
  opponentName: string;
  opponentElo?: number;
  outcome: 'win' | 'loss' | 'draw';
  reason: string;
  opening?: string;
  movesCount: number;
  pgn: string;
}

export function recordGameForUser(
  input: RecordMatchInput
): { user: UserProfile; eloDelta?: number; newElo?: number } | null {
  const users = loadAllStoredUsers();
  const idx = users.findIndex((u) => u.id === input.userId);
  if (idx < 0) return null;

  const target = users[idx];
  const now = Date.now();
  const score: 1 | 0.5 | 0 =
    input.outcome === 'win' ? 1 : input.outcome === 'draw' ? 0.5 : 0;

  let eloBefore: number | undefined;
  let eloAfter: number | undefined;
  let eloDelta: number | undefined;

  const nextRatings = { ...target.ratings };
  const nextGamesByCat = { ...target.gamesByCategory };
  const nextHistory = [...target.ratingHistory];

  if (input.rated) {
    eloBefore = target.ratings[input.category] ?? DEFAULT_ELO;
    const oppElo = input.opponentElo ?? DEFAULT_ELO;
    const played = target.gamesByCategory[input.category] ?? 0;
    const change = calculateEloChange(eloBefore, oppElo, score, played);
    eloAfter = change.newElo;
    eloDelta = change.delta;

    nextRatings[input.category] = eloAfter;
    nextGamesByCat[input.category] = played + 1;
    nextHistory.push({
      timestamp: now,
      category: input.category,
      rating: eloAfter,
      delta: eloDelta,
    });
  }

  const savedGame: SavedGameRecord = {
    id: createId('gm'),
    playedAt: now,
    mode: input.mode,
    rated: input.rated,
    category: input.category,
    timeControlLabel: input.timeControlLabel,
    playerColor: input.playerColor,
    opponentName: input.opponentName,
    opponentElo: input.opponentElo,
    outcome: input.outcome,
    reason: input.reason,
    eloBefore,
    eloAfter,
    eloDelta,
    opening: input.opening,
    movesCount: input.movesCount,
    pgn: input.pgn,
  };

  const nextStats: UserStats = {
    ...target.stats,
    wins: target.stats.wins + (input.outcome === 'win' ? 1 : 0),
    losses: target.stats.losses + (input.outcome === 'loss' ? 1 : 0),
    draws: target.stats.draws + (input.outcome === 'draw' ? 1 : 0),
  };

  const updated: StoredUserRecord = {
    ...target,
    ratings: nextRatings,
    gamesByCategory: nextGamesByCat,
    ratingHistory: nextHistory.slice(-80),
    stats: nextStats,
    games: [savedGame, ...target.games].slice(0, 200),
  };

  users[idx] = updated;
  saveAllStoredUsers(users);

  return {
    user: stripSecrets(updated),
    eloDelta,
    newElo: eloAfter,
  };
}

export function recordPuzzleResultForUser(
  userId: string,
  puzzleRating: number,
  solvedCleanly: boolean
): { user: UserProfile; delta: number; newRating: number } | null {
  const users = loadAllStoredUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx < 0) return null;

  const target = users[idx];
  const current = target.ratings.puzzle ?? DEFAULT_ELO;
  const change = calculateEloChange(
    current,
    puzzleRating,
    solvedCleanly ? 1 : 0,
    target.stats.puzzlesAttempted
  );

  const nextStreak = solvedCleanly ? target.stats.puzzleStreak + 1 : 0;
  const updated: StoredUserRecord = {
    ...target,
    ratings: {
      ...target.ratings,
      puzzle: change.newElo,
    },
    ratingHistory: [
      ...target.ratingHistory,
      {
        timestamp: Date.now(),
        category: 'puzzle' as const,
        rating: change.newElo,
        delta: change.delta,
      },
    ].slice(-80),
    stats: {
      ...target.stats,
      puzzlesAttempted: target.stats.puzzlesAttempted + 1,
      puzzlesSolved: target.stats.puzzlesSolved + (solvedCleanly ? 1 : 0),
      puzzleStreak: nextStreak,
      bestPuzzleStreak: Math.max(target.stats.bestPuzzleStreak, nextStreak),
    },
  };

  users[idx] = updated;
  saveAllStoredUsers(users);

  return {
    user: stripSecrets(updated),
    delta: change.delta,
    newRating: change.newElo,
  };
}

export function getLeaderboard(
  category: TimeCategory | 'puzzle' = 'rapid'
): LeaderboardEntry[] {
  const users = loadAllStoredUsers();
  return users
    .map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      avatarColor: u.avatarColor,
      rating: u.ratings[category] ?? DEFAULT_ELO,
      wins: u.stats.wins,
      losses: u.stats.losses,
      draws: u.stats.draws,
    }))
    .sort((a, b) => b.rating - a.rating);
}

export function loadBoardTheme(): BoardThemeId {
  const val = getStorage()?.getItem(BOARD_THEME_KEY);
  if (
    val === 'amber' ||
    val === 'classic' ||
    val === 'wood' ||
    val === 'ocean' ||
    val === 'tournament'
  ) {
    return val;
  }
  return 'amber';
}

export function saveBoardTheme(theme: BoardThemeId): void {
  getStorage()?.setItem(BOARD_THEME_KEY, theme);
}

export function loadShowCoordinates(): boolean {
  const val = getStorage()?.getItem(SHOW_COORDS_KEY);
  return val !== '0';
}

export function saveShowCoordinates(show: boolean): void {
  getStorage()?.setItem(SHOW_COORDS_KEY, show ? '1' : '0');
}
