class AmcAudioSynth {
  private ctx: AudioContext | null = null;
  private muted = false;
  private volume = 1;
  private listeners = new Set<() => void>();

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber errors during audio state notifications.
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || this.volume <= 0 || typeof window === 'undefined') {
      return null;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public getContext(): AudioContext | null {
    return this.ensureContext();
  }

  public setMuted(value: boolean): void {
    if (this.muted === value) return;
    this.muted = value;
    this.notify();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(value: number): void {
    const clamped = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
    if (this.volume === clamped) return;
    this.volume = clamped;
    this.notify();
  }

  public getVolume(): number {
    return this.volume;
  }

  public getEffectiveVolume(): number {
    return this.muted ? 0 : this.volume;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public playTone(
    freq: number,
    durationMs: number,
    type: OscillatorType = 'triangle',
    gainLevel = 0.08,
    endFreq?: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    const scaledGain = Math.max(0.0001, gainLevel * this.volume);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationMs / 1000);
    }
    gain.gain.setValueAtTime(scaledGain, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationMs / 1000 + 0.01);
  }

  public click(): void {
    this.playTone(420 + (Math.random() - 0.5) * 32, 26, 'triangle', 0.045, 220);
  }

  public select(): void {
    this.playTone(540, 48, 'sine', 0.06, 760);
  }

  public score(): void {
    this.playTone(620, 70, 'square', 0.05, 920);
  }

  public hit(): void {
    this.playTone(170, 95, 'sawtooth', 0.075, 65);
  }

  public alert(): void {
    this.playTone(210, 120, 'sawtooth', 0.08, 130);
    setTimeout(() => {
      this.playTone(150, 160, 'sawtooth', 0.08, 95);
    }, 110);
  }

  public haptic(ms = 8): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(ms);
      } catch {
        return;
      }
    }
  }
}

export const amcAudio = new AmcAudioSynth();
