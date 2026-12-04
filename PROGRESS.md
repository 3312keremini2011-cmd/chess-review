# Chess & Game Review — Proje İlerleme Takibi

## Proje Özeti & Teknoloji Yığını
- **Amaç:** Sade, koyu temalı yerel (pass-and-play) + 6 seviyeli bot + Supabase Realtime ELO puanlı online multiplayer satranç uygulaması; PGN/FEN içe-dışa aktarma, Chess.com profil/maç gezgini ve analizi, kullanıcı hesapları ve kategori bazlı ELO derecelendirmesi, canlı satranç saati, taktik bulmacalar, Türkçe koç yorum motoru, Web Audio API mermer taş ses efektleri ve tarayıcı içi Stockfish WASM tabanlı oyun sonu analiz (Game Review) aracı.
- **Teknoloji Yığını:** Vite 6, React 19, TypeScript, Modern CSS (Design Tokens & Tahta Temaları), `chess.js`, `@supabase/supabase-js` (Realtime Broadcast & Presence), Chess.com Public REST API (`api.chess.com/pub`), Web Crypto API, Web Audio API, Stockfish 19 Lite Single-Threaded WASM (Web Worker), Vitest.
- **Tasarım İlkesi:** Koyu minimalist arayüz; gereksiz gölge, parlama ve ağır animasyon yok; odak tahta, saatler, hamle listesi, oda/ses kontrolleri ve analiz göstergelerinde.

## Klasör ve Dosya Ağacı
- `PROGRESS.md` — Bağlam ve ilerleme takip dosyası.
- `.env.example` — Supabase Realtime için `VITE_SUPABASE_URL` ve `VITE_SUPABASE_PUBLISHABLE_KEY` / `VITE_SUPABASE_ANON_KEY` şablonu.
- `scripts/fetch-stockfish.mjs` — Stockfish 19 Lite Single WASM dosyalarını `public/engine/` dizinine indirir ve boyutunu doğrular.
- `public/engine/stockfish-19-lite-single.{js,wasm}` — COOP/COEP gerektirmeyen tek iş parçacıklı WASM satranç motoru (~1.7 MB).
- `src/vite-env.d.ts` — Vite ortam değişkeni (`VITE_SUPABASE_*`) tip tanımları.
- `src/styles/tokens.css` — Koyu tema renk, boyut, rozet ve 4 tahta teması (`classic`, `wood`, `ocean`, `tournament`) değişkenleri.
- `src/styles/global.css` — Temel düzen, üst gezinme çubuğu, saatler, scrollbar, yerel `<dialog>` modalları, Chess.com/Hesap/Bulmaca arayüzleri ve `:user-invalid` doğrulama stilleri.
- `src/types/chess.ts` — Oyun, hamle, materyal, süre kontrolü, tahta teması, üst veri (`GameMetadata`) ve sonuç (`timeout`, `draw_agreement` dahil) tip tanımları.
- `src/types/review.ts` — Değerlendirme, rozet sınıflandırması ve analiz özeti tipleri.
- `src/audio/chessSounds.ts` — Harici dosya gerektirmeyen Web Audio API mermer/taş vuruş ses sentezleyici (`move`, `capture`, `castle`, `check`, `gameEnd`) ve sessize alma yönetimi.
- `src/core/chessRules.ts` — `chess.js` tabanlı kural, materyal, yasal hamle, FEN doğrulama (`isValidFen`), Chess.com saat yorumlu / özel FEN destekli PGN ayrıştırıcı (`parsePgnGame`) ve PGN dışa aktarıcı (`exportGameToPgn`).
- `src/core/eloRating.ts` — FIDE/Chess.com standardı ELO değişim hesaplayıcı (`calculateEloChange`, `calculateMatchEloUpdate`, dinamik K-faktörü), süre kontrolü ön ayarları (`1+0`, `2+1`, `3+0`, `3+2`, `5+0`, `10+0`, `15+10`, `Süresiz`) ve saat biçimlendirici (`formatClockMs`).
- `src/core/sessionPersistence.ts` — Online oda kodu, oyuncu rengi ve PGN geçmişinin `sessionStorage` kalıcılık katmanı.
- `src/core/useChessGame.ts` — Oyun/Review/online senkronizasyon durum yönetimi, özel başlangıç FEN desteği, canlı ECO açılış tespiti, geri alma (`handleTakeback`), Stockfish ipucu (`requestHint`), beraberlik/süre aşımı ve klavye gezinme kancası.
- `src/data/puzzles.ts` — 16 adet `chess.js` ile doğrulanmış klasik taktik bulmaca (Arka Sıra Matı, Çoban Matı, Arap Matı, Boğmaca Matı, At Çatalı, Şiş, Philidor/Morphy/Anastasia vezir fedaları).
- `src/services/chessComApi.ts` — Chess.com Public API istemcisi (`fetchChessComProfile`, `fetchChessComStats`, `fetchChessComArchives`, `fetchChessComMonthGames`), oturum önbelleği, son aramalar ve Türkçe hata yönetimi.
- `src/services/userStore.ts` — Yerel kullanıcı hesap yönetimi (SHA-256 tuzlu parola özeti, kayıt/giriş/profil düzenleme), kategori bazlı ELO (`bullet`, `blitz`, `rapid`, `classical`, `puzzle`), derecelendirme geçmişi, maç arşivi, liderlik tablosu ve tahta tercihleri kalıcılığı.
- `src/engine/stockfishClient.ts` — Web Worker içi UCI iletişim ve `MultiPV` ayrıştırıcı.
- `src/engine/openingBook.ts` — 50+ isimli ECO açılış varyantı (`📖 Book`) ve canlı açılış adı tespiti (`detectOpening`).
- `src/engine/badges.ts` — 8 analiz rozeti için sembol, renk ve Türkçe etiket tanımları.
- `src/engine/classification.ts` — `Win%`, 8 rozet sınıflandırması (sıkı taş fedası tabanlı `!!` dahil) ve `Accuracy%` hesaplayıcı.
- `src/engine/gameReview.ts` — Oyun sonu pozisyon tarama ve analiz orkestratörü.
- `src/engine/botPlayer.ts` — 6 seviyeli (`100 / 400 / 800 / 1200 / 1600 / 2200 ELO`) bot hamle seçici, açılış kitabı entegrasyonu, `350–750ms` doğal düşünme gecikmesi ve `BotEngineController`.
- `src/extensions/transport.ts` — `GameTransport` arayüzü, `LocalPassAndPlayTransport`, `SupabaseGameTransport` (Realtime Broadcast + Presence, oyuncu adı/ELO/süre/puanlı eşitleme, beraberlik teklifi, rövanş, süre aşımı ve oda sohbeti), oda kodu üretici ve güvenli `.env` kontrolü.
- `src/extensions/coach.ts` — Kural tabanlı Türkçe Satranç Koçu yorum motoru (`turkishCoachProvider`).
- `src/components/TopNav.tsx` — Üst gezinme çubuğu (Oyna / Bulmacalar, PGN Yükle, Chess.com, tahta teması, koordinatlar, tahtayı çevir, ses ve kullanıcı/ELO menüsü).
- `src/components/ModalDialog.tsx` — Modern Web Guidance uyumlu yerel `<dialog>` sarmalayıcı (`showModal()`, `closedby="any"` + Safari yedeği).
- `src/components/PgnModal.tsx` — `.pgn` dosya yükleme, PGN/FEN yapıştırma, tek tıkla "Yükle ve Game Review Başlat" ve PGN/FEN dışa aktarma penceresi.
- `src/components/ChessComModal.tsx` — Chess.com kullanıcı adı arama, profil/ünvan/istatistik kartları, aylık arşiv/süre filtresi ve maçları tek tıkla tahtaya açıp Stockfish ile analiz etme penceresi.
- `src/components/AccountModal.tsx` — Giriş/Kayıt formları, kategori ELO panosu, SVG ELO gelişim grafiği, kaydedilmiş maç geçmişi ve liderlik tablosu penceresi.
- `src/components/PuzzlePanel.tsx` — Taktik bulmacalar modu sağ paneli (Bulmaca ELO, seri, tema, ipucu, çözüm göster ve bulmaca gezinme).
- `src/components/PieceIcon.tsx` — Chess.com Neo / Classic tarzında sade, göz yormayan yerel vektör satranç taşı bileşeni.
- `src/components/ChessBoard.tsx` — Etkileşimli 8x8 tahta, Beyaz/Siyah perspektif desteği, koordinat aç/kapa, GPU hızlandırmalı taş kayma animasyonu (`computePieceTransitions`), sağ tıkla kare işaretleme ve ok çizme, rozet, ipucu ve en iyi hamle SVG ok katmanı.
- `src/components/PromotionDialog.tsx` — Yerel `<dialog>` tabanlı piyon terfisi penceresi.
- `src/components/EvalBar.tsx` — Tahta solundaki canlı değerlendirme çubuğu (perspektif uyumlu).
- `src/components/CapturedBar.tsx` — Oyuncu adı, ünvan, ELO, ELO değişim rozeti, canlı satranç saati, alınan taşlar ve materyal farkı bileşeni.
- `src/components/MoveList.tsx` — Rozetli iki sütunlu hamle listesi.
- `src/components/ReviewSummary.tsx` — Beyaz/Siyah doğruluk yüzdesi, tıklanabilir SVG avantaj grafiği (`EvalAdvantageGraph`), rozet dağılımı ve Türkçe Koç yorumları.
- `src/components/SidePanel.tsx` — Sağ panel (Yerel / Bot / Oda Kur / Katıl kontrolleri, süre kontrolü ve Puanlı ELO ayarı, canlı açılış şeridi, beraberlik/rövanş teklifleri, oda sohbeti, geri al/ipucu/PGN, hamle listesi ve analiz özeti).
- `src/__tests__/` — Kural, PGN/FEN, ECO açılış, Türkçe koç, ELO/kullanıcı/sıralama, Chess.com API, 16 bulmaca kural doğrulaması, analiz matematiği, bot motoru, ses ve `SupabaseGameTransport` Vitest birim/özellik testleri.

## İlerleme Durumu
- [x] Adım 1: Proje iskeleti, bağımlılıklar ve Stockfish WASM dosyalarının kurulumu (`stockfish-19-lite-single.js` 27.6 KB + `.wasm` 1.8 MB doğrulandı)
- [x] Adım 2: Çekirdek satranç kural katmanı (`chessRules.ts`), eklenti arayüzleri (`transport.ts`, `coach.ts`) ve `chessRules.test.ts` (3/3 geçti)
- [x] Adım 3: Koyu minimalist tema ve yerel pass-and-play tahta arayüzü (`ChessBoard`, `PieceIcon`, `PromotionDialog`, `CapturedBar`, `MoveList`, `SidePanel`)
- [x] Adım 4: Stockfish Web Worker istemcisi (`stockfishClient.ts`), açılış kitabı, sınıflandırma motoru ve `classification.test.ts` (7/7 geçti)
- [x] Adım 5: Review arayüzü (`EvalBar`, kare üstü rozet, en iyi hamle SVG oku, `ReviewSummary`, klavye ok tuşu navigasyonu)
- [x] Adım 6: Birim testleri (`10/10`), üretim derlemesi (`tsc -b && vite build`) ve headless Chromium E2E doğrulaması (`crossOriginIsolated: false` ile gerçek Stockfish 19 WASM Game Review)
- [x] Adım 7: Web Audio API mermer taş ses efektleri (`chessSounds.ts`) ve sağ panelde ses açma/kapama butonu (`aria-pressed` + `localStorage` kalıcılığı)
- [x] Adım 8: Supabase Realtime tabanlı online multiplayer (`SupabaseGameTransport`, `Yerel Oyun` / `Oda Kur` / `Odaya Katıl`, 5 haneli oda kodu, renk kısıtlaması ve Siyah perspektifi, yerel `chess.js` doğrulaması, eksik `.env` uyarısı ile yerel mod sürekliliği, `sessionStorage` sayfa yenileme kurtarması)
- [x] Adım 9: Genişletilmiş birim testleri (`15/15`), üretim derlemesi (`tsc -b && vite build`) ve headless Chromium E2E doğrulaması (yerel mod + `.env` uyarısı + ses butonu + Stockfish Game Review + oda kurma/katılma + renk kilidi + `sessionStorage` yenileme kurtarması)
- [x] Adım 10: Oyun sonu analiz sistemi denetimi & Chess.com CAPS kalibrasyonu (`moveAccuracyFromWinLoss` + ağırlıklı/harmonik ortalama + kayıp/mat pozisyon doğruluk tavanı + zorunlu mat geçiş cezaları + `5... Nxg3` gibi taş alarak yapılan `Brilliant (!!)` fedalarının tespiti + UCI `-0`/`mate 0`/MultiPV derinlik tutarlılığı/FEN önbelleği) ve Supabase Realtime lobi `Network error` düzeltmesi — `21/21` birim testi ve `npm run build` doğrulandı.
- [x] Adım 11: Canlı Netlify dağıtımında (`https://bri-chess.netlify.app/`) görülen `Realtime oda kanalına bağlanılamadı` hatasının kök neden tespiti ve düzeltilmesi (`VITE_SUPABASE_PUBLISHABLE_KEY` önceliği, `sb_secret_` tarayıcı koruması, Phoenix `rejoinTimer` yarış düzeltmesi, `/auth/v1/settings` HTTP teşhis probu, "Tekrar Dene" butonu) — `24/24` birim testi, `npm run build` ve 2 sekmeli canlı E2E doğrulandı.
- [x] Adım 12: Oyun sonu analiz hattı derin denetimi, canlı Stockfish 19 WASM stres testi ve genellenebilir mimari sertleştirme (`selectConsistentPvLines`, terminal pat/3-tekrar/50-hamle skorlaması, `normalizeFenCacheKey`, tek monoton `effectiveWinLoss` hattı, renk simetrisi ve sıralama monotonluğu) — `44/44` birim/özellik testi ve `npm run build` doğrulandı.
- [x] Adım 13: Kaybeden taraf doğruluk yumuşatması, 6 seviyeli Bot modu (`100–2200 ELO`, açılış kitabı, tam güç sıfırlama garantisi), Neo/Classic taş yenilemesi ve akıcı GPU FLIP taş kayma animasyonu — `53/53` birim/özellik testi ve `npm run build` doğrulandı.
- [x] Adım 14: PGN yükleme/dışa aktarma, Chess.com profil & maç analizi, kullanıcı hesapları, multiplayer ELO ve kapsamlı Chess.com özellikleri:
  - **PGN / FEN İçe & Dışa Aktarma (`chessRules.ts`, `PgnModal.tsx`):** `.pgn` dosya yükleme, PGN metni yapıştırma (Chess.com `{[%clk ...]}` saat yorumları, oyuncu/ELO/ECO başlıkları ve özel `[FEN]` başlangıcı dahil), tek tıkla "Yükle ve Game Review Başlat", özel FEN yükleme ve PGN/FEN kopyalama + `.pgn` indirme eklendi.
  - **Chess.com Profil & Maç Analizi (`chessComApi.ts`, `ChessComModal.tsx`):** Chess.com Public API üzerinden kullanıcı adı ile profil (avatar, ünvan, ülke, lig, takipçi), Rapid/Blitz/Bullet/Günlük/Bulmaca istatistikleri, aylık maç arşivi ve süre filtresi ile tüm standart maçları tek tıkla tahtaya açma veya doğrudan Stockfish Game Review başlatma eklendi.
  - **Kullanıcı Hesapları, Multiplayer ELO & Sıralama (`eloRating.ts`, `userStore.ts`, `AccountModal.tsx`, `transport.ts`):** SHA-256 tuzlu parola özetli kayıt/giriş, kategori bazlı (`Bullet / Blitz / Rapid / Klasik / Bulmaca`) dinamik K-faktörlü FIDE/Chess.com ELO hesabı, SVG ELO gelişim grafiği, kaydedilmiş maç arşivi (tekrar aç / analiz et), liderlik tablosu ve Supabase Presence üzerinden online rakip kullanıcı adı/ELO/süre/puanlı eşitlemesi eklendi.
  - **Chess.com Oyun & Analiz Özellikleri (`TopNav.tsx`, `ChessBoard.tsx`, `SidePanel.tsx`, `ReviewSummary.tsx`, `PuzzlePanel.tsx`, `coach.ts`, `openingBook.ts`, `puzzles.ts`):** Canlı satranç saati ve süre kontrolleri (`1+0`, `2+1`, `3+0`, `3+2`, `5+0`, `10+0`, `15+10`, `Süresiz`) + süre aşımı tespiti, 16 doğrulanmış taktik bulmaca + Bulmaca ELO/seri takibi, 50+ isimli ECO canlı açılış tespiti, kural tabanlı Türkçe Koç yorum motoru, tıklanabilir SVG avantaj grafiği, sağ tık kare işaretleme ve ok çizme, 4 tahta teması (`Yeşil / Ahşap / Okyanus / Turnuva`), koordinat aç/kapa, `F` ile tahta çevirme, yerel/bot modunda Geri Al ve Stockfish İpucu, online beraberlik teklifi, rövanş ve hızlı ifadeli oda sohbeti eklendi (`65/65` birim testi ve `npm run build` doğrulandı).

## Kritik Teknik Notlar
- **WASM Yolu:** `/engine/stockfish-19-lite-single.js` (27.6 KB) ve `/engine/stockfish-19-lite-single.wasm` (1.8 MB) — `public/engine/` altında yan yana, `npm run setup:engine` ile GitHub Releases (`v19.0.1`) + `unpkg` yedeğinden HTTP 200 ile doğrulanarak indirilir.
- **Sunucu Başlığı Gereksinimi:** Yok (`crossOriginIsolated: false`, `COOP`/`COEP` başlığı olmadan Chromium üzerinde doğrulandı).
- **Motor Parametreleri, Bot Profilleri & UCI Ayrıştırma:** Varsayılan `ANALYSIS_DEPTH = 12`, `MultiPV = 2` (`Great (!)` tespiti için). `StockfishClient` `setStrength` / `resetFullStrength` ile `1600`/`2200 ELO` botlarında `UCI_LimitStrength` + `UCI_Elo` uygular; Game Review başlamadan önce ve bot dışı moda geçildiğinde `UCI_LimitStrength = false` + `Skill Level = 20` ile tam güce sıfırlar.
- **Eval Normalizasyonu, CAPS Kalibrasyonu & Brilliant Filtresi:** Skorlar bit düzeyinde renk-simetrik `scoreToWinPercentWhite` / `scoreToWinPercentForColor` ile `Win%`'e çevrilir; tüm hata/mat/uç-skor cezaları tek ve monoton bir `effectiveWinLoss` hattında birleşir. `ReviewSummary` artık tıklanabilir SVG avantaj grafiği ve `turkishCoachProvider` yorumlarını sunar.
- **PGN & Chess.com Entegrasyonu (`chessRules.ts`, `chessComApi.ts`):** `parsePgnGame` Chess.com saat yorumlarını, `[ECOUrl]` açılış adlarını, `[Termination]` pes/süre aşımı sonuçlarını ve özel `[SetUp "1"][FEN "..."]` başlangıçlarını eksiksiz ayrıştırır; `exportGameToPgn` gidiş-dönüş (round-trip) uyumlu standart PGN üretir. Chess.com Public API çağrıları tarayıcıdan CORS uyumlu doğrudan yapılır, oturum içi önbelleklenir ve 404/429/ağ hataları Türkçe bildirilir.
- **Kullanıcılar, ELO & Online Multiplayer (`userStore.ts`, `eloRating.ts`, `transport.ts`):** Hesaplar, kategori bazlı ELO (`bullet`, `blitz`, `rapid`, `classical`, `puzzle`), maç geçmişi ve liderlik tablosu `localStorage` üzerinde SHA-256 tuzlu parola özetiyle saklanır. `SupabaseGameTransport` Presence verisiyle oyuncu adı/ELO/süre kontrolü/puanlı bayrağını paylaşır ve `draw_offer`, `draw_response`, `rematch_offer`, `rematch_accept`, `timeout`, `chat` olaylarını iletir.
- **Taş Görseli, Temalar & Animasyon (`PieceIcon.tsx`, `ChessBoard.tsx`, `tokens.css`):** Neo/Classic sade vektör silüetler, 4 tahta teması (`data-board-theme`), sağ tıkla kare işaretleme ve ok çizme (`Shift`=yeşil, `Alt`=mavi, varsayılan turuncu) ve `useLayoutEffect` içi FLIP Web Animations API (`170ms`, `translate3d`, `prefers-reduced-motion` uyumlu).
- **Ses Sentezi (`src/audio/chessSounds.ts`):** Harici ses dosyası kullanmaz; bandpass gürültü tıklaması + hızlı perde düşüşlü üçgen dalga taş gövdesi + yüksek frekanslı mineral üst armoniği birleştirir (`move`, `capture`, `castle`, `check`, `gameEnd`).

## Gelecek Modül Bağlantı Noktaları
- **Bulut Hesap & Küresel Liderlik Senkronizasyonu:** İstenirse `src/services/userStore.ts` arayüzü Supabase Auth + Postgres (`profiles`, `games` tabloları) ile genişletilerek cihazlar arası ELO ve maç geçmişi senkronizasyonu eklenebilir.
- **LLM Destekli Gelişmiş Koç:** `src/extensions/coach.ts` içindeki `CoachCommentaryProvider` arayüzü kural tabanlı `turkishCoachProvider` ile aktiftir; istenirse ileride bir LLM sağlayıcıyla değiştirilebilir.
