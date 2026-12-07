import { amcAudio } from '../../core/audioSynth';
import { clamp } from './config';
import type { AircraftState, CabinAudioState, SurfaceType, WarningId } from './types';

export type FlightAudioUpdate = {
  aircraft: AircraftState;
  cabinState: CabinAudioState;
  gaspImpulse: number;
  warningCue: WarningId | null;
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

/**
 * Realistic procedural aircraft & cockpit warning audio system.
 *
 * Layers:
 * - Twin-turboprop / jet engine: deep turbine core + N1 fan/compressor spool whine + jet exhaust air rush
 * - Aerodynamic slipstream: low fuselage airflow + high canopy wind hiss (remains active after engine shutdown)
 * - Stall buffet & stick-shaker: low-frequency modulated airflow flutter
 * - Landing gear: touchdown rubber tire chirp (on paved runways) + hydraulic strut thump + rolling rumble
 * - Dynamic passenger cabin: pressurized air-pack hum, murmur, sudden gasps, panic tension, emergency silence
 * - Cockpit warnings: authentic aviation GPWS/envelope alerts (whoop-whoop, stall horn/shaker, overspeed clacker,
 *   cavalry chime) paired with real spoken cockpit voice callouts via local offline Web Speech API
 *   with strict priority interruption and zero overlap.
 */
export class FlightAudioSystem {
  private initialized = false;
  private disposed = false;
  private unsubscribeAudio: (() => void) | null = null;
  private preferredVoice: SpeechSynthesisVoice | null = null;

  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  // Shared looped pink noise buffer (zero per-frame allocations)
  private noiseBuffer: AudioBuffer | null = null;

  // Engine Layer A: Turbine / prop core rumble
  private coreOsc1: OscillatorNode | null = null;
  private coreOsc2: OscillatorNode | null = null;
  private coreFilter: BiquadFilterNode | null = null;
  private coreGain: GainNode | null = null;

  // Engine Layer B: N1 turbine compressor spool whine (sweeps 480Hz -> 1950Hz)
  private spoolOsc: OscillatorNode | null = null;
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

  // Active warning nodes for immediate priority interruption
  private activeWarningNodes: AudioNode[] = [];
  private creakCooldown = 0;
  private gaspCooldown = 0;
  private jointAccum = 0;

  constructor() {
    this.unsubscribeAudio = amcAudio.subscribe(() => {
      this.syncMasterVolume();
      if (amcAudio.getEffectiveVolume() <= 0) {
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
        // Prefer crisp local English cockpit-style voice (never requires remote network)
        this.preferredVoice =
          voices.find((v) => v.localService && /^en[-_](US|GB)/i.test(v.lang)) ??
          voices.find((v) => /^en/i.test(v.lang)) ??
          voices[0] ??
          null;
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

  private speakWarning(id: WarningId): void {
    if (this.disposed || amcAudio.getEffectiveVolume() <= 0) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      return;
    }
    try {
      const synth = window.speechSynthesis;
      // Interrupt any lower-priority or previous spoken callout immediately
      synth.cancel();

      const spec = SPOKEN_WARNING_PHRASES[id];
      const utterance = new SpeechSynthesisUtterance(spec.text);
      utterance.lang = 'en-US';
      utterance.rate = spec.rate;
      utterance.pitch = spec.pitch;
      utterance.volume = clamp(amcAudio.getEffectiveVolume() * 0.92, 0, 1);
      if (this.preferredVoice) {
        utterance.voice = this.preferredVoice;
      }
      synth.speak(utterance);
    } catch {
      // Fallback Web Audio aviation alert is already active.
    }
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

      // 1B. N1 Compressor / Turbine Spool Whine
      const spoolOsc = ctx.createOscillator();
      spoolOsc.type = 'sine';
      spoolOsc.frequency.value = 520;
      const spoolFilter = ctx.createBiquadFilter();
      spoolFilter.type = 'bandpass';
      spoolFilter.frequency.value = 820;
      spoolFilter.Q.value = 2.6;
      const spoolGain = ctx.createGain();
      spoolGain.gain.value = 0;

      spoolOsc.connect(spoolFilter);
      spoolFilter.connect(spoolGain);
      spoolGain.connect(master);
      spoolOsc.start();

      this.spoolOsc = spoolOsc;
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
    this.cancelSpeech();
  }

  public unlock(): void {
    if (this.disposed) return;
    this.ensureGraph();
    this.resolveSpeechVoice();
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

  /**
   * Authentic aviation cockpit warning alert + spoken voice callout.
   * Higher-priority warnings immediately interrupt both alert tone and speech.
   */
  private playWarningCue(ctx: AudioContext, id: WarningId): void {
    if (!this.masterGain) return;
    this.stopActiveWarning();

    // Speak the real aviation callout ("STALL! STALL!", "OVERSPEED!", "PULL UP! PULL UP!", etc.)
    this.speakWarning(id);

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
      const coreVol = aliveEngine ? (0.032 + rpm * 0.065 + ac.throttle * 0.04) * runningFactor : 0;
      this.coreGain.gain.setTargetAtTime(coreVol, now, 0.06);
    }

    // 1B. N1 turbine spool whine (characteristic real aircraft spool-up pitch sweep)
    if (this.spoolOsc && this.spoolFilter && this.spoolGain) {
      const whineFreq = 460 + rpm * 1480;
      this.spoolOsc.frequency.setTargetAtTime(whineFreq, now, 0.06);
      this.spoolFilter.frequency.setTargetAtTime(whineFreq, now, 0.06);
      const whineVol = aliveEngine ? (0.008 + Math.pow(rpm, 1.4) * 0.048) * runningFactor : 0;
      this.spoolGain.gain.setTargetAtTime(whineVol, now, 0.07);
    }

    // 1C. Jet / prop exhaust air rush
    if (this.exhaustFilter && this.exhaustGain) {
      this.exhaustFilter.frequency.setTargetAtTime(240 + rpm * 740, now, 0.06);
      const exhaustVol = aliveEngine ? (0.02 + Math.pow(rpm, 1.3) * 0.14) * runningFactor : 0;
      this.exhaustGain.gain.setTargetAtTime(exhaustVol, now, 0.07);
    }

    // 2. Dual-band aerodynamic slipstream wind (remains active when engine shuts down!)
    const speedNorm = clamp(ac.airspeed / 110, 0, 1.35);
    const speedSq = speedNorm * speedNorm;
    if (this.windLowFilter && this.windLowGain) {
      this.windLowFilter.frequency.setTargetAtTime(190 + speedNorm * 290, now, 0.06);
      this.windLowGain.gain.setTargetAtTime(ac.crashed ? 0 : speedSq * 0.16, now, 0.06);
    }
    if (this.windHighFilter && this.windHighGain) {
      this.windHighFilter.frequency.setTargetAtTime(950 + speedNorm * 1650, now, 0.06);
      this.windHighGain.gain.setTargetAtTime(ac.crashed ? 0 : speedSq * 0.095, now, 0.06);
    }

    // 3. Stall aerodynamic buffet / stick-shaker rattle
    if (this.buffetGain && this.buffetLfoGain && this.buffetLfo) {
      const sep = ac.onGround || ac.crashed ? 0 : clamp((ac.forces.flowSeparation - 0.18) / 0.82, 0, 1);
      const airScale = clamp(ac.airspeed / 48, 0, 1);
      const buffetVol = sep * airScale * 0.26;
      this.buffetLfo.frequency.setTargetAtTime(16 + sep * 8, now, 0.04);
      this.buffetGain.gain.setTargetAtTime(buffetVol, now, 0.04);
      this.buffetLfoGain.gain.setTargetAtTime(buffetVol * 0.72, now, 0.04);
    }

    // 4. Landing gear rolling rumble & runway concrete expansion joint thumps
    if (this.rollFilter && this.rollGain) {
      const groundV = Math.abs(ac.vx);
      const rolling = ac.onGround && !ac.crashed ? clamp(groundV / 55, 0, 1) : 0;
      const surfaceMult = ac.surface === 'terrain' ? 1.5 : 1.0;
      this.rollFilter.frequency.setTargetAtTime(90 + rolling * 180, now, 0.05);
      this.rollGain.gain.setTargetAtTime(rolling * 0.15 * surfaceMult, now, 0.05);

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

    // 6. Triggered discrete sound effects & cockpit warning voice + alert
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
    if (state.warningCue) {
      this.playWarningCue(ctx, state.warningCue);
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
    this.cancelSpeech();

    const stoppable = [
      this.coreOsc1,
      this.coreOsc2,
      this.spoolOsc,
      this.exhaustSource,
      this.windLowSource,
      this.windHighSource,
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
