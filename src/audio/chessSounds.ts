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

/* ============================================================
   KOÇ LEVY ÖFKE YILDIRIMI, KIRMIZI LAZER & KORKU CEZA SESLERİ
   ============================================================ */

interface HorrorLoopNodes {
  stop: () => void;
}

let activeHorrorLoop: HorrorLoopNodes | null = null;

/**
 * Kısa elektrik/yıldırım çatırtısı (Levy sarı yıldırım formuna geçtiğinde).
 */
export function playLightningSnapSound(): void {
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const hp = ctx.createBiquadFilter();
  hp.type = 'bandpass';
  hp.frequency.setValueAtTime(3400, t);
  hp.Q.setValueAtTime(1.8, t);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.28, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);

  src.connect(hp);
  hp.connect(g);
  g.connect(ctx.destination);
  src.start(t);
  src.stop(t + 0.08);
}

/**
 * Kırmızı göz lazeri ile taşı anında yok etme ses efekti:
 * Keskin yüksek enerjili lazer süpürmesi + buharlaşma patlaması.
 */
export function playLaserVaporizeSound(): void {
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const t = ctx.currentTime;

  // 1) Ana kırmızı lazer ışını (hızlı frekans düşüşlü sawtooth)
  const beam = ctx.createOscillator();
  beam.type = 'sawtooth';
  beam.frequency.setValueAtTime(1680, t);
  beam.frequency.exponentialRampToValueAtTime(145, t + 0.34);

  const beam2 = ctx.createOscillator();
  beam2.type = 'square';
  beam2.frequency.setValueAtTime(840, t);
  beam2.frequency.exponentialRampToValueAtTime(72, t + 0.36);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(2200, t);
  filter.frequency.exponentialRampToValueAtTime(380, t + 0.36);
  filter.Q.setValueAtTime(2.4, t);

  const beamGain = ctx.createGain();
  beamGain.gain.setValueAtTime(0.0001, t);
  beamGain.gain.linearRampToValueAtTime(0.32, t + 0.015);
  beamGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);

  beam.connect(filter);
  beam2.connect(filter);
  filter.connect(beamGain);
  beamGain.connect(ctx.destination);

  beam.start(t);
  beam2.start(t);
  beam.stop(t + 0.44);
  beam2.stop(t + 0.44);

  // 2) Taş buharlaşma/parçalanma cızırtısı
  const dur = 0.28;
  const frameCount = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const burstBuf = ctx.createBuffer(1, frameCount, ctx.sampleRate);
  const ch = burstBuf.getChannelData(0);
  for (let i = 0; i < frameCount; i++) {
    const env = Math.pow(1 - i / frameCount, 1.5);
    ch[i] = (Math.random() * 2 - 1) * env;
  }

  const burstSrc = ctx.createBufferSource();
  burstSrc.buffer = burstBuf;

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(3600, t + 0.1);
  lp.frequency.exponentialRampToValueAtTime(420, t + 0.42);

  const burstGain = ctx.createGain();
  burstGain.gain.setValueAtTime(0.0001, t + 0.08);
  burstGain.gain.linearRampToValueAtTime(0.38, t + 0.12);
  burstGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);

  burstSrc.connect(lp);
  lp.connect(burstGain);
  burstGain.connect(ctx.destination);
  burstSrc.start(t + 0.08);
  burstSrc.stop(t + 0.44);
}

/**
 * Ceza modu boyunca çalan korkutucu radyo/CRT cızırtısı ve derin uğultu döngüsü.
 */
export function startHorrorStaticLoop(): void {
  stopHorrorStaticLoop();
  if (!soundEnabled) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  // 2 saniyelik cızırtılı/çıtırtılı statik gürültü tamponu
  const loopSec = 2.0;
  const frameCount = Math.max(1, Math.floor(ctx.sampleRate * loopSec));
  const staticBuf = ctx.createBuffer(1, frameCount, ctx.sampleRate);
  const data = staticBuf.getChannelData(0);
  for (let i = 0; i < frameCount; i++) {
    const base = (Math.random() * 2 - 1) * 0.24;
    const crackle = Math.random() < 0.004 ? (Math.random() * 2 - 1) * 0.95 : 0;
    data[i] = Math.max(-1, Math.min(1, base + crackle));
  }

  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = staticBuf;
  noiseSrc.loop = true;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1450, ctx.currentTime);
  bp.Q.setValueAtTime(0.9, ctx.currentTime);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  noiseGain.gain.linearRampToValueAtTime(0.11, ctx.currentTime + 0.35);

  // Derin ürkütücü alt bas uğultusu (detuned çift osilatör)
  const droneA = ctx.createOscillator();
  droneA.type = 'sawtooth';
  droneA.frequency.setValueAtTime(46, ctx.currentTime);

  const droneB = ctx.createOscillator();
  droneB.type = 'triangle';
  droneB.frequency.setValueAtTime(49.5, ctx.currentTime);

  const droneFilter = ctx.createBiquadFilter();
  droneFilter.type = 'lowpass';
  droneFilter.frequency.setValueAtTime(135, ctx.currentTime);

  const droneGain = ctx.createGain();
  droneGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  droneGain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 0.5);

  noiseSrc.connect(bp);
  bp.connect(noiseGain);
  noiseGain.connect(ctx.destination);

  droneA.connect(droneFilter);
  droneB.connect(droneFilter);
  droneFilter.connect(droneGain);
  droneGain.connect(ctx.destination);

  noiseSrc.start();
  droneA.start();
  droneB.start();

  activeHorrorLoop = {
    stop: () => {
      try {
        const now = ctx.currentTime;
        noiseGain.gain.cancelScheduledValues(now);
        noiseGain.gain.setTargetAtTime(0.0001, now, 0.05);
        droneGain.gain.cancelScheduledValues(now);
        droneGain.gain.setTargetAtTime(0.0001, now, 0.05);
        window.setTimeout(() => {
          try {
            noiseSrc.stop();
            droneA.stop();
            droneB.stop();
            noiseSrc.disconnect();
            droneA.disconnect();
            droneB.disconnect();
          } catch {
            // zaten durdurulmuş
          }
        }, 180);
      } catch {
        // yoksay
      }
    },
  };
}

export function stopHorrorStaticLoop(): void {
  if (activeHorrorLoop) {
    activeHorrorLoop.stop();
    activeHorrorLoop = null;
  }
}

function speakCreepyPhrase(phrase: string, pitch: number, rate: number): void {
  if (!soundEnabled || typeof window === 'undefined') return;
  try {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(phrase);
    utter.lang = 'en-US';
    utter.pitch = pitch;
    utter.rate = rate;
    utter.volume = 0.9;
    synth.speak(utter);
  } catch {
    // Headless veya ses sentezi olmayan ortamlarda sessizce geç
  }
}

/**
 * Ceza bulmacası çözüldüğünde ürkütücü "GREAT" akoru ve derin ses efekti.
 */
export function playHorrorGreatStinger(): void {
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (ctx) {
    const t = ctx.currentTime;
    const freqs = [110, 130.81, 164.81, 207.65]; // Karanlık artırılmış/minör tını
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.linearRampToValueAtTime(f * 0.96, t + 0.72);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(560, t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.08, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.78);

      osc.connect(lp);
      lp.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.8);
    }
  }
  speakCreepyPhrase('GREAT', 0.12, 0.58);
}

/**
 * Ceza bulmacası başarısız olduğunda korkutucu "YOU ARE FAILURE" darbesi.
 */
export function playHorrorFailureStinger(): void {
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (ctx) {
    const t = ctx.currentTime;
    const freqs = [73.42, 77.78, 103.83, 155.56]; // Sert uyumsuz korku akoru
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.65, t + 1.35);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(780, t);
      lp.frequency.exponentialRampToValueAtTime(160, t + 1.35);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);

      osc.connect(lp);
      lp.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.5);
    }
  }
  speakCreepyPhrase('YOU ARE FAILURE', 0.08, 0.55);
}

/* ============================================================
   EVIL MITTENS (1 ELO) WEB AUDIO KEDİ SES EFEKTLERİ
   ============================================================ */

/**
 * Harici ses dosyası gerektirmeyen kısa sentetik kedi miyavlaması.
 * - 'cute': Oyun başında masum görünümlü tatlı tını
 * - 'eerie': Büyük hata (blunder) veya mat anlarında tekinsiz/alaycı tını
 */
export function playEvilMittensMeow(variant: 'cute' | 'eerie' = 'cute'): void {
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const t = ctx.currentTime;
  const isEerie = variant === 'eerie';
  const duration = isEerie ? 0.36 : 0.25;

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, t);
  master.gain.linearRampToValueAtTime(isEerie ? 0.17 : 0.14, t + 0.035);
  master.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  master.connect(ctx.destination);

  // Formant bandpass filtresi (kedi sesi tınısı için)
  const formant = ctx.createBiquadFilter();
  formant.type = 'bandpass';
  formant.frequency.setValueAtTime(isEerie ? 980 : 1380, t);
  formant.frequency.exponentialRampToValueAtTime(
    isEerie ? 1320 : 1820,
    t + duration * 0.38
  );
  formant.frequency.exponentialRampToValueAtTime(
    isEerie ? 640 : 1020,
    t + duration
  );
  formant.Q.setValueAtTime(isEerie ? 3.4 : 2.8, t);
  formant.connect(master);

  const primary = ctx.createOscillator();
  primary.type = isEerie ? 'sawtooth' : 'triangle';
  primary.frequency.setValueAtTime(isEerie ? 490 : 620, t);
  primary.frequency.exponentialRampToValueAtTime(
    isEerie ? 670 : 920,
    t + duration * 0.36
  );
  primary.frequency.exponentialRampToValueAtTime(
    isEerie ? 310 : 510,
    t + duration
  );
  primary.connect(formant);
  primary.start(t);
  primary.stop(t + duration + 0.02);

  if (isEerie) {
    const detuned = ctx.createOscillator();
    detuned.type = 'triangle';
    detuned.frequency.setValueAtTime(248, t);
    detuned.frequency.exponentialRampToValueAtTime(325, t + duration * 0.36);
    detuned.frequency.exponentialRampToValueAtTime(148, t + duration);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.45, t);
    detuned.connect(subGain);
    subGain.connect(formant);
    detuned.start(t);
    detuned.stop(t + duration + 0.02);
  }
}

/**
 * Kedi-Fare fazına ilk girildiğinde çalan çok hafif, düşük frekanslı mırlama efekti.
 */
export function playEvilMittensPurr(): void {
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const t = ctx.currentTime;
  const duration = 0.44;

  const carrier = ctx.createOscillator();
  carrier.type = 'triangle';
  carrier.frequency.setValueAtTime(64, t);
  carrier.frequency.linearRampToValueAtTime(56, t + duration);

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(26, t);

  const lfoDepth = ctx.createGain();
  lfoDepth.gain.setValueAtTime(0.055, t);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.linearRampToValueAtTime(0.085, t + 0.06);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(220, t);

  lfo.connect(lfoDepth);
  lfoDepth.connect(amp.gain);

  carrier.connect(lp);
  lp.connect(amp);
  amp.connect(ctx.destination);

  carrier.start(t);
  lfo.start(t);
  carrier.stop(t + duration + 0.02);
  lfo.stop(t + duration + 0.02);
}
