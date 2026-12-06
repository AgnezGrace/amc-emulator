import { amcAudio } from '../../core/audioSynth';
import { clamp } from './config';
import type { AircraftState, CabinAudioState, WarningId } from './types';

export type FlightAudioUpdate = {
  aircraft: AircraftState;
  cabinState: CabinAudioState;
  gaspImpulse: number;
  warningCue: WarningId | null;
  impactSpeed: number;
  tailStrike: boolean;
  structuralCreak: number;
  paused: boolean;
};

/**
 * Lightweight procedural Web Audio API synthesizer for Flying to the Moon.
 * - Uses AMC's shared AudioContext & respects amcAudio mute/volume settings.
 * - Fixed bounded node graph (zero per-frame node leaks) behind a DynamicsCompressor.
 * - 100% original procedural synthesis (no external copyrighted audio assets).
 * - Cleans up all oscillators, buffers, gains, and subscriptions on dispose().
 */
export class FlightAudioSystem {
  private initialized = false;
  private disposed = false;
  private unsubscribeAudio: (() => void) | null = null;

  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  // Engine voice
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Shared looped noise buffer for wind, buffet, gear rolling, and cabin murmur
  private noiseBuffer: AudioBuffer | null = null;

  // Wind voice (stays active even after engine failure)
  private windSource: AudioBufferSourceNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Stall buffet LFO-modulated voice
  private buffetSource: AudioBufferSourceNode | null = null;
  private buffetFilter: BiquadFilterNode | null = null;
  private buffetLfo: OscillatorNode | null = null;
  private buffetLfoGain: GainNode | null = null;
  private buffetGain: GainNode | null = null;

  // Landing gear rolling voice
  private rollSource: AudioBufferSourceNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;

  // Cabin ambience / passenger voices (formant-filtered continuous bed)
  private cabinSource: AudioBufferSourceNode | null = null;
  private cabinFilter: BiquadFilterNode | null = null;
  private cabinGain: GainNode | null = null;
  private panicOsc: OscillatorNode | null = null;
  private panicGain: GainNode | null = null;

  // Active warning oscillator pair (reused/interrupted cleanly to prevent overlap)
  private activeWarningNodes: AudioNode[] = [];
  private creakCooldown = 0;
  private gaspCooldown = 0;

  constructor() {
    this.unsubscribeAudio = amcAudio.subscribe(() => {
      this.syncMasterVolume();
    });
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.max(ctx.sampleRate * 2, 44100);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic lightweight pink-ish noise (no Math.random dependency needed)
    let state = 0x12345678;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i += 1) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const white = (state / 4294967296) * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = clamp((b0 + b1 + b2 + white * 0.18) * 0.9, -1, 1);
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
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.12;

      const master = ctx.createGain();
      master.gain.value = amcAudio.getEffectiveVolume() * 0.55;
      master.connect(compressor);
      compressor.connect(ctx.destination);

      this.compressor = compressor;
      this.masterGain = master;
      this.noiseBuffer = this.createNoiseBuffer(ctx);

      // 1. Engine (twin harmonic oscillators + lowpass)
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 240;
      const engGain = ctx.createGain();
      engGain.gain.value = 0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 54;
      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 108.5;

      osc1.connect(engFilter);
      osc2.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);
      osc1.start();
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // 2. Wind noise (airspeed-driven bandpass)
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 320;
      windFilter.Q.value = 0.85;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();

      this.windSource = windSrc;
      this.windFilter = windFilter;
      this.windGain = windGain;

      // 3. Stall aerodynamic buffet (lowpass noise modulated by ~17 Hz LFO)
      const bufSrc = ctx.createBufferSource();
      bufSrc.buffer = this.noiseBuffer;
      bufSrc.loop = true;
      const bufFilter = ctx.createBiquadFilter();
      bufFilter.type = 'lowpass';
      bufFilter.frequency.value = 165;
      const bufGain = ctx.createGain();
      bufGain.gain.value = 0;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 17;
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

      // 4. Landing gear rolling rumble
      const rollSrc = ctx.createBufferSource();
      rollSrc.buffer = this.noiseBuffer;
      rollSrc.loop = true;
      const rollFilter = ctx.createBiquadFilter();
      rollFilter.type = 'lowpass';
      rollFilter.frequency.value = 130;
      const rollGain = ctx.createGain();
      rollGain.gain.value = 0;

      rollSrc.connect(rollFilter);
      rollFilter.connect(rollGain);
      rollGain.connect(master);
      rollSrc.start();

      this.rollSource = rollSrc;
      this.rollFilter = rollFilter;
      this.rollGain = rollGain;

      // 5. Dynamic Passenger Cabin bed (formant-filtered vocal band + panic tension harmonic)
      const cabSrc = ctx.createBufferSource();
      cabSrc.buffer = this.noiseBuffer;
      cabSrc.loop = true;
      const cabFilter = ctx.createBiquadFilter();
      cabFilter.type = 'bandpass';
      cabFilter.frequency.value = 620;
      cabFilter.Q.value = 2.4;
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
    const target = amcAudio.getEffectiveVolume() * 0.55;
    if (ctx) {
      this.masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
    } else {
      this.masterGain.gain.value = 0;
    }
  }

  public suspend(): void {
    if (!this.masterGain || this.disposed) return;
    this.masterGain.gain.value = 0;
    this.stopActiveWarning();
  }

  public unlock(): void {
    if (this.disposed) return;
    this.ensureGraph();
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
   * Original synthetic cockpit warning annunciators (distinct aviation-inspired cadences).
   * Higher-priority warnings interrupt active warnings immediately.
   */
  private playWarningCue(ctx: AudioContext, id: WarningId): void {
    if (!this.masterGain) return;
    this.stopActiveWarning();

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(this.masterGain);

    let dur = 0.55;
    switch (id) {
      case 'PULL_UP': {
        // Urgent rising whoop-whoop
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(1180, now + 0.2);
        osc.frequency.setValueAtTime(520, now + 0.25);
        osc.frequency.exponentialRampToValueAtTime(1240, now + 0.48);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
        gain.gain.setValueAtTime(0.18, now + 0.2);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.23);
        gain.gain.linearRampToValueAtTime(0.2, now + 0.27);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.5);
        dur = 0.52;
        break;
      }
      case 'STALL': {
        // Rapid high-urgency stall cricket / horn pulses
        osc.type = 'square';
        osc.frequency.setValueAtTime(920, now);
        gain.gain.setValueAtTime(0.001, now);
        for (let i = 0; i < 4; i += 1) {
          const t0 = now + i * 0.11;
          gain.gain.setValueAtTime(0.14, t0);
          gain.gain.setValueAtTime(0.001, t0 + 0.06);
        }
        dur = 0.46;
        break;
      }
      case 'TERRAIN': {
        // Two-tone urgent terrain sweep
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(860, now + 0.22);
        osc.frequency.setValueAtTime(440, now + 0.26);
        osc.frequency.exponentialRampToValueAtTime(860, now + 0.48);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.5);
        dur = 0.52;
        break;
      }
      case 'SINK_RATE':
      case 'DONT_SINK': {
        // Descending double-pulse caution tone
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(780, now);
        osc.frequency.exponentialRampToValueAtTime(460, now + 0.18);
        osc.frequency.setValueAtTime(720, now + 0.22);
        osc.frequency.exponentialRampToValueAtTime(420, now + 0.42);
        gain.gain.setValueAtTime(0.15, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.45);
        dur = 0.47;
        break;
      }
      case 'OVERSPEED': {
        // Rapid clacker ticks
        osc.type = 'square';
        osc.frequency.setValueAtTime(1420, now);
        gain.gain.setValueAtTime(0.001, now);
        for (let i = 0; i < 5; i += 1) {
          const t0 = now + i * 0.085;
          gain.gain.setValueAtTime(0.11, t0);
          gain.gain.setValueAtTime(0.001, t0 + 0.03);
        }
        dur = 0.45;
        break;
      }
      case 'ENGINE_FAILURE': {
        // Low-high master warning klaxon
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.setValueAtTime(510, now + 0.16);
        osc.frequency.setValueAtTime(340, now + 0.32);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.52);
        dur = 0.54;
        break;
      }
      case 'TOO_LOW_GEAR': {
        // Steady warning horn
        osc.type = 'square';
        osc.frequency.setValueAtTime(610, now);
        gain.gain.setValueAtTime(0.13, now);
        gain.gain.linearRampToValueAtTime(0.001, now + 0.48);
        dur = 0.5;
        break;
      }
      case 'LOW_FUEL': {
        // Single clean master-caution chime
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.setValueAtTime(660, now + 0.14);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        dur = 0.44;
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

  private playImpactThud(ctx: AudioContext, speed: number, metallic: boolean): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const sev = clamp((speed - 0.6) / 9.0, 0.12, 1.0);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = metallic ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(metallic ? 240 : 125 + sev * 40, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.16 + sev * 0.18);
    gain.gain.setValueAtTime(0.08 + sev * 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18 + sev * 0.22);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.45);
  }

  private playStructuralCreak(ctx: AudioContext, intensity: number): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195 + intensity * 75, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.18);
    gain.gain.setValueAtTime(0.04 + intensity * 0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  private playCabinGasp(ctx: AudioContext, intensity: number): void {
    if (!this.masterGain || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + 0.12);
    filter.Q.value = 3.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.04 + intensity * 0.08, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.24);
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
    const masterTarget = amcAudio.getEffectiveVolume() * 0.55;
    this.masterGain.gain.setTargetAtTime(masterTarget, now, 0.05);

    const ac = state.aircraft;

    // 1. Engine sound tracks RPM & throttle; fades out smoothly on engine shutdown/failure
    if (this.engineOsc1 && this.engineOsc2 && this.engineFilter && this.engineGain) {
      const rpm = clamp(ac.rpm, 0, 1);
      const baseFreq = 46 + rpm * 124;
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.04);
      this.engineFilter.frequency.setTargetAtTime(180 + rpm * 720, now, 0.05);

      const engVol = ac.crashed
        ? 0
        : rpm > 0.01
          ? (0.04 + ac.throttle * 0.085 + rpm * 0.075) * (ac.engineRunning ? 1 : rpm)
          : 0;
      this.engineGain.gain.setTargetAtTime(engVol, now, 0.06);
    }

    // 2. Wind noise increases with airspeed^2 (stays active even when engine fails)
    if (this.windFilter && this.windGain) {
      const speedNorm = clamp(ac.airspeed / 115, 0, 1.3);
      const windVol = ac.crashed ? 0 : speedNorm * speedNorm * 0.19;
      this.windFilter.frequency.setTargetAtTime(220 + speedNorm * 1150, now, 0.06);
      this.windGain.gain.setTargetAtTime(windVol, now, 0.06);
    }

    // 3. Stall aerodynamic buffet
    if (this.buffetGain && this.buffetLfoGain && this.buffetLfo) {
      const sep = ac.onGround || ac.crashed ? 0 : clamp((ac.forces.flowSeparation - 0.2) / 0.8, 0, 1);
      const speedScale = clamp(ac.airspeed / 55, 0, 1);
      const buffetVol = sep * speedScale * 0.22;
      this.buffetLfo.frequency.setTargetAtTime(15 + sep * 9, now, 0.05);
      this.buffetGain.gain.setTargetAtTime(buffetVol, now, 0.04);
      this.buffetLfoGain.gain.setTargetAtTime(buffetVol * 0.65, now, 0.04);
    }

    // 4. Landing gear rolling sound on ground
    if (this.rollFilter && this.rollGain) {
      const rolling = ac.onGround && !ac.crashed ? clamp(Math.abs(ac.vx) / 55, 0, 1) : 0;
      const surfaceMult = ac.surface === 'terrain' ? 1.4 : 1.0;
      this.rollFilter.frequency.setTargetAtTime(95 + rolling * 185, now, 0.05);
      this.rollGain.gain.setTargetAtTime(rolling * 0.16 * surfaceMult, now, 0.05);
    }

    // 5. Dynamic Passenger Cabin audio
    if (this.cabinFilter && this.cabinGain && this.panicOsc && this.panicGain) {
      let cabVol = 0.008;
      let cabFreq = 520;
      let panicVol = 0;
      let panicFreq = 520;

      switch (state.cabinState) {
        case 'silence':
          cabVol = 0;
          panicVol = 0;
          break;
        case 'calm':
          cabVol = 0.008;
          cabFreq = 460;
          break;
        case 'murmuring':
          cabVol = 0.025;
          cabFreq = 620;
          break;
        case 'nervous':
          cabVol = 0.048;
          cabFreq = 820;
          break;
        case 'gasps':
          cabVol = 0.055;
          cabFreq = 980;
          break;
        case 'panic':
          cabVol = 0.085;
          cabFreq = 1120;
          panicVol = 0.022;
          panicFreq = 640 + Math.sin(now * 9) * 35;
          break;
        case 'screaming':
          cabVol = 0.115;
          cabFreq = 1350;
          panicVol = 0.042;
          panicFreq = 790 + Math.sin(now * 14) * 55;
          break;
      }

      this.cabinFilter.frequency.setTargetAtTime(cabFreq, now, 0.12);
      this.cabinGain.gain.setTargetAtTime(cabVol, now, 0.12);
      this.panicOsc.frequency.setTargetAtTime(panicFreq, now, 0.08);
      this.panicGain.gain.setTargetAtTime(panicVol, now, 0.1);
    }

    // 6. Discrete triggered events
    if (state.impactSpeed > 0.7) {
      this.playImpactThud(ctx, state.impactSpeed, false);
    }
    if (state.tailStrike) {
      this.playImpactThud(ctx, 4.5, true);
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

    const stoppable = [
      this.engineOsc1,
      this.engineOsc2,
      this.windSource,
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
      this.engineFilter,
      this.engineGain,
      this.windFilter,
      this.windGain,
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

    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.windSource = null;
    this.windFilter = null;
    this.windGain = null;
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
