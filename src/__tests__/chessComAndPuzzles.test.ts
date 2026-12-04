import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CHESS_PUZZLES } from '../data/puzzles';
import { applyMove, parseUci } from '../core/chessRules';
import {
  ChessComApiError,
  clearChessComApiCache,
  extractCountryCode,
  fetchChessComArchives,
  fetchChessComMonthGames,
  fetchChessComProfile,
  fetchChessComStats,
  getChessComGameOutcome,
  parseArchiveEntry,
} from '../services/chessComApi';
import {
  SupabaseGameTransport,
  type OnlineChatMessage,
  type OnlinePlayerPresence,
} from '../extensions/transport';

describe('Taktik Bulmacalar (CHESS_PUZZLES) 100% Kural Doğrulaması', () => {
  it('16 bulmacanın tamamı geçerli FEN, yasal çözüm hamleleri ve beklenen mat sonuçlarına sahiptir', () => {
    expect(CHESS_PUZZLES.length).toBeGreaterThanOrEqual(16);

    for (const pz of CHESS_PUZZLES) {
      let fen = pz.fen;
      expect(() => new Chess(fen)).not.toThrow();
      expect(pz.solutionUci.length).toBeGreaterThan(0);

      for (let i = 0; i < pz.solutionUci.length; i++) {
        const parsed = parseUci(pz.solutionUci[i]);
        expect(parsed, `Bulmaca ${pz.id} hamle ${i}`).not.toBeNull();
        const rec = applyMove(fen, parsed!, i + 1);
        expect(
          rec,
          `Bulmaca ${pz.id} (${pz.title}) adım ${i}: ${pz.solutionUci[i]} yasal olmalı`
        ).not.toBeNull();
        fen = rec!.fenAfter;
      }

      if (pz.expectsCheckmate) {
        const finalChess = new Chess(fen);
        expect(
          finalChess.isCheckmate(),
          `Bulmaca ${pz.id} (${pz.title}) şah mat ile bitmeli`
        ).toBe(true);
      }
    }
  });
});

describe('Chess.com Public API İstemcisi', () => {
  beforeEach(() => {
    clearChessComApiCache();
  });

  it('profil, istatistik, arşiv ve aylık maçları doğru ayrıştırır', async () => {
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith('/player/hikaru')) {
        return new Response(
          JSON.stringify({
            username: 'hikaru',
            name: 'Hikaru Nakamura',
            title: 'GM',
            country: 'https://api.chess.com/pub/country/US',
            followers: 1200000,
            joined: 1388966400,
            last_online: 1700000000,
            league: 'Legend',
            url: 'https://www.chess.com/member/hikaru',
          }),
          { status: 200 }
        );
      }
      if (u.endsWith('/player/hikaru/stats')) {
        return new Response(
          JSON.stringify({
            chess_blitz: {
              last: { rating: 3310 },
              best: { rating: 3350 },
              record: { win: 5000, loss: 800, draw: 400 },
            },
            tactics: { highest: { rating: 3700 } },
          }),
          { status: 200 }
        );
      }
      if (u.endsWith('/player/hikaru/games/archives')) {
        return new Response(
          JSON.stringify({
            archives: [
              'https://api.chess.com/pub/player/hikaru/games/2026/01',
              'https://api.chess.com/pub/player/hikaru/games/2026/02',
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          games: [
            {
              url: 'https://www.chess.com/game/live/1',
              pgn: '1. e4 e5 2. Nf3 Nc6 1-0',
              time_control: '180',
              time_class: 'blitz',
              end_time: 1739500000,
              rated: true,
              rules: 'chess',
              white: { username: 'hikaru', rating: 3310, result: 'win' },
              black: { username: 'opponent', rating: 3100, result: 'resigned' },
              accuracies: { white: 94.2, black: 81.5 },
            },
          ],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const profile = await fetchChessComProfile('Hikaru', undefined, mockFetch);
    expect(profile.title).toBe('GM');
    expect(profile.countryCode).toBe('US');
    expect(extractCountryCode('https://api.chess.com/pub/country/tr')).toBe('TR');

    const stats = await fetchChessComStats('hikaru', undefined, mockFetch);
    expect(stats.blitz?.current).toBe(3310);
    expect(stats.puzzleHighest).toBe(3700);

    const archives = await fetchChessComArchives('hikaru', undefined, mockFetch);
    expect(archives).toHaveLength(2);
    expect(archives[0].label).toBe('Şubat 2026'); // En yeni ay ilk sırada
    expect(parseArchiveEntry(archives[1].url).month).toBe(1);

    const games = await fetchChessComMonthGames(
      archives[0].url,
      undefined,
      mockFetch
    );
    expect(games).toHaveLength(1);
    const outcome = getChessComGameOutcome(games[0], 'hikaru');
    expect(outcome.userColor).toBe('w');
    expect(outcome.outcome).toBe('win');
  });

  it('404 kullanıcı bulunamadı hatasını Türkçe ChessComApiError olarak fırlatır', async () => {
    const notFoundFetch = vi.fn(
      async () => new Response('Not Found', { status: 404 })
    ) as unknown as typeof fetch;

    await expect(
      fetchChessComProfile('olmayan_oyuncu_xyz', undefined, notFoundFetch)
    ).rejects.toThrow(ChessComApiError);
  });
});

describe('SupabaseGameTransport Online ELO Presence, Beraberlik, Rövanş & Sohbet', () => {
  it('rakip profil/ELO bilgisini Presence üzerinden alır ve beraberlik/sohbet mesajlarını iletir', async () => {
    const broadcastListeners = new Map<
      string,
      Array<(msg: { payload: Record<string, unknown> }) => void>
    >();
    const presenceListeners: Array<() => void> = [];
    const sent: Array<{ event: string; payload: Record<string, unknown> }> = [];
    let presenceState: Record<string, Array<Record<string, unknown>>> = {};
    let subCb: ((status: string) => void) | null = null;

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
        subCb = cb;
        return mockChannel;
      },
      async track() {
        return 'ok';
      },
      presenceState() {
        return presenceState;
      },
      async send(msg: { event: string; payload: Record<string, unknown> }) {
        sent.push(msg);
        return 'ok';
      },
    };

    const client = {
      channel: () => mockChannel,
      getChannels: () => [],
      removeChannel: async () => 'ok',
    } as unknown as SupabaseClient;

    const transport = new SupabaseGameTransport({
      roomCode: 'AB12C',
      playerColor: 'w',
      playerProfile: {
        username: 'Kerem',
        elo: 1350,
        timeControlId: '5+0',
        rated: true,
      },
      client,
    });

    const seenProfiles: Array<OnlinePlayerPresence | null> = [];
    const receivedChat: OnlineChatMessage[] = [];
    let drawOffered = false;

    transport.onOpponentProfile((p) => seenProfiles.push(p));
    transport.onDrawOffer(() => {
      drawOffered = true;
    });
    transport.onChatMessage((m) => receivedChat.push(m));

    const triggerSubscribe = (status: string) => {
      subCb?.(status);
    };
    triggerSubscribe('SUBSCRIBED');
    presenceState = {
      opp: [
        {
          clientId: 'remote-1',
          side: 'b',
          username: 'RakipPro',
          elo: 1420,
          timeControlId: '5+0',
          rated: true,
        },
      ],
    };
    presenceListeners.forEach((fn) => fn());

    expect(seenProfiles[seenProfiles.length - 1]).toEqual({
      username: 'RakipPro',
      elo: 1420,
      timeControlId: '5+0',
      rated: true,
    });

    broadcastListeners.get('draw_offer')?.forEach((fn) =>
      fn({ payload: { side: 'b', senderId: 'remote-1' } })
    );
    expect(drawOffered).toBe(true);

    broadcastListeners.get('chat')?.forEach((fn) =>
      fn({
        payload: {
          id: 'c1',
          senderId: 'remote-1',
          senderName: 'RakipPro',
          side: 'b',
          text: 'İyi oyunlar!',
          timestamp: 123,
        },
      })
    );
    expect(receivedChat).toHaveLength(1);
    expect(receivedChat[0].text).toBe('İyi oyunlar!');

    await transport.sendChatMessage('Kerem', 'Teşekkürler!');
    expect(sent.some((m) => m.event === 'chat')).toBe(true);

    transport.dispose();
  });
});
