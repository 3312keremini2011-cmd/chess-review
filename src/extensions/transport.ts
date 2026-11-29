import {
  createClient,
  type RealtimeChannel,
  type SupabaseClient,
} from '@supabase/supabase-js';
import type { Square } from 'chess.js';
import type {
  MoveAttempt,
  PieceColor,
  PromotionPiece,
} from '../types/chess';

/**
 * Online Multiplayer (Supabase Realtime / WebSocket / WebRTC) ve yerel oyun için
 * hamle iletim soyutlaması. Yerel modda her iki taraf da aynı ekrandan yönetilir.
 */
export interface GameTransport {
  readonly mode: 'local' | 'online';
  getControllableSides(): PieceColor[];
  submitMove(move: MoveAttempt): Promise<boolean> | boolean;
  resign(side: PieceColor): Promise<void> | void;
  onRemoteMove(handler: (move: MoveAttempt) => void): () => void;
  onRemoteResign(handler: (side: PieceColor) => void): () => void;
  dispose?(): void;
}

export type TransportConnectionStatus =
  | 'local'
  | 'connecting'
  | 'waiting'
  | 'connected'
  | 'error'
  | 'disconnected';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface RemoteSyncPayload {
  pgn: string;
  resignedBy: PieceColor | null;
}

export interface SupabaseTransportOptions {
  roomCode: string;
  playerColor: PieceColor;
  client?: SupabaseClient;
  env?: Record<string, string | undefined>;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SQUARE_PATTERN = /^[a-h][1-8]$/;
const VALID_PROMOTIONS: ReadonlySet<string> = new Set(['q', 'r', 'b', 'n']);

let cachedClient: { key: string; client: SupabaseClient } | null = null;

export function getSupabaseConfig(
  env?: Record<string, string | undefined>
): SupabaseConfig | null {
  const source =
    env ??
    (typeof import.meta !== 'undefined'
      ? (import.meta.env as Record<string, string | undefined> | undefined)
      : undefined);

  const url = source?.VITE_SUPABASE_URL?.trim() ?? '';
  const anonKey = source?.VITE_SUPABASE_ANON_KEY?.trim() ?? '';

  if (!url || !anonKey) return null;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
  } catch {
    return null;
  }

  return { url, anonKey };
}

export function isSupabaseConfigured(
  env?: Record<string, string | undefined>
): boolean {
  return getSupabaseConfig(env) !== null;
}

function getSharedSupabaseClient(config: SupabaseConfig): SupabaseClient {
  const cacheKey = `${config.url}::${config.anonKey}`;
  if (cachedClient && cachedClient.key === cacheKey) {
    return cachedClient.client;
  }

  const client = createClient(config.url, config.anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  });

  cachedClient = { key: cacheKey, client };
  return client;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function isValidRoomCode(code: string): boolean {
  return /^[A-Z0-9]{5}$/.test(code);
}

export function generateRoomCode(length = 5): string {
  const chars: string[] = [];
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      chars.push(ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length]);
    }
    return chars.join('');
  }

  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * ROOM_CODE_ALPHABET.length);
    chars.push(ROOM_CODE_ALPHABET[idx]);
  }
  return chars.join('');
}

function createClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function parseRemoteMovePayload(raw: unknown): {
  senderId?: string;
  move: MoveAttempt;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const from = typeof data.from === 'string' ? data.from : '';
  const to = typeof data.to === 'string' ? data.to : '';

  if (!SQUARE_PATTERN.test(from) || !SQUARE_PATTERN.test(to)) {
    return null;
  }

  let promotion: PromotionPiece | undefined;
  if (data.promotion !== undefined && data.promotion !== null) {
    if (typeof data.promotion !== 'string' || !VALID_PROMOTIONS.has(data.promotion)) {
      return null;
    }
    promotion = data.promotion as PromotionPiece;
  }

  return {
    senderId: typeof data.senderId === 'string' ? data.senderId : undefined,
    move: {
      from: from as Square,
      to: to as Square,
      promotion,
    },
  };
}

function parseRemoteResignPayload(raw: unknown): {
  senderId?: string;
  side: PieceColor;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  if (data.side !== 'w' && data.side !== 'b') return null;
  return {
    senderId: typeof data.senderId === 'string' ? data.senderId : undefined,
    side: data.side,
  };
}

function parseRemoteSyncPayload(raw: unknown): {
  senderId?: string;
  state: RemoteSyncPayload;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  if (typeof data.pgn !== 'string') return null;
  const resignedBy =
    data.resignedBy === 'w' || data.resignedBy === 'b' ? data.resignedBy : null;
  return {
    senderId: typeof data.senderId === 'string' ? data.senderId : undefined,
    state: {
      pgn: data.pgn,
      resignedBy,
    },
  };
}

export class LocalPassAndPlayTransport implements GameTransport {
  readonly mode = 'local' as const;

  getControllableSides(): PieceColor[] {
    return ['w', 'b'];
  }

  submitMove(_move: MoveAttempt): boolean {
    return true;
  }

  resign(_side: PieceColor): void {
    // Yerel modda uzak sunucuya bildirim gerekmez.
  }

  onRemoteMove(_handler: (move: MoveAttempt) => void): () => void {
    return () => {};
  }

  onRemoteResign(_handler: (side: PieceColor) => void): () => void {
    return () => {};
  }
}

export class SupabaseGameTransport implements GameTransport {
  readonly mode = 'online' as const;
  readonly roomCode: string;
  readonly playerColor: PieceColor;

  private readonly client: SupabaseClient;
  private readonly channel: RealtimeChannel;
  private readonly clientId: string;

  private status: TransportConnectionStatus = 'connecting';
  private subscribed = false;
  private disposed = false;

  private readonly moveHandlers = new Set<(move: MoveAttempt) => void>();
  private readonly resignHandlers = new Set<(side: PieceColor) => void>();
  private readonly statusHandlers = new Set<
    (status: TransportConnectionStatus) => void
  >();
  private readonly syncRequestHandlers = new Set<() => void>();
  private readonly syncStateHandlers = new Set<
    (state: RemoteSyncPayload) => void
  >();
  private readonly pendingBroadcasts: Array<{
    event: string;
    payload: Record<string, unknown>;
  }> = [];

  constructor(options: SupabaseTransportOptions) {
    const normalized = normalizeRoomCode(options.roomCode);
    if (!isValidRoomCode(normalized)) {
      throw new Error('Geçersiz oda kodu. 5 haneli bir kod gereklidir.');
    }

    this.roomCode = normalized;
    this.playerColor = options.playerColor;
    this.clientId = createClientId();

    if (options.client) {
      this.client = options.client;
    } else {
      const config = getSupabaseConfig(options.env);
      if (!config) {
        throw new Error(
          'Supabase yapılandırması eksik (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).'
        );
      }
      this.client = getSharedSupabaseClient(config);
    }

    this.channel = this.client.channel(`chess-room-${this.roomCode}`, {
      config: {
        broadcast: { self: false, ack: true },
        presence: { key: this.clientId },
      },
    });

    this.attachListeners();
  }

  private setStatus(next: TransportConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const handler of this.statusHandlers) {
      handler(next);
    }
  }

  getStatus(): TransportConnectionStatus {
    return this.status;
  }

  private evaluatePresence(): void {
    if (this.disposed || !this.subscribed) return;
    const opponentColor: PieceColor = this.playerColor === 'w' ? 'b' : 'w';
    const presenceState = this.channel.presenceState<Record<string, unknown>>();
    let opponentPresent = false;

    for (const entries of Object.values(presenceState)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (
          entry &&
          entry.side === opponentColor &&
          entry.clientId !== this.clientId
        ) {
          opponentPresent = true;
          break;
        }
      }
      if (opponentPresent) break;
    }

    this.setStatus(opponentPresent ? 'connected' : 'waiting');
  }

  private attachListeners(): void {
    this.channel
      .on('broadcast', { event: 'move' }, ({ payload }) => {
        if (this.disposed) return;
        const parsed = parseRemoteMovePayload(payload);
        if (!parsed || parsed.senderId === this.clientId) return;
        for (const handler of this.moveHandlers) {
          handler(parsed.move);
        }
      })
      .on('broadcast', { event: 'resign' }, ({ payload }) => {
        if (this.disposed) return;
        const parsed = parseRemoteResignPayload(payload);
        if (!parsed || parsed.senderId === this.clientId) return;
        for (const handler of this.resignHandlers) {
          handler(parsed.side);
        }
      })
      .on('broadcast', { event: 'sync_request' }, ({ payload }) => {
        if (this.disposed) return;
        const senderId =
          payload && typeof payload === 'object'
            ? (payload as Record<string, unknown>).senderId
            : undefined;
        if (senderId === this.clientId) return;
        for (const handler of this.syncRequestHandlers) {
          handler();
        }
      })
      .on('broadcast', { event: 'sync_state' }, ({ payload }) => {
        if (this.disposed) return;
        const parsed = parseRemoteSyncPayload(payload);
        if (!parsed || parsed.senderId === this.clientId) return;
        for (const handler of this.syncStateHandlers) {
          handler(parsed.state);
        }
      })
      .on('presence', { event: 'sync' }, () => {
        this.evaluatePresence();
      })
      .on('presence', { event: 'join' }, () => {
        this.evaluatePresence();
      })
      .on('presence', { event: 'leave' }, () => {
        this.evaluatePresence();
      })
      .subscribe((channelStatus) => {
        if (this.disposed) return;

        if (channelStatus === 'SUBSCRIBED') {
          this.subscribed = true;
          this.setStatus('waiting');
          void this.channel
            .track({
              clientId: this.clientId,
              side: this.playerColor,
            })
            .catch(() => {});
          this.evaluatePresence();
          void this.flushPendingBroadcasts();
          void this.requestSync();
        } else if (
          channelStatus === 'CHANNEL_ERROR' ||
          channelStatus === 'TIMED_OUT'
        ) {
          this.subscribed = false;
          this.setStatus('error');
        } else if (channelStatus === 'CLOSED') {
          this.subscribed = false;
          this.setStatus('disconnected');
        }
      });
  }

  private async sendBroadcast(
    event: string,
    payload: Record<string, unknown>
  ): Promise<boolean> {
    if (this.disposed) return false;

    const fullPayload = {
      ...payload,
      senderId: this.clientId,
    };

    if (!this.subscribed) {
      this.pendingBroadcasts.push({ event, payload: fullPayload });
      return true;
    }

    try {
      const response = await this.channel.send({
        type: 'broadcast',
        event,
        payload: fullPayload,
      });
      return response === 'ok';
    } catch {
      return false;
    }
  }

  private async flushPendingBroadcasts(): Promise<void> {
    if (!this.subscribed || this.disposed) return;
    while (this.pendingBroadcasts.length > 0 && this.subscribed && !this.disposed) {
      const next = this.pendingBroadcasts.shift();
      if (!next) break;
      try {
        await this.channel.send({
          type: 'broadcast',
          event: next.event,
          payload: next.payload,
        });
      } catch {
        // ignore transient errors
      }
    }
  }

  getControllableSides(): PieceColor[] {
    return [this.playerColor];
  }

  async submitMove(move: MoveAttempt): Promise<boolean> {
    return this.sendBroadcast('move', {
      from: move.from,
      to: move.to,
      promotion: move.promotion,
    });
  }

  async resign(side: PieceColor): Promise<void> {
    await this.sendBroadcast('resign', { side });
  }

  async requestSync(): Promise<void> {
    await this.sendBroadcast('sync_request', {});
  }

  async sendSyncState(state: RemoteSyncPayload): Promise<void> {
    await this.sendBroadcast('sync_state', {
      pgn: state.pgn,
      resignedBy: state.resignedBy,
    });
  }

  onRemoteMove(handler: (move: MoveAttempt) => void): () => void {
    this.moveHandlers.add(handler);
    return () => {
      this.moveHandlers.delete(handler);
    };
  }

  onRemoteResign(handler: (side: PieceColor) => void): () => void {
    this.resignHandlers.add(handler);
    return () => {
      this.resignHandlers.delete(handler);
    };
  }

  onStatusChange(
    handler: (status: TransportConnectionStatus) => void
  ): () => void {
    this.statusHandlers.add(handler);
    handler(this.status);
    return () => {
      this.statusHandlers.delete(handler);
    };
  }

  onSyncRequest(handler: () => void): () => void {
    this.syncRequestHandlers.add(handler);
    return () => {
      this.syncRequestHandlers.delete(handler);
    };
  }

  onSyncState(handler: (state: RemoteSyncPayload) => void): () => void {
    this.syncStateHandlers.add(handler);
    return () => {
      this.syncStateHandlers.delete(handler);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.subscribed = false;
    this.pendingBroadcasts.length = 0;
    this.moveHandlers.clear();
    this.resignHandlers.clear();
    this.statusHandlers.clear();
    this.syncRequestHandlers.clear();
    this.syncStateHandlers.clear();
    void this.client.removeChannel(this.channel);
  }
}

export const defaultTransport: GameTransport = new LocalPassAndPlayTransport();
