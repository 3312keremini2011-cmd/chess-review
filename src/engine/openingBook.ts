import { Chess } from 'chess.js';

/**
 * Yaygın ECO açılış varyantları (SAN hamle dizileri).
 * İlk kullanımda normalize edilmiş FEN kümesine derlenir; böylece transpozisyonlar
 * (aynı konuma farklı hamle sırasıyla ulaşma) da Book olarak tanınır.
 */
const OPENING_LINES: string[] = [
  // Açık Oyunlar (1. e4 e5)
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7', // İspanyol (Ruy Lopez)
  'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4', // Berlin Savunması
  'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3', // İtalyan (Giuoco Piano)
  'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5', // İki At Savunması
  'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5', // İskoç Açılışı
  'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4', // Dört At Oyunu
  'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4', // Petrov Savunması
  'e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4', // Viyana Oyunu
  'e4 e5 f4 exf4 Nf3 g5', // Şah Gambiti
  'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3', // Philidor Savunması

  // Sicilya Savunması (1. e4 c5)
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', // Najdorf
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6', // Ejderha
  'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5', // Sveshnikov
  'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6', // Kan / Paulsen
  'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4', // Alapin
  'e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7', // Kapalı Sicilya

  // Fransız & Caro-Kann & Yarı Açık Oyunlar
  'e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 f4 c5', // Fransız Klasik
  'e4 e6 d4 d5 Nd2 c5 exd5 exd5', // Fransız Tarrasch
  'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3', // Fransız İlerleme
  'e4 e6 d4 d5 exd5 exd5 Nf3 Nf6', // Fransız Değişim
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5', // Caro-Kann Klasik
  'e4 c6 d4 d5 e5 Bf5 Nf3 e6', // Caro-Kann İlerleme
  'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6', // Caro-Kann Değişim
  'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6', // İskandinav Savunması
  'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7', // Pirc Savunması
  'e4 Nf6 e5 Nd5 d4 d6 Nf3', // Alekhine Savunması

  // Vezir Piyonu Oyunları (1. d4)
  'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O', // Kabul Edilmeyen Vezir Gambiti
  'd4 d5 c4 e6 Nf3 Nf6 Nc3 Be7', // Kabul Edilmeyen Vezir Gambiti (Nf3 transpozisyonu)
  'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4', // Kabul Edilen Vezir Gambiti
  'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4', // Slav Savunması
  'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2', // Londra Sistemi
  'd4 d5 Nf3 Nf6 Bf4 e6 e3 c5', // Londra Sistemi (Nf3)

  // Hint Savunmaları (1. d4 Nf6)
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O', // Şah Hint Savunması
  'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3', // Grünfeld Savunması
  'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5', // Nimzo-Hint Savunması
  'd4 Nf6 c4 e6 Nf3 b6 g3 Bb7 Bg2', // Vezir Hint Savunması
  'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6', // Benoni Savunması
  'd4 f5 c4 Nf6 g3 e6 Bg2 Be7', // Hollanda Savunması

  // Kanat Açılışları
  'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5', // İngiliz Açılışı
  'c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7', // Simetrik İngiliz
  'Nf3 d5 g3 Nf6 Bg2 c6 O-O Bf5', // Réti Açılışı
  'Nf3 Nf6 c4 g6 Nc3 Bg7 e4 d6', // Réti -> Şah Hint
];

let cachedBookPositions: Set<string> | null = null;
let cachedBookMoves: Map<string, string[]> | null = null;

export function normalizeFenPosition(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

function buildBookData(): {
  positions: Set<string>;
  movesByFen: Map<string, string[]>;
} {
  const positions = new Set<string>();
  const movesByFen = new Map<string, Set<string>>();

  for (const line of OPENING_LINES) {
    const chess = new Chess();
    for (const san of line.split(' ')) {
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
        positions.add(normalizeFenPosition(chess.fen()));
      } catch {
        break;
      }
    }
  }

  const normalizedMoves = new Map<string, string[]>();
  for (const [key, set] of movesByFen.entries()) {
    normalizedMoves.set(key, Array.from(set));
  }

  return { positions, movesByFen: normalizedMoves };
}

function ensureBookLoaded(): void {
  if (!cachedBookPositions || !cachedBookMoves) {
    const data = buildBookData();
    cachedBookPositions = data.positions;
    cachedBookMoves = data.movesByFen;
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
