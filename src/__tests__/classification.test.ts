import { describe, expect, it } from 'vitest';
import { applyMove, START_FEN } from '../core/chessRules';
import type { EvalScore, PositionEval } from '../types/review';
import {
  classifyMove,
  computeSideStats,
  isGenuinePieceSacrifice,
  moveAccuracyFromWinLoss,
  scoreToWinPercentWhite,
} from '../engine/classification';
import { isBookPosition } from '../engine/openingBook';

function makeEval(
  fen: string,
  score: EvalScore,
  bestMoveUci: string,
  secondScore?: EvalScore
): PositionEval {
  const lines = [
    { multipv: 1, depth: 12, score, bestMoveUci, pv: [bestMoveUci] },
  ];
  if (secondScore) {
    lines.push({
      multipv: 2,
      depth: 12,
      score: secondScore,
      bestMoveUci: 'a1a1',
      pv: ['a1a1'],
    });
  }
  return {
    fen,
    depth: 12,
    lines,
    bestMoveUci,
    score,
    winPercentWhite: scoreToWinPercentWhite(score),
  };
}

describe('classification & Win% math', () => {
  it('santipiyon ve mat skorlarını doğru Win% aralığına dönüştürür', () => {
    expect(scoreToWinPercentWhite({ type: 'cp', value: 0 })).toBeCloseTo(50, 2);
    expect(scoreToWinPercentWhite({ type: 'cp', value: 300 })).toBeGreaterThan(70);
    expect(scoreToWinPercentWhite({ type: 'cp', value: -300 })).toBeLessThan(30);
    expect(scoreToWinPercentWhite({ type: 'mate', value: 2 })).toBe(100);
    expect(scoreToWinPercentWhite({ type: 'mate', value: -3 })).toBe(0);
  });

  it('açılış kitabı hamlelerini Book (📖) olarak sınıflandırır', () => {
    const e4 = applyMove(START_FEN, { from: 'e2', to: 'e4' }, 1)!;
    expect(isBookPosition(e4.fenAfter)).toBe(true);

    const res = classifyMove({
      move: e4,
      evalBefore: makeEval(e4.fenBefore, { type: 'cp', value: 20 }, 'e2e4'),
      evalAfter: makeEval(e4.fenAfter, { type: 'cp', value: 20 }, 'e7e5'),
      isInOpeningBook: true,
    });
    expect(res.classification).toBe('book');
    expect(res.accuracy).toBe(100);
  });

  it('sıradan en iyi hamlelere ASLA Brilliant (!!) vermez, Best (★) verir', () => {
    // Normal geliştirme hamlesi: Nf3 (feda yok)
    const nf3 = applyMove(START_FEN, { from: 'g1', to: 'f3' }, 1)!;
    expect(isGenuinePieceSacrifice(nf3)).toBe(false);

    const res = classifyMove({
      move: nf3,
      evalBefore: makeEval(
        nf3.fenBefore,
        { type: 'cp', value: 25 },
        'g1f3',
        { type: 'cp', value: 20 }
      ),
      evalAfter: makeEval(nf3.fenAfter, { type: 'cp', value: 25 }, 'd7d5'),
      isInOpeningBook: false,
    });
    expect(res.classification).toBe('best');
  });

  it('gerçek taş fedasında (örn. Yunan Hediyesi Bxh7+) değerlendirme düşmüyorsa Brilliant (!!) verir', () => {
    // Klasik Yunan Hediyesi pozisyonu: Beyaz fil h7 piyonunu feda ediyor, Siyah şah Kxh7 ile alabiliyor
    const greekGiftFen =
      'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8';
    const bxh7 = applyMove(greekGiftFen, { from: 'd3', to: 'h7' }, 15)!;

    expect(isGenuinePieceSacrifice(bxh7)).toBe(true);

    const res = classifyMove({
      move: bxh7,
      evalBefore: makeEval(bxh7.fenBefore, { type: 'cp', value: 80 }, 'd3h7'),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 120 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(res.classification).toBe('brilliant');
  });

  it('taş bırakıp değerlendirmeyi çökerten hamleye Brilliant değil Blunder (??) verir', () => {
    const greekGiftFen =
      'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8';
    const bxh7 = applyMove(greekGiftFen, { from: 'd3', to: 'h7' }, 15)!;

    const res = classifyMove({
      move: bxh7,
      evalBefore: makeEval(bxh7.fenBefore, { type: 'cp', value: 50 }, 'b1d2'),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: -350 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(res.classification).toBe('blunder');
  });

  it('MultiPV farkı büyük olan tek kurtarıcı hamleye Great (!) verir', () => {
    const posFen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
    const castle = applyMove(posFen, { from: 'e1', to: 'g1' }, 7)!;

    const res = classifyMove({
      move: castle,
      evalBefore: makeEval(
        castle.fenBefore,
        { type: 'cp', value: 50 },
        'e1g1',
        { type: 'cp', value: -250 } // 2. en iyi hamle çok daha kötü (>15% Win farkı)
      ),
      evalAfter: makeEval(castle.fenAfter, { type: 'cp', value: 50 }, 'd7d6'),
      isInOpeningBook: false,
    });
    expect(res.classification).toBe('great');
  });

  it('Good, Inaccuracy, Mistake ve Blunder eşiklerini ve doğruluk özetini doğru hesaplar', () => {
    const m = applyMove(START_FEN, { from: 'a2', to: 'a3' }, 1)!;

    const good = classifyMove({
      move: m,
      evalBefore: makeEval(m.fenBefore, { type: 'cp', value: 30 }, 'e2e4'),
      evalAfter: makeEval(m.fenAfter, { type: 'cp', value: -10 }, 'e7e5'), // ~3.7% loss
      isInOpeningBook: false,
    });
    expect(good.classification).toBe('good');

    const inaccuracy = classifyMove({
      move: m,
      evalBefore: makeEval(m.fenBefore, { type: 'cp', value: 30 }, 'e2e4'),
      evalAfter: makeEval(m.fenAfter, { type: 'cp', value: -55 }, 'e7e5'), // ~7.8% loss
      isInOpeningBook: false,
    });
    expect(inaccuracy.classification).toBe('inaccuracy');

    const mistake = classifyMove({
      move: m,
      evalBefore: makeEval(m.fenBefore, { type: 'cp', value: 30 }, 'e2e4'),
      evalAfter: makeEval(m.fenAfter, { type: 'cp', value: -140 }, 'e7e5'), // ~15% loss
      isInOpeningBook: false,
    });
    expect(mistake.classification).toBe('mistake');

    const blunder = classifyMove({
      move: m,
      evalBefore: makeEval(m.fenBefore, { type: 'cp', value: 30 }, 'e2e4'),
      evalAfter: makeEval(m.fenAfter, { type: 'cp', value: -380 }, 'e7e5'), // >30% loss
      isInOpeningBook: false,
    });
    expect(blunder.classification).toBe('blunder');

    expect(moveAccuracyFromWinLoss(0)).toBe(100);
    expect(moveAccuracyFromWinLoss(25)).toBeLessThan(40);

    const stats = computeSideStats(
      [
        {
          ply: 1,
          move: m,
          evalBefore: makeEval(m.fenBefore, { type: 'cp', value: 30 }, 'e2e4'),
          evalAfter: makeEval(m.fenAfter, { type: 'cp', value: -10 }, 'e7e5'),
          bestMoveUci: 'e2e4',
          classification: good.classification,
          winBeforeMover: good.winBeforeMover,
          winAfterMover: good.winAfterMover,
          winLoss: good.winLoss,
          accuracy: good.accuracy,
        },
      ],
      'w'
    );
    expect(stats.counts.good).toBe(1);
    expect(stats.accuracy).toBeGreaterThan(80);
  });
});
