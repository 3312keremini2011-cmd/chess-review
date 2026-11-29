import type { GameResult, RecordedMove } from '../types/chess';

export type ChessSoundType = 'move' | 'capture' | 'castle' | 'check' | 'gameEnd';

const SOUND_PREF_KEY = 'chess_sound_enabled_v1';

interface MarbleHitParams {
  freqStart: number;
  freqEnd: number;
  overtoneFreq: number;
  noiseFreq: number;
  noiseQ: number;
  gain: number;
  bodyDur: number;
}

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let soundEnabled: boolean = readInitialSoundPref();

function readInitialSoundPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(SOUND_PREF_KEY);
    if (saved === '0' || saved === 'false') return false;
  } catch {
    // localStorage erişilemiyorsa varsayılan açık kalır
  }
  return true;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  if (!audioCtx) {
    try {
      audioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }

  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }

  return audioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }

  const durationSeconds = 0.08;
  const frameCount = Math.max(1, Math.floor(ctx.sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
  const channel = buffer.getChannelData(0);

  for (let i = 0; i < frameCount; i++) {
    // İlk birkaç milisaniyede yoğunlaşan keskin vuruş gürültüsü
    const env = Math.pow(1 - i / frameCount, 2.2);
    channel[i] = (Math.random() * 2 - 1) * env;
  }

  noiseBuffer = buffer;
  return buffer;
}

/**
 * Tek bir tok mermer/taş vuruşu sentezler:
 * 1) Bandpass filtreli kısa temas gürültüsü (sert tıklama),
 * 2) Hızlı perde düşüşlü üçgen dalga gövde (tok taş ağırlığı),
 * 3) Kısa sönümlü mineral üst armonik (mermer tınısı).
 */
function triggerMarbleHit(
  ctx: AudioContext,
  startTime: number,
  params: MarbleHitParams
): void {
  const {
    freqStart,
    freqEnd,
    overtoneFreq,
    noiseFreq,
    noiseQ,
    gain,
    bodyDur,
  } = params;

  const master = ctx.createGain();
  master.gain.setValueAtTime(gain, startTime);
  master.connect(ctx.destination);

  // 1. Sert temas tıklaması (filtrelenmiş gürültü darbesi)
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getNoiseBuffer(ctx);

  const bandpass = ctx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.setValueAtTime(noiseFreq, startTime);
  bandpass.Q.setValueAtTime(noiseQ, startTime);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, startTime);
  noiseGain.gain.linearRampToValueAtTime(0.85, startTime + 0.0018);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.022);

  noiseSrc.connect(bandpass);
  bandpass.connect(noiseGain);
  noiseGain.connect(master);

  noiseSrc.start(startTime);
  noiseSrc.stop(startTime + 0.03);

  // 2. Tok mermer gövde tınısı
  const bodyOsc = ctx.createOscillator();
  bodyOsc.type = 'triangle';
  bodyOsc.frequency.setValueAtTime(freqStart, startTime);
  bodyOsc.frequency.exponentialRampToValueAtTime(freqEnd, startTime + 0.028);

  const bodyFilter = ctx.createBiquadFilter();
  bodyFilter.type = 'lowpass';
  bodyFilter.frequency.setValueAtTime(1150, startTime);

  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.0001, startTime);
  bodyGain.gain.linearRampToValueAtTime(0.9, startTime + 0.002);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + bodyDur);

  bodyOsc.connect(bodyFilter);
  bodyFilter.connect(bodyGain);
  bodyGain.connect(master);

  bodyOsc.start(startTime);
  bodyOsc.stop(startTime + bodyDur + 0.008);

  // 3. Mermer yüzey üst armoniği (kısa kristal tık)
  const stoneOsc = ctx.createOscillator();
  stoneOsc.type = 'sine';
  stoneOsc.frequency.setValueAtTime(overtoneFreq, startTime);
  stoneOsc.frequency.exponentialRampToValueAtTime(
    overtoneFreq * 0.86,
    startTime + 0.024
  );

  const stoneGain = ctx.createGain();
  stoneGain.gain.setValueAtTime(0.0001, startTime);
  stoneGain.gain.linearRampToValueAtTime(0.24, startTime + 0.0015);
  stoneGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.026);

  stoneOsc.connect(stoneGain);
  stoneGain.connect(master);

  stoneOsc.start(startTime);
  stoneOsc.stop(startTime + 0.032);
}

/** Şah çekme için kısa, net uyarı tonu */
function triggerCheckTone(ctx: AudioContext, startTime: number): void {
  const freqs = [660, 990];
  for (let i = 0; i < freqs.length; i++) {
    const osc = ctx.createOscillator();
    osc.type = i === 0 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freqs[i], startTime);

    const g = ctx.createGain();
    const peak = i === 0 ? 0.14 : 0.07;
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peak, startTime + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.15);

    osc.connect(g);
    g.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + 0.16);
  }
}

/** Oyun sonu (mat, beraberlik, pes) için kısa ve sade bitiş tonu */
function triggerGameEndTone(ctx: AudioContext, startTime: number): void {
  const notes = [
    { freq: 523.25, offset: 0, dur: 0.14, peak: 0.14 },
    { freq: 392.0, offset: 0.105, dur: 0.24, peak: 0.16 },
  ];

  for (const n of notes) {
    const t = startTime + n.offset;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(n.freq, t);

    const harmonic = ctx.createOscillator();
    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(n.freq * 2, t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(n.peak, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + n.dur);

    const hGain = ctx.createGain();
    hGain.gain.setValueAtTime(0.22, t);

    osc.connect(g);
    harmonic.connect(hGain);
    hGain.connect(g);
    g.connect(ctx.destination);

    osc.start(t);
    harmonic.start(t);
    osc.stop(t + n.dur + 0.02);
    harmonic.stop(t + n.dur + 0.02);
  }
}

export function isSoundEnabled(): boolean {
  return soundEnabled;
}

export function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }
}

export function playChessSound(type: ChessSoundType, delaySec = 0): void {
  if (!soundEnabled) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const t = ctx.currentTime + Math.max(0, delaySec);

  switch (type) {
    case 'move':
      triggerMarbleHit(ctx, t, {
        freqStart: 275,
        freqEnd: 148,
        overtoneFreq: 1240,
        noiseFreq: 1680,
        noiseQ: 2.8,
        gain: 0.44,
        bodyDur: 0.056,
      });
      break;

    case 'capture':
      // Önce alınan taşa sert temas, ardından ana mermer oturma darbesi
      triggerMarbleHit(ctx, t, {
        freqStart: 365,
        freqEnd: 215,
        overtoneFreq: 1760,
        noiseFreq: 2350,
        noiseQ: 3.1,
        gain: 0.36,
        bodyDur: 0.032,
      });
      triggerMarbleHit(ctx, t + 0.028, {
        freqStart: 215,
        freqEnd: 108,
        overtoneFreq: 1020,
        noiseFreq: 1420,
        noiseQ: 2.2,
        gain: 0.62,
        bodyDur: 0.074,
      });
      break;

    case 'castle':
      // Şah ve kalenin ardışık çift mermer vuruşu
      triggerMarbleHit(ctx, t, {
        freqStart: 265,
        freqEnd: 144,
        overtoneFreq: 1180,
        noiseFreq: 1600,
        noiseQ: 2.6,
        gain: 0.44,
        bodyDur: 0.054,
      });
      triggerMarbleHit(ctx, t + 0.08, {
        freqStart: 315,
        freqEnd: 172,
        overtoneFreq: 1380,
        noiseFreq: 1850,
        noiseQ: 2.8,
        gain: 0.48,
        bodyDur: 0.058,
      });
      break;

    case 'check':
      triggerCheckTone(ctx, t);
      break;

    case 'gameEnd':
      triggerGameEndTone(ctx, t);
      break;
  }
}

/**
 * Bir hamlenin ve oluşan oyun durumunun çalması gereken ses efektlerini belirler.
 */
export function resolveMoveSoundTypes(
  move: RecordedMove,
  gameResult: GameResult
): ChessSoundType[] {
  const isCastle = move.flags.includes('k') || move.flags.includes('q');
  const isCapture =
    Boolean(move.captured) ||
    move.flags.includes('c') ||
    move.flags.includes('e');
  const isCheck = move.san.includes('+');

  const baseSound: ChessSoundType = isCastle
    ? 'castle'
    : isCapture
      ? 'capture'
      : 'move';

  if (gameResult.status === 'finished') {
    return [baseSound, 'gameEnd'];
  }

  if (isCheck) {
    return [baseSound, 'check'];
  }

  return [baseSound];
}

export function playMoveFeedback(
  move: RecordedMove,
  gameResult: GameResult
): void {
  const sounds = resolveMoveSoundTypes(move, gameResult);
  sounds.forEach((sound, idx) => {
    playChessSound(sound, idx === 0 ? 0 : 0.045);
  });
}

export function playGameEndSound(): void {
  playChessSound('gameEnd');
}
