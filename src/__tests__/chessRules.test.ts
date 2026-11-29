import { describe, expect, it } from 'vitest';
import {
  START_FEN,
  applyMove,
  evaluateGameResult,
  getCheckedKingSquare,
  getLegalTargets,
  getMaterialSummary,
  isPromotionMove,
} from '../core/chessRules';

describe('chessRules', () => {
  it('desteklenen tüm standart kuralları (rok, en passant, piyon terfisi) uygular', () => {
    // Rok testi (Beyaz kısa rok)
    const castleFen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
    const castleMove = applyMove(castleFen, { from: 'e1', to: 'g1' }, 1);
    expect(castleMove).not.toBeNull();
    expect(castleMove?.san).toBe('O-O');
    expect(castleMove?.fenAfter).toContain('R4RK1');

    // En passant testi
    const epFen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
    const epMove = applyMove(epFen, { from: 'e5', to: 'f6' }, 5);
    expect(epMove).not.toBeNull();
    expect(epMove?.flags).toContain('e');
    expect(epMove?.captured).toBe('p');

    // Piyon terfisi testi
    const promoFen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
    expect(isPromotionMove(promoFen, 'a7', 'a8')).toBe(true);
    const promoMove = applyMove(promoFen, { from: 'a7', to: 'a8', promotion: 'q' }, 1);
    expect(promoMove?.san).toBe('a8=Q+');
    expect(promoMove?.uci).toBe('a7a8q');
    expect(getCheckedKingSquare(promoMove!.fenAfter)).toBe('e8');
  });

  it('mat, pat, yetersiz materyal ve pes etme durumlarını doğru tespit eder', () => {
    // Çoban matı
    let fen = START_FEN;
    const moves: Array<['e2' | 'e7' | 'd1' | 'b8' | 'f1' | 'g8' | 'h5', 'e4' | 'e5' | 'h5' | 'c6' | 'c4' | 'f6' | 'f7']> = [
      ['e2', 'e4'],
      ['e7', 'e5'],
      ['d1', 'h5'],
      ['b8', 'c6'],
      ['f1', 'c4'],
      ['g8', 'f6'],
      ['h5', 'f7'],
    ];
    moves.forEach(([from, to], idx) => {
      const m = applyMove(fen, { from, to }, idx + 1);
      expect(m).not.toBeNull();
      fen = m!.fenAfter;
    });

    const mateResult = evaluateGameResult(fen);
    expect(mateResult.status).toBe('finished');
    if (mateResult.status === 'finished') {
      expect(mateResult.reason).toBe('checkmate');
      expect(mateResult.winner).toBe('w');
    }

    // Pat (Stalemate)
    const stalemateFen = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
    const staleResult = evaluateGameResult(stalemateFen);
    expect(staleResult.status).toBe('finished');
    if (staleResult.status === 'finished') {
      expect(staleResult.reason).toBe('stalemate');
      expect(staleResult.winner).toBe('draw');
    }

    // Yetersiz materyal (Şah vs Şah + Fil)
    const insufficientFen = '4k3/8/8/8/8/8/4B3/4K3 w - - 0 1';
    const insuffResult = evaluateGameResult(insufficientFen);
    expect(insuffResult.status).toBe('finished');
    if (insuffResult.status === 'finished') {
      expect(insuffResult.reason).toBe('insufficient_material');
      expect(insuffResult.winner).toBe('draw');
    }

    // Pes etme
    const resignResult = evaluateGameResult(START_FEN, 'w');
    expect(resignResult.status).toBe('finished');
    if (resignResult.status === 'finished') {
      expect(resignResult.reason).toBe('resignation');
      expect(resignResult.winner).toBe('b');
    }
  });

  it('yasal hedef kareleri ve materyal farkını doğru hesaplar', () => {
    const targets = getLegalTargets(START_FEN, 'e2');
    expect(targets.map((t) => t.square).sort()).toEqual(['e3', 'e4']);

    // Beyaz bir vezir önde (Siyah vezir alınmış)
    const material = getMaterialSummary(
      'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    );
    expect(material.capturedByWhite).toEqual(['q']);
    expect(material.capturedByBlack).toEqual([]);
    expect(material.whiteAdvantage).toBe(9);
  });
});
