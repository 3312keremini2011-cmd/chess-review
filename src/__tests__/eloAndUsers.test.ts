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
  it('eşit ELO oyuncular arasında galibiyet/mağlubiyet simetrik değişim üretir ve K-faktörü kurallarına uyar', () => {
    expect(getKFactor(1200, 3)).toBe(40);
    expect(getKFactor(1500, 15)).toBe(32);
    expect(getKFactor(2100, 20)).toBe(24);
    expect(getKFactor(2500, 50)).toBe(16);

    const match = calculateMatchEloUpdate({
      whiteElo: 1200,
      blackElo: 1200,
      winner: 'w',
      whiteGames: 12,
      blackGames: 12,
    });
    expect(match.white.delta).toBe(16);
    expect(match.black.delta).toBe(-16);
    expect(match.white.newElo).toBe(1216);
    expect(match.black.newElo).toBe(1184);

    // Sürpriz galibiyet (zayıf oyuncu güçlü oyuncuyu yener) daha büyük puan getirir
    const upset = calculateEloChange(1000, 1500, 1, 15);
    const favorite = calculateEloChange(1500, 1000, 1, 15);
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

describe('Kullanıcı Hesapları, Multiplayer ELO Kaydı & Liderlik Tablosu', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
    });
  });

  it('kayıt, giriş, profil güncelleme, puanlı maç ELO artışı, bulmaca ELO ve sıralamayı doğru yönetir', async () => {
    const reg1 = await registerUser({
      username: 'kerem',
      email: 'kerem@example.com',
      password: 'password123',
      chessComUsername: 'hikaru',
    });
    expect(reg1.ok).toBe(true);
    if (!reg1.ok) return;
    expect(reg1.user.ratings.rapid).toBe(DEFAULT_ELO);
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

    // Puanlı online Rapid galibiyeti -> ELO artar ve maç arşive eklenir
    const matchRes = recordGameForUser({
      userId: reg1.user.id,
      mode: 'online',
      rated: true,
      category: 'rapid',
      timeControlLabel: '10+0',
      playerColor: 'w',
      opponentName: 'rakip1',
      opponentElo: 1300,
      outcome: 'win',
      reason: 'checkmate',
      opening: 'İtalyan Açılışı',
      movesCount: 24,
      pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4',
    });
    expect(matchRes).not.toBeNull();
    expect(matchRes!.eloDelta).toBeGreaterThan(0);
    expect(matchRes!.user.ratings.rapid).toBeGreaterThan(DEFAULT_ELO);
    expect(matchRes!.user.games).toHaveLength(1);
    expect(matchRes!.user.stats.wins).toBe(1);

    // Bulmaca çözümü -> Bulmaca ELO & seri güncellenir
    const pzRes = recordPuzzleResultForUser(reg1.user.id, 1300, true);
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
});
