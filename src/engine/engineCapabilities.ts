export type EngineVariant =
  | 'lite-single'
  | 'lite-multi'
  | 'full-single'
  | 'full-multi';

export const ENGINE_WORKER_URLS: Record<EngineVariant, string> = {
  'lite-single': '/engine/stockfish-19-lite-single.js',
  'lite-multi': '/engine/stockfish-19-lite.js',
  'full-single': '/engine/stockfish-19-single.js',
  'full-multi': '/engine/stockfish-19.js',
};

export interface DeviceEngineCapabilities {
  crossOriginIsolated: boolean;
  sharedArrayBuffer: boolean;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
  isMobile: boolean;
  recommendedThreads: number;
  recommendedHashMb: number;
}

export interface EvilMittensRuntimeConfig {
  variant: EngineVariant;
  workerUrl: string;
  multiThreaded: boolean;
  threads: number;
  hashMb: number;
  ponder: boolean;
  moveOverheadMs: number;
}

export interface CapabilityEnvironmentOverride {
  crossOriginIsolated?: boolean;
  sharedArrayBuffer?: boolean;
  hardwareConcurrency?: number;
  deviceMemoryGb?: number | null;
  isMobile?: boolean;
}

function detectIsMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent ?? '';
  if (/Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(ua)) {
    return true;
  }
  const navWithUAData = navigator as Navigator & {
    userAgentData?: { mobile?: boolean };
  };
  return Boolean(navWithUAData.userAgentData?.mobile);
}

/**
 * Ana UI iş parçacığını kilitlemeden güvenli Stockfish thread sayısını hesaplar.
 * En az 1 çekirdek her zaman arayüze ayrılır.
 */
export function computeSafeThreadCount(
  hardwareConcurrency: number,
  isMobile: boolean
): number {
  const cores = Number.isFinite(hardwareConcurrency)
    ? Math.max(1, Math.floor(hardwareConcurrency))
    : 2;

  if (cores <= 1) return 1;

  if (isMobile || cores <= 3) {
    return Math.min(4, Math.max(1, cores - 1));
  }

  return Math.max(2, Math.min(8, Math.min(cores - 1, Math.floor(cores * 0.75))));
}

/**
 * WASM OOM çökmesini önleyecek güvenli Hash (MB) değerini hesaplar.
 * 8+ GB RAM'de 256 MB, 4 GB'da 128 MB, mobil veya bilinmeyen/düşük RAM'de 64 MB.
 */
export function computeSafeHashMb(
  deviceMemoryGb: number | null,
  isMobile: boolean
): number {
  if (isMobile) return 64;
  if (typeof deviceMemoryGb !== 'number' || !Number.isFinite(deviceMemoryGb)) {
    return 64;
  }
  if (deviceMemoryGb >= 8) return 256;
  if (deviceMemoryGb >= 4) return 128;
  return 64;
}

export function detectDeviceEngineCapabilities(
  override?: CapabilityEnvironmentOverride
): DeviceEngineCapabilities {
  const hasSelf = typeof self !== 'undefined';
  const crossOriginIsolated =
    override?.crossOriginIsolated ??
    (hasSelf && self.crossOriginIsolated === true);
  const sharedArrayBuffer =
    override?.sharedArrayBuffer ?? typeof SharedArrayBuffer === 'function';

  const rawCores =
    override?.hardwareConcurrency ??
    (typeof navigator !== 'undefined' &&
    typeof navigator.hardwareConcurrency === 'number'
      ? navigator.hardwareConcurrency
      : 4);
  const hardwareConcurrency = Number.isFinite(rawCores)
    ? Math.max(1, Math.floor(rawCores))
    : 4;

  const navWithMem =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number })
      : null;
  const deviceMemoryGb =
    override?.deviceMemoryGb !== undefined
      ? override.deviceMemoryGb
      : typeof navWithMem?.deviceMemory === 'number' &&
          Number.isFinite(navWithMem.deviceMemory)
        ? navWithMem.deviceMemory
        : null;

  const isMobile = override?.isMobile ?? detectIsMobile();

  return {
    crossOriginIsolated,
    sharedArrayBuffer,
    hardwareConcurrency,
    deviceMemoryGb,
    isMobile,
    recommendedThreads: computeSafeThreadCount(hardwareConcurrency, isMobile),
    recommendedHashMb: computeSafeHashMb(deviceMemoryGb, isMobile),
  };
}

/**
 * Evil Mittens için çalışma zamanı motor yapılandırmasını çözer:
 * - COOP/COEP aktif + SharedArrayBuffer varsa Tier 1 (`lite-multi`, çoklu çekirdek + Ponder)
 * - Aksi halde otomatik güvenli düşüş Tier 2 (`lite-single`, tek çekirdek)
 */
export function resolveEvilMittensRuntimeConfig(
  capabilities: DeviceEngineCapabilities = detectDeviceEngineCapabilities()
): EvilMittensRuntimeConfig {
  const canUseMultiThread =
    capabilities.crossOriginIsolated && capabilities.sharedArrayBuffer;

  if (canUseMultiThread) {
    return {
      variant: 'lite-multi',
      workerUrl: ENGINE_WORKER_URLS['lite-multi'],
      multiThreaded: true,
      threads: capabilities.recommendedThreads,
      hashMb: capabilities.recommendedHashMb,
      ponder: true,
      moveOverheadMs: 40,
    };
  }

  return {
    variant: 'lite-single',
    workerUrl: ENGINE_WORKER_URLS['lite-single'],
    multiThreaded: false,
    threads: 1,
    hashMb: Math.min(128, capabilities.recommendedHashMb),
    ponder: false,
    moveOverheadMs: 40,
  };
}

export function formatEvilMittensTelemetryBadge(
  config: EvilMittensRuntimeConfig
): string {
  if (config.multiThreaded && config.threads > 1) {
    return `SF19 · ${config.threads} çekirdek · ${config.hashMb} MB`;
  }
  return 'SF19 · Tek çekirdek';
}
