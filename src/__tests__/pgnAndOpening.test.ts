import { describe, expect, it } from 'vitest';
import {
  START_FEN,
  applyMove,
  evaluateGameResult,
  exportGameToPgn,
  isValidFen,
  parsePgnGame,
} from '../core/chessRules';
import { detectOpening } from '../engine/openingBook';
import { turkishCoachProvider } from '../extensions/coach';
import type { MoveClassification } from '../types/review';

const SAMPLE_CHESSCOM_PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.02.14"]
[White "hikaru"]
[Black "magnuscarlsen"]
[Result "1-0"]
[WhiteElo "3280"]
[BlackElo "3310"]
[TimeControl "180"]
[ECO "C65"]
[ECOUrl "https://www.chess.com/openings/Ruy-Lopez-Opening-Berlin-Defense"]
[Termination "hikaru won by resignation"]

1. e4 {[%clk 0:03:00]} 1... e5 {[%clk 0:02:59.9]} 2. Nf3 {[%clk 0:02:59.2]} 2... Nc6 {[%clk 0:02:59.1]} 3. Bb5 {[%clk 0:02:58.7]} 3... Nf6 {[%clk 0:02:58.4]} 4. O-O {[%clk 0:02:58.1]} 4... Nxe4 {[%clk 0:02:57.9]} 1-0`;

describe('PGN import/export, FEN, ECO Opening Detection & Turkish Coach', () => {
  it('Chess.com saat yorumlu PGN metnini, başlıkları, ELO bilgilerini ve sonucu eksiksiz ayrıştırır', () => {
    const parsed = parsePgnGame(SAMPLE_CHESSCOM_PGN, 'chesscom');
    expect(parsed).not.toBeNull();
    expect(parsed!.moves).toHaveLength(8);
    expect(parsed!.moves[0].san).toBe('e4');
    expect(parsed!.moves[7].san).toBe('Nxe4');
    expect(parsed!.metadata.whiteName).toBe('hikaru');
    expect(parsed!.metadata.blackName).toBe('magnuscarlsen');
    expect(parsed!.metadata.whiteElo).toBe(3280);
    expect(parsed!.metadata.blackElo).toBe(3310);
    expect(parsed!.metadata.eco).toBe('C65');
    expect(parsed!.metadata.opening).toBe('Ruy Lopez Opening Berlin Defense');
    expect(parsed!.headerOverrideEnd?.winner).toBe('w');
    expect(parsed!.headerOverrideEnd?.reason).toBe('resignation');
  });

  it('özel FEN başlangıçlı PGN yükler ve PGN dışa aktarımı gidiş-dönüş (round-trip) korunur', () => {
    const customFen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
    expect(isValidFen(customFen)).toBe(true);
    expect(isValidFen('not-a-valid-fen')).toBe(false);

    const customPgn = `[Event "Mat Çalışması"]
[SetUp "1"]
[FEN "${customFen}"]
[Result "1-0"]

1. Rd8# 1-0`;

    const parsed = parsePgnGame(customPgn, 'pgn');
    expect(parsed).not.toBeNull();
    expect(parsed!.startFen).toBe(customFen);
    expect(parsed!.moves).toHaveLength(1);
    expect(parsed!.moves[0].san).toBe('Rd8#');
    // Tahta üzerinde zaten şah mat olduğundan header override gerekmez
    expect(parsed!.headerOverrideEnd).toBeNull();

    const exported = exportGameToPgn(
      parsed!.moves,
      parsed!.metadata,
      {
        status: 'finished',
        winner: 'w',
        reason: 'checkmate',
        message: 'Şah Mat',
      },
      customFen
    );
    expect(exported).toContain(`[FEN "${customFen}"]`);
    expect(exported).toContain('Rd8#');
    const reParsed = parsePgnGame(exported, 'pgn');
    expect(reParsed?.moves[0].uci).toBe('d1d8');
  });

  it('süre aşımı (timeout) ve karşılıklı beraberlik (draw_agreement) sonuçlarını doğru değerlendirir', () => {
    const timeoutRes = evaluateGameResult(START_FEN, null, undefined, {
      winner: 'b',
      reason: 'timeout',
    });
    expect(timeoutRes.status).toBe('finished');
    if (timeoutRes.status === 'finished') {
      expect(timeoutRes.winner).toBe('b');
      expect(timeoutRes.reason).toBe('timeout');
      expect(timeoutRes.message).toContain('Süre Bitti');
    }

    const drawRes = evaluateGameResult(START_FEN, null, undefined, {
      winner: 'draw',
      reason: 'draw_agreement',
    });
    expect(drawRes.status).toBe('finished');
    if (drawRes.status === 'finished') {
      expect(drawRes.winner).toBe('draw');
      expect(drawRes.reason).toBe('draw_agreement');
    }
  });

  it('hamle dizisinden canlı ECO açılış adını doğru tespit eder', () => {
    const fens = [START_FEN];
    let fen = START_FEN;
    const najdorfMoves: Array<[string, string]> = [
      ['e2', 'e4'],
      ['c7', 'c5'],
      ['g1', 'f3'],
      ['d7', 'd6'],
      ['d2', 'd4'],
      ['c5', 'd4'],
      ['f3', 'd4'],
      ['g8', 'f6'],
      ['b1', 'c3'],
      ['a7', 'a6'],
    ];

    for (let i = 0; i < najdorfMoves.length; i++) {
      const [from, to] = najdorfMoves[i];
      const rec = applyMove(
        fen,
        { from: from as never, to: to as never },
        i + 1
      );
      expect(rec).not.toBeNull();
      fen = rec!.fenAfter;
      fens.push(fen);
    }

    const opening = detectOpening(fens);
    expect(opening).not.toBeNull();
    expect(opening?.eco).toBe('B90');
    expect(opening?.name).toContain('Najdorf');
  });

  it('Türkçe Koç motoru 8 rozet sınıfının tamamı için anlamlı Türkçe yorum üretir', () => {
    const classes: MoveClassification[] = [
      'book',
      'brilliant',
      'great',
      'best',
      'good',
      'inaccuracy',
      'mistake',
      'blunder',
    ];

    for (const cls of classes) {
      const comment = turkishCoachProvider.getComment({
        ply: 6,
        san: 'Nf3',
        uci: 'g1f3',
        fenBefore: START_FEN,
        fenAfter: START_FEN,
        bestMoveUci: 'd2d4',
        bestMoveSan: 'd4',
        classification: cls,
        winLoss: cls === 'blunder' ? 28 : 2,
        evalBefore: { type: 'cp', value: 20 },
        evalAfter: { type: 'cp', value: -200 },
      });
      expect(typeof comment).toBe('string');
      expect((comment as string).length).toBeGreaterThan(15);
    }
  });
});
