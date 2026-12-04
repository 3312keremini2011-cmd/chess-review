import { Chess } from 'chess.js';

export interface OpeningInfo {
  eco: string;
  name: string;
}

interface OpeningDefinition extends OpeningInfo {
  moves: string;
}

/**
 * Yaygın ECO açılış varyantları (SAN hamle dizileri).
 * İlk kullanımda normalize edilmiş FEN kümesine derlenir; böylece transpozisyonlar
 * (aynı konuma farklı hamle sırasıyla ulaşma) da hem Book olarak tanınır hem de
 * canlı açılış adı tespitinde eşleşir.
 */
const OPENING_DEFINITIONS: OpeningDefinition[] = [
  // Temel ilk hamleler
  { eco: 'B00', name: 'Şah Piyonu Açılışı', moves: 'e4' },
  { eco: 'D00', name: 'Vezir Piyonu Açılışı', moves: 'd4' },
  { eco: 'A10', name: 'İngiliz Açılışı', moves: 'c4' },
  { eco: 'A04', name: 'Réti Açılışı', moves: 'Nf3' },
  { eco: 'C20', name: 'Açık Oyun', moves: 'e4 e5' },

  // Açık Oyunlar (1. e4 e5)
  { eco: 'C40', name: 'Şah Atı Açılışı', moves: 'e4 e5 Nf3' },
  { eco: 'C44', name: 'Şah Atı Açılışı', moves: 'e4 e5 Nf3 Nc6' },
  {
    eco: 'C70',
    name: 'İspanyol Açılışı (Ruy Lopez)',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7',
  },
  {
    eco: 'C65',
    name: 'İspanyol Açılışı · Berlin Savunması',
    moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4',
  },
  {
    eco: 'C50',
    name: 'İtalyan Açılışı (Giuoco Piano)',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3',
  },
  {
    eco: 'C57',
    name: 'İtalyan Açılışı · İki At Savunması',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5',
  },
  {
    eco: 'C45',
    name: 'İskoç Açılışı',
    moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5',
  },
  {
    eco: 'C48',
    name: 'Dört At Oyunu',
    moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4',
  },
  {
    eco: 'C42',
    name: 'Petrov Savunması',
    moves: 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4',
  },
  {
    eco: 'C29',
    name: 'Viyana Oyunu',
    moves: 'e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4',
  },
  {
    eco: 'C37',
    name: 'Şah Gambiti',
    moves: 'e4 e5 f4 exf4 Nf3 g5',
  },
  {
    eco: 'C41',
    name: 'Philidor Savunması',
    moves: 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3',
  },

  // Sicilya Savunması (1. e4 c5)
  { eco: 'B20', name: 'Sicilya Savunması', moves: 'e4 c5' },
  {
    eco: 'B90',
    name: 'Sicilya Savunması · Najdorf',
    moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6',
  },
  {
    eco: 'B70',
    name: 'Sicilya Savunması · Ejderha',
    moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6',
  },
  {
    eco: 'B33',
    name: 'Sicilya Savunması · Sveshnikov',
    moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5',
  },
  {
    eco: 'B42',
    name: 'Sicilya Savunması · Kan / Paulsen',
    moves: 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6',
  },
  {
    eco: 'B22',
    name: 'Sicilya Savunması · Alapin',
    moves: 'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4',
  },
  {
    eco: 'B23',
    name: 'Kapalı Sicilya Savunması',
    moves: 'e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7',
  },

  // Fransız & Caro-Kann & Yarı Açık Oyunlar
  { eco: 'C00', name: 'Fransız Savunması', moves: 'e4 e6 d4 d5' },
  {
    eco: 'C11',
    name: 'Fransız Savunması · Klasik',
    moves: 'e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 f4 c5',
  },
  {
    eco: 'C03',
    name: 'Fransız Savunması · Tarrasch',
    moves: 'e4 e6 d4 d5 Nd2 c5 exd5 exd5',
  },
  {
    eco: 'C02',
    name: 'Fransız Savunması · İlerleme',
    moves: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3',
  },
  {
    eco: 'C01',
    name: 'Fransız Savunması · Değişim',
    moves: 'e4 e6 d4 d5 exd5 exd5 Nf3 Nf6',
  },
  { eco: 'B10', name: 'Caro-Kann Savunması', moves: 'e4 c6 d4 d5' },
  {
    eco: 'B18',
    name: 'Caro-Kann · Klasik',
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5',
  },
  {
    eco: 'B12',
    name: 'Caro-Kann · İlerleme',
    moves: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6',
  },
  {
    eco: 'B13',
    name: 'Caro-Kann · Değişim',
    moves: 'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6',
  },
  {
    eco: 'B01',
    name: 'İskandinav Savunması',
    moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6',
  },
  {
    eco: 'B07',
    name: 'Pirc Savunması',
    moves: 'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7',
  },
  {
    eco: 'B03',
    name: 'Alekhine Savunması',
    moves: 'e4 Nf6 e5 Nd5 d4 d6 Nf3',
  },

  // Vezir Piyonu Oyunları (1. d4)
  { eco: 'D06', name: 'Vezir Gambiti', moves: 'd4 d5 c4' },
  {
    eco: 'D37',
    name: 'Kabul Edilmeyen Vezir Gambiti',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O',
  },
  {
    eco: 'D37',
    name: 'Kabul Edilmeyen Vezir Gambiti',
    moves: 'd4 d5 c4 e6 Nf3 Nf6 Nc3 Be7',
  },
  {
    eco: 'D26',
    name: 'Kabul Edilen Vezir Gambiti',
    moves: 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4',
  },
  {
    eco: 'D15',
    name: 'Slav Savunması',
    moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4',
  },
  {
    eco: 'D02',
    name: 'Londra Sistemi',
    moves: 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2',
  },
  {
    eco: 'D02',
    name: 'Londra Sistemi',
    moves: 'd4 d5 Nf3 Nf6 Bf4 e6 e3 c5',
  },

  // Hint Savunmaları (1. d4 Nf6)
  {
    eco: 'E62',
    name: 'Şah Hint Savunması',
    moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O',
  },
  {
    eco: 'D85',
    name: 'Grünfeld Savunması',
    moves: 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3',
  },
  {
    eco: 'E46',
    name: 'Nimzo-Hint Savunması',
    moves: 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5',
  },
  {
    eco: 'E15',
    name: 'Vezir Hint Savunması',
    moves: 'd4 Nf6 c4 e6 Nf3 b6 g3 Bb7 Bg2',
  },
  {
    eco: 'A60',
    name: 'Benoni Savunması',
    moves: 'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6',
  },
  {
    eco: 'A80',
    name: 'Hollanda Savunması',
    moves: 'd4 f5 c4 Nf6 g3 e6 Bg2 Be7',
  },

  // Kanat Açılışları
  {
    eco: 'A28',
    name: 'İngiliz Açılışı',
    moves: 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5',
  },
  {
    eco: 'A34',
    name: 'Simetrik İngiliz Açılışı',
    moves: 'c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7',
  },
  {
    eco: 'A07',
    name: 'Réti Açılışı',
    moves: 'Nf3 d5 g3 Nf6 Bg2 c6 O-O Bf5',
  },
  {
    eco: 'A05',
    name: 'Réti · Şah Hint Kurulumu',
    moves: 'Nf3 Nf6 c4 g6 Nc3 Bg7 e4 d6',
  },
];

let cachedBookPositions: Set<string> | null = null;
let cachedBookMoves: Map<string, string[]> | null = null;
let cachedOpeningNames: Map<string, { info: OpeningInfo; depth: number }> | null =
  null;

export function normalizeFenPosition(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

function buildBookData(): {
  positions: Set<string>;
  movesByFen: Map<string, string[]>;
  namesByFen: Map<string, { info: OpeningInfo; depth: number }>;
} {
  const positions = new Set<string>();
  const movesByFen = new Map<string, Set<string>>();
  const namesByFen = new Map<string, { info: OpeningInfo; depth: number }>();

  for (const def of OPENING_DEFINITIONS) {
    const chess = new Chess();
    const tokens = def.moves.split(' ');
    for (let ply = 0; ply < tokens.length; ply++) {
      const san = tokens[ply];
      try {
        const beforeKey = normalizeFenPosition(chess.fen());
        const move = chess.move(san);
        if (!move) break;
        const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
        let bucket = movesByFen.get(beforeKey);
        if (!bucket) {
          bucket = new Set<string>();
          movesByFen.set(beforeKey, bucket);
        }
        bucket.add(uci);
        const afterKey = normalizeFenPosition(chess.fen());
        positions.add(afterKey);

        // Daha spesifik (daha derin) veya son hamle eşleşmesini kaydet
        const isFinalOrDeep = ply === tokens.length - 1 || ply >= 3;
        if (isFinalOrDeep) {
          const existing = namesByFen.get(afterKey);
          if (!existing || ply + 1 >= existing.depth) {
            namesByFen.set(afterKey, {
              info: { eco: def.eco, name: def.name },
              depth: ply + 1,
            });
          }
        }
      } catch {
        break;
      }
    }
  }

  const normalizedMoves = new Map<string, string[]>();
  for (const [key, set] of movesByFen.entries()) {
    normalizedMoves.set(key, Array.from(set));
  }

  return { positions, movesByFen: normalizedMoves, namesByFen };
}

function ensureBookLoaded(): void {
  if (!cachedBookPositions || !cachedBookMoves || !cachedOpeningNames) {
    const data = buildBookData();
    cachedBookPositions = data.positions;
    cachedBookMoves = data.movesByFen;
    cachedOpeningNames = data.namesByFen;
  }
}

export function isBookPosition(fen: string): boolean {
  ensureBookLoaded();
  return cachedBookPositions!.has(normalizeFenPosition(fen));
}

export function getBookMovesForFen(fen: string): string[] {
  ensureBookLoaded();
  return cachedBookMoves!.get(normalizeFenPosition(fen)) ?? [];
}

/**
 * Verilen FEN geçmişindeki en derin bilinen ECO açılış adını döndürür.
 */
export function detectOpening(fens: string[]): OpeningInfo | null {
  ensureBookLoaded();
  for (let i = Math.min(fens.length - 1, 20); i >= 1; i--) {
    const entry = cachedOpeningNames!.get(normalizeFenPosition(fens[i]));
    if (entry) {
      return entry.info;
    }
  }
  return null;
}
