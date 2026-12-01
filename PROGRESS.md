# Chess & Game Review — Proje İlerleme Takibi

## Proje Özeti & Teknoloji Yığını
- **Amaç:** Sade, koyu temalı yerel (pass-and-play) + Supabase Realtime online multiplayer satranç uygulaması, Web Audio API mermer taş ses efektleri ve tarayıcı içi Stockfish WASM tabanlı oyun sonu analiz (Game Review) aracı.
- **Teknoloji Yığını:** Vite 6, React 19, TypeScript, Modern CSS (Design Tokens), `chess.js`, `@supabase/supabase-js` (Realtime Broadcast & Presence), Web Audio API, Stockfish 19 Lite Single-Threaded WASM (Web Worker), Vitest.
- **Tasarım İlkesi:** Koyu minimalist arayüz; gereksiz gölge, parlama ve ağır animasyon yok; odak tahta, hamle listesi, oda/ses kontrolleri ve analiz göstergelerinde.

## Klasör ve Dosya Ağacı
- `PROGRESS.md` — Bağlam ve ilerleme takip dosyası.
- `.env.example` — Supabase Realtime için `VITE_SUPABASE_URL` ve `VITE_SUPABASE_PUBLISHABLE_KEY` / `VITE_SUPABASE_ANON_KEY` şablonu.
- `scripts/fetch-stockfish.mjs` — Stockfish 19 Lite Single WASM dosyalarını `public/engine/` dizinine indirir ve boyutunu doğrular.
- `public/engine/stockfish-19-lite-single.{js,wasm}` — COOP/COEP gerektirmeyen tek iş parçacıklı WASM satranç motoru (~1.7 MB).
- `src/vite-env.d.ts` — Vite ortam değişkeni (`VITE_SUPABASE_*`) tip tanımları.
- `src/styles/tokens.css` — Koyu tema renk, boyut ve rozet değişkenleri.
- `src/styles/global.css` — Temel düzen, scrollbar, yerel `<dialog>`, ses/mod/oda kontrolleri ve `:user-invalid` doğrulama stilleri.
- `src/types/chess.ts` — Oyun, hamle, materyal ve sonuç tip tanımları.
- `src/types/review.ts` — Değerlendirme, rozet sınıflandırması ve analiz özeti tipleri.
- `src/audio/chessSounds.ts` — Harici dosya gerektirmeyen Web Audio API mermer/taş vuruş ses sentezleyici (`move`, `capture`, `castle`, `check`, `gameEnd`) ve sessize alma yönetimi.
- `src/core/chessRules.ts` — `chess.js` tabanlı kural, materyal, yasal hamle ve PGN serileştirme/doğrulama yardımcıları.
- `src/core/sessionPersistence.ts` — Online oda kodu, oyuncu rengi ve PGN geçmişinin `sessionStorage` kalıcılık katmanı.
- `src/core/useChessGame.ts` — Oyun/Review/online senkronizasyon durum yönetimi, ses tetikleme ve klavye gezinme kancası.
- `src/engine/stockfishClient.ts` — Web Worker içi UCI iletişim ve `MultiPV` ayrıştırıcı.
- `src/engine/openingBook.ts` — Açılış teorisi (`📖 Book`) tanıma verisi.
- `src/engine/badges.ts` — 8 analiz rozeti için sembol, renk ve Türkçe etiket tanımları.
- `src/engine/classification.ts` — `Win%`, 8 rozet sınıflandırması (sıkı taş fedası tabanlı `!!` dahil) ve `Accuracy%` hesaplayıcı.
- `src/engine/gameReview.ts` — Oyun sonu pozisyon tarama ve analiz orkestratörü.
- `src/extensions/transport.ts` — `GameTransport` arayüzü, `LocalPassAndPlayTransport`, `SupabaseGameTransport` (Realtime Broadcast + Presence), oda kodu üretici ve güvenli `.env` kontrolü.
- `src/extensions/coach.ts` — Gelecekteki Türkçe koç yorum motoru için sağlayıcı arayüzü.
- `src/components/PieceIcon.tsx` — Yerel Staunton SVG satranç taşı bileşeni.
- `src/components/ChessBoard.tsx` — Etkileşimli 8x8 tahta, Beyaz/Siyah perspektif desteği, renk kısıtlaması, rozet ve en iyi hamle oku katmanı.
- `src/components/PromotionDialog.tsx` — Yerel `<dialog>` tabanlı piyon terfisi penceresi.
- `src/components/EvalBar.tsx` — Tahta solundaki canlı değerlendirme çubuğu (perspektif uyumlu).
- `src/components/CapturedBar.tsx` — Alınan taşlar ve materyal farkı bileşeni.
- `src/components/MoveList.tsx` — Rozetli iki sütunlu hamle listesi.
- `src/components/ReviewSummary.tsx` — Beyaz/Siyah doğruluk yüzdesi ve rozet dağılımı özeti.
- `src/components/SidePanel.tsx` — Sağ panel (ses butonu, Yerel Oyun / Oda Kur / Odaya Katıl kontrolleri, oda kodu kopyalama, hamle listesi, kontroller ve analiz özeti).
- `src/__tests__/` — Kural, analiz matematiği, ses yönlendirme, PGN/`sessionStorage` ve `SupabaseGameTransport` Vitest birim testleri.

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
- [x] Adım 10: Oyun sonu analiz sistemi denetimi & Chess.com CAPS kalibrasyonu (`moveAccuracyFromWinLoss` + ağırlıklı/harmonik ortalama + kayıp/mat pozisyon doğruluk tavanı + zorunlu mat geçiş cezaları + `5... Nxg3` gibi taş alarak yapılan `Brilliant (!!)` fedalarının tespiti + UCI `-0`/`mate 0`/MultiPV derinlik tutarlılığı/FEN önbelleği) ve Supabase Realtime lobi `Network error` düzeltmesi (URL `.trim()` & sondaki `/` temizliği, eski kanal temizliği, 25s zaman aşımı, otomatik retry ve net Türkçe hata mesajları) — `21/21` birim testi ve `npm run build` doğrulandı.
- [x] Adım 11: Canlı Netlify dağıtımında (`https://bri-chess.netlify.app/`) görülen `Realtime oda kanalına bağlanılamadı` hatasının kök neden tespiti ve düzeltilmesi: canlı build'in `origin/main` (`23cf6ab`) üzerinde kalıp `VITE_SUPABASE_PUBLISHABLE_KEY` desteğini içermemesi ve eski `VITE_SUPABASE_ANON_KEY` içindeki `sb_secret_...` gizli anahtarının Supabase tarafından HTTP 401 ile reddedilmesi tespit edildi. `transport.ts` içinde `VITE_SUPABASE_PUBLISHABLE_KEY` önceliği, `sb_secret_` tarayıcı koruması, tırnaklı env temizliği, Phoenix `rejoinTimer` retry yarışının giderilmesi, sınırlı süreli kanal temizliği, başarısız WebSocket sonrası `/auth/v1/settings` HTTP teşhis probu ve `SidePanel` "Tekrar Dene" butonu eklendi (`24/24` birim testi, `npm run build` ve gerçek 2 sekmeli Supabase `1. e4 e5` canlı E2E doğrulandı).
- [x] Adım 12: Oyun sonu analiz hattı derin denetimi, canlı Stockfish 19 WASM stres testi ve genellenebilir mimari sertleştirme:
  - **UCI & İstemci (`stockfishClient.ts`, `gameReview.ts`):** `selectConsistentPvLines` ile aynı derinlikteki MultiPV satırlarının tutarlı seçimi, yinelenen hamle elemesi ve `bestmove` skor hizalaması; terminal `depth 0 score cp 0` (pat) desteği; `init` için `AbortSignal` ve hata durumunda worker temizliği; `abort` sonrası `isready`/`readyok` senkronizasyonu ve eşzamanlı `evaluatePosition` kuyruklaması; 3 kez konum tekrarı + 50 hamle kuralı terminal tespiti ve normalize edilmiş FEN önbellek anahtarı (`normalizeFenCacheKey`).
  - **Sınıflandırma & Matematiksel Değişmezler (`classification.ts`, `openingBook.ts`):** Tek ve monoton `effectiveWinLoss` hattı; zorunlu mat altındayken (`-M1` / `-Mn`) asla `Best (★)` verilmemesi; `M1` teslimi vs `M1` kaçırıp daha uzun mata gitme ayrımı; hem kazanan (`+15/+25`) hem kaybeden (`-15`) uçlarda sürekli sigmoid düzleşmesi koruması; tek yasal zorunlu hamle ve motorun #1 hamlesinde ufuk kayması koruması; `Brilliant (!!)` için çatal kaçışı, şahtan kaçış, terfi kazancı, sıkışmış/düşen taş desperado ve kayıp konum (`winAfterMover < 35`) yanlış pozitiflerinin giderilmesi; `Win% = 10%` doğruluk tavanı sürekliliği; bit düzeyinde Beyaz ↔ Siyah renk simetrisi ve tam sıralama monotonluğu (`44/44` birim/özellik testi ve `npm run build` doğrulandı).

## Kritik Teknik Notlar
- **WASM Yolu:** `/engine/stockfish-19-lite-single.js` (27.6 KB) ve `/engine/stockfish-19-lite-single.wasm` (1.8 MB) — `public/engine/` altında yan yana, `npm run setup:engine` ile GitHub Releases (`v19.0.1`) + `unpkg` yedeğinden HTTP 200 ile doğrulanarak indirilir.
- **Sunucu Başlığı Gereksinimi:** Yok (`crossOriginIsolated: false`, `COOP`/`COEP` başlığı olmadan Chromium üzerinde doğrulandı).
- **Motor Parametreleri & UCI Ayrıştırma:** Varsayılan `ANALYSIS_DEPTH = 12`, `MultiPV = 2` (`Great (!)` tespiti için). `parseInfoLine` `upperbound`/`lowerbound` satırlarını reddeder, Beyaz/Siyah perspektif işaretlerini ve `-0` / `score mate 0` / terminal `depth 0 score cp 0` durumlarını normalize eder. `selectConsistentPvLines` yalnızca en yüksek ortak derinlikteki tekil MultiPV satırlarını tutar ve `bestmove` skorunu hizalar. `StockfishClient` istekleri sıraya alır, `abort` sonrası `isready`/`readyok` ile geciken `bestmove` sızıntısını temizler. `runGameReview` 3 kez konum tekrarı ve 50 hamle kuralını terminal `0.0` olarak kesin skorlar ve `normalizeFenCacheKey` (ilk 4 FEN alanı; `halfmove >= 80` için ilk 5 alan) ile önbellekler.
- **Eval Normalizasyonu, CAPS Kalibrasyonu & Brilliant Filtresi:** Skorlar bit düzeyinde renk-simetrik `scoreToWinPercentWhite` / `scoreToWinPercentForColor` ile `Win%`'e çevrilir; tüm hata/mat/uç-skor cezaları tek ve monoton bir `effectiveWinLoss` hattında birleşir. Zorunlu mat altında kalan hamleler (`-M1`/`-Mn`) `Best (★)` almaz; tek yasal zorunlu hamleler ve motorun #1 hamlesi ufuk kaymasından ceza yemez. `Brilliant (!!)` (`10 <= Win%_önce <= 94`, `Win%_sonra >= 35`, `effectiveWinLoss <= 1.5`) yalnızca gerçek taktik fedalara atanır; çatal kurtarma, şah kaçışı, terfi kazancı ve sıkışmış taş desperado alışları filtrelenir. `computeSideStats` kuadratik-üstel CAPS eğrisi + sürekli `Win% < 10` tavanı + `NaN`/aralık korumasıyla çalışır.
- **Ses Sentezi (`src/audio/chessSounds.ts`):** Harici ses dosyası kullanmaz; bandpass gürültü tıklaması + hızlı perde düşüşlü üçgen dalga taş gövdesi + yüksek frekanslı mineral üst armoniği birleştirir (`move`, `capture`, `castle`, `check`, `gameEnd`).
- **Online Multiplayer (`src/extensions/transport.ts`):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (öncelikli) ve `VITE_SUPABASE_ANON_KEY` değerleri `.trim()` edilip olası çevreleyici tırnaklar ve URL sonundaki fazla `/` karakterleri temizlenir; tarayıcıda yasak olan `sb_secret_...` gizli anahtarı baştan engellenir. Yeni kanala bağlanmadan önce açık kalan eski kanallar sınırlı zaman aşımıyla temizlenir; `scheduleRetry` eski kanalı hemen ayırarak Phoenix `rejoinTimer` yarışını önler, `25s` abonelik zaman aşımı ve 3 kademeli yeniden deneme sonrası `/auth/v1/settings` HTTP teşhis probu ile (HTTP 401/403 kimlik doğrulama, HTTP 200 ancak engellenen `wss://`, HTTP 5xx/404 veya ağ hatası) gerçek neden Türkçe gösterilir ve `SidePanel` üzerinden "Tekrar Dene" sunulur.

## Gelecek Modül Bağlantı Noktaları
- **Türkçe Koç Yorum Motoru:** `src/extensions/coach.ts` içindeki `CoachCommentaryProvider` arayüzü uygulanıp `SidePanel` / `ReviewSummary` bileşenine enjekte edilecek.
