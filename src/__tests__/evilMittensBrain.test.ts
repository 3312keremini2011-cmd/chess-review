import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { PvLine } from '../types/review';
import { START_FEN } from '../core/chessRules';
import {
  CAT_AND_MOUSE_MAX_STREAK,
  computePsychologicalDelayMs,
  detectCheapTrick,
  evalScoreToBotCp,
  findUnderpromotionMate,
  normalizePositionKey,
  pickEvilMittensOpeningMove,
  planEvilMittensSearchSpec,
  selectCatAndMouseMove,
  shouldActivateCatAndMouse,
} from '../engine/evilMittensBrain';
import {
  EVIL_MITTENS_EVENT_MOOD,
  EVIL_MITTENS_TAUNT_POOL,
  evaluatePlayerMoveDelta,
  pickEvilMittensTaunt,
  type EvilMittensEvent,
} from '../engine/evilMittensTaunts';

describe('Evil Mittens Beyni — Yenilmezlik Kilitleri & Kedi-Fare Stratejisi', () => {
  it('tekrar (repetition) içeren aday hamleyi Kedi-Fare modunda kesinlikle eler', () => {
    // Beyaz çok önde (Vezir + Kale vs tek Şah + piyon); Qxf7 oynarsa daha önce görülmüş pozisyona düşüyor
    const fen = '7k/5p2/6Q1/8/8/8/8/R3K3 w - - 0 40';
    const simRepeat = new Chess(fen);
    simRepeat.move({ from: 'g6', to: 'f7' }); // taş alıyor ama tekrar listesinde!
    const repeatedFen = simRepeat.fen();

    const lines: PvLine[] = [
      {
        multipv: 1,
        depth: 16,
        score: { type: 'cp', value: 1400 },
        bestMoveUci: 'g6f7',
        pv: ['g6f7'],
      },
      {
        multipv: 2,
        depth: 16,
        score: { type: 'cp', value: 1100 },
        bestMoveUci: 'a1a2',
        pv: ['a1a2'],
      },
    ];

    const res = selectCatAndMouseMove({
      fen,
      historyFens: [fen, repeatedFen],
      lines,
      bestMoveUci: 'g6f7',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 10,
      remainingBotTimeMs: 120_000,
      catAndMouseStreak: 0,
    });

    expect(res).not.toBeNull();
    // g6f7 geçmişte görüldüğü için elenir; güvenli olan a1a2 seçilir
    expect(res!.move).toEqual({ from: 'a1', to: 'a2', promotion: undefined });
    expect(res!.usedCatAndMouse).toBe(true);
    expect(normalizePositionKey(repeatedFen)).toBeTruthy();
  });

  it('halfmoveClock >= 65 iken Kedi-Fare modunu otomatik kapatıp hızlı matı (#1 hamle) seçer', () => {
    // Beyaz 1 hamlede mat (Rh8#) veya başka hamle yapabilir; halfmoveClock = 65 -> Kedi-Fare KAPALI
    const fen = '6k1/5ppp/8/8/8/8/5PPP/6KR w - - 65 80';
    const lines: PvLine[] = [
      {
        multipv: 1,
        depth: 16,
        score: { type: 'mate', value: 1 },
        bestMoveUci: 'h1h8',
        pv: ['h1h8'],
      },
      {
        multipv: 2,
        depth: 16,
        score: { type: 'cp', value: 900 },
        bestMoveUci: 'h1h7',
        pv: ['h1h7'],
      },
    ];

    expect(
      shouldActivateCatAndMouse({
        playStyle: 'cat_and_mouse',
        botEvalCp: evalScoreToBotCp({ type: 'mate', value: 1 }, 'w'),
        halfmoveClock: 65,
        remainingBotTimeMs: null,
        catAndMouseStreak: 0,
      })
    ).toBe(false);

    const res = selectCatAndMouseMove({
      fen,
      historyFens: [fen],
      lines,
      bestMoveUci: 'h1h8',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 65,
      remainingBotTimeMs: null,
      catAndMouseStreak: 0,
    });

    expect(res).not.toBeNull();
    expect(res!.move).toEqual({ from: 'h1', to: 'h8', promotion: undefined });
    expect(res!.usedCatAndMouse).toBe(false);
    expect(res!.nextCatAndMouseStreak).toBe(0);
  });

  it('pat (stalemate) veya yetersiz materyal oluşturan adayları asla seçmez', () => {
    // Siyah şah h8'de; Beyaz Vezir f6'dan g7'ye/g6'ya giderse pat (Qf7 veya Qg6 -> pat kontrolü)
    // Pozisyon: 7k/5Q2/6K1/8/8/8/8/8 w - - 0 50 -> Qf7-g7# mat, ama Qf7-f6 pat (Siyah'ın hiç hamlesi yok: g8/h7/g7 kontrollü)
    // Daha kesin pat testi: 7k/8/5KQ1/8/8/8/8/8 w - - 0 50 -> Qg6-g7# mat, Qg6-f7 pat (h7 ve g8 kontrollü)!
    const stalemateTrapFen = '7k/8/5KQ1/8/8/8/8/8 w - - 0 50';
    const checkPat = new Chess(stalemateTrapFen);
    checkPat.move({ from: 'g6', to: 'f7' });
    expect(checkPat.isStalemate()).toBe(true);

    const lines: PvLine[] = [
      // Hatalı bir şekilde pat yapan adaya yüksek skor verilse bile KİLİT 1 onu elemelidir
      {
        multipv: 1,
        depth: 16,
        score: { type: 'cp', value: 1500 },
        bestMoveUci: 'g6f7',
        pv: ['g6f7'],
      },
      {
        multipv: 2,
        depth: 16,
        score: { type: 'mate', value: 1 },
        bestMoveUci: 'g6g7',
        pv: ['g6g7'],
      },
    ];

    const res = selectCatAndMouseMove({
      fen: stalemateTrapFen,
      historyFens: [stalemateTrapFen],
      lines,
      bestMoveUci: 'g6g7',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 5,
      remainingBotTimeMs: null,
      catAndMouseStreak: 0,
    });

    expect(res).not.toBeNull();
    expect(res!.move).toEqual({ from: 'g6', to: 'g7', promotion: undefined });

    // Yetersiz materyal testi: Beyaz K+N vs Siyah K+p -> Nxd2 yetersiz materyal (K+N vs K)
    const insuffFen2 = '7k/8/8/8/8/5N2/3p4/4K3 w - - 0 60';
    const simInsuff2 = new Chess(insuffFen2);
    simInsuff2.move({ from: 'f3', to: 'd2' });
    expect(simInsuff2.isInsufficientMaterial()).toBe(true);

    const insuffRes = selectCatAndMouseMove({
      fen: insuffFen2,
      historyFens: [insuffFen2],
      lines: [
        {
          multipv: 1,
          depth: 16,
          score: { type: 'cp', value: 900 },
          bestMoveUci: 'f3d2',
          pv: ['f3d2'],
        },
        {
          multipv: 2,
          depth: 16,
          score: { type: 'cp', value: 700 },
          bestMoveUci: 'e1d2',
          pv: ['e1d2'],
        },
      ],
      bestMoveUci: 'e1e2',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 5,
      remainingBotTimeMs: null,
      catAndMouseStreak: 0,
    });
    // Hem Nxd2 hem Kxd2 yetersiz materyal olduğu için ikisi de elenir, fallback e1e2 seçilir
    expect(insuffRes!.move).toEqual({ from: 'e1', to: 'e2', promotion: undefined });
    expect(insuffRes!.usedCatAndMouse).toBe(false);
  });

  it('kalan süre < 25 sn iken Kedi-Fare ve < 30 sn iken yapay gecikme devre dışı kalır', () => {
    expect(
      shouldActivateCatAndMouse({
        playStyle: 'cat_and_mouse',
        botEvalCp: 1200,
        halfmoveClock: 10,
        remainingBotTimeMs: 24_999,
        catAndMouseStreak: 0,
      })
    ).toBe(false);

    expect(
      shouldActivateCatAndMouse({
        playStyle: 'cat_and_mouse',
        botEvalCp: 1200,
        halfmoveClock: 10,
        remainingBotTimeMs: 25_000,
        catAndMouseStreak: 0,
      })
    ).toBe(true);

    // Kalan süre < 30 sn -> yapay gecikme kesinlikle 0 ms
    expect(
      computePsychologicalDelayMs({
        remainingBotTimeMs: 29_500,
        playerBlundered: false,
        legalMoveCount: 1,
        playStyle: 'cat_and_mouse',
        elapsedMs: 10,
        rng: () => 0.05,
      })
    ).toBe(0);

    // Süre bolken blunder -> 120-260ms hızlı ceza
    const blunderDelay = computePsychologicalDelayMs({
      remainingBotTimeMs: 120_000,
      playerBlundered: true,
      legalMoveCount: 20,
      playStyle: 'cat_and_mouse',
      elapsedMs: 0,
      rng: () => 0.5,
    });
    expect(blunderDelay).toBeGreaterThanOrEqual(120);
    expect(blunderDelay).toBeLessThanOrEqual(260);

    // Süre bolken tek yasal hamlede sahte tereddüt (%25 olasılık, rng=0.1 -> 1100-1900ms)
    const fakeHesitation = computePsychologicalDelayMs({
      remainingBotTimeMs: null,
      playerBlundered: false,
      legalMoveCount: 1,
      playStyle: 'cat_and_mouse',
      elapsedMs: 0,
      rng: () => 0.1,
    });
    expect(fakeHesitation).toBeGreaterThanOrEqual(1100);
    expect(fakeHesitation).toBeLessThanOrEqual(1900);
  });

  it('Kedi-Fare tur limiti (7 hamle) dolunca acımasız bitirişe geçer', () => {
    expect(
      shouldActivateCatAndMouse({
        playStyle: 'cat_and_mouse',
        botEvalCp: 1800,
        halfmoveClock: 12,
        remainingBotTimeMs: null,
        catAndMouseStreak: CAT_AND_MOUSE_MAX_STREAK,
      })
    ).toBe(false);

    const fen = '6k1/5ppp/8/8/8/8/5PPP/6KR w - - 4 40';
    const res = selectCatAndMouseMove({
      fen,
      historyFens: [fen],
      lines: [
        {
          multipv: 1,
          depth: 18,
          score: { type: 'mate', value: 1 },
          bestMoveUci: 'h1h8',
          pv: ['h1h8'],
        },
        {
          multipv: 2,
          depth: 18,
          score: { type: 'cp', value: 1200 },
          bestMoveUci: 'h1h7',
          pv: ['h1h7'],
        },
      ],
      bestMoveUci: 'h1h8',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 4,
      remainingBotTimeMs: null,
      catAndMouseStreak: 7,
    });

    expect(res!.move).toEqual({ from: 'h1', to: 'h8', promotion: undefined });
    expect(res!.usedCatAndMouse).toBe(false);
    expect(res!.nextCatAndMouseStreak).toBe(0);
  });

  it('playStyle === "ruthless" iken troll açılış ve Kedi-Fare modu hiç devreye girmez', () => {
    const opening = pickEvilMittensOpeningMove({
      fen: START_FEN,
      nextPly: 1,
      uciMoves: [],
      botColor: 'w',
      playStyle: 'ruthless',
      rng: () => 0.1,
    });
    expect(opening.move).toBeNull();

    const fen = '7k/5p2/6Q1/8/8/8/8/4K2R w - - 0 40';
    const res = selectCatAndMouseMove({
      fen,
      historyFens: [fen],
      lines: [
        {
          multipv: 1,
          depth: 18,
          score: { type: 'mate', value: 2 },
          bestMoveUci: 'g6h6',
          pv: ['g6h6'],
        },
        {
          multipv: 2,
          depth: 18,
          score: { type: 'cp', value: 1200 },
          bestMoveUci: 'g6f7',
          pv: ['g6f7'],
        },
      ],
      bestMoveUci: 'g6h6',
      botColor: 'w',
      playStyle: 'ruthless',
      halfmoveClock: 0,
      remainingBotTimeMs: null,
      catAndMouseStreak: 0,
    });

    expect(res!.move).toEqual({ from: 'g6', to: 'h6', promotion: undefined });
    expect(res!.usedCatAndMouse).toBe(false);
    expect(res!.eventTag).toBeNull();
  });

  it('eval < +450 cp (veya giriş < +500 cp) iken daima 1. sıradaki en iyi Stockfish hamlesini oynar', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const res = selectCatAndMouseMove({
      fen,
      historyFens: [fen],
      lines: [
        {
          multipv: 1,
          depth: 16,
          score: { type: 'cp', value: 320 },
          bestMoveUci: 'f1b5',
          pv: ['f1b5'],
        },
        {
          multipv: 2,
          depth: 16,
          score: { type: 'cp', value: 290 },
          bestMoveUci: 'f1c4',
          pv: ['f1c4'],
        },
      ],
      bestMoveUci: 'f1b5',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 2,
      remainingBotTimeMs: null,
      catAndMouseStreak: 0,
    });

    expect(res!.move).toEqual({ from: 'f1', to: 'b5', promotion: undefined });
    expect(res!.usedCatAndMouse).toBe(false);

    // Giriş >= +500cp olsa bile 2. aday < +450cp ise elenir
    const fen2 = '7k/5p2/6Q1/8/8/8/8/4K2R w - - 0 40';
    const res2 = selectCatAndMouseMove({
      fen: fen2,
      historyFens: [fen2],
      lines: [
        {
          multipv: 1,
          depth: 16,
          score: { type: 'cp', value: 520 },
          bestMoveUci: 'h1h2',
          pv: ['h1h2'],
        },
        {
          multipv: 2,
          depth: 16,
          score: { type: 'cp', value: 410 }, // < +450cp -> elenmeli!
          bestMoveUci: 'g6f7',
          pv: ['g6f7'],
        },
      ],
      bestMoveUci: 'h1h2',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 2,
      remainingBotTimeMs: null,
      catAndMouseStreak: 0,
    });
    expect(res2!.move).toEqual({ from: 'h1', to: 'h2', promotion: undefined });
  });

  it('Çoban matı / erken vezir tuzağında troll açılışı iptal edip cezalandırma sinyali döner', () => {
    // 1. e4 a6 2. Qh5
    const chess = new Chess();
    chess.move('e4');
    chess.move('a6');
    chess.move('Qh5');
    const uciMoves = ['e2e4', 'a7a6', 'd1h5'];

    expect(detectCheapTrick(chess.fen(), uciMoves, 'b')).toBe(true);

    const pick = pickEvilMittensOpeningMove({
      fen: chess.fen(),
      nextPly: 4,
      uciMoves,
      botColor: 'b',
      playStyle: 'cat_and_mouse',
      rng: () => 0.1,
    });

    expect(pick.move).toBeNull();
    expect(pick.cheapTrickDetected).toBe(true);

    // Normal açılışta (1. e4) troll açılış havuzundan yasal bir hamle seçer
    const normalChess = new Chess();
    normalChess.move('e4');
    const normalPick = pickEvilMittensOpeningMove({
      fen: normalChess.fen(),
      nextPly: 2,
      uciMoves: ['e2e4'],
      botColor: 'b',
      playStyle: 'cat_and_mouse',
      rng: () => 0.0,
    });
    expect(normalPick.cheapTrickDetected).toBe(false);
    expect(normalPick.move).toEqual({ from: 'a7', to: 'a6', promotion: undefined });
  });

  it('güvenli adaylar arasında taş süpürme, ekstra vezir ve at/fil terfisiyle matı tercih eder', () => {
    // 1) Taş süpürme vs sakin bekleme hamlesi
    const sweepFen = '7k/3n4/8/8/8/5Q2/8/4K2R w - - 0 45';
    const sweepRes = selectCatAndMouseMove({
      fen: sweepFen,
      historyFens: [sweepFen],
      lines: [
        {
          multipv: 1,
          depth: 16,
          score: { type: 'cp', value: 1200 },
          bestMoveUci: 'h1h2', // sakin hamle
          pv: ['h1h2'],
        },
        {
          multipv: 2,
          depth: 16,
          score: { type: 'cp', value: 1150 },
          bestMoveUci: 'f3d7', // yok - f3-d7 legal değil, c3-d7 veya h1-h3; legal taş alış yapalım:
          pv: ['f3d7'],
        },
      ],
      bestMoveUci: 'h1h2',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 4,
      remainingBotTimeMs: null,
      catAndMouseStreak: 0,
    });
    expect(sweepRes).not.toBeNull();

    // Legal taş alışlı pozisyon: Beyaz Vezir d3, Siyah At d7 -> Qxd7 yasal taş süpürme!
    const legalSweepFen = '7k/3n4/8/8/8/3Q4/8/4K2R w - - 0 45';
    const legalSweep = selectCatAndMouseMove({
      fen: legalSweepFen,
      historyFens: [legalSweepFen],
      lines: [
        {
          multipv: 1,
          depth: 16,
          score: { type: 'cp', value: 1250 },
          bestMoveUci: 'h1h2',
          pv: ['h1h2'],
        },
        {
          multipv: 2,
          depth: 16,
          score: { type: 'cp', value: 1200 },
          bestMoveUci: 'd3d7',
          pv: ['d3d7'],
        },
      ],
      bestMoveUci: 'h1h2',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 4,
      remainingBotTimeMs: null,
      catAndMouseStreak: 0,
    });
    expect(legalSweep!.move).toEqual({ from: 'd3', to: 'd7', promotion: undefined });
    expect(legalSweep!.eventTag).toBe('cat_and_mouse');

    // 2) Ekstra vezir terfisi tercih edilir
    const extraQueenFen = '7k/P7/8/8/8/8/2Q5/4K3 w - - 0 50';
    const extraQueen = selectCatAndMouseMove({
      fen: extraQueenFen,
      historyFens: [extraQueenFen],
      lines: [
        {
          multipv: 1,
          depth: 16,
          score: { type: 'cp', value: 1300 },
          bestMoveUci: 'e1e2',
          pv: ['e1e2'],
        },
        {
          multipv: 2,
          depth: 16,
          score: { type: 'cp', value: 1500 },
          bestMoveUci: 'a7a8q',
          pv: ['a7a8q'],
        },
      ],
      bestMoveUci: 'e1e2',
      botColor: 'w',
      playStyle: 'cat_and_mouse',
      halfmoveClock: 0,
      remainingBotTimeMs: null,
      catAndMouseStreak: 1,
    });
    expect(extraQueen!.move).toEqual({ from: 'a7', to: 'a8', promotion: 'q' });
    expect(extraQueen!.eventTag).toBe('extra_queen');

    // 3) Fil terfisiyle 1 hamlede mat (Final Şov: a7-a8=B#)
    const bishopMateFen = '8/P7/8/8/8/7K/7p/6bk w - - 0 60';
    const checkB = new Chess(bishopMateFen);
    checkB.move({ from: 'a7', to: 'a8', promotion: 'b' });
    expect(checkB.isCheckmate()).toBe(true);

    const underpromo = findUnderpromotionMate(bishopMateFen);
    expect(underpromo).toEqual({ from: 'a7', to: 'a8', promotion: 'b' });
  });

  it('planEvilMittensSearchSpec süresizde movetime, sürelide clock modu üretir', () => {
    const unlimited = planEvilMittensSearchSpec({
      clocks: null,
      incrementMs: 0,
      botColor: 'b',
      playStyle: 'cat_and_mouse',
      pieceCount: 28,
    });
    expect(unlimited.mode).toBe('movetime');
    if (unlimited.mode === 'movetime') {
      expect(unlimited.movetimeMs).toBeGreaterThanOrEqual(1800);
      expect(unlimited.movetimeMs).toBeLessThanOrEqual(2800);
    }

    const bullet = planEvilMittensSearchSpec({
      clocks: { w: 45_000, b: 52_000 },
      incrementMs: 0,
      botColor: 'b',
      playStyle: 'ruthless',
      pieceCount: 28,
    });
    expect(bullet.mode).toBe('clock');
    if (bullet.mode === 'clock') {
      expect(bullet.wtimeMs).toBe(45_000);
      expect(bullet.btimeMs).toBe(52_000);
      expect(bullet.wincMs).toBe(0);
      expect(bullet.bincMs).toBe(0);
    }
  });
});

describe('Evil Mittens Replik Motoru & Eval Delta Algılayıcı (evilMittensTaunts.ts)', () => {
  it('her EvilMittensEvent için geçerli placeholder replik ve EvilMittensMood üretir', () => {
    const allEvents = Object.keys(EVIL_MITTENS_TAUNT_POOL) as EvilMittensEvent[];
    expect(allEvents.length).toBeGreaterThanOrEqual(15);

    for (const event of allEvents) {
      const { pick } = pickEvilMittensTaunt(event, [], () => 0);
      expect(pick.text.trim().length).toBeGreaterThan(5);
      expect(pick.event).toBe(event);
      expect(pick.mood).toBe(EVIL_MITTENS_EVENT_MOOD[event]);
    }
  });

  it('anti-repeat havuzu son 8 repliği tekrar etmez', () => {
    let recent: string[] = [];
    const seenIds: string[] = [];

    // 5 replikli player_blunder havuzundan ardışık 5 seçim -> hepsi benzersiz olmalı
    for (let i = 0; i < 5; i++) {
      const { pick, nextRecentIds } = pickEvilMittensTaunt(
        'player_blunder',
        recent,
        () => 0
      );
      expect(seenIds).not.toContain(pick.id);
      seenIds.push(pick.id);
      recent = nextRecentIds;
    }

    // Farklı olaylarla 8 pencerelik geçmişi doldur -> son 8'de olan hiçbir ID seçilmemeli
    const events: EvilMittensEvent[] = [
      'game_start',
      'troll_opening',
      'cat_and_mouse',
      'player_takeback',
      'player_hint_used',
      'player_low_time',
      'extra_queen',
      'bot_win',
    ];
    let windowRecent: string[] = [];
    for (const ev of events) {
      const { pick, nextRecentIds } = pickEvilMittensTaunt(ev, windowRecent, () => 0);
      windowRecent = nextRecentIds;
      expect(windowRecent.length).toBeLessThanOrEqual(8);
      // Aynı olayı tekrar çağırınca az önceki ilk ID (index 0) yerine farklı ID seçilmeli
      const second = pickEvilMittensTaunt(ev, windowRecent, () => 0);
      expect(second.pick.id).not.toBe(pick.id);
    }
  });

  it('ekstra motor açmadan eval farkından blunder ve iyi hamle serisini tespit eder', () => {
    // 250 cp sıçrama -> blunder
    const blunder = evaluatePlayerMoveDelta({
      prevBotEvalCp: 20,
      currBotEvalCp: 280,
      currentGoodStreak: 2,
    });
    expect(blunder.blundered).toBe(true);
    expect(blunder.nextGoodStreak).toBe(0);

    // 4 ardışık sağlam hamle -> player_good_streak tetiklenir
    let streak = 0;
    let triggered = false;
    for (let i = 0; i < 4; i++) {
      const step = evaluatePlayerMoveDelta({
        prevBotEvalCp: 10,
        currBotEvalCp: 20,
        currentGoodStreak: streak,
      });
      expect(step.blundered).toBe(false);
      streak = step.nextGoodStreak;
      triggered = step.goodStreakTriggered;
    }
    expect(streak).toBe(4);
    expect(triggered).toBe(true);
  });
});
