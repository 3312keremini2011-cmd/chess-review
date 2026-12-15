import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ENGINE_DIR = resolve(__dirname, '../public/engine');

const VERSION = '19.0.1';
const FILES = [
  {
    name: 'stockfish-19-lite-single.js',
    minBytes: 10_000,
  },
  {
    name: 'stockfish-19-lite-single.wasm',
    minBytes: 500_000,
  },
  {
    name: 'stockfish-19-lite.js',
    minBytes: 10_000,
  },
  {
    name: 'stockfish-19-lite.wasm',
    minBytes: 500_000,
  },
];

// Faz 2 genişleme kancası: yalnızca `--full` argümanı verildiğinde indirilir (varsayılan indirmede çalışmaz)
const FULL_FILES = [
  {
    name: 'stockfish-19.js',
    minBytes: 10_000,
  },
  {
    name: 'stockfish-19.wasm',
    minBytes: 5_000_000,
  },
];

const SOURCES = [
  (file) => `https://github.com/nmrugg/stockfish.js/releases/download/v${VERSION}/${file}`,
  (file) => `https://unpkg.com/stockfish@${VERSION}/bin/${file}`,
];

async function fileExistsWithMinSize(filePath, minBytes) {
  try {
    const info = await stat(filePath);
    return info.isFile() && info.size >= minBytes;
  } catch {
    return false;
  }
}

async function downloadFile(fileName, minBytes) {
  const dest = resolve(ENGINE_DIR, fileName);
  if (await fileExistsWithMinSize(dest, minBytes)) {
    const info = await stat(dest);
    console.log(`[ok] ${fileName} zaten mevcut (${(info.size / 1024).toFixed(1)} KB)`);
    return;
  }

  let lastError = null;
  for (const buildUrl of SOURCES) {
    const url = buildUrl(fileName);
    try {
      console.log(`[indiriliyor] ${url}`);
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.byteLength < minBytes) {
        throw new Error(`Beklenenden küçük dosya (${buffer.byteLength} bayt)`);
      }
      await writeFile(dest, buffer);
      console.log(`[tamamlandı] ${fileName} (${(buffer.byteLength / 1024).toFixed(1)} KB)`);
      return;
    } catch (err) {
      lastError = err;
      console.warn(`[uyarı] ${url} başarısız: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error(`${fileName} hiçbir kaynaktan indirilemedi: ${String(lastError)}`);
}

async function main() {
  const includeFull = process.argv.includes('--full');
  const targets = includeFull ? [...FILES, ...FULL_FILES] : FILES;

  await mkdir(ENGINE_DIR, { recursive: true });
  for (const file of targets) {
    await downloadFile(file.name, file.minBytes);
  }
  console.log(
    includeFull
      ? '[hazır] Stockfish 19 Lite (Single + Multi-Thread) ve Full NNUE WASM dosyaları public/engine/ altında doğrulandı.'
      : '[hazır] Stockfish 19 Lite (Single + Multi-Thread) WASM dosyaları public/engine/ altında doğrulandı.'
  );
}

main().catch((err) => {
  console.error('[hata]', err);
  process.exit(1);
});
