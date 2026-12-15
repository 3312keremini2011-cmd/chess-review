/**
 * Evil Mittens kişilik, ruh hali ve yer tutucu (placeholder) replik sözlüğü.
 *
 * NOT: İleride replikleri özelleştirmek için yalnızca aşağıdaki
 * `EVIL_MITTENS_TAUNT_POOL` nesnesindeki metinleri düzenlemeniz yeterlidir.
 */

export type EvilMittensMood =
  | 'innocent'
  | 'smug'
  | 'predator'
  | 'troll'
  | 'annoyed'
  | 'checkmate'
  | 'shocked';

export type EvilMittensEvent =
  | 'game_start'
  | 'troll_opening'
  | 'player_cheap_trick'
  | 'player_blunder'
  | 'player_good_streak'
  | 'cat_and_mouse'
  | 'extra_queen'
  | 'underpromotion_mate'
  | 'player_takeback'
  | 'player_hint_used'
  | 'player_low_time'
  | 'bot_win'
  | 'player_resign'
  | 'player_draw'
  | 'player_win';

export interface EvilMittensTauntPick {
  id: string;
  event: EvilMittensEvent;
  text: string;
  mood: EvilMittensMood;
}

export const EVIL_MITTENS_EVENT_MOOD: Record<EvilMittensEvent, EvilMittensMood> = {
  game_start: 'innocent',
  troll_opening: 'troll',
  player_cheap_trick: 'smug',
  player_blunder: 'predator',
  player_good_streak: 'annoyed',
  cat_and_mouse: 'troll',
  extra_queen: 'predator',
  underpromotion_mate: 'checkmate',
  player_takeback: 'smug',
  player_hint_used: 'smug',
  player_low_time: 'predator',
  bot_win: 'checkmate',
  player_resign: 'smug',
  player_draw: 'annoyed',
  player_win: 'shocked',
};

/**
 * Yer tutucu Türkçe replik havuzu (sonradan kolayca düzenlenebilir).
 * Her olay için anti-repeat (son 8 replik) sistemini besleyecek birden fazla varyant içerir.
 */
export const EVIL_MITTENS_TAUNT_POOL: Record<EvilMittensEvent, readonly string[]> = {
  game_start: [
    'Miyav... Ben sadece 1 ELO masum bir kediciğim. Başlayalım mı?',
    'Merhaba insan! Sadece 1 puanım var, bana nazik davran olur mu?',
    'Patilerim henüz küçük ama taşları itmeyi severim. İyi şanslar, ihtiyacın olacak.',
    '1 ELO bir kediye yenilmek istemezsin herhalde... Miyav!',
  ],
  troll_opening: [
    'Kenar piyonları çok şirin duruyor, şunu biraz iteyim. Miyav.',
    'Açılış teorisi mi? Kediler kitap okumaz, sadece tırmalar.',
    'Sana biraz avans veriyorum, yoksa maç çok çabuk biter.',
    'Bu hamle 1 ELO enerjisi taşıyor, değil mi? Devam et bakalım.',
  ],
  player_cheap_trick: [
    'Çoban matı mı deniyorsun? Bir kediye ucuz tuzak kurulmaz.',
    'Erken vezir çıkışı ha? Şimdi o veziri tahta boyunca kovalayacağım.',
    'Bu numarayı tırmalama tahtamda bile yutmam. Cezalandırma zamanı.',
    'Hızlı mat hayali bitti. Şimdi gerçek satranç başlıyor, miyav.',
  ],
  player_blunder: [
    'Ops... O taşı bana mı hediye ettin? Teşekkürler, mır mır.',
    'Bunu gerçekten bilerek mi oynadın? Pençelerim bayram ediyor.',
    'Tatlı bir hata! Bunu değerlendirmek için 0.1 saniye yetti.',
    'Tahtaya bakıyor musun insan? Şahın birazdan çok yalnız kalacak.',
    'İşte aradığım an. Bu hatanın geri dönüşü yok.',
  ],
  player_good_streak: [
    'Hımm... Beklediğimden biraz daha dirençlisin. İlginç.',
    'Fena hamleler değil, ama sonunda herkes yorulur.',
    'Şimdilik ayaktasın. Bakalım 10 hamle sonra da böyle olacak mı?',
    'Miyav... Sinirlenmeye başlıyorum, biraz daha ciddileşelim.',
  ],
  cat_and_mouse: [
    'Hemen mat etsem hiç eğlencesi kalmaz. Önce biraz oynayalım.',
    'Şahın kaçacak yer arıyor ama pençemin altından çıkamazsın.',
    'Önce bütün taşlarını toplayacağım, sonra bakarız. Mır mır.',
    'Kedi fareyi hemen yemez insan. Biraz daha koş bakalım.',
    'Tahtada nefes alacak kare bırakmıyorum. Hoşuna gitti mi?',
  ],
  extra_queen: [
    'Bir vezir yetmez, ikincisi de gelsin. Miyav!',
    'Yeni bir vezir daha! Tahtada yer kalmayınca haber ver.',
    'Vezir koleksiyonuma bir parça daha eklendi.',
    'Sence kaç vezir fazla sayılır? Bence hâlâ az.',
  ],
  underpromotion_mate: [
    'Vezire bile gerek yoktu. Küçük bir taşla mat! Miyav.',
    'Sana saygı göstergesi olarak vezir bile çıkmadım. Şah mat.',
    'At veya fille mat etmek çok daha şık duruyor, değil mi?',
  ],
  player_takeback: [
    'Geri mi alıyorsun? Zamanı geri sarsan da kaderin değişmez.',
    'Hamle geri alma ha... 1 ELO kediye karşı mı? Miyav.',
    'Tamam, bir şans daha. Yine aynı tuzağa düşeceksin.',
    'Geri al bakalım, ben beklerim. Pençelerim sabırlıdır.',
  ],
  player_hint_used: [
    'İpucu mu istedin? Motor desteği alsan bile buradan çıkış zor.',
    'Kopya çekmek serbest, yine de benden kurtulamazsın. Mır mır.',
    'İpucu okuna bakıyorsun ama ben 20 hamle ilerisini görüyorum.',
    'İstersen bir ipucu da ben vereyim: Pes et düğmesi aşağıda.',
  ],
  player_low_time: [
    'Tik tak, tik tak... Saatin eriyor insan!',
    'Süren bitiyor, ellerin titremeye başladı mı? Miyav.',
    'Hızlı oyna! Gerçi hızlı oynasan da yavaş oynasan da sonuç aynı.',
    'Bayrağın düşmek üzere. Benim sürem ise bol.',
  ],
  bot_win: [
    'Şah mat! 1 ELO bir kediye yenilmek nasıl bir duygu? Miyav.',
    'Oyun bitti. Şimdi sütümü içmeye gidebilirim.',
    'Başından beri tek bir şansın bile yoktu. Rövanş ister misin?',
    'Temiz bir av oldu. Bir dahaki sefere daha iyi hazırlan.',
  ],
  player_resign: [
    'Pes mi ettin? En akıllıca hamlen buydu. Miyav.',
    'Kaçmak da bir stratejidir... ama pek gururlu değil.',
    'Daha yeni ısınıyordum! Hemen bıraktın.',
    'Güzel karardı, acıyı uzatmaya gerek yoktu.',
  ],
  player_draw: [
    'Beraberlik mi?! Tısss... Bunu saymıyorum, hemen tekrar oyna!',
    'Şanslıydın insan. Bir dahaki maçta yarım puan bile yok.',
    'Bu sonuç beni hiç memnun etmedi. Pençelerim kaşınıyor.',
  ],
  player_win: [
    'N-NE?! İmkânsız! Bir hata olmalı... Miyav?!',
    'Beni nasıl yendin?! Sistemde bir açık bulmuş olmalısın!',
    'Tüylerim diken diken oldu... Hemen rövanş istiyorum!',
  ],
};

export const TAUNT_ANTI_REPEAT_WINDOW = 8;

/**
 * Verilen olay için son 8 repliği tekrarlamayan (anti-repeat) bir replik seçer.
 */
export function pickEvilMittensTaunt(
  event: EvilMittensEvent,
  recentIds: readonly string[] = [],
  rng: () => number = Math.random
): { pick: EvilMittensTauntPick; nextRecentIds: string[] } {
  const pool = EVIL_MITTENS_TAUNT_POOL[event];
  const mood = EVIL_MITTENS_EVENT_MOOD[event];
  const recentWindow = recentIds.slice(-TAUNT_ANTI_REPEAT_WINDOW);
  const recentSet = new Set(recentWindow);

  const candidates = pool.map((text, idx) => ({
    id: `${event}:${idx}`,
    text,
  }));

  let available = candidates.filter((item) => !recentSet.has(item.id));
  if (available.length === 0) {
    const lastId = recentWindow[recentWindow.length - 1];
    available = candidates.filter((item) => item.id !== lastId);
  }
  if (available.length === 0) {
    available = candidates;
  }

  const rawIndex = Math.floor(rng() * available.length);
  const safeIndex = Math.max(0, Math.min(available.length - 1, rawIndex));
  const chosen = available[safeIndex] ?? candidates[0];

  const pick: EvilMittensTauntPick = {
    id: chosen.id,
    event,
    text: chosen.text,
    mood,
  };

  const nextRecentIds = [...recentWindow, chosen.id].slice(
    -TAUNT_ANTI_REPEAT_WINDOW
  );

  return { pick, nextRecentIds };
}

export interface PlayerEvalReactionResult {
  blundered: boolean;
  goodStreakTriggered: boolean;
  nextGoodStreak: number;
  evalDeltaForBotCp: number;
}

/**
 * Ekstra Stockfish worker açmadan Evil Mittens'ın önceki ve güncel eval'ini kıyaslayarak
 * oyuncunun blunder yapıp yapmadığını veya iyi hamle serisini tespit eder.
 */
export function evaluatePlayerMoveDelta(params: {
  prevBotEvalCp: number | null;
  currBotEvalCp: number;
  currentGoodStreak: number;
  blunderThresholdCp?: number;
  goodStreakTarget?: number;
}): PlayerEvalReactionResult {
  const {
    prevBotEvalCp,
    currBotEvalCp,
    currentGoodStreak,
    blunderThresholdCp = 220,
    goodStreakTarget = 4,
  } = params;

  if (prevBotEvalCp === null) {
    return {
      blundered: false,
      goodStreakTriggered: false,
      nextGoodStreak: currentGoodStreak,
      evalDeltaForBotCp: 0,
    };
  }

  const delta = currBotEvalCp - prevBotEvalCp;

  // Bot zaten ezici kazançta değilken (veya yeni zorunlu mat yakaladığında) >= 220cp sıçrama = blunder
  const gainedForcedMate = currBotEvalCp >= 50_000 && prevBotEvalCp < 50_000;
  const blundered =
    gainedForcedMate || (prevBotEvalCp < 1200 && delta >= blunderThresholdCp);

  if (blundered) {
    return {
      blundered: true,
      goodStreakTriggered: false,
      nextGoodStreak: 0,
      evalDeltaForBotCp: delta,
    };
  }

  // Oyuncu eşit/rekabetçi konumda büyük hata yapmadan tutunuyorsa seri artır
  if (delta <= 35 && currBotEvalCp < 250) {
    const nextStreak = currentGoodStreak + 1;
    const triggered = nextStreak >= goodStreakTarget && nextStreak % goodStreakTarget === 0;
    return {
      blundered: false,
      goodStreakTriggered: triggered,
      nextGoodStreak: nextStreak,
      evalDeltaForBotCp: delta,
    };
  }

  return {
    blundered: false,
    goodStreakTriggered: false,
    nextGoodStreak: delta > 90 ? 0 : currentGoodStreak,
    evalDeltaForBotCp: delta,
  };
}
