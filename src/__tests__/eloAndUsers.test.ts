import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_ELO,
  MIN_ELO,
  calculateEloChange,
  calculateMatchEloUpdate,
  classifyTimeCategory,
  formatClockMs,
  getKFactor,
} from '../core/eloRating';
import {
  ELO_RESET_400_MIGRATION_KEY,
  ensureInitialEloResetMigration,
  getCurrentUser,
  getLeaderboard,
  loginUser,
  logoutUser,
  recordGameForUser,
  recordPuzzleResultForUser,
  registerUser,
  updateUserProfile,
} from '../services/userStore';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('ELO Matematiği & Süre Kontrolü', () => {
  it('varsayılan başlangıç ELO değeri 400 olur', () => {
    expect(DEFAULT_ELO).toBe(400);
  });

  it('eşit ELO oyuncular arasında galibiyet/mağlubiyet simetrik değişim üretir ve K-faktörü kurallarına uyar', () => {
    expect(getKFactor(400, 3)).toBe(40);
    expect(getKFactor(1500, 15)).toBe(32);
    expect(getKFactor(2100, 20)).toBe(24);
    expect(getKFactor(2500, 50)).toBe(16);

    const match = calculateMatchEloUpdate({
      whiteElo: 400,
      blackElo: 400,
      winner: 'w',
      whiteGames: 12,
      blackGames: 12,
    });
    expect(match.white.delta).toBe(16);
    expect(match.black.delta).toBe(-16);
    expect(match.white.newElo).toBe(416);
    expect(match.black.newElo).toBe(384);

    // Sürpriz galibiyet (zayıf oyuncu güçlü oyuncuyu yener) daha büyük puan getirir
    const upset = calculateEloChange(400, 900, 1, 15);
    const favorite = calculateEloChange(900, 400, 1, 15);
    expect(upset.delta).toBeGreaterThan(favorite.delta);

    // Minimum ELO tabanı (100) altına düşmez
    const floored = calculateEloChange(MIN_ELO, 1800, 0, 15);
    expect(floored.newElo).toBe(MIN_ELO);
  });

  it('süre kategorilerini ve saat biçimlendirmesini doğru hesaplar', () => {
    expect(classifyTimeCategory(60, 0)).toBe('bullet');
    expect(classifyTimeCategory(180, 2)).toBe('blitz');
    expect(classifyTimeCategory(600, 0)).toBe('rapid');
    expect(classifyTimeCategory(0, 0)).toBe('classical');

    expect(formatClockMs(185_000)).toBe('3:05');
    expect(formatClockMs(12_400)).toBe('0:12.4');
    expect(formatClockMs(0)).toBe('0:00.0');
  });
});

describe('Kullanıcı Hesapları, 400 ELO Migration, Multiplayer ELO Kaydı & Liderlik Tablosu', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
    });
  });

  it('yeni profiller tüm kategorilerde 400 ELO ile başlar ve puanlı maç/bulmaca/sıralama doğru çalışır', async () => {
    const reg1 = await registerUser({
      username: 'kerem',
      email: 'kerem@example.com',
      password: 'password123',
      chessComUsername: 'hikaru',
    });
    expect(reg1.ok).toBe(true);
    if (!reg1.ok) return;
    expect(reg1.user.ratings).toEqual({
      bullet: 400,
      blitz: 400,
      rapid: 400,
      classical: 400,
      puzzle: 400,
    });
    expect(getCurrentUser()?.username).toBe('kerem');

    // Aynı kullanıcı adıyla tekrar kayıt reddedilmeli
    const dup = await registerUser({
      username: 'kerem',
      email: 'other@example.com',
      password: 'password123',
    });
    expect(dup.ok).toBe(false);

    // Çıkış + hatalı parola + doğru parola ile giriş
    logoutUser();
    expect(getCurrentUser()).toBeNull();

    const badLogin = await loginUser({
      identifier: 'kerem',
      password: 'wrong',
    });
    expect(badLogin.ok).toBe(false);

    const goodLogin = await loginUser({
      identifier: 'kerem@example.com',
      password: 'password123',
    });
    expect(goodLogin.ok).toBe(true);

    // Profil güncelleme
    const updated = updateUserProfile(reg1.user.id, {
      displayName: 'Kerem GM',
    });
    expect(updated?.displayName).toBe('Kerem GM');

    // Puanlı online Rapid galibiyeti -> ELO 400'den yukarı artar ve maç arşive eklenir
    const matchRes = recordGameForUser({
      userId: reg1.user.id,
      mode: 'online',
      rated: true,
      category: 'rapid',
      timeControlLabel: '10+0',
      playerColor: 'w',
      opponentName: 'rakip1',
      opponentElo: 500,
      outcome: 'win',
      reason: 'checkmate',
      opening: 'İtalyan Açılışı',
      movesCount: 24,
      pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4',
    });
    expect(matchRes).not.toBeNull();
    expect(matchRes!.eloDelta).toBeGreaterThan(0);
    expect(matchRes!.user.ratings.rapid).toBeGreaterThan(400);
    expect(matchRes!.user.games).toHaveLength(1);
    expect(matchRes!.user.stats.wins).toBe(1);

    // Bulmaca çözümü -> Bulmaca ELO & seri güncellenir
    const pzRes = recordPuzzleResultForUser(reg1.user.id, 600, true);
    expect(pzRes).not.toBeNull();
    expect(pzRes!.delta).toBeGreaterThan(0);
    expect(pzRes!.user.stats.puzzlesSolved).toBe(1);
    expect(pzRes!.user.stats.puzzleStreak).toBe(1);

    // İkinci kullanıcı ekle ve liderlik tablosu sıralamasını doğrula
    const reg2 = await registerUser({
      username: 'ayse',
      email: 'ayse@example.com',
      password: 'password123',
    });
    expect(reg2.ok).toBe(true);

    const lb = getLeaderboard('rapid');
    expect(lb).toHaveLength(2);
    expect(lb[0].username).toBe('kerem');
    expect(lb[1].username).toBe('ayse');
    expect(lb[0].rating).toBeGreaterThan(lb[1].rating);
  });

  it('tek seferlik ELO sıfırlama migrationı mevcut kullanıcıları bir kez 400 yapar, sonraki yenilemelerde sıfırlamaz', () => {
    const legacyUsers = [
      {
        id: 'usr_old_1',
        username: 'eski1',
        displayName: 'Eski Oyuncu 1',
        email: 'eski1@example.com',
        avatarColor: '#5c9ce6',
        createdAt: 1700000000000,
        passwordSalt: 'salt1',
        passwordHash: 'hash1',
        ratings: {
          bullet: 1340,
          blitz: 1280,
          rapid: 1450,
          classical: 1200,
          puzzle: 1620,
        },
        gamesByCategory: { bullet: 5, blitz: 8, rapid: 12, classical: 2 },
        ratingHistory: [
          { timestamp: 1700000000000, category: 'rapid', rating: 1450, delta: 20 },
        ],
        stats: {
          wins: 10,
          losses: 5,
          draws: 2,
          puzzlesSolved: 15,
          puzzlesAttempted: 20,
          puzzleStreak: 3,
          bestPuzzleStreak: 5,
        },
        games: [],
      },
      {
        id: 'usr_old_2',
        username: 'eski2',
        displayName: 'Eski Oyuncu 2',
        email: 'eski2@example.com',
        avatarColor: '#22bfa0',
        createdAt: 1700000001000,
        passwordSalt: 'salt2',
        passwordHash: 'hash2',
        ratings: {
          bullet: 1200,
          blitz: 1150,
          rapid: 980,
          classical: 1210,
          puzzle: 1200,
        },
        gamesByCategory: { bullet: 0, blitz: 1, rapid: 3, classical: 0 },
        ratingHistory: [],
        stats: {
          wins: 2,
          losses: 2,
          draws: 0,
          puzzlesSolved: 0,
          puzzlesAttempted: 0,
          puzzleStreak: 0,
          bestPuzzleStreak: 0,
        },
        games: [],
      },
    ];

    window.localStorage.setItem('chess_review_users_v1', JSON.stringify(legacyUsers));
    window.localStorage.setItem('chess_review_active_user_v1', 'usr_old_1');
    expect(window.localStorage.getItem(ELO_RESET_400_MIGRATION_KEY)).toBeNull();

    // İlk okuma / migration çalışır ve tüm kullanıcıları 400 ELO'ya düşürür
    const migratedUser = getCurrentUser();
    expect(migratedUser).not.toBeNull();
    expect(migratedUser!.ratings).toEqual({
      bullet: 400,
      blitz: 400,
      rapid: 400,
      classical: 400,
      puzzle: 400,
    });
    expect(window.localStorage.getItem(ELO_RESET_400_MIGRATION_KEY)).toBe('1');

    // İkinci kullanıcı da tüm kategorilerde 400'e inmiş olmalı
    const lbAfterMigration = getLeaderboard('blitz');
    expect(lbAfterMigration).toHaveLength(2);
    expect(lbAfterMigration.every((e) => e.rating === 400)).toBe(true);

    // Güncellemeden sonra oynanan maçta ELO normal şekilde artar
    const afterWin = recordGameForUser({
      userId: 'usr_old_1',
      mode: 'online',
      rated: true,
      category: 'rapid',
      timeControlLabel: '10+0',
      playerColor: 'w',
      opponentName: 'rakip',
      opponentElo: 450,
      outcome: 'win',
      reason: 'checkmate',
      movesCount: 20,
      pgn: '1. e4 e5 2. Nf3 Nc6',
    });
    expect(afterWin!.user.ratings.rapid).toBeGreaterThan(400);
    const earnedElo = afterWin!.user.ratings.rapid;

    // Yenileme simülasyonu: ensureInitialEloResetMigration() tekrar çağrılsa bile sıfırlamaz!
    expect(ensureInitialEloResetMigration()).toBe(false);
    expect(getCurrentUser()?.ratings.rapid).toBe(earnedElo);

    // Mağlubiyette ELO normal şekilde azalır
    const afterLoss = recordGameForUser({
      userId: 'usr_old_1',
      mode: 'online',
      rated: true,
      category: 'rapid',
      timeControlLabel: '10+0',
      playerColor: 'b',
      opponentName: 'rakip2',
      opponentElo: 400,
      outcome: 'loss',
      reason: 'resignation',
      movesCount: 15,
      pgn: '1. d4 d5 2. c4',
    });
    expect(afterLoss!.user.ratings.rapid).toBeLessThan(earnedElo);
    expect(getCurrentUser()?.ratings.rapid).toBe(afterLoss!.user.ratings.rapid);
  });
});
