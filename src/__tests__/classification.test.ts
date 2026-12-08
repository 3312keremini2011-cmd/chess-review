import { describe, expect, it } from 'vitest';
import { applyMove, pgnToRecordedMoves, START_FEN } from '../core/chessRules';
import type { EvalScore, PositionEval, ReviewedMove } from '../types/review';
import {
  classifyMove,
  computeSideStats,
  isGenuinePieceSacrifice,
  moveAccuracyFromWinLoss,
  scoreToWinPercentWhite,
} from '../engine/classification';
import { isBookPosition } from '../engine/openingBook';
import { parseInfoLine } from '../engine/stockfishClient';

function makeEval(
  fen: string,
  score: EvalScore,
  bestMoveUci: string,
  secondScore?: EvalScore,
  secondMoveUci = 'a1a1',
  depth = 12
): PositionEval {
  const lines = [
    { multipv: 1, depth, score, bestMoveUci, pv: [bestMoveUci] },
  ];
  if (secondScore) {
    lines.push({
      multipv: 2,
      depth,
      score: secondScore,
      bestMoveUci: secondMoveUci,
      pv: [secondMoveUci],
    });
  }
  return {
    fen,
    depth,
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

  it('açılış kitabı hamlelerini Book (📖) olarak sınıflandırır ve başlangıç FENini dahil etmez', () => {
    expect(isBookPosition(START_FEN)).toBe(false);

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

  it('sıradan en iyi hamlelere ve eşit taş değişimlerine ASLA Brilliant (!!) vermez', () => {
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

    // Eşit taş değişimi: Bg5xf6 (3 puanlık fil, 3 puanlık atı alıyor, piyon geri alıyor)
    const equalTradeFen =
      'rnbqkb1r/pppp1ppp/5n2/4p1B1/4P3/2N5/PPPP1PPP/R2QKBNR w KQkq - 4 4';
    const bxf6 = applyMove(equalTradeFen, { from: 'g5', to: 'f6' }, 7)!;
    expect(isGenuinePieceSacrifice(bxf6)).toBe(false);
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
    expect(moveAccuracyFromWinLoss(25)).toBeLessThan(20);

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

  it('zaten kayıp (Win% < 10) veya zorunlu mat altındaki hamlelere otomatik %100 doğruluk vermez', () => {
    const m = applyMove(START_FEN, { from: 'e2', to: 'e4' }, 1)!;

    // Win% < 10 iken en iyi hamle bile %100 almamalı, ancak 50 + 5*winBefore tavanıyla aşırı ezilmemeli
    const lostMove = classifyMove({
      move: m,
      evalBefore: makeEval(m.fenBefore, { type: 'cp', value: -900 }, 'e2e4'),
      evalAfter: makeEval(m.fenAfter, { type: 'cp', value: -900 }, 'e7e5'),
      isInOpeningBook: false,
    });
    expect(lostMove.winBeforeMover).toBeLessThan(10);
    expect(lostMove.accuracy).toBeGreaterThan(50);
    expect(lostMove.accuracy).toBeLessThan(75);

    // Zorunlu mat altında (Beyaz -M4 altında) en iyi savunma hamlesi 42-55 bandında tavan almalı
    const mateDef = classifyMove({
      move: m,
      evalBefore: makeEval(m.fenBefore, { type: 'mate', value: -4 }, 'e2e4'),
      evalAfter: makeEval(m.fenAfter, { type: 'mate', value: -4 }, 'e7e5'),
      isInOpeningBook: false,
    });
    expect(mateDef.accuracy).toBeLessThanOrEqual(55);
    expect(mateDef.accuracy).toBeGreaterThanOrEqual(42);

    // Matı hızlandıran hamle blunder ve çok düşük doğruluk almalı
    const fasterMate = classifyMove({
      move: m,
      evalBefore: makeEval(m.fenBefore, { type: 'mate', value: -4 }, 'd2d4'),
      evalAfter: makeEval(m.fenAfter, { type: 'mate', value: -1 }, 'e7e5'),
      isInOpeningBook: false,
    });
    expect(fasterMate.classification).toBe('blunder');
    expect(fasterMate.accuracy).toBeLessThanOrEqual(22);
  });

  it('parseInfoLine Beyaz/Siyah perspektif işaretini, -0 değerini ve MultiPV satırlarını doğru ayrıştırır', () => {
    // Siyah sırasındayken pozitif cp skoru Beyaz perspektifinde negatif olmalı
    const blackLead = parseInfoLine(
      'info depth 12 seldepth 18 multipv 1 score cp 406 pv e4g3 h2g3',
      'b'
    );
    expect(blackLead?.score).toEqual({ type: 'cp', value: -406 });
    expect(blackLead?.multipv).toBe(1);
    expect(blackLead?.pv).toEqual(['e4g3', 'h2g3']);

    // Siyah sırasındayken mate 1 -> Beyaz perspektifinde mate -1
    const blackMate = parseInfoLine(
      'info depth 12 multipv 1 score mate 1 pv h4f2',
      'b'
    );
    expect(blackMate?.score).toEqual({ type: 'mate', value: -1 });

    // Siyah sırasındayken cp 0 -> -0 değil +0 olmalı
    const zeroBlack = parseInfoLine(
      'info depth 12 multipv 2 score cp 0 pv e7e5',
      'b'
    );
    expect(Object.is(zeroBlack?.score.value, 0)).toBe(true);

    // upperbound / lowerbound satırları yoksayılmalı
    expect(
      parseInfoLine(
        'info depth 12 score cp 120 lowerbound pv e2e4',
        'w'
      )
    ).toBeNull();

    // Terminal mate 0 (pv yok): hamle sırasındaki taraf mat olmuştur
    const whiteMated = parseInfoLine('info depth 0 score mate 0', 'w');
    expect(whiteMated?.score).toEqual({ type: 'mate', value: -1 });
  });

  it('8 hamlelik regresyon oyununda 5... Nxg3 hamlesine Brilliant (!!) verir ve Chess.com CAPS doğruluk beklentisine yaklaşır', () => {
    const pgn =
      '1. e4 e5 2. c4 Nf6 3. d4 Nxe4 4. f3 Qh4+ 5. g3 Nxg3 6. Nh3 Nxh1+ 7. Nf2 Bb4+ 8. Nc3 Qxf2#';
    const moves = pgnToRecordedMoves(pgn)!;
    expect(moves).toHaveLength(16);

    // Stockfish 19 Lite WASM (depth 12, MultiPV 2) gerçek değerlendirmeleri (Beyaz perspektifi)
    const rawEvals: Array<{
      score: EvalScore;
      bestMoveUci: string;
      secondScore?: EvalScore;
      secondMoveUci?: string;
    }> = [
      { score: { type: 'cp', value: 34 }, bestMoveUci: 'e2e4', secondScore: { type: 'cp', value: 21 }, secondMoveUci: 'd2d4' },
      { score: { type: 'cp', value: 27 }, bestMoveUci: 'e7e5', secondScore: { type: 'cp', value: 47 }, secondMoveUci: 'c7c5' },
      { score: { type: 'cp', value: 27 }, bestMoveUci: 'g1f3', secondScore: { type: 'cp', value: 25 }, secondMoveUci: 'b1c3' },
      { score: { type: 'cp', value: -32 }, bestMoveUci: 'b8c6', secondScore: { type: 'cp', value: -29 }, secondMoveUci: 'f8c5' },
      { score: { type: 'cp', value: -5 }, bestMoveUci: 'b1c3', secondScore: { type: 'cp', value: -14 }, secondMoveUci: 'd2d3' },
      { score: { type: 'cp', value: -110 }, bestMoveUci: 'e5d4', secondScore: { type: 'cp', value: -100 }, secondMoveUci: 'f6e4' },
      { score: { type: 'cp', value: -97 }, bestMoveUci: 'd1c2', secondScore: { type: 'cp', value: -108 }, secondMoveUci: 'f1d3' },
      { score: { type: 'cp', value: -474 }, bestMoveUci: 'd8h4', secondScore: { type: 'cp', value: -177 }, secondMoveUci: 'f8b4' },
      { score: { type: 'cp', value: -400 }, bestMoveUci: 'g2g3', secondScore: { type: 'cp', value: -694 }, secondMoveUci: 'e1e2' },
      { score: { type: 'cp', value: -406 }, bestMoveUci: 'e4g3', secondScore: { type: 'cp', value: -366 }, secondMoveUci: 'f8b4' },
      { score: { type: 'cp', value: -396 }, bestMoveUci: 'h2g3', secondScore: { type: 'cp', value: -567 }, secondMoveUci: 'c1g5' },
      { score: { type: 'cp', value: -897 }, bestMoveUci: 'g3h1', secondScore: { type: 'cp', value: -716 }, secondMoveUci: 'f8b4' },
      { score: { type: 'cp', value: -826 }, bestMoveUci: 'e1d2', secondScore: { type: 'cp', value: -886 }, secondMoveUci: 'e1e2' },
      { score: { type: 'mate', value: -1 }, bestMoveUci: 'h4f2', secondScore: { type: 'cp', value: -1574 }, secondMoveUci: 'f8b4' },
      { score: { type: 'cp', value: -1182 }, bestMoveUci: 'e1e2', secondScore: { type: 'cp', value: -1860 }, secondMoveUci: 'd1d2' },
      { score: { type: 'mate', value: -1 }, bestMoveUci: 'h4f2', secondScore: { type: 'cp', value: -1610 }, secondMoveUci: 'b4c3' },
      { score: { type: 'mate', value: -1 }, bestMoveUci: '' },
    ];

    const fens = [START_FEN, ...moves.map((m) => m.fenAfter)];
    const evals: PositionEval[] = rawEvals.map((e, idx) =>
      makeEval(fens[idx], e.score, e.bestMoveUci, e.secondScore, e.secondMoveUci)
    );

    let stillInBook = true;
    const reviewedMoves: ReviewedMove[] = moves.map((move, idx) => {
      const inBookNow =
        stillInBook && move.ply <= 12 && isBookPosition(move.fenAfter);
      if (!inBookNow) stillInBook = false;

      const res = classifyMove({
        move,
        evalBefore: evals[idx],
        evalAfter: evals[idx + 1],
        isInOpeningBook: inBookNow,
      });

      return {
        ply: move.ply,
        move,
        evalBefore: evals[idx],
        evalAfter: evals[idx + 1],
        bestMoveUci: evals[idx].bestMoveUci,
        classification: res.classification,
        winBeforeMover: res.winBeforeMover,
        winAfterMover: res.winAfterMover,
        winLoss: res.winLoss,
        accuracy: res.accuracy,
      };
    });

    // 5... Nxg3 (ply 10, index 9) mutlaka Brilliant (!!) almalı
    const nxg3 = reviewedMoves[9];
    expect(nxg3.move.san).toBe('Nxg3');
    expect(isGenuinePieceSacrifice(nxg3.move)).toBe(true);
    expect(nxg3.classification).toBe('brilliant');

    // 4... Qh4+ (ply 8, index 7) tek yıkıcı hamle -> Great (!)
    expect(reviewedMoves[7].classification).toBe('great');

    // 7. Nf2 ve 8. Nc3 (M1'e yürüyen hamleler) -> Blunder (??)
    expect(reviewedMoves[12].classification).toBe('blunder');
    expect(reviewedMoves[14].classification).toBe('blunder');

    // 7... Bb4+ (M1 kaçıran hamle) -> Mistake (?)
    expect(reviewedMoves[13].classification).toBe('mistake');

    const whiteStats = computeSideStats(reviewedMoves, 'w');
    const blackStats = computeSideStats(reviewedMoves, 'b');

    // Chess.com CAPS beklentisi: Beyaz ~%25-35, Siyah ~%75-82
    expect(whiteStats.accuracy).toBeGreaterThanOrEqual(25);
    expect(whiteStats.accuracy).toBeLessThanOrEqual(35);
    expect(blackStats.accuracy).toBeGreaterThanOrEqual(75);
    expect(blackStats.accuracy).toBeLessThanOrEqual(82);
  });

  it('Brilliant (!!) konum rekabetçiliği: açık ara kazanılmış (+4.0+) veya hâlâ kayıp konumda verilmez, dengeli konumdan kazandıran veya kurtaran fedaya verilir', () => {
    const greekGiftFen =
      'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8';
    const bxh7 = applyMove(greekGiftFen, { from: 'd3', to: 'h7' }, 15)!;
    expect(isGenuinePieceSacrifice(bxh7)).toBe(true);

    // 1) Fedasız sakin alternatif (Re1) zaten +4.0 piyon kazanmışsa -> Brilliant değil Best
    const alreadyWinningWithPv2 = classifyMove({
      move: bxh7,
      evalBefore: makeEval(
        greekGiftFen,
        { type: 'cp', value: 480 },
        'd3h7',
        { type: 'cp', value: 400 },
        'f1e1'
      ),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 480 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(alreadyWinningWithPv2.classification).toBe('best');

    // 2) Tek PV durumunda da +4.2 piyon açık ara üstünlükte -> Brilliant değil Best
    const alreadyWinningSinglePv = classifyMove({
      move: bxh7,
      evalBefore: makeEval(greekGiftFen, { type: 'cp', value: 420 }, 'd3h7'),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 420 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(alreadyWinningSinglePv.classification).toBe('best');

    // 3) Dengeli konumdan (+0.4) feda ile ezici üstünlüğe (+5.5) sıçrama -> Brilliant (!!)
    const decisiveFromBalanced = classifyMove({
      move: bxh7,
      evalBefore: makeEval(
        greekGiftFen,
        { type: 'cp', value: 550 },
        'd3h7',
        { type: 'cp', value: 40 },
        'f1e1'
      ),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 550 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(decisiveFromBalanced.classification).toBe('brilliant');

    // 4) Hamle sonrasında hâlâ açıkça kayıp konumda (-1.8 piyon) kalıyorsa -> Brilliant verilmez
    const stillWorseAfterSac = classifyMove({
      move: bxh7,
      evalBefore: makeEval(
        greekGiftFen,
        { type: 'cp', value: -180 },
        'd3h7',
        { type: 'cp', value: -480 },
        'f1e1'
      ),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: -180 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(stillWorseAfterSac.classification).not.toBe('brilliant');

    // 5) Kayıp alternatiften (-3.0) eşitliğe (0.0) kurtaran savunma fedası -> Brilliant (!!)
    const defensiveRescue = classifyMove({
      move: bxh7,
      evalBefore: makeEval(
        greekGiftFen,
        { type: 'cp', value: 0 },
        'd3h7',
        { type: 'cp', value: -300 },
        'f1e1'
      ),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 0 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(defensiveRescue.classification).toBe('brilliant');
  });

  it('Brilliant (!!) feda zorunluluğu (MultiPV 2): fedasız alternatif neredeyse aynı skoru veriyorsa Best sayılır', () => {
    const greekGiftFen =
      'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8';
    const bxh7 = applyMove(greekGiftFen, { from: 'd3', to: 'h7' }, 15)!;

    // Fedasız sakin alternatif (Re1) +95 cp, feda +120 cp (fark çok küçük) -> Best
    const unnecessarySac = classifyMove({
      move: bxh7,
      evalBefore: makeEval(
        greekGiftFen,
        { type: 'cp', value: 120 },
        'd3h7',
        { type: 'cp', value: 95 },
        'f1e1'
      ),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 120 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(unnecessarySac.classification).toBe('best');

    // 1-ply ufuk çökmesi: evalBefore +180 / pv2 +100 iken evalAfter +105'e düşüyorsa -> Best
    const horizonEvaporated = classifyMove({
      move: bxh7,
      evalBefore: makeEval(
        greekGiftFen,
        { type: 'cp', value: 180 },
        'd3h7',
        { type: 'cp', value: 100 },
        'f1e1'
      ),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 105 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(horizonEvaporated.classification).toBe('best');

    // Fedasız alternatif belirgin biçimde daha kötüyse (+160 vs +30) -> Brilliant (!!)
    const essentialSac = classifyMove({
      move: bxh7,
      evalBefore: makeEval(
        greekGiftFen,
        { type: 'cp', value: 160 },
        'd3h7',
        { type: 'cp', value: 30 },
        'f1e1'
      ),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 160 }, 'g8h7'),
      isInOpeningBook: false,
    });
    expect(essentialSac.classification).toBe('brilliant');
  });

  it('Brilliant (!!) sığ derinlik koruması (depth 8): zayıf/tek-PV sığ fedaları reddeder, yalnızca tartışmasız taktikleri onaylar', () => {
    const greekGiftFen =
      'r1bq1rk1/pppn1ppp/4pn2/3p4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 w - - 0 8';
    const bxh7 = applyMove(greekGiftFen, { from: 'd3', to: 'h7' }, 15)!;

    // 1) depth 8'de MultiPV 2 yoksa -> Brilliant verilmez (Best)
    const shallowNoPv2 = classifyMove({
      move: bxh7,
      evalBefore: makeEval(greekGiftFen, { type: 'cp', value: 160 }, 'd3h7', undefined, 'a1a1', 8),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 160 }, 'g8h7', undefined, 'a1a1', 8),
      isInOpeningBook: false,
    });
    expect(shallowNoPv2.classification).toBe('best');

    // 2) depth 8'de fark yalnızca orta düzeydeyse (~8% < 12%) -> Brilliant verilmez (Best)
    const shallowModerateGap = classifyMove({
      move: bxh7,
      evalBefore: makeEval(
        greekGiftFen,
        { type: 'cp', value: 160 },
        'd3h7',
        { type: 'cp', value: 70 },
        'f1e1',
        8
      ),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 160 }, 'g8h7', undefined, 'a1a1', 8),
      isInOpeningBook: false,
    });
    expect(shallowModerateGap.classification).toBe('best');

    // 3) depth 8'de dahi tartışmasız büyük fark (>12% Win, +300 vs +20) -> Brilliant (!!)
    const shallowDecisive = classifyMove({
      move: bxh7,
      evalBefore: makeEval(
        greekGiftFen,
        { type: 'cp', value: 300 },
        'd3h7',
        { type: 'cp', value: 20 },
        'f1e1',
        8
      ),
      evalAfter: makeEval(bxh7.fenAfter, { type: 'cp', value: 300 }, 'g8h7', undefined, 'a1a1', 8),
      isInOpeningBook: false,
    });
    expect(shallowDecisive.classification).toBe('brilliant');
  });
});
