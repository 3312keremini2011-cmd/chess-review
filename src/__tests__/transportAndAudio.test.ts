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
  SECRET_SUPABASE_KEY_MESSAGE,
  SupabaseGameTransport,
  diagnoseRealtimeFailure,
  formatRealtimeError,
  generateRoomCode,
  getSupabaseConfig,
  getSupabaseConfigError,
  isSecretSupabaseKey,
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

function createMockSupabaseClient(initialOpenChannels: unknown[] = []) {
  const broadcastListeners = new Map<
    string,
    Array<(msg: { payload: Record<string, unknown> }) => void>
  >();
  const presenceListeners: Array<() => void> = [];
  const sentMessages: MockBroadcastEvent[] = [];
  let presenceState: Record<string, Array<Record<string, unknown>>> = {};
  let subscribeCallback: ((status: string, err?: Error) => void) | null = null;
  let lastSubscribeTimeout: number | undefined;
  let removedChannelCount = 0;
  const openChannels: unknown[] = [...initialOpenChannels];

  const createChannelInstance = () => {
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
      subscribe(cb: (status: string, err?: Error) => void, timeout?: number) {
        subscribeCallback = cb;
        lastSubscribeTimeout = timeout;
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
    openChannels.push(mockChannel);
    return mockChannel;
  };

  const client = {
    channel: vi.fn(() => createChannelInstance()),
    getChannels: vi.fn(() => [...openChannels]),
    removeChannel: vi.fn(async (ch: unknown) => {
      removedChannelCount++;
      const idx = openChannels.indexOf(ch);
      if (idx >= 0) openChannels.splice(idx, 1);
      return 'ok';
    }),
  } as unknown as SupabaseClient;

  return {
    client,
    sentMessages,
    getRemovedChannelCount: () => removedChannelCount,
    getLastSubscribeTimeout: () => lastSubscribeTimeout,
    triggerSubscribe(status: string, err?: Error) {
      subscribeCallback?.(status, err);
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

  it('VITE_SUPABASE_URL, ANON_KEY ve PUBLISHABLE_KEY değerlerini trimler, sonundaki / karakterlerini temizler ve URL hatasını Türkçe bildirir', () => {
    const config = getSupabaseConfig({
      VITE_SUPABASE_URL: '  https://demo.supabase.co///  ',
      VITE_SUPABASE_ANON_KEY: '  anon-secret-key  ',
    });
    expect(config).toEqual({
      url: 'https://demo.supabase.co',
      anonKey: 'anon-secret-key',
    });

    const publishableConfig = getSupabaseConfig({
      VITE_SUPABASE_URL: 'https://demo.supabase.co/',
      VITE_SUPABASE_PUBLISHABLE_KEY: '  sb_publishable_demo_key  ',
    });
    expect(publishableConfig).toEqual({
      url: 'https://demo.supabase.co',
      anonKey: 'sb_publishable_demo_key',
    });

    const badUrlErr = getSupabaseConfigError({
      VITE_SUPABASE_URL: 'ftp://demo.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'anon-key',
    });
    expect(badUrlErr).toContain('URL formatı');

    const networkMsg = formatRealtimeError(
      'CHANNEL_ERROR',
      new Error('Network error'),
      'K7P3M'
    );
    expect(networkMsg).not.toBe('Network error');
    expect(networkMsg).toContain('WebSocket');

    const timeoutMsg = formatRealtimeError('TIMED_OUT', undefined, 'K7P3M');
    expect(timeoutMsg).toContain('zaman aşımına');
  });

  it('yeni kanala bağlanmadan önce açık kalan eski kanalları temizler ve TIMED_OUT/CHANNEL_ERROR sonrası otomatik yeniden dener', async () => {
    vi.useFakeTimers();
    try {
      const staleChannel = { topic: 'realtime:chess-room-OLD01' };
      const mock = createMockSupabaseClient([staleChannel]);

      const transport = new SupabaseGameTransport({
        roomCode: 'K7P3M',
        playerColor: 'w',
        client: mock.client,
        maxRetries: 2,
        retryBaseDelayMs: 100,
      });

      // Eski kanal removeChannel ile temizlenip ardından yeni kanal açılmalı
      await vi.advanceTimersByTimeAsync(0);
      expect(mock.getRemovedChannelCount()).toBe(1);
      expect(mock.client.channel).toHaveBeenCalledTimes(1);
      expect(mock.getLastSubscribeTimeout()).toBeGreaterThanOrEqual(20_000);

      const events: Array<{
        status: TransportConnectionStatus;
        error?: string | null;
      }> = [];
      transport.onStatusChange((status, error) => events.push({ status, error }));

      // 1. deneme TIMED_OUT -> otomatik yeniden deneme başlamalı (henüz error değil)
      mock.triggerSubscribe('TIMED_OUT');
      expect(transport.getStatus()).toBe('connecting');
      expect(transport.getLastError()).toContain('yeniden deneniyor (1/2)');

      await vi.advanceTimersByTimeAsync(100);
      expect(mock.client.channel).toHaveBeenCalledTimes(2);

      // 2. deneme CHANNEL_ERROR -> 2. retry başlamalı
      mock.triggerSubscribe('CHANNEL_ERROR', new Error('Network error'));
      expect(transport.getStatus()).toBe('connecting');
      expect(transport.getLastError()).toContain('yeniden deneniyor (2/2)');

      await vi.advanceTimersByTimeAsync(200);
      expect(mock.client.channel).toHaveBeenCalledTimes(3);

      // 3. deneme de başarısız olunca genel 'Network error' yerine net Türkçe mesajla error durumuna geçmeli
      mock.triggerSubscribe('CHANNEL_ERROR', new Error('Network error'));
      expect(transport.getStatus()).toBe('error');
      expect(transport.getLastError()).toContain('WebSocket');
      expect(transport.getLastError()).not.toBe('Network error');

      transport.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('geçici TIMED_OUT sonrasında yeniden denemede SUBSCRIBED olunca başarıyla toparlanır', async () => {
    vi.useFakeTimers();
    try {
      const mock = createMockSupabaseClient();
      const transport = new SupabaseGameTransport({
        roomCode: 'M9Q4R',
        playerColor: 'b',
        client: mock.client,
        maxRetries: 2,
        retryBaseDelayMs: 50,
      });

      mock.triggerSubscribe('TIMED_OUT');
      expect(transport.getStatus()).toBe('connecting');

      await vi.advanceTimersByTimeAsync(50);
      expect(mock.client.channel).toHaveBeenCalledTimes(2);

      mock.triggerSubscribe('SUBSCRIBED');
      await vi.advanceTimersByTimeAsync(0);
      expect(transport.getStatus()).toBe('waiting');
      expect(transport.getLastError()).toBeNull();

      transport.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('sb_secret_ anahtarını engeller, tırnaklı env değerlerini temizler ve PUBLISHABLE_KEY varken gizli ANON_KEY yerine onu seçer', () => {
    expect(isSecretSupabaseKey('sb_secret_abc123')).toBe(true);
    expect(isSecretSupabaseKey('"sb_secret_abc123"')).toBe(true);
    expect(isSecretSupabaseKey('sb_publishable_abc123')).toBe(false);

    // Sadece sb_secret_ verilmişse tarayıcı bağlantısı baştan reddedilmeli
    const secretOnlyEnv = {
      VITE_SUPABASE_URL: 'https://demo.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_secret_exposed_key',
    };
    expect(getSupabaseConfigError(secretOnlyEnv)).toBe(
      SECRET_SUPABASE_KEY_MESSAGE
    );
    expect(getSupabaseConfig(secretOnlyEnv)).toBeNull();
    expect(isSupabaseConfigured(secretOnlyEnv)).toBe(false);

    // Tırnaklı URL ve PUBLISHABLE_KEY temizlenmeli; ANON_KEY sb_secret_ olsa bile PUBLISHABLE_KEY öncelikli olmalı
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const mixedEnv = {
        VITE_SUPABASE_URL: '"https://demo.supabase.co/"',
        VITE_SUPABASE_PUBLISHABLE_KEY: "'sb_publishable_valid_key'",
        VITE_SUPABASE_ANON_KEY: 'sb_secret_old_leaked_key',
      };
      expect(getSupabaseConfigError(mixedEnv)).toBeNull();
      expect(getSupabaseConfig(mixedEnv)).toEqual({
        url: 'https://demo.supabase.co',
        anonKey: 'sb_publishable_valid_key',
      });
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('transport failure hatasını doğru sınıflandırır ve HTTP teşhis probu ile 401/200/500/ağ nedenlerini ayırır', async () => {
    const transportMsg = formatRealtimeError(
      'CHANNEL_ERROR',
      new Error('channel error: transport failure'),
      'RCWW7'
    );
    expect(transportMsg).toContain('WebSocket');
    expect(transportMsg).toContain('RCWW7');

    const config = {
      url: 'https://demo.supabase.co',
      anonKey: 'sb_publishable_demo',
    };

    const auth401 = await diagnoseRealtimeFailure(
      config,
      'RCWW7',
      'CHANNEL_ERROR',
      new Error('channel error: transport failure'),
      undefined,
      vi.fn(async () => new Response('{"message":"Invalid API key"}', { status: 401 })) as unknown as typeof fetch
    );
    expect(auth401).toContain('HTTP 401');

    const secret401 = await diagnoseRealtimeFailure(
      config,
      'RCWW7',
      'CHANNEL_ERROR',
      new Error('channel error: transport failure'),
      undefined,
      vi.fn(async () => new Response('Forbidden use of secret API key in browser', { status: 401 })) as unknown as typeof fetch
    );
    expect(secret401).toBe(SECRET_SUPABASE_KEY_MESSAGE);

    const wsBlocked200 = await diagnoseRealtimeFailure(
      config,
      'RCWW7',
      'CHANNEL_ERROR',
      new Error('channel error: transport failure'),
      undefined,
      vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch
    );
    expect(wsBlocked200).toContain('WebSocket (wss://)');

    const server503 = await diagnoseRealtimeFailure(
      config,
      'RCWW7',
      'CHANNEL_ERROR',
      new Error('channel error: transport failure'),
      undefined,
      vi.fn(async () => new Response('Service Unavailable', { status: 503 })) as unknown as typeof fetch
    );
    expect(server503).toContain('HTTP 503');

    const netErr = await diagnoseRealtimeFailure(
      config,
      'RCWW7',
      'CHANNEL_ERROR',
      new Error('channel error: transport failure'),
      undefined,
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }) as unknown as typeof fetch
    );
    expect(netErr).toContain('erişilemedi');
  });

  it('yeniden deneme beklemesi sırasında eski kanaldan gelen mükerrer CHANNEL_ERROR çağrılarını yoksayar', async () => {
    vi.useFakeTimers();
    try {
      const mock = createMockSupabaseClient();
      const transport = new SupabaseGameTransport({
        roomCode: 'RCWW7',
        playerColor: 'w',
        client: mock.client,
        maxRetries: 2,
        retryBaseDelayMs: 200,
      });

      // İlk hata retry 1/2 başlatır ve eski kanalı hemen ayırır
      mock.triggerSubscribe(
        'CHANNEL_ERROR',
        new Error('channel error: transport failure')
      );
      expect(transport.getStatus()).toBe('connecting');
      expect(transport.getLastError()).toContain('(1/2)');

      // Phoenix iç rejoinTimer'ı bekleme süresinde aynı kanaldan tekrar hata fırlatsa bile sayaç artmamalı
      mock.triggerSubscribe(
        'CHANNEL_ERROR',
        new Error('channel error: transport failure')
      );
      mock.triggerSubscribe(
        'CHANNEL_ERROR',
        new Error('channel error: transport failure')
      );
      expect(transport.getStatus()).toBe('connecting');
      expect(transport.getLastError()).toContain('(1/2)');

      await vi.advanceTimersByTimeAsync(200);
      expect(mock.client.channel).toHaveBeenCalledTimes(2);

      mock.triggerSubscribe('SUBSCRIBED');
      await vi.advanceTimersByTimeAsync(0);
      expect(transport.getStatus()).toBe('waiting');

      transport.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
