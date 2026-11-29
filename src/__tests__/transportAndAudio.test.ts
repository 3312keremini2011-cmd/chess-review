import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  START_FEN,
  applyMove,
  evaluateGameResult,
  movesToPgn,
  pgnToRecordedMoves,
} from '../core/chessRules';
import {
  clearOnlineSession,
  loadOnlineSession,
  saveOnlineSession,
} from '../core/sessionPersistence';
import { resolveMoveSoundTypes } from '../audio/chessSounds';
import {
  SupabaseGameTransport,
  generateRoomCode,
  getSupabaseConfig,
  isSupabaseConfigured,
  isValidRoomCode,
  normalizeRoomCode,
  type TransportConnectionStatus,
} from '../extensions/transport';
import type { MoveAttempt, PieceColor, RecordedMove } from '../types/chess';

interface MockBroadcastEvent {
  event: string;
  payload: Record<string, unknown>;
}

function createMockSupabaseClient() {
  const broadcastListeners = new Map<
    string,
    Array<(msg: { payload: Record<string, unknown> }) => void>
  >();
  const presenceListeners: Array<() => void> = [];
  const sentMessages: MockBroadcastEvent[] = [];
  let presenceState: Record<string, Array<Record<string, unknown>>> = {};
  let subscribeCallback: ((status: string) => void) | null = null;
  let removedChannelCount = 0;

  const mockChannel = {
    on(
      type: string,
      filter: { event: string },
      cb: (arg: { payload: Record<string, unknown> }) => void
    ) {
      if (type === 'broadcast') {
        const list = broadcastListeners.get(filter.event) ?? [];
        list.push(cb);
        broadcastListeners.set(filter.event, list);
      } else if (type === 'presence') {
        presenceListeners.push(() => cb({ payload: {} }));
      }
      return mockChannel;
    },
    subscribe(cb: (status: string) => void) {
      subscribeCallback = cb;
      return mockChannel;
    },
    async track(_payload: Record<string, unknown>) {
      return 'ok';
    },
    presenceState() {
      return presenceState;
    },
    async send(msg: {
      type: string;
      event: string;
      payload: Record<string, unknown>;
    }) {
      sentMessages.push({ event: msg.event, payload: msg.payload });
      return 'ok';
    },
  };

  const client = {
    channel: vi.fn(() => mockChannel),
    removeChannel: vi.fn(async () => {
      removedChannelCount++;
      return 'ok';
    }),
  } as unknown as SupabaseClient;

  return {
    client,
    sentMessages,
    getRemovedChannelCount: () => removedChannelCount,
    triggerSubscribe(status: string) {
      subscribeCallback?.(status);
    },
    emitBroadcast(event: string, payload: Record<string, unknown>) {
      const list = broadcastListeners.get(event) ?? [];
      for (const fn of list) {
        fn({ payload });
      }
    },
    setPresence(next: Record<string, Array<Record<string, unknown>>>) {
      presenceState = next;
      for (const fn of presenceListeners) {
        fn();
      }
    },
  };
}

describe('chessSounds & PGN persistence', () => {
  it('normal, capture, rok, şah ve mat hamleleri için doğru ses türlerini seçer', () => {
    // Normal hamle
    const m1 = applyMove(START_FEN, { from: 'e2', to: 'e4' }, 1)!;
    expect(resolveMoveSoundTypes(m1, { status: 'playing' })).toEqual(['move']);

    // Rok hamlesi
    const castleFen = 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1';
    const castleMove = applyMove(castleFen, { from: 'e1', to: 'g1' }, 1)!;
    expect(resolveMoveSoundTypes(castleMove, { status: 'playing' })).toEqual([
      'castle',
    ]);

    // Taş alma (en passant)
    const epFen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
    const epMove = applyMove(epFen, { from: 'e5', to: 'f6' }, 5)!;
    expect(resolveMoveSoundTypes(epMove, { status: 'playing' })).toEqual([
      'capture',
    ]);

    // Şah çekme (terfi + şah)
    const checkFen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
    const checkMove = applyMove(
      checkFen,
      { from: 'a7', to: 'a8', promotion: 'q' },
      1
    )!;
    expect(resolveMoveSoundTypes(checkMove, { status: 'playing' })).toEqual([
      'move',
      'check',
    ]);

    // Çoban matı (taş alma + oyun sonu)
    const mateBeforeFen =
      'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const mateMove = applyMove(mateBeforeFen, { from: 'h5', to: 'f7' }, 7)!;
    const mateResult = evaluateGameResult(mateMove.fenAfter);
    expect(resolveMoveSoundTypes(mateMove, mateResult)).toEqual([
      'capture',
      'gameEnd',
    ]);
  });

  it('PGN geçmişini dönüştürür ve chess.js ile doğrulayarak geri yükler', () => {
    let fen = START_FEN;
    const recorded: RecordedMove[] = [];
    const sequence: MoveAttempt[] = [
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
      { from: 'g1', to: 'f3' },
      { from: 'b8', to: 'c6' },
    ];
    sequence.forEach((attempt, idx) => {
      const m = applyMove(fen, attempt, idx + 1)!;
      recorded.push(m);
      fen = m.fenAfter;
    });

    const pgn = movesToPgn(recorded);
    expect(pgn).toContain('1. e4 e5 2. Nf3 Nc6');

    const restored = pgnToRecordedMoves(pgn);
    expect(restored).not.toBeNull();
    expect(restored?.map((m) => m.uci)).toEqual(['e2e4', 'e7e5', 'g1f3', 'b8c6']);
    expect(restored?.[restored.length - 1].fenAfter).toBe(fen);

    expect(pgnToRecordedMoves('1. e4 Zz9')).toBeNull();
  });

  it('sessionStorage oturumunu kaydeder, doğrular ve temizler', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };

    saveOnlineSession(
      {
        mode: 'online',
        roomCode: 'K7P3M',
        playerColor: 'w',
        pgn: '1. e4 e5',
        resignedBy: null,
      },
      mockStorage
    );

    expect(loadOnlineSession(mockStorage)).toEqual({
      mode: 'online',
      roomCode: 'K7P3M',
      playerColor: 'w',
      pgn: '1. e4 e5',
      resignedBy: null,
    });

    // Bozuk veri reddedilmeli
    mockStorage.setItem('chess_online_session_v1', '{"roomCode":"BAD"}');
    expect(loadOnlineSession(mockStorage)).toBeNull();

    clearOnlineSession(mockStorage);
    expect(loadOnlineSession(mockStorage)).toBeNull();
  });
});

describe('SupabaseGameTransport', () => {
  it('env değişkenleri eksikse çökmeden null döner ve oda kodlarını doğrular', () => {
    expect(getSupabaseConfig({})).toBeNull();
    expect(isSupabaseConfigured({ VITE_SUPABASE_URL: 'https://x.supabase.co' })).toBe(
      false
    );
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'not-a-url',
        VITE_SUPABASE_ANON_KEY: 'key',
      })
    ).toBe(false);
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'https://demo.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'anon-key',
      })
    ).toBe(true);

    const code = generateRoomCode(5);
    expect(code).toHaveLength(5);
    expect(isValidRoomCode(code)).toBe(true);
    expect(normalizeRoomCode(' k7p-3m ')).toBe('K7P3M');
    expect(isValidRoomCode('1234')).toBe(false);
  });

  it('hamleleri, pes olayını, renk kısıtını ve presence durumunu doğru yönetir', async () => {
    const mock = createMockSupabaseClient();
    const transport = new SupabaseGameTransport({
      roomCode: 'k7p3m',
      playerColor: 'w',
      client: mock.client,
    });

    expect(transport.mode).toBe('online');
    expect(transport.roomCode).toBe('K7P3M');
    expect(transport.getControllableSides()).toEqual(['w']);

    const statuses: TransportConnectionStatus[] = [];
    transport.onStatusChange((s) => statuses.push(s));
    expect(statuses[statuses.length - 1]).toBe('connecting');

    // Abonelik öncesi hamle kuyruğa alınmalı ve SUBSCRIBED olunca gönderilmeli
    await transport.submitMove({ from: 'e2', to: 'e4' });
    expect(mock.sentMessages).toHaveLength(0);

    mock.triggerSubscribe('SUBSCRIBED');
    await Promise.resolve();

    expect(statuses[statuses.length - 1]).toBe('waiting');
    const moveBroadcast = mock.sentMessages.find((m) => m.event === 'move');
    expect(moveBroadcast).toBeDefined();
    expect(moveBroadcast?.payload.from).toBe('e2');
    expect(moveBroadcast?.payload.to).toBe('e4');

    // Rakip (Siyah) odaya katıldığında durum connected olmalı
    mock.setPresence({
      opponent: [{ clientId: 'remote-black', side: 'b' }],
    });
    expect(statuses[statuses.length - 1]).toBe('connected');

    // Uzak hamle dinleyici testi (geçerli hamle alınır, bozuk payload yoksayılır)
    const receivedMoves: MoveAttempt[] = [];
    transport.onRemoteMove((m) => receivedMoves.push(m));
    mock.emitBroadcast('move', {
      senderId: 'remote-black',
      from: 'e7',
      to: 'e5',
    });
    mock.emitBroadcast('move', {
      senderId: 'remote-black',
      from: 'invalid',
      to: 'e5',
    });
    expect(receivedMoves).toEqual([{ from: 'e7', to: 'e5', promotion: undefined }]);

    // Pes etme olayı gönderim ve alım testi
    const receivedResigns: PieceColor[] = [];
    transport.onRemoteResign((side) => receivedResigns.push(side));
    mock.emitBroadcast('resign', { senderId: 'remote-black', side: 'b' });
    expect(receivedResigns).toEqual(['b']);

    await transport.resign('w');
    const resignBroadcast = mock.sentMessages.find((m) => m.event === 'resign');
    expect(resignBroadcast?.payload.side).toBe('w');

    transport.dispose();
    expect(mock.getRemovedChannelCount()).toBe(1);
  });
});
