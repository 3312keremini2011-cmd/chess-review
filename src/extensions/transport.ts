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
  TimeControlId,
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

export interface OnlinePlayerPresence {
  username: string;
  elo: number;
  timeControlId?: TimeControlId;
  rated?: boolean;
}

export interface OnlineChatMessage {
  id: string;
  senderName: string;
  side: PieceColor;
  text: string;
  timestamp: number;
}

export interface SupabaseTransportOptions {
  roomCode: string;
  playerColor: PieceColor;
  playerProfile?: OnlinePlayerPresence;
  client?: SupabaseClient;
  env?: Record<string, string | undefined>;
  subscribeTimeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SQUARE_PATTERN = /^[a-h][1-8]$/;
const VALID_PROMOTIONS: ReadonlySet<string> = new Set(['q', 'r', 'b', 'n']);

export const DEFAULT_SUBSCRIBE_TIMEOUT_MS = 25_000;
export const DEFAULT_MAX_RETRIES = 3;
export const DEFAULT_RETRY_BASE_DELAY_MS = 1_500;
const STALE_CHANNEL_REMOVE_TIMEOUT_MS = 2_000;
const DIAGNOSTIC_PROBE_TIMEOUT_MS = 5_000;

export const MISSING_SUPABASE_ENV_MESSAGE =
  'Online mod için .env dosyasına VITE_SUPABASE_URL ve VITE_SUPABASE_PUBLISHABLE_KEY (veya VITE_SUPABASE_ANON_KEY) ekleyin. Yerel mod aktif.';

export const INVALID_SUPABASE_URL_MESSAGE =
  'Geçersiz Supabase URL formatı. VITE_SUPABASE_URL değeri "https://<proje>.supabase.co" biçiminde olmalıdır.';

export const SECRET_SUPABASE_KEY_MESSAGE =
  'Güvenlik hatası: Tarayıcıda "sb_secret_..." gizli anahtarı kullanılamaz (Supabase bunu HTTP 401 ile reddeder). Netlify/.env ayarlarında yalnızca "sb_publishable_..." (veya legacy anon) anahtarını kullanın ve açığa çıkan gizli anahtarı Supabase panelinden yenileyin.';

let cachedClient: { key: string; client: SupabaseClient } | null = null;
let warnedLeakedAnonSecret = false;

function cleanEnvValue(raw?: string): string {
  const trimmed = raw?.trim() ?? '';
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function isSecretSupabaseKey(key: string): boolean {
  return /^sb_secret_/i.test(cleanEnvValue(key));
}

function resolveEnvSource(
  env?: Record<string, string | undefined>
): Record<string, string | undefined> | undefined {
  return (
    env ??
    (typeof import.meta !== 'undefined'
      ? (import.meta.env as Record<string, string | undefined> | undefined)
      : undefined)
  );
}

function readSupabaseKey(
  source?: Record<string, string | undefined>
): string {
  const publishable = cleanEnvValue(source?.VITE_SUPABASE_PUBLISHABLE_KEY);
  const anon = cleanEnvValue(source?.VITE_SUPABASE_ANON_KEY);

  if (publishable && !isSecretSupabaseKey(publishable)) {
    if (anon && isSecretSupabaseKey(anon) && !warnedLeakedAnonSecret) {
      warnedLeakedAnonSecret = true;
      console.warn(
        '[SupabaseGameTransport] VITE_SUPABASE_ANON_KEY içinde "sb_secret_..." gizli anahtarı tespit edildi. ' +
          'Bağlantı için VITE_SUPABASE_PUBLISHABLE_KEY kullanılıyor, ancak gizli anahtarı dağıtım ortamından hemen silip Supabase panelinden yenileyin.'
      );
    }
    return publishable;
  }

  return publishable || anon;
}

export function getSupabaseConfigError(
  env?: Record<string, string | undefined>
): string | null {
  const source = resolveEnvSource(env);
  const rawUrl = cleanEnvValue(source?.VITE_SUPABASE_URL);
  const anonKey = readSupabaseKey(source);

  if (!rawUrl || !anonKey) {
    return MISSING_SUPABASE_ENV_MESSAGE;
  }

  if (isSecretSupabaseKey(anonKey)) {
    return SECRET_SUPABASE_KEY_MESSAGE;
  }

  const cleanedUrl = rawUrl.replace(/\/+$/, '');
  if (!cleanedUrl || /\s/.test(cleanedUrl)) {
    return INVALID_SUPABASE_URL_MESSAGE;
  }

  try {
    const parsed = new URL(cleanedUrl);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      !parsed.hostname
    ) {
      return INVALID_SUPABASE_URL_MESSAGE;
    }
  } catch {
    return INVALID_SUPABASE_URL_MESSAGE;
  }

  return null;
}

export function getSupabaseConfig(
  env?: Record<string, string | undefined>
): SupabaseConfig | null {
  if (getSupabaseConfigError(env) !== null) {
    return null;
  }

  const source = resolveEnvSource(env);
  const url = cleanEnvValue(source?.VITE_SUPABASE_URL).replace(/\/+$/, '');
  const anonKey = readSupabaseKey(source);

  return { url, anonKey };
}

export function isSupabaseConfigured(
  env?: Record<string, string | undefined>
): boolean {
  return getSupabaseConfig(env) !== null;
}

export function formatRealtimeError(
  channelStatus: string,
  err: Error | undefined,
  roomCode: string
): string {
  const rawMessage = err?.message?.trim() ?? '';
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('sb_secret_') ||
    lower.includes('secret api key') ||
    lower.includes('forbidden use of secret')
  ) {
    return SECRET_SUPABASE_KEY_MESSAGE;
  }

  if (
    lower.includes('invalid url') ||
    lower.includes('failed to construct') ||
    lower.includes('err_invalid_url') ||
    lower.includes('protocol')
  ) {
    return INVALID_SUPABASE_URL_MESSAGE;
  }

  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('unauthorized') ||
    lower.includes('http authentication failed') ||
    lower.includes('invalid api key') ||
    lower.includes('jwt') ||
    lower.includes('apikey')
  ) {
    return 'Supabase kimlik doğrulaması reddedildi. VITE_SUPABASE_PUBLISHABLE_KEY / VITE_SUPABASE_ANON_KEY değerinin geçerli bir Publishable/Anon anahtarı olduğunu ve boşluk/tırnak içermediğini kontrol edin.';
  }

  if (
    channelStatus === 'TIMED_OUT' ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return `Oda bağlantısı zaman aşımına uğradı (oda: ${roomCode}). İnternet bağlantınızı veya Supabase Realtime servisinin aktif olduğunu kontrol edin.`;
  }

  if (
    lower.includes('websocket') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('socket') ||
    lower.includes('transport failure') ||
    lower.includes('connection lost') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('offline')
  ) {
    return `WebSocket bağlantısı kurulamadı (oda: ${roomCode}). API anahtarını (Publishable/Anon), VITE_SUPABASE_URL adresini veya tarayıcı gizlilik/ağ engelleyicilerini kontrol edin.`;
  }

  return `Realtime oda kanalına bağlanılamadı (oda: ${roomCode}). WebSocket bağlantısını ve Supabase Realtime proje ayarlarını kontrol edin.`;
}

export async function diagnoseRealtimeFailure(
  config: SupabaseConfig,
  roomCode: string,
  channelStatus: string,
  err: Error | undefined,
  parentSignal?: AbortSignal,
  fetchImpl: typeof fetch | undefined = typeof fetch === 'function'
    ? fetch
    : undefined
): Promise<string> {
  const fallback = formatRealtimeError(channelStatus, err, roomCode);
  if (!fetchImpl) return fallback;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return `İnternet bağlantısı çevrimdışı görünüyor (oda: ${roomCode}). Bağlantınızı kontrol edip tekrar deneyin.`;
  }

  let signal: AbortSignal | undefined = parentSignal;
  if (
    typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.timeout === 'function'
  ) {
    const timeoutSignal = AbortSignal.timeout(DIAGNOSTIC_PROBE_TIMEOUT_MS);
    signal =
      parentSignal && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([parentSignal, timeoutSignal])
        : timeoutSignal;
  }

  try {
    const response = await fetchImpl(`${config.url}/auth/v1/settings`, {
      method: 'GET',
      headers: { apikey: config.anonKey },
      signal,
    });

    if (response.status === 401 || response.status === 403) {
      let bodyText = '';
      try {
        bodyText = (await response.text()).toLowerCase();
      } catch {
        // yanıt gövdesi okunamadı
      }
      if (bodyText.includes('secret')) {
        return SECRET_SUPABASE_KEY_MESSAGE;
      }
      return `Supabase kimlik doğrulaması reddedildi (HTTP ${response.status}, oda: ${roomCode}). Dağıtım veya .env içindeki VITE_SUPABASE_PUBLISHABLE_KEY / VITE_SUPABASE_ANON_KEY anahtarının geçerli bir Publishable/Anon anahtarı olduğunu doğrulayın.`;
    }

    if (response.status === 404 || response.status >= 500) {
      return `Supabase sunucusu HTTP ${response.status} yanıtı verdi (oda: ${roomCode}). VITE_SUPABASE_URL adresini ve Supabase projesinin aktif olduğunu kontrol edin.`;
    }

    if (response.ok) {
      return `Supabase API erişilebilir ancak WebSocket (wss://) bağlantısı kurulamadı (oda: ${roomCode}). Tarayıcı gizlilik kalkanı, eklentiler, VPN veya ağ güvenlik duvarı WebSocket bağlantısını engelliyor olabilir.`;
    }
  } catch (probeErr) {
    if (
      probeErr instanceof DOMException &&
      (probeErr.name === 'AbortError' || probeErr.name === 'TimeoutError')
    ) {
      return fallback;
    }
    return `Supabase sunucusuna erişilemedi (oda: ${roomCode}). İnternet bağlantınızı, VITE_SUPABASE_URL adresini veya tarayıcı engelleyicilerini kontrol edin.`;
  }

  return fallback;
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
      timeout: DEFAULT_SUBSCRIBE_TIMEOUT_MS,
      heartbeatIntervalMs: 15_000,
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
  private readonly config: SupabaseConfig | null;
  private readonly clientId: string;
  private readonly playerProfile?: OnlinePlayerPresence;
  private readonly subscribeTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly disposeController = new AbortController();

  private channel: RealtimeChannel | null = null;
  private status: TransportConnectionStatus = 'connecting';
  private lastError: string | null = null;
  private opponentProfile: OnlinePlayerPresence | null = null;
  private subscribed = false;
  private disposed = false;
  private retryCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly moveHandlers = new Set<(move: MoveAttempt) => void>();
  private readonly resignHandlers = new Set<(side: PieceColor) => void>();
  private readonly statusHandlers = new Set<
    (status: TransportConnectionStatus, errorMessage?: string | null) => void
  >();
  private readonly syncRequestHandlers = new Set<() => void>();
  private readonly syncStateHandlers = new Set<
    (state: RemoteSyncPayload) => void
  >();
  private readonly opponentProfileHandlers = new Set<
    (profile: OnlinePlayerPresence | null) => void
  >();
  private readonly drawOfferHandlers = new Set<(fromSide: PieceColor) => void>();
  private readonly drawResponseHandlers = new Set<(accepted: boolean) => void>();
  private readonly rematchOfferHandlers = new Set<(fromSide: PieceColor) => void>();
  private readonly rematchAcceptHandlers = new Set<() => void>();
  private readonly timeoutHandlers = new Set<(loser: PieceColor) => void>();
  private readonly chatHandlers = new Set<(msg: OnlineChatMessage) => void>();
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
    this.playerProfile = options.playerProfile;
    this.clientId = createClientId();
    this.subscribeTimeoutMs =
      options.subscribeTimeoutMs ?? DEFAULT_SUBSCRIBE_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retryBaseDelayMs =
      options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;

    if (options.client) {
      this.client = options.client;
      this.config = null;
    } else {
      const configError = getSupabaseConfigError(options.env);
      const config = getSupabaseConfig(options.env);
      if (configError || !config) {
        throw new Error(configError ?? MISSING_SUPABASE_ENV_MESSAGE);
      }
      this.config = config;
      this.client = getSharedSupabaseClient(config);
    }

    this.startConnection();
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private setStatus(
    next: TransportConnectionStatus,
    errorMessage: string | null = null
  ): void {
    if (this.status === next && this.lastError === errorMessage) return;
    this.status = next;
    this.lastError = errorMessage;
    for (const handler of this.statusHandlers) {
      handler(next, errorMessage);
    }
  }

  getStatus(): TransportConnectionStatus {
    return this.status;
  }

  getLastError(): string | null {
    return this.lastError;
  }

  private getOpenChannels(): RealtimeChannel[] {
    if (typeof this.client.getChannels !== 'function') {
      return [];
    }
    const existing = this.client.getChannels();
    return Array.isArray(existing) ? [...existing] : [];
  }

  private async removeChannelBounded(channel: RealtimeChannel): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        Promise.resolve(this.client.removeChannel(channel)).catch(() => {}),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, STALE_CHANNEL_REMOVE_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
  }

  private async removeStaleChannels(
    extraChannels: RealtimeChannel[] = []
  ): Promise<void> {
    const toRemove = new Set<RealtimeChannel>(extraChannels);
    for (const ch of this.getOpenChannels()) {
      toRemove.add(ch);
    }
    if (toRemove.size === 0) return;

    await Promise.allSettled(
      Array.from(toRemove).map((ch) => this.removeChannelBounded(ch))
    );
  }

  private startConnection(): void {
    const existing = this.getOpenChannels();
    if (existing.length > 0) {
      void this.removeStaleChannels(existing).then(() => {
        if (!this.disposed) {
          this.openChannel();
        }
      });
      return;
    }

    this.openChannel();
  }

  private evaluatePresence(channel: RealtimeChannel): void {
    if (this.disposed || !this.subscribed || this.channel !== channel) return;
    const opponentColor: PieceColor = this.playerColor === 'w' ? 'b' : 'w';
    const presenceState = channel.presenceState<Record<string, unknown>>();
    let opponentPresent = false;
    let foundProfile: OnlinePlayerPresence | null = null;

    for (const entries of Object.values(presenceState)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (
          entry &&
          entry.side === opponentColor &&
          entry.clientId !== this.clientId
        ) {
          opponentPresent = true;
          if (typeof entry.username === 'string' && entry.username.trim()) {
            foundProfile = {
              username: entry.username.trim(),
              elo: typeof entry.elo === 'number' ? entry.elo : 1200,
              timeControlId:
                typeof entry.timeControlId === 'string'
                  ? (entry.timeControlId as TimeControlId)
                  : undefined,
              rated:
                typeof entry.rated === 'boolean' ? entry.rated : undefined,
            };
          }
          break;
        }
      }
      if (opponentPresent) break;
    }

    const prev = this.opponentProfile;
    const changed =
      prev?.username !== foundProfile?.username ||
      prev?.elo !== foundProfile?.elo ||
      prev?.timeControlId !== foundProfile?.timeControlId ||
      prev?.rated !== foundProfile?.rated;
    if (changed) {
      this.opponentProfile = foundProfile;
      for (const handler of this.opponentProfileHandlers) {
        handler(foundProfile);
      }
    }

    this.setStatus(opponentPresent ? 'connected' : 'waiting', null);
  }

  private scheduleRetry(
    failedChannel: RealtimeChannel,
    channelStatus: string,
    err?: Error
  ): void {
    if (this.disposed || this.channel !== failedChannel) return;

    // Eski kanalı hemen ayır ve temizle ki Phoenix iç rejoinTimer'ı yeniden hata üreterek yarışmasın
    this.channel = null;
    const cleanupPromise = this.removeStaleChannels([failedChannel]);
    const reason = formatRealtimeError(channelStatus, err, this.roomCode);

    if (this.retryCount >= this.maxRetries) {
      console.error('[SupabaseGameTransport] Realtime oda bağlantısı başarısız:', {
        roomCode: this.roomCode,
        channelStatus,
        error: err,
      });
      this.setStatus('error', reason);

      if (this.config) {
        void diagnoseRealtimeFailure(
          this.config,
          this.roomCode,
          channelStatus,
          err,
          this.disposeController.signal
        ).then((diagnosed) => {
          if (!this.disposed && this.status === 'error') {
            this.setStatus('error', diagnosed);
          }
        });
      }
      return;
    }

    this.retryCount += 1;
    const attempt = this.retryCount;
    const delayMs = this.retryBaseDelayMs * attempt;

    this.setStatus(
      'connecting',
      `Bağlantı yeniden deneniyor (${attempt}/${this.maxRetries})...`
    );

    this.clearRetryTimer();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.disposed) return;

      void cleanupPromise.then(() => {
        if (!this.disposed) {
          this.openChannel();
        }
      });
    }, delayMs);
  }

  private openChannel(): void {
    if (this.disposed) return;

    const channel = this.client.channel(`chess-room-${this.roomCode}`, {
      config: {
        broadcast: { self: false, ack: true },
        presence: { key: this.clientId },
      },
    });
    this.channel = channel;

    channel
      .on('broadcast', { event: 'move' }, ({ payload }) => {
        if (this.disposed || this.channel !== channel) return;
        const parsed = parseRemoteMovePayload(payload);
        if (!parsed || parsed.senderId === this.clientId) return;
        for (const handler of this.moveHandlers) {
          handler(parsed.move);
        }
      })
      .on('broadcast', { event: 'resign' }, ({ payload }) => {
        if (this.disposed || this.channel !== channel) return;
        const parsed = parseRemoteResignPayload(payload);
        if (!parsed || parsed.senderId === this.clientId) return;
        for (const handler of this.resignHandlers) {
          handler(parsed.side);
        }
      })
      .on('broadcast', { event: 'sync_request' }, ({ payload }) => {
        if (this.disposed || this.channel !== channel) return;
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
        if (this.disposed || this.channel !== channel) return;
        const parsed = parseRemoteSyncPayload(payload);
        if (!parsed || parsed.senderId === this.clientId) return;
        for (const handler of this.syncStateHandlers) {
          handler(parsed.state);
        }
      })
      .on('broadcast', { event: 'draw_offer' }, ({ payload }) => {
        if (this.disposed || this.channel !== channel) return;
        const data = payload as Record<string, unknown> | undefined;
        if (!data || data.senderId === this.clientId) return;
        if (data.side === 'w' || data.side === 'b') {
          for (const handler of this.drawOfferHandlers) {
            handler(data.side);
          }
        }
      })
      .on('broadcast', { event: 'draw_response' }, ({ payload }) => {
        if (this.disposed || this.channel !== channel) return;
        const data = payload as Record<string, unknown> | undefined;
        if (!data || data.senderId === this.clientId) return;
        if (typeof data.accepted === 'boolean') {
          for (const handler of this.drawResponseHandlers) {
            handler(data.accepted);
          }
        }
      })
      .on('broadcast', { event: 'rematch_offer' }, ({ payload }) => {
        if (this.disposed || this.channel !== channel) return;
        const data = payload as Record<string, unknown> | undefined;
        if (!data || data.senderId === this.clientId) return;
        if (data.side === 'w' || data.side === 'b') {
          for (const handler of this.rematchOfferHandlers) {
            handler(data.side);
          }
        }
      })
      .on('broadcast', { event: 'rematch_accept' }, ({ payload }) => {
        if (this.disposed || this.channel !== channel) return;
        const data = payload as Record<string, unknown> | undefined;
        if (!data || data.senderId === this.clientId) return;
        for (const handler of this.rematchAcceptHandlers) {
          handler();
        }
      })
      .on('broadcast', { event: 'timeout' }, ({ payload }) => {
        if (this.disposed || this.channel !== channel) return;
        const data = payload as Record<string, unknown> | undefined;
        if (!data || data.senderId === this.clientId) return;
        if (data.loser === 'w' || data.loser === 'b') {
          for (const handler of this.timeoutHandlers) {
            handler(data.loser);
          }
        }
      })
      .on('broadcast', { event: 'chat' }, ({ payload }) => {
        if (this.disposed || this.channel !== channel) return;
        const data = payload as Record<string, unknown> | undefined;
        if (!data || data.senderId === this.clientId) return;
        if (
          typeof data.text === 'string' &&
          typeof data.senderName === 'string' &&
          (data.side === 'w' || data.side === 'b')
        ) {
          const msg: OnlineChatMessage = {
            id:
              typeof data.id === 'string'
                ? data.id
                : `chat_${Date.now().toString(36)}`,
            senderName: data.senderName.slice(0, 32),
            side: data.side,
            text: data.text.slice(0, 240),
            timestamp:
              typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
          };
          for (const handler of this.chatHandlers) {
            handler(msg);
          }
        }
      })
      .on('presence', { event: 'sync' }, () => {
        this.evaluatePresence(channel);
      })
      .on('presence', { event: 'join' }, () => {
        this.evaluatePresence(channel);
      })
      .on('presence', { event: 'leave' }, () => {
        this.evaluatePresence(channel);
      })
      .subscribe((channelStatus, err) => {
        if (this.disposed || this.channel !== channel) return;

        if (channelStatus === 'SUBSCRIBED') {
          this.retryCount = 0;
          this.clearRetryTimer();
          this.subscribed = true;
          this.setStatus('waiting', null);
          void channel
            .track({
              clientId: this.clientId,
              side: this.playerColor,
              ...(this.playerProfile
                ? {
                    username: this.playerProfile.username,
                    elo: this.playerProfile.elo,
                    timeControlId: this.playerProfile.timeControlId,
                    rated: this.playerProfile.rated,
                  }
                : {}),
            })
            .catch(() => {});
          this.evaluatePresence(channel);
          void this.flushPendingBroadcasts();
          void this.requestSync();
        } else if (
          channelStatus === 'CHANNEL_ERROR' ||
          channelStatus === 'TIMED_OUT'
        ) {
          this.subscribed = false;
          this.scheduleRetry(channel, channelStatus, err);
        } else if (channelStatus === 'CLOSED') {
          this.subscribed = false;
          this.setStatus('disconnected', null);
        }
      }, this.subscribeTimeoutMs);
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

    if (!this.subscribed || !this.channel) {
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
    if (!this.subscribed || this.disposed || !this.channel) return;
    while (
      this.pendingBroadcasts.length > 0 &&
      this.subscribed &&
      !this.disposed &&
      this.channel
    ) {
      const next = this.pendingBroadcasts.shift();
      if (!next) break;
      try {
        await this.channel.send({
          type: 'broadcast',
          event: next.event,
          payload: next.payload,
        });
      } catch {
        // geçici ağ hatalarını yoksay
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
    handler: (
      status: TransportConnectionStatus,
      errorMessage?: string | null
    ) => void
  ): () => void {
    this.statusHandlers.add(handler);
    handler(this.status, this.lastError);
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

  getOpponentProfile(): OnlinePlayerPresence | null {
    return this.opponentProfile;
  }

  onOpponentProfile(
    handler: (profile: OnlinePlayerPresence | null) => void
  ): () => void {
    this.opponentProfileHandlers.add(handler);
    handler(this.opponentProfile);
    return () => {
      this.opponentProfileHandlers.delete(handler);
    };
  }

  async sendDrawOffer(): Promise<void> {
    await this.sendBroadcast('draw_offer', { side: this.playerColor });
  }

  async sendDrawResponse(accepted: boolean): Promise<void> {
    await this.sendBroadcast('draw_response', { accepted });
  }

  onDrawOffer(handler: (fromSide: PieceColor) => void): () => void {
    this.drawOfferHandlers.add(handler);
    return () => {
      this.drawOfferHandlers.delete(handler);
    };
  }

  onDrawResponse(handler: (accepted: boolean) => void): () => void {
    this.drawResponseHandlers.add(handler);
    return () => {
      this.drawResponseHandlers.delete(handler);
    };
  }

  async sendRematchOffer(): Promise<void> {
    await this.sendBroadcast('rematch_offer', { side: this.playerColor });
  }

  async sendRematchAccept(): Promise<void> {
    await this.sendBroadcast('rematch_accept', {});
  }

  onRematchOffer(handler: (fromSide: PieceColor) => void): () => void {
    this.rematchOfferHandlers.add(handler);
    return () => {
      this.rematchOfferHandlers.delete(handler);
    };
  }

  onRematchAccept(handler: () => void): () => void {
    this.rematchAcceptHandlers.add(handler);
    return () => {
      this.rematchAcceptHandlers.delete(handler);
    };
  }

  async sendTimeout(loser: PieceColor): Promise<void> {
    await this.sendBroadcast('timeout', { loser });
  }

  onRemoteTimeout(handler: (loser: PieceColor) => void): () => void {
    this.timeoutHandlers.add(handler);
    return () => {
      this.timeoutHandlers.delete(handler);
    };
  }

  async sendChatMessage(
    senderName: string,
    text: string
  ): Promise<OnlineChatMessage | null> {
    const trimmed = text.trim().slice(0, 240);
    if (!trimmed) return null;
    const msg: OnlineChatMessage = {
      id: `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      senderName: senderName.slice(0, 32),
      side: this.playerColor,
      text: trimmed,
      timestamp: Date.now(),
    };
    await this.sendBroadcast('chat', { ...msg });
    return msg;
  }

  onChatMessage(handler: (msg: OnlineChatMessage) => void): () => void {
    this.chatHandlers.add(handler);
    return () => {
      this.chatHandlers.delete(handler);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.subscribed = false;
    this.disposeController.abort();
    this.clearRetryTimer();
    this.pendingBroadcasts.length = 0;
    this.moveHandlers.clear();
    this.resignHandlers.clear();
    this.statusHandlers.clear();
    this.syncRequestHandlers.clear();
    this.syncStateHandlers.clear();
    this.opponentProfileHandlers.clear();
    this.drawOfferHandlers.clear();
    this.drawResponseHandlers.clear();
    this.rematchOfferHandlers.clear();
    this.rematchAcceptHandlers.clear();
    this.timeoutHandlers.clear();
    this.chatHandlers.clear();
    const activeChannel = this.channel;
    this.channel = null;
    if (activeChannel) {
      void this.client.removeChannel(activeChannel);
    }
  }
}

export const defaultTransport: GameTransport = new LocalPassAndPlayTransport();
