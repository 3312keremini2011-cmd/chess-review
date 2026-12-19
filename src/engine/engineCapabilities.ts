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
  isRestrictedWebView: boolean;
  hardwareConcurrency: number;
  deviceMemoryGb: number | null;
  isMobile: boolean;
  recommendedThreads: number;
  recommendedHashMb: number;
}

export interface DemonRuntimeConfig {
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
  isRestrictedWebView?: boolean;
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
 * Detects restricted mobile In-App WebViews (Instagram, TikTok, Facebook, Line, Snapchat)
 * where SharedArrayBuffer / multi-threaded WASM workers can be blocked or unstable.
 */
export function detectRestrictedInAppWebView(userAgent?: string): boolean {
  const ua =
    userAgent ??
    (typeof navigator !== 'undefined' ? (navigator.userAgent ?? '') : '');
  return /Instagram|TikTok|BytedanceWebview|musical_ly|FBAN|FBAV|Line\/|Snapchat/i.test(
    ua
  );
}

/**
 * Verifies that SharedArrayBuffer + Atomics + shared WebAssembly.Memory are actually usable
 * in the current runtime (some mobile WebViews expose the constructor but reject shared WASM memory).
 */
function canUseSharedWasmThreads(): boolean {
  if (typeof SharedArrayBuffer !== 'function' || typeof Atomics === 'undefined') {
    return false;
  }
  if (typeof WebAssembly === 'undefined' || typeof WebAssembly.Memory !== 'function') {
    return false;
  }
  try {
    const mem = new WebAssembly.Memory({ initial: 1, maximum: 1, shared: true });
    return mem.buffer instanceof SharedArrayBuffer;
  } catch {
    return false;
  }
}

/**
 * Computes a safe Stockfish thread count without starving the UI thread.
 * At least 1 core is always reserved for the browser UI.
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
 * Computes a safe WASM Hash table size (MB) to prevent mobile OOM crashes.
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
    override?.sharedArrayBuffer ?? canUseSharedWasmThreads();
  const isRestrictedWebView =
    override?.isRestrictedWebView ?? detectRestrictedInAppWebView();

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
    isRestrictedWebView,
    hardwareConcurrency,
    deviceMemoryGb,
    isMobile,
    recommendedThreads: computeSafeThreadCount(hardwareConcurrency, isMobile),
    recommendedHashMb: computeSafeHashMb(deviceMemoryGb, isMobile),
  };
}

/**
 * Resolves the Stockfish 19 Lite runtime profile for the 200 Elo Demon:
 * - Tier 1 (`lite-multi`): COOP/COEP isolated + SharedArrayBuffer + non-restricted WebView
 * - Tier 2 (`lite-single`): Automatic safe single-thread fallback for mobile In-App WebViews or non-isolated hosts
 */
export function resolveDemonRuntimeConfig(
  capabilities: DeviceEngineCapabilities = detectDeviceEngineCapabilities()
): DemonRuntimeConfig {
  const canUseMultiThread =
    capabilities.crossOriginIsolated &&
    capabilities.sharedArrayBuffer &&
    !capabilities.isRestrictedWebView;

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

export function formatDemonTelemetryBadge(config: DemonRuntimeConfig): string {
  if (config.multiThreaded && config.threads > 1) {
    return `SF19 · ${config.threads} cores · ${config.hashMb} MB`;
  }
  return 'SF19 · Single-thread';
}
