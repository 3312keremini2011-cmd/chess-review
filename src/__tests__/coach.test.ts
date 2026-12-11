import { describe, expect, it } from 'vitest';
import { applyMove, START_FEN } from '../core/chessRules';
import {
  getSacrificedPieceTypes,
  isGenuineRookSacrifice,
} from '../engine/classification';
import {
  COACH_VIDEO_ASSETS,
  evaluateTurkishCoachFeedback,
  getReviewWelcomeFeedback,
  turkishCoachProvider,
} from '../extensions/coach';
import { createEmptyBadgeCounts } from '../engine/badges';
import type {
  GameReviewResult,
  MoveClassification,
  PositionEval,
  ReviewedMove,
} from '../types/review';

function makeEval(fen: string, cp: number, bestMoveUci = ''): PositionEval {
  return {
    fen,
    depth: 12,
    lines: [],
    bestMoveUci,
    score: { type: 'cp', value: cp },
    winPercentWhite: 50,
  };
}

describe('GothamChess (Koç Levy) Türkçe Koç Motoru & Video Yönlendirme', () => {
  it('tüm 8 rozet sınıfı ve şah mat için zengin Türkçe başlık, yorum ve doğru yüz mimiği üretir', () => {
    const classifications: MoveClassification[] = [
      'book',
      'brilliant',
      'great',
      'best',
      'good',
      'inaccuracy',
      'mistake',
      'blunder',
    ];

    const expectedMoods: Record<MoveClassification, string> = {
      book: 'book',
      brilliant: 'brilliant',
      great: 'great',
      best: 'best',
      good: 'good',
      inaccuracy: 'inaccuracy',
      mistake: 'mistake',
      blunder: 'blunder',
    };

    for (const cls of classifications) {
      const fb = evaluateTurkishCoachFeedback({
        ply: 5,
        san: 'Nf3',
        uci: 'g1f3',
        fenBefore: START_FEN,
        fenAfter: START_FEN,
        bestMoveUci: 'd2d4',
        bestMoveSan: 'd4',
        classification: cls,
        winLoss: cls === 'blunder' ? 30 : 2,
        evalBefore: { type: 'cp', value: 30 },
        evalAfter: { type: 'cp', value: cls === 'blunder' ? -350 : 20 },
        openingName: 'Sicilya Savunması',
      });

      expect(fb.headline.length).toBeGreaterThan(3);
      expect(fb.comment.length).toBeGreaterThan(20);
      expect(fb.mood).toBe(expectedMoods[cls]);
    }

    const mateFb = evaluateTurkishCoachFeedback({
      ply: 20,
      san: 'Qh7#',
      uci: 'h5h7',
      fenBefore: START_FEN,
      fenAfter: START_FEN,
      bestMoveUci: 'h5h7',
      bestMoveSan: 'Qh7#',
      classification: 'best',
      winLoss: 0,
      evalBefore: { type: 'mate', value: 1 },
      evalAfter: { type: 'mate', value: 0 },
    });
    expect(mateFb.mood).toBe('checkmate');
    expect(mateFb.videoClip).toBeNull();
  });

  it('doğrudan kale fedasında (Rxh7+ Anastasia Matı) the-rook-edit.mp4 videosunu ve brilliant_rook mimiğini tetikler', () => {
    // Klasik Anastasia Matı kale fedası: 1. Ne7+ Kh8 sonrası 2. Rxh7+! Kxh7 3. Qh5#
    const fenBefore = '5r1k/4Nppp/8/8/8/7R/5PPP/3Q2K1 w - - 0 1';
    const move = applyMove(fenBefore, { from: 'h3', to: 'h7' }, 15);
    expect(move).not.toBeNull();
    expect(move!.san).toBe('Rxh7+');

    expect(isGenuineRookSacrifice(move!)).toBe(true);
    expect(getSacrificedPieceTypes(move!)).toContain('r');

    const fb = evaluateTurkishCoachFeedback({
      ply: move!.ply,
      san: move!.san,
      uci: move!.uci,
      fenBefore: move!.fenBefore,
      fenAfter: move!.fenAfter,
      bestMoveUci: move!.uci,
      bestMoveSan: move!.san,
      classification: 'brilliant',
      winLoss: 0,
      evalBefore: { type: 'mate', value: 3 },
      evalAfter: { type: 'mate', value: 2 },
      move: move!,
      winBeforeMover: 70,
      winAfterMover: 100,
    });

    expect(fb.isRookSacrifice).toBe(true);
    expect(fb.mood).toBe('brilliant_rook');
    expect(fb.videoClip).toBe('rook-sacrifice');
    expect(COACH_VIDEO_ASSETS[fb.videoClip!].src).toBe('/media/the-rook-edit.mp4');
  });

  it('sağlam (best/great) kalite fedasında da kale fedasını yakalar ve the-rook-edit.mp4 oynatır', () => {
    // Açık c-hattında Beyaz kale c6'daki atı alıp piyonla geri alınmaya bırakıyor (Rxc6 bxc6)
    const fenBefore = 'r2q1rk1/pp2ppbp/2n2np1/3p4/3P4/5N2/PP2BPPP/2RQ1RK1 w - - 0 12';
    const move = applyMove(fenBefore, { from: 'c1', to: 'c6' }, 23);
    expect(move).not.toBeNull();
    expect(move!.san).toBe('Rxc6');

    expect(isGenuineRookSacrifice(move!)).toBe(true);

    const fb = evaluateTurkishCoachFeedback({
      ply: move!.ply,
      san: move!.san,
      uci: move!.uci,
      fenBefore: move!.fenBefore,
      fenAfter: move!.fenAfter,
      bestMoveUci: move!.uci,
      bestMoveSan: move!.san,
      classification: 'great',
      winLoss: 0,
      evalBefore: { type: 'cp', value: 180 },
      evalAfter: { type: 'cp', value: 190 },
      move: move!,
      winBeforeMover: 66,
      winAfterMover: 67,
    });

    expect(fb.isRookSacrifice).toBe(true);
    expect(fb.videoClip).toBe('rook-sacrifice');
    expect(fb.mood).toBe('brilliant_rook');
  });

  it('kale fedası dışı bir Parlak (!!) hamlede (5... Nxg3 at fedası) gotham-chess-edit.mp4 oynatır', () => {
    const fenBefore = 'rnbqk2r/pppp1ppp/8/4P3/1b1Pn3/2N3P1/PPP2P1P/R1BQKBNR b KQkq - 0 5';
    const move = applyMove(fenBefore, { from: 'e4', to: 'g3' }, 10);
    expect(move).not.toBeNull();
    expect(move!.san).toBe('Nxg3');

    expect(isGenuineRookSacrifice(move!)).toBe(false);
    expect(getSacrificedPieceTypes(move!)).toContain('n');

    const fb = evaluateTurkishCoachFeedback({
      ply: move!.ply,
      san: move!.san,
      uci: move!.uci,
      fenBefore: move!.fenBefore,
      fenAfter: move!.fenAfter,
      bestMoveUci: move!.uci,
      bestMoveSan: move!.san,
      classification: 'brilliant',
      winLoss: 0,
      evalBefore: { type: 'cp', value: -240 },
      evalAfter: { type: 'cp', value: -260 },
      move: move!,
      winBeforeMover: 70,
      winAfterMover: 72,
    });

    expect(fb.isRookSacrifice).toBe(false);
    expect(fb.mood).toBe('brilliant');
    expect(fb.videoClip).toBe('brilliant-edit');
    expect(COACH_VIDEO_ASSETS[fb.videoClip!].src).toBe('/media/gotham-chess-edit.mp4');
  });

  it('sıradan kale değişiminde veya kaleyi boşta bırakan blunder hamlesinde kale fedası videosu açmaz', () => {
    // 1) Sıradan kale-kale değişimi (Rxd8)
    const tradeFen = '3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
    const tradeMove = applyMove(tradeFen, { from: 'd1', to: 'd8' }, 41);
    expect(tradeMove).not.toBeNull();
    expect(isGenuineRookSacrifice(tradeMove!)).toBe(false);

    const tradeFb = evaluateTurkishCoachFeedback({
      ply: tradeMove!.ply,
      san: tradeMove!.san,
      uci: tradeMove!.uci,
      fenBefore: tradeMove!.fenBefore,
      fenAfter: tradeMove!.fenAfter,
      bestMoveUci: tradeMove!.uci,
      bestMoveSan: tradeMove!.san,
      classification: 'best',
      winLoss: 0,
      evalBefore: { type: 'cp', value: 0 },
      evalAfter: { type: 'cp', value: 0 },
      move: tradeMove!,
      winBeforeMover: 50,
      winAfterMover: 50,
    });
    expect(tradeFb.isRookSacrifice).toBe(false);
    expect(tradeFb.videoClip).toBeNull();

    // 2) Kaleyi boşta bırakan Blunder (Re4?? piyon veya fil bedava alıyor)
    const blunderFen = '6k1/5ppp/8/3p4/8/8/5PPP/4R1K1 w - - 0 1';
    const blunderMove = applyMove(blunderFen, { from: 'e1', to: 'e4' }, 41);
    expect(blunderMove).not.toBeNull();

    const blunderFb = evaluateTurkishCoachFeedback({
      ply: blunderMove!.ply,
      san: blunderMove!.san,
      uci: blunderMove!.uci,
      fenBefore: blunderMove!.fenBefore,
      fenAfter: blunderMove!.fenAfter,
      bestMoveUci: 'e1e7',
      bestMoveSan: 'Re7',
      classification: 'blunder',
      winLoss: 38,
      evalBefore: { type: 'cp', value: 40 },
      evalAfter: { type: 'cp', value: -520 },
      move: blunderMove!,
      winBeforeMover: 53,
      winAfterMover: 15,
    });
    expect(blunderFb.isRookSacrifice).toBe(false);
    expect(blunderFb.videoClip).toBeNull();
    expect(blunderFb.mood).toBe('blunder');
    expect(blunderFb.headline.toLowerCase()).toContain('kale');
  });

  it('Game Review başlangıç özeti maçtaki kale fedasını önceden haber verir', () => {
    const fenBefore = '5r1k/4Nppp/8/8/8/7R/5PPP/3Q2K1 w - - 0 1';
    const move = applyMove(fenBefore, { from: 'h3', to: 'h7' }, 15)!;
    const reviewedMove: ReviewedMove = {
      ply: move.ply,
      move,
      evalBefore: makeEval(move.fenBefore, 120, move.uci),
      evalAfter: makeEval(move.fenAfter, 450),
      bestMoveUci: move.uci,
      bestMoveSan: move.san,
      classification: 'brilliant',
      winBeforeMover: 62,
      winAfterMover: 86,
      winLoss: 0,
      accuracy: 100,
    };

    const whiteCounts = createEmptyBadgeCounts();
    whiteCounts.brilliant = 1;
    const review: GameReviewResult = {
      depth: 12,
      startEval: makeEval(fenBefore, 120, move.uci),
      moves: [reviewedMove],
      white: { accuracy: 96.4, counts: whiteCounts },
      black: { accuracy: 74.2, counts: createEmptyBadgeCounts() },
    };

    const welcome = getReviewWelcomeFeedback(review, 'İtalyan Açılışı');
    expect(welcome.mood).toBe('welcome');
    expect(welcome.videoClip).toBeNull();
    expect(welcome.headline).toContain('KALE FEDASI');
    expect(welcome.comment).toContain('Rxh7+');

    // Geriye dönük uyumluluk: getComment hâlâ string döner
    const legacyComment = turkishCoachProvider.getComment({
      ply: move.ply,
      san: move.san,
      uci: move.uci,
      fenBefore: move.fenBefore,
      fenAfter: move.fenAfter,
      bestMoveUci: move.uci,
      bestMoveSan: move.san,
      classification: 'brilliant',
      winLoss: 0,
      evalBefore: { type: 'cp', value: 120 },
      evalAfter: { type: 'cp', value: 450 },
      move,
    });
    expect(typeof legacyComment).toBe('string');
    expect((legacyComment as string).length).toBeGreaterThan(20);
  });
});
