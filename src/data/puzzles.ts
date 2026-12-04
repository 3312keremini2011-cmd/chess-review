export interface ChessPuzzle {
  id: string;
  title: string;
  theme: string;
  rating: number;
  /** Bulmacanın başladığı FEN (oyun sırası çözücüdedir) */
  fen: string;
  /** Çözüm hamle dizisi (çift indeksler oyuncu, tek indeksler otomatik rakip cevabı) */
  solutionUci: string[];
  /** Son hamlenin şah mat ile bitip bitmediği (test ve ödül mesajı için) */
  expectsCheckmate?: boolean;
  hintText: string;
}

/**
 * 16 adet doğrulanmış klasik taktik satranç bulmacası:
 * Arka Sıra Matı, Çoban Matı, Arap Matı, Merdiven Matı, Boğmaca Matı,
 * Kraliyet At Çatalı, Philidor Vezir Fedası, Morphy Opera Matı,
 * Anastasia Matı, Şiş (Skewer) ve Piyon Terfisi Matı.
 */
export const CHESS_PUZZLES: ReadonlyArray<ChessPuzzle> = [
  {
    id: 'pz-01',
    title: 'Arka Sıra Matı',
    theme: 'Arka Sıra Matı',
    rating: 700,
    fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
    solutionUci: ['d1d8'],
    expectsCheckmate: true,
    hintText: 'Siyah şah kendi piyonlarının arkasında sıkışmış durumda.',
  },
  {
    id: 'pz-02',
    title: 'Çoban Bitirişi',
    theme: 'Tek Hamlede Mat',
    rating: 750,
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    solutionUci: ['h5f7'],
    expectsCheckmate: true,
    hintText: 'Fil ve vezir aynı zayıf kareye (f7) baskı yapıyor.',
  },
  {
    id: 'pz-03',
    title: 'Arap Matı',
    theme: 'Tek Hamlede Mat',
    rating: 800,
    fen: '7k/5R2/5N2/8/8/8/8/6K1 w - - 0 1',
    solutionUci: ['f7h7'],
    expectsCheckmate: true,
    hintText: 'At hem g8 kaçış karesini hem de h7 karesini kontrol ediyor.',
  },
  {
    id: 'pz-04',
    title: 'Ağır Taş Merdiveni',
    theme: 'Tek Hamlede Mat',
    rating: 820,
    fen: '7k/R7/1R6/8/8/8/8/6K1 w - - 0 1',
    solutionUci: ['b6b8'],
    expectsCheckmate: true,
    hintText: '7. yatay kapalı; ikinci kaleyi son yataya indir.',
  },
  {
    id: 'pz-05',
    title: 'Siyahla Arka Sıra',
    theme: 'Arka Sıra Matı',
    rating: 850,
    fen: '3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1',
    solutionUci: ['d8d1'],
    expectsCheckmate: true,
    hintText: 'Beyaz şahın 1. yataydan kaçış deliği yok.',
  },
  {
    id: 'pz-06',
    title: 'Boğmaca Matı',
    theme: 'Boğmaca Matı',
    rating: 900,
    fen: '6rk/6pp/7N/8/8/8/8/6K1 w - - 0 1',
    solutionUci: ['h6f7'],
    expectsCheckmate: true,
    hintText: 'Siyah şah kendi taşlarıyla çevrili — atla şah çek.',
  },
  {
    id: 'pz-07',
    title: 'Terfi ile Mat',
    theme: 'Piyon Terfisi',
    rating: 920,
    fen: '6k1/3P1ppp/8/8/8/8/5PPP/6K1 w - - 0 1',
    solutionUci: ['d7d8q'],
    expectsCheckmate: true,
    hintText: 'Piyonu vezire terfi ettirerek arka sırayı kapat.',
  },
  {
    id: 'pz-08',
    title: 'Siyahla Vezir + At Matı',
    theme: 'Tek Hamlede Mat',
    rating: 960,
    fen: '6k1/5ppp/8/8/6nq/8/5PPP/5RK1 b - - 0 1',
    solutionUci: ['h4h2'],
    expectsCheckmate: true,
    hintText: 'Atın koruduğu kareye vezirle in.',
  },
  {
    id: 'pz-09',
    title: 'Kraliyet At Çatalı',
    theme: 'At Çatalı',
    rating: 1050,
    fen: '2q1k3/8/8/1N6/8/8/8/6K1 w - - 0 1',
    solutionUci: ['b5d6', 'e8d7', 'd6c8'],
    expectsCheckmate: false,
    hintText: 'Tek hamlede hem şaha hem vezire saldıracak kareyi bul.',
  },
  {
    id: 'pz-10',
    title: 'Çapraz Şiş (Skewer)',
    theme: 'Şiş',
    rating: 1100,
    fen: '6k1/8/8/5B2/8/8/r7/6K1 w - - 0 1',
    solutionUci: ['f5e6', 'g8g7', 'e6a2'],
    expectsCheckmate: false,
    hintText: 'Fille şah çekerek arkadaki kaleyi hedef al.',
  },
  {
    id: 'pz-11',
    title: 'Vezir ve Fil Kıskacı',
    theme: 'İki Hamlede Mat',
    rating: 1150,
    fen: '6k1/5ppp/8/8/2B5/5Q2/5PPP/6K1 w - - 0 1',
    solutionUci: ['f3f7', 'g8h8', 'f7f8'],
    expectsCheckmate: true,
    hintText: 'f7 karesinden şah çekerek şahı köşeye sür.',
  },
  {
    id: 'pz-12',
    title: 'Çifte Kale Fedası',
    theme: 'İki Hamlede Mat',
    rating: 1200,
    fen: 'r5k1/5ppp/8/8/8/8/1R3PPP/1R4K1 w - - 0 1',
    solutionUci: ['b2b8', 'a8b8', 'b1b8'],
    expectsCheckmate: true,
    hintText: 'Öndeki kaleyle 8. yataya inip rakip kaleyi saptır.',
  },
  {
    id: 'pz-13',
    title: 'Siyahla Arka Sıra Saptırması',
    theme: 'İki Hamlede Mat',
    rating: 1250,
    fen: '4r1k1/5ppp/8/8/8/2q5/5PPP/2R3K1 b - - 0 1',
    solutionUci: ['e8e1', 'c1e1', 'c3e1'],
    expectsCheckmate: true,
    hintText: 'Kaleyi feda ederek savunmacı kaleyi 1. yataydan uzaklaştır.',
  },
  {
    id: 'pz-14',
    title: 'Philidor Boğmaca Fedası',
    theme: 'Vezir Fedası',
    rating: 1400,
    fen: '5r1k/6pp/7N/3Q4/8/8/8/6K1 w - - 0 1',
    solutionUci: ['d5g8', 'f8g8', 'h6f7'],
    expectsCheckmate: true,
    hintText: 'Veziri g8 karesinde feda edip şahı kendi kalesiyle boğ.',
  },
  {
    id: 'pz-15',
    title: 'Morphy Opera Matı',
    theme: 'Vezir Fedası',
    rating: 1450,
    fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16',
    solutionUci: ['b3b8', 'd7b8', 'd1d8'],
    expectsCheckmate: true,
    hintText: 'd7 atını saptırmak için vezirle cesur bir feda yap.',
  },
  {
    id: 'pz-16',
    title: 'Anastasia Matı',
    theme: 'Vezir Fedası',
    rating: 1500,
    fen: '5r1k/1p2Nppp/8/7Q/8/4R3/5PPP/6K1 w - - 0 1',
    solutionUci: ['h5h7', 'h8h7', 'e3h3'],
    expectsCheckmate: true,
    hintText: 'h7 piyonunu vezirle kırıp h-dikeyini kale için aç.',
  },
];
