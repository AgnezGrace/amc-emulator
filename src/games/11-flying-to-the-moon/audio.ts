import { amcAudio } from '../../core/audioSynth';
import {
  ATC_VOICE_BASE_URL,
  RA_CLIP_IDS,
  TCAS_CLIP_IDS,
  WARNING_CLIP_IDS,
} from './atcVoiceClips';
import { clamp } from './config';
import type {
  AircraftState,
  AtcMessage,
  CabinAudioState,
  RadioAltimeterCalloutId,
  SurfaceType,
  WarningId,
} from './types';

export type FlightAudioUpdate = {
  aircraft: AircraftState;
  cabinState: CabinAudioState;
  gaspImpulse: number;
  warningCue: WarningId | null;
  atcCue?: AtcMessage | null;
  raCue?: RadioAltimeterCalloutId | null;
  apDisconnectCue?: boolean;
  rainIntensity?: number;
  turbulenceLevel?: number;
  thunderCue?: number;
  tcasCue?: { phrase: string; urgency: 'ta' | 'ra' | 'clear' } | null;
  impactSpeed: number;
  impactSurface: SurfaceType | null;
  tailStrike: boolean;
  structuralCreak: number;
  paused: boolean;
};

const SPOKEN_WARNING_PHRASES: Readonly<Record<WarningId, { text: string; rate: number; pitch: number }>> = {
  PULL_UP: { text: 'Pull up! Pull up!', rate: 1.24, pitch: 0.92 },
  STALL: { text: 'Stall! Stall!', rate: 1.22, pitch: 0.95 },
  ENGINE_FAILURE: { text: 'Engine failure!', rate: 1.14, pitch: 0.88 },
  TERRAIN: { text: 'Terrain! Terrain!', rate: 1.20, pitch: 0.90 },
  SINK_RATE: { text: 'Sink rate!', rate: 1.18, pitch: 0.90 },
  TOO_LOW_GEAR: { text: 'Too low, gear!', rate: 1.16, pitch: 0.90 },
  DONT_SINK: { text: "Don't sink!", rate: 1.18, pitch: 0.92 },
  OVERSPEED: { text: 'Overspeed!', rate: 1.22, pitch: 0.96 },
  LOW_FUEL: { text: 'Low fuel!', rate: 1.12, pitch: 0.88 },
};

const SPOKEN_RA_PHRASES: Readonly<
  Record<RadioAltimeterCalloutId, { text: string; rate: number; pitch: number }>
> = {
  '2500': { text: 'Twenty-five hundred', rate: 1.04, pitch: 0.82 },
  '1000': { text: 'One thousand', rate: 1.06, pitch: 0.82 },
  '500': { text: 'Five hundred', rate: 1.06, pitch: 0.82 },
  '400': { text: 'Four hundred', rate: 1.08, pitch: 0.82 },
  '300': { text: 'Three hundred', rate: 1.08, pitch: 0.82 },
  '200': { text: 'Minimums', rate: 1.06, pitch: 0.80 },
  '100': { text: 'One hundred', rate: 1.10, pitch: 0.80 },
  '50': { text: 'Fifty', rate: 1.16, pitch: 0.80 },
  '40': { text: 'Forty', rate: 1.18, pitch: 0.80 },
  '30': { text: 'Thirty', rate: 1.18, pitch: 0.80 },
  '20': { text: 'Twenty', rate: 1.20, pitch: 0.80 },
  '10': { text: 'Ten', rate: 1.20, pitch: 0.80 },
  RETARD: { text: 'Retard', rate: 1.14, pitch: 0.78 },
};

/**
 * Realistic procedural aircraft, ATC VHF radio & GPWS cockpit audio system.
 *
 * Layers:
 * - Twin-turboprop / jet engine: deep turbine core + N1 fan/compressor spool whine + jet exhaust air rush
 * - Aerodynamic slipstream: low fuselage airflow + high canopy wind hiss (remains active after engine shutdown)
 * - Stall buffet & stick-shaker: low-frequency modulated airflow flutter
 * - Landing gear: touchdown rubber tire chirp (on paved runways) + hydraulic strut thump + rolling & braking rumble
 * - Environmental weather: canopy rain pattering, turbulence airframe modulation, and distant thunder rumbles
 * - Dynamic passenger cabin: pressurized air-pack hum, murmur, sudden gasps, panic tension, emergency silence
 * - ATC Tower VHF radio, TCAS traffic advisories & GPWS Mode 6 Radio Altimeter callouts via
 *   original Web Audio synthesis paired with local offline Web Speech API with strict priority interruption.
 */
export class FlightAudioSystem {
  private initialized = false;
  private disposed = false;
  private unsubscribeAudio: (() => void) | null = null;
  private preferredVoice: SpeechSynthesisVoice | null = null;
  private atcVoice: SpeechSynthesisVoice | null = null;

  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  // Shared looped pink noise buffer (zero per-frame allocations)
  private noiseBuffer: AudioBuffer | null = null;

  // Engine Layer A: Turbine / prop core rumble
  private coreOsc1: OscillatorNode | null = null;
  private coreOsc2: OscillatorNode | null = null;
  private coreFilter: BiquadFilterNode | null = null;
  private coreGain: GainNode | null = null;

  // Engine Layer B: N1 turbine compressor spool whine (sweeps 460Hz -> 950Hz, tamed so it never whistles)
  private spoolOsc: OscillatorNode | null = null;
  private spoolOsc2: OscillatorNode | null = null;
  private spoolFilter: BiquadFilterNode | null = null;
  private spoolGain: GainNode | null = null;

  // Engine Layer C: Jet/prop exhaust air rush
  private exhaustSource: AudioBufferSourceNode | null = null;
  private exhaustFilter: BiquadFilterNode | null = null;
  private exhaustGain: GainNode | null = null;

  // Aerodynamic slipstream wind (low fuselage rush + high canopy hiss)
  private windLowSource: AudioBufferSourceNode | null = null;
  private windLowFilter: BiquadFilterNode | null = null;
  private windLowGain: GainNode | null = null;
  private windHighSource: AudioBufferSourceNode | null = null;
  private windHighFilter: BiquadFilterNode | null = null;
  private windHighGain: GainNode | null = null;

  // Canopy rain ambience (Infinity Mode dynamic precipitation)
  private rainSource: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;

  // Stall buffet & stick-shaker LFO-modulated voice
  private buffetSource: AudioBufferSourceNode | null = null;
  private buffetFilter: BiquadFilterNode | null = null;
  private buffetLfo: OscillatorNode | null = null;
  private buffetLfoGain: GainNode | null = null;
  private buffetGain: GainNode | null = null;

  // Landing gear rolling rumble
  private rollSource: AudioBufferSourceNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;

  // Dynamic passenger cabin ambience & vocal reactions
  private cabinSource: AudioBufferSourceNode | null = null;
  private cabinFilter: BiquadFilterNode | null = null;
  private cabinGain: GainNode | null = null;
  private panicOsc: OscillatorNode | null = null;
  private panicGain: GainNode | null = null;

  // Active warning & ATC radio nodes for immediate priority interruption and clean disposal
  private activeWarningNodes: AudioNode[] = [];
  private activeAtcNodes: AudioNode[] = [];
  private activeAtcCloseTimer: ReturnType<typeof setTimeout> | null = null;

  // Pre-recorded voice clips (Qwen3-TTS): decoded buffers are cached per clip id,
  // and every currently playing clip source is tracked so a higher-priority
  // cue can interrupt it exactly like the old speechSynthesis.cancel() did.
  private voiceClipCache = new Map<string, AudioBuffer>();
  private voiceClipLoading = new Map<string, Promise<AudioBuffer | null>>();
  private activeVoiceSources: AudioBufferSourceNode[] = [];
  private activeVoiceGains: GainNode[] = [];
  private voiceGeneration = 0;
  private warningSpeechLockTimer = 0;
  private creakCooldown = 0;
  private gaspCooldown = 0;
  private jointAccum = 0;

  constructor() {
    this.unsubscribeAudio = amcAudio.subscribe(() => {
      this.syncMasterVolume();
      if (amcAudio.getEffectiveVolume() <= 0) {
        this.stopActiveAtcRadio(false);
        this.cancelSpeech();
      }
    });
    this.resolveSpeechVoice();
  }

  private resolveSpeechVoice(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const synth = window.speechSynthesis;
      const pick = () => {
        const voices = synth.getVoices();
        if (!voices || voices.length === 0) return;
        const englishLocal = voices.filter((v) => v.localService && /^en[-_](US|GB)/i.test(v.lang));
        const englishAny = voices.filter((v) => /^en/i.test(v.lang));
        const pool = englishLocal.length > 0 ? englishLocal : englishAny.length > 0 ? englishAny : voices;

        // Primary dry cockpit GPWS voice
        this.preferredVoice = pool[0] ?? null;
        // Distinct ATC Tower controller voice when a second local voice is available
        this.atcVoice = pool.find((v) => v !== this.preferredVoice) ?? this.preferredVoice;
      };
      pick();
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', pick, { once: true });
      }
    } catch {
      // Ignore environments without speechSynthesis voice listing.
    }
  }

  private cancelSpeech(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore speech cancellation errors.
    }
  }

  /**
   * Stops any pre-recorded voice clip sequence currently playing (and any
   * in-flight load that resolves later, via the generation guard). Mirrors
   * speechSynthesis.cancel(): every higher-priority cue calls this before
   * speaking, so warnings interrupt ATC/TCAS/RA, TCAS interrupts ATC/RA,
   * and a new ATC cue interrupts the previous one.
   */
  private stopVoiceClips(): void {
    this.voiceGeneration += 1;
    for (const src of this.activeVoiceSources) {
      try {
        src.stop();
      } catch {
        // Already stopped.
      }
      try {
        src.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.activeVoiceSources.length = 0;
    for (const gain of this.activeVoiceGains) {
      try {
        gain.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.activeVoiceGains.length = 0;
  }

  private loadVoiceClip(ctx: AudioContext, id: string): Promise<AudioBuffer | null> {
    const cached = this.voiceClipCache.get(id);
    if (cached) return Promise.resolve(cached);
    const inFlight = this.voiceClipLoading.get(id);
    if (inFlight) return inFlight;
    const promise = fetch(`${ATC_VOICE_BASE_URL}/${id}.mp3`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arrayBuffer) => ctx.decodeAudioData(arrayBuffer))
      .then((decoded) => {
        this.voiceClipCache.set(id, decoded);
        this.voiceClipLoading.delete(id);
        return decoded;
      })
      .catch(() => {
        this.voiceClipLoading.delete(id);
        return null;
      });
    this.voiceClipLoading.set(id, promise);
    return promise;
  }

  /**
   * Plays pre-recorded voice clips in sequence (stitching fragment + word
   * clips for slotted templates, with a short radio-cadence gap between
   * them). `speakFallback` runs the old speechSynthesis path if any clip is
   * missing or fails to decode, so the game never goes silent. The sequence
   * is generation-guarded: an interruption abandons it silently, including
   * its fallback and its onEnd callback.
   */
  private playVoiceClips(
    ctx: AudioContext,
    clipIds: string[],
    opts: {
      volume: number;
      speakFallback: () => void;
      onEnd?: () => void;
    }
  ): void {
    const generation = this.voiceGeneration;
    Promise.all(clipIds.map((id) => this.loadVoiceClip(ctx, id)))
      .then((buffers) => {
        if (this.disposed || generation !== this.voiceGeneration) return;
        const decoded: AudioBuffer[] = [];
        for (const buffer of buffers) {
          if (!buffer) {
            opts.speakFallback();
            return;
          }
          decoded.push(buffer);
        }
        if (!this.masterGain) {
          opts.speakFallback();
          return;
        }
        // Clips run through the Web Audio master (unlike speechSynthesis),
        // which already scales by effectiveVolume * 0.62 — compensate so a
        // clip is as loud as the old TTS voice at the same volume setting.
        const gain = ctx.createGain();
        gain.gain.value = clamp((amcAudio.getEffectiveVolume() * opts.volume) / 0.62, 0, 1.8);
        gain.connect(this.masterGain);
        this.activeVoiceGains.push(gain);

        let startAt = ctx.currentTime + 0.03;
        const sources: AudioBufferSourceNode[] = [];
        for (const buffer of decoded) {
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.connect(gain);
          src.start(startAt);
          sources.push(src);
          startAt += buffer.duration + 0.06;
        }
        this.activeVoiceSources.push(...sources);
        const last = sources[sources.length - 1];
        if (last) {
          last.onended = () => {
            if (generation !== this.voiceGeneration) return;
            this.activeVoiceSources = this.activeVoiceSources.filter((s) => !sources.includes(s));
            this.activeVoiceGains = this.activeVoiceGains.filter((g) => g !== gain);
            try {
              gain.disconnect();
            } catch {
              // Already disconnected.
            }
            opts.onEnd?.();
          };
        }
      })
      .catch(() => {
        if (!this.disposed && generation === this.voiceGeneration) {
          opts.speakFallback();
        }
      });
  }

  /**
   * The old speechSynthesis path, kept as the fallback when a clip file is
   * missing or fails to decode. Callers cancel any in-flight speech (and
   * stop any playing clips) synchronously before invoking playVoiceClips,
   * so this helper never cancels here — a stale fallback must not cut off
   * a newer cue.
   */
  private speakTextFallback(
    text: string,
    voice: SpeechSynthesisVoice | null,
    rate: number,
    pitch: number,
    volumeScale: number,
    lang = 'en-US'
  ): void {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      return;
    }
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = rate;
      utterance.pitch = pitch;
      utterance.volume = clamp(amcAudio.getEffectiveVolume() * volumeScale, 0, 1);
      if (voice) {
        utterance.voice = voice;
      }
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore speech synthesis errors on headless browsers.
    }
  }

  private speakWarning(ctx: AudioContext, id: WarningId): void {
    if (this.disposed || amcAudio.getEffectiveVolume() <= 0) return;
    // Interrupt any lower-priority ATC or previous spoken callout immediately
    this.stopVoiceClips();
    this.cancelSpeech();
    const spec = SPOKEN_WARNING_PHRASES[id];
    this.playVoiceClips(ctx, [WARNING_CLIP_IDS[id]], {
      volume: 0.92,
      speakFallback: () =>
        this.speakTextFallback(spec.text, this.preferredVoice, spec.rate, spec.pitch, 0.92),
    });
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.max(ctx.sampleRate * 2, 44100);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic Paul Kellet pink noise filter for natural aerodynamic & jet texture
    let state = 0x12345678;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i += 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const white = (state / 4294967296) * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
      data[i] = clamp(pink, -1, 1);
    }
    return buffer;
  }

  private ensureGraph(): AudioContext | null {
    if (this.disposed) return null;
    const ctx = amcAudio.getContext();
    if (!ctx) return null;

    if (this.initialized) {
      return ctx;
    }

    try {
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;

      const master = ctx.createGain();
      master.gain.value = amcAudio.getEffectiveVolume() * 0.62;
      master.connect(compressor);
      compressor.connect(ctx.destination);

      this.compressor = compressor;
      this.masterGain = master;
      this.noiseBuffer = this.createNoiseBuffer(ctx);

      // 1A. Engine Turbine / Prop Core
      const coreFilter = ctx.createBiquadFilter();
      coreFilter.type = 'lowpass';
      coreFilter.frequency.value = 180;
      coreFilter.Q.value = 1.1;
      const coreGain = ctx.createGain();
      coreGain.gain.value = 0;

      const coreOsc1 = ctx.createOscillator();
      coreOsc1.type = 'sawtooth';
      coreOsc1.frequency.value = 42;
      const coreOsc2 = ctx.createOscillator();
      coreOsc2.type = 'triangle';
      coreOsc2.frequency.value = 84.5;

      coreOsc1.connect(coreFilter);
      coreOsc2.connect(coreFilter);
      coreFilter.connect(coreGain);
      coreGain.connect(master);
      coreOsc1.start();
      coreOsc2.start();

      this.coreOsc1 = coreOsc1;
      this.coreOsc2 = coreOsc2;
      this.coreFilter = coreFilter;
      this.coreGain = coreGain;

      // 1B. N1 Compressor / Turbine Spool Whine (tamed: capped sweep, low volume,
      // widened bandpass + a slightly detuned second voice so it reads as turbine
      // character, never a pure flute-like whistle)
      const spoolOsc = ctx.createOscillator();
      spoolOsc.type = 'sine';
      spoolOsc.frequency.value = 520;
      const spoolOsc2 = ctx.createOscillator();
      spoolOsc2.type = 'sine';
      spoolOsc2.frequency.value = 524;
      const spoolFilter = ctx.createBiquadFilter();
      spoolFilter.type = 'bandpass';
      spoolFilter.frequency.value = 820;
      spoolFilter.Q.value = 1.2;
      const spoolGain = ctx.createGain();
      spoolGain.gain.value = 0;

      spoolOsc.connect(spoolFilter);
      spoolOsc2.connect(spoolFilter);
      spoolFilter.connect(spoolGain);
      spoolGain.connect(master);
      spoolOsc.start();
      spoolOsc2.start();

      this.spoolOsc = spoolOsc;
      this.spoolOsc2 = spoolOsc2;
      this.spoolFilter = spoolFilter;
      this.spoolGain = spoolGain;

      // 1C. Jet / Prop Exhaust Air Rush
      const exhaustSrc = ctx.createBufferSource();
      exhaustSrc.buffer = this.noiseBuffer;
      exhaustSrc.loop = true;
      const exhaustFilter = ctx.createBiquadFilter();
      exhaustFilter.type = 'lowpass';
      exhaustFilter.frequency.value = 340;
      const exhaustGain = ctx.createGain();
      exhaustGain.gain.value = 0;

      exhaustSrc.connect(exhaustFilter);
      exhaustFilter.connect(exhaustGain);
      exhaustGain.connect(master);
      exhaustSrc.start();

      this.exhaustSource = exhaustSrc;
      this.exhaustFilter = exhaustFilter;
      this.exhaustGain = exhaustGain;

      // 2. Dual-Band Aerodynamic Wind (fuselage bass rush + canopy high slipstream)
      const windLowSrc = ctx.createBufferSource();
      windLowSrc.buffer = this.noiseBuffer;
      windLowSrc.loop = true;
      const windLowFilter = ctx.createBiquadFilter();
      windLowFilter.type = 'bandpass';
      windLowFilter.frequency.value = 260;
      windLowFilter.Q.value = 0.7;
      const windLowGain = ctx.createGain();
      windLowGain.gain.value = 0;

      windLowSrc.connect(windLowFilter);
      windLowFilter.connect(windLowGain);
      windLowGain.connect(master);
      windLowSrc.start();

      this.windLowSource = windLowSrc;
      this.windLowFilter = windLowFilter;
      this.windLowGain = windLowGain;

      const windHighSrc = ctx.createBufferSource();
      windHighSrc.buffer = this.noiseBuffer;
      windHighSrc.loop = true;
      const windHighFilter = ctx.createBiquadFilter();
      windHighFilter.type = 'bandpass';
      windHighFilter.frequency.value = 1250;
      windHighFilter.Q.value = 1.2;
      const windHighGain = ctx.createGain();
      windHighGain.gain.value = 0;

      windHighSrc.connect(windHighFilter);
      windHighFilter.connect(windHighGain);
      windHighGain.connect(master);
      windHighSrc.start();

      this.windHighSource = windHighSrc;
      this.windHighFilter = windHighFilter;
      this.windHighGain = windHighGain;

      // 2b. Canopy rain pattering noise bed (Infinity Mode precipitation)
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = this.noiseBuffer;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 2400;
      rainFilter.Q.value = 0.85;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainSrc.start();

      this.rainSource = rainSrc;
      this.rainFilter = rainFilter;
      this.rainGain = rainGain;

      // 3. Stall Aerodynamic Buffet & Stick-Shaker Rattle
      const bufSrc = ctx.createBufferSource();
      bufSrc.buffer = this.noiseBuffer;
      bufSrc.loop = true;
      const bufFilter = ctx.createBiquadFilter();
      bufFilter.type = 'lowpass';
      bufFilter.frequency.value = 185;
      const bufGain = ctx.createGain();
      bufGain.gain.value = 0;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 18;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0;

      bufSrc.connect(bufFilter);
      bufFilter.connect(bufGain);
      lfo.connect(lfoGain);
      lfoGain.connect(bufGain.gain);
      bufGain.connect(master);
      bufSrc.start();
      lfo.start();

      this.buffetSource = bufSrc;
      this.buffetFilter = bufFilter;
      this.buffetGain = bufGain;
      this.buffetLfo = lfo;
      this.buffetLfoGain = lfoGain;

      // 4. Landing Gear Rolling Rumble
      const rollSrc = ctx.createBufferSource();
      rollSrc.buffer = this.noiseBuffer;
      rollSrc.loop = true;
      const rollFilter = ctx.createBiquadFilter();
      rollFilter.type = 'lowpass';
      rollFilter.frequency.value = 125;
      const rollGain = ctx.createGain();
      rollGain.gain.value = 0;

      rollSrc.connect(rollFilter);
      rollFilter.connect(rollGain);
      rollGain.connect(master);
      rollSrc.start();

      this.rollSource = rollSrc;
      this.rollFilter = rollFilter;
      this.rollGain = rollGain;

      // 5. Dynamic Passenger Cabin Bed
      const cabSrc = ctx.createBufferSource();
      cabSrc.buffer = this.noiseBuffer;
      cabSrc.loop = true;
      const cabFilter = ctx.createBiquadFilter();
      cabFilter.type = 'bandpass';
      cabFilter.frequency.value = 540;
      cabFilter.Q.value = 2.2;
      const cabGain = ctx.createGain();
      cabGain.gain.value = 0;

      const pOsc = ctx.createOscillator();
      pOsc.type = 'triangle';
      pOsc.frequency.value = 540;
      const pGain = ctx.createGain();
      pGain.gain.value = 0;

      cabSrc.connect(cabFilter);
      cabFilter.connect(cabGain);
      cabGain.connect(master);
      pOsc.connect(pGain);
      pGain.connect(master);
      cabSrc.start();
      pOsc.start();

      this.cabinSource = cabSrc;
      this.cabinFilter = cabFilter;
      this.cabinGain = cabGain;
      this.panicOsc = pOsc;
      this.panicGain = pGain;

      this.initialized = true;
      return ctx;
    } catch {
      return null;
    }
  }

  public syncMasterVolume(): void {
    if (!this.masterGain || this.disposed) return;
    const ctx = amcAudio.getContext();
    const target = amcAudio.getEffectiveVolume() * 0.62;
    if (ctx) {
      this.masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
    } else {
      this.masterGain.gain.value = 0;
    }
  }

  public suspend(): void {
    if (this.masterGain && !this.disposed) {
      this.masterGain.gain.value = 0;
    }
    this.stopActiveWarning();
    this.stopActiveAtcRadio(false);
    this.cancelSpeech();
  }

  public unlock(): void {
    if (this.disposed) return;
    this.ensureGraph();
    this.resolveSpeechVoice();
  }

  /**
   * Subtle machined cockpit mechanical click for throttle detents, flap notches, trim wheel ticks, and gear lever.
   */
  public playCockpitSwitch(kind: 'detent' | 'gear' | 'trim'): void {
    if (this.disposed || amcAudio.getEffectiveVolume() <= 0) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === 'gear') {
      // Heavy hydraulic latch clunk + brief actuator pulse
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(195, now);
      osc.frequency.exponentialRampToValueAtTime(76, now + 0.085);
      gain.gain.setValueAtTime(0.085, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    } else if (kind === 'trim') {
      // Fine knurled wheel ratchet tick
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1120, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.016);
      gain.gain.setValueAtTime(0.032, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.02);
    } else {
      // Machined detent snap (throttle gate / flap notch / spoiler switch)
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(680, now);
      osc.frequency.exponentialRampToValueAtTime(260, now + 0.032);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    }

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /**
   * Authentic commercial aviation Autopilot Disconnect alarm (Airbus Cavalry Charge / Boeing warble)
   * paired with spoken "Autopilot disconnect!" voice alert.
   */
  public playAutopilotDisconnect(): void {
    if (this.disposed || amcAudio.getEffectiveVolume() <= 0) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.masterGain) return;

    this.stopActiveAtcRadio(false);
    this.warningSpeechLockTimer = Math.max(this.warningSpeechLockTimer, 1.35);

    const now = ctx.currentTime;
    // Layer 1: Primary penetrating two-tone warble / cavalry-charge (3 rapid high-low cycles)
    const primaryOsc = ctx.createOscillator();
    const harmonicOsc = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    primaryOsc.type = 'triangle';
    harmonicOsc.type = 'square';
    bp.type = 'bandpass';
    bp.frequency.value = 1150;
    bp.Q.value = 1.2;

    // 3 cycles alternating 960 Hz <-> 640 Hz (classic urgent AP disconnect cadence)
    const stepDur = 0.095;
    for (let i = 0; i < 6; i += 1) {
      const t = now + i * stepDur;
      const freq = i % 2 === 0 ? 960 : 640;
      primaryOsc.frequency.setValueAtTime(freq, t);
      harmonicOsc.frequency.setValueAtTime(freq * 1.5, t);
    }

    const totalDur = 6 * stepDur + 0.08;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.145, now + 0.015);
    gain.gain.setValueAtTime(0.145, now + 6 * stepDur - 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + totalDur);

    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.24;

    primaryOsc.connect(gain);
    harmonicOsc.connect(bp);
    bp.connect(harmGain);
    harmGain.connect(gain);
    gain.connect(this.masterGain);

    primaryOsc.start(now);
    harmonicOsc.start(now);
    primaryOsc.stop(now + totalDur + 0.02);
    harmonicOsc.stop(now + totalDur + 0.02);

    this.activeWarningNodes.push(primaryOsc, harmonicOsc, bp, harmGain, gain);

    // Layer 2: Clear local offline spoken voice callout "Autopilot disconnect!"
    this.stopVoiceClips();
    this.cancelSpeech();
    this.playVoiceClips(ctx, ['cockpit_autopilot_disconnect'], {
      volume: 0.96,
      speakFallback: () =>
        this.speakTextFallback('Autopilot disconnect!', this.preferredVoice, 1.12, 0.9, 0.96),
    });
  }

  private stopActiveWarning(): void {
    for (const node of this.activeWarningNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
    }
    this.activeWarningNodes.length = 0;
  }

  private stopActiveAtcRadio(playClosingSquelch: boolean): void {
    if (this.activeAtcCloseTimer !== null) {
      clearTimeout(this.activeAtcCloseTimer);
      this.activeAtcCloseTimer = null;
    }
    // Stopping the radio also stops its voice (a new ATC cue, a warning, or
    // a low-altitude RA callout all cut off the previous transmission).
    this.stopVoiceClips();
    for (const node of this.activeAtcNodes) {
      try {
        if ('stop' in node && typeof (node as OscillatorNode).stop === 'function') {
          (node as OscillatorNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
    }
    this.activeAtcNodes.length = 0;

    if (playClosingSquelch && !this.disposed && amcAudio.getEffectiveVolume() > 0) {
      const ctx = amcAudio.getContext();
      if (ctx && this.masterGain) {
        this.playVhfSquelchBurst(ctx, false);
      }
    }
  }

  /**
   * Authentic aviation VHF AM radio PTT key-click & bandpass squelch burst (380-2600 Hz).
   */
  private playVhfSquelchBurst(ctx: AudioContext, isOpen: boolean): void {
    if (!this.masterGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    // 1. Short crisp mic-key / PTT relay click
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(isOpen ? 1280 : 940, now);
    clickOsc.frequency.exponentialRampToValueAtTime(isOpen ? 640 : 420, now + 0.022);
    clickGain.gain.setValueAtTime(0.065, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    clickOsc.connect(clickGain);
    clickGain.connect(this.masterGain);
    clickOsc.start(now);
    clickOsc.stop(now + 0.03);

    // 2. Bandpass VHF squelch static tail ("ksssh")
    const sqSrc = ctx.createBufferSource();
    sqSrc.buffer = this.noiseBuffer;
    const sqBp = ctx.createBiquadFilter();
    sqBp.type = 'bandpass';
    sqBp.frequency.value = isOpen ? 1650 : 1420;
    sqBp.Q.value = 1.7;

    const sqGain = ctx.createGain();
    const dur = isOpen ? 0.075 : 0.095;
    sqGain.gain.setValueAtTime(0.001, now);
    sqGain.gain.linearRampToValueAtTime(isOpen ? 0.11 : 0.13, now + 0.012);
    sqGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    sqSrc.connect(sqBp);
    sqBp.connect(sqGain);
    sqGain.connect(this.masterGain);
    sqSrc.start(now);
    sqSrc.stop(now + dur + 0.015);
  }

  /**
   * The old speechSynthesis path for an ATC transmission, kept as the
   * fallback when a pre-recorded clip is missing or fails to decode.
   */
  private speakAtcFallback(msg: AtcMessage, closeTransmission: () => void): void {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      return;
    }
    try {
      // The clip path armed a longer safety timer; the TTS fallback is
      // shorter, so re-arm it to the old text-length estimate.
      const estDurationMs = clamp(msg.spokenText.length * 64 + 450, 1400, 4200);
      if (this.activeAtcCloseTimer !== null) {
        clearTimeout(this.activeAtcCloseTimer);
      }
      this.activeAtcCloseTimer = setTimeout(closeTransmission, estDurationMs);
      const synth = window.speechSynthesis;
      const utterance = new SpeechSynthesisUtterance(msg.spokenText);
      utterance.lang = 'en-US';
      utterance.rate = 1.13;
      utterance.pitch = 1.05;
      utterance.volume = clamp(amcAudio.getEffectiveVolume() * 0.88, 0, 1);
      if (this.atcVoice) {
        utterance.voice = this.atcVoice;
      }
      utterance.onend = () => {
        closeTransmission();
      };
      utterance.onerror = () => {
        closeTransmission();
      };
      synth.speak(utterance);
    } catch {
      // Fallback timer closes VHF static bed cleanly.
    }
  }

  /**
   * Plays an ATC Tower VHF radio transmission:
   * PTT open click + squelch -> bandpass VHF static carrier bed + spoken tower clearance -> PTT release squelch tail.
   */
  private playAtcCue(ctx: AudioContext, msg: AtcMessage): void {
    if (!this.masterGain || !msg.spokenText) return;
    if (this.warningSpeechLockTimer > 0) return; // Never talk over active cockpit warning

    this.stopActiveAtcRadio(false);
    this.cancelSpeech();
    this.playVhfSquelchBurst(ctx, true);

    const now = ctx.currentTime;
    const estDurationMs = clamp(msg.spokenText.length * 64 + 450, 1400, 4200);

    // Subtle VHF AM radio carrier hiss bed underneath the tower controller's voice
    if (this.noiseBuffer) {
      const hissSrc = ctx.createBufferSource();
      hissSrc.buffer = this.noiseBuffer;
      hissSrc.loop = true;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 420;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2500;

      const carrierGain = ctx.createGain();
      carrierGain.gain.setValueAtTime(0.001, now + 0.05);
      carrierGain.gain.linearRampToValueAtTime(0.036, now + 0.12);

      // Subtle aviation AM heterodyne tone (very quiet 980Hz warmth)
      const humOsc = ctx.createOscillator();
      humOsc.type = 'sine';
      humOsc.frequency.value = 980;
      const humGain = ctx.createGain();
      humGain.gain.setValueAtTime(0.004, now + 0.05);

      hissSrc.connect(hp);
      hp.connect(lp);
      lp.connect(carrierGain);
      carrierGain.connect(this.masterGain);

      humOsc.connect(humGain);
      humGain.connect(this.masterGain);

      hissSrc.start(now + 0.04);
      humOsc.start(now + 0.04);

      this.activeAtcNodes = [hissSrc, hp, lp, carrierGain, humOsc, humGain];
    }

    const closeTransmission = () => {
      if (this.activeAtcNodes.length > 0 || this.activeAtcCloseTimer !== null) {
        this.stopActiveAtcRadio(true);
      }
    };

    const clipIds = msg.clipIds;
    if (clipIds && clipIds.length > 0) {
      // Pre-recorded tower voice: the transmission closes when the last clip
      // ends; the timer below is only a generous safety net in case the
      // clips and the fallback both fail to speak.
      this.activeAtcCloseTimer = setTimeout(closeTransmission, msg.duration * 1000 + 2500);
      this.playVoiceClips(ctx, clipIds, {
        volume: 0.88,
        speakFallback: () => this.speakAtcFallback(msg, closeTransmission),
        onEnd: closeTransmission,
      });
      return;
    }

    // Fallback safety timer guarantees squelch closes cleanly even without OS speech voices
    this.activeAtcCloseTimer = setTimeout(closeTransmission, estDurationMs);

    if (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    ) {
      try {
        const synth = window.speechSynthesis;
        synth.cancel();
        const utterance = new SpeechSynthesisUtterance(msg.spokenText);
        utterance.lang = 'en-US';
        utterance.rate = 1.13;
        utterance.pitch = 1.05;
        utterance.volume = clamp(amcAudio.getEffectiveVolume() * 0.88, 0, 1);
        if (this.atcVoice) {
          utterance.voice = this.atcVoice;
        }
        utterance.onend = () => {
          closeTransmission();
        };
        utterance.onerror = () => {
          closeTransmission();
        };
        synth.speak(utterance);
      } catch {
        // Fallback timer closes VHF static bed cleanly.
      }
    }
  }

  /**
   * Authentic GPWS Mode 6 Radio Altimeter landing callout ("Five hundred", "Minimums",
   * "One hundred", "Fifty", "Forty", "Thirty", "Twenty", "Ten", "Retard").
   */
  private playRadioAltimeterCue(ctx: AudioContext, id: RadioAltimeterCalloutId): void {
    if (!this.masterGain) return;
    if (this.warningSpeechLockTimer > 0) return;

    // Low-altitude final countdown (<= 100 ft or RETARD) takes priority over lingering ATC chatter
    if (
      id === '100' ||
      id === '50' ||
      id === '40' ||
      id === '30' ||
      id === '20' ||
      id === '10' ||
      id === 'RETARD'
    ) {
      this.stopActiveAtcRadio(false);
    }

    const now = ctx.currentTime;

    // Subtle cockpit avionics cue: classic 2-tone chime for Minimums (200ft), crisp dry tick for flare countdown
    if (id === '200') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(660, now + 0.085);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.26);
    } else if (id === 'RETARD') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(410, now + 0.07);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.09);
    } else {
      // Subtle dry cockpit speaker click so callout cadence is felt even when OS TTS is silent
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(id === '10' || id === '20' ? 920 : 740, now);
      gain.gain.setValueAtTime(0.024, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.025);
    }

    // The old speechSynthesis.cancel() also cut off any ATC voice in flight;
    // stopping the clip sequence mirrors that, while the hiss bed above is
    // only stopped for low-altitude callouts.
    this.stopVoiceClips();
    this.cancelSpeech();
    const spec = SPOKEN_RA_PHRASES[id];
    this.playVoiceClips(ctx, [RA_CLIP_IDS[id]], {
      volume: 0.9,
      speakFallback: () =>
        this.speakTextFallback(spec.text, this.preferredVoice, spec.rate, spec.pitch, 0.9),
    });
  }

  /**
   * Authentic aviation cockpit warning alert + spoken voice callout.
   * Higher-priority warnings immediately interrupt both alert tone, ATC radio, and speech.
   */
  private playWarningCue(ctx: AudioContext, id: WarningId): void {
    if (!this.masterGain) return;
    this.stopActiveWarning();
    this.stopActiveAtcRadio(false);
    this.warningSpeechLockTimer = 1.15;

    // Speak the real aviation callout ("STALL! STALL!", "OVERSPEED!", "PULL UP! PULL UP!", etc.)
    this.speakWarning(ctx, id);

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(this.masterGain);

    let dur = 0.55;
    switch (id) {
      case 'PULL_UP': {
        // Iconic GPWS "WHOOP-WHOOP" rising sweep
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(480, now);
        osc.frequency.exponentialRampToValueAtTime(1260, now + 0.19);
        osc.frequency.setValueAtTime(480, now + 0.23);
        osc.frequency.exponentialRampToValueAtTime(1320, now + 0.44);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.15, now + 0.015);
        gain.gain.setValueAtTime(0.15, now + 0.19);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.215);
        gain.gain.linearRampToValueAtTime(0.16, now + 0.245);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.46);
        dur = 0.48;
        break;
      }
      case 'STALL': {
        // Authentic Airbus/Boeing rapid cricket + stall horn pulses
        osc.type = 'square';
        osc.frequency.setValueAtTime(880, now);
        gain.gain.setValueAtTime(0.001, now);
        for (let i = 0; i < 4; i += 1) {
          const t0 = now + i * 0.105;
          gain.gain.setValueAtTime(0.12, t0);
          gain.gain.setValueAtTime(0.001, t0 + 0.055);
        }
        dur = 0.44;
        break;
      }
      case 'OVERSPEED': {
        // Authentic Boeing/Airbus rapid mechanical clacker (~10 Hz sharp ticks)
        osc.type = 'square';
        osc.frequency.setValueAtTime(1680, now);
        gain.gain.setValueAtTime(0.001, now);
        for (let i = 0; i < 6; i += 1) {
          const t0 = now + i * 0.075;
          gain.gain.setValueAtTime(0.13, t0);
          gain.gain.setValueAtTime(0.001, t0 + 0.022);
        }
        dur = 0.46;
        break;
      }
      case 'TERRAIN': {
        // GPWS terrain sweep
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(420, now);
        osc.frequency.exponentialRampToValueAtTime(860, now + 0.2);
        osc.frequency.setValueAtTime(420, now + 0.24);
        osc.frequency.exponentialRampToValueAtTime(860, now + 0.44);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.46);
        dur = 0.48;
        break;
      }
      case 'SINK_RATE':
      case 'DONT_SINK': {
        // Crisp GPWS dual attention chime preceding voice
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(760, now);
        osc.frequency.exponentialRampToValueAtTime(480, now + 0.16);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.22);
        dur = 0.24;
        break;
      }
      case 'ENGINE_FAILURE': {
        // Airbus-style Master Warning cavalry alternating hi-lo chime
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(740, now);
        osc.frequency.setValueAtTime(520, now + 0.14);
        osc.frequency.setValueAtTime(740, now + 0.28);
        osc.frequency.setValueAtTime(520, now + 0.42);
        gain.gain.setValueAtTime(0.13, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.56);
        dur = 0.58;
        break;
      }
      case 'TOO_LOW_GEAR': {
        // Steady cockpit landing gear warning horn
        osc.type = 'square';
        osc.frequency.setValueAtTime(620, now);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.42);
        dur = 0.44;
        break;
      }
      case 'LOW_FUEL': {
        // Clean Boeing/Airbus Master Caution single chime
        osc.type = 'sine';
        osc.frequency.setValueAtTime(980, now);
        osc.frequency.setValueAtTime(740, now + 0.12);
        gain.gain.setValueAtTime(0.11, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
        dur = 0.38;
        break;
      }
    }

    this.activeWarningNodes = [osc, gain];
    osc.start(now);
    osc.stop(now + dur + 0.02);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Already disconnected.
      }
      this.activeWarningNodes = this.activeWarningNodes.filter((n) => n !== osc && n !== gain);
    };
  }

  private playTouchdownSound(ctx: AudioContext, speed: number, pavedRunway: boolean, metallic: boolean): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const sev = clamp((speed - 0.5) / 8.5, 0.14, 1.0);

    // 1. Deep hydraulic strut / fuselage impact thump
    const thumpOsc = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thumpOsc.type = metallic ? 'sawtooth' : 'sine';
    thumpOsc.frequency.setValueAtTime(metallic ? 230 : 105 + sev * 38, now);
    thumpOsc.frequency.exponentialRampToValueAtTime(32, now + 0.15 + sev * 0.2);
    thumpGain.gain.setValueAtTime(0.10 + sev * 0.26, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18 + sev * 0.22);

    thumpOsc.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thumpOsc.start(now);
    thumpOsc.stop(now + 0.44);

    // 2. Realistic rubber tire chirp on paved runway touchdown!
    if (pavedRunway && !metallic && this.noiseBuffer) {
      const chirpSrc = ctx.createBufferSource();
      chirpSrc.buffer = this.noiseBuffer;
      const chirpFilter = ctx.createBiquadFilter();
      chirpFilter.type = 'bandpass';
      chirpFilter.frequency.setValueAtTime(1650, now);
      chirpFilter.frequency.exponentialRampToValueAtTime(920, now + 0.14);
      chirpFilter.Q.value = 6.5;

      const chirpGain = ctx.createGain();
      chirpGain.gain.setValueAtTime(0.001, now);
      chirpGain.gain.linearRampToValueAtTime(0.07 + sev * 0.11, now + 0.015);
      chirpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

      chirpSrc.connect(chirpFilter);
      chirpFilter.connect(chirpGain);
      chirpGain.connect(this.masterGain);
      chirpSrc.start(now);
      chirpSrc.stop(now + 0.18);
    }
  }

  private playRunwayJointThump(ctx: AudioContext, speedNorm: number): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(72, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.045);
    gain.gain.setValueAtTime(0.025 + speedNorm * 0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  private playStructuralCreak(ctx: AudioContext, intensity: number): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190 + intensity * 85, now);
    osc.frequency.exponentialRampToValueAtTime(108, now + 0.19);
    gain.gain.setValueAtTime(0.035 + intensity * 0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  private playCabinGasp(ctx: AudioContext, intensity: number): void {
    if (!this.masterGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(980, now);
    filter.frequency.exponentialRampToValueAtTime(1520, now + 0.11);
    filter.Q.value = 3.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.035 + intensity * 0.07, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.23);
  }

  public update(state: FlightAudioUpdate, dt: number): void {
    if (this.disposed) return;

    this.creakCooldown = Math.max(0, this.creakCooldown - dt);
    this.gaspCooldown = Math.max(0, this.gaspCooldown - dt);
    this.warningSpeechLockTimer = Math.max(0, this.warningSpeechLockTimer - dt);

    if (state.paused || amcAudio.getEffectiveVolume() <= 0) {
      if (this.masterGain) {
        this.masterGain.gain.value = 0;
      }
      return;
    }

    const ctx = this.ensureGraph();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const masterTarget = amcAudio.getEffectiveVolume() * 0.62;
    this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.05);

    const ac = state.aircraft;
    const rpm = clamp(ac.rpm, 0, 1);
    const aliveEngine = !ac.crashed && rpm > 0.01;
    const runningFactor = ac.engineRunning ? 1 : rpm;

    // 1A. Engine core rumble
    if (this.coreOsc1 && this.coreOsc2 && this.coreFilter && this.coreGain) {
      const baseFreq = 38 + rpm * 84;
      this.coreOsc1.frequency.setTargetAtTime(baseFreq, now, 0.05);
      this.coreOsc2.frequency.setTargetAtTime(baseFreq * 2.008, now, 0.05);
      this.coreFilter.frequency.setTargetAtTime(140 + rpm * 460, now, 0.06);
      const coreVol = aliveEngine ? (0.04 + rpm * 0.08 + ac.throttle * 0.05) * runningFactor : 0;
      this.coreGain.gain.setTargetAtTime(coreVol, now, 0.06);
    }

    // 1B. N1 turbine spool whine (tamed: low capped sweep + quiet volume so the
    // low rumble and exhaust roar dominate; the detuned second voice keeps it
    // from sounding like a single pure whistle tone)
    if (this.spoolOsc && this.spoolFilter && this.spoolGain) {
      const whineFreq = 460 + rpm * 490;
      this.spoolOsc.frequency.setTargetAtTime(whineFreq, now, 0.06);
      if (this.spoolOsc2) {
        this.spoolOsc2.frequency.setTargetAtTime(whineFreq * 1.007, now, 0.06);
      }
      this.spoolFilter.frequency.setTargetAtTime(whineFreq, now, 0.06);
      const whineVol = aliveEngine ? (0.004 + Math.pow(rpm, 1.4) * 0.012) * runningFactor : 0;
      this.spoolGain.gain.setTargetAtTime(whineVol, now, 0.07);
    }

    // 1C. Jet / prop exhaust air rush (+ deep reverser roar when reverse thrust deployed on ground)
    if (this.exhaustFilter && this.exhaustGain) {
      const revBoost = ac.reverseThrust ? 1.55 : 1.0;
      this.exhaustFilter.frequency.setTargetAtTime((240 + rpm * 740) * (ac.reverseThrust ? 0.78 : 1), now, 0.06);
      const exhaustVol = aliveEngine ? (0.025 + Math.pow(rpm, 1.3) * 0.17) * runningFactor * revBoost : 0;
      this.exhaustGain.gain.setTargetAtTime(exhaustVol, now, 0.07);
    }

    // 2. Dual-band aerodynamic slipstream wind + low-altitude ground-effect cushion + speedbrake rumble
    const speedNorm = clamp(ac.airspeed / 110, 0, 1.35);
    const speedSq = speedNorm * speedNorm;
    const groundCushion =
      !ac.onGround && !ac.crashed && ac.agl < 22 ? clamp((22 - ac.agl) / 22, 0, 1) * 0.22 : 0;
    const spoilerRumble = !ac.crashed ? ac.spoilers * 0.12 : 0;
    const turbMod = clamp(state.turbulenceLevel ?? 0, 0, 1);
    const rainLevel = clamp(state.rainIntensity ?? 0, 0, 1);
    if (this.windLowFilter && this.windLowGain) {
      this.windLowFilter.frequency.setTargetAtTime(
        190 + speedNorm * 290 - groundCushion * 45 - spoilerRumble * 220 + turbMod * 55,
        now,
        0.06
      );
      this.windLowGain.gain.setTargetAtTime(
        ac.crashed ? 0 : speedSq * (0.16 + groundCushion * 0.08 + spoilerRumble + turbMod * 0.09),
        now,
        0.06
      );
    }
    if (this.windHighFilter && this.windHighGain) {
      this.windHighFilter.frequency.setTargetAtTime(950 + speedNorm * 1650 + turbMod * 260, now, 0.06);
      this.windHighGain.gain.setTargetAtTime(ac.crashed ? 0 : speedSq * (0.095 + turbMod * 0.045), now, 0.06);
    }
    if (this.rainFilter && this.rainGain) {
      const rainVol = ac.crashed ? 0 : rainLevel * (0.045 + speedNorm * 0.045);
      this.rainFilter.frequency.setTargetAtTime(1900 + rainLevel * 1400 + speedNorm * 500, now, 0.08);
      this.rainGain.gain.setTargetAtTime(rainVol, now, 0.12);
    }

    // 3. Stall aerodynamic buffet & turbulence airframe rumble
    if (this.buffetGain && this.buffetLfoGain && this.buffetLfo) {
      const sep = ac.onGround || ac.crashed ? 0 : clamp((ac.forces.flowSeparation - 0.18) / 0.82, 0, 1);
      const airScale = clamp(ac.airspeed / 48, 0, 1);
      const turbRumble = ac.onGround || ac.crashed ? 0 : Math.max(0, turbMod - 0.35) * airScale * 0.12;
      const buffetVol = Math.max(sep * airScale * 0.26, turbRumble);
      this.buffetLfo.frequency.setTargetAtTime(12 + sep * 12 + turbMod * 4, now, 0.04);
      this.buffetGain.gain.setTargetAtTime(buffetVol, now, 0.04);
      this.buffetLfoGain.gain.setTargetAtTime(buffetVol * 0.72, now, 0.04);
    }

    // 4. Landing gear rolling rumble, wheel-braking tire friction & runway concrete expansion joint thumps
    if (this.rollFilter && this.rollGain) {
      const groundV = Math.abs(ac.vx);
      const rolling = ac.onGround && !ac.crashed ? clamp(groundV / 55, 0, 1) : 0;
      const surfaceMult = ac.surface === 'terrain' ? 1.5 : 1.0;
      const brakeBoost = ac.onGround && !ac.crashed && groundV > 5 ? ac.brakeInput * 0.45 : 0;
      this.rollFilter.frequency.setTargetAtTime(90 + rolling * 180 + brakeBoost * 190, now, 0.05);
      this.rollGain.gain.setTargetAtTime(rolling * (0.15 + brakeBoost * 0.09) * surfaceMult, now, 0.05);

      if (ac.onGround && !ac.crashed && groundV > 4.0) {
        // Concrete slab joint every ~18 meters on runways
        const jointSpacing = ac.surface === 'terrain' ? 7 : 18;
        this.jointAccum += groundV * dt;
        if (this.jointAccum >= jointSpacing) {
          this.jointAccum %= jointSpacing;
          this.playRunwayJointThump(ctx, rolling);
        }
      } else {
        this.jointAccum = 0;
      }
    }

    // 5. Dynamic Passenger Cabin bed
    if (this.cabinFilter && this.cabinGain && this.panicOsc && this.panicGain) {
      let cabVol = 0.008;
      let cabFreq = 460;
      let panicVol = 0;
      let panicFreq = 520;

      switch (state.cabinState) {
        case 'silence':
          cabVol = 0;
          panicVol = 0;
          break;
        case 'calm':
          cabVol = 0.008;
          cabFreq = 440;
          break;
        case 'murmuring':
          cabVol = 0.024;
          cabFreq = 620;
          break;
        case 'nervous':
          cabVol = 0.046;
          cabFreq = 820;
          break;
        case 'gasps':
          cabVol = 0.052;
          cabFreq = 980;
          break;
        case 'panic':
          cabVol = 0.082;
          cabFreq = 1120;
          panicVol = 0.02;
          panicFreq = 640 + Math.sin(now * 9) * 35;
          break;
        case 'screaming':
          cabVol = 0.11;
          cabFreq = 1350;
          panicVol = 0.038;
          panicFreq = 790 + Math.sin(now * 14) * 55;
          break;
      }

      this.cabinFilter.frequency.setTargetAtTime(cabFreq, now, 0.12);
      this.cabinGain.gain.setTargetAtTime(cabVol, now, 0.12);
      this.panicOsc.frequency.setTargetAtTime(panicFreq, now, 0.08);
      this.panicGain.gain.setTargetAtTime(panicVol, now, 0.1);
    }

    // 6. Triggered discrete sound effects & priority speech (Warning > RA Callout > ATC Tower)
    if (state.impactSpeed > 0.6) {
      const isPaved =
        state.impactSurface === 'arrival-runway' ||
        state.impactSurface === 'departure-runway';
      this.playTouchdownSound(ctx, state.impactSpeed, isPaved, false);
    }
    if (state.tailStrike) {
      this.playTouchdownSound(ctx, 4.8, false, true);
    }
    if (state.structuralCreak > 0.1 && this.creakCooldown <= 0) {
      this.playStructuralCreak(ctx, state.structuralCreak);
      this.creakCooldown = 0.42;
    }
    if (state.gaspImpulse > 0.35 && this.gaspCooldown <= 0 && state.cabinState !== 'silence') {
      this.playCabinGasp(ctx, state.gaspImpulse);
      this.gaspCooldown = 0.9;
    }
    if (state.thunderCue && state.thunderCue > 0.05) {
      this.playDistantThunder(ctx, state.thunderCue);
    }
    if (state.apDisconnectCue) {
      this.playAutopilotDisconnect();
    }
    if (state.warningCue) {
      if (!state.apDisconnectCue) {
        this.playWarningCue(ctx, state.warningCue);
      }
    } else if (state.tcasCue && !state.apDisconnectCue) {
      this.playTcasCue(ctx, state.tcasCue);
    } else if (state.raCue && !state.apDisconnectCue) {
      this.playRadioAltimeterCue(ctx, state.raCue);
    } else if (state.atcCue && !state.apDisconnectCue) {
      this.playAtcCue(ctx, state.atcCue);
    }
  }

  private playDistantThunder(ctx: AudioContext, intensity: number): void {
    if (!this.masterGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(165 + intensity * 120, now);
    filter.frequency.exponentialRampToValueAtTime(52, now + 2.8);

    const gain = ctx.createGain();
    const peak = clamp(intensity * 0.24, 0.05, 0.26);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(peak * 0.45, now + 1.1);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.0);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 3.1);
  }

  private playTcasCue(
    ctx: AudioContext,
    cue: { phrase: string; urgency: 'ta' | 'ra' | 'clear' }
  ): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const freqs =
      cue.urgency === 'ra'
        ? [880, 1175]
        : cue.urgency === 'clear'
          ? [660, 880]
          : [740, 740];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.11;
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(cue.urgency === 'ra' ? 0.11 : 0.075, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.10);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.11);
    });

    if (this.warningSpeechLockTimer <= 0 && amcAudio.getEffectiveVolume() > 0) {
      const clipId = TCAS_CLIP_IDS[cue.phrase];
      this.stopVoiceClips();
      this.cancelSpeech();
      const rate = cue.urgency === 'ra' ? 1.14 : 1.06;
      const pitch = cue.urgency === 'ra' ? 0.94 : 0.88;
      const lang = this.preferredVoice?.lang || 'en-US';
      const speakFallback = () =>
        this.speakTextFallback(cue.phrase, this.preferredVoice, rate, pitch, 0.95, lang);
      if (clipId) {
        this.playVoiceClips(ctx, [clipId], { volume: 0.95, speakFallback });
      } else {
        speakFallback();
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.unsubscribeAudio) {
      this.unsubscribeAudio();
      this.unsubscribeAudio = null;
    }

    this.stopActiveWarning();
    this.stopActiveAtcRadio(false);
    this.cancelSpeech();

    const stoppable = [
      this.coreOsc1,
      this.coreOsc2,
      this.spoolOsc,
      this.spoolOsc2,
      this.exhaustSource,
      this.windLowSource,
      this.windHighSource,
      this.rainSource,
      this.buffetSource,
      this.buffetLfo,
      this.rollSource,
      this.cabinSource,
      this.panicOsc,
    ];
    for (const node of stoppable) {
      if (!node) continue;
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
    }

    const disconnectable = [
      this.coreFilter,
      this.coreGain,
      this.spoolFilter,
      this.spoolGain,
      this.exhaustFilter,
      this.exhaustGain,
      this.windLowFilter,
      this.windLowGain,
      this.windHighFilter,
      this.windHighGain,
      this.rainFilter,
      this.rainGain,
      this.buffetFilter,
      this.buffetLfoGain,
      this.buffetGain,
      this.rollFilter,
      this.rollGain,
      this.cabinFilter,
      this.cabinGain,
      this.panicGain,
      this.masterGain,
      this.compressor,
    ];
    for (const node of disconnectable) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        // Ignore already-disconnected nodes.
      }
    }

    this.coreOsc1 = null;
    this.coreOsc2 = null;
    this.coreFilter = null;
    this.coreGain = null;
    this.spoolOsc = null;
    this.spoolOsc2 = null;
    this.spoolFilter = null;
    this.spoolGain = null;
    this.exhaustSource = null;
    this.exhaustFilter = null;
    this.exhaustGain = null;
    this.windLowSource = null;
    this.windLowFilter = null;
    this.windLowGain = null;
    this.windHighSource = null;
    this.windHighFilter = null;
    this.windHighGain = null;
    this.rainSource = null;
    this.rainFilter = null;
    this.rainGain = null;
    this.buffetSource = null;
    this.buffetFilter = null;
    this.buffetLfo = null;
    this.buffetLfoGain = null;
    this.buffetGain = null;
    this.rollSource = null;
    this.rollFilter = null;
    this.rollGain = null;
    this.cabinSource = null;
    this.cabinFilter = null;
    this.cabinGain = null;
    this.panicOsc = null;
    this.panicGain = null;
    this.masterGain = null;
    this.compressor = null;
    this.noiseBuffer = null;
    this.initialized = false;
  }
}
